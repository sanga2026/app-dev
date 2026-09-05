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
import { KycApproverService } from './kyc-approver.service';
import { CreateKycApproverDto, UpdateKycApproverDto } from './dto/kyc-approver.dto';

/**
 * The branch's KYC approval "table" — which users may clear customer KYC
 * there. Absence of any active row means new customers at that branch
 * auto-verify on creation, exactly as loans auto-approve at a branch with no
 * loan-approval table (see KycApproverEntity's own doc comment).
 *
 * Gated on the same `loan-approval-limits` matrix resource its loan twin uses,
 * deliberately: both tables answer the same class of question — "who is
 * authorised to sign off work at this branch" — and any role trusted to
 * configure one is trusted to configure the other. Keeping them on one
 * resource also means the single "Loan Approval Limits" screen that now hosts
 * both tabs is governed by one permission, not two that could drift apart and
 * leave half the screen unusable.
 */
@ApiTags('KYC Approvers')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('banks/:bankId/branches/:branchId/kyc-approvers')
export class KycApproverController {
  constructor(private readonly service: KycApproverService) {}

  @Get()
  @RequirePermissions('loan-approval-limits', 'read')
  @ApiOperation({ summary: "List a branch's configured KYC approvers" })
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
      'Staff at this branch who may be designated as KYC approvers (flagged, active, not already configured)',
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
  @ApiOperation({ summary: 'Designate a user as a KYC approver for this branch' })
  async create(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() dto: CreateKycApproverDto,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.service.create(bankId, branchId, dto, user);
  }

  @Patch(':id')
  @RequirePermissions('loan-approval-limits', 'update')
  @ApiOperation({ summary: "Pause or resume a KYC approver" })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateKycApproverDto,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.service.update(id, dto, user);
  }

  @Delete(':id')
  @RequirePermissions('loan-approval-limits', 'delete')
  @ApiOperation({ summary: 'Remove a KYC approver from this branch' })
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.service.remove(id, user);
  }
}
