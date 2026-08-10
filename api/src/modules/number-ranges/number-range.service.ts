import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Logger,
  InternalServerErrorException,
  HttpException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { NumberRangeEntity } from './entities/number-range.entity';
import { BanksService } from '../banks/banks.service';
import { UserEntity } from '../users/entities/user.entity';
import { getErrorMessage } from '../../common/utils/error-handler.util';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { CreateNumberRangeDto } from './dto/create-number-range.dto';
import { UpdateNumberRangeDto } from './dto/update-number-range.dto';
import { SystemLoggingService } from '../system-logs/system-logging.service';

@Injectable()
export class NumberRangeService {
  private readonly logger = new Logger(NumberRangeService.name);

  // Mirrors the frontend's CORE_SEQUENCE_TYPES (bank-number-ranges.component.ts)
  // — every type here has a real getNextNumber(bankId, type) call site, so a
  // freshly onboarded bank with none of these configured silently falls back
  // to the slower/racier manual-increment paths (see BranchesService.create()'s
  // fallback comment) until someone manually adds each one. This lets a bank
  // admin fill in all five with one click instead.
  private readonly DEFAULT_CORE_SEQUENCES = [
    {
      type: 'CUSTOMER',
      prefix: 'CUS',
      separator: '-',
      startNumber: 1000,
      endNumber: 99999999,
      padding: 6,
    },
    {
      type: 'BRANCH',
      prefix: 'BR',
      separator: '-',
      startNumber: 1,
      endNumber: 999,
      padding: 3,
    },
    {
      type: 'LOAN',
      prefix: 'LN',
      separator: '-',
      startNumber: 1000,
      endNumber: 99999999,
      padding: 6,
    },
    {
      type: 'LOAN_ACCOUNT',
      prefix: 'LAC',
      separator: '-',
      startNumber: 1000,
      endNumber: 99999999,
      padding: 6,
    },
    {
      type: 'SAVINGS',
      prefix: 'SB',
      separator: '-',
      startNumber: 1000,
      endNumber: 99999999,
      padding: 6,
    },
  ] as const;

  constructor(
    @InjectRepository(NumberRangeEntity)
    private readonly nrRepo: Repository<NumberRangeEntity>,
    private readonly dataSource: DataSource,
    private readonly banksService: BanksService,
    private readonly systemLogging: SystemLoggingService,
  ) {}

  /**
   * CREATE: Initializes a new sequence
   * Logic: Handles optional prefix/metadata gracefully.
   */
  async create(dto: CreateNumberRangeDto, user: UserEntity) {
    try {
      const targetBankId = TenantScope.resolveBankScope(user, dto.bankId);

      if (!targetBankId) {
        throw new BadRequestException(
          'Institutional Error: Target Bank ID is required for sequence initialization.',
        );
      }

      const bankResult = await this.banksService.findOne(targetBankId);
      const bank = bankResult?.data;

      if (!bank || !bank.isActive) {
        throw new BadRequestException(
          `Compliance Block: Target Bank is either missing or inactive.`,
        );
      }

      const type = dto.type.toUpperCase().trim();

      if (
        dto.startNumber !== undefined &&
        dto.endNumber !== undefined &&
        dto.startNumber > dto.endNumber
      ) {
        throw new BadRequestException(
          'Configuration Error: startNumber cannot be greater than endNumber.',
        );
      }

      const existing = await this.nrRepo.findOne({
        where: { bankId: bank.id, type },
      });
      if (existing) {
        throw new ConflictException(
          `Configuration Conflict: Sequence '${type}' already exists for ${bank.name}.`,
        );
      }

      // 🛡️ Field whitelist: even with CreateNumberRangeDto now validating
      // shape/type, it must never be spread wholesale onto a new entity —
      // that would let a caller smuggle an `id` in, and TypeORM's save()
      // treats an entity object carrying an explicit id as an upsert:
      // instead of creating a new row, it silently overwrites whatever
      // EXISTING row (any bank's) happens to have that id, corrupting its
      // bankId/type/prefix/counter in place. Only these operational fields
      // are ever safe to accept.
      const { separator, startNumber, endNumber, prefix, padding, metadata } =
        dto;
      const range = this.nrRepo.create({
        bankId: bank.id,
        type,
        separator,
        startNumber,
        endNumber,
        currentNumber: startNumber ?? 1000,
        prefix: prefix?.toUpperCase().trim() || undefined, // Optional
        padding: padding ?? 6,
        isActive: true,
        isExhausted: false,
        metadata: metadata || {}, // Optional
        createdBy: user.id,
        updatedBy: user.id,
      });

      const savedRange = await this.nrRepo.save(range);

      // 3. 🚀 Manual Mapping (In-Memory)
      // We attach only the specific fields required for the Audit Trail
      const auditData = {
        firstName: user.firstName,
        lastName: user.lastName,
        role: {
          name: user.role?.name || 'User',
        },
      };

      // 4. Return the merged object
      return {
        success: true,
        message: `Sequence '${dto.type}' initialized successfully.`,
        data: {
          ...savedRange,
          creator: auditData,
          updater: auditData,
        },
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new InternalServerErrorException(
        'Technical Failure: Unable to setup number range.',
      );
    }
  }

  /**
   * BOOTSTRAP DEFAULTS: Creates whichever of the standard core sequences
   * (Customer, Branch, Loan, Loan Account, Savings) this bank hasn't
   * configured yet, using sensible default prefixes/ranges. Idempotent —
   * types that already exist are silently skipped, never overwritten.
   */
  async bootstrapDefaults(bankIdentifier: string, user: UserEntity) {
    const targetBankId = TenantScope.resolveBankScope(user, bankIdentifier);
    if (!targetBankId) {
      throw new BadRequestException('Target Bank ID is required.');
    }

    const bankResult = await this.banksService.findOne(targetBankId);
    const bank = bankResult?.data;
    if (!bank || !bank.isActive) {
      throw new BadRequestException(
        'Compliance Block: Target Bank is either missing or inactive.',
      );
    }

    const existing = await this.nrRepo.find({
      where: { bankId: bank.id },
      select: { type: true },
    });
    const existingTypes = new Set(existing.map((e) => e.type));
    const toCreate = this.DEFAULT_CORE_SEQUENCES.filter(
      (d) => !existingTypes.has(d.type),
    );

    const created: string[] = [];
    for (const def of toCreate) {
      try {
        const range = this.nrRepo.create({
          bankId: bank.id,
          type: def.type,
          prefix: def.prefix,
          separator: def.separator,
          startNumber: def.startNumber,
          currentNumber: def.startNumber,
          endNumber: def.endNumber,
          padding: def.padding,
          isActive: true,
          isExhausted: false,
          metadata: {},
          createdBy: user.id,
          updatedBy: user.id,
        });
        await this.nrRepo.save(range);
        created.push(def.type);
      } catch (error) {
        // A concurrent request may have created the same type in between the
        // read above and this save — the @Unique(bankId, type) constraint
        // catches it; skip rather than fail the whole batch.
        this.logger.warn(
          `[BOOTSTRAP_SKIP]: ${def.type} for bank ${bank.id}: ${getErrorMessage(error)}`,
        );
      }
    }

    return {
      success: true,
      message:
        created.length > 0
          ? `${created.length} default sequence${created.length === 1 ? '' : 's'} created: ${created.join(', ')}.`
          : 'All core sequences are already configured for this bank.',
      data: { created },
    };
  }

  /**
   * GET NEXT NUMBER: Atomic sequence generator
   * Logic: Gracefully handles missing prefixes and metadata separators.
   */
  async getNextNumber(bankIdentifier: string, type: string): Promise<string> {
    try {
      // 🛡️ 1. Validation: Prevent 'null' from entering the flow
      if (!bankIdentifier || bankIdentifier === 'null') {
        throw new BadRequestException(
          'Sequence Generation Error: Bank identifier is missing or invalid.',
        );
      }

      if (!type) {
        throw new BadRequestException(
          'Sequence Generation Error: Sequence type is required.',
        );
      }

      // 2. Fetch Bank Details (Uses our safe findOne)
      const bankResult = await this.banksService.findOne(bankIdentifier);
      const bank = bankResult.data;

      // 3. Start Transaction
      return await this.dataSource.transaction(async (manager) => {
        const normalizedType = type.toUpperCase().trim();

        // 4. Fetch Range with Pessimistic Lock (Prevents double-counting)
        const range = await manager.findOne(NumberRangeEntity, {
          where: { bankId: bank.id, type: normalizedType, isActive: true },
          lock: { mode: 'pessimistic_write' },
        });

        if (!range) {
          throw new NotFoundException(
            `No active sequence found for type '${normalizedType}' in ${bank.name}.`,
          );
        }

        if (range.isExhausted) {
          throw new BadRequestException(
            `Sequence '${normalizedType}' has been exhausted.`,
          );
        }

        // 5. Increment and Boundary Logic
        const nextVal = (range.currentNumber || 0) + 1;

        if (nextVal > range.endNumber) {
          range.isExhausted = true;
          range.isActive = false;
          await manager.save(range);
          throw new BadRequestException(
            `Limit reached for ${normalizedType}. Please extend the range in settings.`,
          );
        }

        // 6. Persist Update
        range.currentNumber = nextVal;
        await manager.save(range);

        // 7. Format Result
        const paddedNumber = nextVal
          .toString()
          .padStart(range.padding ?? 0, '0');

        if (!range.prefix) return paddedNumber;

        const metadata = (range.metadata || {}) as any;
        const separator = metadata.separator || '';

        return `${range.prefix}${separator}${paddedNumber}`;
      });
    } catch (error) {
      // 🛡️ 8. Exception Handling
      // If it's a NestJS error (400, 404), re-throw it directly
      if (error instanceof HttpException) {
        throw error;
      }

      // 🚨 Log technical failures (e.g., DB Lock Timeout)
      this.logger.error(
        `[SEQUENCE_GENERATION_FAILED]: Type: ${type}, Bank: ${bankIdentifier}. Reason: ${getErrorMessage(error)}`,
        error instanceof Error ? error.stack : undefined,
      );

      // Return a clean error to the Banking OS UI
      throw new InternalServerErrorException(
        `Technical Failure: Could not generate the next sequence number for ${type}.`,
      );
    }
  }

  /**
   * FIND ONE: Security-scoped lookup
   */
  async findOne(idOrType: string, user: UserEntity) {
    // 1. Guard against empty input
    if (!idOrType) {
      throw new BadRequestException(
        'Sequence identifier (ID or Type) is required.',
      );
    }

    // 2. Identify if it's a UUID
    const isUuid =
      /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(
        idOrType,
      );

    // 3. Safe normalization
    const whereClause: any = isUuid
      ? { id: idOrType }
      : {
          type: idOrType?.toUpperCase()?.trim(),
          bankId: user?.bankId,
        };

    try {
      const range = await this.nrRepo.findOne({
        where: whereClause,
        // 🛡️ Explicitly select fields to keep the response light
        select: {
          id: true,
          type: true,
          prefix: true,
          separator: true,
          startNumber: true,
          currentNumber: true,
          endNumber: true,
          padding: true,
          isActive: true,
          isExhausted: true,
          metadata: true,
          bankId: true,
          createdAt: true,
          updatedAt: true,
          // Select specific fields for the updater. id/roleType required by
          // AuditIdentity.resolve() (see audit-identity.util.ts) -- without
          // roleType the Super-Admin masking check silently never triggers.
          updater: {
            id: true,
            firstName: true,
            lastName: true,
            roleType: true,
            role: {
              name: true,
            },
          },
          creator: {
            id: true,
            firstName: true,
            lastName: true,
            roleType: true,
            role: { name: true },
          },
        },
        // 🔗 Enable relations for the updater and their nested role
        relations: ['creator', 'creator.role', 'updater', 'updater.role'],
      });

      // 4. Handle Missing Records
      if (!range) {
        throw new NotFoundException(
          `Sequence identifier '${idOrType}' was not found.`,
        );
      }

      // 5. Security Check
      try {
        TenantScope.assertBankAccess(user, range.bankId, 'this sequence');
      } catch (error) {
        this.systemLogging
          .logError({
            severity: 'WARNING',
            category: 'BUSINESS_LOGIC',
            message: `Tenant bypass attempt: ${user.email} tried to access a number range sequence belonging to another institution.`,
            operation: 'NumberRangeService.findOne',
            bankId: user.bankId ?? null,
            branchId: user.branchId ?? null,
            userId: user.id,
            statusCode: 403,
            context: { rangeId: range.id, rangeBankId: range.bankId },
          })
          .catch(() => {});
        throw error;
      }

      return { success: true, data: range };
    } catch (error) {
      if (error instanceof HttpException) throw error;

      this.logger.error(
        `[NUMBER_RANGE_FETCH_ERROR]: ${getErrorMessage(error)}`,
      );
      throw new InternalServerErrorException('An unexpected error occurred.');
    }
  }

  /**
   * UPDATE: Metadata updates
   */
  async update(id: string, dto: UpdateNumberRangeDto, user: UserEntity) {
    const result = await this.findOne(id, user);
    const range = result.data;

    if (
      dto.currentNumber !== undefined &&
      dto.currentNumber < range.currentNumber
    ) {
      throw new BadRequestException(
        `Audit Conflict: Counter cannot move backwards.`,
      );
    }

    const effectiveStart = dto.startNumber ?? range.startNumber;
    const effectiveEnd = dto.endNumber ?? range.endNumber;
    if (
      (dto.startNumber !== undefined || dto.endNumber !== undefined) &&
      effectiveStart > effectiveEnd
    ) {
      throw new BadRequestException(
        'Configuration Error: startNumber cannot be greater than endNumber.',
      );
    }

    // Merge metadata safely to prevent overwriting other keys
    const updatedMetadata = dto.metadata
      ? { ...(range.metadata || {}), ...dto.metadata }
      : range.metadata;

    // 🛡️ Field whitelist: UpdateNumberRangeDto deliberately never declares
    // bankId/type/id at all (see its own doc comment), but `dto` must still
    // never be spread wholesale onto the entity as defense in depth. Only
    // these operational fields are ever safe to accept from a caller.
    const {
      prefix,
      separator,
      startNumber,
      currentNumber,
      endNumber,
      padding,
    } = dto;
    const updated = this.nrRepo.merge(range, {
      ...(prefix !== undefined && { prefix }),
      ...(separator !== undefined && { separator }),
      ...(startNumber !== undefined && { startNumber }),
      ...(currentNumber !== undefined && { currentNumber }),
      ...(endNumber !== undefined && { endNumber }),
      ...(padding !== undefined && { padding }),
      metadata: updatedMetadata,
      updatedBy: user.id,
      updatedAt: new Date(),
    });

    return {
      success: true,
      message: 'Updated.',
      data: await this.nrRepo.save(updated),
    };
  }

  /**
   * TOGGLE STATUS
   */
  async toggleStatus(id: string, isActive: boolean, user: UserEntity) {
    try {
      // 1. Reuse findOne for existence and permission checks
      const result = await this.findOne(id, user);
      const range = result.data;

      // 2. Update state
      range.isActive = isActive;
      range.updatedBy = user.id;
      range.updatedAt = new Date();

      // 3. Logic for exhausted sequences
      if (isActive && range.isExhausted) {
        range.isExhausted = false;
        this.logger.log(
          `[SEQUENCE_REACTIVATED]: ${range.type} manually reset by ${user.email}`,
        );
      }

      // 4. Save changes
      await this.nrRepo.save(range);

      // 5. Minimalist Success Response
      return {
        success: true,
        message: `Sequence '${range.type}' is now ${isActive ? 'Active' : 'Inactive'}.`,
        data: {
          id: range.id,
          isActive: range.isActive,
        },
      };
    } catch (error) {
      // 🛡️ RE-THROW intentional NestJS exceptions (404, 403 from findOne)
      if (error instanceof HttpException) {
        throw error;
      }

      // 🚨 Log technical failures (DB connection, constraint violations)
      this.logger.error(
        `[TOGGLE_STATUS_FAILED]: ID: ${id}, Target: ${isActive}. Reason: ${getErrorMessage(error)}`,
        error instanceof Error ? error.stack : undefined,
      );

      throw new InternalServerErrorException(
        'An unexpected error occurred while updating the sequence status.',
      );
    }
  }

  /**
   * FIND ALL
   */
  async findAllByBank(user: UserEntity, requestedBankId?: string) {
    try {
      // 1. Determine Scope: Super Admin sees all (or a specific bank via requestedBankId), others see only their bank
      const targetBankId =
        TenantScope.resolveBankScope(user, requestedBankId) ?? undefined;

      // 2. Fetch with Selective Fields and Relations
      const ranges = await this.nrRepo.find({
        where: targetBankId ? { bankId: targetBankId } : {},
        select: {
          id: true,
          type: true,
          prefix: true,
          separator: true,
          startNumber: true,
          currentNumber: true,
          endNumber: true,
          padding: true,
          isActive: true,
          isExhausted: true,
          updatedAt: true,
          bankId: true,
          // Only pull basic bank info to keep the list light
          bank: {
            name: true,
          },
          creator: {
            id: true,
            firstName: true,
            lastName: true,
            roleType: true,
            role: { name: true },
          },
          // Pull the last person who modified the range. id/roleType
          // required by AuditIdentity.resolve() -- see audit-identity.util.ts.
          updater: {
            id: true,
            firstName: true,
            lastName: true,
            roleType: true,
            role: {
              name: true,
            },
          },
        },
        relations: [
          'bank',
          'updater',
          'updater.role',
          'creator',
          'creator.role',
        ],
        order: {
          bank: { name: 'ASC' }, // Group by bank name first
          type: 'ASC',
        },
        // Defensive cap — a bank realistically configures a handful of
        // sequences (5-15); this guards against pathological growth, not a
        // paginated UI.
        take: 100,
      });

      return {
        success: true,
        total: ranges.length,
        data: ranges,
      };
    } catch (error) {
      this.logger.error(`[NUMBER_RANGE_LIST_ERROR]: ${getErrorMessage(error)}`);

      throw new InternalServerErrorException(
        'An unexpected error occurred while retrieving the number ranges.',
      );
    }
  }
}
