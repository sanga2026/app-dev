import { Injectable, Logger, HttpException } from '@nestjs/common';
import {
  CodedBadRequestException,
  CodedForbiddenException,
  CodedInternalServerErrorException,
  CodedNotFoundException,
} from '../../common/utils/coded-exception.util';
import { DataSource, EntityManager, Brackets, In } from 'typeorm';
import { runInTransaction } from 'typeorm-transactional';
import {
  CustomerEntity,
  KycStatus,
} from '../customers/entities/customer.entity';
import { LoanApplicationEntity } from '../loans/entities/loan-application.entity';
import { LoanAuditLogEntity } from '../loans/entities/loan-audit-log.entity';
import { LoanApprovalLimitEntity } from '../loans/entities/loan-approval-limit.entity';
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
import { BankEntity } from '../banks/entities/bank.entity';
import { BankProductEntity } from '../bank-products/entities/bank-product.entity';
import { AccountProductEntity } from '../account-products/entities/account-product.entity';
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
  computeIndicativeEmi,
  computeLoanDueDate,
  resolveLoanProduct,
} from '../loans/loan-interest.util';
import {
  SystemLogTrail,
  SystemLoggingService,
} from '../system-logs/system-logging.service';

@Injectable()
export class MakerCheckerService {
  private readonly logger = new Logger(MakerCheckerService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly nrService: NumberRangeService,
    private readonly notificationsService: NotificationsService,
    private readonly systemLogging: SystemLoggingService,
  ) {}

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
        const approvalLimits = await manager.find(LoanApprovalLimitEntity, {
          where: { branchId: dto.branchId, isActive: true },
          order: { maxApprovalAmount: 'ASC' },
        });

        const requestedAmount = Number(
          dto.requestedAmount ?? dto.loanAmount ?? 0,
        );
        let initialStatus = 'PENDING';
        let autoApproveNote = '';
        let assignedApproverId: string | null = null;

        if (approvalLimits.length === 0) {
          initialStatus = 'APPROVED';
          autoApproveNote =
            ' No approval rules are configured for this branch — auto-approved.';
        } else {
          const sufficientApprover = approvalLimits.find(
            (l) => Number(l.maxApprovalAmount) >= requestedAmount,
          );
          assignedApproverId = sufficientApprover
            ? sufficientApprover.approverId
            : null;
        }

        // 3b. Human-readable reference — same sequence pattern as CIF/account/
        // transaction numbers; timestamp fallback if no 'LOAN' range is
        // configured for this bank yet, so a missing sequence config never
        // blocks loan initiation.
        let loanNumber: string;
        try {
          loanNumber = await this.nrService.getNextNumber(dto.bankId, 'LOAN');
        } catch {
          loanNumber = `LN${Date.now()}`;
        }

        // 4. Loan Application Logic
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
          linkedDepositAccountId: dto.linkedDepositAccountId ?? null,
        });
        const savedLoan = await manager.save(newLoan);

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
      });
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
      for (const admin of admins) {
        await this.notificationsService.notify(admin.id, {
          type: 'LOAN_PENDING_APPROVAL',
          title: 'Loan awaiting approval — exceeds branch limits',
          message: `Loan application ${notifyLoanNumber ?? ''} for ₹${notifyAmount.toLocaleString('en-IN')} exceeds every configured branch approver's limit and needs your review.`,
          link: '/my-tasks',
        });
      }
    }

    return result;
  }

  /**
   * PHASE 2: APPROVAL (The Checker)
   * Logic: Transition status from PENDING to APPROVED.
   */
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
      },
      requester.id,
    );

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
      },
      requester.id,
    );

    return result;
  }

  /**
   * PHASE 4: DISBURSEMENT
   * Logic: Create a Loan Liability Account and verify the Savings Wallet.
   */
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
        trail.step('Loan validated (APPROVED, scope confirmed)', {
          loanId: id,
        });

        // Logic: Verify target Savings Account exists within the SAME Bank
        // AND is actually ACTIVE — previously this query had no status
        // filter at all despite its own error message claiming "active",
        // so a DORMANT/FROZEN/BLOCKED/CLOSED wallet still silently got
        // credited. Mirrors the linked-deposit-lien check further below,
        // which already correctly rejects a non-ACTIVE account.
        const wallet = await manager.findOne(AccountEntity, {
          where: {
            customerId: loan.customerId,
            accountType: AccountType.SAVINGS,
            bankId: loan.bankId,
            status: AccountStatus.ACTIVE,
          },
        });

        if (!wallet) {
          // Distinguish "no wallet at all" from "one exists but isn't
          // active" so the disburser gets an actionable message instead of
          // a generic "no wallet" when the real fix is reactivating it.
          const anyWallet = await manager.findOne(AccountEntity, {
            where: {
              customerId: loan.customerId,
              accountType: AccountType.SAVINGS,
              bankId: loan.bankId,
            },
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
        // omitting the override behaves exactly as before.
        const product = await resolveLoanProduct(manager, loan.productId);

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

        if (processingFee + shareCredit > disbursedAmount) {
          throw new CodedBadRequestException(
            'LOANS.FEES_EXCEED_DISBURSED_AMOUNT',
            "Disbursement Blocked: this product's processing fee + share-credit exceed the disbursed amount — check the product configuration.",
          );
        }
        trail.step('Fees computed', {
          disbursedAmount,
          processingFee,
          shareCredit,
        });

        // Share-credit requires an existing, active Share Account for this
        // customer at this bank — mirrors the SAVINGS-wallet requirement
        // above (the branch must open one before this loan can disburse).
        let shareAccount: AccountEntity | null = null;
        if (shareCredit > 0) {
          shareAccount = await manager.findOne(AccountEntity, {
            where: {
              customerId: loan.customerId,
              accountType: AccountType.SHARE,
              bankId: loan.bankId,
              status: AccountStatus.ACTIVE,
            },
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

        const netToWallet = Number(
          (disbursedAmount - processingFee - shareCredit).toFixed(2),
        );

        let loanAccountNumber: string;
        try {
          loanAccountNumber = await this.nrService.getNextNumber(
            loan.bankId,
            'LOAN_ACCOUNT',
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
            valueDate: new Date(),
            runningBalanceSnapshot: loanAccount.currentBalance,
            createdBy: requester.id,
            updatedBy: requester.id,
          }),
        );
        trail.step('Loan account created', {
          loanAccountId: loanAccount.id,
          loanAccountNumber: loanAccount.accountNumber,
        });

        // 2. Credit the customer's wallet with what's actually left after fee
        // + share-credit (previously this method verified the wallet existed
        // but never actually credited it — a pre-existing gap fixed here).
        if (netToWallet > 0) {
          wallet.currentBalance = Number(
            (Number(wallet.currentBalance) + netToWallet).toFixed(2),
          );
          wallet.availableBalance = Number(
            (Number(wallet.availableBalance) + netToWallet).toFixed(2),
          );
          wallet.lastTransactionDate = new Date();
          wallet.updatedBy = requester.id;
          await manager.save(wallet);
          await manager.save(
            manager.create(TransactionEntity, {
              accountId: wallet.id,
              bankId: loan.bankId,
              transactionNumber: generateReference('TXN'),
              type: 'CREDIT',
              amount: netToWallet,
              note: `Loan disbursement net proceeds (LN: ${loanAccount.accountNumber})`,
              reference: loan.loanNumber ?? undefined,
              channel: TransactionChannel.SYSTEM,
              valueDate: new Date(),
              runningBalanceSnapshot: wallet.currentBalance,
              createdBy: requester.id,
              updatedBy: requester.id,
            }),
          );
          trail.step('Wallet credited', { netToWallet });
        }

        // 3. Credit the Share Account, if this product has a share-credit rule.
        if (shareAccount && shareCredit > 0) {
          shareAccount.currentBalance = Number(
            (Number(shareAccount.currentBalance) + shareCredit).toFixed(2),
          );
          shareAccount.availableBalance = Number(
            (Number(shareAccount.availableBalance) + shareCredit).toFixed(2),
          );
          shareAccount.lastTransactionDate = new Date();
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
              valueDate: new Date(),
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
        const disbursedAt = new Date();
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

        return {
          success: true,
          loanAccountNumber: loanAccount.accountNumber,
          disbursedToWallet: wallet.accountNumber,
          processingFee,
          shareCredit,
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
   */
  async recordRepayment(id: string, body: any, requester: UserEntity) {
    // Joins the ambient per-request transaction TenantTransactionInterceptor
    // opened (see its doc comment) rather than opening a second connection.
    const result = await runInTransaction(async () => {
      const manager = this.dataSource.manager;
      const loan = await this.findAndValidateLoan(manager, id, 'DISBURSED');
      this.assertLoanScope(requester, loan, 'MakerCheckerService.recordRepayment');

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
        const { newInterestOutstanding, newLastAccrualDate } = computeAccrual(
          loan,
          new Date(),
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
      account.lastTransactionDate = new Date();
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
          valueDate: new Date(),
          runningBalanceSnapshot: account.currentBalance,
          interestComponent: hasRealSplit ? interestPaid : null,
          principalComponent: hasRealSplit ? principalPaid : null,
          createdBy: requester.id,
          updatedBy: requester.id,
        }),
      );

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
   * Close out a disbursed loan in one of three server-computed modes — the
   * client only ever picks a MODE, never an amount that's blindly trusted:
   *
   *  - FULL: pays the exact principal + live-accrued interest + foreclosure
   *    charge (per the product's foreclosureChargePercent, if any) and closes
   *    both the loan (status → CLOSED) and its linked account (status →
   *    CLOSED) atomically in the same transaction. Any `body.amount` sent by
   *    the client is ignored outright — the total is always what the server
   *    itself computes right now, never what was requested.
   *  - INTEREST_ONLY: pays the live-accrued interest. `body.amount` is the
   *    ONLY mode where a client value is even consulted — validated against
   *    the server's own freshly-recomputed interestOutstanding (0, that
   *    figure], not silently clamped to it, so a client that raced a stale
   *    preview gets a clear error back instead of a surprising smaller
   *    charge than what it thought it submitted. Loan stays DISBURSED.
   *  - PRINCIPAL_ONLY: pays the entire remaining principal, always — never
   *    a client-supplied amount — leaving interest outstanding on purpose
   *    (the customer explicitly wants principal cleared first). Loan stays
   *    DISBURSED so the pending interest keeps being tracked/repayable later.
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

    const trail = new SystemLogTrail();
    // Joins the ambient per-request transaction TenantTransactionInterceptor
    // opened (see its doc comment) rather than opening a second connection.
    const result = await runInTransaction(async () => {
      const manager = this.dataSource.manager;
      try {
        const loan = await this.findAndValidateLoan(manager, id, 'DISBURSED');
        this.assertLoanScope(requester, loan, 'MakerCheckerService.settleLoan');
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

        // Still resolved live — foreclosureChargePercent below is a one-time
        // settlement-time charge, unlike the accrual terms inside
        // computeAccrual() which now read the loan's own locked snapshot.
        const product = await resolveLoanProduct(manager, loan.productId);
        const { newInterestOutstanding, newLastAccrualDate } = computeAccrual(
          loan,
          new Date(),
        );
        const principalOutstanding = Number(loan.principalOutstanding);
        trail.step('Accrual computed', {
          newInterestOutstanding,
          principalOutstanding,
        });

        let interestPaid = 0;
        let principalPaid = 0;
        let foreclosureCharge = 0;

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
          if (requested > newInterestOutstanding) {
            throw new CodedBadRequestException(
              'LOANS.AMOUNT_EXCEEDS_OUTSTANDING_INTEREST',
              `Amount cannot exceed the outstanding interest of ₹${newInterestOutstanding.toFixed(2)}.`,
              { outstanding: newInterestOutstanding.toFixed(2) },
            );
          }
          interestPaid = Number(requested.toFixed(2));
        } else {
          // PRINCIPAL_ONLY — always the full remaining principal, never a
          // client-supplied amount; interest is deliberately left outstanding.
          principalPaid = principalOutstanding;
        }

        trail.step('Settlement amounts determined', {
          mode,
          interestPaid,
          principalPaid,
          foreclosureCharge,
        });
        const totalAmount = Number(
          (interestPaid + principalPaid + foreclosureCharge).toFixed(2),
        );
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

        const closed = mode === 'FULL';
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
        account.lastTransactionDate = new Date();
        account.updatedBy = requester.id;
        if (closed) {
          account.status = AccountStatus.CLOSED;
          account.closedAt = new Date();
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
            valueDate: new Date(),
            runningBalanceSnapshot: account.currentBalance,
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
        ? { id: raw[i].product_id, productName: raw[i].product_productName }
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
      .addSelect(['maker.id', 'maker.firstName', 'maker.lastName'])
      .leftJoin(UserEntity, 'checker', 'checker.id = loan."checkerId"')
      .addSelect(['checker.id', 'checker.firstName', 'checker.lastName'])
      .leftJoin(UserEntity, 'disburser', 'disburser.id = loan."disburserId"')
      .addSelect(['disburser.id', 'disburser.firstName', 'disburser.lastName'])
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
      const accrual = computeAccrual(loan, new Date());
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

    return {
      ...loan,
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
          }
        : null,
      checker: raw[0]?.checker_id
        ? {
            id: raw[0].checker_id,
            firstName: raw[0].checker_firstName,
            lastName: raw[0].checker_lastName,
          }
        : null,
      disburser: raw[0]?.disburser_id
        ? {
            id: raw[0].disburser_id,
            firstName: raw[0].disburser_firstName,
            lastName: raw[0].disburser_lastName,
          }
        : null,
      makerReportsTo: raw[0]?.makerManager_id
        ? {
            id: raw[0].makerManager_id,
            firstName: raw[0].makerManager_firstName,
            lastName: raw[0].makerManager_lastName,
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
    const asOfDate = new Date(Date.now() + Math.max(0, days) * 86400000);
    const accrual = computeAccrual(loan, asOfDate);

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

    return {
      days: Math.max(0, days),
      asOfDate,
      principalOutstanding,
      interestOutstanding,
      foreclosureChargePercent,
      foreclosureCharge,
      totalPayableToClose,
      isOverdue,
      nextAccrualAt: accrual.nextAccrualAt,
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
      );

    if (status === 'PENDING') {
      query
        .where(
          new Brackets((qb) => {
            if (isBankWideEscalationPoint && requester.bankId) {
              qb.where(
                `loan.bankId = :bankId AND ${MakerCheckerService.ESCALATION_SQL}`,
                { bankId: requester.bankId },
              );
            } else {
              qb.where('loan.assignedApproverId = :requesterId', {
                requesterId: requester.id,
              });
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
          if (isBankWideEscalationPoint && requester.bankId) {
            qb.where(
              `loan.bankId = :bankId AND loan.status = :pending AND ${MakerCheckerService.ESCALATION_SQL}`,
              { bankId: requester.bankId, pending: 'PENDING' },
            );
          } else {
            qb.where(
              'loan.assignedApproverId = :requesterId AND loan.status = :pending',
              { requesterId: requester.id, pending: 'PENDING' },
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
        ? { id: raw[i].product_id, productName: raw[i].product_productName }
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
        .addSelect('SUM(loan.loanAmount)', 'totalValue');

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

  private async findAndValidateLoan(
    manager: EntityManager,
    id: string,
    requiredStatus: string,
  ) {
    const loan = await manager.findOne(LoanApplicationEntity, {
      where: { id },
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
}
