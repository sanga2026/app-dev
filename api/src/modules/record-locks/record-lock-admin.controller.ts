import {
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserEntity } from '../users/entities/user.entity';
import { RecordLockService } from './record-lock.service';

/**
 * SELF-SERVICE STUCK-LOCK RECOVERY — deliberately a SEPARATE controller from
 * RecordLockController (the acquire/heartbeat/release hot path), which is
 * intentionally guard-less for performance/billing reasons — see that
 * controller's own class comment. These two endpoints are a genuine,
 * low-traffic admin action (Bank Admin/Branch Manager/platform staff
 * checking for and clearing a stuck lock), so they go through the normal
 * PermissionsGuard/RequirePermissions/UsageMeterInterceptor path like any
 * other admin screen.
 */
@ApiTags('Record Locks (Admin)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('record-locks-admin')
export class RecordLockAdminController {
  constructor(private readonly recordLockService: RecordLockService) {}

  @Get()
  @RequirePermissions('record-locks', 'read')
  @ApiOperation({
    summary:
      "List every currently-held record lock in the caller's own scope, flagged stale/not",
  })
  async list(@CurrentUser() user: UserEntity) {
    const data = await this.recordLockService.listLocksForScope({
      bankId: user.bankId ?? null,
      branchId: user.branchId ?? null,
    });
    return { success: true, data };
  }

  @Delete(':id')
  @RequirePermissions('record-locks', 'update')
  @ApiOperation({
    summary: 'Unlock a record now (also while it is still being edited)',
  })
  async forceRelease(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    const released = await this.recordLockService.forceRelease(id, {
      bankId: user.bankId ?? null,
      branchId: user.branchId ?? null,
    }, user);
    return {
      success: true,
      message: `Unlocked — '${released.lockedByName}' had it open.`,
      data: released,
    };
  }
}
