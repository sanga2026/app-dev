// src/audit/audit.controller.ts
import {
  Controller,
  Get,
  Param,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuditService } from './audit.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CodedForbiddenException } from '../../common/utils/coded-exception.util';

// Note: PermissionsGuard is intentionally NOT applied here — this endpoint is
// self-service (view your own access logs) for every role, with cross-user
// access gated in-handler by the 'audit:read' permission. A blanket
// resource-matrix gate would block roles whose audit:read is false from ever
// viewing their own logs.
@UseGuards(JwtAuthGuard)
@Controller('audit')
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get('logs/:userId')
  async getUserLogs(
    @Param('userId') requestedUserId: string,
    @Query('limit') limit: string, // 📥 Incoming from Frontend params
    @Query('offset') offset: string, // 📥 Incoming from Frontend params
    @Query('search') search: string,
    @Req() req: any,
  ) {
    const loggedInUserId = req.user.id;
    const canViewOthersLogs = req.user.role?.permissions?.audit?.read === true;

    // 🛡️ SECURITY BARRIER (IDOR Protection): self-service always allowed,
    // cross-user access requires the 'audit:read' permission grant.
    if (loggedInUserId !== requestedUserId && !canViewOthersLogs) {
      throw new CodedForbiddenException(
        'AUDIT.UNAUTHORIZED_LOG_VIEW',
        'Security Violation: You are not authorized to view these access logs.',
      );
    }

    // 🔢 Parse and Validate Pagination (Hacker-Free Parsing)
    // We use a fallback (10 and 0) in case the frontend doesn't send them
    const parsedLimit = Math.min(parseInt(limit, 10) || 10, 100); // Max 100 to prevent DB stress
    const parsedOffset = parseInt(offset, 10) || 0;

    // Pass the parsed numbers to your Audit Service
    return this.auditService.getUserLogs(
      requestedUserId,
      parsedLimit,
      parsedOffset,
      req.user,
      search,
    );
  }
}
