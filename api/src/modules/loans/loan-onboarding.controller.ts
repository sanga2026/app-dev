import {
  Controller,
  Post,
  Body,
  Get,
  Query,
  UseGuards,
  Logger,
  HttpException,
} from '@nestjs/common';
import {
  CodedBadRequestException,
  CodedInternalServerErrorException,
  CodedNotFoundException,
} from '../../common/utils/coded-exception.util';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import {
  resolveLoanDeductions,
  totalDeductions,
} from './loan-deduction.util';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserEntity } from '../users/entities/user.entity';
import { MakerCheckerService } from '../maker-checker/maker-checker.service';
import { LoanApplicationEntity } from './entities/loan-application.entity';
import { SearchLoanDto } from './dto/search-loan.dto';
import { CreateLoanApplicationDto } from './dto/create-loan-application.dto';
import { getErrorMessage } from '../../common/utils/error-handler.util';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import {
  AccountEntity,
  AccountType,
  AccountStatus,
} from '../accounting/entities/account.entity';
import {
  AccountProductEntity,
  ProductCategory,
} from '../account-products/entities/account-product.entity';
import { BankEntity } from '../banks/entities/bank.entity';
import { BranchEntity } from '../branches/entities/branch.entity';
import { BankDeployment } from '../../common/utils/bank-deployment.util';
import { CustomFieldsService } from '../custom-fields/custom-fields.service';
import { CustomFieldEntityType } from '../custom-fields/entities/custom-field-definition.entity';

// Max % of a linked deposit's current balance a Loan Against Deposit product
// can lend against — leaves a buffer so the deposit's value never dips below
// the outstanding loan even after typical interest accrual.
const LOAN_AGAINST_DEPOSIT_MAX_LTV = 0.9;

@ApiTags('Loan Onboarding')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('loans/onboarding')
export class LoanOnboardingController {
  private readonly logger = new Logger(LoanOnboardingController.name);

  constructor(
    private readonly makerCheckerService: MakerCheckerService,
    @InjectRepository(AccountEntity)
    private readonly accountRepo: Repository<AccountEntity>,
    @InjectRepository(AccountProductEntity)
    private readonly accountProductRepo: Repository<AccountProductEntity>,
    @InjectRepository(BankEntity)
    private readonly bankRepo: Repository<BankEntity>,
    @InjectRepository(BranchEntity)
    private readonly branchRepo: Repository<BranchEntity>,
    private readonly customFieldsService: CustomFieldsService,
  ) {}

  @Post('initiate')
  @RequirePermissions('loans', 'create')
  @ApiOperation({ summary: 'Initiate a new loan application' })
  async initiateLoan(
    @Body() loanApplicationDto: CreateLoanApplicationDto,
    @CurrentUser() user: UserEntity,
  ) {
    try {
      const bankId = loanApplicationDto.bankId ?? user.bankId;
      if (!bankId) {
        throw new CodedBadRequestException('LOANS.BANK_ID_REQUIRED_LABEL', 'Bank Identifier (bankId) is required.');
      }
      TenantScope.assertBranchAccess(
        user,
        bankId,
        loanApplicationDto.branchId,
        'this branch',
      );
      // The bank's own custom fields for loans — checked first.
      const customFields = await this.customFieldsService.cleanForCreate(
        bankId, CustomFieldEntityType.LOAN, loanApplicationDto.customFields,
      );

      // 🛡️ Bank+branch operational gate — loan applications had NO
      // enforcement here at all before the 2026-08 deployment redesign
      // (only tenant-scope authorization via assertBranchAccess() above).
      const [bank, branch] = await Promise.all([
        this.bankRepo.findOne({ where: { id: bankId } }),
        this.branchRepo.findOne({ where: { id: loanApplicationDto.branchId } }),
      ]);
      if (!bank) {
        throw new CodedNotFoundException('LOANS.BANK_NOT_FOUND', 'Parent bank was not found.');
      }
      if (!branch) {
        throw new CodedNotFoundException('LOANS.BRANCH_NOT_FOUND', 'Branch was not found.');
      }
      BankDeployment.assertBranchOperational(bank, branch);

      // 🛡️ See BankDeployment.assertBranchStaffed()'s own doc comment — a
      // branch's activation is permanent even after it loses all its
      // staff, so this is checked separately from assertBranchOperational()
      // above.
      const activeStaffCount = await this.branchRepo.manager.count(UserEntity, {
        where: { branchId: branch.id, isActive: true },
      });
      BankDeployment.assertBranchStaffed(branch, activeStaffCount > 0);

      this.logger.log(
        `Initiating loan by ${user.email} at Branch: ${loanApplicationDto.branchId}`,
      );

      // A chosen product authoritatively governs loanType/interestRate and
      // the requestedAmount/termInMonths bounds — the client's own values for
      // these are only ever a UX convenience/pre-fill and must not be trusted
      // as-is, the same principle as every other maker-checker resource here.
      // Loan products live in AccountProductEntity (LOAN category) — either
      // bank-scoped or a platform-level template (bankId null), same pattern
      // as deposit products.
      let { loanType, interestRate } = loanApplicationDto;
      // What the society actually calls this loan. The default note used to
      // read "Initiated: PERSONAL_LOAN" — the internal ledger type, which is
      // the same for every product a bank files under it and means nothing to
      // the staff reading the application.
      let productName: string | null = null;
      if (loanApplicationDto.productId) {
        const product = await this.accountProductRepo.findOne({
          where: [
            {
              id: loanApplicationDto.productId,
              bankId,
              productCategory: ProductCategory.LOAN,
            },
            {
              id: loanApplicationDto.productId,
              bankId: null as any,
              productCategory: ProductCategory.LOAN,
            },
          ],
        });
        if (!product) {
          throw new CodedBadRequestException(
            'LOANS.PRODUCT_NOT_FOUND',
            'The selected loan product was not found for this bank.',
          );
        }
        if (!product.isActive) {
          throw new CodedBadRequestException(
            'LOANS.PRODUCT_NO_LONGER_ACTIVE',
            'The selected loan product is no longer active.',
          );
        }
        if (
          product.minLoanAmount != null &&
          Number(loanApplicationDto.requestedAmount) <
            Number(product.minLoanAmount)
        ) {
          throw new CodedBadRequestException(
            'LOANS.AMOUNT_BELOW_MINIMUM',
            `Requested amount is below this product's minimum of ${product.minLoanAmount}.`,
            { min: product.minLoanAmount },
          );
        }
        if (
          product.maxLoanAmount != null &&
          Number(loanApplicationDto.requestedAmount) >
            Number(product.maxLoanAmount)
        ) {
          throw new CodedBadRequestException(
            'LOANS.AMOUNT_ABOVE_MAXIMUM',
            `Requested amount exceeds this product's maximum of ${product.maxLoanAmount}.`,
            { max: product.maxLoanAmount },
          );
        }
        if (
          product.minTenureMonths != null &&
          loanApplicationDto.termInMonths < product.minTenureMonths
        ) {
          throw new CodedBadRequestException(
            'LOANS.TERM_BELOW_MINIMUM_LABEL',
            `Term must be at least ${product.minTenureMonths} months for this product.`,
            { min: product.minTenureMonths },
          );
        }
        if (
          product.maxTenureMonths != null &&
          loanApplicationDto.termInMonths > product.maxTenureMonths
        ) {
          throw new CodedBadRequestException(
            'LOANS.TERM_ABOVE_MAXIMUM_LABEL',
            `Term cannot exceed ${product.maxTenureMonths} months for this product.`,
            { max: product.maxTenureMonths },
          );
        }
        // The real ledger type (PERSONAL_LOAN/HOME_LOAN/LOAN_AGAINST_DEPOSIT/
        // etc.) — not productCode, which may carry a subtype suffix
        // (e.g. "PERSONAL_LOAN_2") that wouldn't map back to an AccountType.
        loanType = product.accountType;
        interestRate = Number(product.interestRate ?? interestRate);
        productName = product.productName ?? null;
      }

      // Surety/guarantor coverage — real cooperative-bank practice for any
      // UNSECURED loan. LOAN_AGAINST_DEPOSIT is the one exemption: the
      // linked deposit's own lien already covers the exposure, so a personal
      // guarantor adds nothing there. Checked here (not as a DTO decorator)
      // because it needs the resolved loanType, only known once the product
      // lookup above has run.
      this.validateGuarantors(loanApplicationDto, loanType);

      // Loan Against Deposit: the linked FD/RD must belong to this customer
      // at this bank, be an active deposit account, and the requested amount
      // must stay within the LTV cap of its CURRENT balance — re-validated
      // again against the balance at disbursement time in case it moved.
      if (loanApplicationDto.linkedDepositAccountId) {
        const deposit = await this.accountRepo.findOne({
          where: { id: loanApplicationDto.linkedDepositAccountId, bankId },
        });
        if (!deposit) {
          throw new CodedBadRequestException(
            'LOANS.DEPOSIT_NOT_FOUND',
            'The selected deposit account was not found for this bank.',
          );
        }
        if (
          loanApplicationDto.customerId &&
          deposit.customerId !== loanApplicationDto.customerId
        ) {
          throw new CodedBadRequestException(
            'LOANS.DEPOSIT_WRONG_CUSTOMER',
            'The selected deposit account does not belong to this customer.',
          );
        }
        if (
          deposit.accountType !== AccountType.FIXED_DEPOSIT &&
          deposit.accountType !== AccountType.RECURRING_DEPOSIT
        ) {
          throw new CodedBadRequestException(
            'LOANS.REQUIRES_FD_OR_RD',
            'Loan Against Deposit requires a Fixed or Recurring Deposit account.',
          );
        }
        if (deposit.status !== AccountStatus.ACTIVE) {
          throw new CodedBadRequestException(
            'LOANS.DEPOSIT_NOT_ACTIVE',
            `The selected deposit account is ${deposit.status}, not ACTIVE.`,
            { status: deposit.status },
          );
        }
        const maxBorrowable =
          Number(deposit.currentBalance) * LOAN_AGAINST_DEPOSIT_MAX_LTV;
        if (Number(loanApplicationDto.requestedAmount) > maxBorrowable) {
          throw new CodedBadRequestException(
            'LOANS.EXCEEDS_DEPOSIT_LTV_LABEL',
            `Requested amount exceeds ${LOAN_AGAINST_DEPOSIT_MAX_LTV * 100}% of the linked deposit's balance (max borrowable: ₹${maxBorrowable.toFixed(2)}).`,
            { ltvPercent: LOAN_AGAINST_DEPOSIT_MAX_LTV * 100, maxBorrowable: maxBorrowable.toFixed(2) },
          );
        }
      }

      // Deductions the branch wants held back from the payout (building
      // fund, welfare fund, ...). Validated against the bank's LIVE chart
      // here rather than as a DTO decorator, because the rule that matters —
      // never a member-account control head — can only be answered from the
      // database. Re-validated again at disbursement, since the chart may
      // move between application and payout and it is the payout that
      // actually posts.
      const deductions = await resolveLoanDeductions(
        this.accountRepo.manager,
        bankId,
        loanApplicationDto.deductions,
      );
      // Only the deductions are checked here. Processing fee and share credit
      // are the product's to compute and the disburser's to override, so the
      // authoritative "everything held back must leave something for the
      // borrower" check belongs at disbursement, where all three are known.
      const deductionTotal = totalDeductions(deductions);
      if (deductionTotal >= Number(loanApplicationDto.requestedAmount)) {
        throw new CodedBadRequestException(
          'LOANS.DEDUCTIONS_EXCEED_AMOUNT',
          `The deductions come to ₹${deductionTotal.toFixed(2)}, which leaves the borrower nothing from a `
            + `₹${Number(loanApplicationDto.requestedAmount).toFixed(2)} loan. Reduce them, or raise the amount.`,
          { deductionTotal: deductionTotal.toFixed(2) },
        );
      }

      return await this.makerCheckerService.createRequest(
        LoanApplicationEntity,
        {
          ...loanApplicationDto,
          customFields: Object.keys(customFields).length ? customFields : null,
          loanType,
          interestRate,
          makerId: user.id,
          bankId,
          // Stored stripped back to head + amount: the resolved code and name
          // are for this response only, and must not be frozen onto the loan
          // (see LoanApplicationEntity.deductions).
          deductions: deductions.map((d) => ({
            glAccountId: d.glAccountId,
            amount: d.amount,
          })),
          notes:
            loanApplicationDto.notes ?? `Initiated: ${productName ?? loanType}`,
        },
      );
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`Failed to initiate loan: ${getErrorMessage(error)}`);
      throw new CodedInternalServerErrorException('LOANS.INITIATE_FAILED_GENERIC', getErrorMessage(error));
    }
  }

  // Guarantors are mandatory (≥1) for every loan EXCEPT LOAN_AGAINST_DEPOSIT,
  // and their guaranteedAmount must collectively sum to exactly the
  // requestedAmount — see LoanGuarantorEntity's own doc comment. A small
  // floating-point tolerance absorbs rounding from repeated division (e.g.
  // splitting ₹1,00,000 three ways).
  private validateGuarantors(
    dto: CreateLoanApplicationDto,
    loanType: string,
  ): void {
    if (loanType === AccountType.LOAN_AGAINST_DEPOSIT) return;

    if (!dto.guarantors || dto.guarantors.length === 0) {
      throw new CodedBadRequestException(
        'LOANS.GUARANTORS_REQUIRED',
        'At least one guarantor is required for this loan.',
      );
    }
    const total = dto.guarantors.reduce(
      (sum, g) => sum + Number(g.guaranteedAmount),
      0,
    );
    if (Math.abs(total - Number(dto.requestedAmount)) > 0.01) {
      throw new CodedBadRequestException(
        'LOANS.GUARANTOR_AMOUNTS_MUST_MATCH_TOTAL',
        `Guarantor amounts (₹${total.toFixed(2)}) must add up to the requested amount (₹${Number(dto.requestedAmount).toFixed(2)}).`,
        { total: total.toFixed(2), requestedAmount: Number(dto.requestedAmount).toFixed(2) },
      );
    }
  }

  @Get('search')
  @RequirePermissions('loans', 'read')
  @ApiOperation({ summary: 'Search loan applications' })
  async searchLoans(
    @Query() filters: SearchLoanDto,
    @CurrentUser() user: UserEntity,
  ) {
    // 🛡️ Scope to the caller's own bank, and — critically — their own
    // branch too when they're branch-tier (L3/L4). Without the branchId
    // force, any branch-tier caller with no branchId query param saw every
    // OTHER branch's loan applications in the same bank; only an explicit
    // client-supplied branchId ever narrowed it, which a branch-scoped
    // caller would never have reason to send. Mirrors getLoanStats() below,
    // which already does this correctly.
    const scopedFilters = {
      ...filters,
      ...(user.bankId ? { bankId: user.bankId } : {}),
      ...(() => {
        const branchId = TenantScope.resolveBranchScope(user, filters.branchId);
        return branchId ? { branchId } : {};
      })(),
    };
    return await this.makerCheckerService.searchRequests(
      LoanApplicationEntity,
      scopedFilters,
    );
  }

  @Get('stats')
  @RequirePermissions('loans', 'read')
  @ApiOperation({ summary: 'Get loan portfolio statistics' })
  async getLoanStats(@CurrentUser() user: UserEntity) {
    // getVaultStats() only scopes when GIVEN a bankId/branchId — omitting
    // them (as this call previously did) returns the whole PLATFORM's
    // portfolio. Every role that holds `loans:read` (Bank Admin, Branch
    // Manager, Staff, Loan Officer, ...) was seeing every other bank's
    // aggregate loan counts/₹ totals too. Mirrors searchLoans() above for
    // the bank scope, plus branch-scoping a branch-level user the same way
    // every other stats/usage endpoint in this app does.
    return await this.makerCheckerService.getVaultStats(
      LoanApplicationEntity,
      user.bankId ?? undefined,
      user.branchId ?? undefined,
    );
  }
}
