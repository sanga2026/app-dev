import { Injectable, Logger, HttpException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository, Brackets, In, IsNull } from 'typeorm';
import { CustomerEntity, KycStatus } from './entities/customer.entity';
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
import { CustomFieldEntityType } from '../custom-fields/entities/custom-field-definition.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { RecordLockService } from '../record-locks/record-lock.service';
import { SystemLoggingService } from '../system-logs/system-logging.service';

@Injectable()
export class CustomersService {
  private readonly logger = new Logger(CustomersService.name);

  constructor(
    @InjectRepository(CustomerEntity)
    private readonly customerRepository: Repository<CustomerEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    private readonly nrService: NumberRangeService,
    private readonly masterData: DocumentTypeService,
    private readonly bankService: BanksService,
    private readonly branchService: BranchesService,
    private readonly dataSource: DataSource,
    private readonly customFieldsService: CustomFieldsService,
    private readonly notificationsService: NotificationsService,
    private readonly recordLockService: RecordLockService,
    private readonly systemLogging: SystemLoggingService,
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

      // 🛡️ 5. GLOBAL DUPLICATE CHECK (Enforces @Unique(['bankId', 'governmentId']))
      const existing = await this.customerRepository.findOne({
        where: {
          governmentId: dto.governmentId.trim().toUpperCase(),
          bankId: bank.id,
        },
      });
      if (existing) {
        throw new CodedConflictException(
          'CUSTOMERS.DUPLICATE_GOVERNMENT_ID',
          `Identity Conflict: Customer with this ID is already registered at ${bank.name}.`,
          { name: bank.name },
        );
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
      const kycApprovers = await this.userRepository.find({
        where: [
          { branchId: branch.id, isKycApprover: true, isActive: true },
          { bankId: bank.id, branchId: IsNull(), isActive: true },
        ],
        select: ['id'],
      });
      const autoVerify = kycApprovers.length === 0;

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
        kycStatus: autoVerify ? KycStatus.VERIFIED : KycStatus.PENDING,
        kycVerifiedAt: autoVerify ? new Date() : null,
        isActive: true,
        isBlacklisted: false,
        isLocked: false,
        createdBy: user.id,
        updatedBy: user.id,
      });

      const saved = (await this.customerRepository.save(
        customer,
      )) as unknown as CustomerEntity;

      // Mirrors MakerCheckerService.createRequest()'s notifyApproverId pattern
      // for loans — fired only after save() has actually committed; notify()
      // never throws, so this can't affect the response either way.
      if (!autoVerify) {
        for (const approver of kycApprovers) {
          await this.notificationsService.notify(approver.id, {
            type: 'KYC_PENDING',
            title: 'New customer awaiting KYC verification',
            message: `${saved.firstName} ${saved.lastName} (CIF ${saved.customerNumber}) is pending KYC verification.`,
            link: '/my-tasks',
          });
        }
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
        metadata: dto.metadata
          ? { ...customer.metadata, ...dto.metadata }
          : customer.metadata,
        updatedBy: user.id,
        updatedAt: new Date(),
      };

      // Strip keys just in case
      lockedFields.forEach((field) => delete updatedData[field]);

      // 🛡️ 4. CUSTOM FIELDS: validate the merged bag against this bank's registered definitions
      if (dto.metadata) {
        await this.customFieldsService.validateSubmittedValues(
          customer.bankId,
          CustomFieldEntityType.CUSTOMER,
          updatedData.metadata,
        );
      }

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

      // 🔍 3. FUZZY MATCH ENGINE
      if (search) {
        const searchTerm = `%${search.trim()}%`;
        query.andWhere(
          new Brackets((qb) => {
            qb.where('customer.firstName ILIKE :s', { s: searchTerm })
              .orWhere('customer.lastName ILIKE :s', { s: searchTerm })
              .orWhere('customer.phoneNumber ILIKE :s', { s: searchTerm })
              .orWhere('customer.governmentId ILIKE :s', { s: searchTerm })
              .orWhere('customer.customerNumber ILIKE :s', { s: searchTerm })
              .orWhere('customer.email ILIKE :s', { s: searchTerm });
          }),
        );
      }

      const [customers, total] = await query
        .orderBy('customer.createdAt', 'DESC')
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
  private assertCanActOnKyc(customer: CustomerEntity, requester: UserEntity) {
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
  }

  /**
   * Fetches the full (unrestricted-select) entity for a KYC mutation, applying
   * the same tenant-isolation + PENDING-status guard both verify/reject need.
   */
  private async loadPendingCustomerForKyc(
    id: string,
    user: UserEntity,
  ): Promise<CustomerEntity> {
    const customer = await this.customerRepository.findOne({ where: { id } });
    if (!customer)
      throw new CodedNotFoundException('CUSTOMERS.RECORD_NOT_FOUND', `Customer record '${id}' not found.`, { identifier: id });

    if (!TenantScope.isPlatformUser(user) && customer.bankId !== user.bankId) {
      this.logSecurityEvent({
        message: `Tenant bypass attempt: user tried to load a customer's KYC record outside their own bank.`,
        operation: 'CustomersService.loadPendingCustomerForKyc',
        requester: user,
        statusCode: 403,
        context: { customerId: id },
      });
      throw new CodedForbiddenException(
        'CUSTOMERS.KYC_ACCESS_DENIED',
        'Access Denied: You do not have permission to access this customer record.',
      );
    }
    if (customer.kycStatus !== KycStatus.PENDING) {
      throw new CodedBadRequestException(
        'CUSTOMERS.KYC_NOT_PENDING',
        `Workflow Violation: Customer KYC is ${customer.kycStatus}, but PENDING is required.`,
        { kycStatus: customer.kycStatus },
      );
    }
    this.assertCanActOnKyc(customer, user);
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

      await this.notificationsService.notify(
        saved.createdBy,
        {
          type: 'KYC_VERIFIED',
          title: 'KYC verified',
          message: `KYC for customer ${saved.customerNumber} (${saved.firstName} ${saved.lastName}) has been verified.`,
          link: `/branch/customers/${saved.id}`,
        },
        user.id,
      );

      return {
        success: true,
        ...codedMessage('CUSTOMERS.KYC_VERIFIED', `KYC verified for customer ${saved.customerNumber}.`, { customerNumber: saved.customerNumber }),
        data: saved,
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

      await this.notificationsService.notify(
        saved.createdBy,
        {
          type: 'KYC_REJECTED',
          title: 'KYC rejected',
          message: `KYC for customer ${saved.customerNumber} (${saved.firstName} ${saved.lastName}) was rejected: ${reason}`,
          link: `/branch/customers/${saved.id}`,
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

  // Shared by getMyKycTasks' PENDING branch — true when no currently-active
  // KYC approver is configured for the customer's branch at all. Keeps a
  // bank-wide approver's queue scoped to branches that genuinely need them,
  // instead of every pending customer bank-wide (including ones a branch's
  // own KYC approver is already handling). Mirrors assertCanActOnKyc()'s
  // rule — keep the two in sync if that rule ever changes.
  private static readonly KYC_ESCALATION_SQL = `NOT EXISTS (
    SELECT 1 FROM users u
    WHERE u."branchId" = customer."branchId" AND u."isKycApprover" = true AND u."isActive" = true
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
    const myBranches = await this.userRepository.find({
      where: { id: user.id, isKycApprover: true, isActive: true },
      select: ['branchId'],
    });
    const branchIds = [
      ...new Set(myBranches.map((u) => u.branchId).filter(Boolean)),
    ] as string[];

    // A Bank Admin (or platform user) sees every PENDING KYC that's a genuine
    // escalation across their whole bank (see KYC_ESCALATION_SQL) — not
    // every pending customer bank-wide, which would just be noise on top of
    // whatever each branch's own KYC approver is already handling.
    const isBankWideEscalationPoint = TenantScope.isBankWideKycApprover(user);

    const query = this.customerRepository.createQueryBuilder('customer');

    if (status === 'PENDING') {
      if (isBankWideEscalationPoint && user.bankId) {
        query.where(
          `customer.bankId = :bankId AND customer.kycStatus = :status AND ${CustomersService.KYC_ESCALATION_SQL}`,
          { bankId: user.bankId, status: 'PENDING' },
        );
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
          } else if (branchIds.length > 0) {
            qb.where(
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
}
