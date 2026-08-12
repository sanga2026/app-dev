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

  // Does this user have at least one tab/device with a LIVE socket right
  // now? Distinct from SessionService.hasActiveSession()'s DB flag, which
  // only ever flips to false on an explicit Logout click — a tab that was
  // just closed (not logged out of) leaves its session row `isActive: true`
  // forever if the platform's SESSION_EXPIRY_HOURS policy is "Never" (0),
  // with no background sweep to catch it either. AuthService.login() checks
  // BOTH: a DB-active session with nobody actually connected to approve it
  // isn't a real "someone else is signed in" case — it's a permanently
  // unapprovable dead end for whoever's trying to log back in, and letting
  // that block every future login is worse than the approval gate is worth.
  isUserConnected(userId: string): boolean {
    // `this.server` is typed as the top-level socket.io `Server`, where the
    // real room registry lives at `.sockets.adapter.rooms` (`.sockets` is
    // the DEFAULT `/` namespace's own Namespace object). But this gateway
    // declares `namespace: '/realtime'` — NestJS actually injects the
    // `/realtime` Namespace itself into `@WebSocketServer() server` for a
    // namespaced gateway, not the bare top-level Server, so `.sockets` is
    // undefined on it at runtime (a Namespace has no `.sockets` sub-
    // property) and that chain threw a raw TypeError that login()'s
    // catch-all swallowed into an opaque 500 for every account with a
    // pre-existing active session. The real object DOES have `.adapter`
    // directly (same one `.to()`/`broadcast()` already route through
    // above) — TS just doesn't know that, since it's still trusting the
    // `Server` type annotation over the actual `Namespace` shape NestJS
    // hands over here, hence the cast. Wrapped defensively too: this is a
    // login-GATING check, not the login itself, so any future error here
    // should fail toward the conservative pre-existing behavior (assume
    // connected, ask for approval) rather than crash the whole request.
    try {
      const room = (this.server as any).adapter?.rooms?.get(`user:${userId}`);
      return !!room && room.size > 0;
    } catch (e) {
      this.logger.warn(`[isUserConnected] Failed to check presence for ${userId}: ${e instanceof Error ? e.message : String(e)}`);
      return true;
    }
  }
}
