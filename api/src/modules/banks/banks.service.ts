// src/modules/banks/banks.service.ts

import {
  Injectable,
  Logger,
  HttpException,
  Inject,
  forwardRef,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import slugify from 'slugify';

// Entities & Enums
import {
  BankEntity, BankDeploymentStatus, BranchBillingMode, TransliterationMode,
} from './entities/bank.entity';
import { BranchEntity } from '../branches/entities/branch.entity';
import { UserEntity } from '../users/entities/user.entity';
import { AccountProductEntity, ProductCategory } from '../account-products/entities/account-product.entity';
import { AccountType } from '../accounting/entities/account.entity';
import { NumberRangeEntity } from '../number-ranges/entities/number-range.entity';
import { NumberRangeService } from '../number-ranges/number-range.service';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { codedMessage } from '../../common/utils/coded-message.util';
import {
  CodedConflictException,
  CodedNotFoundException,
  CodedInternalServerErrorException,
  CodedBadRequestException,
  CodedForbiddenException,
} from '../../common/utils/coded-exception.util';
import { BankDeployment } from '../../common/utils/bank-deployment.util';
import { BankSubscriptionService } from './bank-subscription.service';
import { BillingCycle } from './entities/bank-subscription.entity';
import { RecordLockService } from '../record-locks/record-lock.service';
import { SystemLoggingService } from '../system-logs/system-logging.service';
import { EntityChangeLogService } from '../../common/services/entity-change-log.service';
import { UsersService } from '../users/users.service';
import { UserRole } from '../access-control/enums/user-role.enum';
import { RoleEntity } from '../access-control/entities/role.entity';

// DTOs
import { OnboardBankDto } from './dto/onboard-bank.dto';
import { UpdateBankDto } from './dto/update-bank.dto';

// Utils
import {
  getErrorMessage,
  parseDuplicateKeyMessage,
} from '../../common/utils/error-handler.util';
import { ReferenceValueService } from '../reference-data/reference-value.service';
import { TenantLifecycleService } from '../tenant-lifecycle/tenant-lifecycle.service';
import { isOnPremise } from '../deployment/deployment.config';
import { ReferenceListKey } from '../reference-data/entities/reference-list-entry.entity';
import {
  sanitizeLocalizedNames,
  BANK_LOCALIZABLE_NAME_FIELDS,
} from '../../common/utils/localized-names.util';

@Injectable()
export class BanksService {
  private readonly logger = new Logger(BanksService.name);

  // Head office's own series only — customers, accounts, loans and ledger
  // numbers belong to each branch and are checked on the branch.
  private readonly BASELINE_NUMBER_RANGE_TYPES = ['BRANCH'];


  constructor(
    @InjectRepository(BankEntity)
    private readonly bankRepo: Repository<BankEntity>,
    @InjectRepository(BranchEntity)
    private readonly branchRepo: Repository<BranchEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @InjectRepository(AccountProductEntity)
    private readonly accountProductRepo: Repository<AccountProductEntity>,
    @InjectRepository(RoleEntity)
    private readonly roleRepo: Repository<RoleEntity>,
    @InjectRepository(NumberRangeEntity)
    private readonly numberRangeRepo: Repository<NumberRangeEntity>,
    private readonly subscriptionService: BankSubscriptionService,
    private readonly recordLockService: RecordLockService,
    private readonly systemLogging: SystemLoggingService,
    private readonly changeLogService: EntityChangeLogService,
    @Inject(forwardRef(() => UsersService))
    private readonly usersService: UsersService,
    @Inject(forwardRef(() => NumberRangeService))
    private readonly numberRangeService: NumberRangeService,
    private readonly referenceValues: ReferenceValueService,
    private readonly lifecycle: TenantLifecycleService,
  ) {}

  /**
   * 🚀 ONBOARD TENANT (Simplified & Streamlined)
   * Creates the Bank with its SaaS plan. Admin assignment happens later.
   */
  // src/modules/banks/banks.service.ts

  /**
   * Checks the onboarding answers against banks and users that already
   * exist, so the window can stop on the step that has the problem instead
   * of failing at the final Submit. Only fields that were filled are checked.
   * Returns every conflict found: [{ field, code, message }].
   */
  async onboardCheck(input: {
    name?: string; registrationNumber?: string; taxIdentifier?: string; ifscPrefix?: string; rbiLicenseNumber?: string;
    swiftCode?: string; panNumber?: string; hqEmail?: string; adminEmail?: string;
  }) {
    const conflicts: { field: string; code: string; message: string; params?: Record<string, unknown> }[] = [];
    const clean = (v?: string) => (typeof v === 'string' && v.trim() ? v.trim() : null);
    const bankHas = async (column: string, value: string, upper = true) => {
      const v = upper ? value.toUpperCase() : value.toLowerCase();
      const fn = upper ? 'UPPER' : 'LOWER';
      const row = await this.bankRepo.createQueryBuilder('b').select(['b.id', 'b.name'])
        .where(`${fn}(TRIM(b.${column})) = :v`, { v }).getOne();
      return row;
    };
    const name = clean(input.name);
    if (name) {
      const hit = await this.bankRepo.createQueryBuilder('b').select(['b.id', 'b.name'])
        .where('LOWER(TRIM(b.name)) = :v', { v: name.toLowerCase() }).getOne();
      if (hit) conflicts.push({ field: 'name', code: 'BANKS.DUPLICATE_NAME', params: { name: hit.name },
        message: `A bank named '${hit.name}' is already on the platform.` });
    }
    const unique: [keyof typeof input, string, string, string][] = [
      ['registrationNumber', 'registrationNumber', 'BANKS.DUPLICATE_CIN', 'This registration number (CIN) is already linked to another bank.'],
      ['taxIdentifier', 'taxIdentifier', 'BANKS.DUPLICATE_TAX_ID', 'This Tax ID (GSTIN) is already linked to another bank.'],
      ['ifscPrefix', 'ifscPrefix', 'BANKS.DUPLICATE_IFSC_PREFIX', 'This IFSC prefix is already used by another bank.'],
      ['rbiLicenseNumber', 'rbiLicenseNumber', 'BANKS.DUPLICATE_RBI_LICENSE', 'This RBI licence number is already linked to another bank.'],
      ['swiftCode', 'swiftCode', 'BANKS.DUPLICATE_SWIFT_CODE', 'This SWIFT code is already used by another bank.'],
      ['panNumber', 'panNumber', 'BANKS.DUPLICATE_PAN', 'This PAN is already linked to another bank.'],
    ];
    for (const [field, column, code, message] of unique) {
      const v = clean(input[field]);
      if (v && (await bankHas(column, v))) conflicts.push({ field, code, message, params: { value: v.toUpperCase() } });
    }
    // A shared head-office email is allowed (groups and test set-ups use one), so it only warns.
    const warnings: typeof conflicts = [];
    const hq = clean(input.hqEmail);
    if (hq && (await bankHas('hqEmail', hq, false)))
      warnings.push({ field: 'hqEmail', code: 'BANKS.SHARED_HQ_EMAIL', message: 'Another bank already uses this head-office email. You can go on if that is intended.' });
    const admin = clean(input.adminEmail);
    if (admin) {
      const taken = await this.userRepo.createQueryBuilder('u').select(['u.id'])
        .where('LOWER(u.email) = :e', { e: admin.toLowerCase() }).withDeleted().getOne();
      if (taken) conflicts.push({ field: 'adminEmail', code: 'USERS.EMAIL_EXISTS', message: 'A user with this email already exists.' });
    }
    return { success: true, data: { ok: conflicts.length === 0, conflicts, warnings } };
  }

  /** Counts for the Banks page's summary cards (whole platform, not the page). */
  async listCounts() {
    const [row] = await this.bankRepo.query(`
      SELECT COUNT(*)::int AS "all",
             COUNT(*) FILTER (WHERE "isActive")::int AS active,
             COUNT(*) FILTER (WHERE NOT "isActive")::int AS suspended,
             COUNT(*) FILTER (WHERE "deploymentStatus" = 'DRAFT')::int AS draft,
             COUNT(*) FILTER (WHERE "hostingModel" = 'ON_PREMISE')::int AS "onPremise"
        FROM banks WHERE deleted_at IS NULL`);
    return { success: true, data: row };
  }

  async onboardTenant(dto: OnboardBankDto, requester: UserEntity) {
    // 🛡️ SUGGESTED-VALUES GUARD — see update() above.
    await this.referenceValues.assertValid(
      ReferenceListKey.BANK_CATEGORY,
      (dto as { bankCategory?: string }).bankCategory,
      { field: 'bankCategory' },
    );

    // Same checks the window runs step by step; refuse before creating anything.
    const pre = (await this.onboardCheck({
      name: dto.name, registrationNumber: dto.registrationNumber, taxIdentifier: dto.taxIdentifier, ifscPrefix: dto.ifscPrefix,
      rbiLicenseNumber: dto.rbiLicenseNumber, swiftCode: dto.swiftCode, panNumber: dto.panNumber,
      hqEmail: (dto as { hqEmail?: string }).hqEmail, adminEmail: dto.adminUser?.email,
    })).data;
    if (!pre.ok) {
      const c = pre.conflicts[0];
      throw new CodedConflictException(c.code, c.message, { ...(c.params ?? {}), field: c.field });
    }

    try {
      // 1. Normalize Inputs — IFSC Prefix and Tax ID (GSTIN) are both
      // optional: many cooperative banks/credit societies aren't NEFT/RTGS
      // participants (no IFSC) and/or fall below the GST registration
      // threshold (no GSTIN), and shouldn't be blocked from onboarding for it.
      const normalizedTaxId = dto.taxIdentifier
        ? dto.taxIdentifier.trim().toUpperCase()
        : null;
      const normalizedIfsc = dto.ifscPrefix
        ? dto.ifscPrefix.trim().toUpperCase()
        : null;
      const normalizedRbiLicense = dto.rbiLicenseNumber
        ? dto.rbiLicenseNumber.trim().toUpperCase()
        : null;
      const normalizedSwift = dto.swiftCode
        ? dto.swiftCode.trim().toUpperCase()
        : null;
      const normalizedPan = dto.panNumber
        ? dto.panNumber.trim().toUpperCase()
        : null;

      // 🛡️ HACKER-FREE SLUG: Append TaxID slice to allow duplicate bank names
      // while keeping URLs unique; fall back to a short random suffix when
      // there's no Tax ID to slice from.
      const baseSlug = slugify(dto.name, {
        lower: true,
        strict: true,
        trim: true,
      });
      const slugSuffix = normalizedTaxId
        ? normalizedTaxId.slice(-4)
        : Math.random().toString(36).slice(2, 6);
      const bankSlug = `${baseSlug}-${slugSuffix}`;

      // 2. SURGICAL DUPLICATE CHECK (Check individual regulatory unique fields)
      // — only ever check a field that was actually provided; two banks that
      // both omit their Tax ID (or IFSC Prefix) must never collide with each
      // other just because they share a null value.
      const dupeConditions: any[] = [{ slug: bankSlug }];
      if (normalizedTaxId)
        dupeConditions.push({ taxIdentifier: normalizedTaxId });
      if (normalizedIfsc) dupeConditions.push({ ifscPrefix: normalizedIfsc });
      if (normalizedRbiLicense)
        dupeConditions.push({ rbiLicenseNumber: normalizedRbiLicense });
      if (normalizedSwift) dupeConditions.push({ swiftCode: normalizedSwift });
      if (normalizedPan) dupeConditions.push({ panNumber: normalizedPan });

      const existing = await this.bankRepo.findOne({ where: dupeConditions });

      if (existing) {
        // 🕵️ Pinpoint exactly which unique constraint was violated
        if (normalizedTaxId && existing.taxIdentifier === normalizedTaxId) {
          throw new CodedConflictException(
            'BANKS.DUPLICATE_TAX_ID',
            `Tax ID (GSTIN) '${normalizedTaxId}' is already linked to another institution.`,
            { value: normalizedTaxId },
          );
        } else if (normalizedIfsc && existing.ifscPrefix === normalizedIfsc) {
          throw new CodedConflictException(
            'BANKS.DUPLICATE_IFSC_PREFIX',
            `IFSC Prefix '${normalizedIfsc}' is already in use by another bank.`,
            { value: normalizedIfsc },
          );
        } else if (
          normalizedRbiLicense &&
          existing.rbiLicenseNumber === normalizedRbiLicense
        ) {
          throw new CodedConflictException(
            'BANKS.DUPLICATE_RBI_LICENSE',
            `RBI License Number '${normalizedRbiLicense}' is already linked to another institution.`,
            { value: normalizedRbiLicense },
          );
        } else if (normalizedSwift && existing.swiftCode === normalizedSwift) {
          throw new CodedConflictException(
            'BANKS.DUPLICATE_SWIFT_CODE',
            `SWIFT Code '${normalizedSwift}' is already in use by another bank.`,
            { value: normalizedSwift },
          );
        } else if (normalizedPan && existing.panNumber === normalizedPan) {
          throw new CodedConflictException(
            'BANKS.DUPLICATE_PAN',
            `PAN '${normalizedPan}' is already linked to another institution.`,
            { value: normalizedPan },
          );
        }
        throw new CodedConflictException(
          'BANKS.DUPLICATE_PROFILE',
          `Bank name '${dto.name}' is already registered with a similar profile.`,
          { name: dto.name },
        );
      }

      // 3. CREATE ENTITY
      // New tenants always start in DRAFT — blocked from real banking
      // activity (see BankDeployment.assertDeployed()) until an admin runs
      // the deploy checklist (branches/staff/products/number ranges) via
      // POST /banks/:id/deploy.
      // planId/billingCycle/promoCode are billing fields for
      // BankSubscriptionEntity, not columns on BankEntity itself —
      // destructured out here so they're never accidentally spread onto the
      // bank row.
      const { planId, billingCycle, promoCode, localizedNames, hostingModel: requestedHosting, ...bankFields } = dto;
      // An office server only ever holds its own bank; on our cloud the
      // platform picks (docs/on-premise.md, section 1).
      const hostingModel = isOnPremise() ? 'ON_PREMISE' : (requestedHosting ?? 'CLOUD');
      // On our cloud, an office-server bank is a customer record only.
      const recordOnly = !isOnPremise() && hostingModel === 'ON_PREMISE';
      // Plans are per branch (docs/plans.md): the bank itself has none and
      // pays nothing; each branch picks its plan when it is onboarded.
      const bank = this.bankRepo.create({
        ...bankFields,
        hostingModel,
        // An office server runs on its licence: no plans there.
        branchBillingMode: hostingModel === 'CLOUD' ? BranchBillingMode.BANK_AND_BRANCH : BranchBillingMode.BANK_ONLY,
        slug: bankSlug,
        taxIdentifier: normalizedTaxId,
        ifscPrefix: normalizedIfsc,
        rbiLicenseNumber: normalizedRbiLicense,
        swiftCode: normalizedSwift,
        panNumber: normalizedPan,
        baseCurrency: dto.baseCurrency
          ? dto.baseCurrency.trim().toUpperCase()
          : 'INR',
        localizedNames: sanitizeLocalizedNames(localizedNames, BANK_LOCALIZABLE_NAME_FIELDS),
        isActive: true,
        deploymentStatus: BankDeploymentStatus.DRAFT,
        createdBy: requester.id,
        updatedBy: requester.id,
      });

      const savedBank = await this.bankRepo.save(bank);

      // 3b. AUTO-PROVISION BASELINE NUMBER RANGES — closes the
      // NUMBER_RANGES deploy-checklist item automatically for every new
      // bank; NumberRangeService.bootstrapDefaults() already exists,
      // already idempotent, and was previously only reachable via a manual
      // admin action (POST /number-ranges/bootstrap) — every prior bank had
      // to have someone remember to click it. Never-fails-onboarding: a
      // number-range hiccup here shouldn't block the whole bank from being
      // created, since the admin can always bootstrap manually afterward
      // via that same endpoint.
      try {
        await this.numberRangeService.bootstrapDefaults(savedBank.id, requester);
      } catch (rangeError) {
        this.logger.error(
          `[NUMBER_RANGE_BOOTSTRAP_FAILED] bank ${savedBank.id}: ${getErrorMessage(rangeError)}`,
        );
      }

      // 4 & 5. PROVISION BILLING + THE FIRST BANK ADMIN — both wrapped in
      // one compensating-rollback block. A bank with no subscription, or a
      // bank with a subscription but zero users, is not a recoverable
      // partial state the way an unstaffed branch is (BranchesService.
      // create()'s own manager-provisioning step): Platform Owner has no
      // standing access to create MORE users at a bank (see
      // PLATFORM_RESTRICTED_RESOURCES), so a bank left without its first
      // admin can never be reached by anyone again short of a raw DB fix.
      // Failing this whole block therefore hard-deletes the bank (and its
      // subscription, if that half already succeeded) rather than leaving
      // a silent orphan — mirrors BranchesService.create()'s own
      // subscription-step rollback pattern exactly, just covering two
      // steps instead of one since both are equally unrecoverable here.
      let subscription: Awaited<ReturnType<BankSubscriptionService['createForBank']>>;
      let adminResult: Awaited<ReturnType<UsersService['createUser']>>;
      try {
        // See BankSubscriptionEntity for why this is a snapshot rather than
        // a live reference to the catalog, and BankSubscriptionService.
        // calculateCharge() for how the resulting charge is derived from
        // usage.
        // Office servers pay by licence/AMC, not a monthly plan: a plan is
        // optional there, and nothing is ever billed for a bank that is
        // never deployed on this cloud.
        // No bank-level plan any more: branches carry the plans.
        void planId; void billingCycle; void promoCode;
        subscription = null as any;

        // Branches/users/roles/number-ranges are walled off from Platform
        // Owner's standing access the same way customers/loans/accounting
        // already are, so this atomic call — routed through the same
        // UsersService.createUser() every other onboarding path uses, just
        // invoked internally rather than through the guarded /users/onboard
        // route — is the ONE moment Platform Owner ever touches a specific
        // bank's user record. Everything after (first branch, further
        // staff, roles, number ranges, the deploy checklist itself) is this
        // admin's own job once they log in. `skipPlatformGrantCheck` and
        // `skipReportsToCheck` both exist solely for this bootstrap call:
        // there is no support-access grant to hold yet (the grant mechanism
        // itself requires an existing bank to target), and there is no one
        // at this brand-new bank yet for its first admin to report to.
        adminResult = await this.usersService.createUser(
          {
            firstName: dto.adminUser.firstName,
            middleName: dto.adminUser.middleName,
            lastName: dto.adminUser.lastName,
            email: dto.adminUser.email,
            phoneNumber: dto.adminUser.phoneNumber,
            password: dto.adminUser.password,
            bankId: savedBank.id,
            branchId: null,
            roleType: UserRole.BANK_ADMIN,
            // A bank's own admin must be pickable as "Reports To" for the
            // branch managers they'll go on to onboard underneath them —
            // isManager is a narrow eligibility flag for that picker only
            // (see UserEntity.isManager's doc comment), separate from and
            // unrelated to the role-level `hierarchy.managerTier` flag that
            // already correctly gives BANK_ADMIN its L2 hierarchy level.
            // Left false here, a fresh Bank Admin could never be selected
            // as anyone's manager — a real, previously-unfixed gap.
            isManager: true,
            preferences: { language: dto.adminUser.language ?? 'en' },
          },
          requester,
          // Record-only office-server customer: keep the admin as the
          // contact, but with no cloud login and no welcome email.
          { skipPlatformGrantCheck: true, skipReportsToCheck: true, contactOnly: recordOnly },
        );
      } catch (provisionError) {
        await this.subscriptionService.deleteForBank(savedBank.id).catch(() => {});
        await this.bankRepo.delete({ id: savedBank.id });
        this.logger.error(
          `[BANK_PROVISION_ROLLED_BACK] bank ${savedBank.id} (${savedBank.name}): ${getErrorMessage(provisionError)}`,
        );
        if (provisionError instanceof HttpException) throw provisionError;
        throw new CodedInternalServerErrorException(
          'BANKS.PROVISION_ROLLED_BACK',
          'Failed to fully provision this institution — no partial record was left behind.',
        );
      }

      this.logger.log(
        `[TENANT_ONBOARD_SUCCESS]: ${savedBank.name} provisioned with Slug: ${savedBank.slug}, first admin ${dto.adminUser.email}`,
      );
      await this.lifecycle.record({
        bankId: savedBank.id,
        action: 'ONBOARDED',
        actor: requester,
        details: { hostingModel, recordOnly, planId: planId ?? null },
      });

      // 6. RETURN SUCCESSFUL RICH RESPONSE
      return {
        success: true,
        ...codedMessage('BANKS.PROVISIONED', `Institution '${savedBank.name}' has been successfully provisioned.`, { name: savedBank.name }),
        data: { ...savedBank, subscription, admin: adminResult?.data ?? adminResult },
      };
    } catch (error) {
      // 🛡️ RE-THROW intentional NestJS exceptions (409 Conflict, 400 Bad Request, etc.)
      if (error instanceof HttpException) throw error;

      // Fallback for Database-level constraint naming violations (The UQ_... error)
      if (error.code === '23505') {
        throw new CodedConflictException(
          'BANKS.DUPLICATE_KEY',
          parseDuplicateKeyMessage(
            error,
            {
              slug: 'Bank Name',
              ifscPrefix: 'IFSC Prefix',
              registrationNumber: 'Registration Number (CIN)',
              taxIdentifier: 'Tax ID (GSTIN)',
              rbiLicenseNumber: 'RBI License Number',
              panNumber: 'PAN',
            },
            'A duplicate entry was detected. Please verify that the Bank Name, IFSC Prefix, Registration Number, Tax ID, RBI License Number and PAN are all unique.',
          ),
        );
      }

      this.logger.error(`[BANK_ONBOARD_CRITICAL]: ${getErrorMessage(error)}`);
      throw new CodedInternalServerErrorException(
        'BANKS.PROVISION_FAILED',
        'A system error occurred during bank provisioning. Please try again or contact support.',
      );
    }
  }

  /**
   * 📊 FIND ALL: Global list for PLATFORM_OWNER
   * 🚀 ADJUSTED: Supports limit/offset for Angular Table performance
   */
  async findAll(
    limit: number = 10,
    offset: number = 0,
    userContext?: UserEntity,
    search?: string,
    isActive?: boolean,
    deploymentStatus?: BankDeploymentStatus,
    hostingModel?: 'CLOUD' | 'ON_PREMISE',
  ) {
    try {
      // 🛡️ TENANT SCOPING: non-platform callers (Bank Admin, Branch Manager/Staff)
      // only ever get their own bank back — this is a platform-wide list endpoint,
      // not something any tenant role should be able to enumerate freely.
      const isPlatformUser =
        userContext && TenantScope.isPlatformUser(userContext);

      const query = this.bankRepo
        .createQueryBuilder('bank')
        .leftJoinAndSelect('bank.creator', 'creator')
        .leftJoinAndSelect('creator.role', 'creatorRole')
        .leftJoinAndSelect('bank.updater', 'updater')
        .leftJoinAndSelect('updater.role', 'updaterRole')
        // 1:1 join — one extra row per bank, negligible cost — needed so
        // the list table's Plan badge can render bank.subscription.plan.
        .leftJoinAndSelect('bank.subscription', 'subscription');

      if (userContext && !isPlatformUser) {
        query.andWhere('bank.id = :bankId', {
          bankId: userContext.bankId ?? null,
        });
      }

      if (search) {
        query.andWhere(
          '(bank.name ILIKE :s OR bank.ifscPrefix ILIKE :s OR bank.slug ILIKE :s)',
          { s: `%${search}%` },
        );
      }

      if (isActive !== undefined) {
        query.andWhere('bank.isActive = :isActive', { isActive });
      }

      if (deploymentStatus !== undefined) {
        query.andWhere('bank.deploymentStatus = :deploymentStatus', {
          deploymentStatus,
        });
      }

      if (hostingModel) {
        query.andWhere('bank.hostingModel = :hostingModel', { hostingModel });
      }

      // Newest-first, matching the sort convention every other primary
      // record list in the app uses (Users, Customers, Accounts,
      // Transactions, Tickets, Loans, System Logs, etc. all order by
      // createdAt DESC) — this used to sort alphabetically by name, which
      // buried freshly-onboarded tenants wherever their name happened to
      // land lexicographically instead of surfacing them at the top.
      query.orderBy('bank.createdAt', 'DESC').take(limit).skip(offset);

      const [banks, total] = await query.getManyAndCount();

      // Branches per bank for this page only (one grouped query).
      const ids = banks.map((b) => b.id);
      const counts: { bankId: string; branches: number; active: number }[] = ids.length
        ? await this.bankRepo.query(
            `SELECT "bankId", COUNT(*)::int AS branches, COUNT(*) FILTER (WHERE "isActive")::int AS active
               FROM branches WHERE deleted_at IS NULL AND "bankId" = ANY($1) GROUP BY "bankId"`, [ids])
        : [];
      const byBank = new Map(counts.map((c) => [c.bankId, c]));
      const data = banks.map((b) => Object.assign(b, {
        branchCount: byBank.get(b.id)?.branches ?? 0,
        activeBranchCount: byBank.get(b.id)?.active ?? 0,
      }));

      return {
        success: true,
        total,
        data,
      };
    } catch (error) {
      this.logger.error(`[BANK_FIND_ALL_ERROR]: ${getErrorMessage(error)}`);
      throw new CodedInternalServerErrorException(
        'BANKS.REGISTRY_FETCH_FAILED',
        'Failed to retrieve the bank registry.',
      );
    }
  }

  /**
   * 🔍 FIND ONE: Lookup bank by UUID or Slug
   */
  async findOne(identifier: string, userContext?: UserEntity) {
    try {
      if (!identifier || identifier === 'null') {
        throw new CodedBadRequestException('BANKS.IDENTIFIER_REQUIRED', 'Valid Bank Identifier is required.');
      }

      const isUuid =
        /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(
          identifier,
        );
      const searchCriteria = isUuid
        ? { id: identifier }
        : { slug: identifier.toLowerCase().trim() };

      const bank = await this.bankRepo.findOne({
        where: searchCriteria,
        relations: [
          'creator',
          'creator.role',
          'updater',
          'updater.role',
          'subscription',
        ],
      });

      if (!bank) {
        throw new CodedNotFoundException('BANKS.NOT_FOUND', `Bank '${identifier}' not found.`, { identifier });
      }

      // 🔒 IAM SECURITY: Verify roleType based on DB schema
      if (
        userContext &&
        !TenantScope.isPlatformUser(userContext) &&
        bank.id !== userContext.bankId
      ) {
        this.logger.warn(
          `[SECURITY_ALERT] Tenant Bypass Attempt: ${userContext.email} -> ${bank.slug}`,
        );
        // Cross-tenant access attempts are exactly the kind of thing a
        // platform admin needs visibility into across every bank, not just
        // whoever happens to be tailing this server's console at the
        // moment it happens — the global SystemLogExceptionFilter won't
        // catch this on its own (403 isn't in its NOTEWORTHY_4XX set, by
        // design, since most 403s are routine permission denials).
        this.systemLogging
          .logError({
            severity: 'WARNING',
            category: 'BUSINESS_LOGIC',
            message: `Tenant bypass attempt: user tried to access a bank outside their own institution.`,
            operation: 'BanksService.findOne',
            bankId: userContext.bankId ?? null,
            userId: userContext.id,
            statusCode: 403,
            context: { attemptedBankId: bank.id, attemptedBankSlug: bank.slug },
          })
          .catch(() => {});
        throw new CodedForbiddenException(
          'BANKS.CROSS_TENANT_ACCESS_DENIED',
          'Access Denied: This institution belongs to another tenant.',
        );
      }

      return {
        success: true,
        data: bank,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`[BANK_FETCH_ERROR]: ${getErrorMessage(error)}`);
      throw new CodedInternalServerErrorException('BANKS.FETCH_FAILED', 'Error fetching bank details.');
    }
  }

  /**
   * The bank's own "Manage Users" list is deliberately blocked for a
   * platform-tier caller without an active SupportAccessGrant (see
   * TenantScope.assertPlatformResourceGrant() and the Phase 1/2
   * platform-access restriction this session already documents) — that's
   * correct for a bank's live operational staff data. But it creates a real
   * deadlock for the ONE user this app itself just provisioned during
   * onboardTenant(): if that admin's welcome email never arrived, they can
   * never log in, which means they can also never APPROVE the very
   * SupportAccessGrant a Platform Owner would need just to look their own
   * username/email back up (grants are approved bank-side — see
   * SupportAccessService.assertBankDecider()).
   *
   * This closes that gap with the narrowest possible carve-out: identity
   * only (name/email/username/staffId/createdAt/whether they've ever
   * completed setup) for the EARLIEST-created BANK_ADMIN-role user at this
   * bank — never the full staff list, never permissions, never other
   * users — gated by a dedicated 'banks':'viewAdmin' matrix action (not
   * 'users':'read', and not a support grant), so a custom platform role
   * without this action still can't see it even though it can view the bank.
   */
  async getPrimaryAdmin(bankId: string) {
    const admin = await this.userRepo.findOne({
      where: { bankId, roleType: UserRole.BANK_ADMIN },
      order: { createdAt: 'ASC' },
      select: ['id', 'firstName', 'middleName', 'lastName', 'email', 'username', 'staffId', 'createdAt', 'initialPasswordSet', 'isActive'],
    });
    return { success: true, data: admin };
  }

  /**
   * Re-sends that same primary admin's welcome/setup email — see
   * getPrimaryAdmin()'s own doc comment for the exact deadlock this exists
   * to break. Delegates to UsersService.resendWelcomeCredentials(), which
   * is deliberately narrower than the general password-reset endpoint (no
   * support-grant check) — this method is what independently establishes
   * "this really is the bank's own admin" before calling it, via the same
   * earliest-BANK_ADMIN lookup as getPrimaryAdmin().
   */
  async resendPrimaryAdminWelcome(bankId: string, requester: UserEntity) {
    const admin = await this.userRepo.findOne({ where: { bankId, roleType: UserRole.BANK_ADMIN }, order: { createdAt: 'ASC' } });
    if (!admin) {
      throw new CodedNotFoundException('BANKS.NO_ADMIN_FOUND', 'No Bank Admin account exists for this bank.');
    }
    await this.assertAdminLivesHere(bankId);
    await this.usersService.resendWelcomeCredentials(admin.id, requester);
    return { success: true, ...codedMessage('BANKS.ADMIN_WELCOME_RESENT', `Welcome email resent to ${admin.email || admin.username}.`, { identifier: admin.email || admin.username }) };
  }

  /**
   * Resets that same primary admin's password — the companion action to
   * resendPrimaryAdminWelcome() for an admin who DID complete initial setup
   * (initialPasswordSet:true) but is now locked out/forgot their password,
   * the same deadlock one step later. Delegates to
   * UsersService.resetPasswordBypassingGrant() (no support-grant check),
   * having independently established "this really is the bank's own admin"
   * via the same earliest-BANK_ADMIN lookup as getPrimaryAdmin().
   */
  async resetPrimaryAdminPassword(bankId: string, requester: UserEntity, deliver: 'email' | 'screen' = 'email') {
    const admin = await this.userRepo.findOne({ where: { bankId, roleType: UserRole.BANK_ADMIN }, order: { createdAt: 'ASC' } });
    if (!admin) {
      throw new CodedNotFoundException('BANKS.NO_ADMIN_FOUND', 'No Bank Admin account exists for this bank.');
    }
    await this.assertAdminLivesHere(bankId);
    // Showing a password on screen is only allowed on an office server,
    // where email may not exist; on the cloud it is always emailed
    // (the long-standing "platform never sees a password" rule).
    if (deliver === 'screen' && !isOnPremise()) {
      throw new CodedBadRequestException('BANKS.RESET_SCREEN_OFFICE_ONLY', 'On the cloud the new password is always emailed to the admin.');
    }
    const { delivered, sentTo, temporaryPassword } = await this.usersService.resetPasswordBypassingGrant(admin.id, requester, deliver);
    if (deliver === 'screen') {
      return {
        success: true,
        ...codedMessage('BANKS.ADMIN_PASSWORD_RESET_SHOWN', 'A new temporary password was made. Give it to the admin in person or by phone; they must change it when they sign in.'),
        data: { temporaryPassword, username: admin.username },
      };
    }
    return {
      success: true,
      ...codedMessage(
        delivered ? 'BANKS.ADMIN_PASSWORD_RESET_EMAILED' : 'BANKS.ADMIN_PASSWORD_RESET_UNCONFIRMED',
        delivered
          ? `A new temporary password was emailed to ${sentTo}.`
          : `Password reset, but email delivery could not be confirmed — see System Logs.`,
        { sentTo: sentTo ?? '' },
      ),
    };
  }

  /**
   * An office-server customer recorded on our cloud has no login here: its
   * admin's password lives on the bank's own server.
   */
  private async assertAdminLivesHere(bankId: string): Promise<void> {
    const b = await this.bankRepo.findOne({ where: { id: bankId }, select: ['id', 'hostingModel'] });
    if (b?.hostingModel === 'ON_PREMISE' && !isOnPremise()) {
      throw new CodedBadRequestException(
        'BANKS.ADMIN_ON_OFFICE_SERVER',
        "This bank runs on its own office server. Its admin's password is reset on that server (System page), not here.",
      );
    }
  }

  /**
   * 📝 UPDATE: Profile modifications
   */
  async update(id: string, dto: UpdateBankDto, requester: UserEntity) {
    try {
      const result = await this.findOne(id);
      const bank = result.data;

      // 🛡️ SUGGESTED-VALUES GUARD — the category list is platform-curated, so
      // the list itself is the whitelist. Passes what this bank already holds,
      // so a category since retired cannot block an unrelated correction.
      await this.referenceValues.assertValid(
        ReferenceListKey.BANK_CATEGORY, (dto as { bankCategory?: string }).bankCategory,
        { currentValue: bank.bankCategory, field: 'bankCategory' },
      );

      // 🛡️ EDIT-LOCK GUARD: someone else has this bank's profile open for
      // editing right now.
      await this.recordLockService.checkLock('banks', id, requester, bank.name);

      // Every profile field is the bank's to correct — only the bank's own id
      // (and its server-made slug, which the DTO doesn't even accept) is fixed.
      // Regulatory numbers are stored the same way onboarding stores them, a
      // cleared box becomes "not given", and one already used by another bank
      // is refused with the same message onboarding shows.
      const norm = (v: unknown): string | null | undefined => {
        if (v === undefined) return undefined;
        if (v === null) return null;
        const t = String(v).trim().toUpperCase();
        return t ? t : null;
      };
      for (const f of ['taxIdentifier', 'ifscPrefix', 'rbiLicenseNumber', 'swiftCode', 'panNumber', 'registrationNumber', 'baseCurrency'] as const) {
        const v = norm((dto as Record<string, unknown>)[f]);
        if (v !== undefined) (dto as Record<string, unknown>)[f] = v;
      }
      if (typeof dto.timezone === 'string') dto.timezone = dto.timezone.trim() || undefined;
      if (dto.baseCurrency === null) delete (dto as Record<string, unknown>).baseCurrency;
      if ((dto as { timezone?: unknown }).timezone === null) delete (dto as Record<string, unknown>).timezone;

      const UNIQUE: Array<{ field: keyof BankEntity; code: string; label: string; msg: (v: string) => string }> = [
        { field: 'taxIdentifier', code: 'BANKS.DUPLICATE_TAX_ID', label: 'Tax ID (GSTIN)', msg: (v) => `Tax ID (GSTIN) '${v}' is already linked to another institution.` },
        { field: 'ifscPrefix', code: 'BANKS.DUPLICATE_IFSC_PREFIX', label: 'IFSC Prefix', msg: (v) => `IFSC Prefix '${v}' is already in use by another bank.` },
        { field: 'rbiLicenseNumber', code: 'BANKS.DUPLICATE_RBI_LICENSE', label: 'RBI License Number', msg: (v) => `RBI License Number '${v}' is already linked to another institution.` },
        { field: 'swiftCode', code: 'BANKS.DUPLICATE_SWIFT_CODE', label: 'SWIFT Code', msg: (v) => `SWIFT Code '${v}' is already in use by another bank.` },
        { field: 'panNumber', code: 'BANKS.DUPLICATE_PAN', label: 'PAN', msg: (v) => `PAN '${v}' is already linked to another institution.` },
      ];
      for (const u of UNIQUE) {
        const v = (dto as Record<string, unknown>)[u.field as string];
        if (typeof v !== 'string' || v === (bank as any)[u.field]) continue;
        const clash = await this.bankRepo
          .createQueryBuilder('b')
          .select('b.id')
          .where(`b.${String(u.field)} = :v`, { v })
          .andWhere('b.id <> :id', { id })
          .getOne();
        if (clash) throw new CodedConflictException(u.code, u.msg(v), { value: v });
      }

      // Snapshot only the fields actually submitted, before merge() overwrites
      // them — feeds the change-history record below.
      const trackedFields = Object.keys(dto).filter((f) => (dto as any)[f] !== undefined);
      const beforeSnapshot: Record<string, unknown> = {};
      for (const field of trackedFields) beforeSnapshot[field] = (bank as any)[field];

      const merged = this.bankRepo.merge(bank, {
        ...dto,
        localizedNames:
          dto.localizedNames === undefined
            ? bank.localizedNames
            : sanitizeLocalizedNames(dto.localizedNames, BANK_LOCALIZABLE_NAME_FIELDS),
        updatedBy: requester.id,
      });

      // findOne() eager-loads the `updater` (and `creator`) relation
      // objects — if still attached, TypeORM derives the updated_by FK from
      // the stale relation object on save and silently overrides the
      // updatedBy scalar column set just above (same class of bug this
      // file's own parentBranch-equivalent handling elsewhere guards
      // against). Drop it so the scalar change actually persists.
      delete (merged as any).updater;

      const saved = await this.bankRepo.save(merged);
      // Now safe to set for the response — the persisted column is correct,
      // this just repopulates the relation object save() doesn't refresh.
      saved.updater = requester;

      await this.recordLockService.release('banks', id, requester);

      await this.changeLogService.record({
        resource: 'bank',
        entityId: id,
        before: beforeSnapshot,
        after: dto as Record<string, unknown>,
        trackedFields,
        bankId: id,
        userId: requester.id,
      });

      return {
        success: true,
        ...codedMessage('BANKS.UPDATED', `Institution profile for '${saved.name}' updated successfully.`, { name: saved.name }),
        data: saved,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if ((error as { code?: string })?.code === '23505') {
        throw new CodedConflictException(
          'BANKS.DUPLICATE_KEY',
          parseDuplicateKeyMessage(error, {
            ifscPrefix: 'IFSC Prefix',
            registrationNumber: 'Registration Number (CIN)',
            taxIdentifier: 'Tax ID (GSTIN)',
            rbiLicenseNumber: 'RBI License Number',
            swiftCode: 'SWIFT Code',
            panNumber: 'PAN',
          }, 'One of these numbers is already used by another bank.'),
        );
      }
      this.logger.error(`[BANK_UPDATE_ERROR]: ${getErrorMessage(error)}`);
      throw new CodedInternalServerErrorException(
        'BANKS.UPDATE_FAILED',
        'System error during profile update.',
      );
    }
  }

  /**
   * 🛑 UPDATE STATUS: Boolean Toggle
   */
  async updateStatus(id: string, isActive: boolean, user: UserEntity, reason: { reasonCode?: string; note?: string } = {}) {
    // Switching a bank off always says why (docs/on-premise.md → lifecycle).
    if (!isActive) this.lifecycle.assertReason('SUSPENDED', reason.reasonCode, reason.note);
    try {
      // Passing `user` here (not just the controller's own bankId resolution)
      // is defense in depth — findOne()'s own tenant check is what actually
      // stops a non-platform caller from reaching another bank's row if this
      // service method is ever called from anywhere other than the
      // already-scoped controller route above.
      const result = await this.findOne(id, user);
      const bank = result.data;
      const wasActive = bank.isActive;

      bank.isActive = isActive;
      bank.updatedBy = user.id;
      bank.updater = user; // keep the relation object in sync with the FK just above

      const saved = await this.bankRepo.save(bank);

      await this.changeLogService.record({
        resource: 'bank',
        entityId: id,
        before: { isActive: wasActive },
        after: { isActive },
        trackedFields: ['isActive'],
        bankId: id,
        userId: user.id,
      });

      this.logger.log(
        `[STATUS_CHANGE]: Bank ${bank.slug} set to ${isActive} by ${user.email}`,
      );
      if (wasActive !== isActive) {
        await this.lifecycle.record({
          bankId: id,
          action: isActive ? 'REACTIVATED' : 'SUSPENDED',
          reasonCode: isActive ? null : reason.reasonCode,
          note: reason.note,
          actor: user,
        });
      }

      return {
        success: true,
        ...codedMessage(
          saved.isActive ? 'BANKS.STATUS_ACTIVATED' : 'BANKS.STATUS_DEACTIVATED',
          `Bank '${saved.name}' is now ${saved.isActive ? 'Active' : 'Inactive'}.`,
          { name: saved.name },
        ),
        data: { id: saved.id, isActive: saved.isActive },
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`[BANK_STATUS_ERROR]: ${getErrorMessage(error)}`);
      throw new CodedInternalServerErrorException(
        'BANKS.STATUS_UPDATE_FAILED',
        'Failed to change bank operational status.',
      );
    }
  }

  /**
   * 🚦 DEPLOY CHECKLIST: minimum viable setup a bank needs before its
   * branches/tenants can start real banking activity. Reports every failing
   * check at once rather than stopping at the first, so an admin can fix
   * everything in one pass instead of hitting the endpoint repeatedly.
   */
  async getDeployChecklist(id: string, user: UserEntity) {
    const result = await this.findOne(id, user);
    const bank = result.data;

    // Deliberately just a count, not a re-check of each branch's own
    // staffing — a branch only ever reaches `isActive: true` by first
    // clearing its OWN deploy checklist (BranchesService.getDeployChecklist()
    // /deploy()), which already requires at least one active staff member.
    // "Is this bank's branch network staffed" is therefore structurally
    // guaranteed by this count alone, not a separate bank-level concern —
    // per-branch staffing readiness is the branch's own admin's job (see
    // that checklist's own doc comment), not something the platform owner
    // needs to re-verify here before deploying the bank itself. A previous
    // revision duplicated this as its own BRANCH_STAFF item; removed as
    // redundant.
    const activeBranches = await this.branchRepo.find({
      where: { bankId: bank.id, isActive: true },
      select: ['id', 'name'],
    });
    const hasBranch = activeBranches.length > 0;

    // Deliberately excludes platform-level global templates (bankId: null) —
    // this checks whether THIS bank has configured its own product, not
    // whether one happens to be reusable from the platform catalog. A bank
    // needs a genuine minimum spread across the three account families a
    // branch actually opens day one — Savings, Loan, Share — not just "any
    // product at all" (the old check passed on a single product of any
    // kind, including the legacy loan_products/BankProductEntity catalog
    // that real loan origination doesn't even read from anymore — see
    // LoanOnboardingController.initiateLoan()'s own comment: loan products
    // live in AccountProductEntity under ProductCategory.LOAN).
    // AccountType.SAVINGS_BASIC (PMJDY/zero-balance) deliberately does NOT
    // satisfy this — a bank must have configured a genuine SAVINGS product.
    const [savingsCount, loanCount, shareCount] = await Promise.all([
      this.accountProductRepo.count({
        where: { bankId: bank.id, isActive: true, accountType: AccountType.SAVINGS },
      }),
      this.accountProductRepo.count({
        where: { bankId: bank.id, isActive: true, productCategory: ProductCategory.LOAN },
      }),
      this.accountProductRepo.count({
        where: { bankId: bank.id, isActive: true, accountType: AccountType.SHARE },
      }),
    ]);
    const missingProductCategories = [
      ...(savingsCount === 0 ? ['SAVINGS'] : []),
      ...(loanCount === 0 ? ['LOAN'] : []),
      ...(shareCount === 0 ? ['SHARE'] : []),
    ];
    const hasProducts = missingProductCategories.length === 0;

    const ranges = await this.numberRangeRepo.find({
      where: { bankId: bank.id, isActive: true, branchId: IsNull() },
      select: ['type'],
    });
    const presentTypes = new Set(ranges.map((r) => r.type));
    const missingRangeTypes = this.BASELINE_NUMBER_RANGE_TYPES.filter(
      (t) => !presentTypes.has(t),
    );
    const hasNumberRanges = missingRangeTypes.length === 0;

    // A plan is mandatory before a bank can deploy, and its initial
    // deposit must be collected first — see SubscriptionPaymentEntity's
    // class comment and BankSubscriptionService.getDepositStatus(). Every
    // bank onboarded through the normal wizard already has a plan
    // (OnboardBankDto.planId is required), so `hasSubscription: false`
    // here only happens for a legacy bank that predates the subscription
    // feature — surfaced as a checklist failure rather than silently
    // letting it deploy without one.
    const depositStatus = await this.subscriptionService.getDepositStatus(
      bank.id,
    );
    // Plans per branch: the bank has no deposit of its own; each branch
    // pays its deposit before it can open (the branch checklist checks it).
    const branchPlans = bank.branchBillingMode === BranchBillingMode.BANK_AND_BRANCH && !depositStatus.hasSubscription;
    const hasDeposit = branchPlans
      || (depositStatus.hasSubscription && depositStatus.depositCollected);

    // Labels/detail text are composed client-side (translatable) from this
    // structured `meta` — the API only reports counts/facts, never prose.
    const checklist = [
      {
        key: 'BRANCH',
        passed: hasBranch,
        meta: { activeBranchCount: activeBranches.length },
      },
      {
        key: 'PRODUCTS',
        passed: hasProducts,
        meta: { savingsCount, loanCount, shareCount, missingCategories: missingProductCategories },
      },
      {
        key: 'NUMBER_RANGES',
        passed: hasNumberRanges,
        meta: { missingTypes: missingRangeTypes },
      },
      {
        key: 'SUBSCRIPTION_DEPOSIT',
        passed: hasDeposit,
        meta: {
          hasSubscription: depositStatus.hasSubscription,
          depositCollected: depositStatus.depositCollected,
          branchPlans,
        },
      },
    ];

    return {
      success: true,
      data: {
        deploymentStatus: BankDeployment.getStatus(bank),
        ready: checklist.every((c) => c.passed),
        checklist,
      },
    };
  }

  /**
   * 🚀 DEPLOY: flips a DRAFT bank to ACTIVE once every checklist item
   * passes. This is the ONLY code path allowed to set deploymentStatus to
   * ACTIVE — see `immutableFields`/UpdateBankDto for why the generic
   * profile-update endpoint can never reach this column.
   */
  async deploy(id: string, user: UserEntity) {
    // A bank on its own office server runs there; on our cloud its row is a
    // customer record and must never go live here (docs/on-premise.md).
    const target = await this.bankRepo.findOne({ where: { id }, select: ['id', 'hostingModel'] });
    if (target?.hostingModel === 'ON_PREMISE' && !isOnPremise()) {
      throw new CodedBadRequestException(
        'BANKS.ON_PREMISE_NOT_DEPLOYABLE',
        'This bank runs on its own office server, so it is deployed there, not on the cloud. Change it to Cloud first if it is moving here.',
      );
    }
    const checklistResult = await this.getDeployChecklist(id, user);
    const { ready, checklist } = checklistResult.data;

    if (!ready) {
      return {
        success: false,
        message:
          'This bank is not ready to deploy yet — resolve the items below first.',
        data: {
          deploymentStatus: BankDeploymentStatus.DRAFT,
          ready: false,
          checklist,
        },
      };
    }

    const result = await this.findOne(id, user);
    const bank = result.data;
    bank.deploymentStatus = BankDeploymentStatus.ACTIVE;
    bank.updatedBy = user.id;
    const saved = await this.bankRepo.save(bank);

    this.logger.log(
      `[BANK_DEPLOYED]: ${saved.name} moved to ACTIVE by ${user.email}`,
    );
    await this.lifecycle.record({ bankId: saved.id, action: 'DEPLOYED', actor: user });

    return {
      success: true,
      ...codedMessage('BANKS.DEPLOYED', `'${saved.name}' has been deployed. Its branches can now start banking work.`, { name: saved.name }),
      data: {
        deploymentStatus: BankDeploymentStatus.ACTIVE,
        ready: true,
        checklist,
      },
    };
  }

  /**
   * Cloud ↔ office server (platform only, with a reason). Moving to an
   * office server needs the bank undeployed here first (its data then moves
   * to the server: DEPLOY.md section 7). Moving to the cloud turns the
   * contact-only admin into a real login and sends the welcome email; a
   * plan is needed then if the bank has none.
   */
  async changeHosting(
    id: string,
    to: 'CLOUD' | 'ON_PREMISE',
    user: UserEntity,
    body: { reasonCode?: string; note?: string; planId?: string },
  ) {
    this.lifecycle.assertReason('HOSTING_CHANGED', body.reasonCode, body.note);
    const bank = (await this.findOne(id, user)).data;
    const from = bank.hostingModel ?? 'CLOUD';
    if (from === to) {
      return { success: true, ...codedMessage('BANKS.HOSTING_UNCHANGED', `'${bank.name}' already runs there.`, { name: bank.name }), data: { hostingModel: to } };
    }
    if (to === 'ON_PREMISE' && BankDeployment.getStatus(bank) !== BankDeploymentStatus.DRAFT) {
      throw new CodedBadRequestException(
        'BANKS.UNDEPLOY_BEFORE_MOVE',
        'Undeploy this bank first (with the reason "Moved to an office server"), then move its data to the office server.',
      );
    }
    let welcomeSentTo: string | null = null;
    // On our cloud a bank needs no plan of its own: its branches choose theirs.
    // Column update only: findOne() loads relations (subscription) that save() would try to rewrite.
    await this.bankRepo.update(id, { hostingModel: to, updatedBy: user.id,
      ...(to === 'CLOUD' ? { branchBillingMode: BranchBillingMode.BANK_AND_BRANCH } : {}) });
    if (to === 'CLOUD') {
      const admin = await this.userRepo.findOne({ where: { bankId: id, roleType: UserRole.BANK_ADMIN }, order: { createdAt: 'ASC' } });
      if (admin && !admin.isActive && !admin.lastLoginAt) {
        await this.userRepo.update(admin.id, { isActive: true, updatedBy: user.id });
        await this.usersService.resendWelcomeCredentials(admin.id, user).catch(() => undefined);
        welcomeSentTo = admin.email ?? admin.username;
      }
    }
    await this.lifecycle.record({
      bankId: id, action: 'HOSTING_CHANGED', reasonCode: body.reasonCode, note: body.note, actor: user,
      details: { from, to, welcomeSentTo },
    });
    return {
      success: true,
      ...codedMessage(
        to === 'CLOUD' ? 'BANKS.HOSTING_TO_CLOUD' : 'BANKS.HOSTING_TO_OFFICE',
        to === 'CLOUD'
          ? `'${bank.name}' now runs on the cloud. Deploy it when its setup is ready.`
          : `'${bank.name}' is now recorded as an office-server customer. Issue its licence from the Licences tab.`,
        { name: bank.name },
      ),
      data: { hostingModel: to, welcomeSentTo },
    };
  }

  /**
   * ⏸️ UNDEPLOY: moves an ACTIVE bank back to DRAFT, re-blocking new
   * customer/account/loan activity (see BankDeployment.assertDeployed()).
   * Deliberately does NOT touch any child entity (branches, users, roles,
   * number ranges, products) — undeploying pauses new banking activity, it
   * is not a bank-wide deactivation. Re-deploying afterwards works
   * immediately since the underlying setup is untouched.
   */
  async undeploy(id: string, user: UserEntity, reason: { reasonCode?: string; note?: string } = {}) {
    this.lifecycle.assertReason('UNDEPLOYED', reason.reasonCode, reason.note);
    const result = await this.findOne(id, user);
    const bank = result.data;

    if (BankDeployment.getStatus(bank) === BankDeploymentStatus.DRAFT) {
      return {
        success: true,
        ...codedMessage('BANKS.ALREADY_DRAFT', `'${bank.name}' is already in Draft.`, { name: bank.name }),
        data: { deploymentStatus: BankDeploymentStatus.DRAFT },
      };
    }

    bank.deploymentStatus = BankDeploymentStatus.DRAFT;
    bank.updatedBy = user.id;
    const saved = await this.bankRepo.save(bank);

    this.logger.warn(
      `[BANK_UNDEPLOYED]: ${saved.name} moved back to DRAFT by ${user.email}`,
    );
    await this.lifecycle.record({
      bankId: saved.id, action: 'UNDEPLOYED', reasonCode: reason.reasonCode, note: reason.note, actor: user,
    });
    // A whole tenant going offline is exactly the kind of thing platform
    // staff monitoring across every bank need to see without having to
    // grep server console output for it.
    this.systemLogging
      .logError({
        severity: 'WARNING',
        category: 'BUSINESS_LOGIC',
        message: `Bank '${saved.name}' undeployed (moved back to Draft) — new banking activity is now blocked. Reason: ${reason.reasonCode}${reason.note ? ' — ' + reason.note : ''}.`,
        operation: 'BanksService.undeploy',
        bankId: saved.id,
        userId: user.id,
      })
      .catch(() => {});

    return {
      success: true,
      ...codedMessage('BANKS.UNDEPLOYED', `'${saved.name}' has been moved back to Draft. New customer, account, and loan activity is blocked until it's deployed again.`, { name: saved.name }),
      data: { deploymentStatus: BankDeploymentStatus.DRAFT },
    };
  }

  /**
   * Switches which billing arrangement this bank's branches operate under
   * — see BranchBillingMode's own doc comment on the entity for what each
   * mode means. Platform-only (this is a commercial/contractual decision
   * about how the bank is billed, not a tenant self-service setting — same
   * reasoning as plan changes being platform-only), and the ONLY code path
   * allowed to change this column (mirrors deploy()/undeploy() above —
   * UpdateBankDto simply never declares this field, so the generic PATCH
   * can't touch it either).
   *
   * Deliberately NOT retroactive: this only changes how the NEXT branch
   * created under this bank is onboarded. Existing branches keep whatever
   * gate state they already have — switching a bank from BANK_ONLY to
   * BANK_AND_BRANCH doesn't suddenly require its existing branches to get a
   * plan+deposit, and switching back doesn't delete any branch
   * subscriptions already recorded. This mirrors how changing a bank's own
   * plan never retroactively touches branch-level state either.
   */
  async setBranchBillingMode(
    id: string,
    mode: BranchBillingMode,
    user: UserEntity,
  ) {
    // Plans are per branch now (docs/plans.md); a bank still on a bank-level
    // plan moves when that plan's period ends, never by this switch.
    if (mode === BranchBillingMode.BANK_ONLY) {
      throw new CodedBadRequestException('BILLING.BANK_PLANS_RETIRED',
        'Each branch has its own plan now. A bank-level plan can no longer be started.');
    }
    const result = await this.findOne(id, user);
    const bank = result.data;

    bank.branchBillingMode = mode;
    bank.updatedBy = user.id;
    const saved = await this.bankRepo.save(bank);

    this.logger.log(
      `[BANK_BRANCH_BILLING_MODE]: '${saved.name}' set to ${mode} by ${user.email}`,
    );

    return {
      success: true,
      ...codedMessage(
        'BANKS.BRANCH_BILLING_MODE_BANK_ONLY',
        `'${saved.name}' now bills at the bank level only — new branches operate freely once staffed, no per-branch plan required.`,
        { name: saved.name },
      ),
      data: { branchBillingMode: saved.branchBillingMode },
    };
  }

  /**
   * Record this society's decision about the online transliteration aid.
   *
   * Logged like the other tenant-level settings, because "when did member
   * names start leaving our systems, and who agreed to it" is exactly the
   * question an auditor asks afterwards.
   */
  async setTransliterationMode(
    id: string,
    mode: TransliterationMode,
    user: UserEntity,
  ) {
    const result = await this.findOne(id, user);
    const bank = result.data;

    bank.transliterationMode = mode;
    bank.updatedBy = user.id;
    const saved = await this.bankRepo.save(bank);

    this.logger.log(
      `[BANK_TRANSLITERATION_MODE]: '${saved.name}' set to ${mode} by ${user.email}`,
    );

    const online = mode === TransliterationMode.ONLINE_GOOGLE;
    return {
      success: true,
      ...codedMessage(
        online ? 'BANKS.TRANSLITERATION_MODE_ONLINE' : 'BANKS.TRANSLITERATION_MODE_OFFLINE',
        online
          ? `Branches of '${saved.name}' may now choose Google to convert names. At branches that do, names typed on member forms leave your systems.`
          : `Every branch of '${saved.name}' now converts names entirely within this application. Nothing a member tells you leaves your systems.`,
        { name: saved.name },
      ),
      data: { transliterationMode: saved.transliterationMode },
    };
  }

  /**
   * 🗑️ DELETE: soft-deletes a bank (sets deletedAt/deletedBy — see
   * BaseBankingEntity — it's never physically removed from the database;
   * banking/regulatory retention rules mean a tenant's historical record
   * can never simply vanish). Guarded per
   * [[feedback_referential_integrity_pattern]]: refuses to delete while
   * any child branch or user still exists, and refuses entirely once the
   * bank has ever gone live (ACTIVE) — a deployed institution can have
   * real transaction history even after its branches/users are later
   * removed, so deployment status is checked independently of the
   * branch/user counts. The only banks this can ever remove are DRAFT
   * mistakes with nothing built under them yet; anything further along
   * must go through `updateStatus()` (suspend) instead.
   */
  async remove(id: string, user: UserEntity) {
    try {
      const result = await this.findOne(id, user);
      const bank = result.data;

      if (BankDeployment.getStatus(bank) === BankDeploymentStatus.ACTIVE) {
        throw new CodedBadRequestException(
          'BANKS.CANNOT_DELETE_DEPLOYED',
          `'${bank.name}' has been deployed and may have real banking activity under it. Deployed institutions cannot be deleted — use Suspend instead to block further activity.`,
          { name: bank.name },
        );
      }

      // roleCount/accountProductCount close a real gap: UsersService.remove()
      // is itself soft-delete, so userCount excludes soft-deleted rows — a
      // bank whose only Bank Admin was later (soft-)deleted would show
      // userCount === 0 here even though it can still have live bank-scoped
      // RoleEntity/AccountProductEntity rows (neither is cleaned up when the
      // creating user is removed). Without this, the bank could be marked
      // deleted while active custom roles and account products still point
      // at a bankId nothing resolves anymore.
      const [branchCount, userCount, roleCount, accountProductCount] = await Promise.all([
        this.branchRepo.count({ where: { bankId: bank.id } }),
        this.userRepo.count({ where: { bankId: bank.id } }),
        this.roleRepo.count({ where: { bankId: bank.id } }),
        this.accountProductRepo.count({ where: { bankId: bank.id } }),
      ]);

      if (branchCount > 0) {
        throw new CodedConflictException(
          'BANKS.HAS_BRANCHES',
          `Cannot delete '${bank.name}': ${branchCount} branch${branchCount === 1 ? '' : 'es'} still exist under this institution. Remove them first.`,
          { name: bank.name, count: branchCount },
        );
      }
      if (userCount > 0) {
        throw new CodedConflictException(
          'BANKS.HAS_USERS',
          `Cannot delete '${bank.name}': ${userCount} user${userCount === 1 ? '' : 's'} ${userCount === 1 ? 'is' : 'are'} still assigned to this institution. Remove them first.`,
          { name: bank.name, count: userCount },
        );
      }
      if (roleCount > 0) {
        throw new CodedConflictException(
          'BANKS.HAS_ROLES',
          `Cannot delete '${bank.name}': ${roleCount} custom role${roleCount === 1 ? '' : 's'} still exist under this institution. Remove ${roleCount === 1 ? 'it' : 'them'} first.`,
          { name: bank.name, count: roleCount },
        );
      }
      if (accountProductCount > 0) {
        throw new CodedConflictException(
          'BANKS.HAS_ACCOUNT_PRODUCTS',
          `Cannot delete '${bank.name}': ${accountProductCount} account product${accountProductCount === 1 ? '' : 's'} still exist under this institution. Remove ${accountProductCount === 1 ? 'it' : 'them'} first.`,
          { name: bank.name, count: accountProductCount },
        );
      }

      // Plain save(), not softRemove() — softRemove() issues a targeted
      // UPDATE that only touches deletedAt, silently dropping any other
      // dirty property (deletedBy included) set on the entity beforehand.
      bank.deletedBy = user.id;
      bank.deletedAt = new Date();
      await this.bankRepo.save(bank);

      this.logger.warn(
        `[BANK_DELETED]: ${bank.name} (${bank.id}) soft-deleted by ${user.email}`,
      );
      this.systemLogging
        .logError({
          severity: 'WARNING',
          category: 'BUSINESS_LOGIC',
          message: `Bank '${bank.name}' deleted.`,
          operation: 'BanksService.remove',
          bankId: bank.id,
          userId: user.id,
        })
        .catch(() => {});

      return { success: true, ...codedMessage('BANKS.DELETED', `'${bank.name}' has been deleted.`, { name: bank.name }) };
    } catch (error) {
      // Defense-in-depth: if a DB-level FK constraint fires despite the
      // pre-checks above (e.g. a child table this method doesn't know
      // about yet), surface it as a clear conflict rather than a raw 500.
      if (error instanceof HttpException) throw error;
      if (error.code === '23503') {
        throw new CodedConflictException(
          'BANKS.REFERENCED_BY_OTHER_RECORDS',
          'Cannot delete this bank: related records still reference it.',
        );
      }
      this.logger.error(`[BANK_DELETE_ERROR]: ${getErrorMessage(error)}`);
      throw new CodedInternalServerErrorException('BANKS.DELETE_FAILED', 'Failed to delete bank.');
    }
  }

  /** This bank's own field-level edit/status-change history, most recent
   * first — see EntityChangeLogEntity's own doc comment. */
  async getChangeLog(
    id: string,
    filters: { limit: number; offset: number; dateFrom?: string; dateTo?: string },
  ) {
    return this.changeLogService.list('bank', id, filters);
  }
}
