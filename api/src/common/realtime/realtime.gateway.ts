import { Injectable, Logger } from '@nestjs/common';
import {
  WebSocketGateway,
  WebSocketServer,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { TenantScope } from '../utils/tenant-scope.util';

export interface RealtimeChangeEvent {
  resource: string;
  action: 'created' | 'updated' | 'deleted';
  entityId: string | null;
  bankId: string | null;
  branchId: string | null;
  timestamp: string;
}

/**
 * Push channel for "no hard refresh needed" — every list/detail page that cares
 * about a resource joins the relevant room(s) (bank/branch/platform) on connect
 * and gets a lightweight change notification whenever RealtimeInterceptor sees a
 * successful mutation. Clients treat the event as "go re-fetch", not as the
 * source of truth for the data itself — keeps this layer simple and avoids ever
 * pushing stale/unauthorized payloads over the socket.
 */
@Injectable()
@WebSocketGateway({
  namespace: '/realtime',
  cors: {
    origin: process.env.FRONTEND_URL || 'http://localhost:4200',
    credentials: true,
  },
})
export class RealtimeGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  private readonly logger = new Logger(RealtimeGateway.name);

  @WebSocketServer()
  server: Server;

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  handleConnection(client: Socket) {
    try {
      const token =
        client.handshake.auth?.token || client.handshake.query?.token;
      if (!token || typeof token !== 'string') {
        client.disconnect(true);
        return;
      }

      const payload = this.jwtService.verify(token, {
        secret: this.configService.get<string>('JWT_ACCESS_SECRET'),
      });

      const isPlatformUser = TenantScope.isPlatformRole(payload.role);
      const bankId: string | null = payload.bankId ?? null;
      const branchId: string | null = payload.branchId ?? null;

      if (isPlatformUser) {
        client.join('platform');
      } else {
        if (bankId) client.join(`bank:${bankId}`);
        if (branchId) client.join(`branch:${branchId}`);
      }
      client.join(`user:${payload.sub}`);
    } catch {
      client.disconnect(true);
    }
  }

  handleDisconnect() {
    // socket.io removes the socket from all rooms automatically — nothing to do.
  }

  broadcast(event: RealtimeChangeEvent) {
    if (event.bankId)
      this.server.to(`bank:${event.bankId}`).emit('change', event);
    if (event.branchId)
      this.server.to(`branch:${event.branchId}`).emit('change', event);
    if (!event.bankId) this.server.to('platform').emit('change', event);
  }

  // Direct push to one user's room — every one of their connected tabs/devices
  // gets it. Used by chat (message delivery, read receipts) instead of the
  // broadcast() fan-out above, since a DM is only ever relevant to two people.
  emitToUser(userId: string, event: string, payload: unknown) {
    this.server.to(`user:${userId}`).emit(event, payload);
  }
}
