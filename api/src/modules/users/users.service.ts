import { PlanLimitsService } from '../../common/billing/plan-limits.service';
import { Propagation, runInTransaction } from 'typeorm-transactional';
import { AfterCommit } from '../../common/tenant/after-commit';
import {
  Injectable,
  HttpException,
  Logger,
  forwardRef,
  Inject,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ILike, IsNull, Repository } from 'typeorm';
import { randomInt, randomBytes, createHash } from 'crypto';
import { UserEntity } from './entities/user.entity';
import { BanksService } from '../banks/banks.service';
import { BranchesService } from '../branches/branches.service';
import { BranchEntity } from '../branches/entities/branch.entity';
import { LoanApprovalLimitEntity } from '../loans/entities/loan-approval-limit.entity';
import { RoleEntity } from '../access-control/entities/role.entity';
import { UserRole } from '../access-control/enums/user-role.enum';
import { HierarchyLevel } from './enums/hierarchy-level.enum';
import { getErrorMessage } from '../../common/utils/error-handler.util';
import { ScopeLevel, TenantScope } from '../../common/utils/tenant-scope.util';
import { RoleHierarchy, isPlatformRoleType } from '../../common/utils/role-hierarchy.util';
import { BankDeployment } from '../../common/utils/bank-deployment.util';
import * as bcrypt from 'bcrypt';
import { UpdatePasswordDto } from './dto/update-password.dto';
import { AuditService } from '../audit/audit.service';
import { RecordLockService } from '../record-locks/record-lock.service';
import { PlatformLanguageService } from '../platform-languages/platform-language.service';
import { SystemLoggingService } from '../system-logs/system-logging.service';
import { EntityChangeLogService } from '../../common/services/entity-change-log.service';
import { MailService } from '../../common/mail/mail.service';
import { SmsWhatsappService } from '../../common/sms-whatsapp/sms-whatsapp.service';
import { FeatureAccessService } from '../feature-access/feature-access.service';
import { GlobalSettingsService } from '../global-settings/global-settings.service';
import { codedMessage } from '../../common/utils/coded-message.util';
import {
  sanitizeLocalizedNames,
  USER_LOCALIZABLE_NAME_FIELDS,
} from '../../common/utils/localized-names.util';
import {
  CodedBadRequestException,
  CodedConflictException,
  CodedForbiddenException,
  CodedNotFoundException,
  CodedInternalServerErrorException,
  CodedUnauthorizedException,
} from '../../common/utils/coded-exception.util';
import { MessageCenterService } from '../message-templates/message-center.service';
import { CustomFieldsService } from '../custom-fields/custom-fields.service';
import { CustomFieldEntityType } from '../custom-fields/entities/custom-field-definition.entity';

/**
 * Interface for User Search Filters
 * Aligns with Controller @Query parameters
 */
export interface UserSearchFilters {
  roleId?: string;
  branchId?: string;
  staffId?: string; // 🔍 HDFC Standard lookup
}

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    private readonly planLimits: PlanLimitsService,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @Inject(forwardRef(() => BanksService))
    private readonly bankService: BanksService,
    private readonly branchService: BranchesService,
    @InjectRepository(RoleEntity)
    private readonly roleRepo: Repository<RoleEntity>,
    @InjectRepository(BranchEntity)
    private readonly branchRepo: Repository<BranchEntity>,
    @InjectRepository(LoanApprovalLimitEntity)
    private readonly loanApprovalLimitRepo: Repository<LoanApprovalLimitEntity>,
    private readonly auditService: AuditService,
    private readonly recordLockService: RecordLockService,
    private readonly platformLanguageService: PlatformLanguageService,
    private readonly systemLogging: SystemLoggingService,
    private readonly mailService: MailService,
    private readonly smsWhatsappService: SmsWhatsappService,
    private readonly changeLogService: EntityChangeLogService,
    private readonly featureAccessService: FeatureAccessService,
    private readonly globalSettingsService: GlobalSettingsService,
    private readonly messageCenter: MessageCenterService,
    private readonly customFieldsService: CustomFieldsService,
  ) {}

  /** Save the bank's own custom field values on one staff user. Same reach
   *  rules as editing the profile: own profile, or someone you outrank. */
  async updateCustomFields(id: string, values: Record<string, any>, requester: UserEntity) {
    const user = (await this.findOne(id, requester)).data;
    this.assertCanManageUser(requester, user);
    if (user.id !== requester.id && !TenantScope.isPlatformUser(requester)) {
      RoleHierarchy.assertOutranks(requester.roleType, user.roleType, "modify this user's profile");
    }
    const before = user.customFields ?? {};
    const merged = await this.customFieldsService.mergeAndValidate(
      user.bankId ?? null, CustomFieldEntityType.USER, before, values,
    );
    const next = Object.keys(merged).length ? merged : null;
    await this.userRepo.update({ id }, { customFields: next, updatedBy: requester.id } as any);
    await this.changeLogService.record({
      resource: 'user',
      entityId: id,
      before: { customFields: before },
      after: { customFields: next ?? {} },
      trackedFields: ['customFields'],
      bankId: user.bankId,
      userId: requester.id,
    });
    return { customFields: next };
  }

  // 403s/400s from a privilege-escalation or cross-tenant attempt against a
  // user account aren't in the global exception filter's NOTEWORTHY_4XX set
  // ({408,409,422,429}) — same gap already closed on Banks/Branches this
  // session. Never throws itself.
  private logSecurityEvent(params: {
    message: string;
    operation: string;
    requester: UserEntity;
    statusCode: number;
    context?: Record<string, unknown>;
  }) {
    this.systemLogging
      .logError({
        severity: 'WARNING',
        category: 'BUSINESS_LOGIC',
        message: params.message,
        operation: params.operation,
        bankId: params.requester.bankId ?? null,
        userId: params.requester.id,
        statusCode: params.statusCode,
        context: params.context,
      })
      .catch(() => {});
  }

  /** Throws if `code` isn't a real, currently-active platform language —
   * shared by createUser() (mandatory) and update() (optional, but must be
   * valid if given) so a user's preferences.language can never point at a
   * language the platform doesn't actually support. */
  /**
   * Who may CHANGE another user (edit, switch on/off, reset password, delete,
   * custom values). Branch staff can see every user of their bank, but only
   * a branch manager may change users, and only users of their own branch;
   * head-office users and other branches' users are view-only for them.
   * Platform and bank-level callers keep their existing checks (scope,
   * support grant, rank). Changing yourself is handled by the callers.
   */
  private assertCanManageUser(requester: UserEntity, target: { id: string; branchId: string | null }) {
    if (!requester || target.id === requester.id) return;
    if (TenantScope.getScopeLevel(requester) !== ScopeLevel.BRANCH) return;
    if (requester.roleType !== UserRole.BRANCH_MANAGER || !target.branchId || target.branchId !== requester.branchId) {
      throw new CodedForbiddenException(
        'USERS.BRANCH_MANAGE_ONLY',
        "Only your branch manager can change users, and only users of your own branch. Head office and other branches' users can only be viewed.",
      );
    }
  }

  private async assertValidLanguageCode(code: string): Promise<void> {
    const languages = await this.platformLanguageService.findAll();
    if (!languages.some((l) => l.code === code)) {
      throw new CodedBadRequestException(
        'USERS.INVALID_LANGUAGE_CODE',
        `'${code}' is not a currently active platform language.`,
        { code },
      );
    }
  }

  /**
   * Invariant: the platform must always retain at least one active Super
   * Admin — there's no self-service signup anymore (removed; the only way a
   * Platform Owner ever enters the system is the one-time database seed), so
   * losing the last one would permanently lock everyone out of platform
   * administration. Called before any operation that would remove a Super
   * Admin's ability to act: deleting them, deactivating them, or demoting
   * them to a lesser role. A no-op for anyone who isn't currently an active
   * Platform Owner, since removing/demoting them doesn't change that count.
   */
  private async assertNotLastActivePlatformOwner(
    targetUser: UserEntity,
    action: string,
  ): Promise<void> {
    if (targetUser.roleType !== UserRole.PLATFORM_OWNER || !targetUser.isActive)
      return;
    const activePlatformOwnerCount = await this.userRepo.count({
      where: { roleType: UserRole.PLATFORM_OWNER, isActive: true },
    });
    if (activePlatformOwnerCount <= 1) {
      throw new CodedForbiddenException(
        'USERS.LAST_PLATFORM_OWNER',
        `Cannot ${action} the last remaining active Platform Owner — at least one must always exist to administer the platform.`,
        { action },
      );
    }
  }

  /**
   * Delivers a freshly-created account's welcome message over every channel
   * available — email always (already-working MailService), SMS/WhatsApp
   * when the account has a phone number — gated by two independent
   * switches: a platform-wide master toggle (Global Settings —
   * 'EMAIL_NOTIFICATIONS_ENABLED'/'SMS_NOTIFICATIONS_ENABLED'/
   * 'WHATSAPP_NOTIFICATIONS_ENABLED', default enabled when unset, same
   * convention as 'NOTIFICATIONS_ENABLED' in NotificationsService.notify())
   * and a per-bank exclusion (CONTROLLABLE_FEATURES' 'email-notifications'/
   * 'sms-notifications'/'whatsapp-notifications'). This is a one-time
   * BOOTSTRAP message for an account that doesn't exist yet from the
   * recipient's point of view — deliberately NOT gated on the recipient's
   * own notification_toggles preferences (they can't toggle a preference
   * before they can log in); ongoing notifications elsewhere respect those
   * toggles instead.
   *
   * The normal case now is `setupToken` being set (createUser()'s
   * passwordless branch — see its own comment) — every channel gets the
   * exact same "click here to set your password" link, since there's no
   * password to split across channels at all. The `plaintextPassword`
   * branch only fires for the still-supported (but no longer UI-offered)
   * admin-supplied-password path: there, EMAIL deliberately never includes
   * the password — email is the easiest of the three channels to forward/
   * search/leak, so it only ever carries the login ID + platform link;
   * SMS/WhatsApp — tied to one specific device — do carry it, the same way
   * many banks deliver a first-login OTP/temp-password by SMS but never by
   * email.
   *
   * Never throws — every failed/skipped channel is logged as a WARNING and
   * swallowed, exactly like the mail-delivery branch of
   * resetPasswordForUser() does today.
   */
  /**
   * Sends the welcome message with NO transaction open: talking to a mail
   * server can take a minute, and a transaction left waiting that long is
   * closed by the database (idle_in_transaction_session_timeout), which is
   * how onboarding a bank once failed outright. Each read and log write
   * inside runs and commits on its own.
   */
  private deliverOutsideTransaction(user: UserEntity, password: string | null, setupToken: string | null): void {
    runInTransaction(
      () => this.deliverNewAccountCredentials(user, password, setupToken),
      { propagation: Propagation.NOT_SUPPORTED },
    ).catch((e) => this.logger.warn(`Welcome delivery for ${user.username} failed: ${e?.message ?? e}`));
  }

  private async deliverNewAccountCredentials(
    saved: UserEntity,
    plaintextPassword: string | null,
    setupToken: string | null,
  ): Promise<void> {
    // Wording, language and channels come from the Messages page (the
    // STAFF_WELCOME_* messages, always on). The password goes only by SMS /
    // WhatsApp — the email says it was sent to the phone.
    const loginUrl = (process.env.FRONTEND_URL || 'http://localhost:4200').replace(/\/$/, '');
    const setupUrl = setupToken ? `${loginUrl}/set-password?token=${setupToken}` : '';
    const values: Record<string, unknown> = {
      'staff.name': `${saved.firstName ?? ''} ${saved.lastName ?? ''}`.trim() || saved.username,
      'staff.loginId': saved.username,
      'staff.password': plaintextPassword ?? '',
      'staff.setupLink': setupUrl,
    };
    // Platform staff belong to no bank: the platform is the sender.
    if (!saved.bankId) values['bank.name'] = 'Banking OS';
    const tally = await this.messageCenter.send(
      {
        event: setupToken ? 'STAFF_WELCOME_LINK' : 'STAFF_WELCOME_PASSWORD',
        bankId: saved.bankId ?? null,
        branchId: saved.branchId ?? null,
        to: { userId: saved.id, email: saved.email, phone: saved.phoneNumber },
        values,
        // Older per-purpose SMS templates (MSG91_SMS_TEMPLATE_WELCOME_*) expect these.
        legacyVars: setupToken ? [saved.username, setupUrl] : [saved.username, plaintextPassword ?? '', loginUrl],
      },
      'UsersService.deliverNewAccountCredentials',
    );
    if (!tally.sent && !tally.queued) {
      this.systemLogging
        .logError({
          message: `New-account welcome message for ${saved.username} was not sent on any channel (no email/phone on file, channel switched off, or email/SMS not set up). Give the user their sign-in details another way.`,
          severity: 'WARNING',
          category: 'SYSTEM',
          operation: 'UsersService.deliverNewAccountCredentials',
          userId: saved.id,
          bankId: saved.bankId,
        })
        .catch(() => undefined);
    }
  }

  /**
   * Re-issues a fresh one-time password + 72-hour setup token and resends
   * the "Welcome to Banking OS" message — the fix for a bank admin whose
   * original welcome email (sent from createUser() at onboarding) never
   * arrived. Deliberately narrower than resetPasswordForUser(): no
   * TenantScope.assertPlatformResourceGrant() check, since the whole point
   * is closing a real deadlock — a Bank Admin who never got that first
   * email can also never APPROVE the SupportAccessGrant a Platform Owner
   * would otherwise need just to find their user id (support-access grants
   * are approved bank-side, see SupportAccessService.assertBankDecider()).
   * Callers must independently establish this is legitimately the bank's
   * own admin before calling this — BanksService.resendPrimaryAdminWelcome()
   * does, via the same earliest-BANK_ADMIN-for-this-bank lookup
   * getPrimaryAdmin() uses, gated by the 'banks':'viewAdmin' matrix action
   * rather than a support grant.
   *
   * Sets a fresh plaintext password (not a caller-chosen one) and relies on
   * UserEntity's own @BeforeUpdate hashPassword() hook to hash it on save —
   * same pattern createUser() uses for a fresh account, since conceptually
   * this IS re-doing that same setup-link issuance, not an admin-chosen
   * temp password like resetPasswordForUser().
   */
  async resendWelcomeCredentials(userId: string, requester: UserEntity): Promise<void> {
    const targetUser = await this.userRepo.findOne({ where: { id: userId } });
    if (!targetUser) {
      throw new CodedNotFoundException('USERS.NOT_FOUND_ACCOUNT', 'User account not found.');
    }

    const setupToken = randomBytes(32).toString('hex');
    targetUser.password = randomBytes(32).toString('hex'); // never revealed — real setup happens via the link below
    targetUser.passwordSetupTokenHash = createHash('sha256').update(setupToken).digest('hex');
    targetUser.passwordSetupTokenExpiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);
    targetUser.initialPasswordSet = false;
    targetUser.mustChangePassword = false;
    targetUser.updatedBy = requester.id;
    await this.userRepo.save(targetUser);

    // After commit, never inside the request — see createUser().
    AfterCommit.add(() => this.deliverOutsideTransaction(targetUser, null, setupToken));
  }

  /**
   * CREATE BANK USER (Onboarding)
   * logic: Enforces Tenant Isolation and Banking ID standards.
   */
  async createUser(
    dto: any,
    adminUser: UserEntity,
    options?: { skipPlatformGrantCheck?: boolean; skipReportsToCheck?: boolean; contactOnly?: boolean },
  ) {
    try {
      const { email, roleType, bankId, branchId } = dto;

      const normalizedEmail = email?.toLowerCase().trim();

      // 1. Validation: Identity Conflict — only worth a query when an email
      // was actually provided (optional field); TypeORM drops an undefined
      // key from the WHERE clause rather than filtering on it, so without
      // this guard an email-less onboarding ran an unfiltered "fetch the
      // first user in the table" query every time for no reason.
      if (normalizedEmail) {
        const existing = await this.userRepo.findOne({
          where: { email: normalizedEmail },
        });
        if (existing)
          throw new CodedConflictException('USERS.EMAIL_EXISTS', 'A user with this email already exists.');
      }

      if (!roleType)
        throw new CodedBadRequestException('USERS.ROLE_REQUIRED', 'Role identifier (Slug) is required.');

      // Default language is mandatory at onboarding (see profile.component.ts
      // / auth.service.ts's setLanguageState() for how it's applied on every
      // subsequent login) — stored under preferences.language, same slot the
      // user's own Profile page later reads/writes via self-service.
      const languageCode = dto.preferences?.language;
      if (!languageCode) {
        throw new CodedBadRequestException(
          'USERS.DEFAULT_LANGUAGE_REQUIRED',
          'A default language is required (preferences.language).',
        );
      }
      await this.assertValidLanguageCode(languageCode);

      // 🚀 2. Tenant Lockdown (Moved UP for secure queries)
      // If Platform Owner, they can assign users to ANY bank. Otherwise, lock to Admin's bank.
      const targetBankId = TenantScope.resolveBankScope(adminUser, bankId);
      // 🛡️ PLAN LIMITS — the bank's plan may cap active users.
      if (!options?.contactOnly) await this.planLimits.assertUserAllowed(targetBankId, branchId ?? adminUser.branchId ?? null);

      // 🛡️ Dual-use resource gate — see assertPlatformResourceGrant()'s own
      // doc comment. Skipped only for BanksService's internal first-admin
      // bootstrap call (no grant can exist yet for a bank that was just
      // created in this same request).
      if (!options?.skipPlatformGrantCheck) {
        TenantScope.assertPlatformResourceGrant(adminUser, targetBankId, 'users');
      }

      // 🛡️ 3. Smart Role Lookup (Global OR Tenant-Specific)
      const sanitizedSlug = roleType.toUpperCase().trim();

      const targetRole = await this.roleRepo.findOne({
        where: [
          // Match 1: Is it a custom role for THIS bank?
          {
            role: sanitizedSlug,
            bankId: targetBankId === null ? IsNull() : targetBankId,
          },
          // Match 2: Is it a Global Template provided by the Platform Owner?
          { role: sanitizedSlug, bankId: IsNull() },
        ],
      });

      if (!targetRole) {
        throw new CodedNotFoundException(
          'USERS.ROLE_NOT_AVAILABLE',
          `Role '${sanitizedSlug}' is invalid or not available for your institution.`,
          { role: sanitizedSlug },
        );
      }
      if (!targetRole.isActive) {
        throw new CodedBadRequestException(
          'USERS.ROLE_DISABLED',
          `Role '${targetRole.name}' is disabled and cannot be assigned.`,
          { role: targetRole.name },
        );
      }

      // hierarchyLevel is a derived FACT of bankId/branchId (+ the role's
      // hierarchy.managerTier matrix flag, for the L3-manager/L4-staff split
      // within branch scope), never an independent client input — see
      // RoleHierarchy.computeLevel(). Computed once here, used for every
      // hierarchy-related check/assignment below.
      const computedLevel = RoleHierarchy.computeLevel(
        targetBankId,
        branchId,
        targetRole.permissions?.hierarchy?.managerTier,
      );

      // 4. Security Guard: Prevent non-PlatformOwners from creating PlatformOwners
      if (
        targetRole.role === UserRole.PLATFORM_OWNER &&
        adminUser.roleType !== UserRole.PLATFORM_OWNER
      ) {
        this.logSecurityEvent({
          message: `Privilege escalation attempt: non-Platform-Owner tried to onboard a Platform Owner account.`,
          operation: 'UsersService.createUser',
          requester: adminUser,
          statusCode: 403,
        });
        throw new CodedForbiddenException(
          'USERS.ONLY_PLATFORM_OWNER_CAN_ONBOARD_PLATFORM_OWNER',
          'Security Policy: Only Platform Owners can onboard Platform Owners.',
        );
      }

      // 4a2. 🛡️ Same guard for SUPPORT: it's a bankId-null global-template role
      // like BANK_ADMIN/STAFF, so without this it would otherwise sail through
      // the RANK/hierarchyLevel/tenant-isolation checks below (Support ranks
      // low by design — see role-hierarchy.util.ts — specifically so it can't
      // manage the org chart, but that same low rank means any higher-ranked
      // bank-level user could otherwise "create down" into it). A Support
      // account is a platform identity — onboard it only via a Platform Owner.
      if (
        isPlatformRoleType(targetRole.role) &&
        adminUser.roleType !== UserRole.PLATFORM_OWNER
      ) {
        this.logSecurityEvent({
          message: `Privilege escalation attempt: non-Platform-Owner tried to onboard a Support account.`,
          operation: 'UsersService.createUser',
          requester: adminUser,
          statusCode: 403,
        });
        throw new CodedForbiddenException(
          'USERS.ONLY_PLATFORM_OWNER_CAN_ONBOARD_SUPPORT',
          'Security Policy: Only Platform Owners can onboard Support staff.',
        );
      }

      // 4b. 🛡️ HIERARCHY GUARD: requester must be at least as senior as the role
      // being assigned — peer creation IS allowed (a Bank Admin may onboard
      // another Bank Admin), but nobody may onboard a role above their own
      // (e.g. a Branch Manager onboarding a Bank Admin). Platform users (Super
      // Admin) bypass this entirely — the PLATFORM_OWNER-specific guard above
      // already covers the one case that matters for them.
      if (!TenantScope.isPlatformUser(adminUser)) {
        RoleHierarchy.assertCanCreate(
          adminUser.roleType,
          targetRole.role,
          'onboard a user with this role',
        );

        // 🛡️ 4d. hierarchyLevel is the authorization gate that a bank-custom
        // role's slug can't dodge (an unrecognized slug ranks lowest under
        // assertCanCreate above, but a bank could still explicitly tag a
        // custom role's user record as L1/L2 without this check). A branch
        // user can never provision an L1/L2-tier account, and a bank user can
        // never provision an L1-tier (platform-owner) account, no matter what
        // the chosen role is named.
        RoleHierarchy.assertHierarchyLevelAllows(
          adminUser.hierarchyLevel,
          computedLevel,
          'assign this hierarchy level',
        );
      }

      // 4c. Validate the explicit "reports to" pick — mandatory below L1,
      // except the bootstrap call: a bank's first admin has no one at their
      // own bank to report to yet (skipReportsToCheck, set only by
      // BanksService.onboardTenant()).
      if (!options?.skipReportsToCheck) {
        await this.validateReportsTo(dto.reportsToUserId, {
          bankId: targetBankId,
          subjectHierarchyLevel: computedLevel,
        });
      }

      // 5. Validate UUIDs if provided
      const uuidFields = { bankId: targetBankId, branchId };
      const uuidRegex =
        /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

      for (const [key, value] of Object.entries(uuidFields)) {
        if (value && !uuidRegex.test(value)) {
          throw new CodedBadRequestException(
            'USERS.INVALID_UUID_FIELD',
            `Validation Failed: The field '${key}' must be a valid UUID.`,
            { field: key },
          );
        }
      }

      // 5a. Auditor is branch-level by design (see RoleHierarchy.computeLevel) —
      // a branch must be assigned at onboarding, same as Staff/Branch Manager/
      // Loan/KYC Officer already require.
      if (targetRole.role === UserRole.AUDITOR && !branchId) {
        throw new CodedBadRequestException(
          'USERS.AUDITOR_NEEDS_BRANCH',
          'Branch is mandatory for the Auditor role.',
        );
      }

      // 5b. If a branch is being assigned, it must exist and be operational.
      if (branchId) {
        const branch = await this.branchRepo.findOne({
          where: { id: branchId, bankId: targetBankId ?? undefined },
        });
        if (!branch) {
          throw new CodedNotFoundException(
            'USERS.BRANCH_NOT_FOUND',
            'Selected branch was not found for this bank.',
          );
        }
        // A never-activated branch (activatedAt null) isn't "suspended" —
        // it's still clearing its own deploy checklist, and staffing it is
        // usually exactly what gets it there (see
        // BranchesService.getDeployChecklist()'s STAFF requirement, and
        // create()'s atomic branch+manager provisioning, which creates the
        // manager while the branch is still isActive:false by design).
        // Only a branch that WAS activated and has since been deliberately
        // paused (activatedAt set, isActive false) blocks new assignments.
        if (!branch.isActive && branch.activatedAt) {
          throw new CodedBadRequestException(
            'USERS.BRANCH_SUSPENDED',
            `Cannot assign a user to suspended branch '${branch.name}'.`,
            { name: branch.name },
          );
        }
        // 🛡️ Once a branch HAS activated at least once, adding further
        // staff is a genuine operation like customer/account/loan creation
        // — it now also requires the parent bank to be deployed and active,
        // not just the branch. Deliberately skipped for a never-activated
        // branch (activatedAt null, same condition as the check above) —
        // that's exactly the still-DRAFT-bank, first-branch, first-manager
        // atomic-provisioning case BranchesService.create() depends on;
        // gating it here would recreate the deadlock this session already
        // fixed once (see the comment above).
        if (branch.activatedAt) {
          const bankResult = await this.bankService.findOne(targetBankId as string);
          const bank = bankResult?.data;
          if (bank) BankDeployment.assertBranchOperational(bank, branch);
        }
      }

      // 🚀 6. Dynamic Prefix Logic — initials of each word in the role slug
      // (e.g. BRANCH_MANAGER -> "BM"). A single-word slug (STAFF, AUDITOR,
      // CUSTOMER, or any bank-custom role named without an underscore) would
      // otherwise produce a lone 1-character prefix; generateUniqueUsername()
      // then can't pad it back to 2 chars, so the resulting username fails
      // USERNAME_REGEX (exactly 2 letters + 8 digits) and that account can
      // never log in with its username — only email. Falling back to the
      // slug's first two letters keeps every generated username loggable.
      const initials = targetRole.role
        .split('_')
        .map((w) => w[0])
        .join('')
        .toUpperCase();
      const roleCode =
        initials.length >= 2
          ? initials
          : targetRole.role.substring(0, 2).toUpperCase();
      const dynamicPrefix = targetBankId ? roleCode : roleCode;

      // 7. Generate Identifiers
      const username = await this.generateUniqueUsername(dynamicPrefix);
      const staffId = await this.generateStaffId();

      // 7b. Password — either the caller supplied one directly (kept for
      // API flexibility; no UI offers this anymore) or none was given, in
      // which case a random, nobody-ever-sees-it password is generated and
      // a one-time setup token is issued instead — the new user picks
      // their own real password via the link
      // deliverNewAccountCredentials() sends. See UserEntity.
      // initialPasswordSet's doc comment for why login is blocked (not
      // lockout-counted) until that link is used.
      const initialPasswordSet = !!dto.password;
      let effectivePassword = dto.password;
      let setupToken: string | null = null;
      let passwordSetupTokenHash: string | null = null;
      let passwordSetupTokenExpiresAt: Date | null = null;

      if (!initialPasswordSet) {
        if (!normalizedEmail && !dto.phoneNumber) {
          throw new CodedBadRequestException(
            'USERS.NO_DELIVERY_CHANNEL',
            'Cannot create an account with no password and no email or phone number — there would be no way to deliver a set-your-password link.',
          );
        }
        effectivePassword = randomBytes(32).toString('hex');
        setupToken = randomBytes(32).toString('hex');
        passwordSetupTokenHash = createHash('sha256').update(setupToken).digest('hex');
        passwordSetupTokenExpiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);
      }

      // 7b. The bank's own custom fields for staff users.
      const cleanCustom = options?.contactOnly
        ? {}
        : await this.customFieldsService.cleanForCreate(
            targetBankId || null, CustomFieldEntityType.USER, dto.customFields,
          );

      // 8. Create Entity
      const user = this.userRepo.create({
        ...dto,
        customFields: Object.keys(cleanCustom).length ? cleanCustom : null,
        username,
        staffId,
        email: normalizedEmail,
        bankId: targetBankId || null,
        branchId: branchId || null,
        roleId: targetRole.id, // Foreign Key to the Role entity
        roleType: targetRole.role, // String identifier for Guards
        hierarchyLevel: computedLevel,
        // Not chosen on the form: eligible when the role allows approving.
        isVoucherApprover: dto.isVoucherApprover ?? ((targetRole.permissions as any)?.['general-ledger']?.approveVoucher === true),
        isAdjustmentApprover: dto.isAdjustmentApprover ?? ((targetRole.permissions as any)?.['general-ledger']?.approveAdjustment === true),
        localizedNames: sanitizeLocalizedNames(dto.localizedNames, USER_LOCALIZABLE_NAME_FIELDS),
        // contactOnly: an office-server bank's admin recorded on our cloud —
        // a contact, never a working login here (docs/on-premise.md).
        isActive: !options?.contactOnly,
        password: effectivePassword,
        initialPasswordSet,
        passwordSetupTokenHash,
        passwordSetupTokenExpiresAt,
        // Only force the change-password screen when an admin actually
        // chose this password for them — someone completing the setup-link
        // flow already chose their own, nothing to force-change.
        mustChangePassword: initialPasswordSet,
        createdBy: adminUser.id,
        updatedBy: adminUser.id,
      });

      const saved = (await this.userRepo.save(user)) as unknown as UserEntity;

      // 8b. Deliver the new account's login ID + password (or set-password
      // link) over whichever channels are available — see
      // deliverNewAccountCredentials()'s own comment for why this never
      // blocks/fails account creation.
      // After the account is COMMITTED, and outside the request: mail and
      // SMS are slow, external and allowed to fail. Awaited here, a mail
      // server that took a minute to refuse kept the request's transaction
      // idle past the database's 30s limit — the connection was closed and
      // onboarding a whole bank failed with a 500 for want of an email.
      const deliverPw = initialPasswordSet ? dto.password : null;
      if (!options?.contactOnly) {
        AfterCommit.add(() => this.deliverOutsideTransaction(saved, deliverPw, setupToken));
      }

      // 9. Rich Audit Response
      const auditInfo = {
        firstName: adminUser.firstName,
        lastName: adminUser.lastName,
        role: adminUser.roleType || 'Authorized User',
      };

      // 🛡️ save() returns whatever was assigned before persisting, including
      // select:false columns (that flag only hides them from find/findOne
      // queries, not from an insert's own return value) — spreading `saved`
      // directly would leak the bcrypt password hash and the setup-token's
      // SHA-256 hash in the API response. Strip both explicitly.
      const { password: _password, passwordSetupTokenHash: _tokenHash, ...safeSaved } = saved;
      return {
        success: true,
        ...codedMessage('USERS.ONBOARDED', `User ${saved.firstName} successfully onboarded.`, { firstName: saved.firstName }),
        data: {
          ...safeSaved,
          role: { name: targetRole.name, slug: targetRole.role },
          creator: auditInfo,
        },
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`[CREATE_USER_ERROR]: ${getErrorMessage(error)}`);
      throw new CodedInternalServerErrorException('USERS.ONBOARD_FAILED', 'User onboarding failed.');
    }
  }

  /**
   * ASSIGN ROLE TO USER (Hybrid Lookup)
   * logic: Supports UUID or Slug (e.g., 'BRANCH_MANAGER')
   * Security: Enforces Tenant Isolation and Hierarchy Protection.
   */
  async assignRoleToUser(
    targetUserId: string,
    roleIdentifier: string,
    admin: UserEntity,
  ) {
    // 1. Fetch the target user (Verifying they belong to the same bank)
    const result = await this.findOne(targetUserId, admin);
    const targetUser = result.data;
    this.assertCanManageUser(admin, targetUser);

    // 2. Identify if roleIdentifier is a UUID or a Slug
    const isUuid =
      /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(
        roleIdentifier,
      );

    // 3. Fetch the new role (role slugs are stored uppercase, e.g. 'BANK_ADMIN')
    const newRole = await this.roleRepo.findOne({
      where: isUuid
        ? { id: roleIdentifier }
        : { role: roleIdentifier.toUpperCase().trim() },
    });

    if (!newRole) {
      throw new CodedNotFoundException(
        'USERS.ROLE_ASSIGN_INVALID',
        `Role assignment failed: '${roleIdentifier}' is not a valid role.`,
        { role: roleIdentifier },
      );
    }
    if (!newRole.isActive) {
      throw new CodedBadRequestException(
        'USERS.ROLE_DISABLED',
        `Role '${newRole.name}' is disabled and cannot be assigned.`,
        { role: newRole.name },
      );
    }

    // 4. 🛡️ HIERARCHY GUARD
    // Prevent Bank Admins from assigning a Platform Owner (or Support) role to anyone —
    // both are bankId-null platform identities, not org-chart roles a tenant grants.
    if (
      isPlatformRoleType(newRole.role) &&
      admin.role?.role !== UserRole.PLATFORM_OWNER
    ) {
      this.logger.error(
        `[SECURITY_VIOLATION]: ${admin.email} attempted to assign ${newRole.role} role.`,
      );
      throw new CodedForbiddenException(
        'USERS.CANNOT_ASSIGN_GLOBAL_ROLE',
        'Escalation Denied: You do not have the authority to assign a Global Role.',
      );
    }

    // 4b. 🛡️ RANK GUARD: requester must strictly outrank both the role being granted
    // AND the target user's current role — stops a Branch Manager from promoting
    // themselves (or anyone) to Bank Admin, or from touching an existing Bank Admin.
    if (!TenantScope.isPlatformUser(admin)) {
      RoleHierarchy.assertOutranks(
        admin.roleType,
        newRole.role,
        'assign this role',
      );
      RoleHierarchy.assertOutranks(
        admin.roleType,
        targetUser.roleType,
        "modify this user's role",
      );
    }

    // 5. 🛡️ TENANT ISOLATION
    // Ensure Bank Admins only assign roles that belong to their bank (or Global roles)
    if (admin.role?.role !== UserRole.PLATFORM_OWNER) {
      if (newRole.bankId !== null && newRole.bankId !== admin.bankId) {
        throw new CodedForbiddenException(
          'USERS.ROLE_BELONGS_TO_ANOTHER_BANK',
          'Access Denied: This role belongs to another institution.',
        );
      }
    }

    // 5b. 🛡️ Last-Platform-Owner invariant — only relevant when moving someone AWAY from Platform Owner.
    if (newRole.role !== UserRole.PLATFORM_OWNER) {
      await this.assertNotLastActivePlatformOwner(targetUser, 'demote');
    }

    // 5c. Auditor is branch-level by design (see RoleHierarchy.computeLevel) —
    // this method never touches branchId, so reassigning someone without one
    // to Auditor would otherwise silently create an invalid branch-less Auditor.
    if (newRole.role === UserRole.AUDITOR && !targetUser.branchId) {
      throw new CodedBadRequestException(
        'USERS.AUDITOR_NEEDS_BRANCH_ASSIGN_FIRST',
        'Branch is mandatory for the Auditor role — assign a branch to this user first.',
      );
    }

    // 6. Update and Audit
    targetUser.roleId = newRole.id;
    targetUser.roleType = newRole.role as UserRole; // Keep the enum in sync
    // Resync hierarchyLevel — bankId/branchId are unchanged here, but the
    // L3-manager-vs-L4-staff split depends on the (now new) role's
    // hierarchy.managerTier flag too.
    targetUser.hierarchyLevel = RoleHierarchy.computeLevel(
      targetUser.bankId,
      targetUser.branchId,
      newRole.permissions?.hierarchy?.managerTier,
    );
    targetUser.updatedBy = admin.id;

    try {
      const saved = await this.userRepo.save(targetUser);
      this.logger.log(
        `[ROLE_CHANGE]: ${saved.staffId} updated to ${newRole.name} by ${admin.email}`,
      );

      return {
        success: true,
        ...codedMessage('USERS.ROLE_ASSIGNED', `Role '${newRole.name}' assigned successfully to ${saved.firstName}.`, { role: newRole.name, firstName: saved.firstName }),
        data: {
          staffId: saved.staffId,
          role: newRole.name,
          slug: newRole.role,
        },
      };
    } catch (error) {
      this.logger.error(`[ROLE_ASSIGN_ERROR]: ${getErrorMessage(error)}`);
      throw new CodedInternalServerErrorException('USERS.ROLE_ASSIGN_FAILED', 'Failed to update user role.');
    }
  }
  /**
   * FIND ALL (Multi-Tenant Scoping)
   */
  async findAll(requester: UserEntity, filters: any = {}) {
    // 🚀 1. Default filters to {}
    try {
      // 🚀 2. THE FAIL-FAST GUARD
      // If the controller fails to pass a user, stop immediately.
      if (!requester) {
        throw new CodedUnauthorizedException(
          'USERS.REQUESTER_CONTEXT_MISSING',
          'Access Denied: Requester context is missing.',
        );
      }

      const {
        role,
        branchId,
        staffId,
        isActive,
        search,
        bankId,
        allBranches,
        limit = 20,
        offset = 0,
      } = filters;
      const uuidRegex =
        /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

      const query = this.userRepo
        .createQueryBuilder('user')
        // 1. Select Core User Fields
        .select([
          'user.id',
          'user.firstName',
          'user.lastName',
          'user.email',
          'user.username',
          'user.staffId',
          'user.phoneNumber',
          'user.isActive',
          'user.createdAt',
          'user.roleType',
          // Which bank/branch each user belongs to: the list links to them,
          // and the screen uses it to tell who the viewer may change.
          'user.bankId',
          'user.branchId',
        ])
        // 2. Standard Relations
        .leftJoin('user.role', 'role')
        .addSelect(['role.name'])
        .leftJoin('user.bank', 'bank')
        .addSelect(['bank.name'])
        .leftJoin('user.branch', 'branch')
        .addSelect(['branch.name'])

        // 3. Self-Joins for Creator and Updater
        // id/roleType required by AuditIdentity.resolve() -- see the other
        // fix in this file's findOne() for the full explanation.
        .leftJoin('user.creator', 'creator')
        .addSelect(['creator.id', 'creator.firstName', 'creator.lastName', 'creator.roleType'])

        .leftJoin('user.updater', 'updater')
        .addSelect(['updater.id', 'updater.firstName', 'updater.lastName', 'updater.roleType']);

      // 🛡️ 4. TENANT ISOLATION
      // Now safe because we guaranteed 'requester' exists above
      if (!TenantScope.isPlatformUser(requester)) {
        if (!requester.bankId) {
          throw new CodedForbiddenException(
            'USERS.NOT_LINKED_TO_INSTITUTION',
            'Access Denied: Your account is not linked to an institution.',
          );
        }
        query.andWhere('user.bankId = :myBankId', {
          myBankId: requester.bankId,
        });
      } else if (bankId && uuidRegex.test(bankId)) {
        // A platform caller explicitly asking for one bank's staff — the
        // tenant-scoped case, walled off the same as customers/loans/
        // accounting; only an active support-access grant for THIS bank
        // gets through.
        TenantScope.assertPlatformResourceGrant(requester, bankId, 'users');
      } else {
        // No bankId requested — the platform-native case (Support Team
        // screen, platform-owner accounts). Omitting the filter must NEVER
        // mean "every bank's staff" — that's exactly the leak this closes
        // (previously no WHERE clause ran here at all for a platform
        // caller with no bankId param). See resolveGrantedBankScope()'s own
        // doc comment for the same "omitting bankId ≠ everything" rule
        // applied elsewhere.
        query.andWhere('user.bankId IS NULL');
      }

      // 🛡️ 5. UUID VALIDATION
      if (branchId && !uuidRegex.test(branchId)) {
        throw new CodedBadRequestException(
          'USERS.INVALID_BRANCH_UUID',
          `Invalid Format: '${branchId}' is not a valid Branch UUID.`,
          { branchId },
        );
      }

      // 🔍 6. FILTERS
      if (role) {
        if (uuidRegex.test(role)) {
          query.andWhere('user.roleId = :role', { role });
        } else {
          query.andWhere('role.role = :roleSlug', {
            roleSlug: role.toUpperCase(),
          });
        }
      }

      // Applies the actual bankId narrowing — the grant check for a
      // platform caller already ran above; for a bank-scoped requester
      // this is a no-op (or a harmless empty result) since they're already
      // locked onto their own bankId above.
      if (bankId && uuidRegex.test(bankId))
        query.andWhere('user.bankId = :bankId', { bankId });

      // 🛡️ A branch-tier requester (L3/L4) is always forced onto their own
      // branchId here, regardless of what the client sent (or omitted) —
      // without this, a Branch Manager/Staff member calling this endpoint
      // with no branchId param saw every OTHER branch's staff directory in
      // the same bank, not just their own.
      // Manage Users opts in with allBranches=true: branch staff then see the
      // whole bank (head office + every branch, view-only), still walled to
      // their own bank above. Every other caller (approver pickers, tasks…)
      // stays on the requester's own branch.
      const wholeBank = (allBranches === true || allBranches === 'true')
        && TenantScope.getScopeLevel(requester) === ScopeLevel.BRANCH;
      const resolvedBranchId = wholeBank
        ? (branchId && uuidRegex.test(branchId) ? branchId : null)
        : TenantScope.resolveBranchScope(requester, branchId);
      if (resolvedBranchId) query.andWhere('user.branchId = :branchId', { branchId: resolvedBranchId });
      if (staffId)
        query.andWhere('user.staffId ILIKE :staffId', {
          staffId: `%${staffId}%`,
        });

      if (isActive !== undefined) {
        query.andWhere('user.isActive = :isActive', {
          isActive: isActive === 'true' || isActive === true,
        });
      }

      if (search) {
        query.andWhere(
          '(user.firstName ILIKE :search OR user.lastName ILIKE :search OR user.email ILIKE :search)',
          { search: `%${search}%` },
        );
      }

      // 7. EXECUTION
      const [users, total] = await query
        .orderBy('user.createdAt', 'DESC')
        .take(limit)
        .skip(offset)
        .getManyAndCount();

      return {
        success: true,
        ...codedMessage('USERS.LIST_RETRIEVED', `Successfully retrieved ${total} user(s).`, { count: total }),
        meta: {
          total,
          limit,
          offset,
          hasMore: offset + users.length < total,
          filterContext: TenantScope.isPlatformUser(requester)
            ? 'PLATFORM_LEVEL'
            : 'BANK_LEVEL',
        },
        data: users,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;

      if (error?.code === '22P02') {
        throw new CodedBadRequestException(
          'USERS.INVALID_IDENTIFIER_FORMAT',
          'Database Error: One of the provided identifiers is in an invalid format.',
        );
      }

      this.logger.error(
        `[USER_FIND_ALL_ERROR]: ${getErrorMessage(error) || error}`,
      );
      throw new CodedInternalServerErrorException('USERS.LIST_RETRIEVE_FAILED', 'Failed to retrieve user list.');
    }
  }

  /**
   * FETCH ONE USER (Hybrid Lookup)
   * Supports: UUID (Database) or Staff ID (HDFC/SBI Standard)
   * Security: Includes Bank-Scope protection to prevent cross-tenant data leaks.
   */
  async findOne(identifier: string, requester: UserEntity) {
    try {
      const isUuid =
        /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(
          identifier,
        );
      const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier);

      const query = this.userRepo
        .createQueryBuilder('user')
        // 1. Core User Selection
        .select([
          'user.id',
          'user.firstName',
          'user.middleName',
          'user.lastName',
          'user.email',
          'user.username',
          'user.staffId',
          'user.phoneNumber',
          'user.isActive',
          'user.bankId',
          'user.branchId',
          'user.roleType',
          'user.hierarchyLevel',
          'user.reportsToUserId',
          'user.isLoanApprover',
          'user.isKycApprover',
          'user.isVoucherApprover',
          'user.isAdjustmentApprover',
          'user.isManager',
          'user.preferences',
          'user.customFields',
          'user.createdBy',
          'user.createdAt',
          'user.updatedBy',
          'user.updatedAt',
        ])
        // 2. Joins (Defined ONLY ONCE)
        .leftJoin('user.role', 'role')
        // id/role/isSystemRole are required by the portal's "Reports To" and
        // Security Role editors to match this user's current role against the
        // available-roles list — omitting them left role.id undefined, which
        // made the role dropdown unable to preselect anything in edit mode.
        // permissions is required so update()'s hierarchyLevel recompute can
        // read role.permissions.hierarchy.managerTier even when this request
        // doesn't itself change the role (see the TypeORM explicit-select gotcha
        // this whitelist is prone to — a field silently reads undefined if it's
        // not listed here, no error).
        .addSelect([
          'role.id',
          'role.name',
          'role.role',
          'role.isSystemRole',
          'role.permissions',
        ])

        .leftJoin('user.bank', 'bank')
        .addSelect(['bank.name'])

        .leftJoin('user.branch', 'branch')
        .addSelect(['branch.name'])
        .leftJoin('user.creator', 'creator')
        // id/roleType are required by AuditIdentity.resolve() (see
        // audit-identity.util.ts) to decide whether this actor should be
        // masked as "System" -- without roleType the masking check silently
        // never triggers, the same TypeORM explicit-select gotcha flagged
        // on the role join above.
        .addSelect(['creator.id', 'creator.firstName', 'creator.lastName', 'creator.roleType'])

        // Join 'users' table again as 'updater'
        .leftJoin('user.updater', 'updater')
        .addSelect(['updater.id', 'updater.firstName', 'updater.lastName', 'updater.roleType'])

        // Who this user reports to (for the "Reports To" picker's current-value display)
        .leftJoin('user.reportsToUser', 'reportsToUser')
        .addSelect([
          'reportsToUser.id',
          'reportsToUser.firstName',
          'reportsToUser.lastName',
          'reportsToUser.username',
          'reportsToUser.branchId', // lets the UI build a link to this manager's own detail page
        ]);

      // 🔍 3. Identifier Identification
      if (isUuid) {
        query.where('user.id = :identifier', { identifier });
      } else if (isEmail) {
        query.where('LOWER(user.email) = LOWER(:identifier)', { identifier });
      } else {
        query.where(
          '(user.username ILIKE :identifier OR user.staffId ILIKE :identifier)',
          { identifier: identifier.trim() },
        );
      }

      const user = await query.getOne();

      if (!user) {
        throw new CodedNotFoundException(
          'USERS.PROFILE_NOT_FOUND',
          `User profile '${identifier}' could not be located.`,
          { identifier },
        );
      }

      // 🛡️ 4. TENANT ISOLATION GUARD
      // Note: user.bankId/branchId must be in the .select() list above for this
      // to work. Branch-level, not just bank-level: a Branch Manager/Staff must
      // only reach users in their OWN branch, not every branch of their bank —
      // TenantScope.assertBranchAccess() already correctly no-ops the branch
      // comparison for a bank-level requester (branchId null), so Bank Admin
      // keeps its legitimate bank-wide visibility.
      if (requester) {
        try {
          // Viewing only: branch staff may see every user of their own bank
          // (head office and other branches, read-only). Changing a user is
          // checked separately in assertCanManageUser().
          TenantScope.assertBankAccess(requester, user.bankId, 'this user profile');
          // assertBranchAccess() fully bypasses for platform callers — this
          // is the finer, dual-use-aware gate for the tenant-scoped case
          // (see assertPlatformResourceGrant()'s own doc comment). A no-op
          // for a bankId-null target (Support staff / other platform
          // identities), which stays reachable exactly as before.
          TenantScope.assertPlatformResourceGrant(requester, user.bankId, 'users');
        } catch (e) {
          this.logger.warn(
            `[SECURITY_VIOLATION]: ${requester.email} tried accessing out-of-scope user: ${identifier}`,
          );
          this.logSecurityEvent({
            message: `Tenant bypass attempt: user tried to access a user profile outside their own scope.`,
            operation: 'UsersService.findOne',
            requester,
            statusCode: 403,
            context: { attemptedIdentifier: identifier, targetUserId: user.id },
          });
          throw e;
        }
      }

      return {
        success: true,
        ...codedMessage('USERS.PROFILE_RETRIEVED', 'User profile retrieved successfully.'),
        data: user,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`[USER_FETCH_ERROR]: ${getErrorMessage(error)}`);
      throw new CodedInternalServerErrorException('USERS.FETCH_FAILED', 'Error retrieving user details.');
    }
  }

  /**
   * 🌳 SHOW HIERARCHY: "who reports to whom".
   *  - An explicit Reports To (reportsToUserId) always wins, as long as that
   *    person is active and in the same bank (platform users: also platform).
   *  - Without one: branch staff report to their branch's manager
   *    (Branch.managerId, else the branch's longest-serving L3); a branch
   *    manager reports to the bank's longest-serving bank admin; a bank admin
   *    is the top of the bank. Platform users only have explicit lines - the
   *    platform is never inserted into a bank's chain.
   *  - Direct reports are exactly the people whose manager (by the same rule)
   *    is this person, so the chart up and the chart down always agree.
   */
  private async resolveImmediateManager(
    user: Pick<UserEntity, 'id' | 'reportsToUserId' | 'hierarchyLevel' | 'bankId' | 'branchId'>,
  ): Promise<UserEntity | null> {
    if (user.reportsToUserId) {
      const explicit = await this.userRepo.findOne({
        where: { id: user.reportsToUserId, isActive: true },
      });
      if (explicit && (explicit.bankId ?? null) === (user.bankId ?? null)) return explicit;
    }
    return this.inferredManager(user);
  }

  /** The manager someone has when no (valid) Reports To is set. */
  private async inferredManager(
    user: Pick<UserEntity, 'hierarchyLevel' | 'bankId' | 'branchId'>,
  ): Promise<UserEntity | null> {
    switch (user.hierarchyLevel) {
      case HierarchyLevel.L4_BRANCH_STAFF: {
        if (!user.branchId) return null;
        const branch = await this.branchRepo.findOne({ where: { id: user.branchId } });
        if (branch?.managerId) {
          const named = await this.userRepo.findOne({
            where: { id: branch.managerId, isActive: true, bankId: user.bankId ?? undefined },
          });
          if (named) return named;
        }
        return await this.userRepo.findOne({
          where: { branchId: user.branchId, hierarchyLevel: HierarchyLevel.L3_BRANCH_OWNER, isActive: true },
          order: { createdAt: 'ASC' },
        });
      }
      case HierarchyLevel.L3_BRANCH_OWNER: {
        if (!user.bankId) return null;
        return await this.userRepo.findOne({
          where: { bankId: user.bankId, hierarchyLevel: HierarchyLevel.L2_BANK_OWNER, isActive: true },
          order: { createdAt: 'ASC' },
        });
      }
      default:
        // A bank admin is the top of the bank; platform users are linked only
        // through an explicit Reports To.
        return null;
    }
  }

  async getHierarchy(identifier: string, requester: UserEntity) {
    const result = await this.findOne(identifier, requester);
    const target = result.data;

    const summarize = (u: UserEntity) => ({
      id: u.id,
      firstName: u.firstName,
      middleName: u.middleName,
      lastName: u.lastName,
      email: u.email,
      username: u.username,
      roleType: u.roleType,
      hierarchyLevel: u.hierarchyLevel,
      bankId: u.bankId,
      branchId: u.branchId,
    });
    type Entry = { level: HierarchyLevel; user: ReturnType<typeof summarize> };

    // Upward: a strict single-file chain, immediate manager first.
    const reportsTo: Entry[] = [];
    let cursor: UserEntity = target;
    const seen = new Set<string>([target.id]);
    for (let hops = 0; hops < 8; hops++) {
      const manager = await this.resolveImmediateManager(cursor);
      if (!manager || seen.has(manager.id)) break;
      reportsTo.push({ level: manager.hierarchyLevel as HierarchyLevel, user: summarize(manager) });
      seen.add(manager.id);
      cursor = manager;
    }

    // Downward: everyone whose manager is this person.
    const notCustomer = (u: UserEntity) => u.roleType !== UserRole.CUSTOMER && u.id !== target.id;
    const sameScope = (u: UserEntity) => (u.bankId ?? null) === (target.bankId ?? null);
    const reports = new Map<string, UserEntity>();
    const explicit = await this.userRepo.find({
      where: { reportsToUserId: target.id, isActive: true },
      take: 200,
    });
    explicit.filter((u) => notCustomer(u) && sameScope(u)).forEach((u) => reports.set(u.id, u));

    // People with no (valid) Reports To whose inferred manager is this person.
    const inferredGroup =
      target.hierarchyLevel === HierarchyLevel.L3_BRANCH_OWNER && target.branchId
        ? { hierarchyLevel: HierarchyLevel.L4_BRANCH_STAFF, bankId: target.bankId, branchId: target.branchId }
        : target.hierarchyLevel === HierarchyLevel.L2_BANK_OWNER && target.bankId
          ? { hierarchyLevel: HierarchyLevel.L3_BRANCH_OWNER, bankId: target.bankId, branchId: null as any }
          : null;
    if (inferredGroup) {
      const groupManager = await this.inferredManager(inferredGroup as any);
      if (groupManager?.id === target.id) {
        const candidates = await this.userRepo.find({
          where: {
            bankId: inferredGroup.bankId as string,
            ...(inferredGroup.branchId ? { branchId: inferredGroup.branchId } : {}),
            hierarchyLevel: inferredGroup.hierarchyLevel,
            isActive: true,
          },
          take: 200,
        });
        // A Reports To that points at someone valid (active, same bank)
        // takes them out of the inferred group.
        const pointed = [...new Set(candidates.map((c) => c.reportsToUserId).filter((x): x is string => !!x))];
        const validTargets = new Set(
          pointed.length
            ? (await this.userRepo.find({ where: pointed.map((id) => ({ id, isActive: true, bankId: target.bankId as string })) })).map((u) => u.id)
            : [],
        );
        candidates
          .filter((c) => notCustomer(c) && (!c.reportsToUserId || !validTargets.has(c.reportsToUserId)))
          .forEach((c) => reports.set(c.id, c));
      }
    }

    const directReports: Entry[] = [...reports.values()]
      .sort((a, b) => `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`))
      .map((u) => ({ level: u.hierarchyLevel as HierarchyLevel, user: summarize(u) }));

    return {
      success: true,
      data: { self: summarize(target), reportsTo, directReports },
    };
  }

  /**
   * 🔍 FIND ONE: Fetch specific user profile with strict tenant isolation
   */
  async findBankUser(bankId: string, userId: string, currentUser: UserEntity) {
    try {
      // 🛡️ 1. IAM SECURITY: Cross-Tenant Validation
      // Platform Owners bypass this, but Bank Admins must match the target bankId
      if (
        !TenantScope.isPlatformUser(currentUser) &&
        currentUser.bankId !== bankId
      ) {
        this.logger.warn(
          `[SECURITY_ALERT] User ${currentUser.email} attempted cross-tenant lookup for Bank ID: ${bankId}`,
        );
        this.logSecurityEvent({
          message: `Tenant bypass attempt: user tried to look up users outside their own bank.`,
          operation: 'UsersService.findBankUser',
          requester: currentUser,
          statusCode: 403,
          context: { attemptedBankId: bankId, targetUserId: userId },
        });
        throw new CodedForbiddenException(
          'USERS.CANNOT_VIEW_OTHER_INSTITUTION',
          'Access Denied: You do not have permission to view users for this institution.',
        );
      }

      // 🚀 2. DATABASE FETCH: DB-Level Isolation
      // By forcing `bankId` into the where clause, we mathematically guarantee
      // PostgreSQL will never return a user from another bank, even if the userId is valid.
      const user = await this.userRepo.findOne({
        where: {
          id: userId,
          bankId: bankId, // 👈 Strict Tenant Lock
        },
        relations: ['role', 'reportsToUser', 'creator', 'updater'], // Vital for the UI Role Badges + "Reports To" picker
        select: {
          // 🛡️ Explicitly define selection to ensure password hashes are NEVER sent to the UI
          id: true,
          bankId: true,
          branchId: true,
          firstName: true,
          middleName: true,
          lastName: true,
          email: true,
          username: true,
          staffId: true,
          phoneNumber: true,
          isActive: true,
          roleType: true,
          hierarchyLevel: true,
          reportsToUserId: true,
          isLoanApprover: true,
          isKycApprover: true,
          isVoucherApprover: true,
          isAdjustmentApprover: true,
          isManager: true,
          preferences: true,
          localizedNames: true,
          createdAt: true,
          updatedAt: true,
          role: {
            id: true,
            name: true,
            role: true,
            isSystemRole: true,
          },
          reportsToUser: {
            id: true,
            firstName: true,
            lastName: true,
            username: true,
            branchId: true, // lets the UI build a link to this manager's own detail page
          },
          creator: { id: true, firstName: true, lastName: true, roleType: true },
          updater: { id: true, firstName: true, lastName: true, roleType: true },
        },
      });

      // 3. EXISTENCE CHECK
      if (!user) {
        throw new CodedNotFoundException(
          'USERS.ADMIN_PROFILE_NOT_FOUND',
          'Administrator profile not found within this institution.',
        );
      }

      this.logger.log(
        `[USER_VIEW] ${currentUser.email} accessed profile for ${user.id}`,
      );

      // 4. RETURN STANDARDIZED RESPONSE
      return {
        success: true,
        data: user,
      };
    } catch (error) {
      // Re-throw known NestJS HTTP exceptions (403 Forbidden, 404 NotFound)
      if (error instanceof HttpException) {
        throw error;
      }

      // Catch and obscure database/syntax crashes
      this.logger.error(
        `[USER_VIEW_ERROR]: ${error instanceof Error ? error.message : 'Unknown Error'}`,
        error instanceof Error ? error.stack : undefined,
      );
      throw new CodedInternalServerErrorException(
        'USERS.PROFILE_FETCH_UNEXPECTED_ERROR',
        'An unexpected error occurred while retrieving the user profile.',
      );
    }
  }

  async findBankUsers(
    bankId: string,
    filters: {
      limit: number;
      offset: number;
      search?: string;
      isManager?: boolean;
      hierarchyLevel?: string;
      isActive?: boolean;
    },
  ) {
    const { limit, offset, search, isManager, hierarchyLevel, isActive } =
      filters;

    this.logger.log(`[FETCH_BANK_USERS] Filters: ${JSON.stringify(filters)}`);

    try {
      // 1. Build the query
      const query = this.userRepo
        .createQueryBuilder('user')
        // 🚀 FIX 1: Trim the Role Object
        // Use leftJoin (not AndSelect) and manually specify the fields we want to pull
        .leftJoin('user.role', 'role')
        .leftJoin('user.creator', 'creator')
        .leftJoin('user.updater', 'updater')
        // Bank Admin's own "every user in my bank" view spans every branch —
        // branchId alone (already selected below) is a raw UUID no viewer
        // can place; joining the name is the whole reason branch.name
        // exists as a relation at all.
        .leftJoin('user.branch', 'branch')
        .select([
          'user.id',
          'user.firstName',
          'user.middleName',
          'user.lastName',
          'user.email',
          'user.username',
          'user.staffId',
          'user.phoneNumber',
          'user.bankId',
          'user.branchId',
          'user.isActive',
          'user.isManager',
          'user.hierarchyLevel',
          'user.createdAt',
          'user.updatedAt',
          'user.createdBy',
          'user.updatedBy',
          'user.roleId',
          'user.roleType',
          'role.id',
          'role.name',
          'role.role', // Only these 3 fields! No permissions JSON.
          'branch.id',
          'branch.name',
        ])
        // roleType included on both — required for AuditIdentityInterceptor's
        // masking check to ever trigger at all (see AuditIdentity.resolve()).
        .addSelect([
          'creator.id',
          'creator.firstName',
          'creator.lastName',
          'creator.roleType',
          'updater.id',
          'updater.firstName',
          'updater.lastName',
          'updater.roleType',
        ])
        // L1 (Platform Owner / Platform Owner) accounts always have bankId=null —
        // they're never a member of any one tenant. A Bank Admin's mandatory
        // "Reports To" pick must be an L1, so an L1-scoped search deliberately
        // searches platform-wide instead of scoping to this bank; every other
        // level searches this bank's own roster as before.
        .where(
          hierarchyLevel === 'L1' ? '1=1' : 'user.bankId = :bankId',
          hierarchyLevel === 'L1' ? {} : { bankId },
        );

      // 🚀 Manager-eligibility filter — used by the "Reports To" / branch-manager
      // pickers so they only ever offer users explicitly flagged as eligible,
      // not the entire bank roster.
      if (isManager) {
        query.andWhere('user.isManager = true');
      }

      // Restrict "Reports To" candidates to the exact required hierarchy tier
      // (e.g. only L3 Branch Managers when onboarding an L4 Staff member).
      if (hierarchyLevel) {
        query.andWhere('user.hierarchyLevel = :hierarchyLevel', {
          hierarchyLevel,
        });
      }

      if (isActive !== undefined) {
        query.andWhere('user.isActive = :isActive', { isActive });
      }

      // 🔍 Hacker-Free Search
      if (search) {
        query.andWhere(
          '(user.firstName ILIKE :s OR user.lastName ILIKE :s OR user.email ILIKE :s OR user.staffId ILIKE :s)',
          { s: `%${search}%` },
        );
      }

      // 📊 Pagination & Sorting
      query.orderBy('user.createdAt', 'DESC').take(limit).skip(offset);

      // Fetch the raw data — creator/updater are now real joined relations
      // (see the query above), so AuditIdentityInterceptor masks/trims them
      // globally exactly like every other creator/updater field in the app.
      // This replaces a previous hand-rolled UUID->name string transform
      // that bypassed masking entirely (no roleType fetched, so a Super
      // Admin's name could never have been hidden) and had its own
      // formatting bug (a null middleName rendered as the literal string
      // "null" mid-name).
      const [rawUsers, total] = await query.getManyAndCount();

      return {
        success: true,
        data: rawUsers,
        meta: {
          total,
          limit,
          offset,
          hasMore: offset + rawUsers.length < total,
        },
      };
    } catch (error) {
      this.logger.error(
        `[FETCH_BANK_USERS_ERROR]: ${getErrorMessage(error) || error}`,
      );
      throw new CodedInternalServerErrorException(
        'USERS.BANK_USERS_FETCH_FAILED',
        'Failed to retrieve bank administrators.',
      );
    }
  }
  /**
   * UPDATE USER PROFILE
   * Path: PATCH /users/:id
   * logic: Updates metadata like firstName, lastName, or phoneNumber.
   * Security: Blocks modification of Email, BankId, and Username to preserve audit integrity.
   */

  /**
   * Validates an explicit "reports to" pick before it's persisted. Mandatory
   * for everyone except L1 (Platform Owner — top of the chart, nobody senior
   * to report to):
   *  - required (non-null) for any subjectHierarchyLevel below L1
   *  - can't report to yourself
   *  - the candidate must exist, be active, be flagged isManager, and sit
   *    exactly one hierarchy tier senior to the subject (L4 -> L3, L3 -> L2,
   *    L2 -> L1) — this is the literal "Staff reports to Branch Manager,
   *    Branch Manager reports to Bank Admin, Bank Admin reports to Super
   *    Admin" chain
   *  - must be tenant-reachable (same bank, or platform-level)
   *  - can't create a reporting-chain loop (bounded walk — hierarchy is at
   *    most 4 levels deep, so 10 hops is generous headroom)
   */
  private async validateReportsTo(
    reportsToUserId: string | null | undefined,
    context: {
      selfId?: string;
      bankId: string | null;
      subjectHierarchyLevel?: HierarchyLevel | null;
    },
  ): Promise<void> {
    const isTopOfChart =
      context.subjectHierarchyLevel === HierarchyLevel.L1_PLATFORM_OWNER;

    if (reportsToUserId === undefined || reportsToUserId === null) {
      if (!isTopOfChart && context.subjectHierarchyLevel !== undefined) {
        throw new CodedBadRequestException(
          'USERS.REPORTS_TO_REQUIRED',
          'Reports To is mandatory for this hierarchy level — select who this user reports to.',
        );
      }
      return;
    }

    if (context.selfId && reportsToUserId === context.selfId) {
      throw new CodedBadRequestException('USERS.CANNOT_REPORT_TO_SELF', 'A user cannot report to themself.');
    }

    const candidate = await this.userRepo.findOne({
      where: { id: reportsToUserId },
    });
    if (!candidate || !candidate.isActive) {
      throw new CodedBadRequestException(
        'USERS.MANAGER_INVALID_OR_INACTIVE',
        'The selected manager is invalid or inactive.',
      );
    }

    if (!candidate.isManager) {
      throw new CodedBadRequestException(
        'USERS.MANAGER_NOT_FLAGGED',
        `${candidate.firstName} ${candidate.lastName} is not flagged as a manager — enable "Manager" on their profile first, or pick someone else.`,
        { firstName: candidate.firstName, lastName: candidate.lastName },
      );
    }

    if (candidate.bankId !== null && candidate.bankId !== context.bankId) {
      throw new CodedForbiddenException(
        'USERS.MANAGER_DIFFERENT_INSTITUTION',
        'The selected manager must belong to the same institution.',
      );
    }

    if (context.subjectHierarchyLevel) {
      const requiredLevel = RoleHierarchy.seniorLevelOf(
        context.subjectHierarchyLevel,
      );
      if (requiredLevel && candidate.hierarchyLevel !== requiredLevel) {
        throw new CodedBadRequestException(
          'USERS.MANAGER_WRONG_HIERARCHY_LEVEL',
          `The selected manager must be at hierarchy level ${requiredLevel} (one tier senior) — ${candidate.firstName} ${candidate.lastName} is at ${candidate.hierarchyLevel ?? 'an unset level'}.`,
          { requiredLevel, firstName: candidate.firstName, lastName: candidate.lastName, actualLevel: candidate.hierarchyLevel ?? 'an unset level' },
        );
      }
    }

    if (context.selfId) {
      let cursor: string | null = candidate.reportsToUserId;
      let hops = 0;
      while (cursor && hops < 10) {
        if (cursor === context.selfId) {
          throw new CodedBadRequestException(
            'USERS.REPORTING_CHAIN_LOOP',
            'This selection would create a reporting-chain loop.',
          );
        }
        const next = await this.userRepo.findOne({
          where: { id: cursor },
          select: ['id', 'reportsToUserId'],
        });
        cursor = next?.reportsToUserId ?? null;
        hops++;
      }
    }
  }

  async update(id: string, dto: any, requester: UserEntity) {
    // Profile self-edit goes through here with id === requester.id (allowed).
    // 1. Fetch & Verify (Triggers Tenant Isolation Guard automatically)
    const result = await this.findOne(id, requester);
    const user = result.data;
    this.assertCanManageUser(requester, user);

    // 1a. 🛡️ EDIT-LOCK GUARD: someone else has this profile open for editing
    // right now. Covers all three routes that call this method (admin edit,
    // self-service profile edit, and the nested bank-admin edit route).
    await this.recordLockService.checkLock(
      'users',
      id,
      requester,
      `${user.firstName} ${user.lastName}`.trim(),
    );

    // 1b. 🛡️ RANK GUARD: a requester editing someone else's profile (email included —
    // which could otherwise be swapped to an attacker-controlled address and used
    // with the separate forgot-password flow) must strictly outrank that user.
    if (user.id !== requester.id && !TenantScope.isPlatformUser(requester)) {
      RoleHierarchy.assertOutranks(
        requester.roleType,
        user.roleType,
        "modify this user's profile",
      );
    }

    // `findOne` above eagerly loads the `reportsToUser` relation object. If we
    // leave it in place, TypeORM's save() re-derives the FK column from that
    // (now possibly stale) relation object and silently overwrites whatever we
    // merge into the `reportsToUserId` scalar below — so drop it before merging.
    if ('reportsToUserId' in dto) {
      (user as any).reportsToUser = null;
    }

    // 2. Strip fields that must never be set via this endpoint
    const restrictedFields = ['password', 'staffId', 'bankId'];
    restrictedFields.forEach((field) => delete dto[field]);

    // Snapshot BEFORE roleId/roleType/preferences get resolved/mutated below —
    // the `after` side is read back off the SAVED entity further down instead
    // of off `dto` (which this method deletes/rewrites keys on), so this stays
    // correct regardless of those mutations.
    const trackedFields = Object.keys(dto).filter((f) => (dto as any)[f] !== undefined);
    const beforeSnapshot: Record<string, unknown> = {};
    for (const field of trackedFields) beforeSnapshot[field] = (user as any)[field];

    // 3. IMMUTABILITY GUARD — username is the permanent identifier; email IS now changeable
    const illegalChanges = ['username'].filter(
      (field) => dto[field] && dto[field] !== (user as any)[field],
    );

    if (illegalChanges.length > 0) {
      throw new CodedBadRequestException(
        'USERS.IMMUTABLE_FIELDS',
        `Security Violation: Immutable fields: ${illegalChanges.join(', ')}`,
        { fields: illegalChanges.join(', ') },
      );
    }

    // 4. ROLE RESOLUTION — support both roleId (UUID for custom roles) and roleType (slug)
    if (dto.roleId && dto.roleId !== user.roleId) {
      // Direct UUID assignment — find by id
      const targetRole = await this.roleRepo.findOne({
        where: [
          {
            id: dto.roleId,
            bankId: user.bankId === null ? IsNull() : user.bankId,
          },
          { id: dto.roleId, bankId: IsNull() },
        ],
      });

      if (!targetRole) {
        throw new CodedBadRequestException(
          'USERS.ROLE_ID_NOT_AVAILABLE',
          `The role with ID '${dto.roleId}' is invalid or not available for this institution.`,
          { roleId: dto.roleId },
        );
      }
      if (!targetRole.isActive) {
        throw new CodedBadRequestException(
          'USERS.ROLE_DISABLED',
          `Role '${targetRole.name}' is disabled and cannot be assigned.`,
          { role: targetRole.name },
        );
      }
      if (
        isPlatformRoleType(targetRole.role) &&
        requester.roleType !== UserRole.PLATFORM_OWNER
      ) {
        throw new CodedForbiddenException(
          'USERS.CANNOT_ASSIGN_PLATFORM_ROLE',
          'Security Policy: You do not have clearance to assign Platform Owner or Support roles.',
        );
      }
      if (!TenantScope.isPlatformUser(requester)) {
        RoleHierarchy.assertOutranks(
          requester.roleType,
          targetRole.role,
          'assign this role',
        );
        RoleHierarchy.assertOutranks(
          requester.roleType,
          user.roleType,
          "modify this user's role",
        );
      }

      user.roleId = targetRole.id;
      user.roleType = targetRole.role;
      user.role = targetRole;
      delete dto.roleId;
      delete dto.roleType;
    } else if (dto.roleType && dto.roleType !== user.roleType) {
      const sanitizedSlug = dto.roleType.toUpperCase().trim();

      // Look up the role (Global or Tenant-Specific)
      const targetRole = await this.roleRepo.findOne({
        where: [
          {
            role: sanitizedSlug,
            bankId: user.bankId === null ? IsNull() : user.bankId,
          },
          { role: sanitizedSlug, bankId: IsNull() },
        ],
      });

      if (!targetRole) {
        throw new CodedBadRequestException(
          'USERS.ROLE_SLUG_NOT_AVAILABLE',
          `The role '${sanitizedSlug}' is invalid or not available for this institution.`,
          { role: sanitizedSlug },
        );
      }
      if (!targetRole.isActive) {
        throw new CodedBadRequestException(
          'USERS.ROLE_DISABLED',
          `Role '${targetRole.name}' is disabled and cannot be assigned.`,
          { role: targetRole.name },
        );
      }

      // Prevent Bank Admins from turning themselves or others into Platform Owners
      if (
        isPlatformRoleType(targetRole.role) &&
        requester.roleType !== UserRole.PLATFORM_OWNER
      ) {
        throw new CodedForbiddenException(
          'USERS.CANNOT_ASSIGN_PLATFORM_ROLE',
          'Security Policy: You do not have clearance to assign Platform Owner or Support roles.',
        );
      }
      if (!TenantScope.isPlatformUser(requester)) {
        RoleHierarchy.assertOutranks(
          requester.roleType,
          targetRole.role,
          'assign this role',
        );
        RoleHierarchy.assertOutranks(
          requester.roleType,
          user.roleType,
          "modify this user's role",
        );
      }

      // ✅ Safely apply the Foreign Key and String Identifier
      user.roleId = targetRole.id;
      user.roleType = targetRole.role;
      user.role = targetRole; // Attach object so the response mapper below grabs the new name!

      delete dto.roleType; // Remove from DTO so the blind .merge() below doesn't mess with it
    }

    // 4b. If branchId is being changed, the new branch must exist, belong to
    // this user's bank, and be operational.
    if (dto.branchId && dto.branchId !== user.branchId) {
      const branch = await this.branchRepo.findOne({
        where: { id: dto.branchId, bankId: user.bankId ?? undefined },
      });
      if (!branch) {
        throw new CodedNotFoundException(
          'USERS.BRANCH_NOT_FOUND',
          'Selected branch was not found for this bank.',
        );
      }
      // Same never-activated-vs-suspended distinction as createUser() above.
      if (!branch.isActive && branch.activatedAt) {
        throw new CodedBadRequestException(
          'USERS.ASSIGN_BRANCH_SUSPENDED',
          `Cannot assign this user to suspended branch '${branch.name}'.`,
          { name: branch.name },
        );
      }
      // Same bank-operational extension as createUser() above.
      if (branch.activatedAt && user.bankId) {
        const bankResult = await this.bankService.findOne(user.bankId);
        const bank = bankResult?.data;
        if (bank) BankDeployment.assertBranchOperational(bank, branch);
      }
    }

    // 4c. Auditor is branch-level by design (see RoleHierarchy.computeLevel) —
    // block removing their branch (or reassigning them to Auditor with none).
    const finalRoleType = user.roleType;
    const finalBranchId =
      dto.branchId !== undefined ? dto.branchId : user.branchId;
    if (finalRoleType === UserRole.AUDITOR && !finalBranchId) {
      throw new CodedBadRequestException(
        'USERS.AUDITOR_NEEDS_BRANCH',
        'Branch is mandatory for the Auditor role.',
      );
    }

    // 4d. hierarchyLevel is a derived FACT of bankId/branchId/role — never
    // client-settable (see RoleHierarchy.computeLevel()). Recomputed here using
    // the FINAL role's hierarchy.managerTier flag (user.role is already the
    // full, newly-loaded RoleEntity if this update changed the role above;
    // otherwise it's the one findOne() loaded, which now selects .permissions
    // too) and FINAL branchId (still only in dto until merge() below).
    const computedLevel = RoleHierarchy.computeLevel(
      user.bankId,
      finalBranchId,
      user.role?.permissions?.hierarchy?.managerTier,
    );

    // 🛡️ Same hierarchyLevel gate as onboarding, checked against the computed
    // target level rather than a client-supplied one — closes the old
    // `dto.hierarchyLevel: null` bypass by construction, since there's nothing
    // left for a caller to omit.
    if (!TenantScope.isPlatformUser(requester)) {
      RoleHierarchy.assertHierarchyLevelAllows(
        requester.hierarchyLevel,
        computedLevel,
        'assign this hierarchy level',
      );
    }

    // Validate the explicit "reports to" pick, if this update touches it — uses
    // the computed level so the mandatory-unless-L1 rule and "must report to
    // someone one tier senior" rule reflect the role/branch this update is
    // actually landing on, not the user's pre-update state.
    // DTO classes define every field (ES2022 class fields), so `'x' in dto` is
    // always true; only check a value the caller really sent and changed. An
    // older user with no "reports to" saved can still be edited (other fields)
    // without being forced to pick one.
    if (dto.reportsToUserId !== undefined && (dto.reportsToUserId ?? null) !== (user.reportsToUserId ?? null)) {
      await this.validateReportsTo(dto.reportsToUserId, {
        selfId: user.id,
        bankId: user.bankId,
        subjectHierarchyLevel: computedLevel,
      });
    }

    user.hierarchyLevel = computedLevel;
    delete dto.hierarchyLevel;

    // 5. 🚀 SAFE JSON PREFERENCES MERGE
    if (dto.preferences) {
      // Language is mandatory at onboarding but optional here (most updates
      // don't touch it) — only validated if this particular call is actually
      // changing it, so an admin editing role/reports-to isn't forced to
      // resend a language that's already correctly set.
      if (dto.preferences.language) {
        await this.assertValidLanguageCode(dto.preferences.language);
      }
      // Only keys the caller actually sent: the DTO class instance carries
      // every declared field, unset ones as `undefined`, and spreading those
      // would wipe saved settings (theme, language, sidebar...) on a partial
      // save such as the header's one-click theme switch.
      const sent = Object.fromEntries(
        Object.entries(dto.preferences).filter(([, v]) => v !== undefined),
      );
      dto.preferences = {
        ...(user.preferences || {}),
        ...sent,
      } as any;
    } else {
      delete dto.preferences; // Don't let null/undefined overwrite existing
    }

    // 6. Update Audit Metadata
    user.updatedBy = requester.id;
    user.updatedAt = new Date();

    // Sanitize localizedNames the same way as create() — dto.localizedNames
    // is undefined for most calls (this route serves every profile-field
    // update, not just name corrections), in which case the existing value
    // is preserved rather than wiped.
    if (dto.localizedNames !== undefined) {
      dto.localizedNames = sanitizeLocalizedNames(dto.localizedNames, USER_LOCALIZABLE_NAME_FIELDS);
    } else {
      delete dto.localizedNames;
    }

    // 7. Merge & Save
    const updatedUser = this.userRepo.merge(user, dto);

    try {
      const saved = await this.userRepo.save(updatedUser);

      this.logger.log(
        `[USER_UPDATE]: Profile ${saved.email} updated by ${requester.email}`,
      );
      await this.recordLockService.release('users', id, requester);

      const afterSnapshot: Record<string, unknown> = {};
      for (const field of trackedFields) afterSnapshot[field] = (saved as any)[field];
      await this.changeLogService.record({
        resource: 'user',
        entityId: id,
        before: beforeSnapshot,
        after: afterSnapshot,
        trackedFields,
        bankId: saved.bankId,
        userId: requester.id,
      });

      // 8. 🎯 EFFICIENT RESPONSE MAPPING
      const publicProfile = {
        id: saved.id,
        firstName: saved.firstName,
        middleName: saved.middleName,
        lastName: saved.lastName,
        email: saved.email,
        username: saved.username,
        phoneNumber: saved.phoneNumber,
        staffId: saved.staffId,
        isActive: saved.isActive,
        role: saved.role?.name || saved.roleType, // Dynamically maps the new role name!
        // bankId: saved.bankId,
        // branchId: saved.branchId,
        preferences: saved.preferences,
        updatedAt: saved.updatedAt,
      };

      return {
        success: true,
        ...codedMessage('USERS.PROFILE_UPDATED', 'User profile updated successfully.'),
        data: publicProfile,
      };
    } catch (error) {
      // NOTE: use your getErrorMessage utility if you have it imported!
      this.logger.error(`[UPDATE_ERROR]: ${getErrorMessage(error) || error}`);
      throw new CodedInternalServerErrorException('USERS.PROFILE_UPDATE_FAILED', 'Failed to update user profile.');
    }
  }

  // ==========================================================================
  // 🚨 DELETE USER
  // ==========================================================================
  async remove(id: string, requester: UserEntity) {
    // 1. Fetch the user to ensure they exist
    const targetUser = await this.userRepo.findOne({
      where: { id },
      relations: ['role'], // Pull the role so we can check permissions
    });

    if (!targetUser) {
      throw new CodedNotFoundException('USERS.NOT_FOUND', 'User not found in the system.');
    }

    // 2. 🛡️ Tenant Isolation Security Check
    // Branch-level, not just bank-level — a Branch Manager may only delete
    // users in their OWN branch, not every branch of their bank.
    try {
      TenantScope.assertBranchAccess(
        requester,
        targetUser.bankId,
        targetUser.branchId,
        'users outside your own scope',
      );
      TenantScope.assertPlatformResourceGrant(requester, targetUser.bankId, 'users');
      this.assertCanManageUser(requester, targetUser);
    } catch (e) {
      this.logSecurityEvent({
        message: `Tenant bypass attempt: user tried to delete a user outside their own scope.`,
        operation: 'UsersService.remove',
        requester,
        statusCode: 403,
        context: { targetUserId: targetUser.id },
      });
      throw e;
    }

    // 3. 🛡️ Prevent Self-Deletion
    if (targetUser.id === requester.id) {
      throw new CodedBadRequestException(
        'USERS.CANNOT_DELETE_SELF',
        'You cannot delete your own active session. Ask another administrator to remove your account.',
      );
    }

    // 4. 🛡️ Privilege Guard
    // Prevent Bank Admins from deleting Platform Owners or Support staff — both
    // are bankId-null platform identities that assertBranchAccess above would
    // otherwise let anyone reach (a null targetBankId is treated as
    // unrestricted "global" data by design, which is correct for reference
    // data but not for another platform account).
    if (
      isPlatformRoleType(targetUser.roleType) &&
      requester.roleType !== UserRole.PLATFORM_OWNER
    ) {
      this.logSecurityEvent({
        message: `Privilege escalation attempt: non-Platform-Owner tried to delete a Platform Owner or Support account.`,
        operation: 'UsersService.remove',
        requester,
        statusCode: 403,
        context: { targetUserId: targetUser.id, targetRoleType: targetUser.roleType },
      });
      throw new CodedForbiddenException(
        'USERS.CANNOT_DELETE_PLATFORM_ACCOUNT',
        'Security Policy: You do not have clearance to delete Platform Owner or Support accounts.',
      );
    }

    // 4a. 🛡️ RANK GUARD: only delete strictly lower-ranked users — otherwise a
    // Branch Manager could delete a Bank Admin's account outright. Mirrors
    // resetPasswordForUser/toggleStatus's identical guard.
    if (!TenantScope.isPlatformUser(requester)) {
      RoleHierarchy.assertOutranks(
        requester.roleType,
        targetUser.roleType,
        'delete this user',
      );
    }

    // 4a. 🛡️ Last-Platform-Owner invariant — never let the platform end up with zero.
    await this.assertNotLastActivePlatformOwner(targetUser, 'delete');

    // 4b. 🛡️ Loan-approver check — LoanApprovalLimitEntity.approverId has no
    // onDelete override (default RESTRICT), so deleting a user configured as
    // a branch loan approver would otherwise throw a raw, unhandled DB error.
    const approvalLimitCount = await this.loanApprovalLimitRepo.count({
      where: { approverId: targetUser.id },
    });
    if (approvalLimitCount > 0) {
      throw new CodedConflictException(
        'USERS.IS_LOAN_APPROVER',
        `Cannot delete this user — they are configured as a loan approver for ${approvalLimitCount} branch(es). Remove them from Loan Approval Limits first.`,
        { count: approvalLimitCount },
      );
    }

    // 5. Execute Deletion
    try {
      // Soft delete via plain save(), not softRemove() — UserEntity extends
      // BaseBankingEntity (@DeleteDateColumn), and a hard `remove()` here
      // throws a raw FK-violation 500 for any user who has ever
      // created/updated a role, bank, product, custom field, etc. (every
      // BaseBankingEntity row's createdBy/updatedBy points at users.id with
      // no ON DELETE CASCADE). softRemove() would only persist deletedAt,
      // silently dropping deletedBy, so this sets both and saves directly.
      targetUser.deletedBy = requester.id;
      targetUser.deletedAt = new Date();
      await this.userRepo.save(targetUser);

      this.logger.log(
        `[USER_DELETED]: User ${targetUser.email} was deleted by ${requester.email}`,
      );

      return {
        success: true,
        ...codedMessage('USERS.DELETED', 'User successfully deleted.'),
      };
    } catch (error) {
      this.logger.error(
        `[DELETE_USER_ERROR]: ${getErrorMessage(error) || error}`,
      );
      throw new CodedInternalServerErrorException(
        'USERS.DELETE_FAILED',
        'Failed to delete user due to a system error.',
      );
    }
  }

  /**
   * Shared mutation core behind both resetPasswordForUser() (the general,
   * grant-checked admin flow) and resetPasswordBypassingGrant() (the
   * bank/branch-admin-contact deadlock-breaker below) — generates a fresh
   * temporary password, unlocks the account, forces mustChangePassword, and
   * optionally emails it. Callers own their own authorization checks; this
   * helper does none, by design — it's not reachable directly from a
   * controller.
   */
  private async performPasswordReset(
    targetUser: UserEntity,
    requester: UserEntity,
    notifyByEmail: boolean,
  ): Promise<{ temporaryPassword: string; delivered: boolean }> {
    const temporaryPassword = this.generateTemporaryPassword();
    const hashedNewPassword = await bcrypt.hash(temporaryPassword, 10);
    targetUser.password = hashedNewPassword;
    targetUser.updatedBy = requester.id;
    targetUser.updatedAt = new Date();
    // A fresh admin-issued password IS the unlock action (see UserEntity's
    // isLocked doc comment) — no separate "unlock" endpoint/permission
    // needed. Also forces the recipient to pick their own password on next
    // login rather than keep using this one indefinitely.
    targetUser.isLocked = false;
    targetUser.failedLoginAttempts = 0;
    targetUser.mustChangePassword = true;
    // Doubles as the recovery path for a lost/expired set-your-password
    // invite link (see UserEntity.initialPasswordSet's doc comment) — an
    // admin issuing a fresh password unblocks login the same way it always
    // has, no separate "resend invite" feature needed.
    targetUser.initialPasswordSet = true;
    targetUser.passwordSetupTokenHash = null;
    targetUser.passwordSetupTokenExpiresAt = null;

    await this.userRepo.save(targetUser);

    // The email goes out only after the reset is saved, and never holds the
    // request's transaction open while a slow mail server answers (that
    // released the transaction under it and failed the whole reset).
    const delivered = notifyByEmail && !!targetUser.email;
    if (notifyByEmail && targetUser.email) {
      const to = targetUser.email;
      AfterCommit.add(() => {
        this.mailService
          .send(
            to,
            'Your Banking OS password has been reset',
            `A platform administrator reset your account password.\n\n` +
              `Temporary password: ${temporaryPassword}\n\n` +
              `You will be required to change this password on your next login.`,
          )
          .then((ok) => {
            if (ok) return;
            return this.systemLogging.logError({
              message: `Password reset for ${to} by ${requester.email} — the temporary password could not be emailed (mail not configured or send failed). It was NOT shown to the requester; reset again once mail works.`,
              severity: 'WARNING',
              category: 'SYSTEM',
              operation: 'UsersService.performPasswordReset',
              userId: targetUser.id,
              bankId: targetUser.bankId,
            });
          })
          .catch(() => undefined);
      });
    }

    return { temporaryPassword, delivered };
  }

  /**
   * Bank/branch-admin-contact deadlock-breaker — resets a bank's own Bank
   * Admin (or a branch's own manager) password WITHOUT
   * TenantScope.assertPlatformResourceGrant(), mirroring
   * resendWelcomeCredentials()'s exact reasoning: a locked-out sole admin
   * can never approve the SupportAccessGrant a Platform Owner would
   * otherwise need to reach them. Callers (BanksService.resetPrimaryAdminPassword(),
   * BranchesService.resetPrimaryManagerPassword()) must independently
   * establish this is genuinely that bank/branch's own admin/manager before
   * calling this, via the same earliest-created-for-this-bank/branch lookup
   * getPrimaryAdmin()/getPrimaryManager() use, gated by the 'viewAdmin'
   * matrix action rather than a support grant. Always emails the new
   * temporary password (never returns it) — same non-negotiable rule
   * resetPasswordForUser() applies to every platform-tier requester.
   */
  async resetPasswordBypassingGrant(
    userId: string,
    requester: UserEntity,
    deliver: 'email' | 'screen' = 'email',
  ): Promise<{ delivered: boolean; sentTo: string | null; temporaryPassword: string | null }> {
    const targetUser = await this.userRepo.findOne({ where: { id: userId } });
    if (!targetUser) {
      throw new CodedNotFoundException('USERS.NOT_FOUND_ACCOUNT', 'User account not found.');
    }
    // 'screen' (office servers only, enforced by the caller): no email, the
    // temporary password goes back to the person who reset it, once.
    const { delivered, temporaryPassword } = await this.performPasswordReset(targetUser, requester, deliver === 'email');
    this.logger.log(`[PASSWORD_RESET] ${targetUser.username} reset by ${requester.email} (${deliver})`);
    return {
      delivered,
      sentTo: targetUser.email ? this.maskEmail(targetUser.email) : null,
      temporaryPassword: deliver === 'screen' ? temporaryPassword : null,
    };
  }

  async resetPasswordForUser(
    id: string,
    requester: UserEntity,
    ip: string,
    ua: string,
  ) {
    const targetUser = await this.userRepo.findOne({
      where: { id },
      relations: ['role'],
    });

    if (!targetUser) {
      throw new CodedNotFoundException('USERS.NOT_FOUND_ACCOUNT', 'User account not found.');
    }

    // Branch-level, not just bank-level — see findOne()'s identical fix above
    // for why a Branch Manager must not reach a sibling branch's staff here.
    TenantScope.assertBranchAccess(
      requester,
      targetUser.bankId,
      targetUser.branchId,
      'password resets outside your own scope',
    );
    TenantScope.assertPlatformResourceGrant(requester, targetUser.bankId, 'users');
    this.assertCanManageUser(requester, targetUser);

    if (targetUser.id === requester.id) {
      throw new CodedBadRequestException(
        'USERS.CANNOT_RESET_OWN_PASSWORD',
        'You cannot reset your own password using this flow.',
      );
    }

    if (
      isPlatformRoleType(targetUser.roleType) &&
      requester.roleType !== UserRole.PLATFORM_OWNER
    ) {
      throw new CodedForbiddenException(
        'USERS.CANNOT_RESET_PLATFORM_PASSWORD',
        'Security Policy: You do not have clearance to reset Platform Owner or Support passwords.',
      );
    }

    // 🛡️ RANK GUARD: only reset passwords for strictly lower-ranked users — otherwise
    // a Branch Manager could reset (and thereby take over) a Bank Admin's account.
    if (!TenantScope.isPlatformUser(requester)) {
      RoleHierarchy.assertOutranks(
        requester.roleType,
        targetUser.roleType,
        "reset this user's password",
      );
    }

    const wasLocked = targetUser.isLocked;
    const notifyByEmail = TenantScope.isPlatformUser(requester) && !!targetUser.bankId;
    const { temporaryPassword, delivered } = await this.performPasswordReset(
      targetUser,
      requester,
      notifyByEmail,
    );
    await this.auditService.createLog(
      targetUser.id,
      wasLocked
        ? `Account unlocked and password reset by ${requester.email}`
        : `Password reset by ${requester.email}`,
      ip,
      ua,
    );

    // 🛡️ A platform-scoped requester (no bankId/branchId) resetting a
    // tenant user's password must NEVER receive the plaintext value —
    // returning it here would let a Platform Owner mint a working credential
    // for any Bank Admin and log in as them, silently defeating every RBAC
    // restriction on tenant data regardless of what the permission matrix
    // says. Mail it to the account owner instead; the caller only learns
    // that a reset happened, never the value itself. Bank/branch-tier
    // requesters (handing a temp password to a colleague they already
    // outrank and share a tenant with) are unaffected and keep the
    // existing in-response behavior.
    if (notifyByEmail) {
      const [emailedCode, emailedFallback] = wasLocked
        ? ['USERS.PASSWORD_RESET_UNLOCKED_EMAILED', 'Account unlocked; a new temporary password was generated and emailed to the account owner.']
        : delivered
          ? ['USERS.PASSWORD_RESET_EMAILED', 'Temporary password generated and emailed to the account owner.']
          : ['USERS.PASSWORD_RESET_EMAIL_UNCONFIRMED', 'Temporary password generated, but delivery could not be confirmed — see System Logs.'];
      return {
        success: true,
        ...codedMessage(emailedCode, emailedFallback),
        data: {
          userId: targetUser.id,
          username: targetUser.username,
          wasLocked,
          delivered,
          sentTo: targetUser.email ? this.maskEmail(targetUser.email) : null,
        },
      };
    }

    const [resetCode, resetFallback] = wasLocked
      ? ['USERS.PASSWORD_RESET_UNLOCKED', 'Account unlocked and a new temporary password was generated.']
      : ['USERS.PASSWORD_RESET_GENERATED', 'Temporary password generated successfully.'];
    return {
      success: true,
      ...codedMessage(resetCode, resetFallback),
      data: {
        userId: targetUser.id,
        temporaryPassword,
        username: targetUser.username,
        wasLocked,
      },
    };
  }

  /** user@example.com -> us***@example.com — enough for the requester to
   * recognize the target account without exposing the full address. */
  private maskEmail(email: string): string {
    const [local, domain] = email.split('@');
    if (!domain) return email;
    const visible = local.slice(0, Math.min(2, local.length));
    return `${visible}${'*'.repeat(Math.max(local.length - visible.length, 3))}@${domain}`;
  }

  private generateTemporaryPassword(): string {
    // crypto.randomInt is a CSPRNG — Math.random() is predictable (its internal
    // PRNG state can be reconstructed from a handful of observed outputs) and
    // must never be used to generate anything that doubles as a real credential.
    const charset = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
    const digits = '23456789';
    let randomPart = '';
    for (let i = 0; i < 6; i++) {
      randomPart += charset[randomInt(charset.length)];
    }
    // The fixed "Bank@" prefix already guarantees the uppercase/lowercase/
    // special-char classes AppValidators.PASSWORD_REGEX requires, but nothing
    // above guaranteed a DIGIT ever landed in the random draw — an all-letters
    // result (roughly 1-in-5 odds) silently produced a temp password that
    // failed this app's own login validation, bricking that reset/onboarding
    // until someone noticed. Appending one guaranteed digit closes the gap
    // without shrinking the random part's entropy.
    randomPart += digits[randomInt(digits.length)];
    return `Bank@${randomPart}`;
  }

  async updatePassword(
    id: string,
    updatePasswordDto: UpdatePasswordDto,
    ip: string,
    ua: string,
  ) {
    const { currentPassword, newPassword } = updatePasswordDto;

    const user = await this.userRepo.findOne({
      where: { id },
      select: ['id', 'password', 'mustChangePassword'],
    });

    if (!user) {
      throw new CodedNotFoundException('USERS.NOT_FOUND_ACCOUNT', 'User account not found.');
    }

    const isPasswordValid = await bcrypt.compare(
      currentPassword,
      user.password,
    );
    if (!isPasswordValid) {
      // 🛡️ SECURITY: Log the FAILED attempt too!
      await this.auditService.createLog(
        id,
        'Password Change Failed: Incorrect Current Password',
        ip,
        ua,
      );
      throw new CodedBadRequestException('USERS.INCORRECT_CURRENT_PASSWORD', 'Incorrect current password.');
    }

    const hashedNewPassword = await bcrypt.hash(newPassword, 10);
    user.password = hashedNewPassword;
    // Whatever forced this user in here (initial onboarding or an admin
    // reset) is now satisfied — they've set their own password.
    user.mustChangePassword = false;
    await this.userRepo.save(user);

    // ✅ SUCCESS: Capture the audit log
    await this.auditService.createLog(
      id,
      'Password Updated Successfully',
      ip,
      ua,
    );

    return codedMessage('USERS.PASSWORD_UPDATED', 'Password updated successfully.');
  }

  /**
   * AUTH LOOKUP: Used by JwtStrategy
   */
  async findByEmail(email: string): Promise<UserEntity | null> {
    try {
      // 1. INPUT VALIDATION: Prevent .toLowerCase() on undefined/null
      if (!email || typeof email !== 'string') {
        this.logger.warn(
          `[USER_SEARCH_INVALID]: Attempted to find user with empty or non-string email.`,
        );
        return null;
      }

      // 2. SANITIZATION: Clean the input
      const sanitizedEmail = email.toLowerCase().trim();

      // 3. EXECUTION: DB Query
      const user = await this.userRepo.findOne({
        where: { email: sanitizedEmail },
        select: ['id', 'email', 'password', 'roleId', 'bankId', 'isActive'],
        relations: ['role'],
      });

      if (!user) {
        this.logger.verbose(
          `[USER_NOT_FOUND]: No account exists for ${sanitizedEmail}`,
        );
        return null;
      }

      return user;
    } catch (error) {
      // 4. ERROR WRAPPING: Log the specific database error
      const errorStack = error instanceof Error ? error.stack : undefined;
      this.logger.error(
        `[USER_FETCH_ERROR]: Failed to retrieve user by email. Details: ${getErrorMessage(error)}`,
        errorStack,
      );

      // In production, we throw a generic error to the controller to avoid leaking DB details
      throw new CodedInternalServerErrorException(
        'AUTH.LOGIN_LOOKUP_FAILED',
        'An error occurred while processing your login. Please try again later.',
      );
    }
  }

  async findByUsername(username: string): Promise<UserEntity | null> {
    try {
      if (!username || typeof username !== 'string') {
        this.logger.warn(`[USER_SEARCH_INVALID]: Empty or invalid username.`);
        return null;
      }

      // If your usernames are case-insensitive (like SBI), keep toLowerCase()
      const sanitizedUsername = username.toUpperCase().trim();

      const user = await this.userRepo.findOne({
        where: { username: sanitizedUsername }, // 👈 Query the username column
        select: [
          'id',
          'username',
          'email',
          'password',
          'roleId',
          'bankId',
          'isActive',
          'firstName',
          'lastName',
        ],
        relations: ['role'],
      });

      return user;
    } catch (error) {
      const errorMessage =
        error instanceof Error ? getErrorMessage(error) : String(error);
      const errorStack = error instanceof Error ? error.stack : undefined;
      this.logger.error(`[USER_FETCH_ERROR]: ${errorMessage}`, errorStack);
      throw new CodedInternalServerErrorException('AUTH.LOGIN_LOOKUP_FAILED', 'An error occurred during login.');
    }
  }

  /**
   * TOGGLE USER STATUS (Activate/Deactivate)
   * Path: PATCH /users/:id/status
   * Use Case: Immediate suspension of staff access for security or resignation.
   */
  async toggleStatus(id: string, isActive: boolean, requester: UserEntity) {
    // 1. Fetch the user and verify the requester has tenant authority
    const result = await this.findOne(id, requester);
    const user = result.data;
    this.assertCanManageUser(requester, user);

    // 2. 🛡️ SELF-DEACTIVATION GUARD
    // Prevents an Admin from accidentally disabling their own access.
    if (user.id === requester.id && !isActive) {
      throw new CodedBadRequestException(
        'USERS.CANNOT_DEACTIVATE_SELF',
        'Security Policy: You cannot deactivate your own account. Please contact another administrator.',
      );
    }

    // 3. 🛡️ PLATFORM OWNER / SUPPORT PROTECTION
    // Prevent Bank Admins from (de)activating a Platform Owner or Support account.
    if (
      isPlatformRoleType(user.roleType) &&
      requester.role?.role !== UserRole.PLATFORM_OWNER
    ) {
      throw new CodedForbiddenException(
        'USERS.CANNOT_SUSPEND_PLATFORM_ACCOUNT',
        'Access Denied: You do not have authority to suspend a Platform Owner or Support account.',
      );
    }

    // 3b. 🛡️ Last-Platform-Owner invariant — only relevant when deactivating.
    if (!isActive) {
      await this.assertNotLastActivePlatformOwner(user, 'deactivate');
    }

    // 3c. 🛡️ RANK GUARD: only change status for strictly lower-ranked users —
    // otherwise a Branch Manager could deactivate (or reactivate) a Bank
    // Admin's account. Mirrors resetPasswordForUser's identical guard.
    if (user.id !== requester.id && !TenantScope.isPlatformUser(requester)) {
      RoleHierarchy.assertOutranks(
        requester.roleType,
        user.roleType,
        "change this user's status",
      );
    }

    // 4. Update status and audit trail
    const wasActive = user.isActive;
    if (isActive && !wasActive) await this.planLimits.assertUserAllowed(user.bankId, user.branchId ?? null);
    user.isActive = isActive;
    user.updatedBy = requester.id;

    try {
      const saved = await this.userRepo.save(user);

      this.logger.warn(
        `[STATUS_CHANGE]: User ${user.staffId} (${user.email}) set to ${isActive ? 'ACTIVE' : 'INACTIVE'} by ${requester.email}`,
      );

      await this.changeLogService.record({
        resource: 'user',
        entityId: id,
        before: { isActive: wasActive },
        after: { isActive },
        trackedFields: ['isActive'],
        bankId: saved.bankId,
        userId: requester.id,
      });

      return {
        success: true,
        ...codedMessage(
          isActive ? 'USERS.STATUS_ACTIVATED' : 'USERS.STATUS_SUSPENDED',
          `User account has been ${isActive ? 'activated' : 'suspended'} successfully.`,
        ),
        data: {
          id: saved.id,
          staffId: saved.staffId,
          isActive: saved.isActive,
        },
      };
    } catch (error) {
      this.logger.error(`[STATUS_TOGGLE_ERROR]: ${getErrorMessage(error)}`);
      throw new CodedInternalServerErrorException('USERS.STATUS_UPDATE_FAILED', 'Failed to update user status.');
    }
  }
  // ==========================================================================
  // PRIVATE UTILITIES: Banking ID Generation
  // ==========================================================================

  /**
   * GENERATE STAFF ID: HDFC/SBI Standard
   * Returns a unique 10-digit numeric string. Unlike generateUniqueUsername()
   * just below (which already retries on collision), this previously had NO
   * collision check at all — a collision against the @Unique staffId column
   * would have surfaced as a raw unhandled DB error instead of just
   * regenerating, exactly like the username generator already does.
   */
  private async generateStaffId(): Promise<string> {
    const staffId = Math.floor(
      1000000000 + Math.random() * 9000000000,
    ).toString();
    const exists = await this.userRepo.findOne({ where: { staffId } });
    if (exists) {
      this.logger.warn(`Staff ID Collision: ${staffId}. Regenerating...`);
      return this.generateStaffId();
    }
    return staffId;
  }

  /**
   * GENERATE UNIQUE USERNAME
   * Format: PREFIX_RANDOM (e.g., HDFC_48291)
   */
  private async generateUniqueUsername(prefix: string): Promise<string> {
    // 🛡️ Guard: Ensure prefix is exactly 2 characters
    const safePrefix = (prefix || 'BU').substring(0, 2).toUpperCase();

    // 🎯 Generate exactly 8 digits
    // We use padStart to ensure leading zeros don't make the string shorter than 8
    const randomPart = Math.floor(Math.random() * 100000000)
      .toString()
      .padStart(8, '0');

    const username = `${safePrefix}${randomPart}`;

    // 🔍 Safety: Collision Check
    const exists = await this.userRepo.findOne({ where: { username } });

    if (exists) {
      this.logger.warn(`ID Collision: ${username}. Regenerating...`);
      return this.generateUniqueUsername(safePrefix);
    }

    return username;
  }

  // Omni-Login: matches email, username (2 letters + 8 digits), or staffId (10 digits)
  async findByIdentifier(identifier: string) {
    try {
      return await this.userRepo
        .createQueryBuilder('user')
        .addSelect('user.password')
        .leftJoinAndSelect('user.role', 'role')
        .leftJoinAndSelect('user.bank', 'bank')
        .where(
          'user.email = :id OR user.username = :id OR user.staffId = :id',
          { id: identifier.trim() },
        )
        .getOne();
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : 'Unknown database error';
      this.logger.error(
        `[FIND_USER_ERROR]: Failed to query user by identifier '${identifier}'. Details: ${errorMessage}`,
      );
      throw new CodedInternalServerErrorException(
        'AUTH.CREDENTIAL_LOOKUP_FAILED',
        'A database error occurred while verifying user credentials.',
      );
    }
  }
  // src/modules/users/users.service.ts

  /**
   * 👥 FETCH LOCAL BRANCH STAFF
   * Scoped strictly to the provided Tenant (bankId) AND Branch (branchId)
   */
  async findBranchUsers(
    bankId: string,
    branchId: string,
    query: {
      limit: number;
      offset: number;
      search?: string;
      isManager?: boolean;
      isActive?: boolean;
    },
  ) {
    try {
      const managerFilter = query.isManager ? { isManager: true } : {};
      const activeFilter =
        query.isActive !== undefined ? { isActive: query.isActive } : {};
      let whereClause: any = {
        bankId: bankId,
        branchId: branchId, // 🚀 The critical branch isolation filter
        ...managerFilter,
        ...activeFilter,
      };

      // Apply text search if provided
      if (query.search) {
        const searchTerm = `%${query.search.trim()}%`;
        whereClause = [
          {
            bankId,
            branchId,
            firstName: ILike(searchTerm),
            ...managerFilter,
            ...activeFilter,
          },
          {
            bankId,
            branchId,
            lastName: ILike(searchTerm),
            ...managerFilter,
            ...activeFilter,
          },
          {
            bankId,
            branchId,
            email: ILike(searchTerm),
            ...managerFilter,
            ...activeFilter,
          },
          {
            bankId,
            branchId,
            phoneNumber: ILike(searchTerm),
            ...managerFilter,
            ...activeFilter,
          },
        ];
      }

      const [users, total] = await this.userRepo.findAndCount({
        where: whereClause,
        take: query.limit,
        skip: query.offset,
        order: { createdAt: 'DESC' }, // Newest staff first
        relations: ['role'], // Fetch the role entity to get the name
      });

      // Strip passwords before sending to frontend
      const sanitizedUsers = users.map((user) => {
        const { password: _password, ...safeUser } = user;
        return safeUser;
      });

      return {
        success: true,
        total,
        data: sanitizedUsers,
      };
    } catch (error) {
      this.logger.error(
        `[FETCH_BRANCH_STAFF_ERROR]: ${getErrorMessage(error) || error}`,
      );
      throw new CodedInternalServerErrorException(
        'USERS.BRANCH_STAFF_FETCH_FAILED',
        'Failed to retrieve branch personnel.',
      );
    }
  }

  /** This user's own field-level edit/status-change history, most recent
   * first — see EntityChangeLogEntity's own doc comment. */
  async getChangeLog(
    id: string,
    filters: { limit: number; offset: number; dateFrom?: string; dateTo?: string },
  ) {
    return this.changeLogService.list('user', id, filters);
  }
}
