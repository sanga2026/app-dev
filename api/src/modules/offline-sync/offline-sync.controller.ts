import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ArrayMaxSize, IsArray, IsUUID } from 'class-validator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserEntity } from '../users/entities/user.entity';
import { SystemMessageService } from '../system-messages/system-message.service';
import { OfflineSyncService } from './offline-sync.service';
import { ListOfflineEntriesQueryDto, RejectOfflineEntryDto, SyncOfflineEntryDto, SyncOfflineRecordDto } from './dto/offline-entry.dto';

class OutcomesDto {
  @IsArray()
  @ArrayMaxSize(200)
  @IsUUID('4', { each: true })
  ids: string[];
}

/** A PC coming back online sends its whole waiting list one entry at a time —
 *  far more than the normal 120 requests a minute per person. */
const SYNC_THROTTLE = { global: { ttl: 60_000, limit: 600 } };

/**
 * The Offline counter — see docs/offline-mode.md.
 *
 * Permissions reuse the actions that already govern the same money online:
 * taking a deposit is Accounting → Create, a loan repayment is Loans → Repay,
 * and rejecting an entry (deciding cash taken will NOT be posted) is
 * Accounting → Reverse. "Post today" serves both kinds, so its route only
 * requires Accounting → View and the service checks Create or Repay for the
 * entry's kind (OfflineSyncService.postToday).
 */
@ApiTags('Offline counter')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('banks/:bankId/branches/:branchId/offline')
export class OfflineSyncController {
  constructor(
    private readonly svc: OfflineSyncService,
    private readonly messages: SystemMessageService,
  ) {}

  private lang(user: UserEntity, header?: string) {
    return this.messages.resolveRequestLanguage(user, header);
  }

  @Get('snapshot')
  @RequirePermissions('accounting', 'read')
  @ApiOperation({ summary: "The branch's accounts and running loans, saved on the PC for use without internet" })
  snapshot(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.svc.snapshot(bankId, branchId, user);
  }

  @Put('entries/deposit/:id')
  @RequirePermissions('accounting', 'create')
  @Throttle(SYNC_THROTTLE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Send one deposit or pigmy collection taken offline (safe to repeat)' })
  syncDeposit(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: SyncOfflineEntryDto,
    @CurrentUser() user: UserEntity,
    @Headers('x-language') lang?: string,
  ) {
    return this.svc.syncEntry('DEPOSIT', bankId, branchId, id, dto, user, this.lang(user, lang));
  }

  @Put('entries/repayment/:id')
  @RequirePermissions('loans', 'repay')
  @Throttle(SYNC_THROTTLE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Send one loan repayment taken offline (safe to repeat)' })
  syncRepayment(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: SyncOfflineEntryDto,
    @CurrentUser() user: UserEntity,
    @Headers('x-language') lang?: string,
  ) {
    return this.svc.syncEntry('LOAN_REPAYMENT', bankId, branchId, id, dto, user, this.lang(user, lang));
  }

  @Put('entries/customer/:id')
  @RequirePermissions('customers', 'create')
  @Throttle(SYNC_THROTTLE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Send one new customer added offline (safe to repeat)' })
  syncCustomer(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: SyncOfflineRecordDto,
    @CurrentUser() user: UserEntity,
    @Headers('x-language') lang?: string,
  ) {
    return this.svc.syncRecord('CUSTOMER', bankId, branchId, id, dto, user, this.lang(user, lang));
  }

  @Put('entries/account/:id')
  @RequirePermissions('accounting', 'create')
  @Throttle(SYNC_THROTTLE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Send one account opened offline (safe to repeat)' })
  syncAccount(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: SyncOfflineRecordDto,
    @CurrentUser() user: UserEntity,
    @Headers('x-language') lang?: string,
  ) {
    return this.svc.syncRecord('ACCOUNT_OPEN', bankId, branchId, id, dto, user, this.lang(user, lang));
  }

  @Post('entries/outcomes')
  @RequirePermissions('accounting', 'read')
  @Throttle(SYNC_THROTTLE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "What became of this person's own offline entries" })
  outcomes(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() dto: OutcomesDto,
    @CurrentUser() user: UserEntity,
    @Headers('x-language') lang?: string,
  ) {
    return this.svc.outcomes(bankId, branchId, dto.ids, user, this.lang(user, lang));
  }

  @Get('entries')
  @RequirePermissions('accounting', 'read')
  @ApiOperation({ summary: 'Offline entries sent in for this branch (review list)' })
  list(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Query() q: ListOfflineEntriesQueryDto,
    @CurrentUser() user: UserEntity,
    @Headers('x-language') lang?: string,
  ) {
    return this.svc.list(bankId, branchId, user, q, this.lang(user, lang));
  }

  @Post('entries/:id/post-today')
  @RequirePermissions('accounting', 'read') // + Create or Repay by kind, checked in the service
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Post an entry that needs review, dated today' })
  postToday(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
    @Headers('x-language') lang?: string,
  ) {
    return this.svc.postToday(bankId, branchId, id, user, this.lang(user, lang));
  }

  @Post('entries/:id/reject')
  @RequirePermissions('accounting', 'reverse')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Decide an entry that needs review will not be posted (reason required)' })
  reject(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectOfflineEntryDto,
    @CurrentUser() user: UserEntity,
    @Headers('x-language') lang?: string,
  ) {
    return this.svc.reject(bankId, branchId, id, dto.reason, user, this.lang(user, lang));
  }
}
