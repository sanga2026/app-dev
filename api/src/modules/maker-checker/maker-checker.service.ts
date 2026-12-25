import { Injectable, Logger, HttpException } from '@nestjs/common';
import { alertMoney, personName } from '../notifications/alert-values';
import { sanitizeLocalizedNames } from '../../common/utils/localized-names.util';
import {
  CodedBadRequestException,
  CodedForbiddenException,
  CodedInternalServerErrorException,
  CodedNotFoundException,
} from '../../common/utils/coded-exception.util';
import { DataSource, EntityManager, Brackets, In, IsNull, Not } from 'typeorm';
import { runInTransaction } from 'typeorm-transactional';
import {
  deductionHeadsQuery,
  resolveLoanDeductions,
  totalDeductions,
} from '../loans/loan-deduction.util';
import { LedgerPostingService } from '../general-ledger/ledger-posting.service';
import {
  CustomerEntity,
  KycStatus,
} from '../customers/entities/customer.entity';
import { LoanApplicationEntity } from '../loans/entities/loan-application.entity';
import { LoanGuarantorEntity } from '../loans/entities/loan-guarantor.entity';
import { LoanAuditLogEntity } from '../loans/entities/loan-audit-log.entity';
import { LoanApprovalLimitEntity } from '../loans/entities/loan-approval-limit.entity';
import { LoanSettlementAdjustmentEntity } from '../loans/entities/loan-settlement-adjustment.entity';
import { roundToRupee, hasRoundingDifference, systemRoundingReason } from '../../common/utils/amount-rounding.util';
import {
  AccountEntity,
  AccountType,
  AccountStatus,
} from '../accounting/entities/account.entity';
import {
  TransactionEntity,
  TransactionChannel,
} from '../accounting/entities/transaction.entity';
import { BranchEntity } from '../branches/entities/branch.entity';
import { BankDeployment } from '../../common/utils/bank-deployment.util';
import { BankEntity } from '../banks/entities/bank.entity';
import { BankProductEntity } from '../bank-products/entities/bank-product.entity';
import { AccountProductEntity } from '../account-products/entities/account-product.entity';
import { ProductCategory } from '../account-products/entities/account-product.entity';
import { SearchLoanDto } from '../loans/dto/search-loan.dto';
import { UserEntity } from '../users/entities/user.entity';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { getErrorMessage } from '../../common/utils/error-handler.util';
import { codedMessage } from '../../common/utils/coded-message.util';
import { generateReference } from '../../common/utils/reference-generator.util';
import { NumberRangeService } from '../number-ranges/number-range.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  computeAccrual,
  computeAccrualToDate,
  computeIndicativeEmi,
  computeLoanDueDate,
  resolveLoanProduct, buildLoanPeriodSchedule } from '../loans/loan-interest.util';
import {
  SystemLogTrail,
  SystemLoggingService,
} from '../system-logs/system-logging.service';
import { BusinessClock } from '../../common/business-date/business-clock';
import { BackdatedPostingService } from '../accounting/backdated-posting.service';
import { loanAsOf } from '../accounting/backdate.util';
import { RENEWABLE_DEPOSIT_TYPES } from '../accounting/deposit-interest.util';
import { InterestCalculationMethod } from '../../common/utils/accrual-period.util';
import { BankingMessagesService } from '../message-templates/banking-messages.service';
import { CustomFieldsService } from '../custom-fields/custom-fields.service';
import { CustomFieldEntityType } from '../custom-fields/entities/custom-field-definition.entity';

@Injectable()
export class MakerCheckerService {
  private readonly logger = new Logger(MakerCheckerService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly nrService: NumberRangeService,
    private readonly bankingMessages: BankingMessagesService,
    private readonly notificationsService: NotificationsService,
    private readonly ledger: LedgerPostingService,
    private readonly backdated: BackdatedPostingService,
    private readonly systemLogging: SystemLoggingService,
    private readonly customFieldsService: CustomFieldsService,
  ) {}

  /** Save the bank's own custom field values on one loan (any status). */
  async updateLoanCustomFields(
    id: string,
    values: Record<string, any>,
    requester: UserEntity,
  ): Promise<{ customFields: Record<string, any> | null }> {
    const manager = this.dataSource.manager;
    const loan = await manager.findOne(LoanApplicationEntity, { where: { id } });
    if (!loan) {
      throw new CodedNotFoundException('LOANS.RECORD_NOT_FOUND', `Loan record ${id} not found.`, { id });
    }
    this.assertLoanScope(requester, loan, 'MakerCheckerService.updateLoanCustomFields');
    const merged = await this.customFieldsService.mergeAndValidate(
      loan.bankId, CustomFieldEntityType.LOAN, loan.customFields, values,
    );
    const next = Object.keys(merged).length ? merged : null;
    await manager.update(LoanApplicationEntity, { id, bankId: loan.bankId }, { customFields: next } as any);
    return { customFields: next };
  }

  // 403s aren't in the global exception filter's NOTEWORTHY_4XX set
  // ({408,409,422,429}) — without this, a routing-bypass attempt on a loan
  // approval (the highest-stakes authorization check in the app: someone
  // trying to approve/act on a loan that wasn't routed to them) would be
  // completely invisible to platform-wide System Logs monitoring, only ever
  // visible in this one process's own console. Best-effort, never blocks
  // the throw — mirrors the identical helper already proven in
  // BranchesService/UsersService/CustomersService/BankProductService/
  // AccountsService.
  private logSecurityEvent(params: {
    message: string;
    operation: string;
    requester: UserEntity;
    statusCode: number;
    context?: Record<string, unknown>;
  }): void {
    this.systemLogging
      .logError({
        severity: 'WARNING',
        category: 'BUSINESS_LOGIC',
        message: params.message,
        operation: params.operation,
        bankId: params.requester.bankId ?? undefined,
        userId: params.requester.id,
        statusCode: params.statusCode,
        context: params.context,
      })
      .catch(() => {});
  }

  // Shared by every read/action method below — logs+rethrows on a
  // cross-tenant attempt instead of duplicating a try/catch at each of the
  // 6 call sites.
  private assertLoanScope(
    requester: UserEntity,
    loan: LoanApplicationEntity,
    operation: string,
  ): void {
    try {
      TenantScope.assertBranchAccess(
        requester,
        loan.bankId,
        loan.branchId,
        'this loan application',
      );
    } catch (e) {
      this.logSecurityEvent({
        message:
          'Tenant bypass attempt: user tried to access a loan application outside their own scope.',
        operation,
        requester,
        statusCode: 403,
        context: { loanId: loan.id, loanBankId: loan.bankId, loanBranchId: loan.branchId },
      });
      throw e;
    }
  }

  // 🛡️ Bank+branch operational gate for real money-movement actions
  // (disburse/repay/settle) — loan APPLICATION creation was already gated
  // by the 2026-08 deployment redesign (LoanOnboardingController), but
  // these three downstream actions on an already-approved/disbursed loan
  // were missed, so a branch suspended (manually, or automatically for
  // non-payment) or fully destaffed after approval could still move real
  // money. Mirrors AccountsService.postTransaction()'s own identical gate.
  // Not applied to read-only calls (e.g. getLoanDetail) — viewing isn't
  // "operating".
  private async assertLoanBranchOperational(
    manager: import('typeorm').EntityManager,
    loan: LoanApplicationEntity,
  ): Promise<void> {
    const [bank, branch] = await Promise.all([
      manager.findOne(BankEntity, { where: { id: loan.bankId } }),
      manager.findOne(BranchEntity, { where: { id: loan.branchId } }),
    ]);
    if (!bank) {
      throw new CodedNotFoundException('LOANS.BANK_NOT_FOUND', 'Parent bank was not found.');
    }
    if (!branch) {
      throw new CodedNotFoundException('LOANS.BRANCH_NOT_FOUND', 'Branch was not found.');
    }
    BankDeployment.assertBranchOperational(bank, branch);
    const activeStaffCount = await manager.count(UserEntity, {
      where: { branchId: branch.id, isActive: true },
    });
    BankDeployment.assertBranchStaffed(branch, activeStaffCount > 0);
  }

  /** Who sent a loan for approval, for the approver's message. */
  private async makerName(makerId?: string | null): Promise<string> {
    if (!makerId || !/^[0-9a-f-]{36}$/i.test(makerId)) return 'Branch staff';
    const u = await this.dataSource.getRepository(UserEntity).findOne({ where: { id: makerId } }).catch(() => null);
    return u ? `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim() || u.username : 'Branch staff';
  }

  /**
   * PHASE 1: INITIATION (The Maker)
   * Logic: Onboards customer (if new) or reuses an existing one (dto.customerId),
   * creates a Savings Wallet for a brand-new customer, and initiates the Loan.
   * Approval routing: if the branch has NO entries in its loan-approval-limits
   * table, the loan auto-approves immediately (no approval workflow configured
   * for that branch). Otherwise it goes PENDING and is picked up by whichever
   * configured approver(s) act on it via /maker-checker/approve|reject.
   */
  async createRequest(entityClass: any, dto: any): Promise<any> {
    // Captured inside the transaction, used AFTER it commits to notify
    // whoever the loan actually routed to — same "notify only once the
    // transaction is durable" pattern as approve/reject/disburse below.
    let notifyApproverId: string | null = null;
    let notifyEscalationBankId: string | null = null;
    let notifyLoanNumber: string | null = null;
    let notifyAmount = 0;

    // Joins the ambient per-request transaction TenantTransactionInterceptor
    // opened (see its doc comment) rather than opening a second connection.
    const result = await runInTransaction(async () => {
      const manager = this.dataSource.manager;
      try {
        // 1. Multi-Tenancy Validation
        if (!dto.bankId || !dto.branchId) {
          throw new CodedBadRequestException(
            'LOANS.BANK_BRANCH_REQUIRED',
            'Bank ID and Branch ID are mandatory for initiation.',
          );
        }

        // 2. Identity & Wallet Logic — reuse an existing customer if customerId is
        // given (the normal path: applying for a loan for an already-onboarded
        // customer); otherwise fall back to the legacy lookup-or-create-by-ID flow.
        let customer: CustomerEntity | null = null;

        if (dto.customerId) {
          customer = await manager.findOne(CustomerEntity, {
            where: { id: dto.customerId, bankId: dto.bankId },
          });
          if (!customer) {
            throw new CodedNotFoundException('LOANS.CUSTOMER_NOT_FOUND', 'Customer not found for this bank.');
          }
        } else {
          // Legacy onboard-and-apply-in-one-step path — requires enough to
          // actually create a valid CustomerEntity row (governmentId is how
          // it's looked up/deduped below; firstName/lastName/phoneNumber are
          // all NOT NULL columns on CustomerEntity itself).
          if (!dto.governmentId || !dto.customerName || !dto.phoneNumber) {
            throw new CodedBadRequestException(
              'LOANS.INLINE_CUSTOMER_FIELDS_REQUIRED',
              'customerId is required, or provide customerName, governmentId, and phoneNumber to onboard a new customer inline.',
            );
          }
          customer = await manager.findOne(CustomerEntity, {
            where: { governmentId: dto.governmentId, bankId: dto.bankId },
          });

          if (!customer) {
            this.logger.log(
              `[Maker] Creating new customer profile: ${dto.governmentId}`,
            );
            // CustomerEntity has no single `customerName` column — split into
            // firstName/lastName (both NOT NULL). This branch previously set
            // a non-existent `customerName` property (silently dropped by
            // TypeORM) and never generated `customerNumber` (also NOT NULL,
            // no default) at all, so every walk-in-customer loan application
            // through this path unconditionally crashed on save with a raw
            // Postgres not-null-violation — never actually reachable from the
            // real app (the Apply-for-Loan UI always supplies customerId),
            // but still a live bug for any direct API caller exercising the
            // DTO's own documented "legacy path" fields.
            const nameParts = dto.customerName.trim().split(/\s+/);
            const firstName = nameParts[0];
            const lastName = nameParts.slice(1).join(' ') || firstName;
            let customerNo: string;
            try {
              customerNo = await this.nrService.getNextNumber(
                dto.bankId,
                'CUSTOMER',
                { branchId: dto.branchId },
              );
            } catch {
              customerNo = `CUS-${Date.now()}`;
            }
            customer = await manager.save(
              manager.create(CustomerEntity, {
                customerNumber: customerNo,
                firstName,
                lastName,
                governmentId: dto.governmentId,
                email: dto.customerEmail,
                phoneNumber: dto.phoneNumber,
                bankId: dto.bankId,
                branchId: dto.branchId,
              }),
            );

            // Every customer gets a primary Savings "Wallet" at the onboarding branch
            let walletAccountNumber: string;
            try {
              walletAccountNumber = await this.nrService.getNextNumber(
                dto.bankId,
                'SAVINGS',
                { branchId: dto.branchId },
              );
            } catch {
              walletAccountNumber = `SA-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
            }
            await manager.save(
              manager.create(AccountEntity, {
                customerId: customer.id,
                bankId: dto.bankId,
                branchId: dto.branchId,
                accountNumber: walletAccountNumber,
                accountType: AccountType.SAVINGS,
                currentBalance: 0.0,
                availableBalance: 0.0,
                lienAmount: 0.0,
                status: AccountStatus.ACTIVE,
              }),
            );
          }
        }

        // 2b. KYC GATE: no loan without a verified customer.
        if (customer.kycStatus !== KycStatus.VERIFIED) {
          throw new CodedBadRequestException(
            'LOANS.KYC_NOT_VERIFIED',
            `Loan Blocked: Customer's KYC is ${customer.kycStatus}. A loan cannot be initiated until KYC is verified.`,
            { kycStatus: customer.kycStatus },
          );
        }

        // 2c. PRODUCT GATE: a disabled loan product shouldn't be initiable.
        // Tries the current system (AccountProductEntity, LOAN category —
        // bank-scoped or a platform-level template) first, then falls back
        // to the legacy BankProductEntity table for any loan still being
        // created under a pre-migration product.
        // Hoisted out of the `if` block below so the loan-creation code
        // further down can derive its own interestRate authoritatively
        // from whichever product actually resolved, instead of trusting
        // whatever a caller happened to send.
        let resolvedLoanProduct: AccountProductEntity | BankProductEntity | null = null;
        if (dto.productId) {
          const accountProduct = await manager.findOne(AccountProductEntity, {
            where: [
              { id: dto.productId, bankId: dto.bankId },
              { id: dto.productId, bankId: null as any },
            ],
          });
          const product =
            accountProduct ??
            (await manager.findOne(BankProductEntity, {
              where: { id: dto.productId, bankId: dto.bankId },
            }));
          if (!product) {
            throw new CodedNotFoundException(
              'LOANS.PRODUCT_NOT_FOUND',
              'Selected loan product was not found for this bank.',
            );
          }
          if (!product.isActive) {
            throw new CodedBadRequestException(
              'LOANS.PRODUCT_DISABLED',
              `Cannot initiate a loan under a disabled product (${product.productName}).`,
              { productName: product.productName },
            );
          }
          resolvedLoanProduct = product;

          // 🛡️ One live loan per customer per product. Nothing stopped a
          // second (or third) application against a product the customer is
          // already borrowing under: the screen offers the same product every
          // time, so a duplicate is a slip, not an intent — and once two
          // identical loans exist, every repayment, accrual and settlement has
          // to be reconciled by loan number by hand, because nothing on the
          // customer's card distinguishes them.
          //
          // "Live" means PENDING or APPROVED (an application still working its
          // way through maker-checker) or DISBURSED (real money outstanding).
          // REJECTED and CLOSED are finished and must NOT block a genuine
          // re-application — a customer who paid off last year's loan is
          // entitled to take another one on the same product.
          //
          // Scoped to a resolved product: a legacy/custom loan type with no
          // catalog product has nothing to key the comparison on.
          const liveOnSameProduct = await manager.findOne(LoanApplicationEntity, {
            where: {
              customerId: customer.id,
              productId: dto.productId,
              status: In(['PENDING', 'APPROVED', 'DISBURSED']),
            },
            order: { createdAt: 'DESC' },
          });
          if (liveOnSameProduct) {
            const isOutstanding = liveOnSameProduct.status === 'DISBURSED';
            // loanNumber is nullable on the entity; fall back to the row id so
            // the message always names something the operator can search for.
            const liveRef = liveOnSameProduct.loanNumber || liveOnSameProduct.id;
            throw new CodedBadRequestException(
              isOutstanding
                ? 'LOANS.DUPLICATE_ACTIVE_LOAN_ON_PRODUCT'
                : 'LOANS.DUPLICATE_PENDING_LOAN_ON_PRODUCT',
              isOutstanding
                ? `This customer already has an active loan on ${product.productName} (${liveRef}). Settle or close that loan before opening another one on the same product.`
                : `A loan application on ${product.productName} (${liveRef}) is already ${liveOnSameProduct.status.toLowerCase()} for this customer. Complete or reject it before starting another on the same product.`,
              {
                productName: product.productName,
                loanNumber: liveRef,
                status: liveOnSameProduct.status,
              },
            );
          }

          // Amount/tenure bounds were previously enforced client-side only —
          // a direct API call could request any amount/term regardless of
          // the product's configured limits. Each bound is optional on a
          // product (null = "no limit configured"), so only enforce the
          // ones actually set, exactly matching the frontend's validation.
          const requestedAmountForGate = Number(
            dto.requestedAmount ?? dto.loanAmount ?? 0,
          );
          if (
            product.minLoanAmount != null &&
            requestedAmountForGate < Number(product.minLoanAmount)
          ) {
            throw new CodedBadRequestException(
              'LOANS.AMOUNT_BELOW_MINIMUM',
              `Requested amount is below this product's minimum of ₹${product.minLoanAmount}.`,
              { min: product.minLoanAmount },
            );
          }
          if (
            product.maxLoanAmount != null &&
            requestedAmountForGate > Number(product.maxLoanAmount)
          ) {
            throw new CodedBadRequestException(
              'LOANS.AMOUNT_ABOVE_MAXIMUM',
              `Requested amount exceeds this product's maximum of ₹${product.maxLoanAmount}.`,
              { max: product.maxLoanAmount },
            );
          }
          // Raising an application the branch cannot pay out only parks the
          // problem until approval or payout; stop it here, with the figures.
          await this.assertBranchCanFund(
            manager,
            dto.bankId,
            dto.branchId,
            requestedAmountForGate,
            'APPLY',
          );

          const requestedTermForGate = dto.termInMonths ?? dto.tenureMonths;
          if (requestedTermForGate != null) {
            if (
              product.minTenureMonths != null &&
              Number(requestedTermForGate) < Number(product.minTenureMonths)
            ) {
              throw new CodedBadRequestException(
                'LOANS.TERM_BELOW_MINIMUM',
                `Requested term is below this product's minimum of ${product.minTenureMonths} months.`,
                { min: product.minTenureMonths },
              );
            }
            if (
              product.maxTenureMonths != null &&
              Number(requestedTermForGate) > Number(product.maxTenureMonths)
            ) {
              throw new CodedBadRequestException(
                'LOANS.TERM_ABOVE_MAXIMUM',
                `Requested term exceeds this product's maximum of ${product.maxTenureMonths} months.`,
                { max: product.maxTenureMonths },
              );
            }
          }

          // Eligibility gate — only on the modern AccountProductEntity
          // catalog (the legacy BankProductEntity fallback has no
          // seniorCitizenOnly/nriOnly columns). Mirrors accounts.service.ts's
          // identical gate for deposit accounts — previously enforced there
          // only, so a Senior-Citizen-only or NRI-only LOAN product could be
          // applied for by anyone.
          if (accountProduct?.seniorCitizenOnly || accountProduct?.nriOnly) {
            const age = Math.floor(
              (Date.now() - new Date(customer.dateOfBirth).getTime()) /
                (365.25 * 86400000),
            );
            if (accountProduct.seniorCitizenOnly && age < 60) {
              throw new CodedBadRequestException(
                'LOANS.SENIOR_CITIZEN_ONLY',
                `${accountProduct.productName} is restricted to senior citizens (60+). This customer is ${age}.`,
                { productName: accountProduct.productName, age },
              );
            }
            if (accountProduct.nriOnly && !customer.isNRI) {
              throw new CodedBadRequestException(
                'LOANS.NRI_ONLY',
                `${accountProduct.productName} is restricted to NRI customers.`,
                { productName: accountProduct.productName },
              );
            }
          }
        }

        // 3. Approval Routing: pick the SINGLE lowest-limit configured approver
        // whose maxApprovalAmount still covers this loan (ascending sort) —
        // the junior-most approver who can actually handle it, rather than
        // routing to every configured approver regardless of amount. Only
        // escalates to bank-wide staff (assignedApproverId stays null) when
        // the loan exceeds even the branch's highest configured limit.
        // Scoped to bank AND branch. branchId is globally unique so bankId is
        // strictly redundant today, but routing decides WHO may approve real
        // money — it shouldn't depend on that invariant holding, and the
        // explicit pair matches how the rest of the app scopes tenant reads.
        const requestedAmount = Number(
          dto.requestedAmount ?? dto.loanAmount ?? 0,
        );
        // Extracted into routeForApproval() so resubmitRequest() routes a
        // returning application by exactly the same rule — a second copy of
        // "who approves this" is a second thing to drift.
        const routed = await this.routeForApproval(
          manager,
          dto.bankId,
          dto.branchId,
          requestedAmount,
        );
        let initialStatus = routed.autoApprove ? 'APPROVED' : 'PENDING';
        const autoApproveNote = routed.autoApprove
          ? ' No approval rules are configured for this branch — auto-approved.'
          : '';
        let assignedApproverId: string | null = routed.approverId;

        // 3b. Human-readable reference — same sequence pattern as CIF/account/
        // transaction numbers; timestamp fallback if no 'LOAN' range is
        // configured for this bank yet, so a missing sequence config never
        // blocks loan initiation.
        let loanNumber: string;
        try {
          loanNumber = await this.nrService.getNextNumber(dto.bankId, 'LOAN', { branchId: dto.branchId });
        } catch {
          loanNumber = `LN${Date.now()}`;
        }

        // 4. Loan Application Logic
        // Validated here as well as in LoanOnboardingController.initiateLoan()
        // — /maker-checker/create reaches this method WITHOUT going through
        // that controller, so a caller could otherwise seed a control head
        // onto the application. Disbursement re-validates and would refuse it
        // regardless, but an application should never carry an instruction
        // that can never be honoured.
        const resolvedDeductions = await resolveLoanDeductions(
          manager,
          dto.bankId,
          dto.deductions,
        );

        const newLoan = manager.create(LoanApplicationEntity, {
          bankId: dto.bankId,
          branchId: dto.branchId,
          customerId: customer.id,
          loanNumber,
          productId: dto.productId || null,
          loanType: dto.loanType,
          loanAmount: requestedAmount,
          // The real, validated caller (CreateLoanApplicationDto via
          // /loans/onboarding/initiate) sends `termInMonths`, not
          // `tenureMonths` — accept both so this also works for the looser
          // /maker-checker/create entrypoint if a caller uses the entity's
          // own field name there instead.
          tenureMonths: dto.termInMonths ?? dto.tenureMonths ?? null,
          // Authoritative from the resolved product when one was selected —
          // same "a client is never the source of truth for what a product
          // actually charges" rule the rest of this app already applies
          // (see accounts.service.ts's create()) — a caller-supplied rate
          // only wins when there's no catalog product to resolve one from
          // (a legacy/custom loan type). Previously this always trusted
          // dto.interestRate outright, so any caller hitting this generic
          // entrypoint without explicitly supplying it (unlike the real
          // /loans/onboarding/initiate flow, which always does) silently
          // created a loan with a null rate — a null EMI/interestRate meant
          // computeIndicativeEmi() also silently fell into its zero-rate
          // branch, and computeAccrual() would accrue nothing at 0%.
          interestRate: resolvedLoanProduct?.interestRate ?? dto.interestRate ?? null,
          // Indicative EMI for display only (see computeIndicativeEmi doc) —
          // computed here since tenureMonths/interestRate are immutable
          // snapshots from this point on, never revised later in the
          // lifecycle. A client-supplied override still wins if sent.
          emiAmount:
            dto.emiAmount ??
            computeIndicativeEmi(
              requestedAmount,
              resolvedLoanProduct?.interestRate ?? dto.interestRate ?? null,
              dto.termInMonths ?? dto.tenureMonths ?? null,
            ),
          status: initialStatus,
          // Only meaningful while PENDING — stays null on an auto-approved
          // loan (initialStatus === 'APPROVED'), since there's no one left
          // to route it to.
          assignedApproverId:
            initialStatus === 'PENDING' ? assignedApproverId : null,
          makerId: dto.makerId || 'SYSTEM_MAKER',
          notes: dto.notes,
          documents: dto.documents ?? [],
          // Amounts to hold back into the society's own heads. Already
          // validated against the live chart by
          // LoanOnboardingController.initiateLoan(); this entity is built
          // from an explicit field list, so anything not named here is
          // silently dropped.
          deductions: resolvedDeductions.map((d) => ({
            glAccountId: d.glAccountId,
            amount: d.amount,
          })),
          linkedDepositAccountId: dto.linkedDepositAccountId ?? null,
        });
        const savedLoan = await manager.save(newLoan);

        // Surety/guarantors — validated (mandatory unless
        // LOAN_AGAINST_DEPOSIT, sum must equal requestedAmount) by
        // LoanOnboardingController.initiateLoan() before this transaction
        // ever started; persisted here, same transaction, same manager.
        if (Array.isArray(dto.guarantors) && dto.guarantors.length > 0) {
          const guarantorRows = dto.guarantors.map((g: any) =>
            manager.create(LoanGuarantorEntity, {
              bankId: savedLoan.bankId,
              branchId: savedLoan.branchId,
              loanApplicationId: savedLoan.id,
              firstName: g.firstName,
              middleName: g.middleName ?? null,
              lastName: g.lastName,
              phoneNumber: g.phoneNumber ?? null,
              guaranteedAmount: g.guaranteedAmount,
              localizedNames: sanitizeLocalizedNames(g.localizedNames),
            }),
          );
          await manager.save(LoanGuarantorEntity, guarantorRows);
        }

        // 5. Audit Log
        await this.logAudit(
          manager,
          savedLoan.id,
          savedLoan.bankId,
          initialStatus === 'APPROVED' ? 'AUTO_APPROVE' : 'INITIATE',
          'DRAFT',
          initialStatus,
          dto.makerId,
          initialStatus === 'APPROVED'
            ? 'No branch approval rules configured.'
            : undefined,
        );

        if (initialStatus === 'PENDING') {
          notifyLoanNumber = savedLoan.loanNumber;
          notifyAmount = requestedAmount;
          if (assignedApproverId) {
            notifyApproverId = assignedApproverId;
          } else {
            // Exceeds even the highest configured branch limit — escalates
            // to bank-wide staff (see ESCALATION_SQL/getMyTasks()).
            notifyEscalationBankId = dto.bankId;
          }
        }

        return {
          success: true,
          loanId: savedLoan.id,
          loanNumber: savedLoan.loanNumber,
          status: initialStatus,
          ...codedMessage(
            initialStatus === 'APPROVED' ? 'LOANS.INITIATED_AUTO_APPROVED' : 'LOANS.INITIATED_PENDING_REVIEW',
            initialStatus === 'APPROVED'
              ? `Loan ${loanNumber} initiated and auto-approved.${autoApproveNote}`
              : `Loan ${loanNumber} initiated and pending approver review.`,
            { loanNumber, autoApproveNote },
          ),
        };
      } catch (error) {
        this.logger.error(`[MAKER ERROR] ${getErrorMessage(error)}`);
        throw error instanceof HttpException
          ? error
          : new CodedInternalServerErrorException('LOANS.INITIATE_FAILED', getErrorMessage(error));
      }
    });

    // Fired only after the transaction has actually committed — notify()
    // never throws, so this can't affect the response above either way.
    if (notifyApproverId) {
      await this.notificationsService.notify(notifyApproverId, {
        type: 'LOAN_PENDING_APPROVAL',
        title: 'New loan awaiting your approval',
        message: `Loan application ${notifyLoanNumber ?? ''} for ₹${notifyAmount.toLocaleString('en-IN')} is pending your approval.`,
        link: '/my-tasks',
        alert: 'INAPP_LOAN_PENDING',
        values: { 'alert.ref': notifyLoanNumber ?? '', 'alert.amount': alertMoney(notifyAmount), 'alert.by': await this.makerName(dto?.makerId) },
      });
      this.bankingMessages.approvalRequested(
        notifyApproverId, `Loan application ${notifyLoanNumber ?? ''}`.trim(),
        `Loan of ₹${notifyAmount.toLocaleString('en-IN')} is waiting for your approval.`,
        await this.makerName(dto?.makerId), '/my-tasks',
      );
    } else if (notifyEscalationBankId) {
      // No branch approver's limit covers this loan — notify every user at
      // this bank who holds the bank-wide escalation point, i.e. whoever
      // TenantScope.isBankWideLoanApprover() (same authority
      // getMyTasks()/assertCanActOnLoan() already grant) would say yes to:
      // the `loans.bankWideApprover` matrix flag (Bank Admin's seeded
      // default; any bank-custom role can opt in) — not a hardcoded slug.
      const admins = await this.dataSource
        .getRepository(UserEntity)
        .createQueryBuilder('user')
        .leftJoinAndSelect('user.role', 'role')
        .where('user.bankId = :bankId', { bankId: notifyEscalationBankId })
        .andWhere('user.isActive = true')
        .andWhere(`(role.permissions->'loans'->>'bankWideApprover') = 'true'`)
        .getMany();
      const [escBranch] = await this.dataSource.query(`SELECT name FROM branches WHERE id = $1`, [dto?.branchId ?? null]).catch(() => [] as any[]);
      const escBy = await this.makerName(dto?.makerId);
      for (const admin of admins) {
        await this.notificationsService.notify(admin.id, {
          type: 'LOAN_PENDING_APPROVAL',
          title: 'Loan awaiting approval — exceeds branch limits',
          message: `Loan application ${notifyLoanNumber ?? ''} for ₹${notifyAmount.toLocaleString('en-IN')} exceeds every configured branch approver's limit and needs your review.`,
          link: '/my-tasks',
          alert: 'INAPP_LOAN_ESCALATED',
          values: { 'alert.ref': notifyLoanNumber ?? '', 'alert.amount': alertMoney(notifyAmount), 'alert.by': escBy, 'alert.branch': escBranch?.name ?? '' },
        });
      }
    }

    return result;
  }

  /**
   * PHASE 2: APPROVAL (The Checker)
   * Logic: Transition status from PENDING to APPROVED.
   */
  /**
   * Refuses to advance a loan when the SAME customer already has another live
   * loan on the SAME product.
   *
   * createRequest() already blocks the duplicate at application time, but that
   * check alone is not enough:
   *
   * - It cannot help the duplicates that already existed before the rule was
   *   introduced — those applications are sitting in the queue right now, and
   *   approving them would still produce two identical live loans.
   * - Two applications submitted at the same moment can both pass a
   *   create-time check and both end up PENDING.
   *
   * So the same rule is enforced again at the two points that actually matter:
   * approval (the decision) and disbursement (the money). Disbursement is the
   * one that must never be wrong — an approval can be reversed, a paid-out
   * loan cannot.
   *
   * `loan` itself is excluded from the comparison, obviously; only a DIFFERENT
   * row on the same customer+product counts. Loans with no product resolve to
   * nothing to compare against and are left alone.
   */
  private async assertNoLiveSiblingLoan(
    manager: EntityManager,
    loan: LoanApplicationEntity,
    blockingStatuses: string[],
  ): Promise<void> {
    if (!loan.productId) return;

    const sibling = await manager.findOne(LoanApplicationEntity, {
      where: {
        customerId: loan.customerId,
        productId: loan.productId,
        status: In(blockingStatuses),
        id: Not(loan.id),
      },
      order: { createdAt: 'DESC' },
    });
    if (!sibling) return;

    const product = await resolveLoanProduct(manager, loan.productId);
    const productName = product?.productName ?? 'this product';
    const siblingRef = sibling.loanNumber || sibling.id;
    const isOutstanding = sibling.status === 'DISBURSED';

    throw new CodedBadRequestException(
      isOutstanding
        ? 'LOANS.DUPLICATE_ACTIVE_LOAN_ON_PRODUCT'
        : 'LOANS.DUPLICATE_PENDING_LOAN_ON_PRODUCT',
      isOutstanding
        ? `This customer already has an active loan on ${productName} (${siblingRef}). Settle or close that loan before opening another one on the same product.`
        : `A loan application on ${productName} (${siblingRef}) is already in progress for this customer. Complete or reject it before starting another on the same product.`,
      { productName, loanNumber: siblingRef, status: sibling.status },
    );
  }

  /**
   * Can this branch actually fund a loan of this size?
   *
   * A society lends its OWN money: the branch's cash in hand plus what it
   * holds at its banks. Someone funds the branch, then it lends. No dummy
   * balance is invented to get around that — a fabricated opening figure
   * would put money on the balance sheet that does not exist.
   *
   * Used at every stage that commits to lending, so the answer cannot differ
   * between them. It used to live only in disburseRequest(), which meant a
   * clerk could raise an application and a manager could approve it, and only
   * the third person in the chain — after the member had been told yes —
   * discovered the branch never had the money.
   *
   * Loan money already paid into members' savings and not yet withdrawn is
   * spoken for: the member can come to the counter for it at any time, and
   * the branch must still be able to pay. A loan paid into savings moves no
   * cash, so without this a branch holding ₹1,500 could pay two ₹1,000 loans
   * into savings and then be unable to hand either member their money.
   *
   * Returns the branch's position rather than nothing, so a caller can show it
   * even when it passes.
   */
  private async assertBranchCanFund(
    manager: EntityManager,
    bankId: string,
    branchId: string,
    amount: number,
    stage: 'APPLY' | 'APPROVE' | 'DISBURSE',
  ): Promise<{ cash: number; bank: number; total: number; waiting: number; free: number } | null> {
    const base = await this.ledger.branchFunds(bankId, branchId, manager);
    // null = this bank keeps no books at all; there is nothing to measure and
    // it must go on working exactly as before.
    if (base === null) return null;
    const waiting = await this.loanMoneyAwaitingWithdrawal(manager, bankId, branchId);
    const free = Number((base.total - waiting).toFixed(2));
    const funds = { ...base, waiting, free };
    if (amount <= free + 0.005) return funds;

    const held = waiting > 0.005
      ? `this branch holds ₹${funds.total.toFixed(2)} `
        + `(₹${funds.cash.toFixed(2)} cash, ₹${funds.bank.toFixed(2)} at bank), and ₹${waiting.toFixed(2)} `
        + `of loan money paid into customers' savings is still waiting to be withdrawn, so only `
        + `₹${Math.max(0, free).toFixed(2)} is free to lend, which is less than the ₹${amount.toFixed(2)} `
      : `this branch holds ₹${funds.total.toFixed(2)} `
        + `(₹${funds.cash.toFixed(2)} cash, ₹${funds.bank.toFixed(2)} at bank), `
        + `which is less than the ₹${amount.toFixed(2)} `;

    const WORDING: Record<string, { code: string; message: string }> = {
      APPLY: {
        code: 'LOANS.BRANCH_FUNDS_INSUFFICIENT_APPLY',
        message: `Cannot Raise This Application: ${held}being requested. `
          + 'Transfer funds to the branch before raising it.',
      },
      APPROVE: {
        code: 'LOANS.BRANCH_FUNDS_INSUFFICIENT_APPROVE',
        message: `Approval Blocked: ${held}approved. `
          + 'Transfer funds to the branch before approving.',
      },
      DISBURSE: {
        code: 'LOANS.BRANCH_FUNDS_INSUFFICIENT',
        message: `Disbursement Blocked: ${held}being lent. `
          + 'Transfer funds to the branch before disbursing.',
      },
    };

    const { code, message } = WORDING[stage];
    throw new CodedBadRequestException(waiting > 0.005 ? `${code}_WAITING` : code, message, {
      available: funds.total.toFixed(2),
      cash: funds.cash.toFixed(2),
      bank: funds.bank.toFixed(2),
      waiting: waiting.toFixed(2),
      free: Math.max(0, free).toFixed(2),
      required: amount.toFixed(2),
    });
  }

  /**
   * Loan money paid into this branch's deposit accounts that members have
   * not yet taken out. Per account: the loan credits, less what the member
   * has withdrawn since the first of them, never more than the balance.
   * Money is interchangeable, so any withdrawal after a loan was paid in
   * counts as taking the loan money first.
   */
  private async loanMoneyAwaitingWithdrawal(
    manager: EntityManager,
    bankId: string,
    branchId: string,
  ): Promise<number> {
    const [r] = await manager.query(
      `WITH loan_in AS (
         SELECT t."accountId", SUM(t.amount) AS amt, MIN(t.created_at) AS first_at
           FROM transactions t
          WHERE t.type = 'CREDIT' AND t.channel::text = 'SYSTEM'
            AND COALESCE(t.note, '') ILIKE 'Loan disburs%'
            AND t.deleted_at IS NULL AND t.reversed IS NOT TRUE
          GROUP BY 1
       ), taken AS (
         SELECT t."accountId", SUM(t.amount) AS amt
           FROM transactions t JOIN loan_in li ON li."accountId" = t."accountId"
          WHERE t.type = 'DEBIT' AND t.channel::text <> 'SYSTEM'
            AND t.created_at >= li.first_at
            AND t.deleted_at IS NULL AND t.reversed IS NOT TRUE
          GROUP BY 1
       )
       SELECT COALESCE(SUM(GREATEST(0, LEAST(a."availableBalance", li.amt - COALESCE(tk.amt, 0)))), 0) AS waiting
         FROM accounts a
         JOIN loan_in li ON li."accountId" = a.id
         LEFT JOIN taken tk ON tk."accountId" = a.id
        WHERE a."bankId" = $1 AND a."branchId" = $2 AND a.deleted_at IS NULL AND a.status <> 'CLOSED'
          -- Members' deposit accounts only: the loan account itself is not
          -- money waiting to be handed over.
          AND a."accountType"::text IN ('SAVINGS', 'SAVINGS_BASIC', 'CURRENT', 'FIXED_DEPOSIT',
                                        'RECURRING_DEPOSIT', 'PIGMY', 'NRE_SAVINGS', 'NRO_SAVINGS')`,
      [bankId, branchId],
    );
    return Number(Number(r?.waiting ?? 0).toFixed(2));
  }

  async approveRequest(id: string, body: any, requester: UserEntity) {
    let makerId: string | null = null;
    let loanNumber: string | null = null;
    // Joins the ambient per-request transaction TenantTransactionInterceptor
    // opened (see its doc comment) rather than opening a second connection.
    const result = await runInTransaction(async () => {
      const manager = this.dataSource.manager;
      try {
        const loan = await this.findAndValidateLoan(manager, id, 'PENDING');
        await this.assertCanActOnLoan(manager, requester, loan);
        // A sibling that is merely PENDING is fine here — approving one of two
        // pending applications is exactly how an operator resolves the pair.
        // What must not happen is a SECOND approval once one is already
        // approved or paid out.
        await this.assertNoLiveSiblingLoan(manager, loan, ['APPROVED', 'DISBURSED']);

        // Approving is the society saying yes. Saying yes to money the branch
        // does not have is the failure this prevents — previously nothing
        // checked until disbursement, by which point the member had been told
        // their loan was approved.
        await this.assertBranchCanFund(
          manager,
          loan.bankId,
          loan.branchId,
          Number(loan.loanAmount ?? 0),
          'APPROVE',
        );

        loan.status = 'APPROVED';
        loan.checkerId = requester.id;
        await manager.save(loan);
        makerId = loan.makerId;
        loanNumber = loan.loanNumber;

        await this.logAudit(
          manager,
          id,
          loan.bankId,
          'APPROVE',
          'PENDING',
          'APPROVED',
          requester.id,
          body?.notes,
        );
        return { success: true, ...codedMessage('LOANS.APPLICATION_APPROVED', 'Loan application approved.') };
      } catch (error) {
        this.logger.error(
          `[CHECKER ERROR] Approval failed: ${getErrorMessage(error)}`,
        );
        throw error;
      }
    });

    // Fired only after the transaction has actually committed — notify() never
    // throws, so this can't affect the response above either way.
    await this.notificationsService.notify(
      makerId,
      {
        type: 'LOAN_APPROVED',
        title: 'Loan application approved',
        message: `Loan application ${loanNumber ?? id} was approved.`,
        link: '/my-tasks',
        alert: 'INAPP_LOAN_APPROVED',
        values: { 'alert.ref': loanNumber ?? id, 'alert.by': personName(requester as any) },
      },
      requester.id,
    );

    return result;
  }

  /**
   * PHASE 2+4 IN ONE STEP: approve a still-PENDING loan and immediately
   * disburse it, atomically.
   *
   * The UI used to do this as two sequential HTTP calls (PATCH approve, then
   * PATCH disburse). When the second one failed — no active savings wallet,
   * a non-operational branch, an LTV breach — the first had already
   * committed, leaving the loan APPROVED with nothing paid out and the modal
   * stuck: every retry re-sent the approve call, which now failed with
   * "Loan is in APPROVED status, but PENDING is required" and could never
   * succeed. Half-finished money workflows aren't something to leave a
   * teller to untangle, so both phases now share ONE transaction: if the
   * disbursement can't complete, the approval rolls back with it and the
   * loan stays cleanly PENDING, safe to retry once the real blocker is
   * fixed.
   *
   * Already-APPROVED loans are accepted too (the approve step is simply
   * skipped) so a retry after a genuine failure — or a second approver
   * arriving at an already-approved loan — still pays out rather than
   * dead-ending on a workflow violation.
   */
  async approveAndDisburseRequest(id: string, body: any, requester: UserEntity) {
    let approvedHere = false;
    let makerId: string | null = null;
    let loanNumber: string | null = null;

    const result = await runInTransaction(async () => {
      const manager = this.dataSource.manager;
      const existing = await manager.findOne(LoanApplicationEntity, {
        where: { id },
      });

      if (existing?.status === 'PENDING') {
        // The route itself only gates on loans:disburse (one action per
        // @RequirePermissions) — so the approve half is enforced here, and
        // only when this call would genuinely approve something. A disburser
        // without approval rights can still use this endpoint on a loan
        // someone else already approved; they just can't approve it too.
        if (requester.role?.permissions?.['loans']?.['approve'] !== true) {
          throw new CodedForbiddenException(
            'PERMISSIONS.ACTION_NOT_PERMITTED',
            'This loan is still pending approval, and you do not have permission to approve loans — ask an approver first, then disburse.',
          );
        }
        // Same validation/authorization the standalone approve path runs —
        // deliberately inlined rather than calling approveRequest(), which
        // would fire its own "loan approved" notification from inside this
        // transaction and so could announce an approval that then rolls
        // back. The notification is sent below, only once everything commits.
        const loan = await this.findAndValidateLoan(manager, id, 'PENDING');
        await this.assertCanActOnLoan(manager, requester, loan);
        // A sibling that is merely PENDING is fine here — approving one of two
        // pending applications is exactly how an operator resolves the pair.
        // What must not happen is a SECOND approval once one is already
        // approved or paid out.
        await this.assertNoLiveSiblingLoan(manager, loan, ['APPROVED', 'DISBURSED']);

        // Approving is the society saying yes. Saying yes to money the branch
        // does not have is the failure this prevents — previously nothing
        // checked until disbursement, by which point the member had been told
        // their loan was approved.
        await this.assertBranchCanFund(
          manager,
          loan.bankId,
          loan.branchId,
          Number(loan.loanAmount ?? 0),
          'APPROVE',
        );

        loan.status = 'APPROVED';
        loan.checkerId = requester.id;
        await manager.save(loan);
        makerId = loan.makerId;
        loanNumber = loan.loanNumber;
        approvedHere = true;

        await this.logAudit(
          manager,
          id,
          loan.bankId,
          'APPROVE',
          'PENDING',
          'APPROVED',
          requester.id,
          body?.notes,
        );
      }

      // Joins this same transaction (see runInTransaction's own doc comment),
      // so any failure in here unwinds the approval above with it.
      return await this.disburseRequest(id, body, requester);
    });

    if (approvedHere) {
      await this.notificationsService.notify(
        makerId,
        {
          type: 'LOAN_APPROVED',
          title: 'Loan application approved',
          message: `Loan application ${loanNumber ?? id} was approved and disbursed.`,
          link: '/my-tasks',
          alert: 'INAPP_LOAN_APPROVED',
          values: { 'alert.ref': loanNumber ?? id, 'alert.by': personName(requester as any) },
        },
        requester.id,
      );
    }

    return result;
  }

  /**
   * PHASE 3: REJECTION
   * Logic: Stop the application and record the (mandatory) reason.
   */
  async rejectRequest(id: string, reason: string, requester: UserEntity) {
    let makerId: string | null = null;
    let loanNumber: string | null = null;
    // Joins the ambient per-request transaction TenantTransactionInterceptor
    // opened (see its doc comment) rather than opening a second connection.
    const result = await runInTransaction(async () => {
      const manager = this.dataSource.manager;
      const loan = await this.findAndValidateLoan(manager, id, 'PENDING');
      await this.assertCanActOnLoan(manager, requester, loan);

      loan.status = 'REJECTED';
      loan.rejectionReason = reason;
      loan.checkerId = requester.id;
      await manager.save(loan);
      makerId = loan.makerId;
      loanNumber = loan.loanNumber;

      await this.logAudit(
        manager,
        id,
        loan.bankId,
        'REJECT',
        'PENDING',
        'REJECTED',
        requester.id,
        reason,
      );
      return { success: true, ...codedMessage('LOANS.APPLICATION_REJECTED', 'Loan rejected.') };
    });

    await this.notificationsService.notify(
      makerId,
      {
        type: 'LOAN_REJECTED',
        title: 'Loan application rejected',
        message: `Loan application ${loanNumber ?? id} was rejected: ${reason}`,
        link: '/my-tasks',
        alert: 'INAPP_LOAN_REJECTED',
        values: { 'alert.ref': loanNumber ?? id, 'alert.by': personName(requester as any), 'alert.reason': reason },
      },
      requester.id,
    );

    return result;
  }

  /**
   * EDIT: correct an application that has not moved any money yet.
   *
   * Withdraw and resubmit gave an application a way back into the queue, but
   * nothing to CHANGE on the way — so a loan turned down for the wrong amount
   * or raised against the wrong product could only go round the same loop and
   * be turned down again. This is the missing half.
   *
   * Editable only while nothing is committed: PENDING, REJECTED or WITHDRAWN.
   * An APPROVED application is deliberately excluded — an approver agreed to a
   * specific amount on a specific product, and quietly changing either would
   * leave their approval standing against something they never saw. Withdraw
   * it first, which is exactly what that action is for.
   *
   * Three things are re-derived rather than trusted, all for the same reason
   * they are in initiateLoan(): the client is never the source of truth for
   * what a product charges.
   *   - loanType and interestRate come from the chosen product;
   *   - the amount is re-checked against THAT product's own bounds, which may
   *     differ from the product the application was raised under;
   *   - the approver is re-routed, because a changed amount can cross into a
   *     band a different person (or nobody at this branch) may approve.
   *
   * Guarantors come with the edit rather than being left behind: their
   * amounts must sum to the loan, so changing the amount necessarily breaks
   * them, and an edit that leaves the application invalid is not an edit.
   */
  async updateApplication(
    id: string,
    dto: {
      productId?: string;
      requestedAmount?: number;
      termInMonths?: number;
      notes?: string;
      guarantors?: Array<{
        firstName: string; middleName?: string; lastName: string;
        phoneNumber?: string; guaranteedAmount: number;
        /** The guarantor's name in the society's own script, keyed by language. */
        localizedNames?: Record<string, Record<string, string>>;
      }>;
      deductions?: Array<{ glAccountId: string; amount: number }>;
      /** Send it straight back for approval instead of leaving it parked. */
      resubmit?: boolean;
    },
    requester: UserEntity,
  ) {
    let approverId: string | null = null;
    let loanNumber: string | null = null;
    let autoApproved = false;

    const result = await runInTransaction(async () => {
      const manager = this.dataSource.manager;
      const loan = await manager.findOne(LoanApplicationEntity, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!loan) {
        throw new CodedNotFoundException(
          'LOANS.RECORD_NOT_FOUND',
          `Loan record ${id} not found.`,
          { id },
        );
      }
      this.assertLoanScope(requester, loan, 'MakerCheckerService.updateApplication');

      const EDITABLE = ['PENDING', 'REJECTED', 'WITHDRAWN'];
      if (!EDITABLE.includes(loan.status)) {
        throw new CodedBadRequestException(
          'LOANS.NOT_EDITABLE',
          `An application can only be edited while it is pending, rejected or withdrawn — this one is ${loan.status}.`
            + (loan.status === 'APPROVED'
              ? ' Withdraw it first if the amount or product needs to change.'
              : ''),
          { status: loan.status },
        );
      }

      const previous = {
        productId: loan.productId,
        loanAmount: Number(loan.loanAmount),
        tenureMonths: loan.tenureMonths,
      };

      // ── The product decides the terms ─────────────────────────────────
      // The product ENTITY, not resolveLoanProduct()'s config: the bounds and
      // the account type this validates against live on the row itself, and
      // the config deliberately carries only what the accrual engine needs.
      // Scoped to this bank — or to a platform-level template, the same pair
      // LoanOnboardingController.initiateLoan() accepts.
      const productId = dto.productId ?? loan.productId ?? null;
      const product = productId
        ? await manager.findOne(AccountProductEntity, {
            where: [
              { id: productId, bankId: loan.bankId, productCategory: ProductCategory.LOAN },
              { id: productId, bankId: IsNull(), productCategory: ProductCategory.LOAN },
            ],
          })
        : null;
      if (productId && !product) {
        throw new CodedBadRequestException(
          'LOANS.PRODUCT_NOT_FOUND',
          'That loan product was not found for this bank.',
        );
      }

      const amount = Number(dto.requestedAmount ?? loan.loanAmount);
      if (!Number.isFinite(amount) || amount <= 0) {
        throw new CodedBadRequestException(
          'LOANS.AMOUNT_INVALID',
          'The requested amount must be a positive number.',
        );
      }
      const tenure = dto.termInMonths ?? loan.tenureMonths ?? null;

      if (product) {
        if (product.minLoanAmount != null && amount < Number(product.minLoanAmount)) {
          throw new CodedBadRequestException(
            'LOANS.BELOW_MINIMUM_LABEL',
            `${product.productName} starts at ₹${Number(product.minLoanAmount).toFixed(2)}.`,
            { min: product.minLoanAmount },
          );
        }
        if (product.maxLoanAmount != null && amount > Number(product.maxLoanAmount)) {
          throw new CodedBadRequestException(
            'LOANS.ABOVE_MAXIMUM_LABEL',
            `${product.productName} goes up to ₹${Number(product.maxLoanAmount).toFixed(2)}.`,
            { max: product.maxLoanAmount },
          );
        }
        if (tenure != null && product.minTenureMonths != null && tenure < product.minTenureMonths) {
          throw new CodedBadRequestException(
            'LOANS.TERM_BELOW_MINIMUM_LABEL',
            `${product.productName} runs for at least ${product.minTenureMonths}.`,
            { min: product.minTenureMonths },
          );
        }
        if (tenure != null && product.maxTenureMonths != null && tenure > product.maxTenureMonths) {
          throw new CodedBadRequestException(
            'LOANS.TERM_ABOVE_MAXIMUM_LABEL',
            `${product.productName} runs for at most ${product.maxTenureMonths}.`,
            { max: product.maxTenureMonths },
          );
        }
      }

      const loanType = product?.accountType ?? loan.loanType;

      // Changing product can move the member onto one they already hold a
      // live loan on — the same rule a fresh application is held to.
      if (dto.productId && dto.productId !== previous.productId) {
        await this.assertNoLiveSiblingLoan(
          manager,
          { ...loan, productId: dto.productId } as LoanApplicationEntity,
          ['PENDING', 'APPROVED', 'DISBURSED'],
        );
      }

      // ── Guarantors must still cover the (possibly new) amount ─────────
      const guarantors = dto.guarantors ?? null;
      if (loanType !== AccountType.LOAN_AGAINST_DEPOSIT) {
        const rows = guarantors
          ?? (await manager.find(LoanGuarantorEntity, { where: { loanApplicationId: loan.id } }))
            .map((g) => ({
              firstName: g.firstName, middleName: g.middleName ?? undefined,
              lastName: g.lastName, phoneNumber: g.phoneNumber ?? undefined,
              guaranteedAmount: Number(g.guaranteedAmount),
              localizedNames: g.localizedNames,
            }));
        if (!rows.length) {
          throw new CodedBadRequestException(
            'LOANS.GUARANTORS_REQUIRED',
            'At least one guarantor is required for this loan.',
          );
        }
        const total = rows.reduce((sum, g) => sum + Number(g.guaranteedAmount), 0);
        if (Math.abs(total - amount) > 0.01) {
          throw new CodedBadRequestException(
            'LOANS.GUARANTOR_AMOUNTS_MUST_MATCH_TOTAL',
            `Guarantor amounts (₹${total.toFixed(2)}) must add up to the loan amount (₹${amount.toFixed(2)}).`,
            { total: total.toFixed(2), loanAmount: amount.toFixed(2) },
          );
        }
      }

      const deductions = await resolveLoanDeductions(
        manager,
        loan.bankId,
        dto.deductions ?? loan.deductions ?? [],
      );
      const deductionTotal = totalDeductions(deductions);
      if (deductionTotal >= amount) {
        throw new CodedBadRequestException(
          'LOANS.DEDUCTIONS_EXCEED_AMOUNT',
          `The deductions come to ₹${deductionTotal.toFixed(2)}, which leaves the borrower nothing from a ₹${amount.toFixed(2)} loan.`,
          { deductionTotal: deductionTotal.toFixed(2) },
        );
      }

      // ── Apply ─────────────────────────────────────────────────────────
      loan.productId = productId;
      loan.loanType = loanType;
      loan.loanAmount = amount;
      loan.tenureMonths = tenure;
      if (product?.interestRate != null) loan.interestRate = Number(product.interestRate);
      if (dto.notes !== undefined) loan.notes = dto.notes;
      loan.deductions = deductions.map((d) => ({
        glAccountId: d.glAccountId,
        amount: d.amount,
      }));
      loan.emiAmount = computeIndicativeEmi(amount, loan.interestRate ?? null, tenure);

      // Re-routed on every edit, not only on resubmit: a PENDING application
      // whose amount just crossed a limit is now in the wrong person's queue,
      // and leaving it there is how an approver ends up deciding something
      // above their authority.
      const routed = await this.routeForApproval(
        manager,
        loan.bankId,
        loan.branchId,
        amount,
      );
      if (dto.resubmit && (loan.status === 'REJECTED' || loan.status === 'WITHDRAWN')) {
        loan.status = routed.autoApprove ? 'APPROVED' : 'PENDING';
        loan.rejectionReason = null;
        loan.checkerId = routed.autoApprove ? requester.id : null;
        autoApproved = routed.autoApprove;
      }
      loan.assignedApproverId =
        loan.status === 'PENDING' ? routed.approverId : loan.assignedApproverId;
      loan.updatedBy = requester.id;
      await manager.save(loan);

      if (guarantors) {
        await manager.delete(LoanGuarantorEntity, { loanApplicationId: loan.id });
        if (guarantors.length) {
          await manager.save(
            LoanGuarantorEntity,
            guarantors.map((g) =>
              manager.create(LoanGuarantorEntity, {
                bankId: loan.bankId,
                branchId: loan.branchId,
                loanApplicationId: loan.id,
                firstName: g.firstName,
                middleName: g.middleName ?? null,
                lastName: g.lastName,
                phoneNumber: g.phoneNumber ?? null,
                guaranteedAmount: g.guaranteedAmount,
                localizedNames: sanitizeLocalizedNames(g.localizedNames),
              }),
            ),
          );
        }
      }

      approverId = loan.assignedApproverId;
      loanNumber = loan.loanNumber;

      const changes: string[] = [];
      if (previous.productId !== loan.productId) changes.push('product');
      if (previous.loanAmount !== amount) {
        changes.push(`amount ₹${previous.loanAmount.toFixed(2)} -> ₹${amount.toFixed(2)}`);
      }
      if (previous.tenureMonths !== tenure) changes.push('tenure');
      await this.logAudit(
        manager,
        id,
        loan.bankId,
        'UPDATE',
        loan.status,
        loan.status,
        requester.id,
        changes.length ? `Application edited: ${changes.join(', ')}` : 'Application edited',
      );

      return {
        success: true,
        ...codedMessage(
          'LOANS.APPLICATION_UPDATED',
          dto.resubmit
            ? (autoApproved
              ? 'Application updated and auto-approved — no approver is configured for this branch.'
              : 'Application updated and sent back for approval.')
            : 'Application updated.',
        ),
      };
    });

    if (dto.resubmit) {
      await this.notificationsService.notify(
        approverId,
        {
          type: 'LOAN_RESUBMITTED',
          title: 'Loan application resubmitted',
          message: `Loan application ${loanNumber ?? id} was corrected and is back for review`,
          link: '/my-tasks',
          alert: 'INAPP_LOAN_RESUBMITTED',
          values: { 'alert.ref': loanNumber ?? id, 'alert.by': personName(requester as any), 'alert.reason': '—' },
        },
        requester.id,
      );
    }

    return result;
  }

  /**
   * WITHDRAW: the maker takes their own application back.
   *
   * A member changes their mind, or the branch spots a mistake before anyone
   * has acted. Without this the only routes out were to ask an approver to
   * REJECT it — which records against the member's name a decision nobody
   * actually made — or to leave it in the queue for ever. Neither is what
   * happened.
   *
   * Three deliberate choices, mirroring CustomersService.resubmitKyc()'s:
   *
   * 1. PENDING only. Once approved, money has been committed and the way out
   *    is the disbursement/settlement path, not a quiet retraction.
   *
   * 2. It does NOT go through assertCanActOnLoan(). That asks "are you an
   *    approver for this loan" — the wrong question, since withdrawing is a
   *    MAKER act performed by the branch that raised it. Authority comes from
   *    the 'withdraw' permission plus the tenant scope check, so a branch can
   *    retract its own work without holding approval rights it should not.
   *
   * 3. The assigned approver is notified. The task disappears from their
   *    queue either way; being told why is the difference between a workflow
   *    and a disappearance.
   */
  async withdrawRequest(id: string, reason: string | undefined, requester: UserEntity) {
    let approverId: string | null = null;
    let loanNumber: string | null = null;

    const result = await runInTransaction(async () => {
      const manager = this.dataSource.manager;
      const loan = await this.findAndValidateLoan(manager, id, 'PENDING');
      this.assertLoanScope(requester, loan, 'MakerCheckerService.withdrawRequest');

      // Read BEFORE it is cleared below — this is who needs telling.
      approverId = loan.assignedApproverId ?? null;

      loan.status = 'WITHDRAWN';
      loan.rejectionReason = reason ?? null;
      // Cleared: this loan is nobody's task now, and leaving it set would
      // keep it in the approver's queue query.
      loan.assignedApproverId = null;
      loan.updatedBy = requester.id;
      await manager.save(loan);
      loanNumber = loan.loanNumber;

      await this.logAudit(
        manager,
        id,
        loan.bankId,
        'WITHDRAW',
        'PENDING',
        'WITHDRAWN',
        requester.id,
        reason ?? 'Withdrawn by the branch',
      );
      return {
        success: true,
        ...codedMessage('LOANS.APPLICATION_WITHDRAWN', 'Loan application withdrawn.'),
      };
    });

    await this.notificationsService.notify(
      approverId,
      {
        type: 'LOAN_WITHDRAWN',
        title: 'Loan application withdrawn',
        message: `Loan application ${loanNumber ?? id} was withdrawn by the branch`
          + `${reason ? `: ${reason}` : ''}`,
        link: '/my-tasks',
        alert: 'INAPP_LOAN_WITHDRAWN',
        values: { 'alert.ref': loanNumber ?? id, 'alert.by': personName(requester as any), 'alert.reason': reason || '—' },
      },
      requester.id,
    );

    return result;
  }

  /**
   * RESUBMIT: put a REJECTED or WITHDRAWN application back into the queue.
   *
   * The lending twin of CustomersService.resubmitKyc(), and it exists for the
   * same reason: without it a rejection was terminal. The maker could see
   * exactly what the approver objected to, and could even fix it, but the
   * application had no route back to PENDING — so one wrong figure stranded a
   * real member, and the only workaround was to raise the whole loan again
   * under a second number, losing the history of what happened.
   *
   * Gated on its own 'resubmit' action, deliberately withheld from a
   * rejector: otherwise whoever turned the loan down could quietly reset
   * their own decision.
   *
   * Routing is recomputed rather than restored. The branch's approvers, and
   * their limits, may well have changed while this sat rejected — and a
   * branch that has since lost every approver auto-approves, exactly as a
   * fresh application would, rather than stranding the member all over again.
   *
   * The prior reason is carried into the approver's notification rather than
   * dropped: someone picking this up needs to know it is a second look and
   * what failed the first time. It is cleared off the loan itself, because
   * the loan is PENDING again and a live "Rejected: ..." banner would be a
   * lie; the before/after stays in the audit log.
   */
  async resubmitRequest(id: string, note: string | undefined, requester: UserEntity) {
    let approverId: string | null = null;
    let loanNumber: string | null = null;
    let previousReason: string | null = null;

    const result = await runInTransaction(async () => {
      const manager = this.dataSource.manager;
      const loan = await manager.findOne(LoanApplicationEntity, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!loan) {
        throw new CodedNotFoundException(
          'LOANS.RECORD_NOT_FOUND',
          `Loan record ${id} not found.`,
          { id },
        );
      }
      this.assertLoanScope(requester, loan, 'MakerCheckerService.resubmitRequest');

      if (loan.status !== 'REJECTED' && loan.status !== 'WITHDRAWN') {
        throw new CodedBadRequestException(
          'LOANS.NOT_RESUBMITTABLE',
          `Workflow Violation: only a REJECTED or WITHDRAWN application can be resubmitted — this one is ${loan.status}.`,
          { status: loan.status },
        );
      }
      // The member may have taken a live loan on this product while this one
      // sat rejected. Checked now so the branch finds out before an approver
      // spends time on it, rather than at approval.
      await this.assertNoLiveSiblingLoan(manager, loan, [
        'PENDING',
        'APPROVED',
        'DISBURSED',
      ]);

      const previousStatus = loan.status;
      previousReason = loan.rejectionReason ?? null;

      const routed = await this.routeForApproval(
        manager,
        loan.bankId,
        loan.branchId,
        Number(loan.loanAmount),
      );
      loan.status = routed.autoApprove ? 'APPROVED' : 'PENDING';
      loan.rejectionReason = null;
      // Cleared: it points at whoever rejected this loan, and leaving it
      // would misattribute the new review (or the auto-approval) to them.
      loan.checkerId = routed.autoApprove ? requester.id : null;
      loan.assignedApproverId = routed.autoApprove ? null : routed.approverId;
      loan.updatedBy = requester.id;
      await manager.save(loan);
      approverId = loan.assignedApproverId;
      loanNumber = loan.loanNumber;

      await this.logAudit(
        manager,
        id,
        loan.bankId,
        'RESUBMIT',
        previousStatus,
        loan.status,
        requester.id,
        note
          ?? (previousReason
            ? `Resubmitted after: ${previousReason}`
            : 'Resubmitted for another review'),
      );
      return {
        success: true,
        ...codedMessage(
          'LOANS.APPLICATION_RESUBMITTED',
          routed.autoApprove
            ? 'Loan application resubmitted and auto-approved — no approver is configured for this branch.'
            : 'Loan application resubmitted for review.',
        ),
      };
    });

    await this.notificationsService.notify(
      approverId,
      {
        type: 'LOAN_RESUBMITTED',
        title: 'Loan application resubmitted',
        message: `Loan application ${loanNumber ?? id} is back for review`
          + `${previousReason ? ` (previously rejected: ${previousReason})` : ''}`,
        link: '/my-tasks',
        alert: 'INAPP_LOAN_RESUBMITTED',
        values: { 'alert.ref': loanNumber ?? id, 'alert.by': personName(requester as any), 'alert.reason': previousReason ? `rejected — ${previousReason}` : '—' },
      },
      requester.id,
    );

    return result;
  }

  /**
   * PHASE 4: DISBURSEMENT
   * Logic: Create a Loan Liability Account and verify the Savings Wallet.
   */
  /**
   * What the loan modals need to show before anyone commits to anything:
   * what this branch has to lend with, and which heads a deduction may go to.
   *
   * One call rather than two, because both halves are opened at the same
   * moment by the same modal, and a picker that arrives after the figure it
   * sits next to reads as a bug.
   *
   * Read-only and gated on `loans:read`, which every maker and every approver
   * already holds — deliberately NOT on a general-ledger permission, which a
   * branch teller who can raise a loan has no reason to have. Nothing member-
   * identifying is exposed: a branch total and the society's own head names.
   */
  async fundingContext(bankId: string, branchId: string, user: UserEntity) {
    TenantScope.assertBranchAccess(user, bankId, branchId, 'this branch');
    const mgr = this.dataSource.manager;

    const base = await this.ledger.branchFunds(bankId, branchId, mgr);
    // What is free to lend: loan money members have not yet withdrawn is
    // spoken for (see assertBranchCanFund).
    const waiting = base ? await this.loanMoneyAwaitingWithdrawal(mgr, bankId, branchId) : 0;
    const funds = base ? { ...base, waiting, free: Number((base.total - waiting).toFixed(2)) } : null;
    // The group comes along so the picker can show it beneath the head, the
    // way Post a Voucher's does — "9 — Building Fund" under "Reserves and
    // Funds" is what tells a teller they picked the right one.
    const heads = await deductionHeadsQuery(mgr, bankId)
      .leftJoin('gl_groups', 'g', 'g.id = a."groupId"')
      .addSelect(['g."nameEn" AS g_nameen', 'g."nameKn" AS g_namekn'])
      .orderBy('a.code', 'ASC')
      .getRawAndEntities();

    const rawByIndex = heads.raw;
    return {
      success: true,
      data: {
        branchId,
        // null when the bank keeps no books — the caller shows nothing
        // rather than a misleading ₹0.00.
        funds,
        deductionHeads: heads.entities.map((h, i) => ({
          id: h.id,
          code: h.code,
          name: h.nameEn,
          nameKn: h.nameKn,
          groupName: rawByIndex[i]?.g_nameen ?? null,
          groupNameKn: rawByIndex[i]?.g_namekn ?? null,
          // Every name the head is known by, so a search in either language
          // finds it — same reason the voucher picker carries them.
          names: h.names ?? null,
        })),
      },
    };
  }

  async disburseRequest(id: string, body: any, requester: UserEntity) {
    let makerId: string | null = null;
    let loanNumber: string | null = null;
    // Step-by-step trail for the System Logs detail view — attached to the
    // error (not written here) so the global exception filter stays the
    // one write path; see system-log-exception.filter.ts.
    const trail = new SystemLogTrail();
    // Joins the ambient per-request transaction TenantTransactionInterceptor
    // opened (see its doc comment) rather than opening a second connection.
    const result = await runInTransaction(async () => {
      const manager = this.dataSource.manager;
      try {
        const loan = await this.findAndValidateLoan(manager, id, 'APPROVED');
        this.assertLoanScope(requester, loan, 'MakerCheckerService.disburseRequest');
        // The last line of defence, and the one that matters most: an approval
        // can be reversed, money already paid out cannot. Only a DISBURSED
        // sibling blocks here — an approved-but-unpaid twin is exactly what
        // disbursing this one resolves.
        await this.assertNoLiveSiblingLoan(manager, loan, ['DISBURSED']);
        await this.assertLoanBranchOperational(manager, loan);
        trail.step('Loan validated (APPROVED, scope confirmed)', {
          loanId: id,
        });

        // Resolved up-front (used to be looked up further down, after the
        // wallet check) so its targetSavingsProductId/targetShareProductId
        // can narrow the wallet lookup just below — a pure read, no
        // dependency on anything computed between the old and new position.
        const product = await resolveLoanProduct(manager, loan.productId);

        // Logic: Verify target Savings Account exists within the SAME Bank
        // AND is actually ACTIVE — previously this query had no status
        // filter at all despite its own error message claiming "active",
        // so a DORMANT/FROZEN/BLOCKED/CLOSED wallet still silently got
        // credited. Mirrors the linked-deposit-lien check further below,
        // which already correctly rejects a non-ACTIVE account.
        //
        // Narrowed by productId when the loan's product opted into targeted
        // crediting (targetSavingsProductId set — only possible for a
        // product created after that feature shipped). A legacy product
        // (targetSavingsProductId null, i.e. every product that existed
        // before it) runs the exact original unfiltered query — zero
        // behavior change for it.
        const walletWhere: Record<string, unknown> = {
          customerId: loan.customerId,
          accountType: AccountType.SAVINGS,
          bankId: loan.bankId,
          status: AccountStatus.ACTIVE,
        };
        if (product?.targetSavingsProductId) {
          walletWhere.productId = product.targetSavingsProductId;
        }
        const wallet = await manager.findOne(AccountEntity, {
          where: walletWhere,
        });

        if (!wallet) {
          // Distinguish "no wallet at all" from "one exists but isn't
          // active" so the disburser gets an actionable message instead of
          // a generic "no wallet" when the real fix is reactivating it.
          // Narrowed by the same productId filter (when set) so this
          // diagnostic stays accurate for a targeted product too — otherwise
          // an active-but-wrong-product wallet elsewhere would misreport
          // "exists but inactive" when actually none exists under the
          // LINKED product.
          const anyWalletWhere: Record<string, unknown> = {
            customerId: loan.customerId,
            accountType: AccountType.SAVINGS,
            bankId: loan.bankId,
          };
          if (product?.targetSavingsProductId) {
            anyWalletWhere.productId = product.targetSavingsProductId;
          }
          const anyWallet = await manager.findOne(AccountEntity, {
            where: anyWalletWhere,
          });
          throw anyWallet
            ? new CodedBadRequestException(
                'LOANS.WALLET_NOT_ACTIVE',
                `Disbursement Blocked: Customer's SAVINGS wallet (${anyWallet.accountNumber}) is ${anyWallet.status}, not ACTIVE. Reactivate it before disbursing.`,
                { accountNumber: anyWallet.accountNumber, status: anyWallet.status },
              )
            : new CodedBadRequestException(
                'LOANS.NO_WALLET',
                'Disbursement Blocked: Customer has no SAVINGS wallet in this bank.',
              );
        }
        trail.step('Wallet verified', { walletAccountId: wallet.id });

        // Actual disbursed amount can differ from the sanctioned loanAmount
        // (partial disbursement / part-drawdown facilities) — default to the
        // full sanctioned amount unless the disburser specifies otherwise.
        const disbursedAmount = Number(
          body?.disbursedAmount ?? loan.loanAmount,
        );
        // A malformed override (non-numeric, negative, zero) previously sailed
        // straight through — NaN comparisons are always false, so the
        // "fees exceed disbursed amount" guard below silently never fired for
        // one, and the bad value would have reached the wallet-credit step
        // and DB insert instead of failing here with a clear message.
        if (!Number.isFinite(disbursedAmount) || disbursedAmount <= 0) {
          throw new CodedBadRequestException(
            'LOANS.DISBURSED_AMOUNT_INVALID',
            'disbursedAmount must be a positive number.',
          );
        }

        // Processing fee + share-credit are configured on the loan's product
        // — a loan with no productId (or no fee/share rules configured)
        // simply gets fee=0/shareCredit=0, identical to today's behavior.
        // The customer owes the FULL disbursedAmount regardless — fee/
        // share-credit are deducted from the payout that reaches their
        // wallet, not from the debt itself. A branch can override either
        // computed value at the point of disbursement (e.g. a fee waiver) —
        // omitting the override behaves exactly as before. `product` was
        // already resolved above, ahead of the wallet lookup.

        const computeCharge = (
          type: 'FLAT' | 'PERCENTAGE' | null,
          value: number | null,
        ): number => {
          if (!type || value == null) return 0;
          return Number(
            (type === 'FLAT' ? value : disbursedAmount * (value / 100)).toFixed(
              2,
            ),
          );
        };

        const processingFee =
          body?.processingFeeOverride != null
            ? Number(body.processingFeeOverride)
            : computeCharge(
                product?.processingFeeType ?? null,
                product?.processingFeeValue ?? null,
              );
        const shareCredit =
          body?.shareCreditOverride != null
            ? Number(body.shareCreditOverride)
            : computeCharge(
                product?.shareCreditType ?? null,
                product?.shareCreditValue ?? null,
              );

        if (
          !Number.isFinite(processingFee) ||
          processingFee < 0 ||
          !Number.isFinite(shareCredit) ||
          shareCredit < 0
        ) {
          throw new CodedBadRequestException(
            'LOANS.FEE_OVERRIDE_INVALID',
            'processingFeeOverride and shareCreditOverride must be non-negative numbers.',
          );
        }

        // Deductions into the society's own heads — a building fund, a
        // welfare fund. Carried from the application unless the disburser
        // adjusted them here, and re-validated against the LIVE chart either
        // way: a head that was postable when the application was raised may
        // have been retired, rebound to a product, or turned into a control
        // head since, and it is THIS posting that has to be correct.
        const deductions = await resolveLoanDeductions(
          manager,
          loan.bankId,
          body?.deductions ?? loan.deductions ?? [],
        );
        const deductionTotal = totalDeductions(deductions);

        if (processingFee + shareCredit + deductionTotal > disbursedAmount) {
          const held = Number(
            (processingFee + shareCredit + deductionTotal).toFixed(2),
          );
          throw new CodedBadRequestException(
            'LOANS.FEES_EXCEED_DISBURSED_AMOUNT',
            `Disbursement Blocked: ₹${held.toFixed(2)} would be held back from a ₹${disbursedAmount.toFixed(2)} `
              + 'disbursement, leaving the borrower nothing. Check the processing fee, share credit and deductions.',
            { held: held.toFixed(2), disbursedAmount: disbursedAmount.toFixed(2) },
          );
        }
        trail.step('Fees computed', {
          disbursedAmount,
          processingFee,
          shareCredit,
          deductionTotal,
          deductionCount: deductions.length,
        });

        // A branch cannot lend money the society does not have at it.
        //
        // The disbursement itself moves no cash — it credits the member's
        // savings account — so this is deliberately NOT a till check. What it
        // measures is the funds standing behind the advance: the branch's
        // drawer plus its balances at the banks it keeps money in. The member
        // can draw that credit the moment it lands, and the society must be
        // able to honour it.
        //
        // A newly opened branch holding nothing is therefore refused, and the
        // remedy is the real-world one the app already supports: head office
        // funds the branch, then it lends. No dummy balance is created to get
        // around this — a fabricated opening figure would put money on the
        // balance sheet that does not exist, which is the one thing the books
        // must never say.
        const funds = await this.assertBranchCanFund(
          manager,
          loan.bankId,
          loan.branchId,
          disbursedAmount,
          'DISBURSE',
        );
        trail.step('Branch funds checked', {
          available: funds?.total ?? null,
          disbursedAmount,
        });

        // Share-credit requires an existing, active Share Account for this
        // customer at this bank — mirrors the SAVINGS-wallet requirement
        // above (the branch must open one before this loan can disburse).
        //
        // Three branches, keyed on the product's own two new fields:
        //  - targetSavingsProductId set + targetShareProductId NOT set: a
        //    new-style product that explicitly opted OUT of share crediting
        //    (left the share-product picker blank at creation) — skip
        //    silently, no lookup, no error, no deduction.
        //  - targetSavingsProductId set + targetShareProductId set: narrow
        //    the lookup to that specific product's account; still blocks
        //    disbursement if none active under that specific product.
        //  - targetSavingsProductId NOT set (legacy product, i.e. every
        //    product that existed before this feature): both new fields are
        //    ignored, runs the exact original unfiltered query — zero
        //    behavior change for it.
        let shareAccount: AccountEntity | null = null;
        if (shareCredit > 0) {
          if (product?.targetSavingsProductId && !product?.targetShareProductId) {
            trail.step('Share credit skipped — product opted out (no Share product linked)');
          } else {
            const shareWhere: Record<string, unknown> = {
              customerId: loan.customerId,
              accountType: AccountType.SHARE,
              bankId: loan.bankId,
              status: AccountStatus.ACTIVE,
            };
            if (product?.targetShareProductId) {
              shareWhere.productId = product.targetShareProductId;
            }
            shareAccount = await manager.findOne(AccountEntity, {
              where: shareWhere,
            });
            if (!shareAccount) {
              throw new CodedBadRequestException(
                'LOANS.NO_SHARE_ACCOUNT',
                'Disbursement Blocked: this product credits a Share Account, but the customer has no active Share Account in this bank — open one first.',
              );
            }
            trail.step('Share account verified', {
              shareAccountId: shareAccount.id,
            });
          }
        }

        const netToWallet = Number(
          (disbursedAmount - processingFee - shareCredit - deductionTotal).toFixed(2),
        );

        let loanAccountNumber: string;
        try {
          loanAccountNumber = await this.nrService.getNextNumber(
            loan.bankId,
            'LOAN_ACCOUNT',
            { branchId: loan.branchId },
          );
        } catch {
          loanAccountNumber = `LN-${Date.now()}`;
        }

        // Derive the loan account's type from the loan's actual category
        // (HOME_LOAN/AUTO_LOAN/etc.) instead of always tagging it
        // PERSONAL_LOAN — falls back to PERSONAL_LOAN only for loan types
        // with no matching AccountType member (e.g. WORKING_CAPITAL).
        const derivedAccountType =
          (AccountType as Record<string, AccountType>)[loan.loanType] ??
          AccountType.PERSONAL_LOAN;

        // 1. Create the Loan Account (The debt record) — currentBalance
        // represents principal OWED, mirrored by loan.principalOutstanding below.
        const loanAccount = await manager.save(
          manager.create(AccountEntity, {
            customerId: loan.customerId,
            bankId: loan.bankId,
            branchId: loan.branchId,
            accountNumber: loanAccountNumber,
            accountType: derivedAccountType,
            // Which product this advance was made under. Deposit accounts
            // have always carried it; loan accounts did not, so nothing
            // downstream could tell a Gold Loan account from a Vehicle Loan
            // one — they were all just PERSONAL_LOAN. That is what stopped a
            // bank giving its own loan product a line of its own in the
            // ledger, and it left every loan account unattributable.
            productId: loan.productId ?? null,
            currentBalance: disbursedAmount,
            availableBalance: disbursedAmount,
            lienAmount: 0,
            status: AccountStatus.ACTIVE,
          }),
        );

        // 1b. A real transaction entry backing the loan account's opening
        // balance — previously the account was created with currentBalance
        // already set to disbursedAmount with no ledger entry to show for
        // it, so the account's own Transactions tab looked empty even
        // though the full amount "happened" to it at creation. CREDIT here
        // mirrors how recordRepayment()/settleLoan() DEBIT this same account
        // to reduce what's owed — disbursement is the inverse: it's what
        // establishes the debt in the first place.
        await manager.save(
          manager.create(TransactionEntity, {
            accountId: loanAccount.id,
            bankId: loan.bankId,
            transactionNumber: generateReference('TXN'),
            type: 'CREDIT',
            amount: disbursedAmount,
            note: 'Loan disbursed',
            reference: loan.loanNumber ?? undefined,
            channel: TransactionChannel.SYSTEM,
            valueDate: BusinessClock.now(),
            runningBalanceSnapshot: loanAccount.currentBalance,
            createdBy: requester.id,
            updatedBy: requester.id,
          }),
        );
        trail.step('Loan account created', {
          loanAccountId: loanAccount.id,
          loanAccountNumber: loanAccount.accountNumber,
        });

        // 2. Credit the customer's wallet — posted as SEPARATE ledger lines
        // (gross in, then one DEBIT per deduction) rather than a single
        // pre-netted credit. A lone "₹9,800" line for a ₹10,000 loan is
        // unexplainable to the customer at the counter and unauditable
        // later: nothing on the statement says where the missing ₹200 went.
        // Posting the gross amount and each deduction separately makes the
        // statement self-explanatory, keeps every fee individually
        // traceable, and means any deduction added later just adds another
        // line here instead of silently shrinking one opaque net figure.
        // The wallet's final balance is identical either way.
        // Disbursing on a past working date: the member's accounts must have
        // nothing posted by staff since, and interest credited to them after
        // that day is recalculated (no-op on today).
        await this.backdated.prepareDeposit(manager, wallet, requester.id);
        if (shareAccount && shareAccount.id !== wallet.id) {
          await this.backdated.prepareDeposit(manager, shareAccount, requester.id);
        }
        const walletMovements: { type: 'CREDIT' | 'DEBIT'; amount: number; note: string }[] = [];
        if (disbursedAmount > 0) {
          walletMovements.push({
            type: 'CREDIT',
            amount: disbursedAmount,
            note: `Loan disbursed (LN: ${loanAccount.accountNumber})`,
          });
        }
        if (processingFee > 0) {
          walletMovements.push({
            type: 'DEBIT',
            amount: processingFee,
            note: `Loan processing fee (LN: ${loanAccount.accountNumber})`,
          });
        }
        if (shareCredit > 0) {
          walletMovements.push({
            type: 'DEBIT',
            amount: shareCredit,
            note: `Share account credit deducted (LN: ${loanAccount.accountNumber})`,
          });
        }
        // One line per deduction, named after the head the money went to —
        // exactly the reason the gross-plus-deductions shape above exists.
        // "Building Fund ₹500" on the statement is answerable at the counter;
        // a net figure ₹500 short is not.
        for (const d of deductions) {
          walletMovements.push({
            type: 'DEBIT',
            amount: d.amount,
            note: `${d.name} deducted (LN: ${loanAccount.accountNumber})`,
          });
        }

        if (walletMovements.length > 0) {
          // Each movement is stamped a millisecond apart rather than sharing
          // one timestamp. Postgres's now() — the default behind created_at —
          // is CONSTANT for an entire transaction, so all of these rows would
          // otherwise be written with byte-identical timestamps; the
          // statement's `ORDER BY created_at DESC` then has nothing to break
          // the tie with and returns them in whatever order the rows happen
          // to come back, which showed the group ascending inside a
          // newest-first list (the gross credit above its own deductions).
          // Explicit offsets record the true posting sequence in the data, so
          // the statement reads newest-first consistently and the running
          // balances line up with the order they're displayed in.
          const postedAt = Date.now();
          walletMovements.forEach((movement, index) => {
            (movement as any).createdAt = new Date(postedAt + index);
          });

          for (const movement of walletMovements) {
            const delta = movement.type === 'CREDIT' ? movement.amount : -movement.amount;
            wallet.currentBalance = Number(
              (Number(wallet.currentBalance) + delta).toFixed(2),
            );
            wallet.availableBalance = Number(
              (Number(wallet.availableBalance) + delta).toFixed(2),
            );
            // A SIMPLE-interest savings account earns on its interest base,
            // which every counter deposit/withdrawal already moves (see
            // AccountsService.postTransactionCore()). Loan proceeds landing
            // here were the one credit that did not, so the member earned
            // nothing on them.
            if (
              wallet.interestCalculationMethod === InterestCalculationMethod.SIMPLE &&
              wallet.interestPrincipalBase != null &&
              !RENEWABLE_DEPOSIT_TYPES.includes(wallet.accountType)
            ) {
              wallet.interestPrincipalBase = Number(
                (Number(wallet.interestPrincipalBase) + delta).toFixed(2),
              );
            }
            await manager.save(
              manager.create(TransactionEntity, {
                accountId: wallet.id,
                bankId: loan.bankId,
                transactionNumber: generateReference('TXN'),
                type: movement.type,
                amount: movement.amount,
                note: movement.note,
                reference: loan.loanNumber ?? undefined,
                channel: TransactionChannel.SYSTEM,
                valueDate: BusinessClock.now(),
                createdAt: (movement as any).createdAt,
                // Snapshot AFTER this movement — each row shows the balance
                // the customer actually had at that point in the sequence,
                // so the statement reconciles line by line.
                runningBalanceSnapshot: wallet.currentBalance,
                createdBy: requester.id,
                updatedBy: requester.id,
              }),
            );
          }
          wallet.lastTransactionDate = BusinessClock.now();
          wallet.updatedBy = requester.id;
          await manager.save(wallet);
          trail.step('Wallet credited', {
            gross: disbursedAmount,
            processingFee,
            shareCredit,
            netToWallet,
            ledgerLines: walletMovements.length,
          });
        }

        // 3. Credit the Share Account, if this product has a share-credit rule.
        if (shareAccount && shareCredit > 0) {
          shareAccount.currentBalance = Number(
            (Number(shareAccount.currentBalance) + shareCredit).toFixed(2),
          );
          shareAccount.availableBalance = Number(
            (Number(shareAccount.availableBalance) + shareCredit).toFixed(2),
          );
          shareAccount.lastTransactionDate = BusinessClock.now();
          shareAccount.updatedBy = requester.id;
          await manager.save(shareAccount);
          await manager.save(
            manager.create(TransactionEntity, {
              accountId: shareAccount.id,
              bankId: loan.bankId,
              transactionNumber: generateReference('TXN'),
              type: 'CREDIT',
              amount: shareCredit,
              note: `Loan processing — share account credit (LN: ${loanAccount.accountNumber})`,
              reference: loan.loanNumber ?? undefined,
              channel: TransactionChannel.SYSTEM,
              valueDate: BusinessClock.now(),
              runningBalanceSnapshot: shareAccount.currentBalance,
              createdBy: requester.id,
              updatedBy: requester.id,
            }),
          );
          trail.step('Share account credited', { shareCredit });
        }

        // 3B. Loan Against Deposit: place a lien on the linked FD/RD equal to
        // the disbursed amount, blocking withdrawal/closure of that deposit
        // while this loan is outstanding. Re-validates the 90% LTV against
        // the deposit's CURRENT balance (it may have moved since
        // application) — this is what finally makes availableBalance =
        // currentBalance - lienAmount a real invariant instead of a comment.
        if (loan.linkedDepositAccountId) {
          const linkedDeposit = await manager.findOne(AccountEntity, {
            where: { id: loan.linkedDepositAccountId, bankId: loan.bankId },
          });
          if (!linkedDeposit || linkedDeposit.status !== AccountStatus.ACTIVE) {
            throw new CodedBadRequestException(
              'LOANS.LINKED_DEPOSIT_INACTIVE',
              'Disbursement Blocked: the linked deposit account is no longer active.',
            );
          }
          const maxBorrowable = Number(linkedDeposit.currentBalance) * 0.9;
          if (disbursedAmount > maxBorrowable) {
            throw new CodedBadRequestException(
              'LOANS.EXCEEDS_DEPOSIT_LTV',
              `Disbursement Blocked: disbursed amount exceeds 90% of the linked deposit's current balance (max: ₹${maxBorrowable.toFixed(2)}).`,
              { maxBorrowable: maxBorrowable.toFixed(2) },
            );
          }
          linkedDeposit.lienAmount = Number(
            (Number(linkedDeposit.lienAmount) + disbursedAmount).toFixed(2),
          );
          linkedDeposit.availableBalance = Number(
            (Number(linkedDeposit.availableBalance) - disbursedAmount).toFixed(
              2,
            ),
          );
          linkedDeposit.updatedBy = requester.id;
          await manager.save(linkedDeposit);
          trail.step('Deposit lien placed', {
            linkedDepositAccountId: linkedDeposit.id,
            disbursedAmount,
          });
        }

        // 4. Update loan status + interest-accrual/fee/share-credit snapshots
        const disbursedAt = BusinessClock.now();
        loan.status = 'DISBURSED';
        loan.disbursedAmount = disbursedAmount;
        loan.disbursedAt = disbursedAt;
        loan.disburserId = requester.id;
        loan.loanAccountId = loanAccount.id;
        loan.principalOutstanding = disbursedAmount;
        loan.interestOutstanding = 0;
        loan.lastInterestAccrualDate = disbursedAt;
        loan.processingFeeCharged = processingFee;
        loan.shareCreditAmount = shareCredit;
        // Snapshot what was ACTUALLY held back, which may differ from what
        // the application asked for if the disburser adjusted it — same
        // philosophy as processingFeeCharged/shareCreditAmount above.
        loan.deductions = deductions.map((d) => ({
          glAccountId: d.glAccountId,
          amount: d.amount,
        }));
        loan.shareAccountId = shareAccount?.id ?? null;
        // Recorded regardless of whether netToWallet ended up > 0 — `wallet`
        // is still the account this disbursement actually resolved against
        // and validated as ACTIVE, even in the edge case where fee +
        // share-credit consumed the entire disbursed amount.
        loan.disbursementAccountId = wallet.id;
        // Locked at disbursement — every real accrual/repayment/settlement
        // from this point on reads these off the loan itself, never the
        // live product (see computeAccrual()'s doc comment for why).
        loan.interestAccrualFrequency = product?.interestAccrualFrequency ?? null;
        loan.accrualTimingMode = product?.accrualTimingMode ?? null;
        loan.penalInterestRate = product?.penalInterestRate ?? null;
        loan.interestCalculationMethod = product?.interestCalculationMethod ?? null;
        // Due date = when this loan's sanctioned tenure ends — the only
        // "due date" concept in this flexible-accrual (no fixed EMI) model.
        // Null if no tenure was recorded, meaning this loan can never become
        // "overdue" and never accrues penalty interest. Shared with the
        // account-product simulator via computeLoanDueDate() — see its doc
        // comment for the DAYS/WEEKS/MONTHS tenure-unit convention.
        loan.dueDate = computeLoanDueDate(
          disbursedAt,
          loan.tenureMonths,
          product?.interestAccrualFrequency,
        );
        await manager.save(loan);
        makerId = loan.makerId;
        loanNumber = loan.loanNumber;
        trail.step('Loan status updated to DISBURSED');

        await this.logAudit(
          manager,
          id,
          loan.bankId,
          'DISBURSE',
          'APPROVED',
          'DISBURSED',
          requester.id,
          `Funded to LN: ${loanAccount.accountNumber}. Fee: ₹${processingFee}, Share credit: ₹${shareCredit}, Net to wallet: ₹${netToWallet}.`,
        );

        // The society's own side of the disbursement, as ONE voucher: it
        // gains a receivable for the full sanctioned amount, split across what
        // the borrower actually received, what was kept as processing fee, and
        // what became their shareholding. Before this, the fee was deducted
        // from the borrower and then existed nowhere as income.
        await this.ledger.onLoanDisbursement(
          {
            bankId: loan.bankId,
            branchId: loanAccount.branchId ?? null,
            loanId: loan.id,
            loanAccountId: loanAccount.id,
            loanAccountType: loanAccount.accountType,
            loanNumber: loan.loanNumber ?? null,
            borrowerName: wallet.accountNumber,
            disbursedAmount,
            processingFee,
            shareCredit,
            netToWallet,
            walletAccountId: wallet.id,
            walletAccountType: wallet.accountType,
            shareAccountId: shareAccount?.id ?? null,
            deductions,
            userId: requester.id,
          },
          manager,
        );

        // Back-dated: the loan has been running since that day — accrue its
        // interest up to today (split at each year-end), and recalculate the
        // member's deposit interest on the credited balance.
        await this.backdated.finishLoan(manager, loan, requester.id);
        await this.backdated.finishDeposit(manager, wallet, requester.id);
        if (shareAccount && shareAccount.id !== wallet.id) {
          await this.backdated.finishDeposit(manager, shareAccount, requester.id);
        }

        return {
          success: true,
          loanAccountNumber: loanAccount.accountNumber,
          disbursedToWallet: wallet.accountNumber,
          processingFee,
          shareCredit,
          deductions,
          deductionTotal,
          netToWallet,
        };
      } catch (error: any) {
        this.logger.error(`[DISBURSE ERROR] ${getErrorMessage(error)}`);
        if (error && typeof error === 'object')
          error.systemLogBreadcrumbs = trail.steps;
        throw error;
      }
    });

    await this.notificationsService.notify(
      makerId,
      {
        type: 'LOAN_DISBURSED',
        title: 'Loan disbursed',
        message: `Loan application ${loanNumber ?? id} has been disbursed.`,
        link: '/my-tasks',
        alert: 'INAPP_LOAN_DISBURSED',
        values: { 'alert.ref': loanNumber ?? id, 'alert.by': personName(requester as any) },
      },
      requester.id,
    );

    return result;
  }

  /**
   * Record a repayment against a DISBURSED loan. Unlike a generic account
   * transaction (AccountsService.postTransaction, used by every other
   * account type), this is loan-aware: it first accrues any interest owed
   * since the last accrual check (see computeAccrual()), then allocates the
   * payment interest-first, principal-second. A customer paying an amount
   * <= the currently-accrued interest is, mechanically, an interest-only
   * payment — no special mode/flag needed. Legacy loans predating this
   * model (principalOutstanding still null — shouldn't happen after the
   * one-off backfill, but defends against it) fall back to a plain DEBIT
   * with no split, identical to the old behavior.
   *
   * This is the settle-modal's "Repayment" card's SAME endpoint whenever
   * the entered amount is below the full payoff figure (at/above it routes
   * to settleLoan()'s FULL mode instead — see the modal's isFullPayoff()).
   * Never asks for a reason — a lower amount here is an ordinary partial
   * payment (this endpoint's whole reason for existing), not a deviation to
   * justify; only settleLoan() gates on that, and only for amounts ABOVE
   * the calculated figure (rounding up), which this endpoint's own
   * `amount &gt; totalOutstanding` guard below never even lets through.
   */
  // ── Closing a loan while working on a past date ─────────────────────────
  //
  // The society's rule: the figures on a past date are shown as they stood
  // that day, but a loan only CLOSES at what is owed as of TODAY. Otherwise
  // switching to an earlier date would quietly drop the interest that has
  // run since — nobody would pay it. So on a past date:
  //  - a part payment is recorded on that date (interest first), and the
  //    rest carries forward with interest up to today;
  //  - a payment that would clear the loan on that date is refused unless it
  //    covers today's full amount, in which case the loan is closed TODAY at
  //    today's figures;
  //  - principal cannot be paid off in full on a past date.

  /** What closing this loan costs as of today: the stored loan, the real clock. */
  private async closeTodayFigures(loan: LoanApplicationEntity) {
    const product = await resolveLoanProduct(this.dataSource.manager, loan.productId);
    const principal = Number(loan.principalOutstanding ?? 0);
    const interest = computeAccrualToDate(loan, new Date(), { forClosure: true }).newInterestOutstanding;
    const fcPct = Number(product?.foreclosureChargePercent ?? 0);
    const foreclosureCharge = fcPct > 0 ? Number((principal * fcPct / 100).toFixed(2)) : 0;
    const total = Number((principal + interest + foreclosureCharge).toFixed(2));
    // What was owed on the working date (interest accrued since taken back).
    const asOf = loanAsOf(loan, BusinessClock.now());
    const interestOnDate = computeAccrualToDate(asOf, BusinessClock.now(), { forClosure: true }).newInterestOutstanding;
    const owedOnDate = Number((principal + interestOnDate + foreclosureCharge).toFixed(2));
    return { principal, interest, interestOnDate, foreclosureCharge, total, owedOnDate, rounded: roundToRupee(total).rounded };
  }

  private closeNeedsTodayError(f: { total: number; owedOnDate: number; rounded: number }) {
    const wd = BusinessClock.workingDate()!;
    return new CodedBadRequestException(
      'WORKING_DATE.LOAN_CLOSE_NEEDS_TODAY_AMOUNT',
      `A loan can only be closed at what is owed as of today: ₹${f.rounded.toFixed(2)}. `
        + `On ${wd} ₹${f.owedOnDate.toFixed(2)} was owed — a payment recorded on that date must be less than that; `
        + 'the rest stays on the loan and carries interest up to today.',
      { date: wd, owedOnDate: f.owedOnDate.toFixed(2), closeToday: f.rounded.toFixed(2) },
    );
  }

  /**
   * Decide what a payment made on a past working date may do. Returns
   * 'TODAY' when it is a full closure that covers today's amount (the caller
   * then closes the loan as of today), 'PAST' for an allowed part payment.
   */
  private async backdatedPaymentRule(
    id: string,
    kind: 'REPAY' | 'FULL' | 'INTEREST_ONLY' | 'PRINCIPAL_ONLY',
    amount: number | null,
  ): Promise<'TODAY' | 'PAST'> {
    const loan = await this.dataSource.getRepository(LoanApplicationEntity).findOne({ where: { id } });
    if (!loan || loan.status !== 'DISBURSED' || loan.principalOutstanding == null) return 'PAST';
    const f = await this.closeTodayFigures(loan);
    if (kind === 'INTEREST_ONLY') return 'PAST';
    if (kind === 'PRINCIPAL_ONLY') {
      const req = amount ?? f.principal;
      if (req >= f.principal - 0.005) {
        throw new CodedBadRequestException(
          'WORKING_DATE.LOAN_PRINCIPAL_CLEAR_NEEDS_TODAY',
          `The whole principal cannot be repaid on a past date — the loan would stop earning interest from ${BusinessClock.workingDate()} without the interest since being paid. Close the loan for ₹${f.rounded.toFixed(2)} (what is owed today), or pay less than ₹${f.principal.toFixed(2)} now.`,
          { date: BusinessClock.workingDate()!, principal: f.principal.toFixed(2), closeToday: f.rounded.toFixed(2) },
        );
      }
      return 'PAST';
    }
    if (kind === 'FULL') {
      if (amount != null && amount < f.rounded - 0.005) throw this.closeNeedsTodayError(f);
      return 'TODAY';
    }
    // A plain repayment: fine below what was owed that day; at or above it,
    // it clears the loan — allowed only for today's full amount.
    if (amount != null && amount >= roundToRupee(f.owedOnDate).rounded - 0.005) {
      if (amount < f.rounded - 0.005) throw this.closeNeedsTodayError(f);
      return 'TODAY';
    }
    return 'PAST';
  }

  async recordRepayment(id: string, body: any, requester: UserEntity) {
    if (BusinessClock.isBackdated()) {
      const rule = await this.backdatedPaymentRule(id, 'REPAY', Number(body?.amount));
      if (rule === 'TODAY') {
        // Pays today's full amount: close the loan as of today.
        const wd = BusinessClock.workingDate();
        const res: any = await BusinessClock.run(null, () => this.settleLoan(id, { ...body, mode: 'FULL' }, requester));
        return { ...res, closedAsOfToday: true, workingDate: wd };
      }
    }
    // Joins the ambient per-request transaction TenantTransactionInterceptor
    // opened (see its doc comment) rather than opening a second connection.
    const result = await runInTransaction(async () => {
      const manager = this.dataSource.manager;
      const loan = await this.findAndValidateLoan(manager, id, 'DISBURSED');
      this.assertLoanScope(requester, loan, 'MakerCheckerService.recordRepayment');
      await this.assertLoanBranchOperational(manager, loan);

      if (!loan.loanAccountId) {
        throw new CodedBadRequestException(
          'LOANS.NO_LOAN_ACCOUNT_TO_REPAY',
          'This loan has no associated loan account to repay against.',
        );
      }
      const account = await manager.findOne(AccountEntity, {
        where: { id: loan.loanAccountId },
      });
      if (!account) {
        throw new CodedNotFoundException('LOANS.ACCOUNT_NOT_FOUND', 'Loan account not found.');
      }
      if (account.status !== AccountStatus.ACTIVE) {
        throw new CodedBadRequestException(
          'LOANS.ACCOUNT_NOT_ACTIVE_FOR_REPAYMENT',
          `Cannot post a repayment against an account with status: ${account.status}.`,
          { status: account.status },
        );
      }

      // Repaying on a past working date: interest accrued after that day is
      // taken back out first, so the split below is what was owed THAT day.
      await this.backdated.prepareLoan(manager, loan, account.id, requester.id);

      const amount = Number(body?.amount);
      if (!amount || amount <= 0) {
        throw new CodedBadRequestException(
          'LOANS.REPAYMENT_AMOUNT_INVALID',
          'Repayment amount must be a positive number.',
        );
      }

      let interestPaid = 0;
      let principalPaid = amount;
      let remainingPrincipal = Number(loan.principalOutstanding ?? 0);
      let remainingInterest = Number(loan.interestOutstanding ?? 0);
      // A legacy loan predating the accrual model never gets past this check,
      // so interestPaid/principalPaid above stay an ASSUMED (not computed)
      // 0/amount split — must not be persisted as if it were real (see
      // TransactionEntity.interestComponent's doc comment).
      const hasRealSplit = loan.principalOutstanding != null;

      if (loan.principalOutstanding != null) {
        // Charge every day up to the payment: whole periods plus the days of
        // the current period (computeAccrualToDate), so a payment never skips
        // the part-month and the next posting starts from today.
        const { newInterestOutstanding, newLastAccrualDate, penaltyInterestAccrued: freshPenalty } = computeAccrualToDate(
          loan,
          BusinessClock.now(),
        );
        // This call's own live delta (computed directly here, not via
        // realizeLoanAccrual()) — accumulate it into the persisted running
        // total the same way that function would have, before the
        // payment-driven cap below runs.
        loan.penaltyInterestAccrued = Number(
          (Number(loan.penaltyInterestAccrued ?? 0) + freshPenalty).toFixed(2),
        );

        const totalOutstanding =
          Number(loan.principalOutstanding) + newInterestOutstanding;
        if (amount > totalOutstanding) {
          throw new CodedBadRequestException(
            'LOANS.OVERPAYMENT',
            `Payment of ₹${amount} exceeds total outstanding (₹${totalOutstanding.toFixed(2)}) — cannot overpay.`,
            { amount, totalOutstanding: totalOutstanding.toFixed(2) },
          );
        }

        interestPaid = Number(
          Math.min(amount, newInterestOutstanding).toFixed(2),
        );
        principalPaid = Number((amount - interestPaid).toFixed(2));
        remainingInterest = Number(
          (newInterestOutstanding - interestPaid).toFixed(2),
        );
        remainingPrincipal = Number(
          (Number(loan.principalOutstanding) - principalPaid).toFixed(2),
        );

        loan.interestOutstanding = remainingInterest;
        loan.principalOutstanding = remainingPrincipal;
        loan.lastInterestAccrualDate = newLastAccrualDate;
        // A payment isn't attributed penalty-first or base-first — this
        // just enforces the one invariant that has to hold regardless:
        // penalty owed can never exceed interest owed at all. See
        // LoanApplicationEntity.penaltyInterestAccrued's own doc comment.
        loan.penaltyInterestAccrued = Math.min(
          Number(loan.penaltyInterestAccrued ?? 0),
          remainingInterest,
        );
        await manager.save(loan);

        // Loan Against Deposit: once fully paid off, release the lien in
        // full (no proportional partial release) so the deposit becomes
        // freely withdrawable/closable again, exactly as before it secured
        // this loan.
        if (
          loan.linkedDepositAccountId &&
          remainingPrincipal === 0 &&
          remainingInterest === 0
        ) {
          const linkedDeposit = await manager.findOne(AccountEntity, {
            where: { id: loan.linkedDepositAccountId },
          });
          if (linkedDeposit) {
            const releaseAmount = Number(loan.disbursedAmount ?? 0);
            linkedDeposit.lienAmount = Number(
              Math.max(
                0,
                Number(linkedDeposit.lienAmount) - releaseAmount,
              ).toFixed(2),
            );
            linkedDeposit.availableBalance = Number(
              (Number(linkedDeposit.availableBalance) + releaseAmount).toFixed(
                2,
              ),
            );
            linkedDeposit.updatedBy = requester.id;
            await manager.save(linkedDeposit);
          }
        }
      }

      // The account's balance is a shadow ledger of principalOutstanding
      // ONLY (set equal to it at disbursement — see disburseRequest()) —
      // interest and fees never touch it. Checking/decrementing it by the
      // full `amount` here was wrong: an interest-heavy repayment would
      // drain this "principal owed" tracker by the interest portion too,
      // even though interest was never part of it — eventually making a
      // legitimate later payoff of the real remaining principal look like
      // insufficient balance.
      if (principalPaid > Number(account.availableBalance)) {
        throw new CodedBadRequestException(
          'LOANS.INSUFFICIENT_PRINCIPAL_BALANCE',
          `Insufficient outstanding principal balance. Available: ₹${account.availableBalance}, Requested: ₹${principalPaid}.`,
          { available: account.availableBalance, requested: principalPaid },
        );
      }
      account.currentBalance = Number(
        (Number(account.currentBalance) - principalPaid).toFixed(2),
      );
      account.availableBalance = Number(
        (Number(account.availableBalance) - principalPaid).toFixed(2),
      );
      account.lastTransactionDate = BusinessClock.now();
      account.updatedBy = requester.id;
      await manager.save(account);

      await manager.save(
        manager.create(TransactionEntity, {
          accountId: account.id,
          bankId: loan.bankId,
          transactionNumber: generateReference('TXN'),
          type: 'DEBIT',
          amount,
          note: body?.note ?? 'Loan repayment',
          reference: body?.reference ?? loan.loanNumber ?? undefined,
          channel:
            (body?.channel as TransactionChannel) ?? TransactionChannel.BRANCH,
          valueDate: BusinessClock.now(),
          // Same fix as settleLoan()'s identical assignment — account
          // .currentBalance is a principal-only shadow ledger, so an
          // interest-heavy repayment would otherwise show a "Balance After"
          // barely different from before it, even though real money moved.
          // For a legacy loan with no real split, there's no accrual model
          // to compute a true total from, so this falls back to the
          // pre-existing behavior (account.currentBalance) unchanged.
          runningBalanceSnapshot: hasRealSplit
            ? Number((remainingPrincipal + remainingInterest).toFixed(2))
            : account.currentBalance,
          interestComponent: hasRealSplit ? interestPaid : null,
          principalComponent: hasRealSplit ? principalPaid : null,
          createdBy: requester.id,
          updatedBy: requester.id,
        }),
      );

      // Principal retires the receivable; interest is income. Split because
      // they mean different things on the statements — one shrinks an asset,
      // the other feeds Net Profit.
      await this.ledger.onLoanRepayment(
        {
          bankId: loan.bankId,
          branchId: account.branchId ?? null,
          loanId: loan.id,
          loanAccountId: account.id,
          loanAccountType: account.accountType,
          loanNumber: loan.loanNumber ?? null,
          borrowerName: account.accountNumber,
          principalPaid,
          interestPaid,
          channel: (body?.channel as string) ?? TransactionChannel.BRANCH,
          userId: requester.id,
        },
        manager,
      );

      // Back-dated partial payment: the rest carries forward — interest
      // from that day to today on the reduced principal.
      await this.backdated.finishLoan(manager, loan, requester.id);

      return {
        success: true,
        interestPaid,
        principalPaid,
        remainingPrincipal,
        remainingInterest,
      };
    });

    return result;
  }

  /**
   * Close out (or partially pay against) a disbursed loan in one of three
   * modes — every actual rupee figure applied to the loan/account is always
   * server-computed, never a client amount blindly trusted:
   *
   *  - FULL: applies the exact principal + live-accrued interest +
   *    foreclosure charge (per the product's foreclosureChargePercent, if
   *    any). `body.amount`/`body.reason` are optional — see the rounding/
   *    override note below.
   *  - INTEREST_ONLY: applies interest, capped at whatever's actually
   *    accrued right now (`body.amount` may ask for less — a genuine
   *    partial payment, interest stays partly outstanding — or more, which
   *    just clears it and waives the rest; either way `body.amount` is
   *    required). Principal untouched.
   *  - PRINCIPAL_ONLY: applies principal, capped at what's actually
   *    outstanding (`body.amount` optional — omit it to pay the entire
   *    remaining principal, same as before this mode gained a client
   *    amount at all). Interest untouched.
   *
   * Closing is determined by OUTCOME, not by which mode was used: the loan
   * (and its account) close the instant a settlement leaves BOTH principal
   * and interest at zero, regardless of which of the three modes got it
   * there — e.g. Principal Only paying off the last of the principal when
   * interest already happened to be zero closes the loan exactly like FULL
   * would, since at that point there's genuinely nothing left owed. This
   * mirrors the Loan-Against-Deposit lien release below, which already used
   * this same "principal+interest both zero" test rather than checking mode.
   *
   * Rounding / manual override: for any mode, `body.amount` may be MORE
   * than the server-calculated figure for that mode — typically rounding up
   * for a convenient cash amount, e.g. ₹10.80 → ₹11. A LOWER amount is
   * always allowed too, but never needs a reason: that's just an ordinary
   * partial payment, which is the entire point of Interest Only/Principal
   * Only existing as options at all. Only entering MORE than calculated is
   * the deliberate deviation that gets audited — the excess is waived,
   * never posted as its own transaction (the loan/account/transaction math
   * below always runs off the CALCULATED figures, exactly as if no override
   * had happened), and `body.reason` is required, written to a
   * LoanSettlementAdjustmentEntity row (see its own doc comment) — the
   * audit trail for "why was more than calculated charged."
   *
   * Same validation shape as recordRepayment() (DISBURSED loan, ACTIVE
   * account, tenant scope, live computeAccrual() recompute, LAD lien release
   * once principal+interest both hit zero) — deliberately NOT merged into
   * recordRepayment() itself so that endpoint's existing amount-driven
   * contract (used by the plain "Record Repayment" action) stays untouched.
   */
  async settleLoan(id: string, body: any, requester: UserEntity) {
    const mode = body?.mode;
    if (!['FULL', 'INTEREST_ONLY', 'PRINCIPAL_ONLY'].includes(mode)) {
      throw new CodedBadRequestException(
        'LOANS.SETTLE_MODE_INVALID',
        'mode must be one of FULL, INTEREST_ONLY, PRINCIPAL_ONLY.',
      );
    }

    if (BusinessClock.isBackdated()) {
      const amt = body?.amount != null && body?.amount !== '' ? Number(body.amount) : null;
      const rule = await this.backdatedPaymentRule(id, mode, amt);
      if (rule === 'TODAY') {
        const wd = BusinessClock.workingDate();
        const res: any = await BusinessClock.run(null, () => this.settleLoan(id, body, requester));
        return { ...res, closedAsOfToday: true, workingDate: wd };
      }
    }

    const trail = new SystemLogTrail();
    // Joins the ambient per-request transaction TenantTransactionInterceptor
    // opened (see its doc comment) rather than opening a second connection.
    const result = await runInTransaction(async () => {
      const manager = this.dataSource.manager;
      try {
        const loan = await this.findAndValidateLoan(manager, id, 'DISBURSED');
        this.assertLoanScope(requester, loan, 'MakerCheckerService.settleLoan');
        await this.assertLoanBranchOperational(manager, loan);
        trail.step('Loan validated (DISBURSED, scope confirmed)', {
          loanId: id,
          mode,
        });

        if (!loan.loanAccountId) {
          throw new CodedBadRequestException(
            'LOANS.NO_LOAN_ACCOUNT_TO_SETTLE',
            'This loan has no associated loan account to settle.',
          );
        }
        const account = await manager.findOne(AccountEntity, {
          where: { id: loan.loanAccountId },
        });
        if (!account) {
          throw new CodedNotFoundException('LOANS.ACCOUNT_NOT_FOUND', 'Loan account not found.');
        }
        if (account.status !== AccountStatus.ACTIVE) {
          throw new CodedBadRequestException(
            'LOANS.ACCOUNT_NOT_ACTIVE_FOR_SETTLEMENT',
            `Cannot settle a loan against an account with status: ${account.status}.`,
            { status: account.status },
          );
        }
        if (loan.principalOutstanding == null) {
          throw new CodedBadRequestException(
            'LOANS.PREDATES_ACCRUAL_MODEL',
            'This loan predates the accrual model and cannot be settled through this action.',
          );
        }
        trail.step('Loan account verified', { loanAccountId: account.id });
        // Settling on a past working date: as owed THAT day (see recordRepayment()).
        await this.backdated.prepareLoan(manager, loan, account.id, requester.id);

        // Still resolved live — foreclosureChargePercent below is a one-time
        // settlement-time charge, unlike the accrual terms inside
        // computeAccrual() which now read the loan's own locked snapshot.
        const product = await resolveLoanProduct(manager, loan.productId);
        // Charge every day up to the settlement (see recordRepayment); a full
        // settlement also charges a calendar product's part-period.
        const { newInterestOutstanding, newLastAccrualDate, penaltyInterestAccrued: freshPenalty } = computeAccrualToDate(
          loan,
          BusinessClock.now(),
          { forClosure: mode === 'FULL' },
        );
        // This call's own live delta (computed directly here, not via
        // realizeLoanAccrual()) — accumulate it into the persisted running
        // total the same way that function would have, before the
        // payment-driven cap further below runs. See
        // LoanApplicationEntity.penaltyInterestAccrued's own doc comment.
        loan.penaltyInterestAccrued = Number(
          (Number(loan.penaltyInterestAccrued ?? 0) + freshPenalty).toFixed(2),
        );
        const principalOutstanding = Number(loan.principalOutstanding);
        trail.step('Accrual computed', {
          newInterestOutstanding,
          principalOutstanding,
        });

        let interestPaid = 0;
        let principalPaid = 0;
        let foreclosureCharge = 0;
        // Populated only when the entered amount is GREATER than the
        // calculated figure for this mode — a lower amount is just an
        // ordinary partial payment (the whole point of these modes existing
        // below FULL) and never needs justifying. Only rounding UP/
        // overpaying-and-waiving is the deliberate deviation this audits —
        // see LoanSettlementAdjustmentEntity's own doc comment for why the
        // excess itself never touches the ledger math below; this is purely
        // an additive audit record of what was typed vs what the system
        // said, plus the mandatory reason for the overage.
        let adjustment: { calculatedAmount: number; enteredAmount: number; reason: string } | null = null;
        // The whole-rupee rounding applied to this settlement, recorded as its
        // own audit row so "we rounded to the rupee" stays distinguishable from
        // "the teller collected extra and explained why".
        let settlementRounding: ReturnType<typeof roundToRupee> | null = null;
        const requireReasonIfAbove = (calculated: number, entered: number): string | undefined => {
          if (entered - calculated <= 0.005) return undefined;
          const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
          if (!reason) {
            throw new CodedBadRequestException(
              'LOANS.SETTLEMENT_REASON_REQUIRED',
              'Enter a reason for settling at more than the calculated figure — this is recorded so the difference can be explained later.',
            );
          }
          return reason;
        };

        if (mode === 'FULL') {
          interestPaid = newInterestOutstanding;
          principalPaid = principalOutstanding;
          const foreclosureChargePercent =
            product?.foreclosureChargePercent ?? 0;
          foreclosureCharge = foreclosureChargePercent
            ? Number(
                (
                  principalOutstanding *
                  (foreclosureChargePercent / 100)
                ).toFixed(2),
              )
            : 0;

          // Optional — every existing caller that omits `amount` (or sends
          // the exact payoff figure) behaves exactly as before. Only a
          // caller that explicitly enters a DIFFERENT figure (rounding up
          // for a convenient cash amount, say) hits the reason/adjustment
          // path below.
          // Whole-rupee rounding is the settlement figure now, not a display
          // nicety layered over an exact one: what the operator is shown is
          // what posts. The paisa difference is recorded either way so the
          // ledger still reconciles against the exact accrual.
          const exactPayoff = Number(
            (interestPaid + principalPaid + foreclosureCharge).toFixed(2),
          );
          const roundedPayoff = roundToRupee(exactPayoff);
          settlementRounding = roundedPayoff;

          if (body?.amount != null) {
            const entered = Number(body.amount);
            if (!Number.isFinite(entered) || entered <= 0) {
              throw new CodedBadRequestException('LOANS.AMOUNT_MUST_BE_POSITIVE', 'Enter a valid amount greater than ₹0.');
            }
            // The floor is the ROUNDED figure — that is what the operator was
            // quoted, so anything less is genuinely short, not a rounding
            // artefact. (A round-DOWN makes the floor slightly below the exact
            // accrual, which is the intended effect of rounding to nearest.)
            if (entered < roundedPayoff.rounded - 0.005) {
              throw new CodedBadRequestException(
                'LOANS.SETTLEMENT_AMOUNT_BELOW_PAYOFF',
                `A full settlement must be at least the payoff figure of ₹${roundedPayoff.rounded}. To pay less than that, use a partial repayment, or Interest Only / Principal Only instead.`,
                { payoff: String(roundedPayoff.rounded) },
              );
            }
            // A reason is required only for going ABOVE the rounded figure —
            // an operator decision. The rounding itself is the system's doing
            // and is audited without demanding an explanation for it.
            const reason = requireReasonIfAbove(roundedPayoff.rounded, entered);
            if (reason) {
              adjustment = {
                calculatedAmount: roundedPayoff.rounded,
                enteredAmount: Number(entered.toFixed(2)),
                reason,
              };
            }
          }
        } else if (mode === 'INTEREST_ONLY') {
          if (newInterestOutstanding <= 0) {
            throw new CodedBadRequestException(
              'LOANS.NO_ACCRUED_INTEREST',
              'There is no accrued interest to pay on this loan right now.',
            );
          }
          const requested = Number(body?.amount);
          if (!Number.isFinite(requested) || requested <= 0) {
            throw new CodedBadRequestException('LOANS.AMOUNT_MUST_BE_POSITIVE', 'Enter a valid amount greater than ₹0.');
          }
          // No longer hard-capped at the outstanding figure — entering more
          // (rounding up) is allowed, with the excess waived (never posted
          // as its own transaction) and a mandatory reason captured below.
          // Entering less remains the existing partial-payment behavior,
          // now ALSO reason-gated, since either direction is a deliberate
          // deviation worth explaining later.
          // Quoted to the whole rupee like every other settlement figure, so
          // paying the ₹25 the screen showed against ₹24.66 owed is simply
          // settling in full — not a deviation needing an explanation.
          const roundedInterest = roundToRupee(newInterestOutstanding);
          const reason = requireReasonIfAbove(roundedInterest.rounded, requested);
          if (reason) {
            adjustment = { calculatedAmount: roundedInterest.rounded, enteredAmount: Number(requested.toFixed(2)), reason };
          }
          // The COMPONENT stays capped at what is actually owed — paying the
          // rounded figure must not drive interestOutstanding negative. Only
          // the posted transaction amount carries the rounding.
          interestPaid = Number(Math.min(requested, newInterestOutstanding).toFixed(2));
          if (Math.abs(requested - roundedInterest.rounded) < 0.005) {
            settlementRounding = roundedInterest;
          }
        } else {
          // PRINCIPAL_ONLY — a partial (or now, rounded-up) principal
          // payment, same shape as INTEREST_ONLY above. Interest is
          // deliberately left outstanding either way (that's what makes
          // this mode distinct from FULL). Omitting `amount` keeps the
          // pre-existing behavior (pay off the entire remaining principal —
          // no deviation, no reason needed) so no other caller of this
          // endpoint needs to change.
          if (principalOutstanding <= 0) {
            throw new CodedBadRequestException(
              'LOANS.NO_OUTSTANDING_PRINCIPAL',
              'There is no outstanding principal to pay on this loan right now.',
            );
          }
          const requestedPrincipal =
            body?.amount != null ? Number(body.amount) : principalOutstanding;
          if (!Number.isFinite(requestedPrincipal) || requestedPrincipal <= 0) {
            throw new CodedBadRequestException('LOANS.AMOUNT_MUST_BE_POSITIVE', 'Enter a valid amount greater than ₹0.');
          }
          const roundedPrincipal = roundToRupee(principalOutstanding);
          const reason = requireReasonIfAbove(roundedPrincipal.rounded, requestedPrincipal);
          if (reason) {
            adjustment = { calculatedAmount: roundedPrincipal.rounded, enteredAmount: Number(requestedPrincipal.toFixed(2)), reason };
          }
          principalPaid = Number(Math.min(requestedPrincipal, principalOutstanding).toFixed(2));
          if (Math.abs(requestedPrincipal - roundedPrincipal.rounded) < 0.005) {
            settlementRounding = roundedPrincipal;
          }
        }

        trail.step('Settlement amounts determined', {
          mode,
          interestPaid,
          principalPaid,
          foreclosureCharge,
        });
        const exactTotal = Number(
          (interestPaid + principalPaid + foreclosureCharge).toFixed(2),
        );
        // What posts is the whole-rupee figure the operator was quoted, not the
        // paisa-exact accrual. The two differ by at most 50p, and that
        // difference is written as its own audit row below — so the ledger
        // still reconciles to the exact figure, it is simply explicit about
        // the rounding instead of hiding it behind a receipt that disagrees.
        // interestComponent/principalComponent stay EXACT: rounding is neither
        // interest nor principal, and folding it into either would corrupt the
        // loan's own outstanding maths.
        const totalAmount = settlementRounding ? settlementRounding.rounded : exactTotal;
        // Same shadow-ledger rule as recordRepayment() above: the account's
        // balance mirrors principalOutstanding only, never interest or the
        // foreclosure charge, so it's checked/decremented against
        // principalPaid — NOT totalAmount. An interest-only settlement
        // (principalPaid: 0) correctly leaves it untouched here.
        if (principalPaid > Number(account.availableBalance)) {
          throw new CodedBadRequestException(
            'LOANS.INSUFFICIENT_PRINCIPAL_BALANCE_SETTLE',
            `Insufficient outstanding principal balance. Available: ₹${account.availableBalance}, Required: ₹${principalPaid}.`,
            { available: account.availableBalance, required: principalPaid },
          );
        }

        trail.step('Balance check passed');
        const remainingInterest = Number(
          (newInterestOutstanding - interestPaid).toFixed(2),
        );
        const remainingPrincipal = Number(
          (principalOutstanding - principalPaid).toFixed(2),
        );

        loan.interestOutstanding = remainingInterest;
        loan.principalOutstanding = remainingPrincipal;
        loan.lastInterestAccrualDate = newLastAccrualDate;
        // A payment isn't attributed penalty-first or base-first — this
        // just enforces the one invariant that has to hold regardless:
        // penalty owed can never exceed interest owed at all. See
        // LoanApplicationEntity.penaltyInterestAccrued's own doc comment.
        loan.penaltyInterestAccrued = Math.min(
          Number(loan.penaltyInterestAccrued ?? 0),
          remainingInterest,
        );

        // Outcome-based, not mode-based — see this method's own doc comment
        // on why. Always true for FULL (its interestPaid/principalPaid are
        // by construction the full outstanding amounts); for the other two
        // modes, true only when this particular payment happened to be the
        // one that brought the OTHER component to zero too.
        const closed = remainingPrincipal === 0 && remainingInterest === 0;
        if (closed) {
          loan.status = 'CLOSED';
          loan.foreclosureChargeApplied = foreclosureCharge;
        }
        await manager.save(loan);
        trail.step('Loan record updated', {
          remainingPrincipal,
          remainingInterest,
          closed,
        });

        // Loan Against Deposit: once fully paid off, release the lien in full —
        // same logic as recordRepayment().
        if (
          loan.linkedDepositAccountId &&
          remainingPrincipal === 0 &&
          remainingInterest === 0
        ) {
          const linkedDeposit = await manager.findOne(AccountEntity, {
            where: { id: loan.linkedDepositAccountId },
          });
          if (linkedDeposit) {
            const releaseAmount = Number(loan.disbursedAmount ?? 0);
            linkedDeposit.lienAmount = Number(
              Math.max(
                0,
                Number(linkedDeposit.lienAmount) - releaseAmount,
              ).toFixed(2),
            );
            linkedDeposit.availableBalance = Number(
              (Number(linkedDeposit.availableBalance) + releaseAmount).toFixed(
                2,
              ),
            );
            linkedDeposit.updatedBy = requester.id;
            await manager.save(linkedDeposit);
          }
        }

        account.currentBalance = Number(
          (Number(account.currentBalance) - principalPaid).toFixed(2),
        );
        account.availableBalance = Number(
          (Number(account.availableBalance) - principalPaid).toFixed(2),
        );
        account.lastTransactionDate = BusinessClock.now();
        account.updatedBy = requester.id;
        if (closed) {
          account.status = AccountStatus.CLOSED;
          account.closedAt = BusinessClock.now();
          account.closedBy = requester.id;
        }
        await manager.save(account);
        trail.step('Loan account balance updated', {
          newBalance: account.currentBalance,
          closed,
        });

        const noteByMode: Record<string, string> = {
          FULL: 'Loan closed — full settlement',
          INTEREST_ONLY: 'Loan settlement — interest-only repayment',
          PRINCIPAL_ONLY: 'Loan settlement — principal-only repayment',
        };
        await manager.save(
          manager.create(TransactionEntity, {
            accountId: account.id,
            bankId: loan.bankId,
            transactionNumber: generateReference('TXN'),
            type: 'DEBIT',
            amount: totalAmount,
            note: noteByMode[mode],
            reference: loan.loanNumber ?? undefined,
            channel:
              (body?.channel as TransactionChannel) ??
              TransactionChannel.BRANCH,
            valueDate: BusinessClock.now(),
            // NOT account.currentBalance — that's a shadow ledger of
            // principalOutstanding ONLY (see its own assignment above), so
            // an INTEREST_ONLY settlement (principalPaid: 0) would show an
            // unchanged "Balance After" here even though real money was just
            // paid, reading as a broken/no-op transaction in the ledger. The
            // true remaining total owed (principal + interest) right after
            // THIS transaction is what a viewer of the transaction list
            // actually expects "Balance After" to mean.
            runningBalanceSnapshot: Number(
              (remainingPrincipal + remainingInterest).toFixed(2),
            ),
            // Always a real computed split here (unlike recordRepayment()) —
            // the guard above already rejects any loan predating the accrual
            // model before reaching this point. Foreclosure charge is a fee,
            // deliberately excluded from both components.
            interestComponent: interestPaid,
            principalComponent: principalPaid,
            createdBy: requester.id,
            updatedBy: requester.id,
          }),
        );
        trail.step('Settlement transaction posted', { totalAmount });

        // Settlement books four different things at once, and they are four
        // different heads: principal retires the receivable, interest and any
        // penal interest are income, the foreclosure charge is a fee, and the
        // whole-rupee rounding the society keeps is income too — the last of
        // which has never landed anywhere at all until now.
        await this.ledger.onLoanRepayment(
          {
            bankId: loan.bankId,
            branchId: account.branchId ?? null,
            loanId: loan.id,
            loanAccountId: account.id,
            loanAccountType: account.accountType,
            loanNumber: loan.loanNumber ?? null,
            borrowerName: account.accountNumber,
            principalPaid,
            interestPaid,
            foreclosureCharge,
            channel: (body?.channel as string) ?? TransactionChannel.BRANCH,
            roundingIncome:
              settlementRounding && hasRoundingDifference(settlementRounding)
                ? Math.max(0, settlementRounding.difference)
                : 0,
            userId: requester.id,
          },
          manager,
        );

        // The rounding difference, recorded separately from any operator
        // override so settlement history can tell the two apart: this row is
        // the system's own rounding, with a generated reason and no human
        // decision behind it.
        if (settlementRounding && hasRoundingDifference(settlementRounding)) {
          await manager.save(
            manager.create(LoanSettlementAdjustmentEntity, {
              bankId: loan.bankId,
              branchId: account.branchId,
              accountId: account.id,
              loanApplicationId: loan.id,
              mode,
              calculatedAmount: settlementRounding.exact,
              enteredAmount: settlementRounding.rounded,
              difference: settlementRounding.difference,
              reason: systemRoundingReason(settlementRounding),
              createdBy: requester.id,
              updatedBy: requester.id,
            }),
          );
          trail.step('Rounding recorded', settlementRounding);
        }

        if (adjustment) {
          await manager.save(
            manager.create(LoanSettlementAdjustmentEntity, {
              bankId: loan.bankId,
              branchId: account.branchId,
              accountId: account.id,
              loanApplicationId: loan.id,
              mode,
              calculatedAmount: adjustment.calculatedAmount,
              enteredAmount: adjustment.enteredAmount,
              difference: Number(
                (adjustment.enteredAmount - adjustment.calculatedAmount).toFixed(2),
              ),
              reason: adjustment.reason,
              createdBy: requester.id,
              updatedBy: requester.id,
            }),
          );
          trail.step('Settlement adjustment recorded', adjustment);
        }

        // Back-dated partial settlement: the rest carries forward, accruing
        // from that day to today. No-op once the loan has closed.
        await this.backdated.finishLoan(manager, loan, requester.id);

        return {
          success: true,
          mode,
          interestPaid,
          principalPaid,
          foreclosureCharge,
          totalAmount,
          remainingPrincipal,
          remainingInterest,
          closed,
          adjustment,
        };
      } catch (error: any) {
        if (error && typeof error === 'object')
          error.systemLogBreadcrumbs = trail.steps;
        throw error;
      }
    });

    return result;
  }

  /**
   * PHASE 5: SEARCH & DETAIL
   * Logic: Enforce multi-tenancy by filtering every query with bankId.
   */
  async searchRequests(
    entityClass: any,
    filters: SearchLoanDto,
  ): Promise<any[]> {
    const query = this.dataSource
      .getRepository(entityClass)
      .createQueryBuilder('loan');

    if (filters.bankId)
      query.andWhere('loan.bankId = :bankId', { bankId: filters.bankId });
    if (filters.status)
      query.andWhere('loan.status = :status', { status: filters.status });
    if (filters.branchId)
      query.andWhere('loan.branchId = :branchId', {
        branchId: filters.branchId,
      });
    if ((filters as any).customerId)
      query.andWhere('loan.customerId = :customerId', {
        customerId: (filters as any).customerId,
      });

    return await query
      .orderBy('loan.createdAt', 'DESC')
      .take(filters.limit ?? 200)
      .getMany();
  }

  /**
   * Global "all loan applications" surface for a platform/bank-wide viewer —
   * a Platform Owner sees every bank's loans (optionally narrowed to one bank),
   * a Bank Admin sees their own bank's loans across every branch. Never
   * called for a branch-scoped viewer (the controller refuses those before
   * reaching here, same as the equivalent customers/accounts/transactions
   * global endpoints).
   */
  async findAllGlobal(
    user: UserEntity,
    filters: {
      limit: number;
      offset: number;
      search?: string;
      status?: string;
      loanType?: string;
      bankId?: string;
      branchId?: string;
    },
  ): Promise<{ data: LoanApplicationEntity[]; total: number }> {
    const query = this.dataSource
      .getRepository(LoanApplicationEntity)
      .createQueryBuilder('loan')
      .leftJoinAndSelect('loan.customer', 'customer')
      // No decorated bank/branch relation on LoanApplicationEntity — join on
      // the raw FK columns instead, purely to surface bank/branch names.
      .leftJoin(BranchEntity, 'branch', 'branch.id = loan."branchId"')
      .addSelect(['branch.id', 'branch.name'])
      .leftJoin(BankEntity, 'bank', 'bank.id = loan."bankId"')
      .addSelect(['bank.id', 'bank.name'])
      // The configured loan product's human-readable name (e.g. "SBI MaxGain
      // Home Loan") — `loan.loanType` is just the raw category code
      // (HOME_LOAN, PERSONAL_LOAN...) it was created from, not something to
      // show a user directly. Joined against BOTH product tables (current
      // AccountProductEntity system + legacy BankProductEntity) since a
      // loan's productId may point at either depending on when it was
      // created — COALESCE picks whichever one actually has a matching row.
      .leftJoin(
        AccountProductEntity,
        'apProduct',
        'apProduct.id = loan."productId"',
      )
      .leftJoin(
        BankProductEntity,
        'bpProduct',
        'bpProduct.id = loan."productId"',
      )
      .addSelect('COALESCE("apProduct"."id", "bpProduct"."id")', 'product_id')
      .addSelect(
        'COALESCE("apProduct"."productName", "bpProduct"."productName")',
        'product_productName',
      )
      // So the list can show the correct tenure unit (days/weeks/months —
      // see getLoanTenureUnit()) for a loan that hasn't been disbursed yet
      // and so has nothing locked in its own interestAccrualFrequency —
      // same COALESCE-across-both-product-systems reasoning as productName
      // above.
      .addSelect(
        'COALESCE("apProduct"."compoundingFreq"::text, "bpProduct"."interestAccrualFrequency")',
        'product_interestAccrualFrequency',
      );

    // `loans` is a PLATFORM_RESTRICTED_RESOURCE — a platform caller only
    // reaches this method under an active SupportAccessGrant;
    // resolveGrantedBankScope requires filters.bankId to be present and
    // cross-checks it against that grant, so an omitted filter can never
    // mean "every bank's loan book" here.
    const scopedLoanBankId = TenantScope.isPlatformUser(user)
      ? TenantScope.resolveGrantedBankScope(user, filters.bankId)
      : user.bankId;
    query.andWhere('loan.bankId = :bankId', { bankId: scopedLoanBankId });

    if (filters.branchId)
      query.andWhere('loan.branchId = :branchId', {
        branchId: filters.branchId,
      });
    if (filters.status)
      query.andWhere('loan.status = :status', { status: filters.status });
    if (filters.loanType)
      query.andWhere('loan.loanType = :loanType', {
        loanType: filters.loanType,
      });
    if (filters.search) {
      const term = `%${filters.search.trim()}%`;
      query.andWhere(
        '(customer.firstName ILIKE :term OR customer.lastName ILIKE :term OR loan.loanType ILIKE :term)',
        { term },
      );
    }

    const total = await query.getCount();

    // Unmapped joins (branch/bank aren't decorated relations on this entity)
    // don't get attached to the hydrated entities by getManyAndCount() — pull
    // the raw rows alongside the entities and stitch the names on manually.
    const { entities, raw } = await query
      .orderBy('loan.createdAt', 'DESC')
      .skip(filters.offset)
      .take(filters.limit)
      .getRawAndEntities();

    const data = entities.map((loan, i) => ({
      ...loan,
      branch: raw[i]?.branch_id
        ? { id: raw[i].branch_id, name: raw[i].branch_name }
        : null,
      bank: raw[i]?.bank_id
        ? { id: raw[i].bank_id, name: raw[i].bank_name }
        : null,
      product: raw[i]?.product_id
        ? {
            id: raw[i].product_id,
            productName: raw[i].product_productName,
            interestAccrualFrequency: raw[i].product_interestAccrualFrequency,
          }
        : null,
    })) as unknown as LoanApplicationEntity[];

    return { data, total };
  }

  /**
   * Single loan application detail — platform users can view any bank's
   * loan (read-only oversight, same as the global list), everyone else is
   * scoped to their own bank/branch. Previously hard-required a caller-
   * supplied bankId to match exactly, which meant a platform user (bankId
   * null) could never successfully look one up — this endpoint went unused
   * by the frontend until now, so the bug had no visible symptom.
   */
  async getLoanDetail(id: string, user: UserEntity) {
    const query = this.dataSource
      .getRepository(LoanApplicationEntity)
      .createQueryBuilder('loan')
      .leftJoinAndSelect('loan.customer', 'customer')
      .leftJoin(BranchEntity, 'branch', 'branch.id = loan."branchId"')
      .addSelect(['branch.id', 'branch.name'])
      .leftJoin(BankEntity, 'bank', 'bank.id = loan."bankId"')
      .addSelect(['bank.id', 'bank.name'])
      .leftJoin(UserEntity, 'maker', 'maker.id = loan."makerId"')
      .addSelect(['maker.id', 'maker.firstName', 'maker.lastName', 'maker.branchId'])
      .leftJoin(UserEntity, 'checker', 'checker.id = loan."checkerId"')
      .addSelect(['checker.id', 'checker.firstName', 'checker.lastName', 'checker.branchId'])
      .leftJoin(UserEntity, 'disburser', 'disburser.id = loan."disburserId"')
      .addSelect(['disburser.id', 'disburser.firstName', 'disburser.lastName', 'disburser.branchId'])
      // Informational only — who the maker reports to, so an approver can
      // see at a glance whether this came from one of their own reports.
      .leftJoin(
        UserEntity,
        'makerManager',
        'makerManager.id = maker."reportsToUserId"',
      )
      .addSelect([
        'makerManager.id',
        'makerManager.firstName',
        'makerManager.lastName',
        'makerManager.branchId',
      ])
      .where('loan.id = :id', { id });

    if (!TenantScope.isPlatformUser(user)) {
      query.andWhere('loan.bankId = :bankId', { bankId: user.bankId });
    }

    const { entities, raw } = await query.getRawAndEntities();
    const loan = entities[0];
    if (!loan)
      throw new CodedNotFoundException('LOANS.NOT_FOUND_OR_RESTRICTED', 'Loan not found or access restricted.');

    this.assertLoanScope(user, loan, 'MakerCheckerService.getLoanDetail');

    // While PENDING, surface exactly who this loan is routed to — directly
    // answers "who will approve it" instead of leaving the maker to guess or
    // ask around. Just the ONE assigned approver now (loan.assignedApproverId,
    // set once at creation by createRequest() — see that method), not every
    // configured approver at the branch. Kept as an array (0 or 1 items) so
    // the frontend's existing *ngFor rendering needs no structural change —
    // an empty array naturally falls back to the escalation note. Bank
    // Admins/platform staff can always act too (blanket authority, see
    // assertCanActOnLoan), so they're not listed individually.
    let pendingApprovers: { name: string; maxApprovalAmount: number }[] = [];
    if (loan.status === 'PENDING' && loan.assignedApproverId) {
      const limit = await this.dataSource
        .getRepository(LoanApprovalLimitEntity)
        .createQueryBuilder('limit')
        .leftJoin(UserEntity, 'approver', 'approver.id = "limit"."approverId"')
        .addSelect(['approver.firstName', 'approver.lastName'])
        .where('"limit"."approverId" = :approverId', {
          approverId: loan.assignedApproverId,
        })
        .andWhere('"limit"."branchId" = :branchId', { branchId: loan.branchId })
        .getRawOne();
      if (limit) {
        pendingApprovers = [
          {
            name: `${limit.approver_firstName} ${limit.approver_lastName}`,
            maxApprovalAmount: parseFloat(limit.limit_maxApprovalAmount),
          },
        ];
      }
    }

    // Principal/interest breakdown, DISBURSED loans only, and only for
    // loans that opted into the accrual model (principalOutstanding set —
    // see disburseRequest()/the one-off backfill for pre-existing loans).
    // This is a READ-ONLY preview computed fresh to "now" every time the
    // loan is viewed — never persisted here, unlike recordRepayment()'s
    // identical call, which does persist it. Legacy/un-backfilled loans
    // simply omit these fields; the frontend falls back to the plain
    // account-balance display.
    let principalOutstanding: number | null = null;
    let interestOutstanding: number | null = null;
    let totalOutstanding: number | null = null;
    // Resolved unconditionally (not just for DISBURSED loans) — this is also
    // what backs the `product` field in the response below, replacing the
    // old single-table raw-SQL join so pending/approved loans still show
    // their configured product's terms, whichever product system it's from.
    const productConfig = await resolveLoanProduct(
      this.dataSource.manager,
      loan.productId,
    );
    if (loan.status === 'DISBURSED' && loan.principalOutstanding != null) {
      const accrual = computeAccrualToDate(loanAsOf(loan, BusinessClock.now()), BusinessClock.now(), { forClosure: true });
      principalOutstanding = Number(loan.principalOutstanding);
      interestOutstanding = accrual.newInterestOutstanding;
      totalOutstanding = Number(
        (principalOutstanding + interestOutstanding).toFixed(2),
      );
    }

    // Loan Against Deposit — surface which deposit secures this loan.
    let linkedDeposit: {
      accountNumber: string;
      currentBalance: number;
      lienAmount: number;
    } | null = null;
    if (loan.linkedDepositAccountId) {
      const deposit = await this.dataSource
        .getRepository(AccountEntity)
        .findOne({ where: { id: loan.linkedDepositAccountId } });
      if (deposit) {
        linkedDeposit = {
          accountNumber: deposit.accountNumber,
          currentBalance: Number(deposit.currentBalance),
          lienAmount: Number(deposit.lienAmount),
        };
      }
    }

    const guarantors = await this.dataSource
      .getRepository(LoanGuarantorEntity)
      .find({
        where: { loanApplicationId: loan.id },
        order: { createdAt: 'ASC' },
      });

    // When each step of the status bar happened: the latest time the loan
    // entered that status (a resubmitted loan shows its newest approval).
    const stepRows: { status: string; at: Date }[] = await this.dataSource.getRepository(LoanAuditLogEntity)
      .createQueryBuilder('log')
      .select('log.newStatus', 'status')
      .addSelect('MAX(log.createdAt)', 'at')
      .where('log.loanId = :id', { id: loan.id })
      .groupBy('log.newStatus')
      .getRawMany();
    const stepDates: Record<string, Date> = { PENDING: loan.createdAt };
    for (const r of stepRows) if (r.status && r.status !== 'PENDING') stepDates[r.status] = r.at;
    if (loan.disbursedAt) stepDates.DISBURSED = loan.disbursedAt;

    return {
      ...loan,
      stepDates,
      guarantors: guarantors.map((g) => ({
        id: g.id,
        firstName: g.firstName,
        middleName: g.middleName,
        lastName: g.lastName,
        phoneNumber: g.phoneNumber,
        guaranteedAmount: Number(g.guaranteedAmount),
        localizedNames: g.localizedNames,
      })),
      branch: raw[0]?.branch_id
        ? { id: raw[0].branch_id, name: raw[0].branch_name }
        : null,
      bank: raw[0]?.bank_id
        ? { id: raw[0].bank_id, name: raw[0].bank_name }
        : null,
      maker: raw[0]?.maker_id
        ? {
            id: raw[0].maker_id,
            firstName: raw[0].maker_firstName,
            lastName: raw[0].maker_lastName,
            branchId: raw[0].maker_branchId,
          }
        : null,
      checker: raw[0]?.checker_id
        ? {
            id: raw[0].checker_id,
            firstName: raw[0].checker_firstName,
            lastName: raw[0].checker_lastName,
            branchId: raw[0].checker_branchId,
          }
        : null,
      disburser: raw[0]?.disburser_id
        ? {
            id: raw[0].disburser_id,
            firstName: raw[0].disburser_firstName,
            lastName: raw[0].disburser_lastName,
            branchId: raw[0].disburser_branchId,
          }
        : null,
      makerReportsTo: raw[0]?.makerManager_id
        ? {
            id: raw[0].makerManager_id,
            firstName: raw[0].makerManager_firstName,
            lastName: raw[0].makerManager_lastName,
            branchId: raw[0].makerManager_branchId,
          }
        : null,
      isFromDirectReport: raw[0]?.makerManager_id === user.id,
      product: productConfig
        ? {
            id: loan.productId,
            productName: productConfig.productName,
            interestAccrualFrequency: productConfig.interestAccrualFrequency,
            accrualTimingMode: productConfig.accrualTimingMode,
            processingFeeType: productConfig.processingFeeType,
            processingFeeValue: productConfig.processingFeeValue,
            shareCreditType: productConfig.shareCreditType,
            shareCreditValue: productConfig.shareCreditValue,
            penalInterestRate: productConfig.penalInterestRate,
            foreclosureChargePercent: productConfig.foreclosureChargePercent,
            interestCalculationMethod: productConfig.interestCalculationMethod,
          }
        : null,
      pendingApprovers,
      principalOutstanding,
      interestOutstanding,
      totalOutstanding,
      linkedDeposit,
    };
  }

  /**
   * Full-replace edit of a loan's guarantors — allowed at any stage EXCEPT
   * CLOSED/REJECTED (a settled or dead application can't be edited at all).
   * Permission is tiered by stage, mirroring how AccountsService.
   * updateLoanTerms() is gated to editTerms-only rather than the looser
   * update grant: loans:update covers PENDING/APPROVED (still Bank
   * Admin/Branch Manager/Loan Officer territory pre-disbursement), but once
   * DISBURSED — real money is now out the door — only loans:editTerms
   * (Bank Admin/Branch Manager only) can still touch it. The mandatory/
   * sum-must-match-loanAmount rule is re-validated here exactly as it was
   * at creation, since the loan's own amount never changes but the
   * guarantor list can be resubmitted with a different total by mistake.
   */
  async updateLoanGuarantors(
    id: string,
    dto: {
      guarantors: {
        firstName: string; middleName?: string; lastName: string;
        phoneNumber?: string; guaranteedAmount: number;
        /** The guarantor's name in the society's own script, keyed by language. */
        localizedNames?: Record<string, Record<string, string>>;
      }[];
    },
    user: UserEntity,
  ) {
    const loan = await this.dataSource
      .getRepository(LoanApplicationEntity)
      .findOne({ where: { id } });
    if (!loan) throw new CodedNotFoundException('LOANS.NOT_FOUND', 'Loan not found.');
    this.assertLoanScope(user, loan, 'MakerCheckerService.updateLoanGuarantors');

    if (loan.status === 'CLOSED' || loan.status === 'REJECTED') {
      throw new CodedBadRequestException(
        'LOANS.GUARANTORS_LOCKED',
        `Guarantors cannot be edited once a loan is ${loan.status}.`,
        { status: loan.status },
      );
    }
    if (loan.status === 'DISBURSED') {
      const canEditTerms = user.role?.permissions?.['loans']?.['editTerms'] === true;
      if (!canEditTerms) {
        throw new CodedForbiddenException(
          'PERMISSIONS.ACTION_NOT_PERMITTED',
          'Editing guarantors on a disbursed loan requires elevated (editTerms) permission.',
        );
      }
    }

    if (loan.loanType !== AccountType.LOAN_AGAINST_DEPOSIT) {
      if (!dto.guarantors || dto.guarantors.length === 0) {
        throw new CodedBadRequestException(
          'LOANS.GUARANTORS_REQUIRED',
          'At least one guarantor is required for this loan.',
        );
      }
      const total = dto.guarantors.reduce((sum, g) => sum + Number(g.guaranteedAmount), 0);
      if (Math.abs(total - Number(loan.loanAmount)) > 0.01) {
        throw new CodedBadRequestException(
          'LOANS.GUARANTOR_AMOUNTS_MUST_MATCH_TOTAL',
          `Guarantor amounts (₹${total.toFixed(2)}) must add up to the loan amount (₹${Number(loan.loanAmount).toFixed(2)}).`,
          { total: total.toFixed(2), loanAmount: Number(loan.loanAmount).toFixed(2) },
        );
      }
    }

    await runInTransaction(async () => {
      const manager = this.dataSource.manager;
      await manager.delete(LoanGuarantorEntity, { loanApplicationId: loan.id });
      if (dto.guarantors?.length) {
        const rows = dto.guarantors.map((g) =>
          manager.create(LoanGuarantorEntity, {
            bankId: loan.bankId,
            branchId: loan.branchId,
            loanApplicationId: loan.id,
            firstName: g.firstName,
            middleName: g.middleName ?? null,
            lastName: g.lastName,
            phoneNumber: g.phoneNumber ?? null,
            guaranteedAmount: g.guaranteedAmount,
            localizedNames: sanitizeLocalizedNames(g.localizedNames),
          }),
        );
        await manager.save(LoanGuarantorEntity, rows);
      }
    });

    return {
      ...codedMessage(
        'LOANS.GUARANTORS_UPDATED',
        'Guarantors updated successfully.',
      ),
    };
  }

  /**
   * "If the customer pays it all off in N days, what do they owe?" —
   * projects computeAccrual() forward to (now + days) instead of just
   * "now", so a maker can quote an exact early-closure figure before
   * collecting it (via recordRepayment) and closing the loan account.
   * Read-only — never persists anything, same as getLoanDetail()'s preview.
   */
  async getClosurePreview(id: string, days: number, user: UserEntity) {
    const loan = await this.dataSource
      .getRepository(LoanApplicationEntity)
      .findOne({ where: { id } });
    if (!loan) throw new CodedNotFoundException('LOANS.NOT_FOUND', 'Loan not found.');
    this.assertLoanScope(user, loan, 'MakerCheckerService.getClosurePreview');

    if (loan.status !== 'DISBURSED' || loan.principalOutstanding == null) {
      throw new CodedBadRequestException(
        'LOANS.CLOSURE_PREVIEW_UNAVAILABLE',
        'Closure preview is only available for a disbursed loan tracked under the accrual model.',
      );
    }

    // Still resolved live — foreclosureChargePercent below is a one-time
    // closure-time charge, unlike the accrual terms inside computeAccrual()
    // which now read the loan's own locked snapshot.
    const product = await resolveLoanProduct(
      this.dataSource.manager,
      loan.productId,
    );
    const asOfDate = new Date(BusinessClock.now().getTime() + Math.max(0, days) * 86400000);
    const accrual = computeAccrualToDate(loanAsOf(loan, BusinessClock.now()), asOfDate, { forClosure: true });

    const principalOutstanding = Number(loan.principalOutstanding);
    const interestOutstanding = accrual.newInterestOutstanding;
    const foreclosureChargePercent = product?.foreclosureChargePercent ?? null;
    const foreclosureCharge = foreclosureChargePercent
      ? Number(
          (principalOutstanding * (foreclosureChargePercent / 100)).toFixed(2),
        )
      : 0;
    const totalPayableToClose = Number(
      (principalOutstanding + interestOutstanding + foreclosureCharge).toFixed(
        2,
      ),
    );
    const isOverdue =
      !!loan.dueDate && asOfDate.getTime() > new Date(loan.dueDate).getTime();

    // ── Where this loan actually stands ──────────────────────────────────
    //
    // The projection card used to be driven by the PRODUCT simulator, which
    // answers a different question: "what would a brand-new loan of this size
    // cost?" It therefore ignored everything that had already happened —
    // money repaid, interest already accrued, a due date already passed — and
    // printed a 30-day closure figure under a heading naming a date one day
    // away, with a schedule underneath it covering three days. Three horizons,
    // one card, none of them this loan's real position.
    //
    // Everything below is computed from the loan itself so the card can say
    // what was borrowed, what has been paid, what is owed now, and what each
    // further day adds.
    const disbursedAmount = Number(loan.disbursedAmount ?? loan.loanAmount ?? 0);

    // The split lives on the repayment transactions themselves
    // (principalComponent / interestComponent), which is the only place that
    // knows how a payment was apportioned. Principal also has a definitional
    // cross-check: disbursed less still-outstanding.
    const repaidRows: Array<{ principal: string | null; interest: string | null }> =
      loan.loanAccountId
        ? await this.dataSource.query(
            `SELECT COALESCE(SUM("principalComponent"), 0) AS principal,
                    COALESCE(SUM("interestComponent"), 0) AS interest
               FROM transactions
              WHERE "accountId" = $1 AND type = 'DEBIT' AND deleted_at IS NULL
                -- a repayment that was reversed did not happen
                AND COALESCE(reversed, false) = false AND "reversalOfTransactionId" IS NULL`,
            [loan.loanAccountId],
          )
        : [];
    const repaidInterest = Number(repaidRows?.[0]?.interest ?? 0);
    const repaidPrincipal = Number(
      (disbursedAmount - principalOutstanding).toFixed(2),
    );

    const now = BusinessClock.now();
    const due = loan.dueDate ? new Date(loan.dueDate) : null;
    const DAY = 86400000;
    const overdueDays = due && now.getTime() > due.getTime()
      ? Math.floor((now.getTime() - due.getTime()) / DAY)
      : 0;

    // What is owed RIGHT NOW, and how much of it is the overdue surcharge
    // rather than ordinary interest — the single most asked question about an
    // overdue loan, and until now nowhere on this card.
    // AccrualResult.penaltyInterestAccrued is the penalty inside THIS call's
    // delta, not the running total — so it reads 0 whenever no whole period
    // has closed since the last posting. The cumulative figure is the
    // persisted column PLUS that delta, exactly as AccountsService assembles
    // it for the "Includes ₹x penalty" line on the loan header. Using the
    // delta alone reported ₹0.00 penalty on a loan 13 days overdue.
    const accruedPenaltyBefore = Number(loanAsOf(loan, now).penaltyInterestAccrued ?? 0);
    // Every day up to now is owed (see computeAccrualToDate).
    const accrualNow = computeAccrualToDate(loanAsOf(loan, now), now, { forClosure: true });
    const interestNow = accrualNow.newInterestOutstanding;
    const penaltyNow = Number(
      (accruedPenaltyBefore + (accrualNow.penaltyInterestAccrued ?? 0)).toFixed(2),
    );

    // ── The period-by-period schedule ────────────────────────────────────
    //
    // Same shape the product simulator's accrualOverTime returns, so the
    // existing AccrualScheduleComponent renders it unchanged — but every row
    // is a REAL accrual of THIS loan to that date, not a walk over a
    // hypothetical new one. That is the whole difference: the simulator's
    // version started from a clean principal on day zero and knew nothing
    // about money already repaid, interest already accrued, or a due date
    // already behind us.
    //
    // The due date earns a row of its own whenever it is still ahead, because
    // "what does it cost if they pay on time" is the question the borrower
    // actually asks — and the rows past it show the penalty starting to bite.
    // Once it is behind us every row is past due, and the table simply says
    // what each further week costs.
    const dueInDays = due
      ? Math.ceil((due.getTime() - now.getTime()) / DAY)
      : null;
    const offsets = new Set<number>([0, 7, 14, 30, 60, 90]);
    if (dueInDays != null && dueInDays > 0) offsets.add(dueInDays);
    const ordered = [...offsets].filter((d) => d >= 0).sort((a, b) => a - b);

    let previousPenalty: number | null = null;
    const schedule = ordered.map((d) => {
      const at = new Date(now.getTime() + d * DAY);
      const a = computeAccrualToDate(loanAsOf(loan, now), at, { forClosure: true });
      const interest = a.newInterestOutstanding;
      const cumulativePenalty = Number(
        (accruedPenaltyBefore + (a.penaltyInterestAccrued ?? 0)).toFixed(2),
      );
      // The component wants penalty PER PERIOD (interest it treats as
      // cumulative) — see AccrualMilestone's own comment on the asymmetry.
      const periodPenalty = previousPenalty === null
        ? cumulativePenalty
        : Number((cumulativePenalty - previousPenalty).toFixed(2));
      previousPenalty = cumulativePenalty;
      return {
        days: d,
        label:
          d === 0 ? 'Today'
            : dueInDays != null && d === dueInDays ? 'Due Date'
              : `${d} Days`,
        date: at,
        interest,
        penalty: periodPenalty,
        cumulativePenalty,
        total: Number((principalOutstanding + interest + foreclosureCharge).toFixed(2)),
        pastDue: !!due && at.getTime() > due.getTime(),
      };
    });

    // The loan's own postings (one row per real interest date, in its own
    // frequency) — the schedule table, the next-posting line and the
    // "if settled" tiles all read these, so they can never disagree.
    const periods = buildLoanPeriodSchedule(loanAsOf(loan, now), now, loan.disbursedAt ? new Date(loan.disbursedAt) : null);
    const nextPeriod = periods.find((r) => r.kind !== 'NOW' && r.interest > 0) ?? null;
    const dueRow = periods.find((r) => r.kind === 'DUE') ?? null;
    const quoteOf = (r: typeof periods[number], kind: 'TODAY' | 'AFTER_NEXT' | 'DUE') => ({
      kind,
      days: Math.max(0, Math.round((new Date(r.date).getTime() - now.getTime()) / DAY)),
      date: r.date,
      total: Number((r.payable + foreclosureCharge).toFixed(2)),
    });
    const quotes = [
      quoteOf(periods[0], 'TODAY'),
      ...(nextPeriod && nextPeriod !== dueRow ? [quoteOf(nextPeriod, 'AFTER_NEXT')] : []),
      ...(dueRow ? [quoteOf(dueRow, 'DUE')] : []),
    ];
    // Derived from two real quotes rather than assuming principal x rate /
    // 365: that assumption is only true for DAILY accrual, and this figure is
    // shown for every frequency.
    const sevenDay = schedule.find((qq) => qq.days === 7);
    const today = schedule.find((qq) => qq.days === 0);
    const perDay = sevenDay && today
      ? Number(((sevenDay.total - today.total) / 7).toFixed(2))
      : 0;

    // Working on a past date: the figures above are that day's; closing
    // costs today's amount (see backdatedPaymentRule()).
    const closeToday = BusinessClock.isBackdated() ? await this.closeTodayFigures(loan) : null;

    return {
      days: Math.max(0, days),
      asOfDate,
      workingDate: BusinessClock.workingDate(),
      closeToday: closeToday
        ? {
            total: closeToday.total,
            rounded: closeToday.rounded,
            interest: closeToday.interest,
            owedOnDate: closeToday.owedOnDate,
            interestSince: Number((closeToday.total - closeToday.owedOnDate).toFixed(2)),
          }
        : null,
      principalOutstanding,
      interestOutstanding,
      foreclosureChargePercent,
      foreclosureCharge,
      totalPayableToClose,
      isOverdue,
      nextAccrualAt: accrual.nextAccrualAt,
      /** The loan's real position — see the comment block above. */
      position: {
        disbursedAmount,
        disbursedAt: loan.disbursedAt ?? null,
        repaidPrincipal,
        repaidInterest,
        repaidTotal: Number((repaidPrincipal + repaidInterest).toFixed(2)),
        principalOutstanding,
        interestNow,
        // Ordinary interest and the overdue surcharge, separated.
        penaltyNow: Number(penaltyNow.toFixed(2)),
        ordinaryInterestNow: Number((interestNow - penaltyNow).toFixed(2)),
        totalOutstandingNow: Number((principalOutstanding + interestNow).toFixed(2)),
        dueDate: due,
        overdueDays,
        perDay,
        interestRate: loan.interestRate != null ? Number(loan.interestRate) : null,
        penalInterestRate:
          loan.penalInterestRate != null ? Number(loan.penalInterestRate) : null,
      },
      quotes,
      /** Period-by-period, for the schedule table. */
      schedule,
      /** One row per real interest posting, in the loan's own frequency —
       *  the account page's schedule (see buildLoanPeriodSchedule). */
      periods,
      /** The next interest posting: when, and how much it adds. */
      // The posting itself (a whole period's interest), not the change from
      // today's to-date figure, which already includes this period's days.
      nextPosting: nextPeriod ? (() => {
        const lo = loanAsOf(loan, now);
        const before = computeAccrual(lo, now);
        const after = computeAccrual(lo, new Date(nextPeriod.date));
        return {
          date: nextPeriod.date,
          amount: Number((after.newInterestOutstanding - before.newInterestOutstanding).toFixed(2)),
          penalty: Number((after.penaltyInterestAccrued - before.penaltyInterestAccrued).toFixed(2)),
        };
      })() : null,
      accrualFrequency: loan.interestAccrualFrequency ?? 'MONTHLY',
      accrualTimingMode: loan.accrualTimingMode ?? 'ROLLING_24H',
      /** Interest charged since disbursal = paid + still owed. */
      interestChargedSoFar: Number((repaidInterest + interestNow).toFixed(2)),
    };
  }

  // Shared by getMyTasks' PENDING branch — true when a loan has genuinely
  // escalated past branch-level approval: either it exceeded every
  // configured approver's limit at creation time (assignedApproverId was
  // never set), or the approver it WAS routed to has since been
  // deactivated/removed as an approver for this branch (a safety net so a
  // loan can never get permanently stuck with no one able to act on it).
  // This is what keeps a bank-wide approver's queue scoped to loans that
  // genuinely need them, instead of every pending loan in the bank
  // (including ones a branch approver is already handling fine).
  private static readonly ESCALATION_SQL = `(
    loan."assignedApproverId" IS NULL
    OR NOT EXISTS (
      SELECT 1 FROM loan_approval_limits lal
      WHERE lal."approverId" = loan."assignedApproverId" AND lal."branchId" = loan."branchId" AND lal."isActive" = true
    )
  )`;

  /**
   * 📋 MY TASKS: a specific user's loan queue. This is two roles folded into
   * one screen: (a) an APPROVER'S queue — every PENDING loan actually
   * ROUTED to them (loan.assignedApproverId, set once at creation time by
   * createRequest() to the single lowest-limit approver whose limit covers
   * the amount — see that method), plus their own approval/rejection
   * history (loans where they were the checker). A Bank Admin (or platform
   * user) additionally sees every PENDING loan that's a genuine escalation
   * across their whole bank (see ESCALATION_SQL) — not every pending loan
   * bank-wide, which would just be noise on top of whatever each branch's
   * own approvers are already handling. And (b) a MAKER'S own submissions —
   * regardless of whether they have any approval authority, a staff member
   * who created a loan application can always track its status here,
   * otherwise the only way to know "did the loan I submitted go through"
   * would be to ask someone else.
   */
  async getMyTasks(
    requester: UserEntity,
    status?: string,
    limit = 10,
    offset = 0,
    search?: string,
  ) {
    const isBankWideEscalationPoint =
      TenantScope.isBankWideLoanApprover(requester);

    const query = this.dataSource
      .getRepository(LoanApplicationEntity)
      .createQueryBuilder('loan')
      .leftJoinAndSelect('loan.customer', 'customer')
      // The configured loan product's human-readable name — same reasoning
      // as findAllGlobal/getLoanDetail: `loan.loanType` alone is just the raw
      // category code, not fit to show directly in the inbox subject line.
      // Joined against both product tables — see findAllGlobal's comment.
      .leftJoin(
        AccountProductEntity,
        'apProduct',
        'apProduct.id = loan."productId"',
      )
      .leftJoin(
        BankProductEntity,
        'bpProduct',
        'bpProduct.id = loan."productId"',
      )
      .addSelect('COALESCE("apProduct"."id", "bpProduct"."id")', 'product_id')
      .addSelect(
        'COALESCE("apProduct"."productName", "bpProduct"."productName")',
        'product_productName',
      )
      // Same reasoning as findAllGlobal's identical addSelect — lets the
      // inbox show the correct tenure unit (days/weeks/months) for a loan
      // that hasn't been disbursed yet.
      .addSelect(
        'COALESCE("apProduct"."compoundingFreq"::text, "bpProduct"."interestAccrualFrequency")',
        'product_interestAccrualFrequency',
      );

    if (status === 'PENDING') {
      query
        .where(
          new Brackets((qb) => {
            qb.where('loan.assignedApproverId = :requesterId', {
              requesterId: requester.id,
            });
            if (isBankWideEscalationPoint && requester.bankId) {
              qb.orWhere(
                `loan.bankId = :bankId AND ${MakerCheckerService.ESCALATION_SQL}`,
                { bankId: requester.bankId },
              );
            }
            qb.orWhere('loan.makerId = :makerId', { makerId: requester.id });
          }),
        )
        .andWhere('loan.status = :status', { status: 'PENDING' });
    } else if (status === 'APPROVED' || status === 'REJECTED') {
      query
        .where(
          new Brackets((qb) => {
            qb.where('loan.checkerId = :checkerId', {
              checkerId: requester.id,
            }).orWhere('loan.makerId = :makerId', { makerId: requester.id });
          }),
        )
        .andWhere('loan.status = :status', { status });
    } else {
      query.where(
        new Brackets((qb) => {
          qb.where(
            'loan.assignedApproverId = :requesterId AND loan.status = :pending',
            { requesterId: requester.id, pending: 'PENDING' },
          );
          if (isBankWideEscalationPoint && requester.bankId) {
            qb.orWhere(
              `loan.bankId = :bankId AND loan.status = :pending AND ${MakerCheckerService.ESCALATION_SQL}`,
              { bankId: requester.bankId, pending: 'PENDING' },
            );
          }
          qb.orWhere('loan.checkerId = :checkerId', {
            checkerId: requester.id,
          });
          qb.orWhere('loan.makerId = :makerId', { makerId: requester.id });
        }),
      );
    }

    if (search) {
      const term = `%${search.trim()}%`;
      query.andWhere(
        new Brackets((qb) => {
          qb.where('customer.firstName ILIKE :term', { term })
            .orWhere('customer.lastName ILIKE :term', { term })
            .orWhere('loan.loanNumber ILIKE :term', { term })
            .orWhere('loan.loanType ILIKE :term', { term });
        }),
      );
    }

    const total = await query.getCount();
    // Unmapped join (product isn't a decorated relation on this entity) —
    // pull the raw rows alongside the hydrated entities and stitch the
    // product name on manually, same pattern as findAllGlobal/getLoanDetail.
    const { entities, raw } = await query
      .orderBy('loan.createdAt', 'DESC')
      .take(limit)
      .skip(offset)
      .getRawAndEntities();
    const rawData = entities.map((loan, i) => ({
      ...loan,
      product: raw[i]?.product_id
        ? {
            id: raw[i].product_id,
            productName: raw[i].product_productName,
            interestAccrualFrequency: raw[i].product_interestAccrualFrequency,
          }
        : null,
    }));

    // Informational only, never gates visibility or authority — flags any
    // loan whose maker directly reports to the requester, so the reading
    // pane can highlight "this is one of your direct reports' submissions"
    // without changing who can see or act on the shared approval queue.
    const makerIds = [
      ...new Set(rawData.map((l) => l.makerId).filter(Boolean)),
    ];
    const directReportIds =
      makerIds.length > 0
        ? new Set(
            (
              await this.dataSource.getRepository(UserEntity).find({
                where: { id: In(makerIds), reportsToUserId: requester.id },
                select: ['id'],
              })
            ).map((u) => u.id),
          )
        : new Set<string>();
    const data = rawData.map((loan) => ({
      ...loan,
      isFromDirectReport: directReportIds.has(loan.makerId),
    }));

    return {
      success: true,
      data,
      meta: { total, limit, offset, hasMore: offset + data.length < total },
    };
  }

  /**
   * PHASE 6: REPORTING & ANALYTICS (The Vault Dashboard)
   * Logic: Aggregates loan counts and total values by status.
   * Supports optional filtering by bankId and branchId.
   */
  async getVaultStats(
    entityClass: any,
    bankId?: string,
    branchId?: string,
  ): Promise<any> {
    try {
      const query = this.dataSource
        .getRepository(entityClass)
        .createQueryBuilder('loan')
        .select('loan.status', 'status')
        .addSelect('COUNT(loan.id)', 'count')
        .addSelect('SUM(loan.loanAmount)', 'totalValue')
        // What is still owed on loans already paid out — the figure a
        // manager watches, unlike the amount first asked for.
        .addSelect('SUM(COALESCE(loan.principalOutstanding, 0))', 'outstanding');

      if (bankId) {
        query.andWhere('loan.bankId = :bankId', { bankId });
      }
      if (branchId) {
        query.andWhere('loan.branchId = :branchId', { branchId });
      }

      const stats = await query.groupBy('loan.status').getRawMany();

      return {
        timestamp: new Date(),
        scope: { bankId: bankId || 'GLOBAL', branchId: branchId || 'ALL' },
        vaultSummary: stats.map((s) => ({
          status: s.status,
          count: parseInt(s.count, 10),
          totalPortfolio: parseFloat(s.totalValue || '0'),
          outstanding: parseFloat(s.outstanding || '0'),
        })),
      };
    } catch (error) {
      this.logger.error(
        `[STATS ERROR] Failed to aggregate vault data: ${getErrorMessage(error)}`,
      );
      throw new CodedInternalServerErrorException(
        'LOANS.VAULT_STATS_FAILED',
        'Could not retrieve vault statistics.',
      );
    }
  }

  // --- PRIVATE SYSTEM HELPERS ---

  /**
   * Who approves a loan of this size at this branch — and whether anyone does.
   *
   * The rule, unchanged from where it used to sit inline in createRequest():
   * a branch with NO approval limits configured has nobody to review loans,
   * so one is auto-approved rather than stranded for ever; otherwise it goes
   * to the cheapest approver whose limit covers the amount, and if it exceeds
   * even the highest, the approver is left null and it escalates to bank-wide
   * staff.
   *
   * Shared with resubmitRequest(), which must route a returning application
   * by the same rule — the branch's approvers may well have changed while it
   * sat rejected.
   */
  private async routeForApproval(
    manager: EntityManager,
    bankId: string,
    branchId: string,
    amount: number,
  ): Promise<{ autoApprove: boolean; approverId: string | null }> {
    const approvalLimits = await manager.find(LoanApprovalLimitEntity, {
      where: { bankId, branchId, isActive: true },
      order: { maxApprovalAmount: 'ASC' },
    });
    if (approvalLimits.length === 0) {
      return { autoApprove: true, approverId: null };
    }
    const sufficient = approvalLimits.find(
      (l) => Number(l.maxApprovalAmount) >= amount,
    );
    return { autoApprove: false, approverId: sufficient ? sufficient.approverId : null };
  }

  private async findAndValidateLoan(
    manager: EntityManager,
    id: string,
    requiredStatus: string,
  ) {
    // Pessimistic lock — every caller runs inside runInTransaction() (see
    // each call site), so this blocks a second concurrent approve/reject/
    // disburse/repay/settle on the SAME loan until the first transaction
    // commits or rolls back, instead of letting both read the same
    // pre-transition status and both pass the check below. Without this,
    // two near-simultaneous disburse clicks (a genuine risk — the UI has no
    // client-side double-submit guard) could both create a loan account,
    // both credit the wallet, and both post ledger transactions: a real
    // double-disbursement of bank funds. Same pattern as
    // NumberRangeService.getNextNumber()'s identical lock.
    const loan = await manager.findOne(LoanApplicationEntity, {
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!loan) throw new CodedNotFoundException('LOANS.RECORD_NOT_FOUND', `Loan record ${id} not found.`, { id });
    if (loan.status !== requiredStatus) {
      throw new CodedBadRequestException(
        'LOANS.WORKFLOW_VIOLATION',
        `Workflow Violation: Loan is in ${loan.status} status, but ${requiredStatus} is required.`,
        { status: loan.status, requiredStatus },
      );
    }
    return loan;
  }

  /**
   * Tenant-scopes the requester to the loan's bank/branch, then requires them
   * to be either a Bank Admin (blanket authority over their whole bank,
   * regardless of amount — the escalation point for anything a branch
   * approver's limit doesn't cover) or a configured approver for that
   * specific branch whose maxApprovalAmount covers this loan's amount.
   * A branch approver configured for a lower amount is blocked with a
   * message pointing at Bank Admin, rather than silently allowed through.
   */
  private async assertCanActOnLoan(
    manager: EntityManager,
    requester: UserEntity,
    loan: LoanApplicationEntity,
  ) {
    this.assertLoanScope(requester, loan, 'MakerCheckerService.assertCanActOnLoan');

    if (TenantScope.isBankWideLoanApprover(requester)) {
      return;
    }

    // Strict routing: only the SPECIFIC approver this loan was assigned to
    // at creation time (see createRequest()) may act on it — a higher-limit
    // approver at the same branch can't jump ahead of whoever it was
    // actually routed to just because their own limit would also cover it.
    // A null assignedApproverId means this loan escalated past branch level
    // entirely (exceeds even the highest configured limit) — only
    // bank-wide staff (handled by the early return above) can act on it.
    if (loan.assignedApproverId !== requester.id) {
      this.logSecurityEvent({
        message: 'Loan approval routing bypass attempt: user tried to act on a loan not routed to them.',
        operation: 'MakerCheckerService.assertCanActOnLoan',
        requester,
        statusCode: 403,
        context: { loanId: loan.id, assignedApproverId: loan.assignedApproverId },
      });
      throw loan.assignedApproverId
        ? new CodedForbiddenException('LOANS.ROUTED_TO_DIFFERENT_APPROVER', 'Access Denied: This loan is routed to a different approver.')
        : new CodedForbiddenException(
            'LOANS.REQUIRES_BANK_ADMIN_APPROVAL',
            "Access Denied: This loan requires Bank Admin approval — it exceeds every configured branch approver's limit.",
          );
    }

    // Defensive re-check even though routing already picked someone whose
    // limit covered this loan at creation time — in case limits changed
    // (e.g. an admin lowered this approver's own limit) after routing.
    const limit = await manager.findOne(LoanApprovalLimitEntity, {
      where: {
        branchId: loan.branchId,
        approverId: requester.id,
        isActive: true,
      },
    });
    if (!limit) {
      this.logSecurityEvent({
        message: 'Loan approval eligibility violation: user without a configured approval limit attempted to act on a loan.',
        operation: 'MakerCheckerService.assertCanActOnLoan',
        requester,
        statusCode: 403,
        context: { loanId: loan.id, branchId: loan.branchId },
      });
      throw new CodedForbiddenException(
        'LOANS.NOT_CONFIGURED_APPROVER',
        'Access Denied: You are not a configured approver for this branch.',
      );
    }
    if (Number(loan.loanAmount) > Number(limit.maxApprovalAmount)) {
      this.logSecurityEvent({
        message: "Loan approval limit exceeded: user attempted to act on a loan above their configured maxApprovalAmount.",
        operation: 'MakerCheckerService.assertCanActOnLoan',
        requester,
        statusCode: 403,
        context: { loanId: loan.id, loanAmount: loan.loanAmount, maxApprovalAmount: limit.maxApprovalAmount },
      });
      throw new CodedForbiddenException(
        'LOANS.APPROVAL_LIMIT_EXCEEDED',
        `Approval Limit Exceeded: Your approval limit is ${limit.maxApprovalAmount}, but this loan is ${loan.loanAmount}. Escalate to a Bank Admin for this bank.`,
        { maxApprovalAmount: limit.maxApprovalAmount, loanAmount: loan.loanAmount },
      );
    }
  }

  private async logAudit(
    manager: EntityManager,
    loanId: string,
    bankId: string,
    action: string,
    prev: string,
    next: string,
    user: string,
    remarks?: string,
  ) {
    const log = manager.create(LoanAuditLogEntity, {
      loanId,
      bankId,
      action,
      previousStatus: prev,
      newStatus: next,
      performedBy: user || 'SYSTEM',
      remarks: remarks || 'State transition successful',
    });
    return await manager.save(log);
  }

  /** This loan application's own status-transition history, most recent
   * first — reads the existing LoanAuditLogEntity table logAudit() above has
   * always written to (every maker/checker/disburser action already logs
   * here) rather than the newer generic EntityChangeLogEntity, since the
   * data already exists in this shape. Reshaped into the same
   * `{changes: {field: {old, new}}}` envelope the shared change-history
   * modal expects everywhere else, so no frontend-side special-casing is
   * needed for loans. `performedBy` is a raw UUID column with a literal
   * 'SYSTEM' string fallback for pre-actor-tracking rows (see logAudit()
   * above) rather than a real `creator` relation — resolved to a real
   * UserEntity here and exposed under a `creator` key so the global
   * AuditIdentityInterceptor masks it the exact same way every other audit
   * trail in this app already is (see EntityChangeLogEntity's own doc
   * comment on that convention); a 'SYSTEM'/unresolvable performedBy comes
   * back as `creator: null`, which the frontend renders as a plain dash. */
  async getLoanChangeLog(
    id: string,
    user: UserEntity,
    filters: { limit: number; offset: number; dateFrom?: string; dateTo?: string },
  ) {
    const loan = await this.dataSource.getRepository(LoanApplicationEntity).findOne({
      where: { id },
      select: ['id', 'bankId', 'branchId'],
    });
    if (!loan)
      throw new CodedNotFoundException('LOANS.NOT_FOUND_OR_RESTRICTED', 'Loan not found or access restricted.');
    this.assertLoanScope(user, loan, 'MakerCheckerService.getLoanChangeLog');

    const qb = this.dataSource.getRepository(LoanAuditLogEntity)
      .createQueryBuilder('log')
      .where('log.loanId = :id', { id });
    if (filters.dateFrom) qb.andWhere('log.createdAt >= :dateFrom', { dateFrom: filters.dateFrom });
    if (filters.dateTo) qb.andWhere('log.createdAt <= :dateTo', { dateTo: filters.dateTo });
    const [rows, total] = await qb
      .orderBy('log.createdAt', 'DESC')
      .skip(filters.offset)
      .take(filters.limit)
      .getManyAndCount();

    const actorIds = Array.from(new Set(rows.map((r) => r.performedBy).filter((pid) => pid && pid !== 'SYSTEM')));
    const actors = actorIds.length
      ? await this.dataSource.getRepository(UserEntity).findBy({ id: In(actorIds) })
      : [];
    const actorMap = new Map(actors.map((a) => [a.id, a]));

    const data = rows.map((row) => ({
      id: row.id,
      createdAt: row.createdAt,
      changes: { status: { old: row.previousStatus, new: row.newStatus } },
      creator: actorMap.get(row.performedBy) ?? null,
    }));

    return { data, total };
  }
}
