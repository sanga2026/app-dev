import {
  Controller,
  Post,
  Body,
  Param,
  Get,
  Patch,
  Query,
  UseGuards,
  ParseUUIDPipe,
  BadRequestException,
  Logger,
  HttpException,
  DefaultValuePipe,
  ParseIntPipe,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { WithdrawLoanDto, ResubmitLoanDto } from './dto/loan-workflow.dto';
import { UpdateLoanApplicationDto } from './dto/update-loan-application.dto';
import { SaveCustomValuesDto } from '../custom-fields/dto/save-custom-values.dto';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserEntity } from '../users/entities/user.entity';
import { MakerCheckerService } from './maker-checker.service';
import { LoanApplicationEntity } from '../loans/entities/loan-application.entity';
import { RejectRequestDto } from './dto/reject-request.dto';
import { UpdateLoanGuarantorsDto } from '../loans/dto/update-loan-guarantors.dto';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { getErrorMessage } from '../../common/utils/error-handler.util';
import { CodedInternalServerErrorException } from '../../common/utils/coded-exception.util';
import { BankingMessagesService } from '../message-templates/banking-messages.service';

@ApiTags('Maker-Checker Workflow')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('maker-checker')
export class MakerCheckerController {
  private readonly logger = new Logger(MakerCheckerController.name);

  constructor(
    private readonly makerCheckerService: MakerCheckerService,
    private readonly bankingMessages: BankingMessagesService,
  ) {}

  @Post('create')
  @RequirePermissions('loans', 'create')
  @ApiOperation({ summary: 'Create a new loan application (Maker)' })
  async create(@Body() createDto: any, @CurrentUser() user: UserEntity) {
    try {
      // 🛡️ TENANT SCOPE: the same guard `loans/onboarding/initiate` applies —
      // a bankId/branchId supplied in the body must actually belong to the
      // requester (or be forced onto their own tenant), never trusted as-is.
      const bankId = TenantScope.resolveBankScope(user, createDto.data?.bankId);
      TenantScope.assertBranchAccess(
        user,
        bankId,
        createDto.data?.branchId,
        'this branch',
      );

      return await this.makerCheckerService.createRequest(
        createDto.entityName,
        {
          ...createDto.data,
          bankId,
          notes: createDto.notes,
          makerId: user.id,
        },
      );
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new BadRequestException(error.message);
    }
  }

  @Get('my-tasks')
  @RequirePermissions('loans', 'read')
  @ApiOperation({
    summary:
      "Fetch the current user's approver queue: pending loans awaiting their action, plus their own approval/rejection history",
  })
  async getMyTasks(
    @Query('status') status: string,
    @CurrentUser() user: UserEntity,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('search') search?: string,
  ) {
    return await this.makerCheckerService.getMyTasks(
      user,
      status,
      limit,
      offset,
      search,
    );
  }

  @Patch('approve/:id')
  @RequirePermissions('loans', 'approve')
  @ApiOperation({ summary: 'Approve a pending loan application (Checker)' })
  async approve(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: any,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.makerCheckerService.approveRequest(id, body, user);
  }

  // Gated on 'disburse' here (the money-moving half); the 'approve' half is
  // checked inside the service, but only when the loan is actually still
  // PENDING and this call would really approve it. @RequirePermissions takes
  // a single action, so the two can't both be expressed on the route — and
  // this split is the correct one anyway: it must never become a way for an
  // approver WITHOUT disburse rights to pay money out.
  @Patch('approve-and-disburse/:id')
  @RequirePermissions('loans', 'disburse')
  @ApiOperation({
    summary:
      'Approve a pending loan AND disburse it in one atomic step — either both happen or neither does',
  })
  async approveAndDisburse(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: any,
    @CurrentUser() user: UserEntity,
  ) {
    const result = await this.makerCheckerService.approveAndDisburseRequest(id, body, user);
    // Message to the member once this is saved (Messages page).
    this.bankingMessages.loanDisbursed(user.bankId ?? null, id);
    return result;
  }

  @Patch('reject/:id')
  @RequirePermissions('loans', 'reject')
  @ApiOperation({
    summary:
      'Reject a pending loan application (Checker) — a reason is mandatory',
  })
  async reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: RejectRequestDto,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.makerCheckerService.rejectRequest(id, body.reason, user);
  }

  /**
   * The branch taking its own PENDING application back.
   *
   * Gated on 'withdraw', NOT on 'approve'/'reject': this is a maker act, done
   * by the people who raised it, and a branch must be able to retract its own
   * work without holding authority over anybody else's.
   */
  @Patch('withdraw/:id')
  @RequirePermissions('loans', 'withdraw')
  @ApiOperation({
    summary: 'Withdraw a pending loan application (Maker) — a reason is optional',
  })
  async withdraw(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: WithdrawLoanDto,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.makerCheckerService.withdrawRequest(id, body?.reason, user);
  }

  /**
   * A rejected or withdrawn application going back for another look.
   *
   * Its own action, deliberately withheld from the roles that reject: letting
   * a rejector reset their own rejection would make the decision meaningless.
   */
  @Patch('resubmit/:id')
  @RequirePermissions('loans', 'resubmit')
  @ApiOperation({
    summary:
      'Resubmit a rejected or withdrawn loan application for approval (Maker) — re-routes to whoever approves it now',
  })
  async resubmit(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ResubmitLoanDto,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.makerCheckerService.resubmitRequest(id, body?.note, user);
  }

  /**
   * Correcting an application before it goes back for approval.
   *
   * Gated on 'loans:update' — the same action that already governs editing an
   * application's guarantors. Deliberately NOT 'approve': changing what is
   * being asked for is maker work, and the approver's job is to decide on it.
   */
  @Patch('application/:id')
  @RequirePermissions('loans', 'update')
  @ApiOperation({
    summary:
      'Edit a pending, rejected or withdrawn application — product, amount, tenure, guarantors — and optionally send it straight back for approval',
  })
  async updateApplication(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateLoanApplicationDto,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.makerCheckerService.updateApplication(id, body, user);
  }

  /** The bank's own extra fields on a loan — editable at any stage. */
  @Patch('application/:id/custom-fields')
  @RequirePermissions('loans', 'update')
  @ApiOperation({ summary: "Save a loan's custom field values" })
  async updateLoanCustomFields(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SaveCustomValuesDto,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.makerCheckerService.updateLoanCustomFields(id, body.values, user);
  }

  @Patch('disburse/:id')
  @RequirePermissions('loans', 'disburse')
  @ApiOperation({ summary: 'Disburse an approved loan (Finance)' })
  async disburse(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: any,
    @CurrentUser() user: UserEntity,
  ) {
    const result = await this.makerCheckerService.disburseRequest(id, body, user);
    // Message to the member once this is saved (Messages page).
    this.bankingMessages.loanDisbursed(user.bankId ?? null, id);
    return result;
  }

  @Patch('repay/:id')
  @RequirePermissions('loans', 'repay')
  @ApiOperation({
    summary:
      'Record a repayment against a disbursed loan — clears accrued interest first, then reduces principal',
  })
  async repay(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: any,
    @CurrentUser() user: UserEntity,
  ) {
    const result = await this.makerCheckerService.recordRepayment(id, body, user);
    // Message to the member once this is saved (Messages page).
    this.bankingMessages.loanRepayment(user.bankId ?? null, id);
    return result;
  }

  @Patch('settle/:id')
  @RequirePermissions('loans', 'repay')
  @ApiOperation({
    summary:
      'Close out a disbursed loan — FULL (pay everything and close), INTEREST_ONLY, or PRINCIPAL_ONLY, all amounts computed server-side',
  })
  async settle(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: any,
    @CurrentUser() user: UserEntity,
  ) {
    const result = await this.makerCheckerService.settleLoan(id, body, user);
    // Message to the member once this is saved (Messages page).
    this.bankingMessages.loanRepayment(user.bankId ?? null, id);
    return result;
  }

  @Patch('guarantors/:id')
  @RequirePermissions('loans', 'update')
  @ApiOperation({
    summary:
      'Full-replace a loan application\'s guarantors — PENDING/APPROVED needs loans:update, DISBURSED needs the stricter loans:editTerms (enforced in the service); CLOSED/REJECTED loans reject any edit',
  })
  async updateGuarantors(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateLoanGuarantorsDto,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.makerCheckerService.updateLoanGuarantors(id, body, user);
  }

  @Get('pending')
  @RequirePermissions('loans', 'read')
  @ApiOperation({
    summary: 'List pending loan applications for checker review',
  })
  async getPendingRequests(@CurrentUser() user: UserEntity) {
    try {
      // 🛡️ Force branchId for a branch-tier checker (L3/L4) — otherwise
      // their pending-review queue silently included every OTHER branch's
      // pending loan applications in the same bank, not just their own.
      const branchId = TenantScope.resolveBranchScope(user);
      return await this.makerCheckerService.searchRequests(
        LoanApplicationEntity,
        {
          status: 'PENDING',
          bankId: user.bankId ?? '',
          ...(branchId ? { branchId } : {}),
        },
      );
    } catch (error) {
      this.logger.error(
        `[GET_PENDING_REQUESTS_FAILED]: ${getErrorMessage(error)}`,
      );
      throw new CodedInternalServerErrorException(
        'LOANS.PENDING_REQUESTS_FETCH_FAILED',
        'Failed to fetch pending requests.',
      );
    }
  }

  @Get(':id/closure-preview')
  @RequirePermissions('loans', 'read')
  @ApiOperation({
    summary:
      'Preview what a customer would owe to fully close this loan N days from now (principal + projected interest + foreclosure charge)',
  })
  async getClosurePreview(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('days', new DefaultValuePipe(0), ParseIntPipe) days: number,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.makerCheckerService.getClosurePreview(id, days, user);
  }

  @Get(':id')
  @RequirePermissions('loans', 'read')
  @ApiOperation({ summary: 'Get loan application detail' })
  async getRequestById(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
  ) {
    return await this.makerCheckerService.getLoanDetail(id, user);
  }

  @Get(':id/change-log')
  @RequirePermissions('loans', 'read')
  @ApiOperation({ summary: "This loan application's own status-transition history" })
  async getChangeLog(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserEntity,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    const { data, total } = await this.makerCheckerService.getLoanChangeLog(id, user, { limit, offset, dateFrom, dateTo });
    return { success: true, data, total };
  }
}

/**
 * Global "all loan applications" surface — no bankId/branchId in the path. A
 * Platform Owner sees every bank's loans (optionally narrowed with ?bankId=), a
 * Bank Admin sees their own bank's loans across every branch (optionally
 * narrowed with ?branchId=). A branch-scoped viewer is refused — same
 * reasoning as the equivalent global customers/accounts/transactions endpoints.
 */
@ApiTags('Loans (Global)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('loans')
export class LoansGlobalController {
  constructor(private readonly makerCheckerService: MakerCheckerService) {}

  @Get()
  @RequirePermissions('loans', 'read')
  @ApiOperation({
    summary:
      'List loan applications across banks/branches (platform + bank-wide viewers only)',
  })
  async findAllGlobal(
    @CurrentUser() user: UserEntity,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('bankId') bankId?: string,
    @Query('branchId') branchId?: string,
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('loanType') loanType?: string,
  ) {
    TenantScope.assertBankOrPlatformStaff(user, 'The cross-bank loans view');
    return this.makerCheckerService.findAllGlobal(user, {
      limit,
      offset,
      search,
      status,
      loanType,
      bankId,
      branchId,
    });
  }
}

/**
 * Branch-scoped "Manage Loans" surface — the equivalent of
 * LoansGlobalController above for a Branch Manager/Staff, who
 * assertBankOrPlatformStaff refuses on the flat /loans route (same
 * reasoning as the branch-nested accounts/customers/transactions
 * controllers: a branch-scoped viewer gets their OWN branch's book, never
 * a cross-branch list). Reuses MakerCheckerService.findAllGlobal() as-is —
 * it already scopes to `user.bankId` for any non-platform caller and
 * already accepts a `branchId` filter, so forcing both from the URL path
 * (validated via assertBranchAccess, never trusted from a query param)
 * is all that's needed; no new query-building logic required.
 */
@ApiTags('Branch Loans')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('banks/:bankId/branches/:branchId/loans')
export class BranchLoansController {
  constructor(private readonly makerCheckerService: MakerCheckerService) {}

  /**
   * What this branch has to lend with, and which ledger heads a disbursement
   * deduction may credit — read by the Apply for Loan and Approve & Disburse
   * modals so the figures are on screen before anyone commits.
   */
  @Get('funding-context')
  @RequirePermissions('loans', 'read')
  @ApiOperation({
    summary: "This branch's lendable funds and the heads a loan deduction may credit",
  })
  async fundingContext(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @CurrentUser() user: UserEntity,
  ) {
    return this.makerCheckerService.fundingContext(bankId, branchId, user);
  }

  @Get()
  @RequirePermissions('loans', 'read')
  @ApiOperation({ summary: 'List loan applications at this branch' })
  async findAllForBranch(
    @Param('bankId', ParseUUIDPipe) bankId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @CurrentUser() user: UserEntity,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe) offset: number,
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('loanType') loanType?: string,
  ) {
    TenantScope.assertBranchAccess(
      user,
      bankId,
      branchId,
      'loans for this branch',
    );
    return this.makerCheckerService.findAllGlobal(user, {
      limit,
      offset,
      search,
      status,
      loanType,
      bankId,
      branchId,
    });
  }
}
