import {
  Controller,
  Post,
  Body,
  Get,
  Query,
  UseGuards,
  Logger,
  InternalServerErrorException,
  HttpException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../access-control/guards/permissions.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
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
        throw new BadRequestException('Bank Identifier (bankId) is required.');
      }
      TenantScope.assertBranchAccess(
        user,
        bankId,
        loanApplicationDto.branchId,
        'this branch',
      );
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
          throw new BadRequestException(
            'The selected loan product was not found for this bank.',
          );
        }
        if (!product.isActive) {
          throw new BadRequestException(
            'The selected loan product is no longer active.',
          );
        }
        if (
          product.minLoanAmount != null &&
          Number(loanApplicationDto.requestedAmount) <
            Number(product.minLoanAmount)
        ) {
          throw new BadRequestException(
            `Requested amount is below this product's minimum of ${product.minLoanAmount}.`,
          );
        }
        if (
          product.maxLoanAmount != null &&
          Number(loanApplicationDto.requestedAmount) >
            Number(product.maxLoanAmount)
        ) {
          throw new BadRequestException(
            `Requested amount exceeds this product's maximum of ${product.maxLoanAmount}.`,
          );
        }
        if (
          product.minTenureMonths != null &&
          loanApplicationDto.termInMonths < product.minTenureMonths
        ) {
          throw new BadRequestException(
            `Term must be at least ${product.minTenureMonths} months for this product.`,
          );
        }
        if (
          product.maxTenureMonths != null &&
          loanApplicationDto.termInMonths > product.maxTenureMonths
        ) {
          throw new BadRequestException(
            `Term cannot exceed ${product.maxTenureMonths} months for this product.`,
          );
        }
        // The real ledger type (PERSONAL_LOAN/HOME_LOAN/LOAN_AGAINST_DEPOSIT/
        // etc.) — not productCode, which may carry a subtype suffix
        // (e.g. "PERSONAL_LOAN_2") that wouldn't map back to an AccountType.
        loanType = product.accountType;
        interestRate = Number(product.interestRate ?? interestRate);
      }

      // Loan Against Deposit: the linked FD/RD must belong to this customer
      // at this bank, be an active deposit account, and the requested amount
      // must stay within the LTV cap of its CURRENT balance — re-validated
      // again against the balance at disbursement time in case it moved.
      if (loanApplicationDto.linkedDepositAccountId) {
        const deposit = await this.accountRepo.findOne({
          where: { id: loanApplicationDto.linkedDepositAccountId, bankId },
        });
        if (!deposit) {
          throw new BadRequestException(
            'The selected deposit account was not found for this bank.',
          );
        }
        if (
          loanApplicationDto.customerId &&
          deposit.customerId !== loanApplicationDto.customerId
        ) {
          throw new BadRequestException(
            'The selected deposit account does not belong to this customer.',
          );
        }
        if (
          deposit.accountType !== AccountType.FIXED_DEPOSIT &&
          deposit.accountType !== AccountType.RECURRING_DEPOSIT
        ) {
          throw new BadRequestException(
            'Loan Against Deposit requires a Fixed or Recurring Deposit account.',
          );
        }
        if (deposit.status !== AccountStatus.ACTIVE) {
          throw new BadRequestException(
            `The selected deposit account is ${deposit.status}, not ACTIVE.`,
          );
        }
        const maxBorrowable =
          Number(deposit.currentBalance) * LOAN_AGAINST_DEPOSIT_MAX_LTV;
        if (Number(loanApplicationDto.requestedAmount) > maxBorrowable) {
          throw new BadRequestException(
            `Requested amount exceeds ${LOAN_AGAINST_DEPOSIT_MAX_LTV * 100}% of the linked deposit's balance (max borrowable: ₹${maxBorrowable.toFixed(2)}).`,
          );
        }
      }

      return await this.makerCheckerService.createRequest(
        LoanApplicationEntity,
        {
          ...loanApplicationDto,
          loanType,
          interestRate,
          makerId: user.id,
          bankId,
          notes: loanApplicationDto.notes ?? `Initiated: ${loanType}`,
        },
      );
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`Failed to initiate loan: ${getErrorMessage(error)}`);
      throw new InternalServerErrorException(getErrorMessage(error));
    }
  }

  @Get('search')
  @RequirePermissions('loans', 'read')
  @ApiOperation({ summary: 'Search loan applications' })
  async searchLoans(
    @Query() filters: SearchLoanDto,
    @CurrentUser() user: UserEntity,
  ) {
    // Scope search to user's bank automatically
    const scopedFilters = {
      ...filters,
      ...(user.bankId ? { bankId: user.bankId } : {}),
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
