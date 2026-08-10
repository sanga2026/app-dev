// src/modules/banks/banks.service.ts

import {
  Injectable,
  ConflictException,
  NotFoundException,
  Logger,
  InternalServerErrorException,
  BadRequestException,
  HttpException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import slugify from 'slugify';

// Entities & Enums
import { BankEntity, BankDeploymentStatus } from './entities/bank.entity';
import { BranchEntity } from '../branches/entities/branch.entity';
import { UserEntity } from '../users/entities/user.entity';
import { AccountProductEntity } from '../account-products/entities/account-product.entity';
import { BankProductEntity } from '../bank-products/entities/bank-product.entity';
import { NumberRangeEntity } from '../number-ranges/entities/number-range.entity';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { BankDeployment } from '../../common/utils/bank-deployment.util';
import { BankSubscriptionService } from './bank-subscription.service';
import { BillingCycle } from './entities/bank-subscription.entity';
import { RecordLockService } from '../record-locks/record-lock.service';
import { SystemLoggingService } from '../system-logs/system-logging.service';

// DTOs
import { OnboardBankDto } from './dto/onboard-bank.dto';
import { UpdateBankDto } from './dto/update-bank.dto';

// Utils
import {
  getErrorMessage,
  parseDuplicateKeyMessage,
} from '../../common/utils/error-handler.util';

// Human-readable labels for BanksService.immutableFields, keyed the same —
// used to turn a validation error like "taxIdentifier, panNumber" (meaningful
// to a developer, opaque to the Bank Admin who triggered it) into "Tax ID
// (GSTIN) and PAN" (the same labels the onboarding/edit forms themselves use).
const IMMUTABLE_FIELD_DISPLAY_NAMES: Record<string, string> = {
  slug: 'Slug',
  taxIdentifier: 'Tax ID (GSTIN)',
  registrationNumber: 'Registration Number (CIN)',
  ifscPrefix: 'IFSC Prefix',
  rbiLicenseNumber: 'RBI License Number',
  panNumber: 'PAN',
  baseCurrency: 'Base Currency',
  timezone: 'Timezone',
  bankCategory: 'Sector Category',
};

function IMMUTABLE_FIELD_LABELS(fields: string[]): string {
  const labels = fields.map((f) => IMMUTABLE_FIELD_DISPLAY_NAMES[f] ?? f);
  if (labels.length === 1) return labels[0];
  return `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
}

@Injectable()
export class BanksService {
  private readonly logger = new Logger(BanksService.name);

  private readonly BASELINE_NUMBER_RANGE_TYPES = [
    'BRANCH',
    'CUSTOMER',
    'SAVINGS',
    'LOAN',
    'LOAN_ACCOUNT',
  ];

  // Fields a bank profile update (PATCH /banks/:id/update) may never touch,
  // even though the caller legitimately holds `banks.update` for their own
  // institution. Changing any of these after the bank has real
  // transactions/branches would corrupt consolidated reporting or break a
  // uniqueness guarantee.
  //
  // Two other things that used to be self-service-editable here —
  // deploymentStatus and subscriptionPlan — don't need a runtime check at
  // all anymore: they're simply not fields UpdateBankDto declares, and the
  // global ValidationPipe runs with `forbidNonWhitelisted: true` (main.ts),
  // so a request body containing either one is rejected with a 400 before
  // it ever reaches this method. Deploy status only moves through
  // deploy()/undeploy() below; subscription plan only through
  // BankSubscriptionService.changePlan().
  // Note: 'slug' isn't even a field UpdateBankDto declares (it's
  // server-generated, never user-submittable — see CreateBankDto), so it
  // can never actually appear in `dto` below; it's kept in this list only
  // as a documentation/defense-in-depth marker, hence the plain string[]
  // typing rather than `keyof UpdateBankDto`.
  private readonly immutableFields: string[] = [
    'slug',
    'taxIdentifier',
    'registrationNumber',
    'ifscPrefix',
    'rbiLicenseNumber',
    'panNumber',
    'baseCurrency',
    'timezone',
    'bankCategory',
  ];

  constructor(
    @InjectRepository(BankEntity)
    private readonly bankRepo: Repository<BankEntity>,
    @InjectRepository(BranchEntity)
    private readonly branchRepo: Repository<BranchEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @InjectRepository(AccountProductEntity)
    private readonly accountProductRepo: Repository<AccountProductEntity>,
    @InjectRepository(BankProductEntity)
    private readonly bankProductRepo: Repository<BankProductEntity>,
    @InjectRepository(NumberRangeEntity)
    private readonly numberRangeRepo: Repository<NumberRangeEntity>,
    private readonly subscriptionService: BankSubscriptionService,
    private readonly recordLockService: RecordLockService,
    private readonly systemLogging: SystemLoggingService,
  ) {}

  /**
   * 🚀 ONBOARD TENANT (Simplified & Streamlined)
   * Creates the Bank with its SaaS plan. Admin assignment happens later.
   */
  // src/modules/banks/banks.service.ts

  async onboardTenant(dto: OnboardBankDto, requester: UserEntity) {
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
        let conflictDetail = `Bank name '${dto.name}' is already registered with a similar profile.`;

        if (normalizedTaxId && existing.taxIdentifier === normalizedTaxId) {
          conflictDetail = `Tax ID (GSTIN) '${normalizedTaxId}' is already linked to another institution.`;
        } else if (normalizedIfsc && existing.ifscPrefix === normalizedIfsc) {
          conflictDetail = `IFSC Prefix '${normalizedIfsc}' is already in use by another bank.`;
        } else if (
          normalizedRbiLicense &&
          existing.rbiLicenseNumber === normalizedRbiLicense
        ) {
          conflictDetail = `RBI License Number '${normalizedRbiLicense}' is already linked to another institution.`;
        } else if (normalizedSwift && existing.swiftCode === normalizedSwift) {
          conflictDetail = `SWIFT Code '${normalizedSwift}' is already in use by another bank.`;
        } else if (normalizedPan && existing.panNumber === normalizedPan) {
          conflictDetail = `PAN '${normalizedPan}' is already linked to another institution.`;
        }

        throw new ConflictException(conflictDetail);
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
      const { planId, billingCycle, promoCode, ...bankFields } = dto;
      const bank = this.bankRepo.create({
        ...bankFields,
        slug: bankSlug,
        taxIdentifier: normalizedTaxId,
        ifscPrefix: normalizedIfsc,
        rbiLicenseNumber: normalizedRbiLicense,
        swiftCode: normalizedSwift,
        panNumber: normalizedPan,
        baseCurrency: dto.baseCurrency
          ? dto.baseCurrency.trim().toUpperCase()
          : 'INR',
        isActive: true,
        deploymentStatus: BankDeploymentStatus.DRAFT,
        createdBy: requester.id,
        updatedBy: requester.id,
      });

      const savedBank = await this.bankRepo.save(bank);

      // 4. PROVISION BILLING: snapshot the chosen plan's current catalog
      // terms onto a dedicated subscription row. See BankSubscriptionEntity
      // for why this is a snapshot rather than a live reference to the
      // catalog, and BankSubscriptionService.calculateCharge() for how the
      // resulting charge is derived from usage.
      const subscription = await this.subscriptionService.createForBank(
        savedBank.id,
        planId,
        billingCycle ?? BillingCycle.MONTHLY,
        requester.id,
        promoCode,
      );

      this.logger.log(
        `[TENANT_ONBOARD_SUCCESS]: ${savedBank.name} provisioned with Slug: ${savedBank.slug}`,
      );

      // 5. RETURN SUCCESSFUL RICH RESPONSE
      return {
        success: true,
        message: `Institution '${savedBank.name}' has been successfully provisioned.`,
        data: { ...savedBank, subscription },
      };
    } catch (error) {
      // 🛡️ RE-THROW intentional NestJS exceptions (409 Conflict, 400 Bad Request, etc.)
      if (error instanceof HttpException) throw error;

      // Fallback for Database-level constraint naming violations (The UQ_... error)
      if (error.code === '23505') {
        throw new ConflictException(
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
      throw new InternalServerErrorException(
        'A system error occurred during bank provisioning. Please try again or contact support.',
      );
    }
  }

  /**
   * 📊 FIND ALL: Global list for SUPER_ADMIN
   * 🚀 ADJUSTED: Supports limit/offset for Angular Table performance
   */
  async findAll(
    limit: number = 10,
    offset: number = 0,
    userContext?: UserEntity,
    search?: string,
    isActive?: boolean,
    deploymentStatus?: BankDeploymentStatus,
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

      // Newest-first, matching the sort convention every other primary
      // record list in the app uses (Users, Customers, Accounts,
      // Transactions, Tickets, Loans, System Logs, etc. all order by
      // createdAt DESC) — this used to sort alphabetically by name, which
      // buried freshly-onboarded tenants wherever their name happened to
      // land lexicographically instead of surfacing them at the top.
      query.orderBy('bank.createdAt', 'DESC').take(limit).skip(offset);

      const [banks, total] = await query.getManyAndCount();

      return {
        success: true,
        total,
        data: banks,
      };
    } catch (error) {
      this.logger.error(`[BANK_FIND_ALL_ERROR]: ${getErrorMessage(error)}`);
      throw new InternalServerErrorException(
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
        throw new BadRequestException('Valid Bank Identifier is required.');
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
        throw new NotFoundException(`Bank '${identifier}' not found.`);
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
        throw new ForbiddenException(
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
      throw new InternalServerErrorException('Error fetching bank details.');
    }
  }

  /**
   * 📝 UPDATE: Profile modifications
   */
  async update(id: string, dto: UpdateBankDto, requester: UserEntity) {
    try {
      const result = await this.findOne(id);
      const bank = result.data;

      // 🛡️ EDIT-LOCK GUARD: someone else has this bank's profile open for
      // editing right now.
      await this.recordLockService.checkLock('banks', id, requester, bank.name);

      // 🛡️ SECURITY: Immutable field protection — see `this.immutableFields`
      // for what's blocked and why. A field only counts as a violation if
      // the caller actually tried to CHANGE it (comparing against the
      // current value) — re-submitting the form with its existing values
      // unchanged, which every edit form in this app does for fields it
      // doesn't let the user touch, must not be treated as an attack.
      // Every immutable field is a plain string column, but `key` is only
      // typed as `keyof BankEntity` (not narrowed to the string-valued
      // subset) — comparing via a string/number-only coercion instead of a
      // bare `.toString()` means a future non-string field added to this
      // list fails the comparison safely (never a spurious `[object Object]`
      // match that would silently defeat the guard) rather than crashing.
      const toComparable = (v: unknown): string =>
        typeof v === 'string' || typeof v === 'number'
          ? String(v).toLowerCase()
          : '';
      const violations = this.immutableFields.filter(
        (key) =>
          dto[key as keyof UpdateBankDto] &&
          toComparable(dto[key as keyof UpdateBankDto]) !==
            toComparable(bank[key as keyof BankEntity]),
      );

      if (violations.length > 0) {
        // An attempt to change a regulatory identifier after onboarding is
        // exactly the kind of thing worth a platform-wide monitoring trail
        // (could be a genuine data-entry mistake someone's retrying around,
        // or could be an attempted identity swap on a tenant's own record)
        // — same reasoning as the tenant-bypass alert in findOne() above.
        // 400s aren't in the global exception filter's NOTEWORTHY_4XX set.
        this.systemLogging
          .logError({
            severity: 'WARNING',
            category: 'BUSINESS_LOGIC',
            message: `Attempt to change immutable bank field(s): ${violations.join(', ')}.`,
            operation: 'BanksService.update',
            bankId: id,
            userId: requester.id,
            statusCode: 400,
            context: { fields: violations },
          })
          .catch(() => {});
        throw new BadRequestException(
          `${IMMUTABLE_FIELD_LABELS(violations)} cannot be changed after the bank is onboarded — these are regulatory identifiers locked in at registration. Contact platform support if one was entered incorrectly.`,
        );
      }

      const merged = this.bankRepo.merge(bank, {
        ...dto,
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

      return {
        success: true,
        message: `Institution profile for '${saved.name}' updated successfully.`,
        data: saved,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`[BANK_UPDATE_ERROR]: ${getErrorMessage(error)}`);
      throw new InternalServerErrorException(
        'System error during profile update.',
      );
    }
  }

  /**
   * 🛑 UPDATE STATUS: Boolean Toggle
   */
  async updateStatus(id: string, isActive: boolean, user: UserEntity) {
    try {
      // Passing `user` here (not just the controller's own bankId resolution)
      // is defense in depth — findOne()'s own tenant check is what actually
      // stops a non-platform caller from reaching another bank's row if this
      // service method is ever called from anywhere other than the
      // already-scoped controller route above.
      const result = await this.findOne(id, user);
      const bank = result.data;

      bank.isActive = isActive;
      bank.updatedBy = user.id;
      bank.updater = user; // keep the relation object in sync with the FK just above

      const saved = await this.bankRepo.save(bank);

      this.logger.log(
        `[STATUS_CHANGE]: Bank ${bank.slug} set to ${isActive} by ${user.email}`,
      );

      return {
        success: true,
        message: `Bank '${saved.name}' is now ${saved.isActive ? 'Active' : 'Inactive'}.`,
        data: { id: saved.id, isActive: saved.isActive },
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`[BANK_STATUS_ERROR]: ${getErrorMessage(error)}`);
      throw new InternalServerErrorException(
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

    const activeBranches = await this.branchRepo.find({
      where: { bankId: bank.id, isActive: true },
      select: ['id', 'name'],
    });
    const hasBranch = activeBranches.length > 0;

    let unstaffedBranches: string[] = [];
    if (hasBranch) {
      const staffed = await this.userRepo
        .createQueryBuilder('u')
        .select('u.branchId', 'branchId')
        .where('u.branchId IN (:...ids)', {
          ids: activeBranches.map((b) => b.id),
        })
        .andWhere('u.isActive = true')
        .groupBy('u.branchId')
        .getRawMany();
      const staffedIds = new Set(staffed.map((s) => s.branchId));
      unstaffedBranches = activeBranches
        .filter((b) => !staffedIds.has(b.id))
        .map((b) => b.name);
    }
    const allBranchesStaffed = hasBranch && unstaffedBranches.length === 0;

    // Deliberately excludes platform-level global templates (bankId: null) —
    // this checks whether THIS bank has configured its own product, not
    // whether one happens to be reusable from the platform catalog.
    const [accountProductCount, bankProductCount] = await Promise.all([
      this.accountProductRepo.count({
        where: { bankId: bank.id, isActive: true },
      }),
      this.bankProductRepo.count({
        where: { bankId: bank.id, isActive: true },
      }),
    ]);
    const hasProducts = accountProductCount > 0 || bankProductCount > 0;

    const ranges = await this.numberRangeRepo.find({
      where: { bankId: bank.id, isActive: true },
      select: ['type'],
    });
    const presentTypes = new Set(ranges.map((r) => r.type));
    const missingRangeTypes = this.BASELINE_NUMBER_RANGE_TYPES.filter(
      (t) => !presentTypes.has(t),
    );
    const hasNumberRanges = missingRangeTypes.length === 0;

    // Labels/detail text are composed client-side (translatable) from this
    // structured `meta` — the API only reports counts/facts, never prose.
    const checklist = [
      {
        key: 'BRANCH',
        passed: hasBranch,
        meta: { activeBranchCount: activeBranches.length },
      },
      {
        key: 'BRANCH_STAFF',
        passed: allBranchesStaffed,
        meta: { hasBranch, unstaffedBranchNames: unstaffedBranches },
      },
      {
        key: 'PRODUCTS',
        passed: hasProducts,
        meta: { accountProductCount, bankProductCount },
      },
      {
        key: 'NUMBER_RANGES',
        passed: hasNumberRanges,
        meta: { missingTypes: missingRangeTypes },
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

    return {
      success: true,
      message: `'${saved.name}' has been deployed. Tenants can now start banking activities.`,
      data: {
        deploymentStatus: BankDeploymentStatus.ACTIVE,
        ready: true,
        checklist,
      },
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
  async undeploy(id: string, user: UserEntity) {
    const result = await this.findOne(id, user);
    const bank = result.data;

    if (BankDeployment.getStatus(bank) === BankDeploymentStatus.DRAFT) {
      return {
        success: true,
        message: `'${bank.name}' is already in Draft.`,
        data: { deploymentStatus: BankDeploymentStatus.DRAFT },
      };
    }

    bank.deploymentStatus = BankDeploymentStatus.DRAFT;
    bank.updatedBy = user.id;
    const saved = await this.bankRepo.save(bank);

    this.logger.warn(
      `[BANK_UNDEPLOYED]: ${saved.name} moved back to DRAFT by ${user.email}`,
    );
    // A whole tenant going offline is exactly the kind of thing platform
    // staff monitoring across every bank need to see without having to
    // grep server console output for it.
    this.systemLogging
      .logError({
        severity: 'WARNING',
        category: 'BUSINESS_LOGIC',
        message: `Bank '${saved.name}' undeployed (moved back to Draft) — new banking activity is now blocked.`,
        operation: 'BanksService.undeploy',
        bankId: saved.id,
        userId: user.id,
      })
      .catch(() => {});

    return {
      success: true,
      message: `'${saved.name}' has been moved back to Draft. New customer, account, and loan activity is blocked until it's deployed again.`,
      data: { deploymentStatus: BankDeploymentStatus.DRAFT },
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
        throw new BadRequestException(
          `'${bank.name}' has been deployed and may have real banking activity under it. Deployed institutions cannot be deleted — use Suspend instead to block further activity.`,
        );
      }

      const [branchCount, userCount] = await Promise.all([
        this.branchRepo.count({ where: { bankId: bank.id } }),
        this.userRepo.count({ where: { bankId: bank.id } }),
      ]);

      if (branchCount > 0) {
        throw new ConflictException(
          `Cannot delete '${bank.name}': ${branchCount} branch${branchCount === 1 ? '' : 'es'} still exist under this institution. Remove them first.`,
        );
      }
      if (userCount > 0) {
        throw new ConflictException(
          `Cannot delete '${bank.name}': ${userCount} user${userCount === 1 ? '' : 's'} ${userCount === 1 ? 'is' : 'are'} still assigned to this institution. Remove them first.`,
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

      return { success: true, message: `'${bank.name}' has been deleted.` };
    } catch (error) {
      // Defense-in-depth: if a DB-level FK constraint fires despite the
      // pre-checks above (e.g. a child table this method doesn't know
      // about yet), surface it as a clear conflict rather than a raw 500.
      if (error instanceof HttpException) throw error;
      if (error.code === '23503') {
        throw new ConflictException(
          `Cannot delete this bank: related records still reference it.`,
        );
      }
      this.logger.error(`[BANK_DELETE_ERROR]: ${getErrorMessage(error)}`);
      throw new InternalServerErrorException('Failed to delete bank.');
    }
  }
}
