import { Injectable, Logger, HttpException } from '@nestjs/common';
import { personName } from '../notifications/alert-values';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository, Brackets, In, IsNull } from 'typeorm';
import { CustomerEntity, KycStatus } from './entities/customer.entity';
import { KycApproverEntity } from './entities/kyc-approver.entity';
import { NumberRangeService } from '../number-ranges/number-range.service';
import { DocumentTypeService } from '../master-data/document-type.service';
import { BanksService } from '../banks/banks.service';
import { BranchesService } from '../branches/branches.service';
import { UserEntity } from '../users/entities/user.entity';
import { getErrorMessage } from '../../common/utils/error-handler.util';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { codedMessage } from '../../common/utils/coded-message.util';
import {
  CodedInternalServerErrorException,
  CodedBadRequestException,
  CodedForbiddenException,
  CodedConflictException,
  CodedNotFoundException,
} from '../../common/utils/coded-exception.util';
import { BankDeployment } from '../../common/utils/bank-deployment.util';
import { CustomFieldsService } from '../custom-fields/custom-fields.service';
import { ReferenceValueService } from '../reference-data/reference-value.service';
import { ReferenceListKey } from '../reference-data/entities/reference-list-entry.entity';
import { sanitizeLocalizedNames } from '../../common/utils/localized-names.util';
import { CustomFieldEntityType } from '../custom-fields/entities/custom-field-definition.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { RecordLockService } from '../record-locks/record-lock.service';
import { SystemLoggingService } from '../system-logs/system-logging.service';
import { AccountsService } from '../accounting/accounts.service';
import { EntityChangeLogService } from '../../common/services/entity-change-log.service';
import { BankingMessagesService } from '../message-templates/banking-messages.service';

@Injectable()
export class CustomersService {
  private readonly logger = new Logger(CustomersService.name);

  constructor(
    @InjectRepository(CustomerEntity)
    private readonly customerRepository: Repository<CustomerEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    @InjectRepository(KycApproverEntity)
    private readonly kycApproverRepository: Repository<KycApproverEntity>,
    private readonly nrService: NumberRangeService,
    private readonly masterData: DocumentTypeService,
    private readonly bankService: BanksService,
    private readonly branchService: BranchesService,
    private readonly dataSource: DataSource,
    private readonly customFieldsService: CustomFieldsService,
    private readonly referenceValues: ReferenceValueService,
    private readonly notificationsService: NotificationsService,
    private readonly recordLockService: RecordLockService,
    private readonly systemLogging: SystemLoggingService,
    private readonly accountsService: AccountsService,
    private readonly changeLogService: EntityChangeLogService,
    private readonly bankingMessages: BankingMessagesService,
  ) {}

  // 403s/400s from a cross-tenant or KYC-eligibility violation aren't in
  // the global exception filter's NOTEWORTHY_4XX set ({408,409,422,429}) —
  // same gap already closed on Banks/Branches/Users this session. Never
  // throws itself.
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

  /**
   * 🚀 CREATE: Onboard a new customer under specific bank & branch hierarchy
   */
  async create(dto: any, user: UserEntity) {
    try {
      // 🛡️ 1. IAM GUARD: Identify the target institution context
      const targetBankId = TenantScope.resolveBankScope(user, dto.bankId);

      if (!targetBankId) {
        throw new CodedBadRequestException(
          'CUSTOMERS.BANK_ID_REQUIRED',
          'Institutional Error: Target Bank ID is required.',
        );
      }

      // 🛡️ 2. BANK EXISTENCE GUARD
      const bankResult = (await this.bankService.findOne(
        targetBankId,
        user,
      )) as any;
      const bank = bankResult.data;

      // 🛡️ 2b. SUGGESTED-VALUES GUARD
      // The form offers exactly the values the platform curates; nothing used
      // to stop a direct call storing something else, which would leave a
      // member no report groups and no screen can label. The list is the
      // whitelist — see ReferenceValueService.
      await this.referenceValues.assertAllValid([
        { listKey: ReferenceListKey.CUSTOMER_CATEGORY, value: dto.customerCategory, field: 'customerCategory' },
        { listKey: ReferenceListKey.GENDER, value: dto.gender, field: 'gender' },
        { listKey: ReferenceListKey.MARITAL_STATUS, value: dto.maritalStatus, field: 'maritalStatus' },
        { listKey: ReferenceListKey.OCCUPATION, value: dto.occupation, field: 'occupation' },
      ]);

      // 🛡️ 3. BRANCH VALIDATION
      if (!dto.branchId)
        throw new CodedBadRequestException(
          'CUSTOMERS.BRANCH_REQUIRED',
          'Operational Error: A Home Branch must be assigned.',
        );

      const branchResult = (await this.branchService.findOne(
        dto.bankId,
        dto.branchId,
        user,
      )) as any;
      const branch = branchResult.data;

      if (branch.bankId !== bank.id) {
        throw new CodedForbiddenException(
          'CUSTOMERS.BRANCH_BANK_MISMATCH',
          'Security Violation: Selected branch does not belong to the verified Bank.',
        );
      }

      // 🛡️ Unified bank+branch operational gate — see BankDeployment
      // .assertBranchOperational()'s own doc comment for exactly what it
      // checks and why this replaced the ad hoc bank.isActive/
      // assertDeployed/branch.isActive checks previously inlined here.
      BankDeployment.assertBranchOperational(bank, branch);

      // 🛡️ A branch's activation is permanent even if it later loses every
      // staff member (see assertBranchStaffed()'s own doc comment) — check
      // current staffing separately so onboarding a customer at a branch
      // nobody is actually staffing gets rejected rather than silently
      // succeeding.
      const activeStaffCount = await this.userRepository.count({
        where: { branchId: branch.id, isActive: true },
      });
      BankDeployment.assertBranchStaffed(branch, activeStaffCount > 0);

      // 🛡️ 4. DOCUMENT & KYC VALIDATION (Matches entity fields)
      const docType = this.masterData.getDocumentDetails(
        dto.governmentIdType?.toUpperCase(),
      );
      if (!docType) {
        throw new CodedBadRequestException(
          'CUSTOMERS.DOCUMENT_TYPE_UNSUPPORTED',
          `Compliance Error: Government ID type '${dto.governmentIdType}' is not supported.`,
          { type: dto.governmentIdType },
        );
      }

      if (!dto.governmentId) {
        throw new CodedBadRequestException(
          'CUSTOMERS.GOVERNMENT_ID_REQUIRED',
          'Compliance Error: Government ID identifier value is mandatory.',
        );
      }

      // 🛡️ Mirrors the frontend's dynamic per-document-type pattern check — the
      // Angular form applies `docType.validationRegex` to the field, but that's
      // only ever UX; a direct API call must be held to the same format rule.
      if (docType.validationRegex) {
        let pattern: RegExp;
        try {
          pattern = new RegExp(docType.validationRegex);
        } catch {
          pattern = null as any;
        }
        if (pattern && !pattern.test(dto.governmentId.trim())) {
          throw new CodedBadRequestException(
            'CUSTOMERS.GOVERNMENT_ID_FORMAT_INVALID',
            `Compliance Error: Government ID does not match the expected format for '${docType.name}'.`,
            { name: docType.name },
          );
        }
      }

      // 🛡️ 5. DUPLICATE CHECK — the same ID or PAN anywhere in this bank,
      // deleted customers included (their number is still held). Same rules
      // the add-customer window checks step by step (onboardCheck below), so
      // a direct call can never skip them. `field` lets the window go back to
      // the right step and mark the box.
      const clash = (await this.identityConflicts(bank.id, branch.id, {
        governmentId: dto.governmentId, panNumber: dto.panNumber,
      }))[0];
      if (clash) {
        throw new CodedConflictException(clash.code, clash.message, { ...clash.params, field: clash.field });
      }

      // 🛡️ 6. CUSTOM FIELDS: validate against this bank's registered definitions
      await this.customFieldsService.validateSubmittedValues(
        bank.id,
        CustomFieldEntityType.CUSTOMER,
        dto.metadata,
      );

      // 🛡️ 7. CUSTOMER NUMBER (CIF) GENERATION
      const customerNo = await this.nrService.getNextNumber(
        bank.id,
        'CUSTOMER',
        { branchId: branch.id },
      );

      // 🛡️ 8. KYC APPROVAL ROUTING: if nobody who can act on KYC exists for this
      // customer — no branch-level isKycApprover AND no bank-level fallback
      // staff (TenantScope.isBankWideKycApprover's bank-wide authority) —
      // there's no one to review it, so auto-verify on creation. Otherwise it
      // stays PENDING until either acts via /customers/my-kyc-tasks.
      // Fetched as full records (not just a count) so the same query can also
      // drive the "raised" notification below — this was previously silent:
      // getMyTasks() correctly listed the pending item, but nobody was ever
      // told it existed until someone happened to check that queue. Includes
      // the bank-level fallback so a branch approver later being deactivated/
      // transferred doesn't strand a still-PENDING customer with no one
      // notified — the bank-level user already knows it exists.
      // Routed off the branch's own KYC approval TABLE (kyc_approvers), not
      // the bare isKycApprover profile flag — the flag says who is ELIGIBLE
      // to do KYC work at all, this table says who actually handles this
      // branch. Exactly the split loans draw between isLoanApprover and
      // loan_approval_limits. Scoped to bank AND branch so a customer is only
      // ever routed to that specific bank+branch's approvers, never to
      // everyone bank-wide who happens to carry the flag.
      const branchKycApprovers = await this.kycApproverRepository.find({
        where: { bankId: bank.id, branchId: branch.id, isActive: true },
        select: ['approverId'],
      });
      // Auto-verify is keyed purely on THIS BRANCH's KYC table being empty —
      // exact parity with a loan auto-approving where the branch has no
      // approval table (MakerCheckerService: `approvalLimits.length === 0`).
      // Bank-level staff are deliberately NOT counted as an implicit fallback
      // here: if they were, a bank with any admin could never auto-verify
      // anywhere, which is precisely the behaviour this table replaced. A
      // branch that wants review configures an approver; one that doesn't,
      // doesn't.
      const autoVerify = branchKycApprovers.length === 0;
      // Who to notify about a still-PENDING customer: the branch's own
      // configured approvers, plus bank-level staff (no branch of their own)
      // as a safety net so a branch whose approvers are later deactivated
      // doesn't strand it with nobody told.
      // Only the approvers in the branch's KYC table are told (2026-12-23).
      // Head office is told only when none of those approvers is an active
      // user any more, so a pending customer is never left with nobody told.
      const kycApprovers = autoVerify
        ? []
        : await this.kycAlertRecipients(bank.id, branchKycApprovers.map((a) => a.approverId));

      // 🛡️ 9. PERSISTENCE (Fully aligned with schema columns)
      const customer = this.customerRepository.create({
        ...dto,
        customerNumber: customerNo,
        bankId: bank.id,
        branchId: branch.id,
        governmentId: dto.governmentId.trim().toUpperCase(),
        governmentIdType: docType.id,
        panNumber: dto.panNumber?.trim()
          ? dto.panNumber.trim().toUpperCase()
          : null,
        fatcaCrsDeclaredAt:
          dto.fatcaCrsStatus && dto.fatcaCrsStatus !== 'PENDING'
            ? new Date()
            : null,
        // The name in the society's own script, alongside the Latin one rather
        // than instead of it — checked into a closed set of languages and
        // fields first, since this arrives as free-form JSON from a browser.
        localizedNames: sanitizeLocalizedNames(dto.localizedNames),
        kycStatus: autoVerify ? KycStatus.VERIFIED : KycStatus.PENDING,
        kycVerifiedAt: autoVerify ? new Date() : null,
        isActive: true,
        isBlacklisted: false,
        isLocked: false,
        // Checked by default (see CustomerEntity's own doc comment) — only
        // an explicit `false` from the onboarding form opts out.
        autoCreateSavingsAccount: dto.autoCreateSavingsAccount !== false,
        autoCreateShareAccount: dto.autoCreateShareAccount !== false,
        createdBy: user.id,
        updatedBy: user.id,
      });

      const saved = (await this.customerRepository.save(
        customer,
      )) as unknown as CustomerEntity;

      // Mirrors MakerCheckerService.createRequest()'s notifyApproverId pattern
      // for loans — fired only after save() has actually committed; notify()
      // never throws, so this can't affect the response either way.
      let accountsAutoOpened: string[] = [];
      // The default accounts the teller asked for that could NOT be opened,
      // and why (e.g. the product requires a nominee). Returned so the screen
      // can say so — they used to be dropped with only a server log line,
      // and staff believed the accounts existed.
      let accountsSkipped: { type: string; reason: string }[] = [];
      // Welcome message with the customer's CIF (after the work is saved).
      this.bankingMessages.customerRegistered(saved.bankId, saved.id);
      if (!autoVerify) {
        for (const approver of kycApprovers) {
          await this.notificationsService.notify(approver.id, {
            type: 'KYC_PENDING',
            title: 'New customer awaiting KYC verification',
            message: `${saved.firstName} ${saved.lastName} (CIF ${saved.customerNumber}) is pending KYC verification.`,
            link: '/my-tasks',
            alert: 'INAPP_KYC_PENDING',
            values: { 'alert.name': `${saved.firstName} ${saved.lastName}`.trim(), 'alert.cif': saved.customerNumber, 'alert.by': personName(user) },
          });
          this.bankingMessages.approvalRequested(
            approver.id, `KYC check for ${saved.firstName} ${saved.lastName}`.trim(),
            `New customer CIF ${saved.customerNumber} is waiting for KYC verification.`,
            `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim() || user.username, '/my-tasks',
          );
        }
      } else {
        // KYC is already VERIFIED the instant this customer is created (no
        // approver configured for this branch) — best-effort open the
        // requested default accounts right away instead of leaving them for
        // a manual "New Account" click that'll never come sooner.
        const result = await this.accountsService.autoOpenDefaultAccounts(saved, user);
        accountsAutoOpened = result.opened;
        accountsSkipped = result.skipped;
      }

      const auditInfo = {
        id: user.id,
        firstName: user.firstName,
        lastName: user.lastName,
        role: { name: user.role?.name || 'Authorized User' },
      };

      return {
        success: true,
        statusCode: 201,
        ...codedMessage(
          autoVerify ? 'CUSTOMERS.ONBOARDED_AUTO_VERIFIED' : 'CUSTOMERS.ONBOARDED_PENDING_KYC',
          autoVerify
            ? `Customer ${saved.firstName} onboarded and KYC auto-verified (no approver configured for this branch). CIF: ${saved.customerNumber}`
            : `Customer ${saved.firstName} onboarded and pending KYC verification. CIF: ${saved.customerNumber}`,
          { firstName: saved.firstName, customerNumber: saved.customerNumber },
        ),
        data: saved,
        creator: auditInfo,
        // Not part of the translated `message` (variable-length list of enum
        // values) — the frontend appends its own toast note when non-empty.
        accountsAutoOpened,
        accountsSkipped,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`[CUSTOMER_CREATE_ERROR]: ${getErrorMessage(error)}`);
      throw new CodedInternalServerErrorException(
        'CUSTOMERS.ONBOARD_FAILED',
        'Critical failure during customer onboarding process.',
      );
    }
  }

  /**
   * 🔍 FIND ONE: Search by UUID, Customer Number (CIF), or unique Government ID
   */
  /**
   * Repeats of an ID number or PAN in this bank (every branch, deleted
   * customers included). Names the customer's CIF when they are at this
   * branch, and only the branch otherwise.
   */
  private async identityConflicts(
    bankId: string,
    branchId: string,
    input: { governmentId?: string | null; panNumber?: string | null; excludeId?: string },
  ) {
    const out: { field: string; code: string; message: string; params?: Record<string, string | number> }[] = [];
    const norm = (v?: string | null) => (typeof v === 'string' ? v.replace(/\s+/g, '').toUpperCase() : '');
    const find = async (column: 'governmentId' | 'panNumber', value: string) => {
      const rows = await this.customerRepository.manager.query(
        `SELECT c.id, c."customerNumber", c."branchId", c.deleted_at, b.name AS "branchName"
           FROM customers c LEFT JOIN branches b ON b.id = c."branchId"
          WHERE c."bankId" = $1 AND UPPER(REPLACE(c."${column}", ' ', '')) = $2
            AND ($3::uuid IS NULL OR c.id <> $3::uuid)
          ORDER BY c.deleted_at NULLS FIRST LIMIT 1`,
        [bankId, value, input.excludeId ?? null],
      );
      return rows[0] as { id: string; customerNumber: string; branchId: string; deleted_at: Date | null; branchName: string } | undefined;
    };
    const describe = (field: string, what: 'ID' | 'PAN', hit: NonNullable<Awaited<ReturnType<typeof find>>>) => {
      if (hit.deleted_at) {
        out.push({ field, code: `CUSTOMERS.${what}_TAKEN_DELETED`, params: { customerNumber: hit.customerNumber },
          message: `This ${what === 'ID' ? 'ID number' : 'PAN'} belongs to deleted customer ${hit.customerNumber}. Ask head office before adding them again.` });
      } else if (hit.branchId === branchId) {
        out.push({ field, code: `CUSTOMERS.${what}_TAKEN_HERE`, params: { customerNumber: hit.customerNumber },
          message: `This ${what === 'ID' ? 'ID number' : 'PAN'} is already on customer ${hit.customerNumber} at this branch. Open that customer instead of adding a new one.` });
      } else {
        out.push({ field, code: `CUSTOMERS.${what}_TAKEN_OTHER_BRANCH`, params: { branch: hit.branchName ?? '' },
          message: `This ${what === 'ID' ? 'ID number' : 'PAN'} is already on a customer at ${hit.branchName ?? 'another branch'}. One person is one customer in the bank.` });
      }
    };
    const gid = norm(input.governmentId);
    if (gid) { const hit = await find('governmentId', gid); if (hit) describe('governmentId', 'ID', hit); }
    const pan = norm(input.panNumber);
    if (pan) { const hit = await find('panNumber', pan); if (hit) describe('panNumber', 'PAN', hit); }
    return out;
  }

  /**
   * Checks the add-customer answers step by step, before anything is saved.
   * ID number and PAN repeats block. A phone number other customers already
   * use only comes back as a note: in villages a family often shares one.
   */
  async onboardCheck(
    bankId: string,
    branchId: string,
    input: { governmentId?: string; panNumber?: string; phoneNumber?: string; excludeId?: string },
  ) {
    const conflicts = await this.identityConflicts(bankId, branchId, input);
    const notes: { field: string; code: string; message: string; params?: Record<string, string | number> }[] = [];
    // Compared on the last 10 digits: older records were saved without +91.
    const digits = typeof input.phoneNumber === 'string' ? input.phoneNumber.replace(/\D/g, '') : '';
    const phone = digits.length >= 10 ? digits.slice(-10) : '';
    if (phone) {
      const [row] = await this.customerRepository.manager.query(
        `SELECT COUNT(*)::int AS n FROM customers
          WHERE "bankId" = $1 AND deleted_at IS NULL
            AND RIGHT(regexp_replace(COALESCE("phoneNumber", ''), '\\D', '', 'g'), 10) = $2
            AND ($3::uuid IS NULL OR id <> $3::uuid)`,
        [bankId, phone, input.excludeId ?? null],
      );
      if (row.n > 0) {
        notes.push({ field: 'phoneNumber', code: 'CUSTOMERS.PHONE_SHARED', params: { count: row.n },
          message: `${row.n} other customer(s) already use this phone number. That is fine for one family; check it is not the same person.` });
      }
    }
    return { success: true, data: { ok: conflicts.length === 0, conflicts, notes } };
  }

  /** Counts for the customer list cards (one branch, or the whole bank). */
  async listCounts(bankId: string, branchId?: string) {
    const params: unknown[] = [bankId];
    let where = '"bankId" = $1 AND deleted_at IS NULL';
    if (branchId) { params.push(branchId); where += ' AND "branchId" = $2'; }
    const [row] = await this.customerRepository.manager.query(
      `SELECT COUNT(*)::int AS "all",
              COUNT(*) FILTER (WHERE is_active)::int AS active,
              COUNT(*) FILTER (WHERE NOT is_active)::int AS inactive,
              COUNT(*) FILTER (WHERE "kycStatus" = 'PENDING')::int AS "kycPending",
              COUNT(*) FILTER (WHERE "kycStatus" = 'REJECTED')::int AS "kycRejected",
              COUNT(*) FILTER (WHERE is_blacklisted OR is_locked)::int AS blocked
         FROM customers WHERE ${where}`, params);
    return { success: true, data: row };
  }

  /**
   * Delete a customer entered by mistake. Refused while anything still
   * hangs off the record (accounts, loans): those must be closed and
   * removed first, so no money or history is ever left without its owner.
   * A soft delete — the row stays for the audit trail.
   */
  async remove(bankId: string, branchId: string, id: string, user: UserEntity) {
    TenantScope.assertBranchAccess(user, bankId, branchId, 'customer records for this branch');
    const customer = await this.customerRepository.findOne({ where: { id, bankId, branchId } });
    if (!customer) {
      throw new CodedNotFoundException('CUSTOMERS.RECORD_NOT_FOUND', 'Customer not found.');
    }
    const m = this.customerRepository.manager;
    const [acc] = await m.query(
      `SELECT COUNT(*)::int n FROM accounts WHERE "customerId" = $1 AND deleted_at IS NULL`, [id]);
    if (acc.n > 0) {
      throw new CodedConflictException(
        'CUSTOMERS.HAS_ACCOUNTS',
        `Cannot delete this customer: ${acc.n} account(s) are still in their name. Close and delete those first.`,
        { count: acc.n },
      );
    }
    const [loan] = await m.query(
      `SELECT COUNT(*)::int n FROM loan_applications WHERE "customerId" = $1 AND deleted_at IS NULL`, [id]);
    if (loan.n > 0) {
      throw new CodedConflictException(
        'CUSTOMERS.HAS_LOANS',
        `Cannot delete this customer: ${loan.n} loan application(s) are still on record for them.`,
        { count: loan.n },
      );
    }
    customer.deletedBy = user.id;
    customer.deletedAt = new Date();
    await this.customerRepository.save(customer);
    this.logger.log(`[CUSTOMER_DELETED] ${customer.customerNumber} by ${user.email}`);
    return {
      success: true,
      ...codedMessage('CUSTOMERS.DELETED', `Customer ${customer.customerNumber} deleted.`, { customerNumber: customer.customerNumber }),
    };
  }

  async findOne(identifier: string, user: UserEntity) {
    try {
      const isUuid =
        /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(
          identifier,
        );

      const searchCriteria: any = {};
      if (isUuid) {
        searchCriteria.id = identifier;
      } else if (identifier.includes('-')) {
        // Fallback or pattern identification for structural CIFs (e.g. SBI-CUS-1001)
        searchCriteria.customerNumber = identifier.trim();
      } else {
        searchCriteria.governmentId = identifier.trim().toUpperCase();
      }

      // Explicit select map targeting exact entity columns
      const customer = await this.customerRepository.findOne({
        where: searchCriteria,
        select: {
          id: true,
          bankId: true,
          branchId: true,
          customerNumber: true,
          title: true,
          firstName: true,
          middleName: true,
          lastName: true,
          guardianName: true,
          dateOfBirth: true,
          gender: true,
          maritalStatus: true,
          marriageDate: true,
          occupation: true,
          customerCategory: true,
          email: true,
          phoneNumber: true,
          alternatePhoneNumber: true,
          addressLine1: true,
          addressLine2: true,
          city: true,
          village: true,
          taluk: true,
          state: true,
          country: true,
          pinCode: true,
          isNRI: true,
          kycStatus: true,
          kycVerifiedAt: true,
          kycVerifiedBy: true,
          kycRejectionReason: true,
          governmentIdType: true,
          governmentId: true,
          cKycNumber: true,
          eKycNumber: true,
          gstin: true,
          panNumber: true,
          fatcaCrsStatus: true,
          fatcaCrsDeclaredAt: true,
          isActive: true,
          isBlacklisted: true,
          isLocked: true,
          // Without this the column is written but never read back: an
          // explicit select map is a whitelist, so every new column has to be
          // added here or it silently reads as undefined.
          localizedNames: true,
          documents: true,
          metadata: {
            occupation: true,
            caste: true,
            annualIncome: true,
            riskCategory: true,
            tags: true,
          },
          createdAt: true,
          updatedAt: true,
          bank: { id: true, name: true, slug: true },
          branch: { id: true, name: true, ifsc: true },
          creator: {
            id: true,
            firstName: true,
            lastName: true,
            roleType: true,
            role: { name: true },
          },
          updater: {
            id: true,
            firstName: true,
            lastName: true,
            roleType: true,
            role: { name: true },
          },
          kycVerifier: { id: true, firstName: true, lastName: true, roleType: true },
        },
        relations: [
          'bank',
          'branch',
          'creator',
          'creator.role',
          'updater',
          'updater.role',
          'kycVerifier',
        ],
      });

      if (!customer) {
        throw new CodedNotFoundException(
          'CUSTOMERS.RECORD_NOT_FOUND',
          `Customer record '${identifier}' not found.`,
          { identifier },
        );
      }

      // 🛡️ Multi-Tenant Isolation Enforcement — branch-level, not just
      // bank-level. The controller's own assertBranchAccess check only
      // proves the URL's bankId/branchId belong to the caller; it doesn't
      // stop this lookup from returning a DIFFERENT branch's customer if the
      // :id in the URL happens to belong to one (e.g. a guessed/enumerated
      // customerNumber). TenantScope.assertBranchAccess() correctly no-ops
      // the branch comparison for a bank-level requester, so Bank Admin
      // keeps its legitimate bank-wide visibility.
      try {
        TenantScope.assertBranchAccess(
          user,
          customer.bankId,
          customer.branchId,
          'this customer record',
        );
      } catch (e) {
        this.logger.warn(
          `[SECURITY_ALERT]: User ${user.email} attempted cross-tenant access to Customer ${identifier}`,
        );
        this.logSecurityEvent({
          message: `Tenant bypass attempt: user tried to access a customer record outside their own scope.`,
          operation: 'CustomersService.findOne',
          requester: user,
          statusCode: 403,
          context: { attemptedIdentifier: identifier, customerId: customer.id },
        });
        throw e;
      }

      return { success: true, statusCode: 200, data: customer };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        `[CUSTOMER_FETCH_ERROR]: ${getErrorMessage(error)}`,
        error instanceof Error ? error.stack : '',
      );
      throw new CodedInternalServerErrorException(
        'CUSTOMERS.FETCH_FAILED',
        'An error occurred while retrieving customer details.',
      );
    }
  }

  /**
   * 📝 UPDATE: Modify Core Contact details or Profile Metadata
   */
  async update(id: string, dto: any, user: UserEntity) {
    try {
      const result = await this.findOne(id, user);
      const customer = result.data;

      // 🛡️ 0. EDIT-LOCK GUARD: someone else has this exact profile open for
      // editing right now — reject before touching anything else. See
      // RecordLockService for the friendly "locked by X" message and expiry
      // rules.
      await this.recordLockService.checkLock(
        'customers',
        id,
        user,
        `${customer.firstName} ${customer.lastName}`.trim(),
      );

      // 🛡️ 0b. SUGGESTED-VALUES GUARD — as on create, but passing what this
      // member already holds, so a category the platform has since retired
      // does not make an existing member uneditable.
      await this.referenceValues.assertAllValid([
        { listKey: ReferenceListKey.CUSTOMER_CATEGORY, value: dto.customerCategory, currentValue: customer.customerCategory, field: 'customerCategory' },
        { listKey: ReferenceListKey.GENDER, value: dto.gender, currentValue: customer.gender, field: 'gender' },
        { listKey: ReferenceListKey.MARITAL_STATUS, value: dto.maritalStatus, currentValue: customer.maritalStatus, field: 'maritalStatus' },
        { listKey: ReferenceListKey.OCCUPATION, value: dto.occupation, currentValue: customer.occupation, field: 'occupation' },
      ]);

      // 🛡️ 1. SECURITY STATUS GUARD
      if (customer.isBlacklisted || customer.isLocked || !customer.isActive) {
        const reason = customer.isBlacklisted
          ? 'BLACKLISTED'
          : customer.isLocked
            ? 'LOCKED'
            : 'INACTIVE';
        throw new CodedForbiddenException(
          'CUSTOMERS.UPDATE_DENIED_STATUS',
          `Update Denied: Account status is marked as ${reason}. Profile modifications frozen.`,
          { reason },
        );
      }

      // 🛡️ 2. IMMUTABILITY GUARD (Matches your schema architecture)
      const lockedFields = [
        'bankId',
        'branchId',
        'customerNumber',
        'governmentId',
        'governmentIdType',
      ];
      const illegalChanges = lockedFields.filter(
        (field) =>
          dto[field] !== undefined &&
          dto[field].toString() !== customer[field]?.toString(),
      );

      if (illegalChanges.length > 0) {
        this.logSecurityEvent({
          message: `Attempt to change immutable customer field(s): ${illegalChanges.join(', ')}.`,
          operation: 'CustomersService.update',
          requester: user,
          statusCode: 400,
          context: { customerId: id, fields: illegalChanges },
        });
        throw new CodedBadRequestException(
          'CUSTOMERS.IMMUTABLE_FIELDS',
          `Security Policy: Permanent operational keys (${illegalChanges.join(', ')}) cannot be altered.`,
          { fields: illegalChanges.join(', ') },
        );
      }

      // 🛡️ 2b. A changed PAN must not already be on another customer.
      const newPan = dto.panNumber?.trim() ? dto.panNumber.trim().toUpperCase() : null;
      if (newPan && newPan !== (customer.panNumber ?? '').toUpperCase()) {
        const clash = (await this.identityConflicts(customer.bankId, customer.branchId, { panNumber: newPan, excludeId: customer.id }))[0];
        if (clash) throw new CodedConflictException(clash.code, clash.message, { ...clash.params, field: clash.field });
      }

      // 🛡️ 3. SANITIZATION & METADATA MERGING
      const updatedData = {
        ...dto,
        firstName: dto.firstName?.trim() ?? customer.firstName,
        lastName: dto.lastName?.trim() ?? customer.lastName,
        phoneNumber: dto.phoneNumber?.trim() ?? customer.phoneNumber,
        email: dto.email?.toLowerCase().trim() ?? customer.email,
        panNumber: dto.panNumber?.trim()
          ? dto.panNumber.trim().toUpperCase()
          : customer.panNumber,
        fatcaCrsDeclaredAt:
          dto.fatcaCrsStatus &&
          dto.fatcaCrsStatus !== 'PENDING' &&
          dto.fatcaCrsStatus !== customer.fatcaCrsStatus
            ? new Date()
            : customer.fatcaCrsDeclaredAt,
        // Custom fields: only the sent keys are checked, switched-off fields
        // keep their old value, '' / null clears one (mergeAndValidate).
        metadata: dto.metadata
          ? await this.customFieldsService.mergeAndValidate(
              customer.bankId,
              CustomFieldEntityType.CUSTOMER,
              customer.metadata,
              dto.metadata,
            )
          : customer.metadata,
        // Replaced wholesale per submission rather than merged: the form sends
        // every localizable field it holds, so merging would strand a name the
        // clerk has just cleared. Omitting the key entirely leaves the stored
        // value alone, which is what a partial update from elsewhere expects.
        localizedNames:
          dto.localizedNames === undefined
            ? customer.localizedNames
            : sanitizeLocalizedNames(dto.localizedNames),
        updatedBy: user.id,
        updatedAt: new Date(),
      };

      // Strip keys just in case
      lockedFields.forEach((field) => delete updatedData[field]);

      const trackedFields = Object.keys(dto).filter((f) => !lockedFields.includes(f) && (dto as any)[f] !== undefined);
      const beforeSnapshot: Record<string, unknown> = {};
      for (const field of trackedFields) beforeSnapshot[field] = (customer as any)[field];

      const merged = this.customerRepository.merge(customer, updatedData);
      // merge() keeps the stale `updater` relation findOne() loaded above;
      // left attached, save() derives updated_by's FK from it instead of
      // the updatedBy scalar just set (same bug class fixed in updateStatus()
      // above and in Banks/Branches/Roles).
      delete (merged as any).updater;
      const saved = await this.customerRepository.save(merged);

      // Free the lock immediately on a successful save — the next editor
      // should be able to start right away against this fresh data, not
      // wait out the rest of the TTL.
      await this.recordLockService.release('customers', id, user);

      await this.changeLogService.record({
        resource: 'customer',
        entityId: id,
        before: beforeSnapshot,
        after: dto,
        trackedFields,
        bankId: customer.bankId,
        branchId: customer.branchId,
        userId: user.id,
      });

      return {
        success: true,
        ...codedMessage('CUSTOMERS.PROFILE_UPDATED', `Profile ${saved.customerNumber} updated successfully.`, { customerNumber: saved.customerNumber }),
        data: saved,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`[CUSTOMER_UPDATE_ERROR]: ${getErrorMessage(error)}`);
      throw new CodedInternalServerErrorException(
        'CUSTOMERS.UPDATE_FAILED',
        'Technical failure during profile update execution.',
      );
    }
  }

  /**
   * 📊 FIND ALL: Target institutional index directory with Multi-Column Search
   */
  async findAll(
    user: UserEntity,
    branchId?: string,
    isActive?: boolean,
    search?: string,
    limit = 20,
    offset = 0,
    // Only honored for a platform user drilling into one bank from the
    // global cross-bank view — a non-platform caller is always forced onto
    // their own bankId below regardless of what's passed here, same as the
    // branchId param already is for a branch-scoped viewer elsewhere in the app.
    bankIdFilter?: string,
    kycStatus?: string,
    flag?: string,
  ) {
    try {
      const query = this.customerRepository
        .createQueryBuilder('customer')
        .select([
          'customer.id',
          'customer.bankId',
          'customer.branchId',
          'customer.customerNumber',
          'customer.title',
          'customer.firstName',
          'customer.middleName',
          'customer.lastName',
          // The list renders names in the reader's language too, so it needs
          // the same column the detail page does — an explicit select is a
          // whitelist, and this is the second place a new column had to be
          // added by hand to stop it silently reading as undefined.
          'customer.localizedNames',
          'customer.customerCategory',
          'customer.email',
          'customer.phoneNumber',
          'customer.city',
          'customer.state',
          'customer.kycStatus',
          'customer.governmentIdType',
          'customer.governmentId',
          'customer.isActive',
          'customer.isBlacklisted',
          'customer.isLocked',
          'customer.createdAt',
        ])
        .leftJoin('customer.bank', 'bank')
        .addSelect(['bank.id', 'bank.name'])
        .leftJoin('customer.branch', 'branch')
        .addSelect(['branch.id', 'branch.name', 'branch.ifsc'])
        // id/roleType required by AuditIdentity.resolve() (see
        // audit-identity.util.ts) -- without roleType the Platform-Owner
        // masking check silently never triggers.
        .leftJoin('customer.creator', 'creator')
        .addSelect(['creator.id', 'creator.firstName', 'creator.lastName', 'creator.roleType']);

      // 🛡️ 1. MULTI-TENANT ROUTING ISOLATION — `customers` is a
      // PLATFORM_RESTRICTED_RESOURCE, so a platform caller only reaches
      // this method under an active SupportAccessGrant; resolveGrantedBankScope
      // requires bankIdFilter to be present and cross-checks it against that
      // grant, so an omitted filter can never mean "every bank" here.
      const scopedBankId = TenantScope.isPlatformUser(user)
        ? TenantScope.resolveGrantedBankScope(user, bankIdFilter)
        : user.bankId;
      query.andWhere('customer.bankId = :bankId', { bankId: scopedBankId });

      // 🛡️ 2. HIERARCHICAL MAPPING
      if (branchId)
        query.andWhere('customer.branchId = :branchId', { branchId });
      if (isActive !== undefined)
        query.andWhere('customer.isActive = :isActive', { isActive });
      if (kycStatus)
        query.andWhere('customer.kycStatus = :kycStatus', { kycStatus });
      // "Blocked" card: blacklisted or locked.
      if (flag === 'BLOCKED')
        query.andWhere('(customer.isBlacklisted = true OR customer.isLocked = true)');

      // 🔍 3. FUZZY MATCH ENGINE
      if (search) {
        const searchTerm = `%${search.trim()}%`;
        // Also match the full "First Middle Last" concatenation — a lone
        // firstName/lastName ILIKE never matches a two-word search like
        // "Ananya Iyer" typed the way a user naturally types a full name.
        const fullNameTerm = `%${search.trim().replace(/\s+/g, '%')}%`;
        query.andWhere(
          new Brackets((qb) => {
            qb.where('customer.firstName ILIKE :s', { s: searchTerm })
              .orWhere('customer.lastName ILIKE :s', { s: searchTerm })
              .orWhere('customer.phoneNumber ILIKE :s', { s: searchTerm })
              .orWhere('customer.governmentId ILIKE :s', { s: searchTerm })
              .orWhere('customer.customerNumber ILIKE :s', { s: searchTerm })
              .orWhere('customer.email ILIKE :s', { s: searchTerm })
              .orWhere(
                `CONCAT(customer.firstName, ' ', COALESCE(customer.middleName, ''), ' ', customer.lastName) ILIKE :fn`,
                { fn: fullNameTerm },
              )
              // ...and by the name in the society's own script. Without this a
              // member enrolled in Kannada is unfindable by anyone typing
              // Kannada, and one enrolled in English unfindable by anyone
              // typing Kannada — the two halves of the same roll would not
              // answer the same search box.
              //
              // jsonb_each_text flattens every language's every field to a
              // value, so one clause covers all of them and stays correct when
              // a language is added. Guarded on the column being present, so a
              // row without it never enters the lateral join.
              .orWhere(
                `customer."localizedNames" IS NOT NULL AND EXISTS (
                   SELECT 1
                   FROM jsonb_each(customer."localizedNames") AS lang(code, fields),
                        jsonb_each_text(lang.fields) AS f(field, value)
                   WHERE f.value ILIKE :s
                 )`,
                { s: searchTerm },
              );
          }),
        );
      }

      const [customers, total] = await query
        .orderBy('customer.createdAt', 'DESC')
        // Same-moment imports keep a stable newest-first order.
        .addOrderBy('customer.customerNumber', 'DESC')
        .take(limit)
        .skip(offset)
        .getManyAndCount();

      return {
        success: true,
        statusCode: 200,
        count: customers.length,
        ...codedMessage('CUSTOMERS.LIST_RETRIEVED', `Successfully indexed ${customers.length} records.`, { count: customers.length }),
        meta: {
          total,
          limit,
          offset,
          hasMore: offset + customers.length < total,
        },
        data: customers,
      };
    } catch (error) {
      // Same convention as every other catch block in this file — a
      // deliberate HttpException (e.g. resolveGrantedBankScope() rejecting
      // a platform caller with no bankId) must reach the client as itself,
      // not get flattened into a generic 500. This method's catch was the
      // one holdout missing this check.
      if (error instanceof HttpException) throw error;
      this.logger.error(
        `[CUSTOMER_LIST_ERROR]: ${getErrorMessage(error)}`,
        error instanceof Error ? error.stack : '',
      );
      throw new CodedInternalServerErrorException(
        'CUSTOMERS.LIST_RETRIEVE_FAILED',
        'Failed to compile customer master records directory.',
      );
    }
  }

  /**
   * 🛑 UPDATE STATUS: Process operational override, fraud flags, or manual KYC overrides
   */
  async updateStatus(
    identifier: string,
    statusDto: {
      isActive?: boolean;
      isBlacklisted?: boolean;
      isLocked?: boolean;
    },
    user: UserEntity,
  ) {
    try {
      const result = await this.findOne(identifier, user);
      const customer = result.data;

      this.logger.warn(
        `[STATUS_MUTATION] Context execution by ${user.email} targeting Customer CIF: ${customer.customerNumber}`,
      );

      const beforeStatus = { isActive: customer.isActive, isBlacklisted: customer.isBlacklisted, isLocked: customer.isLocked };

      // 🛡️ 1. APPLY SCHEMATIC MUTATIONS
      if (statusDto.isActive !== undefined)
        customer.isActive = statusDto.isActive;
      if (statusDto.isBlacklisted !== undefined)
        customer.isBlacklisted = statusDto.isBlacklisted;
      if (statusDto.isLocked !== undefined)
        customer.isLocked = statusDto.isLocked;

      // 🛡️ 2. REGULATORY CASCADE RULES
      if (customer.isBlacklisted) {
        customer.isActive = false;
        this.logger.warn(
          `[AML_COMPLIANCE] Auto-Deactivating localized profile ${customer.customerNumber} due to systemic blacklist assignment.`,
        );
      }

      customer.updatedBy = user.id;
      customer.updatedAt = new Date();
      // findOne() above loads the `updater` relation; if left attached,
      // TypeORM derives updated_by's FK from that STALE object on save()
      // and silently discards the updatedBy scalar assignment above (same
      // bug class already fixed in Banks/Branches/Roles).
      delete (customer as any).updater;

      const saved = await this.customerRepository.save(customer);

      await this.changeLogService.record({
        resource: 'customer',
        entityId: saved.id,
        before: beforeStatus,
        after: { isActive: saved.isActive, isBlacklisted: saved.isBlacklisted, isLocked: saved.isLocked },
        trackedFields: ['isActive', 'isBlacklisted', 'isLocked'],
        bankId: customer.bankId,
        branchId: customer.branchId,
        userId: user.id,
      });

      const updaterInfo = {
        id: user.id,
        firstName: user.firstName,
        lastName: user.lastName,
        roleType: user.roleType,
        role: { name: user.role?.name || 'Authorized Systems' },
      };

      return {
        success: true,
        ...codedMessage('CUSTOMERS.SECURITY_MATRIX_UPDATED', `Security matrix matrices updated for Customer profile ${saved.customerNumber}.`, { customerNumber: saved.customerNumber }),
        data: {
          id: saved.id,
          isActive: saved.isActive,
          isBlacklisted: saved.isBlacklisted,
          isLocked: saved.isLocked,
          kycStatus: saved.kycStatus,
          kycVerifiedAt: saved.kycVerifiedAt,
          updater: updaterInfo,
        },
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`[STATUS_UPDATE_ERROR]: ${getErrorMessage(error)}`);
      throw new CodedInternalServerErrorException(
        'CUSTOMERS.STATUS_UPDATE_FAILED',
        'Failed to resolve profile status modification request.',
      );
    }
  }

  /**
   * Tenant-scopes the requester to the customer's bank/branch, then requires them
   * to be either a Bank Admin (blanket authority over their whole bank) or a
   * configured KYC approver for that specific branch.
   */
  /**
   * Who is told about a customer waiting for KYC: the branch's listed KYC
   * approvers who are still active users. Only if none is left does it fall
   * back to the bank's KYC escalation point (bank-wide KYC approvers), the
   * same people who then see it in My Tasks as an escalation.
   */
  private async kycAlertRecipients(bankId: string, approverIds: string[]): Promise<{ id: string }[]> {
    const ids = [...new Set(approverIds.filter(Boolean))];
    if (ids.length) {
      const active = await this.userRepository.find({
        where: { id: In(ids), bankId, isActive: true },
        select: ['id'],
      });
      if (active.length) return active.map((u) => ({ id: u.id }));
    }
    const staff = await this.userRepository.find({
      where: { bankId, branchId: IsNull(), isActive: true },
      select: ['id', 'bankId', 'branchId'],
    });
    return staff.filter((u) => TenantScope.isBankWideKycApprover(u)).map((u) => ({ id: u.id }));
  }

  private async assertCanActOnKyc(customer: CustomerEntity, requester: UserEntity) {
    try {
      TenantScope.assertBranchAccess(
        requester,
        customer.bankId,
        customer.branchId,
        "this customer's KYC",
      );
    } catch (e) {
      this.logSecurityEvent({
        message: `Tenant bypass attempt: user tried to act on a customer's KYC outside their own scope.`,
        operation: 'CustomersService.assertCanActOnKyc',
        requester,
        statusCode: 403,
        context: { customerId: customer.id },
      });
      throw e;
    }

    if (TenantScope.isBankWideKycApprover(requester)) return;

    if (!requester.isKycApprover) {
      this.logSecurityEvent({
        message: `KYC eligibility violation: user without isKycApprover attempted to verify/reject a customer's KYC.`,
        operation: 'CustomersService.assertCanActOnKyc',
        requester,
        statusCode: 403,
        context: { customerId: customer.id },
      });
      throw new CodedForbiddenException(
        'CUSTOMERS.NOT_KYC_APPROVER',
        'Access Denied: You are not a configured KYC approver for this branch.',
      );
    }

    // Flagged AND actually assigned to THIS customer's branch. The flag alone
    // is only eligibility (see KycApproverEntity) — without this check a
    // flagged user at the branch could still clear KYC by calling the
    // endpoint directly, even though the task was never routed to them and
    // the branch manager never designated them. Skipped when the branch has
    // no configured approver at all: that's the escalation case the bank-wide
    // approver above already handles, and blocking here would leave such a
    // customer unactionable by anyone.
    const configured = await this.kycApproverRepository.find({
      where: { branchId: customer.branchId, isActive: true },
      select: ['approverId'],
    });
    if (
      configured.length > 0 &&
      !configured.some((c) => c.approverId === requester.id)
    ) {
      this.logSecurityEvent({
        message: `KYC assignment violation: a flagged user who is NOT a configured approver for this branch attempted to verify/reject a customer's KYC.`,
        operation: 'CustomersService.assertCanActOnKyc',
        requester,
        statusCode: 403,
        context: { customerId: customer.id, branchId: customer.branchId },
      });
      throw new CodedForbiddenException(
        'CUSTOMERS.NOT_KYC_APPROVER',
        'Access Denied: You are not a configured KYC approver for this branch.',
      );
    }
  }

  /**
   * Fetches the full (unrestricted-select) entity for any KYC mutation,
   * applying the tenant-isolation check every one of them needs. Status and
   * approver-assignment checks are the caller's business — verify/reject
   * require PENDING and an assigned approver, resubmit requires REJECTED and
   * deliberately does NOT go through the approver check (see resubmitKyc()).
   */
  private async loadCustomerForKycAction(
    id: string,
    user: UserEntity,
    operation: string,
  ): Promise<CustomerEntity> {
    const customer = await this.customerRepository.findOne({ where: { id } });
    if (!customer)
      throw new CodedNotFoundException('CUSTOMERS.RECORD_NOT_FOUND', `Customer record '${id}' not found.`, { identifier: id });

    if (!TenantScope.isPlatformUser(user) && customer.bankId !== user.bankId) {
      this.logSecurityEvent({
        message: `Tenant bypass attempt: user tried to load a customer's KYC record outside their own bank.`,
        operation,
        requester: user,
        statusCode: 403,
        context: { customerId: id },
      });
      throw new CodedForbiddenException(
        'CUSTOMERS.KYC_ACCESS_DENIED',
        'Access Denied: You do not have permission to access this customer record.',
      );
    }
    return customer;
  }

  /**
   * The verify/reject variant: tenant-isolated, PENDING-only, and restricted
   * to an approver actually assigned to this customer's branch.
   */
  private async loadPendingCustomerForKyc(
    id: string,
    user: UserEntity,
  ): Promise<CustomerEntity> {
    const customer = await this.loadCustomerForKycAction(
      id,
      user,
      'CustomersService.loadPendingCustomerForKyc',
    );
    if (customer.kycStatus !== KycStatus.PENDING) {
      throw new CodedBadRequestException(
        'CUSTOMERS.KYC_NOT_PENDING',
        `Workflow Violation: Customer KYC is ${customer.kycStatus}, but PENDING is required.`,
        { kycStatus: customer.kycStatus },
      );
    }
    await this.assertCanActOnKyc(customer, user);
    return customer;
  }

  /**
   * ✅ VERIFY KYC: moves a PENDING customer to VERIFIED.
   */
  async verifyKyc(id: string, user: UserEntity) {
    try {
      const customer = await this.loadPendingCustomerForKyc(id, user);

      customer.kycStatus = KycStatus.VERIFIED;
      customer.kycVerifiedAt = new Date();
      customer.kycVerifiedBy = user.id;
      customer.kycRejectionReason = null as any;
      customer.updatedBy = user.id;
      customer.updatedAt = new Date();

      const saved = await this.customerRepository.save(customer);
      this.logger.log(
        `[KYC_VERIFIED] Customer ${saved.customerNumber} verified by ${user.email}`,
      );

      await this.changeLogService.record({
        resource: 'customer',
        entityId: saved.id,
        before: { kycStatus: KycStatus.PENDING },
        after: { kycStatus: KycStatus.VERIFIED },
        trackedFields: ['kycStatus'],
        bankId: saved.bankId,
        branchId: saved.branchId,
        userId: user.id,
      });

      // Best-effort — never blocks or rolls back a KYC approval that already
      // succeeded on its own terms. See AccountsService.autoOpenDefaultAccounts()'s
      // own doc comment.
      const { opened: accountsAutoOpened, skipped: accountsSkipped } = await this.accountsService.autoOpenDefaultAccounts(saved, user);

      await this.notificationsService.notify(
        saved.createdBy,
        {
          type: 'KYC_VERIFIED',
          title: 'KYC verified',
          message: `KYC for customer ${saved.customerNumber} (${saved.firstName} ${saved.lastName}) has been verified.`,
          link: `/branch/customers/${saved.id}`,
          alert: 'INAPP_KYC_VERIFIED',
          values: { 'alert.name': `${saved.firstName} ${saved.lastName}`.trim(), 'alert.cif': saved.customerNumber, 'alert.by': personName(user) },
        },
        user.id,
      );

      return {
        success: true,
        ...codedMessage('CUSTOMERS.KYC_VERIFIED', `KYC verified for customer ${saved.customerNumber}.`, { customerNumber: saved.customerNumber }),
        data: saved,
        accountsAutoOpened,
        accountsSkipped,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`[KYC_VERIFY_ERROR]: ${getErrorMessage(error)}`);
      throw new CodedInternalServerErrorException('CUSTOMERS.KYC_VERIFY_FAILED', 'Failed to verify customer KYC.');
    }
  }

  /**
   * 🛑 REJECT KYC: moves a PENDING customer to REJECTED with a mandatory reason.
   */
  async rejectKyc(id: string, reason: string, user: UserEntity) {
    try {
      const customer = await this.loadPendingCustomerForKyc(id, user);

      customer.kycStatus = KycStatus.REJECTED;
      customer.kycRejectionReason = reason;
      customer.kycVerifiedBy = user.id;
      customer.updatedBy = user.id;
      customer.updatedAt = new Date();

      const saved = await this.customerRepository.save(customer);
      this.logger.log(
        `[KYC_REJECTED] Customer ${saved.customerNumber} rejected by ${user.email}: ${reason}`,
      );

      await this.changeLogService.record({
        resource: 'customer',
        entityId: saved.id,
        before: { kycStatus: KycStatus.PENDING, kycRejectionReason: null },
        after: { kycStatus: KycStatus.REJECTED, kycRejectionReason: reason },
        trackedFields: ['kycStatus', 'kycRejectionReason'],
        bankId: saved.bankId,
        branchId: saved.branchId,
        userId: user.id,
      });

      await this.notificationsService.notify(
        saved.createdBy,
        {
          type: 'KYC_REJECTED',
          title: 'KYC rejected',
          message: `KYC for customer ${saved.customerNumber} (${saved.firstName} ${saved.lastName}) was rejected: ${reason}`,
          link: `/branch/customers/${saved.id}`,
          alert: 'INAPP_KYC_REJECTED',
          values: { 'alert.name': `${saved.firstName} ${saved.lastName}`.trim(), 'alert.cif': saved.customerNumber, 'alert.by': personName(user), 'alert.reason': reason },
        },
        user.id,
      );

      return {
        success: true,
        ...codedMessage('CUSTOMERS.KYC_REJECTED', `KYC rejected for customer ${saved.customerNumber}.`, { customerNumber: saved.customerNumber }),
        data: saved,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`[KYC_REJECT_ERROR]: ${getErrorMessage(error)}`);
      throw new CodedInternalServerErrorException('CUSTOMERS.KYC_REJECT_FAILED', 'Failed to reject customer KYC.');
    }
  }

  /**
   * 🔄 RESUBMIT KYC: puts a REJECTED customer back into the review queue.
   *
   * Without this, a rejection was terminal: the maker could see exactly what
   * the approver objected to and could even correct it (the profile stays
   * editable), but the record had no route back to PENDING, so a single typo
   * permanently stranded a real customer and the only workaround was to
   * onboard them again under a second CIF.
   *
   * Three deliberate choices:
   *
   * 1. It does NOT go through assertCanActOnKyc(). That check asks "are you
   *    an approver assigned to this branch" — the wrong question here, since
   *    resubmission is a maker act, performed by the same branch staff who
   *    fixed the data. Authority comes from the 'resubmitKyc' permission
   *    instead, which is deliberately withheld from the KYC Officer role so a
   *    rejector cannot quietly reset their own rejection.
   *
   * 2. The prior rejection reason is carried into the approver's notification
   *    rather than silently dropped. An approver picking this up needs to know
   *    it is a second look and what failed the first time — otherwise they
   *    re-review from scratch, or worse, wave through the exact thing a
   *    colleague already caught. It is cleared off the customer record itself
   *    (the record is PENDING again, so a live "Rejected: ..." banner would be
   *    a lie) but the full before/after lands in the change log.
   *
   * 3. Auto-verify follows the SAME rule create() uses — no active approver
   *    configured for this branch means no one to review, so it verifies
   *    immediately. A branch that removed its last approver after the
   *    rejection would otherwise strand the customer permanently, which is
   *    the exact failure this method exists to remove.
   */
  async resubmitKyc(id: string, note: string | undefined, user: UserEntity) {
    try {
      const customer = await this.loadCustomerForKycAction(
        id,
        user,
        'CustomersService.resubmitKyc',
      );

      if (customer.kycStatus !== KycStatus.REJECTED) {
        throw new CodedBadRequestException(
          'CUSTOMERS.KYC_NOT_REJECTED',
          `Workflow Violation: only a REJECTED customer can be resubmitted for KYC — this one is ${customer.kycStatus}.`,
          { kycStatus: customer.kycStatus },
        );
      }
      // A blacklisted customer must not be walked back into the approval
      // queue — blacklisting is a compliance decision that outranks whatever
      // data correction prompted the resubmission, and an approver seeing a
      // routine-looking KYC task has no reason to go re-check that flag.
      if (customer.isBlacklisted) {
        throw new CodedBadRequestException(
          'CUSTOMERS.KYC_RESUBMIT_BLACKLISTED',
          'This customer is blacklisted — KYC cannot be resubmitted until that flag is lifted.',
        );
      }

      const previousReason = customer.kycRejectionReason;

      // Same branch-scoped routing create() uses — see its own comment block
      // for why this reads the kyc_approvers TABLE rather than the
      // isKycApprover profile flag, and why bank-level staff are notified but
      // never counted towards the auto-verify decision.
      const branchKycApprovers = await this.kycApproverRepository.find({
        where: { bankId: customer.bankId, branchId: customer.branchId, isActive: true },
        select: ['approverId'],
      });
      const autoVerify = branchKycApprovers.length === 0;
      const kycApprovers = autoVerify
        ? []
        : await this.kycAlertRecipients(customer.bankId, branchKycApprovers.map((a) => a.approverId));

      customer.kycStatus = autoVerify ? KycStatus.VERIFIED : KycStatus.PENDING;
      customer.kycVerifiedAt = autoVerify ? new Date() : (null as any);
      // Cleared either way: it currently points at whoever REJECTED this
      // customer, and leaving that behind would misattribute the pending
      // review (or the auto-verification) to them.
      customer.kycVerifiedBy = autoVerify ? user.id : (null as any);
      customer.kycRejectionReason = null as any;
      customer.updatedBy = user.id;
      customer.updatedAt = new Date();

      const saved = await this.customerRepository.save(customer);
      this.logger.log(
        `[KYC_RESUBMITTED] Customer ${saved.customerNumber} resubmitted by ${user.email}` +
          ` (previously rejected: ${previousReason || 'no reason recorded'})` +
          `${autoVerify ? ' — auto-verified, no approver configured for this branch' : ''}`,
      );

      await this.changeLogService.record({
        resource: 'customer',
        entityId: saved.id,
        before: { kycStatus: KycStatus.REJECTED, kycRejectionReason: previousReason },
        after: { kycStatus: saved.kycStatus, kycRejectionReason: null },
        trackedFields: ['kycStatus', 'kycRejectionReason'],
        bankId: saved.bankId,
        branchId: saved.branchId,
        userId: user.id,
      });

      let accountsAutoOpened: string[] = [];
      let accountsSkipped: { type: string; reason: string }[] = [];
      if (autoVerify) {
        const result = await this.accountsService.autoOpenDefaultAccounts(saved, user);
        accountsAutoOpened = result.opened;
        accountsSkipped = result.skipped;
      } else {
        // The approver is told this is a SECOND look and what failed the
        // first one, so they know to re-check that specific thing rather
        // than starting the review over blind.
        const context = [
          previousReason ? `Previously rejected: ${previousReason}.` : '',
          note ? `Submitter's note: ${note}` : '',
        ]
          .filter(Boolean)
          .join(' ');
        for (const approver of kycApprovers) {
          await this.notificationsService.notify(approver.id, {
            type: 'KYC_RESUBMITTED',
            title: 'Corrected customer resubmitted for KYC',
            message:
              `${saved.firstName} ${saved.lastName} (CIF ${saved.customerNumber}) has been corrected and is awaiting KYC verification again.` +
              (context ? ` ${context}` : ''),
            link: '/my-tasks',
            alert: 'INAPP_KYC_RESUBMITTED',
            values: { 'alert.name': `${saved.firstName} ${saved.lastName}`.trim(), 'alert.cif': saved.customerNumber, 'alert.by': personName(user), 'alert.reason': context || '—' },
          });
        }
      }

      // The maker who originally onboarded this customer gets told when the
      // resubmission needed no review at all — otherwise an auto-verified
      // customer silently changes state under them.
      if (autoVerify && saved.createdBy && saved.createdBy !== user.id) {
        await this.notificationsService.notify(
          saved.createdBy,
          {
            type: 'KYC_VERIFIED',
            title: 'KYC verified',
            message: `KYC for customer ${saved.customerNumber} (${saved.firstName} ${saved.lastName}) has been verified.`,
            link: `/branch/customers/${saved.id}`,
            alert: 'INAPP_KYC_VERIFIED',
            values: { 'alert.name': `${saved.firstName} ${saved.lastName}`.trim(), 'alert.cif': saved.customerNumber, 'alert.by': personName(user) },
          },
          user.id,
        );
      }

      return {
        success: true,
        ...codedMessage(
          autoVerify ? 'CUSTOMERS.KYC_RESUBMITTED_AUTO_VERIFIED' : 'CUSTOMERS.KYC_RESUBMITTED',
          autoVerify
            ? `Customer ${saved.customerNumber} was resubmitted and KYC auto-verified (no approver configured for this branch).`
            : `Customer ${saved.customerNumber} has been sent back for KYC verification.`,
          { customerNumber: saved.customerNumber },
        ),
        data: saved,
        accountsAutoOpened,
        accountsSkipped,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`[KYC_RESUBMIT_ERROR]: ${getErrorMessage(error)}`);
      throw new CodedInternalServerErrorException('CUSTOMERS.KYC_RESUBMIT_FAILED', 'Failed to resubmit customer KYC.');
    }
  }

  // Shared by getMyKycTasks' PENDING branch — true when no currently-active
  // KYC approver is configured for the customer's branch at all. Keeps a
  // bank-wide approver's queue scoped to branches that genuinely need them,
  // instead of every pending customer bank-wide (including ones a branch's
  // own KYC approver is already handling). Mirrors assertCanActOnKyc()'s
  // rule — keep the two in sync if that rule ever changes.
  // Now keyed on the kyc_approvers TABLE rather than the isKycApprover profile
  // flag, so "does this branch have anyone handling KYC" means the same thing
  // here as it does everywhere else since that table was introduced (see
  // KycApproverEntity). A branch full of flagged-but-unassigned staff is
  // correctly treated as having nobody, and so escalates.
  private static readonly KYC_ESCALATION_SQL = `NOT EXISTS (
    SELECT 1 FROM kyc_approvers ka
    WHERE ka."branchId" = customer."branchId" AND ka."isActive" = true
  )`;

  /**
   * 📋 MY KYC TASKS: a KYC approver's queue — every PENDING customer in a branch
   * where they're a configured approver, plus their own verify/reject history.
   * Mirrors MakerCheckerService.getMyTasks() for loans.
   */
  async getMyKycTasks(
    user: UserEntity,
    status?: string,
    limit = 10,
    offset = 0,
    search?: string,
  ) {
    // The branches this user is an ACTIVELY CONFIGURED KYC approver for —
    // read from the kyc_approvers table (bank + branch + this specific
    // approver), not from the bare isKycApprover profile flag. The flag alone
    // used to hand someone every pending customer in their branch; now it
    // only makes them ELIGIBLE, and a branch manager decides who actually
    // handles that branch. Exactly how loan tasks route via
    // loan.assignedApproverId rather than the isLoanApprover flag.
    const myApproverRows = user.isKycApprover
      ? await this.kycApproverRepository.find({
          where: { approverId: user.id, isActive: true },
          select: ['branchId'],
        })
      : [];
    const branchIds = [
      ...new Set(myApproverRows.map((r) => r.branchId).filter(Boolean)),
    ] as string[];

    // A Bank Admin (or platform user) sees every PENDING KYC that's a genuine
    // escalation across their whole bank (see KYC_ESCALATION_SQL) — not
    // every pending customer bank-wide, which would just be noise on top of
    // whatever each branch's own KYC approver is already handling.
    const isBankWideEscalationPoint = TenantScope.isBankWideKycApprover(user);

    const query = this.customerRepository.createQueryBuilder('customer');

    if (status === 'PENDING') {
      if (isBankWideEscalationPoint && user.bankId) {
        // Escalations, plus anything in a branch where they are listed as an
        // approver themselves (a head-office person can be on a branch's list).
        query.where(
          new Brackets((qb) => {
            qb.where(
              `customer.bankId = :bankId AND ${CustomersService.KYC_ESCALATION_SQL}`,
              { bankId: user.bankId },
            );
            if (branchIds.length) qb.orWhere('customer.branchId IN (:...branchIds)', { branchIds });
          }),
        ).andWhere('customer.kycStatus = :status', { status: 'PENDING' });
      } else if (branchIds.length > 0) {
        query
          .where('customer.branchId IN (:...branchIds)', { branchIds })
          .andWhere('customer.kycStatus = :status', { status: 'PENDING' });
      } else {
        return {
          success: true,
          data: [],
          meta: { total: 0, limit, offset, hasMore: false },
        };
      }
    } else if (status === 'VERIFIED' || status === 'REJECTED') {
      query
        .where('customer.kycVerifiedBy = :approverId', { approverId: user.id })
        .andWhere('customer.kycStatus = :status', { status });
    } else {
      query.where(
        new Brackets((qb) => {
          if (isBankWideEscalationPoint && user.bankId) {
            qb.where(
              `customer.bankId = :bankId AND customer.kycStatus = :pending AND ${CustomersService.KYC_ESCALATION_SQL}`,
              { bankId: user.bankId, pending: 'PENDING' },
            );
          }
          if (branchIds.length > 0) {
            qb.orWhere(
              'customer.branchId IN (:...branchIds) AND customer.kycStatus = :pending',
              { branchIds, pending: 'PENDING' },
            );
          }
          qb.orWhere('customer.kycVerifiedBy = :approverId', {
            approverId: user.id,
          });
        }),
      );
    }

    if (search) {
      const term = `%${search.trim()}%`;
      query.andWhere(
        new Brackets((qb) => {
          qb.where('customer.firstName ILIKE :term', { term })
            .orWhere('customer.lastName ILIKE :term', { term })
            .orWhere('customer.customerNumber ILIKE :term', { term })
            .orWhere('customer.phoneNumber ILIKE :term', { term });
        }),
      );
    }

    const [rawData, total] = await query
      .orderBy('customer.createdAt', 'DESC')
      // Same-moment imports keep a stable newest-first order.
      .addOrderBy('customer.customerNumber', 'DESC')
      .take(limit)
      .skip(offset)
      .getManyAndCount();

    // Informational only, never gates visibility or authority — flags any
    // customer onboarded by one of the requester's direct reports, so the
    // reading pane can highlight it without changing who can see or act on
    // the shared approval queue.
    const makerIds = [
      ...new Set(rawData.map((c) => c.createdBy).filter(Boolean)),
    ];
    const directReportIds =
      makerIds.length > 0
        ? new Set(
            (
              await this.userRepository.find({
                where: { id: In(makerIds), reportsToUserId: user.id },
                select: ['id'],
              })
            ).map((u) => u.id),
          )
        : new Set<string>();
    const data = rawData.map((c) => ({
      ...c,
      isFromDirectReport: directReportIds.has(c.createdBy),
    }));

    return {
      success: true,
      data,
      meta: { total, limit, offset, hasMore: offset + data.length < total },
    };
  }

  /** This customer's own field-level edit/status/KYC-change history, most
   * recent first — see EntityChangeLogEntity's own doc comment. */
  async getChangeLog(
    id: string,
    filters: { limit: number; offset: number; dateFrom?: string; dateTo?: string },
  ) {
    return this.changeLogService.list('customer', id, filters);
  }
}
