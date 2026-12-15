import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  UseGuards,
  ParseUUIDPipe,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserEntity } from '../users/entities/user.entity';
import { VoucherApproverService } from './voucher-approver.service';
import {
  CreateVoucherApproverDto,
  UpdateVoucherApproverDto,
} from './dto/voucher-approver.dto';

/**
 * The branch's voucher approval "table" — who may pass a hand-entered
 * voucher into the books there. Absence of any active row means a voucher
 * raised at that branch posts straight away, exactly as loans auto-approve
 * and customers auto-verify at a branch with no table of their own (see
 * VoucherApproverEntity's doc comment).
 *
 * Gated on the same `loan-approval-limits` matrix resource its two twins use,
 * for the same reason they share it: all three answer "who is authorised to
 * sign off work at this branch", any role trusted to configure one is trusted
 * to configure the others, and the single screen that hosts all three tabs is
 * then governed by one permission rather than three that could drift apart
 * and leave part of the screen unusable.
 */
@ApiTags('Voucher Approvers')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('banks/:bankId/branches/:branchId/voucher-approvers')
export class VoucherApproverController {
  constructor(private readonly service: VoucherApproverService) {}

  @Get()
  @RequirePermissions('loan-approval-limits', 'read')
  @ApiOperation({ summary: "List a branch's configured voucher approvers" })
  async findAll(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.service.findAllForBranch(bankId, branchId, user);
  }

  @Get('eligible')
  @RequirePermissions('loan-approval-limits', 'read')
  @ApiOperation({
    summary:
      'Staff at this branch who may be designated (role permits approving vouchers, active, not already configured)',
  })
  async findEligible(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.service.findEligibleApprovers(bankId, branchId, user);
  }

  @Post()
  @RequirePermissions('loan-approval-limits', 'create')
  @ApiOperation({ summary: 'Designate a user as a voucher approver for this branch' })
  async create(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() dto: CreateVoucherApproverDto,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.service.create(bankId, branchId, dto, user);
  }

  @Patch(':id')
  @RequirePermissions('loan-approval-limits', 'update')
  @ApiOperation({ summary: 'Pause or resume a voucher approver' })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateVoucherApproverDto,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.service.update(id, dto, user);
  }

  @Delete(':id')
  @RequirePermissions('loan-approval-limits', 'delete')
  @ApiOperation({ summary: 'Remove a voucher approver from this branch' })
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.service.remove(id, user);
  }
}
