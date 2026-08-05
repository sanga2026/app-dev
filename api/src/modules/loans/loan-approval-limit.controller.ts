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
import { LoanApprovalLimitsService } from './loan-approval-limit.service';
import {
  CreateLoanApprovalLimitDto,
  UpdateLoanApprovalLimitDto,
} from './dto/loan-approval-limit.dto';

/**
 * The branch's loan-approval "table" — which users can approve loans there and
 * up to what amount. Absence of any row for a branch means loans there
 * auto-approve on creation (see MakerCheckerService.createRequest).
 *
 * Gated by its own `loan-approval-limits` permission-matrix resource, kept
 * deliberately separate from `loans` — configuring WHO can approve loans is
 * a distinct, more sensitive concern than acting on loan applications
 * themselves. Previously piggybacked on `loans:update`, which meant any
 * role that could edit its OWN loan application (e.g. Branch Staff) could
 * also reconfigure the branch's entire approval structure.
 */
@ApiTags('Loan Approval Limits')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('banks/:bankId/branches/:branchId/loan-approval-limits')
export class LoanApprovalLimitsController {
  constructor(private readonly service: LoanApprovalLimitsService) {}

  @Get()
  @RequirePermissions('loan-approval-limits', 'read')
  @ApiOperation({ summary: "List a branch's configured loan approvers" })
  async findAll(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.service.findAllForBranch(bankId, branchId, user);
  }

  @Post()
  @RequirePermissions('loan-approval-limits', 'create')
  @ApiOperation({
    summary: 'Designate a user as a loan approver for this branch',
  })
  async create(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() dto: CreateLoanApprovalLimitDto,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.service.create(bankId, branchId, dto, user);
  }

  @Patch(':id')
  @RequirePermissions('loan-approval-limits', 'update')
  @ApiOperation({ summary: "Update an approver's limit or active status" })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateLoanApprovalLimitDto,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.service.update(id, dto, user);
  }

  @Delete(':id')
  @RequirePermissions('loan-approval-limits', 'delete')
  @ApiOperation({ summary: 'Remove an approver from this branch' })
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.service.remove(id, user);
  }
}
