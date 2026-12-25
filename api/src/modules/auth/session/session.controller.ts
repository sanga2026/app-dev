import { Controller, Get, Delete, Param, Query, Req, UseGuards } from '@nestjs/common';
import { SessionService } from './session.service';
import { JwtAuthGuard } from '../guards/jwt-auth.guard';
@Controller('sessions')
@UseGuards(JwtAuthGuard)
export class SessionController {
  constructor(private readonly sessionService: SessionService) {}

  // modules/session/session.controller.ts

  @Get()
  @UseGuards(JwtAuthGuard)
  async getMySessions(
    @Query('limit') limit: string,
    @Query('offset') offset: string,
    @Req() req: any,
  ) {
    // 🔢 Hacker-Free Parsing — same bounds-checking convention as
    // AuditController.getUserLogs (fallback 10/0, capped at 100).
    const parsedLimit = Math.min(parseInt(limit, 10) || 10, 100);
    const parsedOffset = parseInt(offset, 10) || 0;

    const { data, total } = await this.sessionService.findAllByUserId(
      req.user.id,
      req.headers['user-agent'], // 👈 This was likely missing or misspelled
      req.ip || req.connection.remoteAddress, // 👈 This was likely missing
      parsedLimit,
      parsedOffset,
    );

    return {
      success: true,
      data,
      meta: {
        total,
        limit: parsedLimit,
        offset: parsedOffset,
        hasMore: parsedOffset + data.length < total,
      },
    };
  }

  /** This user's trusted devices (Profile -> Active sessions). */
  @Get('devices')
  async myDevices(@Req() req: any) {
    return { success: true, data: await this.sessionService.listTrustedDevices(req.user.id, req.user.sessionId) };
  }

  /** Stop trusting a device: it is signed out and must be approved again. */
  @Delete('devices/:id')
  async removeDevice(@Param('id') id: string, @Req() req: any) {
    await this.sessionService.revokeTrustedDevice(id, req.user.id);
    return { success: true };
  }

  @Delete(':id')
  async revokeSession(@Param('id') sessionId: string, @Req() req: any) {
    return this.sessionService.revoke(sessionId, req.user.id);
  }
}
