import {
  Injectable,
  ConflictException,
  NotFoundException,
  Logger,
  InternalServerErrorException,
  BadRequestException,
  HttpException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, ILike } from 'typeorm';
import { BranchEntity } from './entities/branch.entity';
import { BanksService } from '../banks/banks.service';
import { UserEntity } from '../users/entities/user.entity';
import { CustomerEntity } from '../customers/entities/customer.entity';
import { AccountEntity } from '../accounting/entities/account.entity';
import { LoanApplicationEntity } from '../loans/entities/loan-application.entity';
import { NumberRangeService } from '../number-ranges/number-range.service';
import { SystemLoggingService } from '../system-logs/system-logging.service';
import {
  getErrorMessage,
  parseDuplicateKeyMessage,
} from '../../common/utils/error-handler.util';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { RecordLockService } from '../record-locks/record-lock.service';

@Injectable()
export class BranchesService {
  private readonly logger = new Logger(BranchesService.name);

  constructor(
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
    private readonly nrService: NumberRangeService,
    private readonly recordLockService: RecordLockService,
    private readonly systemLogging: SystemLoggingService,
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
  async create(bankId: string, dto: any, user: UserEntity) {
    try {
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
        throw new NotFoundException(`Parent Bank not found.`);
      }

      const bank = bankResult.data;
      if (!bank.isActive) {
        throw new BadRequestException(
          `Operational Block: Parent Bank '${bank.name}' is currently inactive.`,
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
          throw new BadRequestException(
            `IFSC Prefix Mismatch: Must start with ${bankPrefix}.`,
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
          throw new NotFoundException(
            'The selected parent branch was not found.',
          );
        }
        if (parent.bankId !== bank.id) {
          throw new BadRequestException(
            'Parent branch must belong to the same bank.',
          );
        }
        if (!parent.isActive) {
          throw new BadRequestException(
            `Parent branch '${parent.name}' is suspended and cannot be used in the reporting hierarchy.`,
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

      // 🛡️ 6. PERSISTENCE
      const branch = this.branchRepo.create({
        ...dto,
        bankId: bank.id,
        name: dto.name.trim(),
        slug: generatedSlug,
        ifsc: rawIfsc,
        branchCode: generatedBranchCode, // 🚀 Inject the auto-generated code
        micrCode: normalizedMicr,
        swiftCode: normalizedSwift,
        isActive: true,
        createdBy: user.id,
        updatedBy: user.id,
      });

      const saved = (await this.branchRepo.save(
        branch,
      )) as unknown as BranchEntity;
      this.logger.log(
        `[BRANCH_CREATED] Auto-Generated Code ${saved.branchCode} linked to Bank: ${bank.name}`,
      );

      return {
        success: true,
        message: `Branch '${saved.name}' onboarded successfully with code ${saved.branchCode}.`,
        data: saved,
      };
    } catch (error: any) {
      if (error instanceof HttpException) throw error;

      if (error.code === '23505') {
        throw new ConflictException(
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
      throw new InternalServerErrorException(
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
        throw new NotFoundException(
          `Branch lookup failed or access restricted.`,
        );
      }

      return { success: true, data: branch };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`[BRANCH_VIEW_ERROR]: ${getErrorMessage(error)}`);
      throw new InternalServerErrorException(
        'An error occurred while retrieving branch details.',
      );
    }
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

      // 2. 🚀 BUILD SEARCH CRITERIA
      const activeFilter =
        query.isActive !== undefined ? { isActive: query.isActive } : {};
      let whereClause: any = { bankId: bankId, ...activeFilter }; // Default: just get all branches for this bank

      if (query.search) {
        const searchTerm = `%${query.search.trim()}%`;

        // 🚀 UPDATED: Added village, micrCode, and swiftCode to the global search
        whereClause = [
          { bankId: bankId, name: ILike(searchTerm), ...activeFilter },
          { bankId: bankId, branchCode: ILike(searchTerm), ...activeFilter },
          { bankId: bankId, ifsc: ILike(searchTerm), ...activeFilter },
          { bankId: bankId, micrCode: ILike(searchTerm), ...activeFilter }, // 👈 NEW
          { bankId: bankId, swiftCode: ILike(searchTerm), ...activeFilter }, // 👈 NEW
          { bankId: bankId, city: ILike(searchTerm), ...activeFilter },
          { bankId: bankId, state: ILike(searchTerm), ...activeFilter },
          { bankId: bankId, village: ILike(searchTerm), ...activeFilter }, // 👈 NEW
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
        message: `Successfully retrieved branches.`,
        total,
        data: branches,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`[BRANCH_LIST_ERROR]: ${getErrorMessage(error)}`);
      throw new InternalServerErrorException(`Could not load branches.`);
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

      if (query.isActive !== undefined) {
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
      throw new InternalServerErrorException('Could not load branches.');
    }
  }

  /**
   * 📝 UPDATE: Smart Immutability Check
   */
  async update(bankId: string, branchId: string, dto: any, user: UserEntity) {
    const result = await this.findOne(bankId, branchId, user);
    const branch = result.data;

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
    const immutableFields = ['bankId', 'ifsc'];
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
      throw new BadRequestException(
        `Security Violation: Core identifiers (${illegal.join(', ')}) are immutable.`,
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
          throw new BadRequestException('A branch cannot report to itself.');
        }
        const parent = await this.branchRepo.findOne({
          where: { id: dto.parentBranchId },
        });
        if (!parent) {
          throw new NotFoundException(
            'The selected parent branch was not found.',
          );
        }
        if (parent.bankId !== bankId) {
          throw new BadRequestException(
            'Parent branch must belong to the same bank.',
          );
        }
        if (!parent.isActive) {
          throw new BadRequestException(
            `Parent branch '${parent.name}' is suspended and cannot be used in the reporting hierarchy.`,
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
            throw new BadRequestException(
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
      ...safeDto
    } = dto;

    const updated = this.branchRepo.merge(branch, {
      ...safeDto,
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

      return {
        success: true,
        message: `Branch updated successfully.`,
        data: saved,
      };
    } catch (error) {
      this.logger.error(`[BRANCH_UPDATE_ERROR]: ${getErrorMessage(error)}`);
      throw new InternalServerErrorException('Failed to save branch updates.');
    }
  }

  /**
   * 🛑 UPDATE STATUS: Boolean Toggle
   */
  async updateStatus(
    bankId: string,
    branchId: string,
    isActive: boolean,
    user: UserEntity,
  ) {
    const result = await this.findOne(bankId, branchId, user);
    const branch = result.data;

    branch.isActive = isActive;
    branch.updatedBy = user.id;
    branch.updatedAt = new Date();
    branch.updater = user; // keep the relation object in sync with the FK just above

    const saved = await this.branchRepo.save(branch);
    this.logger.warn(
      `[BRANCH_STATUS] ${saved.ifsc} set to ${isActive} by ${user.email}`,
    );

    return {
      success: true,
      message: `Branch status updated.`,
      data: { id: saved.id, isActive: saved.isActive },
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
      throw new ConflictException(
        `Cannot delete this branch — ${customerCount} customer(s) are registered here. Transfer or close them first.`,
      );
    }
    if (accountCount > 0) {
      throw new ConflictException(
        `Cannot delete this branch — ${accountCount} account(s) are held here. Transfer or close them first.`,
      );
    }
    if (staffCount > 0) {
      throw new ConflictException(
        `Cannot delete this branch — ${staffCount} staff member(s) are assigned here. Reassign or deactivate them first.`,
      );
    }
    if (childBranchCount > 0) {
      throw new ConflictException(
        `Cannot delete this branch — ${childBranchCount} branch(es) report to it as their parent. Reassign them first.`,
      );
    }
    if (loanCount > 0) {
      throw new ConflictException(
        `Cannot delete this branch — ${loanCount} loan application(s) are on record here. Transfer or close them first.`,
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
      return { success: true, message: 'Branch deleted successfully.' };
    } catch (error: any) {
      this.logger.error(`[BRANCH_DELETE_ERROR]: ${getErrorMessage(error)}`);
      throw new InternalServerErrorException('Failed to delete branch.');
    }
  }
}
