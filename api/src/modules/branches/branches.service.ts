import { PlanLimitsService } from '../../common/billing/plan-limits.service';
import { Injectable, Logger, HttpException, Inject, forwardRef } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InterestCreditingService } from '../accounting/interest-crediting.service';
import { DepositRenewalService } from '../accounting/deposit-renewal.service';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, ILike, IsNull, Not } from 'typeorm';
import { BranchEntity } from './entities/branch.entity';
import { BanksService } from '../banks/banks.service';
import { UsersService } from '../users/users.service';
import { UserRole } from '../access-control/enums/user-role.enum';
import { UserEntity } from '../users/entities/user.entity';
import { CustomerEntity } from '../customers/entities/customer.entity';
import { AccountEntity } from '../accounting/entities/account.entity';
import { LoanApplicationEntity } from '../loans/entities/loan-application.entity';
import { NumberSeriesService } from '../number-ranges/number-series.service';
import { NumberRangeService } from '../number-ranges/number-range.service';
import { SystemLoggingService } from '../system-logs/system-logging.service';
import { EntityChangeLogService } from '../../common/services/entity-change-log.service';
import { BranchSubscriptionService } from './branch-subscription.service';
import { BankEntity, BranchBillingMode, TransliterationMode } from '../banks/entities/bank.entity';
import { UpdateBranchDataEntryDto } from './dto/update-branch-data-entry.dto';
import {
  getErrorMessage,
  parseDuplicateKeyMessage,
} from '../../common/utils/error-handler.util';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { codedMessage } from '../../common/utils/coded-message.util';
import {
  CodedBadRequestException,
  CodedInternalServerErrorException,
  CodedNotFoundException,
  CodedConflictException,
} from '../../common/utils/coded-exception.util';
import { RecordLockService } from '../record-locks/record-lock.service';
import { TenantLifecycleService } from '../tenant-lifecycle/tenant-lifecycle.service';
import { ReferenceValueService } from '../reference-data/reference-value.service';
import { ReferenceListKey } from '../reference-data/entities/reference-list-entry.entity';
import {
  sanitizeLocalizedNames,
  BRANCH_LOCALIZABLE_NAME_FIELDS,
} from '../../common/utils/localized-names.util';

@Injectable()
export class BranchesService {
  private readonly logger = new Logger(BranchesService.name);

  constructor(
    private readonly moduleRef: ModuleRef,
    @InjectRepository(BranchEntity)
    private readonly branchRepo: Repository<BranchEntity>,
    @InjectRepository(CustomerEntity)
    private readonly customerRepo: Repository<CustomerEntity>,
    @InjectRepository(AccountEntity)
    private readonly accountRepo: Repository<AccountEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @InjectRepository(LoanApplicationEntity)
    private readonly loanApplicationRepo: Repository<LoanApplicationEntity>,
    private readonly bankService: BanksService,
    @Inject(forwardRef(() => UsersService))
    private readonly usersService: UsersService,
    private readonly nrService: NumberRangeService,
    private readonly numberSeries: NumberSeriesService,
    private readonly planLimits: PlanLimitsService,
    private readonly recordLockService: RecordLockService,
    private readonly systemLogging: SystemLoggingService,
    private readonly branchSubscriptionService: BranchSubscriptionService,
    private readonly changeLogService: EntityChangeLogService,
    private readonly referenceValues: ReferenceValueService,
    private readonly lifecycle: TenantLifecycleService,
  ) {}

  // 403s aren't in the global exception filter's NOTEWORTHY_4XX set
  // ({408,409,422,429}), so a cross-tenant branch access attempt is
  // otherwise invisible outside this process's own console — same gap
  // already closed on BanksService.findOne(). Never throws itself.
  private logTenantBypass(user: UserEntity, bankId: string, operation: string) {
    this.systemLogging
      .logError({
        severity: 'WARNING',
        category: 'BUSINESS_LOGIC',
        message: `Tenant bypass attempt: user tried to access branches outside their own institution.`,
        operation,
        bankId: user.bankId ?? null,
        userId: user.id,
        statusCode: 403,
        context: { attemptedBankId: bankId },
      })
      .catch(() => {});
  }

  private assertBankAccessLogged(
    user: UserEntity,
    bankId: string,
    context: string,
    operation: string,
  ) {
    try {
      TenantScope.assertBankAccess(user, bankId, context);
    } catch (error) {
      this.logTenantBypass(user, bankId, operation);
      throw error;
    }
  }

  /**
   * 🚀 CREATE: Onboards a new branch with Auto-Generated Branch Code
   */
  /** Default job schedules for a new branch (resolved lazily: no module cycle). */
  private async scheduleDefaultJobs(bankId: string, branchId: string, userId: string) {
    for (const svc of [InterestCreditingService, DepositRenewalService] as const) {
      try {
        const job = this.moduleRef.get<any>(svc, { strict: false });
        await job?.ensureBranchDefault(bankId, branchId, userId);
      } catch (e) {
        this.logger.warn(`[BRANCH_DEFAULT_JOBS] ${svc.name} for branch ${branchId}: ${getErrorMessage(e)}`);
      }
    }
  }

  /**
   * Checks the onboarding window's answers before anything is created: a
   * branch name already used in this bank, an IFSC or MICR code already
   * given to another branch, an IFSC that doesn't start with the bank's
   * prefix, and a manager email already used by someone. The window runs
   * it per step; create() runs it again and refuses with the field named.
   */
  async onboardCheck(bankId: string, input: { name?: string; ifsc?: string; micrCode?: string; managerEmail?: string }) {
    const conflicts: { field: string; code: string; message: string; params?: Record<string, unknown> }[] = [];
    const clean = (v?: string) => (typeof v === 'string' && v.trim() ? v.trim() : null);
    const name = clean(input.name);
    if (name) {
      const hit = await this.branchRepo.createQueryBuilder('b').select(['b.id', 'b.name', 'b.branchCode'])
        .where('b.bankId = :bankId', { bankId }).andWhere('LOWER(TRIM(b.name)) = :v', { v: name.toLowerCase() }).getOne();
      if (hit) conflicts.push({ field: 'name', code: 'BRANCHES.DUPLICATE_NAME', params: { name: hit.name, branchCode: hit.branchCode },
        message: `This bank already has a branch named '${hit.name}' (${hit.branchCode}).` });
    }
    const ifsc = clean(input.ifsc)?.toUpperCase() ?? null;
    if (ifsc) {
      const bank = await this.branchRepo.manager.getRepository(BankEntity).findOne({ where: { id: bankId }, select: ['id', 'ifscPrefix'] });
      const prefix = bank?.ifscPrefix?.toUpperCase();
      if (prefix && ifsc.substring(0, 4) !== prefix) {
        conflicts.push({ field: 'ifsc', code: 'BRANCHES.IFSC_PREFIX_MISMATCH', params: { bankPrefix: prefix },
          message: `IFSC Prefix Mismatch: Must start with ${prefix}.` });
      } else {
        const hit = await this.branchRepo.createQueryBuilder('b').select(['b.id'])
          .where('UPPER(TRIM(b.ifsc)) = :v', { v: ifsc }).withDeleted().getOne();
        if (hit) conflicts.push({ field: 'ifsc', code: 'BRANCHES.DUPLICATE_IFSC', params: { value: ifsc },
          message: `IFSC ${ifsc} is already given to another branch.` });
      }
    }
    const micr = clean(input.micrCode)?.toUpperCase() ?? null;
    if (micr) {
      const hit = await this.branchRepo.createQueryBuilder('b').select(['b.id'])
        .where('UPPER(TRIM(b.micrCode)) = :v', { v: micr }).getOne();
      if (hit) conflicts.push({ field: 'micrCode', code: 'BRANCHES.DUPLICATE_MICR', params: { value: micr },
        message: `MICR code ${micr} is already given to another branch.` });
    }
    const email = clean(input.managerEmail);
    if (email) {
      // Across every bank: row-level security would hide another bank's user.
      const [{ taken }] = await this.userRepo.query('SELECT email_in_use($1) AS taken', [email]);
      if (taken) conflicts.push({ field: 'managerUser.email', code: 'USERS.EMAIL_EXISTS', message: 'A user with this email already exists.' });
    }
    return { success: true, data: { ok: conflicts.length === 0, conflicts } };
  }

  /** Counts for the branch list cards: all, active, suspended, not yet deployed. */
  async listCounts(bankId: string) {
    const [row] = await this.branchRepo.query(
      `SELECT COUNT(*)::int AS "all",
              COUNT(*) FILTER (WHERE "isActive" AND "activatedAt" IS NOT NULL)::int AS active,
              COUNT(*) FILTER (WHERE NOT "isActive" AND "activatedAt" IS NOT NULL)::int AS suspended,
              COUNT(*) FILTER (WHERE "activatedAt" IS NULL)::int AS pending
         FROM branches WHERE "bankId" = $1 AND deleted_at IS NULL`, [bankId]);
    return { success: true, data: row };
  }

  /**
   * Read-only branch directory for the platform's bank page: which branches
   * the bank has and whether they are live. No customer or money details;
   * staff only as the manager's name and a head count.
   */
  async directory(bankId: string, opts: { search?: string; state?: string; limit: number; offset: number }) {
    const where: string[] = ['b."bankId" = $1', 'b.deleted_at IS NULL'];
    const params: unknown[] = [bankId];
    const search = opts.search?.trim();
    if (search) {
      params.push(`%${search.toLowerCase()}%`);
      const n = params.length;
      where.push(`(LOWER(b.name) LIKE $${n} OR LOWER(b."branchCode") LIKE $${n} OR LOWER(COALESCE(b.city,'')) LIKE $${n})`);
    }
    if (opts.state === 'ACTIVE') where.push('b."isActive" AND b."activatedAt" IS NOT NULL');
    else if (opts.state === 'SUSPENDED') where.push('NOT b."isActive" AND b."activatedAt" IS NOT NULL');
    else if (opts.state === 'PENDING') where.push('b."activatedAt" IS NULL');
    const w = where.join(' AND ');
    const [{ total }] = await this.branchRepo.query(`SELECT COUNT(*)::int AS total FROM branches b WHERE ${w}`, params);
    const limit = Math.min(Math.max(opts.limit, 1), 100);
    const offset = Math.max(opts.offset, 0);
    const rows = await this.branchRepo.query(
      `SELECT b.id, b."branchCode", b.name, b."branchType", b.city, b.state, b."isActive", b."activatedAt",
              b."suspendedForNonPaymentAt", b.created_at AS "createdAt", b."managerName",
              (SELECT COUNT(*)::int FROM users u WHERE u."branchId" = b.id AND u.deleted_at IS NULL) AS "staffCount"
         FROM branches b WHERE ${w}
        ORDER BY b."branchCode" ASC
        LIMIT ${limit} OFFSET ${offset}`, params);
    return { success: true, data: rows, total, counts: offset === 0 ? (await this.listCounts(bankId)).data : undefined };
  }

  async create(bankId: string, dto: any, user: UserEntity) {
    try {
      // 🛡️ SUGGESTED-VALUES GUARD
      // The form offers exactly the values the platform curates; nothing used
      // to stop a direct call storing something else. The list is the
      // whitelist — see ReferenceValueService.
      await this.referenceValues.assertValid(
        ReferenceListKey.BRANCH_TYPE, dto.branchType, { field: 'branchType' },
      );

      // 🛡️ 1. TENANT RESOLUTION & RBAC
      this.assertBankAccessLogged(
        user,
        bankId,
        'the requested bank context',
        'BranchesService.create',
      );

      // 🛡️ 2. PARENT BANK VALIDATION
      const bankResult = await this.bankService.findOne(bankId);
      if (!bankResult?.data) {
        throw new CodedNotFoundException('BRANCHES.PARENT_BANK_NOT_FOUND', 'Parent Bank not found.');
      }

      const bank = bankResult.data;
      if (!bank.isActive) {
        throw new CodedBadRequestException(
          'BRANCHES.PARENT_BANK_INACTIVE',
          `Operational Block: Parent Bank '${bank.name}' is currently inactive.`,
          { name: bank.name },
        );
      }

      // 🛡️ 2c. SAME CHECKS AS THE WINDOW — refuse before creating anything,
      // naming the field so the window can mark it.
      const pre = (await this.onboardCheck(bankId, {
        name: dto.name, ifsc: dto.ifsc, micrCode: dto.micrCode, managerEmail: dto.managerUser?.email,
      })).data;
      if (!pre.ok) {
        const c = pre.conflicts[0];
        throw new CodedConflictException(c.code, c.message, { ...(c.params ?? {}), field: c.field });
      }

      // 🛡️ 1b. PLAN IS MANDATORY — but only when this bank has opted into
      // BranchBillingMode.BANK_AND_BRANCH (see BankEntity's doc comment on
      // that enum). The default BANK_ONLY mode never requires a per-branch
      // plan — matches how the vast majority of banks (small/cooperative,
      // few branches) operate: one subscription for the whole bank, a
      // branch is just an operational location, not a separate billing
      // customer. Checked here (not just DTO validation) so the error is
      // specific rather than a generic "planId should not be empty", and so
      // it can reference the bank's own chosen mode in the message.
      const requiresBranchPlan =
        bank.branchBillingMode === BranchBillingMode.BANK_AND_BRANCH;
      if (requiresBranchPlan && !dto.planId) {
        throw new CodedBadRequestException(
          'BRANCHES.PLAN_REQUIRED',
          `A subscription plan is mandatory — '${bank.name}' requires each new branch to have its own plan before onboarding.`,
          { name: bank.name },
        );
      }
      if (requiresBranchPlan && !dto.billingCycle) {
        throw new CodedBadRequestException(
          'BRANCHES.BILLING_CYCLE_REQUIRED',
          `A billing cycle is mandatory — '${bank.name}' requires each new branch to have its own billing cycle before onboarding.`,
          { name: bank.name },
        );
      }

      // 🛡️ 3. IFSC PREFIX VALIDATION — both the bank's ifscPrefix and this
      // branch's ifsc are optional (some cooperative banks/branches aren't
      // NEFT/RTGS participants), so only enforce the prefix match when both
      // are actually present; there's nothing meaningful to compare otherwise.
      const rawIfsc = dto.ifsc ? dto.ifsc.toUpperCase().trim() : null;
      if (rawIfsc && bank.ifscPrefix) {
        const inputPrefix = rawIfsc.substring(0, 4);
        const bankPrefix = bank.ifscPrefix.toUpperCase();
        if (inputPrefix !== bankPrefix) {
          throw new CodedBadRequestException(
            'BRANCHES.IFSC_PREFIX_MISMATCH',
            `IFSC Prefix Mismatch: Must start with ${bankPrefix}.`,
            { bankPrefix },
          );
        }
      }

      // 🛡️ 3b. PARENT BRANCH VALIDATION — the org-chart hierarchy (e.g. a
      // RETAIL_BRANCH reporting to its REGIONAL_OFFICE) must stay within the
      // same bank; a branch can't report to another tenant's branch.
      if (dto.parentBranchId) {
        const parent = await this.branchRepo.findOne({
          where: { id: dto.parentBranchId },
        });
        if (!parent) {
          throw new CodedNotFoundException(
            'BRANCHES.PARENT_BRANCH_NOT_FOUND',
            'The selected parent branch was not found.',
          );
        }
        if (parent.bankId !== bank.id) {
          throw new CodedBadRequestException(
            'BRANCHES.PARENT_BRANCH_DIFFERENT_BANK',
            'Parent branch must belong to the same bank.',
          );
        }
        if (!parent.isActive) {
          throw new CodedBadRequestException(
            'BRANCHES.PARENT_BRANCH_SUSPENDED',
            `Parent branch '${parent.name}' is suspended and cannot be used in the reporting hierarchy.`,
            { name: parent.name },
          );
        }
      }

      // 🚀 4. AUTO-GENERATE BRANCH CODE — via NumberRangeService when the
      // bank has a 'BRANCH' sequence configured (atomic, pessimistic-locked,
      // no race condition). Falls back to the old manual find-max-and-
      // increment approach only if no such range exists yet, so a bank that
      // hasn't configured one doesn't get blocked from onboarding branches —
      // but note the fallback path still has the original race-condition
      // risk under concurrent requests; configuring a 'BRANCH' range is the
      // real fix; this fallback is compatibility, not a recommendation.
      let generatedBranchCode: string;
      try {
        generatedBranchCode = await this.nrService.getNextNumber(
          bank.id,
          'BRANCH',
        );
      } catch {
        const lastBranch = await this.branchRepo.findOne({
          where: { bankId: bank.id },
          order: { branchCode: 'DESC' },
        });

        let newBranchCodeNumber = 1; // Default to 1 if this is the very first branch

        if (lastBranch && lastBranch.branchCode) {
          // Attempt to parse the last code. If it's numeric (e.g. "000015"), increment it.
          const lastCodeNum = parseInt(lastBranch.branchCode, 10);
          if (!isNaN(lastCodeNum)) {
            newBranchCodeNumber = lastCodeNum + 1;
          }
        }

        // Pad with zeros to 6 digits (e.g., 1 becomes "000001")
        generatedBranchCode = String(newBranchCodeNumber).padStart(6, '0');
      }
      const generatedSlug = `${bank.slug}-${generatedBranchCode}`;

      // 🛡️ 5. DATA NORMALIZATION
      const normalizedMicr = dto.micrCode
        ? String(dto.micrCode).toUpperCase().trim()
        : null;
      const normalizedSwift = dto.swiftCode
        ? String(dto.swiftCode).toUpperCase().trim()
        : null;

      // 🛡️ 6. PERSISTENCE — every branch now starts isActive: false,
      // activatedAt: null, regardless of billing mode: it cannot be
      // operational until it clears its own deploy checklist (minimum
      // staffing, plus a subscription deposit under BANK_AND_BRANCH — see
      // getDeployChecklist()) via BranchesService.deploy(). The common case
      // (a manager is provisioned in step 7b below) clears that checklist
      // immediately and auto-deploys right after this method's own
      // persistence, so onboarding through the normal wizard still feels
      // instantaneous — this only changes behavior for a branch created
      // with no manager and BANK_ONLY billing, which previously activated
      // unconditionally with zero staff. Client-supplied
      // dto.isActive/dto.activatedAt are always ignored here (the spread
      // happens first, these explicit assignments always win), exactly
      // mirroring how a bank's deploymentStatus can never be client-set
      // through the generic create/update path.
      // 🛡️ PLAN LIMITS — refuse beyond the plan's maximum; above the
      // included number the bank must have accepted the extra charges
      // (setup fee once, plus the monthly price per extra branch).
      const planQuote = await this.planLimits.assertBranchAllowed(bank.id, dto.acceptPlanCharges === true);
      delete dto.acceptPlanCharges;

      const branch = this.branchRepo.create({
        ...dto,
        bankId: bank.id,
        name: dto.name.trim(),
        slug: generatedSlug,
        ifsc: rawIfsc,
        branchCode: generatedBranchCode, // 🚀 Inject the auto-generated code
        micrCode: normalizedMicr,
        swiftCode: normalizedSwift,
        localizedNames: sanitizeLocalizedNames(dto.localizedNames, BRANCH_LOCALIZABLE_NAME_FIELDS),
        isActive: false,
        activatedAt: null,
        // managerId/managerName can only ever be set by the atomic
        // manager-provisioning step below (7b) at creation time — a client
        // can't hand-pick an existing manager for a brand-new branch this
        // way, only via UpdateBranchDto once the branch already exists.
        managerId: null,
        managerName: null,
        createdBy: user.id,
        updatedBy: user.id,
      });

      const saved = (await this.branchRepo.save(
        branch,
      )) as unknown as BranchEntity;
      await this.planLimits.recordBranchSetup(bank.id, planQuote, saved, user.id);

      // 6b. The branch's own number series (customers, accounts, loans,
      // ledger), in one step. Never blocks onboarding: any series not made
      // here is made the first time that number is needed.
      if (dto.setupNumberRanges !== false) {
        try {
          await this.numberSeries.setupBranch(bank.id, saved.id, user.id);
        } catch (e) {
          this.logger.warn(`[BRANCH_NUMBER_RANGES] ${saved.id}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }

      // 🛡️ 7. SUBSCRIPTION CREATION — only under BANK_AND_BRANCH mode; a
      // BANK_ONLY bank's branches never get a BranchSubscriptionEntity row
      // at all (see getDepositStatus()'s hasSubscription: false — that's
      // the correct, expected state, not a gap). Not wrapped in a DB
      // transaction with the branch insert above (this service doesn't
      // otherwise use DataSource.transaction() anywhere, and introducing
      // one just for this single call site was more structural change than
      // the guarantee is worth); instead, a failure here is treated as a
      // COMPENSATING action: hard-delete the just-created branch row (not
      // soft-delete — from the caller's perspective this onboarding attempt
      // never actually succeeded) so the system never ends up with a branch
      // that exists but can never be activated because its one shot at
      // getting a subscription blew up.
      if (requiresBranchPlan) try {
        await this.branchSubscriptionService.createForBranch(
          saved.id,
          bank.id,
          dto.planId,
          dto.billingCycle,
          user.id,
          dto.promoCode ?? null,
        );
      } catch (subError) {
        await this.branchRepo.delete({ id: saved.id });
        this.logger.error(
          `[BRANCH_SUBSCRIPTION_CREATE_FAILED] rolled back branch ${saved.id}: ${getErrorMessage(subError)}`,
        );
        if (subError instanceof HttpException) throw subError;
        throw new CodedInternalServerErrorException(
          'BRANCHES.SUBSCRIPTION_ASSIGN_FAILED',
          'Failed to assign a subscription plan to this branch — onboarding was not completed.',
        );
      }

      // 7a. The branch's scheduled jobs are on from day one, at the default
      // times (interest 01:00, deposit renewal 02:00); its manager can change
      // them under System Jobs. Never blocks onboarding.
      await this.scheduleDefaultJobs(bank.id, saved.id, user.id);

      // 🚀 7b. PROVISION THE BRANCH MANAGER — optional, mirrors
      // BanksService.onboardTenant()'s first-admin step exactly one level
      // down the tenant hierarchy: same createUser() call, same
      // skipReportsToCheck (this brand-new manager has no one at this
      // brand-new branch to report to yet). Runs through UsersService.
      // createUser() -> the shared deliverNewAccountCredentials() choke
      // point, so this manager gets the same welcome email/SMS/WhatsApp as
      // every other new account — no extra wiring needed here for that
      // part. On failure this is a genuine COMPENSATING rollback, not a
      // "let it throw and leave the rest behind" — same reasoning as step
      // 7's own subscription-creation catch just above: without it, a
      // manager-email collision would silently leave a real branch (and
      // its already-assigned subscription) behind while the caller sees
      // only an error and, on a same-name retry, hits a confusing
      // duplicate-branch conflict never knowing the first attempt actually
      // half-succeeded.
      if (dto.managerUser) {
        try {
          const managerResult = await this.usersService.createUser(
            {
              firstName: dto.managerUser.firstName,
              middleName: dto.managerUser.middleName,
              lastName: dto.managerUser.lastName,
              email: dto.managerUser.email,
              phoneNumber: dto.managerUser.phoneNumber,
              password: dto.managerUser.password,
              bankId: bank.id,
              branchId: saved.id,
              roleType: UserRole.BRANCH_MANAGER,
              // Unlike BANK_ADMIN, BRANCH_MANAGER gets no structural
              // bank-wide bypass for loan or KYC approval (see
              // TenantScope.isBankWideLoanApprover()/isBankWideKycApprover()
              // — both are Bank-Admin-only paths) — a branch's own manager
              // would otherwise start with ZERO approval authority at their
              // own branch until someone manually re-checked two separate
              // eligibility flags after the fact.
              isManager: true,
              // Grants real, immediate KYC sign-off authority (isKycApprover
              // is a direct action-gate, no secondary table) — the natural
              // default for the person accountable for their own branch.
              isKycApprover: true,
              // Eligibility only — does NOT itself grant approval authority.
              // A Bank Admin still has to explicitly configure this
              // manager's approval ceiling via Branch > Loan Approval Limits
              // before they can act on anything (LoanApprovalLimitsService.
              // create() requires isLoanApprover:true as a precondition,
              // but an empty table still means zero routed authority) — this
              // just removes the redundant, easy-to-forget flag-setting step,
              // it doesn't silently hand out an unconfigured approval ceiling.
              isLoanApprover: true,
              // Eligible to be named a voucher / ledger adjustment approver too.
              isVoucherApprover: true,
              isAdjustmentApprover: true,
              preferences: { language: dto.managerUser.language ?? 'en' },
            },
            user,
            { skipReportsToCheck: true },
          );
          const newManager = managerResult?.data ?? managerResult;
          saved.managerId = newManager.id;
          saved.managerName = [newManager.firstName, newManager.middleName, newManager.lastName].filter(Boolean).join(' ');
          await this.branchRepo.save(saved);
        } catch (managerError) {
          await this.branchSubscriptionService.deleteForBranch(saved.id).catch(() => {});
          await this.branchRepo.delete({ id: saved.id });
          this.logger.error(
            `[BRANCH_PROVISION_ROLLED_BACK] branch ${saved.id} (${saved.name}): ${getErrorMessage(managerError)}`,
          );
          if (managerError instanceof HttpException) throw managerError;
          throw new CodedInternalServerErrorException(
            'BRANCHES.MANAGER_PROVISION_FAILED',
            'Failed to fully onboard this branch — no partial record was left behind.',
          );
        }
      }

      // 🚀 7c. AUTO-ACTIVATE — re-validates and, if clear, applies this
      // branch's own deploy checklist right away (see getDeployChecklist()/
      // deploy()) so the common case — a manager was just provisioned above,
      // and BANK_ONLY billing needs nothing else — goes live immediately,
      // preserving onboarding's original zero-friction feel. A branch
      // created without a manager (or still owing its BANK_AND_BRANCH
      // deposit) simply stays in this not-yet-activated state until an
      // admin completes its checklist and deploys it explicitly.
      const deployResult = await this.deploy(bank.id, saved.id, user);
      const activated = !!deployResult.data.activated;
      const finalBranch = (await this.findOne(bank.id, saved.id, user)).data;

      this.logger.log(
        `[BRANCH_CREATED] Auto-Generated Code ${saved.branchCode} linked to Bank: ${bank.name}`,
      );

      return {
        success: true,
        ...codedMessage(
          activated ? 'BRANCHES.ONBOARDED' : 'BRANCHES.ONBOARDED_ACTIVATION_PENDING',
          activated
            ? `Branch '${saved.name}' onboarded successfully with code ${saved.branchCode}.`
            : `Branch '${saved.name}' onboarded successfully with code ${saved.branchCode}. It will become operational once its deploy checklist (staffing${requiresBranchPlan ? '/subscription deposit' : ''}) is complete and it is deployed.`,
          { name: saved.name, branchCode: saved.branchCode },
        ),
        data: finalBranch,
      };
    } catch (error: any) {
      if (error instanceof HttpException) throw error;

      if (error.code === '23505') {
        throw new CodedConflictException(
          'BRANCHES.DUPLICATE_KEY',
          parseDuplicateKeyMessage(
            error,
            {
              slug: 'Branch Name',
              ifsc: 'IFSC Code',
              branchCode: 'Branch Code',
            },
            'Identity Conflict: A branch with this Name, IFSC or Branch Code already exists.',
          ),
        );
      }

      this.logger.error(`[BRANCH_CREATE_ERROR]: ${getErrorMessage(error)}`);
      throw new CodedInternalServerErrorException(
        'BRANCHES.CREATE_FAILED',
        'Critical technical error during branch creation.',
      );
    }
  }

  /**
   * 🔍 FIND ONE: Database-Level Tenant Isolation
   */
  async findOne(bankId: string, identifier: string, user: UserEntity) {
    try {
      // 1. 🔒 IAM SECURITY: Verify authorization for this bankId
      this.assertBankAccessLogged(
        user,
        bankId,
        'branches for this institution',
        'BranchesService.findOne',
      );

      const isUuid =
        /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(
          identifier,
        );

      // 2. 🚀 FAST FETCH: Enforce bankId directly in the SQL query
      const branch = await this.branchRepo.findOne({
        where: isUuid
          ? { id: identifier, bankId }
          : { slug: identifier.toLowerCase().trim(), bankId },
        relations: [
          'creator',
          'creator.role',
          'updater',
          'updater.role',
          'parentBranch',
        ],
      });

      if (!branch) {
        throw new CodedNotFoundException('BRANCHES.LOOKUP_FAILED', 'Branch lookup failed or access restricted.');
      }

      return { success: true, data: branch };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`[BRANCH_VIEW_ERROR]: ${getErrorMessage(error)}`);
      throw new CodedInternalServerErrorException(
        'BRANCHES.FETCH_FAILED',
        'An error occurred while retrieving branch details.',
      );
    }
  }
  /**
   * Identity-only lookup of a branch's own original manager — the
   * branch-tier counterpart to BanksService.getPrimaryAdmin(). Exists for a
   * PLATFORM-tier caller specifically: a bank's own users (Bank Admin
   * included) already see their own branch's manager through ordinary
   * TenantScope.assertBranchAccess() (bank-level users reach any branch in
   * their own bank), so this bypass is only meaningful when the normal
   * channel — a branch-targeted SupportAccessGrant, decided by that same
   * branch's manager-tier staff per SupportAccessService.assertDecider() —
   * is itself undecidable because the manager who'd approve it is the one
   * who's unreachable. Gated by the 'branches':'viewManager' matrix action.
   */
  async getPrimaryManager(bankId: string, branchId: string) {
    const manager = await this.userRepo.findOne({
      where: { bankId, branchId, roleType: UserRole.BRANCH_MANAGER },
      order: { createdAt: 'ASC' },
      select: ['id', 'firstName', 'middleName', 'lastName', 'email', 'username', 'staffId', 'createdAt', 'initialPasswordSet', 'isActive'],
    });
    return { success: true, data: manager };
  }

  /**
   * Re-sends that same primary manager's welcome/setup email — see
   * getPrimaryManager()'s own doc comment for the exact deadlock this
   * exists to break. Delegates to UsersService.resendWelcomeCredentials(),
   * which bypasses the usual support-grant check — this method is what
   * independently establishes "this really is the branch's own manager"
   * before calling it, via the same earliest-BRANCH_MANAGER-for-this-branch
   * lookup as getPrimaryManager().
   */
  async resendPrimaryManagerWelcome(bankId: string, branchId: string, requester: UserEntity) {
    const manager = await this.userRepo.findOne({ where: { bankId, branchId, roleType: UserRole.BRANCH_MANAGER }, order: { createdAt: 'ASC' } });
    if (!manager) {
      throw new CodedNotFoundException('BRANCHES.NO_MANAGER_FOUND', 'No Branch Manager account exists for this branch.');
    }
    await this.usersService.resendWelcomeCredentials(manager.id, requester);
    return { success: true, ...codedMessage('BRANCHES.MANAGER_WELCOME_RESENT', `Welcome email resent to ${manager.email || manager.username}.`, { identifier: manager.email || manager.username }) };
  }

  /**
   * Resets that same primary manager's password — the companion action to
   * resendPrimaryManagerWelcome() for a manager who DID complete initial
   * setup but is now locked out/forgot their password.
   */
  async resetPrimaryManagerPassword(bankId: string, branchId: string, requester: UserEntity) {
    const manager = await this.userRepo.findOne({ where: { bankId, branchId, roleType: UserRole.BRANCH_MANAGER }, order: { createdAt: 'ASC' } });
    if (!manager) {
      throw new CodedNotFoundException('BRANCHES.NO_MANAGER_FOUND', 'No Branch Manager account exists for this branch.');
    }
    const { delivered, sentTo } = await this.usersService.resetPasswordBypassingGrant(manager.id, requester);
    return {
      success: true,
      ...codedMessage(
        delivered ? 'BRANCHES.MANAGER_PASSWORD_RESET_EMAILED' : 'BRANCHES.MANAGER_PASSWORD_RESET_UNCONFIRMED',
        delivered
          ? `A new temporary password was emailed to ${sentTo}.`
          : `Password reset, but email delivery could not be confirmed — see System Logs.`,
        { sentTo: sentTo ?? '' },
      ),
    };
  }

  /**
   * 📊 FIND ALL BY BANK (With Advanced Multi-Column Search)
   */
  async findAllByBank(
    bankId: string,
    user: UserEntity,
    query: {
      limit: number;
      offset: number;
      search?: string;
      isActive?: boolean;
      /** ACTIVE | SUSPENDED | PENDING (not yet deployed); wins over isActive. */
      state?: string;
    },
  ) {
    try {
      // 1. SECURITY: Cross-Tenant Validation
      this.assertBankAccessLogged(
        user,
        bankId,
        'branches for another institution',
        'BranchesService.findAllByBank',
      );

      // 🛡️ 1b. A branch-tier caller (L3/L4) never sees "every branch in the
      // bank" — only their own. Without this, a Branch Manager/Staff member
      // could browse the full branch directory (names, IFSC/MICR/SWIFT
      // codes, addresses) of every other branch in the same bank.
      const branchScopeId = TenantScope.resolveBranchScope(user);
      const branchFilter = branchScopeId ? { id: branchScopeId } : {};

      // 2. 🚀 BUILD SEARCH CRITERIA
      const activeFilter: Record<string, unknown> =
        query.state === 'ACTIVE' ? { isActive: true, activatedAt: Not(IsNull()) }
        : query.state === 'SUSPENDED' ? { isActive: false, activatedAt: Not(IsNull()) }
        : query.state === 'PENDING' ? { activatedAt: IsNull() }
        : query.isActive !== undefined ? { isActive: query.isActive } : {};
      let whereClause: any = { bankId: bankId, ...branchFilter, ...activeFilter }; // Default: just get all branches for this bank

      if (query.search) {
        const searchTerm = `%${query.search.trim()}%`;

        // 🚀 UPDATED: Added village, micrCode, and swiftCode to the global search
        whereClause = [
          { bankId: bankId, ...branchFilter, name: ILike(searchTerm), ...activeFilter },
          { bankId: bankId, ...branchFilter, branchCode: ILike(searchTerm), ...activeFilter },
          { bankId: bankId, ...branchFilter, ifsc: ILike(searchTerm), ...activeFilter },
          { bankId: bankId, ...branchFilter, micrCode: ILike(searchTerm), ...activeFilter }, // 👈 NEW
          { bankId: bankId, ...branchFilter, swiftCode: ILike(searchTerm), ...activeFilter }, // 👈 NEW
          { bankId: bankId, ...branchFilter, city: ILike(searchTerm), ...activeFilter },
          { bankId: bankId, ...branchFilter, state: ILike(searchTerm), ...activeFilter },
          { bankId: bankId, ...branchFilter, village: ILike(searchTerm), ...activeFilter }, // 👈 NEW
        ];
      }

      // 3. FETCH DATA
      const [branches, total] = await this.branchRepo.findAndCount({
        where: whereClause,
        take: query.limit,
        skip: query.offset,
        // Newest-first, matching every other primary record list app-wide
        // (Banks, Users, Customers, Transactions, etc. all order by
        // createdAt DESC) — alphabetical sort buried freshly-onboarded
        // branches wherever their name happened to land lexicographically.
        order: { createdAt: 'DESC' },
      });

      return {
        success: true,
        ...codedMessage('BRANCHES.LIST_RETRIEVED', 'Successfully retrieved branches.'),
        total,
        data: branches,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`[BRANCH_LIST_ERROR]: ${getErrorMessage(error)}`);
      throw new CodedInternalServerErrorException('BRANCHES.LIST_LOAD_FAILED', 'Could not load branches.');
    }
  }

  /**
   * 🌐 FIND ALL (GLOBAL) — no bankId in the path. Platform sees every bank's
   * branches (optionally narrowed with `bankIdFilter`), a Bank Admin sees
   * their own bank's branches across the whole bank. Branch-scoped callers
   * never reach this method — the global controller refuses them up front
   * via TenantScope.assertBankOrPlatformStaff(), same guard the Customers/
   * Accounting/Loans global views already use.
   */
  async findAllGlobal(
    user: UserEntity,
    query: {
      limit: number;
      offset: number;
      search?: string;
      bankIdFilter?: string;
      isActive?: boolean;
      /** ACTIVE | SUSPENDED | PENDING (not yet deployed); wins over isActive. */
      state?: string;
    },
  ) {
    try {
      const qb = this.branchRepo
        .createQueryBuilder('branch')
        .leftJoin('branch.bank', 'bank')
        .addSelect(['bank.id', 'bank.name']);

      if (!TenantScope.isPlatformUser(user)) {
        qb.andWhere('branch.bankId = :bankId', { bankId: user.bankId });
      } else if (query.bankIdFilter) {
        qb.andWhere('branch.bankId = :bankId', { bankId: query.bankIdFilter });
      }

      if (query.search) {
        const s = `%${query.search.trim()}%`;
        qb.andWhere(
          '(branch.name ILIKE :s OR branch.branchCode ILIKE :s OR branch.ifsc ILIKE :s OR branch.city ILIKE :s OR branch.state ILIKE :s)',
          { s },
        );
      }

      if (query.state === 'ACTIVE') qb.andWhere('branch.isActive = true AND branch.activatedAt IS NOT NULL');
      else if (query.state === 'SUSPENDED') qb.andWhere('branch.isActive = false AND branch.activatedAt IS NOT NULL');
      else if (query.state === 'PENDING') qb.andWhere('branch.activatedAt IS NULL');
      else if (query.isActive !== undefined) {
        qb.andWhere('branch.isActive = :isActive', {
          isActive: query.isActive,
        });
      }

      const [branches, total] = await qb
        .orderBy('branch.createdAt', 'DESC')
        .take(query.limit)
        .skip(query.offset)
        .getManyAndCount();

      return { success: true, total, data: branches };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        `[BRANCH_GLOBAL_LIST_ERROR]: ${getErrorMessage(error)}`,
      );
      throw new CodedInternalServerErrorException('BRANCHES.LIST_LOAD_FAILED', 'Could not load branches.');
    }
  }

  /**
   * 📝 UPDATE: Smart Immutability Check
   */
  async update(bankId: string, branchId: string, dto: any, user: UserEntity) {
    const result = await this.findOne(bankId, branchId, user);
    const branch = result.data;

    // 🛡️ SUGGESTED-VALUES GUARD — passing what this branch already holds, so a
    // type the platform has since retired cannot make an existing branch
    // uneditable for someone correcting an unrelated field.
    await this.referenceValues.assertValid(
      ReferenceListKey.BRANCH_TYPE, dto.branchType,
      { currentValue: branch.branchType, field: 'branchType' },
    );

    // 🛡️ EDIT-LOCK GUARD: someone else has this branch's profile open for
    // editing right now.
    await this.recordLockService.checkLock(
      'branches',
      branchId,
      user,
      branch.name,
    );

    // 🛡️ REFINED IMMUTABILITY CHECK — only bankId/ifsc actually need a
    // runtime compare here. slug and branchCode are never client-settable
    // at all (neither exists on CreateBranchDto/UpdateBranchDto — slug is
    // always server-generated in create() above, branchCode always comes
    // from NumberRangeService), so a request touching either is already
    // rejected at the DTO-validation layer (forbidNonWhitelisted) before
    // this method ever runs — listing them here would be misleading, not
    // extra protection.
    // The branch's own id/code and its bank are the only fixed keys; the IFSC
    // is the branch's to correct, checked the same way onboarding checks it.
    if (dto.ifsc !== undefined) {
      const rawIfsc = dto.ifsc ? String(dto.ifsc).toUpperCase().trim() : null;
      dto.ifsc = rawIfsc || null;
      if (rawIfsc && rawIfsc !== (branch.ifsc ?? '').toUpperCase()) {
        const bank = await this.branchRepo.manager.findOne(BankEntity, { where: { id: bankId }, select: ['id', 'ifscPrefix'] });
        const bankPrefix = bank?.ifscPrefix?.toUpperCase();
        if (bankPrefix && rawIfsc.substring(0, 4) !== bankPrefix) {
          throw new CodedBadRequestException(
            'BRANCHES.IFSC_PREFIX_MISMATCH',
            `IFSC Prefix Mismatch: Must start with ${bankPrefix}.`,
            { bankPrefix },
          );
        }
        const clash = await this.branchRepo
          .createQueryBuilder('b')
          .select('b.id')
          .where('UPPER(b.ifsc) = :v', { v: rawIfsc })
          .andWhere('b.id <> :id', { id: branchId })
          .getOne();
        if (clash) {
          throw new CodedConflictException(
            'BRANCHES.DUPLICATE_IFSC',
            `IFSC '${rawIfsc}' is already used by another branch.`,
            { value: rawIfsc },
          );
        }
      }
    }

    const immutableFields = ['bankId'];
    const illegal = immutableFields.filter((field) => {
      const newValue = dto[field];
      if (newValue === undefined) return false;
      return (
        String(newValue).trim().toLowerCase() !==
        String((branch as any)[field] || '')
          .trim()
          .toLowerCase()
      );
    });

    if (illegal.length > 0) {
      // 400s aren't in the global exception filter's NOTEWORTHY_4XX set
      // either — same reasoning as the tenant-bypass log above.
      this.systemLogging
        .logError({
          severity: 'WARNING',
          category: 'BUSINESS_LOGIC',
          message: `Attempt to change immutable branch field(s): ${illegal.join(', ')}.`,
          operation: 'BranchesService.update',
          bankId,
          userId: user.id,
          statusCode: 400,
          context: { branchId, fields: illegal },
        })
        .catch(() => {});
      throw new CodedBadRequestException(
        'BRANCHES.IMMUTABLE_FIELDS',
        `Security Violation: Core identifiers (${illegal.join(', ')}) are immutable.`,
        { fields: illegal.join(', ') },
      );
    }

    // 🛡️ PARENT BRANCH VALIDATION — same checks as create(), plus guards
    // that only matter once a branch already exists: it can't report to
    // itself, and re-parenting can't create a cycle in the org chart.
    if (
      dto.parentBranchId !== undefined &&
      dto.parentBranchId !== branch.parentBranchId
    ) {
      if (dto.parentBranchId) {
        if (dto.parentBranchId === branchId) {
          throw new CodedBadRequestException('BRANCHES.CANNOT_REPORT_TO_SELF', 'A branch cannot report to itself.');
        }
        const parent = await this.branchRepo.findOne({
          where: { id: dto.parentBranchId },
        });
        if (!parent) {
          throw new CodedNotFoundException(
            'BRANCHES.PARENT_BRANCH_NOT_FOUND',
            'The selected parent branch was not found.',
          );
        }
        if (parent.bankId !== bankId) {
          throw new CodedBadRequestException(
            'BRANCHES.PARENT_BRANCH_DIFFERENT_BANK',
            'Parent branch must belong to the same bank.',
          );
        }
        if (!parent.isActive) {
          throw new CodedBadRequestException(
            'BRANCHES.PARENT_BRANCH_SUSPENDED',
            `Parent branch '${parent.name}' is suspended and cannot be used in the reporting hierarchy.`,
            { name: parent.name },
          );
        }
        // Walk the proposed parent's own chain upward — if this branch
        // shows up, re-parenting here would create a cycle. Check for a
        // match on this branch BEFORE the "already visited" guard, or a
        // cycle landing back on branchId itself would silently break out
        // instead of being rejected.
        let cursor: string | null = parent.parentBranchId;
        const seen = new Set<string>();
        while (cursor) {
          if (cursor === branchId) {
            throw new CodedBadRequestException(
              'BRANCHES.CIRCULAR_REPORTING_CHAIN',
              'This would create a circular reporting chain.',
            );
          }
          if (seen.has(cursor)) break; // already-corrupt chain elsewhere; don't loop forever
          seen.add(cursor);
          const next: BranchEntity | null = await this.branchRepo.findOne({
            where: { id: cursor },
          });
          cursor = next?.parentBranchId ?? null;
        }
      }
    }

    const {
      id: _id,
      creator: _creator,
      createdAt: _createdAt,
      updatedBy: _updatedBy,
      updatedAt: _updatedAt,
      // isActive/activatedAt are walled off from the generic profile-update
      // endpoint — the ONLY legitimate paths to change them are
      // updateStatus() (guarded against bypassing an un-cleared activation
      // gate) and deploy() (the sole path allowed to set activatedAt at
      // all). Without stripping these here, CreateBranchDto's optional
      // `isActive` field (inherited onto UpdateBranchDto via PartialType)
      // would let this same PATCH silently flip a still-DRAFT branch
      // active, skipping the subscription-deposit gate entirely.
      isActive: _isActive,
      activatedAt: _activatedAt,
      ...safeDto
    } = dto;

    // Snapshot only the fields actually submitted, before merge() overwrites
    // them — feeds the change-history record below.
    const trackedFields = Object.keys(safeDto).filter((f) => (safeDto as any)[f] !== undefined);
    const beforeSnapshot: Record<string, unknown> = {};
    for (const field of trackedFields) beforeSnapshot[field] = (branch as any)[field];

    const updated = this.branchRepo.merge(branch, {
      ...safeDto,
      localizedNames:
        safeDto.localizedNames === undefined
          ? branch.localizedNames
          : sanitizeLocalizedNames(safeDto.localizedNames, BRANCH_LOCALIZABLE_NAME_FIELDS),
      updatedBy: user.id,
      updatedAt: new Date(),
    });

    // findOne() above eager-loads the `parentBranch` relation object — if
    // still attached, TypeORM derives the parentBranchId FK from it on save
    // and silently overrides a `parentBranchId` scalar change (e.g. setting
    // it to null does nothing, since the stale relation object still points
    // at the old parent). Drop it so the scalar column change actually persists.
    delete (updated as any).parentBranch;
    // Same issue for `updater` — the stale relation object (still pointing
    // at whoever updated it before this call) would otherwise win over the
    // updatedBy scalar set above and silently persist the WRONG updater.
    delete (updated as any).updater;

    try {
      const saved = await this.branchRepo.save(updated);
      // Same relation-vs-scalar staleness as parentBranch above, but for
      // `updater` — save() persists the updatedBy column, not the relation
      // object still pointing at whoever updated it before this call.
      saved.updater = user;
      this.logger.log(
        `[BRANCH_UPDATE] Branch '${saved.name}' updated by ${user.email}`,
      );
      await this.recordLockService.release('branches', branchId, user);

      await this.changeLogService.record({
        resource: 'branch',
        entityId: branchId,
        before: beforeSnapshot,
        after: safeDto as Record<string, unknown>,
        trackedFields,
        bankId,
        branchId,
        userId: user.id,
      });

      return {
        success: true,
        ...codedMessage('BRANCHES.UPDATED', `Branch updated successfully.`),
        data: saved,
      };
    } catch (error) {
      if ((error as { code?: string })?.code === '23505') {
        throw new CodedConflictException(
          'BRANCHES.DUPLICATE_KEY',
          parseDuplicateKeyMessage(error, { slug: 'Branch Name', ifsc: 'IFSC Code', branchCode: 'Branch Code' },
            'Identity Conflict: A branch with this Name, IFSC or Branch Code already exists.'),
        );
      }
      this.logger.error(`[BRANCH_UPDATE_ERROR]: ${getErrorMessage(error)}`);
      throw new CodedInternalServerErrorException('BRANCHES.UPDATE_FAILED', 'Failed to save branch updates.');
    }
  }

  /**
   * 🛑 UPDATE STATUS: Boolean Toggle — a general suspend/resume switch,
   * always available for TURNING OFF (isActive: false) regardless of
   * activation history. Turning ON is only allowed here for a branch that
   * has ALREADY cleared its own deploy checklist at least once
   * (branch.activatedAt is set) — this is the manual resume-after-suspend
   * path, not a way to skip the gate on a still-DRAFT branch. A branch's
   * FIRST-ever activation only happens through deploy() below, which
   * re-validates the checklist and is the sole path allowed to set
   * activatedAt.
   */
  async updateStatus(
    bankId: string,
    branchId: string,
    isActive: boolean,
    user: UserEntity,
    reason: { reasonCode?: string; note?: string } = {},
  ) {
    // Suspending a branch always says why (closed, merged, temporary, …).
    if (!isActive) this.lifecycle.assertReason('BRANCH_SUSPENDED', reason.reasonCode, reason.note);
    const result = await this.findOne(bankId, branchId, user);
    const branch = result.data;

    if (isActive && !branch.activatedAt) {
      throw new CodedBadRequestException(
        'BRANCHES.NOT_YET_ACTIVATED',
        `'${branch.name}' has never been activated — complete its deploy checklist (staffing, plus a subscription deposit if this bank bills per-branch) and deploy it first, rather than toggling status directly.`,
        { name: branch.name },
      );
    }

    const wasActive = branch.isActive;
    branch.isActive = isActive;
    branch.updatedBy = user.id;
    branch.updatedAt = new Date();
    branch.updater = user; // keep the relation object in sync with the FK just above

    const saved = await this.branchRepo.save(branch);

    await this.changeLogService.record({
      resource: 'branch',
      entityId: branchId,
      before: { isActive: wasActive },
      after: { isActive },
      trackedFields: ['isActive'],
      bankId,
      branchId,
      userId: user.id,
    });

    this.logger.warn(
      `[BRANCH_STATUS] ${saved.ifsc} set to ${isActive} by ${user.email}`,
    );
    if (wasActive !== isActive) {
      await this.lifecycle.record({
        bankId, branchId,
        action: isActive ? 'BRANCH_REACTIVATED' : 'BRANCH_SUSPENDED',
        reasonCode: isActive ? null : reason.reasonCode,
        note: reason.note,
        actor: user,
      });
    }

    return {
      success: true,
      ...codedMessage('BRANCHES.STATUS_UPDATED', `Branch status updated.`),
      data: { id: saved.id, isActive: saved.isActive },
    };
  }

  /**
   * The branch manager's data entry choice: which script member names are kept
   * in, and whether Google may help convert them.
   *
   * Google is refused unless the bank itself allows it — the society's consent
   * caps every branch's choice, so a branch cannot opt its members' names into
   * a third party on its own. (If the bank later withdraws that consent, the
   * stored ONLINE_GOOGLE simply stops having any effect; see
   * TransliterationService.configFor.)
   */
  async updateDataEntry(
    bankId: string,
    branchId: string,
    dto: UpdateBranchDataEntryDto,
    user: UserEntity,
  ) {
    TenantScope.assertBranchAccess(user, bankId, branchId, 'this branch');
    const { data: branch } = await this.findOne(bankId, branchId, user);

    if (dto.engine === 'ONLINE_GOOGLE') {
      const bank = await this.branchRepo.manager.findOne(BankEntity, {
        where: { id: bankId },
        select: { id: true, transliterationMode: true },
      });
      if (bank?.transliterationMode !== TransliterationMode.ONLINE_GOOGLE) {
        throw new CodedBadRequestException(
          'BRANCHES.ONLINE_TRANSLITERATION_NOT_ALLOWED',
          'Your bank has not allowed member names to be sent to Google. Ask your Bank Admin to allow it on the bank profile first.',
        );
      }
    }

    const before = {
      dataEntryLanguage: branch.dataEntryLanguage,
      transliterationEngine: branch.transliterationEngine,
    };
    branch.dataEntryLanguage = dto.language;
    branch.transliterationEngine = dto.engine;
    branch.updatedBy = user.id;
    branch.updater = user;
    const saved = await this.branchRepo.save(branch);

    await this.changeLogService.record({
      resource: 'branch',
      entityId: branchId,
      before,
      after: {
        dataEntryLanguage: saved.dataEntryLanguage,
        transliterationEngine: saved.transliterationEngine,
      },
      trackedFields: ['dataEntryLanguage', 'transliterationEngine'],
      bankId,
      branchId,
      userId: user.id,
    });

    this.logger.log(
      `[BRANCH_DATA_ENTRY] ${saved.ifsc} set to ${saved.dataEntryLanguage}/${saved.transliterationEngine} by ${user.email}`,
    );

    return {
      success: true,
      ...codedMessage('BRANCHES.DATA_ENTRY_UPDATED', 'Data entry setting saved.'),
      data: {
        id: saved.id,
        dataEntryLanguage: saved.dataEntryLanguage,
        transliterationEngine: saved.transliterationEngine,
      },
    };
  }

  /** This branch's own field-level edit/status-change history, most recent
   * first — see EntityChangeLogEntity's own doc comment. */
  async getChangeLog(
    branchId: string,
    filters: { limit: number; offset: number; dateFrom?: string; dateTo?: string },
  ) {
    return this.changeLogService.list('branch', branchId, filters);
  }

  /**
   * DEPLOY CHECKLIST — the branch-level counterpart to
   * BanksService.getDeployChecklist(). Every branch (regardless of billing
   * mode) needs at least one active staff member — the practical minimum
   * for a branch to be genuinely operational. This is deliberately the
   * ONLY place staffing readiness is checked — the bank's own checklist
   * only counts `isActive: true` branches (its BRANCH item) and does not
   * re-verify staffing itself, since a branch can only ever reach
   * `isActive: true` by clearing this exact check first; that's what makes
   * "a branch only counts once it's genuinely active" hold structurally
   * instead of by convention. Staffing readiness is this branch's own
   * admin's responsibility, resolved once here — not something the
   * platform owner needs to separately re-verify at the bank level.
   * Under BranchBillingMode.BANK_AND_BRANCH the parent bank opted into,
   * this also gates on the branch's own subscription deposit; BANK_ONLY
   * branches only need staffing. Deliberately does NOT require the parent
   * bank to already be deployed (BankDeploymentStatus.ACTIVE): a bank's OWN
   * checklist requires at least one ACTIVE branch to exist, so requiring
   * the bank to be deployed before any branch could activate would create
   * an unbreakable chicken-and-egg deadlock on every bank's very first
   * branch.
   *
   * It DOES, however, require the bank's own non-branch-dependent baseline
   * (PRODUCTS, NUMBER_RANGES, SUBSCRIPTION_DEPOSIT — everything on
   * BanksService.getDeployChecklist() except BRANCH itself) to already be
   * in place, reusing that exact computation rather than re-deriving it.
   * None of those three depend on any branch existing, so this direction
   * of the dependency can never deadlock the way requiring full bank
   * deployment would. This is what makes onboarding a genuine one-way
   * pipeline — configure the bank, THEN staff and deploy its first branch,
   * THEN the bank itself becomes deployable — matching the order the
   * Bank Admin dashboard's setup checklist already walks them through.
   */
  async getDeployChecklist(bankId: string, branchId: string, user: UserEntity) {
    const result = await this.findOne(bankId, branchId, user);
    const branch = result.data;

    const bankResult = await this.bankService.findOne(bankId);
    const billingMode =
      bankResult?.data?.branchBillingMode ?? BranchBillingMode.BANK_ONLY;

    // An already-active branch has nothing left to gate — its activation is
    // permanent (see BranchEntity.activatedAt's own doc comment), so later
    // losing its staff or the bank opting into BANK_AND_BRANCH afterward
    // must never retroactively report it as not-ready.
    if (branch.isActive) {
      return {
        success: true,
        data: {
          billingMode,
          activated: true,
          isActive: true,
          ready: true,
          checklist: [],
        },
      };
    }

    const staffCount = await this.userRepo.count({
      where: { branchId: branch.id, isActive: true },
    });
    const hasStaff = staffCount > 0;
    // This branch's own number series (customers, accounts, loans, ledger).
    const missingRanges = await this.numberSeries.missingForBranch(bankId, branch.id);

    // Bank-level baseline — reuses BanksService.getDeployChecklist() rather
    // than re-deriving product/range/deposit status here, so the two never
    // drift apart. BRANCH is dropped since it's the bank checking for THIS
    // branch's own eventual activation — including it here would be circular.
    const bankChecklistResult = await this.bankService.getDeployChecklist(bankId, user);
    // On branch plans the bank itself has no plan or deposit, so its
    // subscription item says nothing about this branch: the branch's own
    // plan-and-deposit item below replaces it.
    const bankBaselineItems = (bankChecklistResult?.data?.checklist ?? []).filter(
      (item: { key: string; meta?: Record<string, unknown> }) =>
        item.key !== 'BRANCH' && !(item.key === 'SUBSCRIPTION_DEPOSIT' && item.meta?.branchPlans),
    );

    const checklist: { key: string; passed: boolean; meta: Record<string, unknown> }[] = [
      ...bankBaselineItems.map((item: { key: string; passed: boolean; meta: Record<string, unknown> }) => ({
        key: `BANK_${item.key}`,
        passed: item.passed,
        meta: item.meta,
      })),
      { key: 'STAFF', passed: hasStaff, meta: { staffCount } },
      { key: 'NUMBER_RANGES', passed: missingRanges.length === 0, meta: { missingTypes: missingRanges } },
    ];

    if (billingMode === BranchBillingMode.BANK_AND_BRANCH) {
      const depositStatus = await this.branchSubscriptionService.getDepositStatus(
        branch.id,
      );
      const hasDeposit =
        depositStatus.hasSubscription && depositStatus.depositCollected;
      checklist.push({
        key: 'SUBSCRIPTION_DEPOSIT',
        passed: hasDeposit,
        meta: {
          hasSubscription: depositStatus.hasSubscription,
          depositCollected: depositStatus.depositCollected,
        },
      });
    }

    return {
      success: true,
      data: {
        billingMode,
        activated: !!branch.activatedAt,
        isActive: branch.isActive,
        ready: checklist.every((c) => c.passed),
        checklist,
      },
    };
  }

  /**
   * DEPLOY — the ONLY code path allowed to set activatedAt, mirroring
   * BanksService.deploy()'s exact same "only this method may flip the
   * gate" contract. Re-validates the checklist rather than trusting
   * whatever the caller last saw, sets isActive: true (branch is now
   * genuinely operational) and stamps activatedAt (permanent, one-way —
   * see BranchEntity.activatedAt's own doc comment).
   */
  async deploy(bankId: string, branchId: string, user: UserEntity) {
    const checklistResult = await this.getDeployChecklist(
      bankId,
      branchId,
      user,
    );
    const { ready, checklist } = checklistResult.data;

    if (!ready) {
      return {
        success: false,
        ...codedMessage('BRANCHES.NOT_READY_TO_ACTIVATE', 'This branch is not ready to activate yet — resolve the items below first.'),
        data: { activated: false, ready: false, checklist },
      };
    }

    const result = await this.findOne(bankId, branchId, user);
    const branch = result.data;
    branch.isActive = true;
    branch.activatedAt = new Date();
    branch.updatedBy = user.id;
    branch.updatedAt = new Date();
    branch.updater = user;
    const saved = await this.branchRepo.save(branch);

    this.logger.log(
      `[BRANCH_DEPLOYED] '${saved.name}' activated by ${user.email}`,
    );
    await this.lifecycle.record({ bankId, branchId, action: 'BRANCH_DEPLOYED', actor: user });

    return {
      success: true,
      ...codedMessage('BRANCHES.ACTIVATED', `'${saved.name}' is now active.`, { name: saved.name }),
      data: { activated: true, ready: true, checklist },
    };
  }

  /**
   * 🗑️ DELETE BRANCH — a branch is a real regulatory/operational hierarchy
   * node, not a disposable record. Every dependent relationship is checked
   * up front with a specific, actionable message before attempting the
   * delete, rather than letting the DB's FK constraints surface as an
   * opaque 500 (which told the caller nothing about WHAT was blocking it).
   *
   * Soft-delete, matching BanksService.remove() — deletedBy/deletedAt are
   * plain save()'d together (not softRemove(), which issues a targeted
   * UPDATE that only touches deletedAt and silently drops deletedBy). Every
   * existing find()/findOne() call already excludes soft-deleted rows
   * automatically (deletedAt is a real @DeleteDateColumn), so no other
   * query in this service needed to change.
   */
  async delete(bankId: string, branchId: string, user: UserEntity) {
    const result = await this.findOne(bankId, branchId, user);

    const [customerCount, accountCount, staffCount, childBranchCount, loanCount] =
      await Promise.all([
        this.customerRepo.count({ where: { branchId } }),
        this.accountRepo.count({ where: { branchId } }),
        this.userRepo.count({ where: { branchId } }),
        this.branchRepo.count({ where: { parentBranchId: branchId } }),
        this.loanApplicationRepo.count({ where: { branchId } }),
      ]);

    if (customerCount > 0) {
      throw new CodedConflictException(
        'BRANCHES.HAS_CUSTOMERS',
        `Cannot delete this branch — ${customerCount} customer(s) are registered here. Transfer or close them first.`,
        { count: customerCount },
      );
    }
    if (accountCount > 0) {
      throw new CodedConflictException(
        'BRANCHES.HAS_ACCOUNTS',
        `Cannot delete this branch — ${accountCount} account(s) are held here. Transfer or close them first.`,
        { count: accountCount },
      );
    }
    if (staffCount > 0) {
      throw new CodedConflictException(
        'BRANCHES.HAS_STAFF',
        `Cannot delete this branch — ${staffCount} staff member(s) are assigned here. Reassign or deactivate them first.`,
        { count: staffCount },
      );
    }
    if (childBranchCount > 0) {
      throw new CodedConflictException(
        'BRANCHES.HAS_CHILD_BRANCHES',
        `Cannot delete this branch — ${childBranchCount} branch(es) report to it as their parent. Reassign them first.`,
        { count: childBranchCount },
      );
    }
    if (loanCount > 0) {
      throw new CodedConflictException(
        'BRANCHES.HAS_LOANS',
        `Cannot delete this branch — ${loanCount} loan application(s) are on record here. Transfer or close them first.`,
        { count: loanCount },
      );
    }

    try {
      const branch = result.data;
      branch.deletedBy = user.id;
      branch.deletedAt = new Date();
      await this.branchRepo.save(branch);
      this.logger.log(
        `[BRANCH_DELETED] Branch ${branchId} soft-deleted by ${user.email}`,
      );
      return { success: true, ...codedMessage('BRANCHES.DELETED', 'Branch deleted successfully.') };
    } catch (error: any) {
      this.logger.error(`[BRANCH_DELETE_ERROR]: ${getErrorMessage(error)}`);
      throw new CodedInternalServerErrorException('BRANCHES.DELETE_FAILED', 'Failed to delete branch.');
    }
  }
}
