import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserEntity } from '../users/entities/user.entity';
import { RecordLockService } from './record-lock.service';
import {
  AcquireLockDto,
  HeartbeatLockDto,
  ReleaseLockDto,
} from './dto/record-lock.dto';

/**
 * Deliberately `JwtAuthGuard` only — no `PermissionsGuard`/`@RequirePermissions`.
 * This controller is inert bookkeeping ("who has this record open right
 * now"), not an access-control boundary: the real authorization for
 * actually reading/writing a record already lives on that record's own
 * endpoint (tenant scope + resource permission), which re-checks
 * independently regardless of what happens here. Skipping PermissionsGuard
 * also means UsageMeterInterceptor never bills these calls (it only fires
 * when PermissionsGuard sets req.meteredResource) — keep it that way; don't
 * add @RequirePermissions here later without re-checking that.
 */
@ApiTags('Record Locks')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('record-locks')
export class RecordLockController {
  constructor(private readonly recordLockService: RecordLockService) {}

  @Post('acquire')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Claim the edit lock on a record (or renew your own)',
  })
  async acquire(@Body() dto: AcquireLockDto, @CurrentUser() user: UserEntity) {
    const lock = await this.recordLockService.acquire(
      dto.resource,
      dto.entityId,
      user,
      dto.displayName,
      dto.bankId,
      dto.branchId,
    );
    return { success: true, data: lock };
  }

  @Post('heartbeat')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Keep an already-claimed edit lock alive' })
  async heartbeat(
    @Body() dto: HeartbeatLockDto,
    @CurrentUser() user: UserEntity,
  ) {
    const lock = await this.recordLockService.heartbeat(
      dto.resource,
      dto.entityId,
      user,
      dto.displayName,
    );
    return { success: true, data: lock };
  }

  @Post('release')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Release the edit lock on a record' })
  async release(@Body() dto: ReleaseLockDto, @CurrentUser() user: UserEntity) {
    await this.recordLockService.release(dto.resource, dto.entityId, user);
    return { success: true };
  }
}
