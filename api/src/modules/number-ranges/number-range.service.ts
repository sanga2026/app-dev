import {
  Injectable,
  Logger,
  HttpException,
  Inject,
  forwardRef,
} from '@nestjs/common';
import {
  CodedNotFoundException,
  CodedBadRequestException,
  CodedInternalServerErrorException,
  CodedConflictException,
} from '../../common/utils/coded-exception.util';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, IsNull } from 'typeorm';
import { runInTransaction } from 'typeorm-transactional';
import { NumberRangeEntity } from './entities/number-range.entity';
import { BanksService } from '../banks/banks.service';
import { UserEntity } from '../users/entities/user.entity';
import { getErrorMessage } from '../../common/utils/error-handler.util';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { codedMessage } from '../../common/utils/coded-message.util';
import { CreateNumberRangeDto } from './dto/create-number-range.dto';
import { UpdateNumberRangeDto } from './dto/update-number-range.dto';
import { SystemLoggingService } from '../system-logs/system-logging.service';
import {
  NumberSeriesService, YEARLY_TYPES, HEAD_OFFICE_TYPES, seriesKind, formatSeriesNumber, financialYearOf,
} from './number-series.service';
import { CodedForbiddenException } from '../../common/utils/coded-exception.util';

@Injectable()
export class NumberRangeService {
  private readonly logger = new Logger(NumberRangeService.name);

  // Mirrors the frontend's CORE_SEQUENCE_TYPES (bank-number-ranges.component.ts)
  // — every type here has a real getNextNumber(bankId, type) call site, so a
  // freshly onboarded bank with none of these configured silently falls back
  // to the slower/racier manual-increment paths (see BranchesService.create()'s
  // fallback comment) until someone manually adds each one. This lets a bank
  // admin fill in all five with one click instead. Extended below (after
  // DEFAULT_ACCOUNT_TYPE_PREFIXES) with one entry per AccountType so a
  // freshly-bootstrapped bank never hits the missing-sequence fallback
  // ensureAccountTypeSequence() exists to self-heal for OLDER banks.
  private readonly DEFAULT_CORE_SEQUENCES_BASE = [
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
  ];

  // Default prefix per AccountType — used by ensureAccountTypeSequence()
  // below to self-heal a missing `ACCOUNT_<TYPE>` sequence the first time
  // that account type is ever opened at a bank, instead of AccountsService.
  // create()'s old fallback of silently reusing the generic SAVINGS/"SB"
  // range for every type that had no sequence configured (the bug that
  // made every FD/RD/Current/Share/... account number start "SB-"). Not
  // exhaustive of every conceivable AccountType by coincidence — it's
  // exhaustive on purpose, covering every value the AccountType enum
  // (api/src/modules/accounting/entities/account.entity.ts) actually has.
  private readonly DEFAULT_ACCOUNT_TYPE_PREFIXES: Record<string, string> = {
    SAVINGS: 'SB',
    SAVINGS_BASIC: 'BSB',
    CURRENT: 'CA',
    FIXED_DEPOSIT: 'FD',
    RECURRING_DEPOSIT: 'RD',
    NRE_SAVINGS: 'NRE',
    NRO_SAVINGS: 'NRO',
    CASH_CREDIT: 'CC',
    OVERDRAFT: 'OD',
    SHARE: 'SH',
    HOME_LOAN: 'HL',
    PERSONAL_LOAN: 'PL',
    AUTO_LOAN: 'AL',
    GOLD_LOAN: 'GL',
    EDUCATION_LOAN: 'EL',
    AGRICULTURE_LOAN: 'AG',
    MICROFINANCE: 'MF',
    CONSUMER_DURABLE_LOAN: 'CD',
    TERM_LOAN: 'TL',
    WORKING_CAPITAL: 'WC',
    TRADE_FINANCE: 'TF',
    SYNDICATED_LOAN: 'SL',
    BILL_DISCOUNTING: 'BD',
    LOAN_AGAINST_DEPOSIT: 'LAD',
  };

  // Full bootstrap list: the original 5 core sequences plus one
  // ACCOUNT_<TYPE> entry per AccountType (derived from the prefix map right
  // above, minus SAVINGS which the base list already provides as
  // type "SAVINGS" — bootstrapDefaults() still needs an ACCOUNT_SAVINGS row
  // too since AccountsService looks up `ACCOUNT_${accountType}`, so it's
  // NOT excluded here, only de-duplicated by type string).
  private readonly DEFAULT_CORE_SEQUENCES = [
    ...this.DEFAULT_CORE_SEQUENCES_BASE,
    ...Object.entries(this.DEFAULT_ACCOUNT_TYPE_PREFIXES).map(([type, prefix]) => ({
      type: `ACCOUNT_${type}`,
      prefix,
      separator: '-',
      startNumber: 1000,
      endNumber: 99999999,
      padding: 6,
    })),
  ];

  /** Auto-provisions the `ACCOUNT_<accountType>` sequence for a bank if it
   * doesn't already exist, using the correct type-specific prefix from
   * DEFAULT_ACCOUNT_TYPE_PREFIXES — self-heals a bank that never ran (or
   * pre-dates) bootstrapDefaults()/manual setup for this specific account
   * type, the first time that type is actually opened. No-ops silently if
   * the sequence already exists (created by someone else in the meantime,
   * or already configured) — AccountsService.create()'s caller always
   * re-attempts getNextNumber() right after calling this. */
  async ensureAccountTypeSequence(bankId: string, accountType: string): Promise<void> {
    const type = `ACCOUNT_${accountType}`;
    const existing = await this.nrRepo.findOne({ where: { bankId, type, branchId: IsNull() } });
    if (existing) return;

    const prefix = this.DEFAULT_ACCOUNT_TYPE_PREFIXES[accountType] || 'AC';
    // CRITICAL: never restart at 1000 when some OTHER range on this bank
    // already hands out numbers under the same prefix. Before this
    // ACCOUNT_<TYPE> sequence existed, every unconfigured type fell back to
    // the generic SAVINGS range (the "SB-000001 for an FD" bug this method
    // exists to fix) — so a bank that opened accounts under that fallback
    // already has live SB-00xxxx numbers. Seeding a fresh SB sequence at
    // 1000 then re-issues numbers that are already on real accounts, and the
    // insert dies on accounts' UQ_ACCOUNT_NUMBER_PER_BANK unique constraint.
    // Starting past the high-water mark of every same-prefix range keeps the
    // new sequence continuing the series instead of colliding with it.
    const samePrefix = await this.nrRepo.find({ where: { bankId, prefix } });
    const highWaterMark = samePrefix.reduce(
      (max, r) => Math.max(max, Number(r.currentNumber) || 0),
      0,
    );
    const startNumber = Math.max(1000, highWaterMark);

    try {
      const range = this.nrRepo.create({
        bankId,
        type,
        prefix,
        separator: '-',
        startNumber,
        currentNumber: startNumber,
        endNumber: 99999999,
        padding: 6,
        isActive: true,
        isExhausted: false,
        metadata: {},
      });
      await this.nrRepo.save(range);
    } catch (error) {
      // A concurrent request may have created it in between the read above
      // and this save (@Unique(bankId, type)) — fine, the caller's retry
      // will find it.
      this.logger.warn(`[ENSURE_ACCOUNT_SEQUENCE_SKIP]: ${type} for bank ${bankId}: ${getErrorMessage(error)}`);
    }
  }

  constructor(
    @InjectRepository(NumberRangeEntity)
    private readonly nrRepo: Repository<NumberRangeEntity>,
    private readonly dataSource: DataSource,
    @Inject(forwardRef(() => BanksService))
    private readonly banksService: BanksService,
    private readonly systemLogging: SystemLoggingService,
    private readonly series: NumberSeriesService,
  ) {}

  /**
   * CREATE: Initializes a new sequence
   * Logic: Handles optional prefix/metadata gracefully.
   */
  async create(dto: CreateNumberRangeDto, user: UserEntity) {
    try {
      const targetBankId = TenantScope.resolveBankScope(user, dto.bankId);

      if (!targetBankId) {
        throw new CodedBadRequestException(
          'NUMBER_RANGES.BANK_ID_REQUIRED',
          'Institutional Error: Target Bank ID is required for sequence initialization.',
        );
      }

      const bankResult = await this.banksService.findOne(targetBankId);
      const bank = bankResult?.data;

      if (!bank || !bank.isActive) {
        throw new CodedBadRequestException(
          'NUMBER_RANGES.BANK_MISSING_OR_INACTIVE',
          'Compliance Block: Target Bank is either missing or inactive.',
        );
      }

      const type = dto.type.toUpperCase().trim();

      if (
        dto.startNumber !== undefined &&
        dto.endNumber !== undefined &&
        dto.startNumber > dto.endNumber
      ) {
        throw new CodedBadRequestException(
          'NUMBER_RANGES.START_AFTER_END',
          'Configuration Error: startNumber cannot be greater than endNumber.',
        );
      }

      const existing = await this.nrRepo.findOne({
        where: { bankId: bank.id, type },
      });
      if (existing) {
        throw new CodedConflictException(
          'NUMBER_RANGES.SEQUENCE_ALREADY_EXISTS',
          `Configuration Conflict: Sequence '${type}' already exists for ${bank.name}.`,
          { type, name: bank.name },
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
        ...codedMessage('NUMBER_RANGES.INITIALIZED', `Sequence '${dto.type}' initialized successfully.`, { type: dto.type }),
        data: {
          ...savedRange,
          creator: auditData,
          updater: auditData,
        },
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new CodedInternalServerErrorException(
        'NUMBER_RANGES.SETUP_FAILED',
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
      throw new CodedBadRequestException('NUMBER_RANGES.BANK_ID_REQUIRED_BOOTSTRAP', 'Target Bank ID is required.');
    }

    const bankResult = await this.banksService.findOne(targetBankId);
    const bank = bankResult?.data;
    if (!bank || !bank.isActive) {
      throw new CodedBadRequestException(
        'NUMBER_RANGES.BANK_MISSING_OR_INACTIVE',
        'Compliance Block: Target Bank is either missing or inactive.',
      );
    }

    const existing = await this.nrRepo.find({
      where: { bankId: bank.id, branchId: IsNull() },
      select: { type: true },
    });
    const existingTypes = new Set(existing.map((e) => e.type));
    // Head office only makes its own series (branch codes). Customers,
    // accounts, loans and ledger numbers belong to each branch and are made
    // at branch onboarding (setupBranch) — or the first time they are used.
    const toCreate = this.DEFAULT_CORE_SEQUENCES.filter(
      (d) => HEAD_OFFICE_TYPES.includes(d.type) && !existingTypes.has(d.type),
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
      ...(created.length > 0
        ? codedMessage(
            'NUMBER_RANGES.DEFAULTS_CREATED',
            `${created.length} default sequence${created.length === 1 ? '' : 's'} created: ${created.join(', ')}.`,
            { count: created.length, types: created.join(', ') },
          )
        : codedMessage('NUMBER_RANGES.DEFAULTS_ALREADY_CONFIGURED', 'All core sequences are already configured for this bank.')),
      data: { created },
    };
  }

  /**
   * GET NEXT NUMBER: Atomic sequence generator
   * Logic: Gracefully handles missing prefixes and metadata separators.
   */
  async getNextNumber(
    bankIdentifier: string,
    type: string,
    scope?: { branchId?: string | null; date?: string | Date | null },
  ): Promise<string> {
    // Branch numbers (and head office's yearly ledger numbers) come from the
    // branch series; only head-office kinds and branch-less callers use the
    // bank-wide rows below.
    const upper = (type || '').toUpperCase().trim();
    if (bankIdentifier && (scope?.branchId || YEARLY_TYPES.has(upper)) && seriesKind(upper)) {
      const bank = /^[0-9a-f-]{36}$/i.test(bankIdentifier) ? { id: bankIdentifier } : (await this.banksService.findOne(bankIdentifier)).data;
      return this.series.next(bank.id, upper, { branchId: scope?.branchId ?? null, date: scope?.date ?? null });
    }
    try {
      // 🛡️ 1. Validation: Prevent 'null' from entering the flow
      if (!bankIdentifier || bankIdentifier === 'null') {
        throw new CodedBadRequestException(
          'NUMBER_RANGES.BANK_IDENTIFIER_INVALID',
          'Sequence Generation Error: Bank identifier is missing or invalid.',
        );
      }

      if (!type) {
        throw new CodedBadRequestException(
          'NUMBER_RANGES.TYPE_REQUIRED',
          'Sequence Generation Error: Sequence type is required.',
        );
      }

      // 2. Fetch Bank Details (Uses our safe findOne)
      const bankResult = await this.banksService.findOne(bankIdentifier);
      const bank = bankResult.data;

      // 3. Start Transaction — joins the ambient per-request transaction
      // (see TenantTransactionInterceptor's doc comment) rather than
      // opening a second one. Real correctness fix as a side effect: this
      // increment now rolls back along with whatever outer operation
      // (customer/account/loan creation) called into it, instead of
      // permanently consuming a sequence number even if the outer save
      // later failed.
      return await runInTransaction(async () => {
        const manager = this.dataSource.manager;
        const normalizedType = type.toUpperCase().trim();

        // 4. Fetch Range with Pessimistic Lock (Prevents double-counting)
        const range = await manager.findOne(NumberRangeEntity, {
          where: { bankId: bank.id, type: normalizedType, isActive: true, branchId: IsNull() },
          lock: { mode: 'pessimistic_write' },
        });

        if (!range) {
          throw new CodedNotFoundException(
            'NUMBER_RANGES.NO_ACTIVE_SEQUENCE',
            `No active sequence found for type '${normalizedType}' in ${bank.name}.`,
            { type: normalizedType, name: bank.name },
          );
        }

        if (range.isExhausted) {
          throw new CodedBadRequestException(
            'NUMBER_RANGES.EXHAUSTED',
            `Sequence '${normalizedType}' has been exhausted.`,
            { type: normalizedType },
          );
        }

        // 5. Increment and Boundary Logic
        const nextVal = (range.currentNumber || 0) + 1;

        if (nextVal > range.endNumber) {
          range.isExhausted = true;
          range.isActive = false;
          await manager.save(range);
          throw new CodedBadRequestException(
            'NUMBER_RANGES.LIMIT_REACHED',
            `Limit reached for ${normalizedType}. Please extend the range in settings.`,
            { type: normalizedType },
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
      throw new CodedInternalServerErrorException(
        'NUMBER_RANGES.GENERATION_FAILED',
        `Technical Failure: Could not generate the next sequence number for ${type}.`,
        { type },
      );
    }
  }

  /**
   * FIND ONE: Security-scoped lookup
   */
  async findOne(idOrType: string, user: UserEntity) {
    // 1. Guard against empty input
    if (!idOrType) {
      throw new CodedBadRequestException(
        'NUMBER_RANGES.IDENTIFIER_REQUIRED',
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
          branchId: true,
          showBranch: true,
          showYear: true,
          resetEachYear: true,
          lastYear: true,
          createdAt: true,
          updatedAt: true,
          // Select specific fields for the updater. id/roleType required by
          // AuditIdentity.resolve() (see audit-identity.util.ts) -- without
          // roleType the Platform-Owner masking check silently never triggers.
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
        throw new CodedNotFoundException(
          'NUMBER_RANGES.IDENTIFIER_NOT_FOUND',
          `Sequence identifier '${idOrType}' was not found.`,
          { idOrType },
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
      throw new CodedInternalServerErrorException('NUMBER_RANGES.UNEXPECTED_ERROR', 'An unexpected error occurred.');
    }
  }

  /**
   * UPDATE: Metadata updates
   */
  async update(id: string, dto: UpdateNumberRangeDto, user: UserEntity) {
    // Permission/tenant-scope check only — the `range` this returns is a
    // plain unlocked read and must NOT be used as the merge base below (see
    // the lock re-fetch immediately after), since getNextNumber() could
    // concurrently increment currentNumber in the window between here and
    // the save() at the bottom.
    const result = await this.findOne(id, user);
    const rangeId = result.data.id;

    return runInTransaction(async () => {
      const manager = this.dataSource.manager;
      // Same pessimistic lock getNextNumber() takes on this row — without
      // it, an admin editing an unrelated field (e.g. prefix/padding) here
      // races a live getNextNumber() call: this method's stale in-memory
      // currentNumber (read before that increment lands) gets written back
      // over the DB's newer value via the plain-object save() below, moving
      // the counter backwards and reissuing an already-handed-out number —
      // a real duplicate customer/account/loan number.
      const range = await manager.findOne(NumberRangeEntity, {
        where: { id: rangeId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!range) {
        throw new CodedNotFoundException('NUMBER_RANGES.NOT_FOUND', 'Sequence not found.', { id: rangeId });
      }
      this.assertCanEdit(user, range);

      // "Next number" is what people think in; it may only move forward, so
      // a number already handed out is never handed out again.
      const year = financialYearOf();
      const counters: Record<string, number> = { ...((range.metadata as any)?.years ?? {}) };
      const liveCurrent = range.resetEachYear ? (counters[year] ?? (range.lastYear === year ? range.currentNumber : range.startNumber - 1)) : range.currentNumber;
      if (dto.nextNumber !== undefined) {
        if (dto.nextNumber <= liveCurrent) {
          throw new CodedBadRequestException(
            'NUMBER_RANGES.NEXT_TOO_LOW',
            `The next number must be higher than the last one issued (${liveCurrent}).`,
            { last: liveCurrent },
          );
        }
        if (range.resetEachYear) {
          counters[year] = dto.nextNumber - 1;
          range.metadata = { ...(range.metadata ?? {}), years: counters } as any;
          range.lastYear = Math.max(range.lastYear ?? year, year);
          if (range.lastYear === year) range.currentNumber = dto.nextNumber - 1;
        } else {
          range.currentNumber = dto.nextNumber - 1;
        }
      }
      if (dto.endNumber !== undefined && dto.endNumber <= (dto.nextNumber !== undefined ? dto.nextNumber - 1 : liveCurrent)) {
        throw new CodedBadRequestException(
          'NUMBER_RANGES.END_TOO_LOW',
          'The last number must be higher than the numbers already issued.',
        );
      }
      if (dto.prefix !== undefined) dto.prefix = dto.prefix.toUpperCase().trim();
      if (dto.prefix !== undefined && dto.prefix && !/^[A-Z0-9]{1,10}$/.test(dto.prefix)) {
        throw new CodedBadRequestException('NUMBER_RANGES.PREFIX_LETTERS', 'Use only letters and digits in the prefix.');
      }
      if (dto.separator !== undefined && !/^[-/._]?$/.test(dto.separator)) {
        throw new CodedBadRequestException('NUMBER_RANGES.SEPARATOR_INVALID', 'The separator can be -, /, . or _ (or none).');
      }
      await this.assertStaysUnique(range, {
        prefix: dto.prefix !== undefined ? dto.prefix : range.prefix ?? '',
        showBranch: dto.showBranch !== undefined ? dto.showBranch : range.showBranch,
      });
      if (dto.showBranch !== undefined) range.showBranch = dto.showBranch;
      if (dto.showYear !== undefined) range.showYear = dto.showYear;
      if (dto.resetEachYear !== undefined && dto.resetEachYear !== range.resetEachYear) {
        // Switching yearly counting on starts this year's count where it is.
        if (dto.resetEachYear) {
          range.lastYear = year;
          range.metadata = { ...(range.metadata ?? {}), years: { ...counters, [year]: range.currentNumber } } as any;
        }
        range.resetEachYear = dto.resetEachYear;
      }

      if (
        dto.currentNumber !== undefined &&
        dto.currentNumber < range.currentNumber
      ) {
        throw new CodedBadRequestException(
          'NUMBER_RANGES.COUNTER_CANNOT_MOVE_BACKWARDS',
          'Audit Conflict: Counter cannot move backwards.',
        );
      }

      const effectiveStart = dto.startNumber ?? range.startNumber;
      const effectiveEnd = dto.endNumber ?? range.endNumber;
      if (
        (dto.startNumber !== undefined || dto.endNumber !== undefined) &&
        effectiveStart > effectiveEnd
      ) {
        throw new CodedBadRequestException(
          'NUMBER_RANGES.START_AFTER_END',
          'Configuration Error: startNumber cannot be greater than endNumber.',
        );
      }

      // Merge metadata safely to prevent overwriting other keys
      const updatedMetadata = dto.metadata
        ? { ...(dto.metadata || {}), ...(range.metadata || {}) }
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
      const updated = manager.merge(NumberRangeEntity, range, {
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
        ...codedMessage('NUMBER_RANGES.UPDATED', 'Updated.'),
        data: await manager.save(updated),
      };
    });
  }

  /**
   * TOGGLE STATUS
   */
  async toggleStatus(id: string, isActive: boolean, user: UserEntity) {
    try {
      // 1. Reuse findOne for existence and permission checks
      const result = await this.findOne(id, user);
      const range = result.data;
      this.assertCanEdit(user, range as NumberRangeEntity);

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
        ...codedMessage(
          isActive ? 'NUMBER_RANGES.STATUS_ACTIVATED' : 'NUMBER_RANGES.STATUS_DEACTIVATED',
          `Sequence '${range.type}' is now ${isActive ? 'Active' : 'Inactive'}.`,
          { type: range.type },
        ),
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

      throw new CodedInternalServerErrorException(
        'NUMBER_RANGES.STATUS_UPDATE_FAILED',
        'An unexpected error occurred while updating the sequence status.',
      );
    }
  }

  /**
   * FIND ALL
   */
  async findAllByBank(user: UserEntity, requestedBankId?: string) {
    try {
      // 1. Determine Scope: Platform Owner sees all (or a specific bank via requestedBankId), others see only their bank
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

      throw new CodedInternalServerErrorException(
        'NUMBER_RANGES.LIST_RETRIEVE_FAILED',
        'An unexpected error occurred while retrieving the number ranges.',
      );
    }
  }

  /** Branch users change only their own branch's series; head office
   *  changes any branch's and its own; the platform only with a grant. */
  private assertCanEdit(user: UserEntity, range: NumberRangeEntity) {
    TenantScope.assertBankAccess(user, range.bankId, 'this number range');
    if (TenantScope.isPlatformUser(user)) return;
    if (user.branchId && range.branchId !== user.branchId) {
      throw new CodedForbiddenException(
        'NUMBER_RANGES.OTHER_BRANCH',
        "You can change only your own branch's number ranges.",
      );
    }
  }

  /** Numbers must stay unique across the bank. A branch series without the
   *  branch code in it needs a prefix no other series of that kind uses. */
  private async assertStaysUnique(range: NumberRangeEntity, next: { prefix: string; showBranch: boolean }) {
    if (!range.branchId || next.showBranch) return;
    const clash = await this.nrRepo.find({ where: { bankId: range.bankId, type: range.type } });
    const other = clash.find(r => r.id !== range.id && (r.prefix ?? '').toUpperCase() === next.prefix.toUpperCase()
      && !(r.branchId && r.showBranch));
    if (other) {
      throw new CodedBadRequestException(
        'NUMBER_RANGES.PREFIX_CLASH',
        'Another branch uses the same prefix for this kind of number. Keep the branch code in the number, or choose a different prefix.',
      );
    }
  }

  // ── Branch number ranges ────────────────────────────────────────────────

  /** Which branch a request is about: branch users always their own; head
   *  office any branch of its bank (checked); platform with a support grant. */
  private async resolveBranch(user: UserEntity, bankId: string, branchId: string) {
    const rows = await this.dataSource.query(
      `SELECT id, "bankId", name, "branchCode" FROM branches WHERE id = $1 AND deleted_at IS NULL`, [branchId],
    );
    const b = rows[0];
    if (!b || b.bankId !== bankId) {
      throw new CodedNotFoundException('NUMBER_RANGES.BRANCH_NOT_FOUND', 'That branch was not found in this bank.');
    }
    TenantScope.assertBranchAccess(user, bankId, branchId, "this branch's number ranges");
    return b as { id: string; bankId: string; name: string; branchCode: string | null };
  }

  /** One card: the series plus what it has issued and will issue next. */
  private async describe(r: NumberRangeEntity, branchPart: string | null) {
    const year = financialYearOf();
    const counters: Record<string, number> = (r.metadata as any)?.years ?? {};
    const current = r.resetEachYear ? (counters[year] ?? (r.lastYear === year ? r.currentNumber : r.startNumber - 1)) : r.currentNumber;
    const issuedSome = current >= r.startNumber;
    const shownYear = r.showYear ? year : null;
    const capacity = Math.max(1, r.endNumber - r.startNumber + 1);
    return {
      id: r.id, type: r.type, branchId: r.branchId, prefix: r.prefix, separator: r.separator,
      padding: r.padding, startNumber: r.startNumber, endNumber: r.endNumber, currentNumber: current,
      showBranch: r.showBranch, showYear: r.showYear, resetEachYear: r.resetEachYear,
      isActive: r.isActive, isExhausted: r.isExhausted, updatedAt: r.updatedAt,
      branchPart,
      lastIssued: issuedSome ? formatSeriesNumber(r, current, branchPart, shownYear) : null,
      next: current + 1 <= r.endNumber ? formatSeriesNumber(r, current + 1, branchPart, shownYear) : null,
      issued: Math.max(0, current - r.startNumber + 1),
      left: Math.max(0, r.endNumber - current),
      usedShare: Math.min(1, Math.max(0, (current - r.startNumber + 1) / capacity)),
      year: r.resetEachYear ? year : null,
    };
  }

  /** A branch's series (cards) and the kinds it is still missing. */
  async listForBranch(user: UserEntity, requestedBankId: string | undefined, branchId: string) {
    const bankId = TenantScope.resolveBankScope(user, requestedBankId ?? user.bankId);
    if (!bankId) throw new CodedBadRequestException('NUMBER_RANGES.BANK_ID_REQUIRED', 'Target Bank ID is required.');
    const branch = await this.resolveBranch(user, bankId, branchId);
    const rows = await this.nrRepo.find({ where: { bankId, branchId: branch.id } });
    const part = await this.series.branchCodePart(this.dataSource.manager, branch.id);
    const kinds = await this.series.kindsForBranch(this.dataSource.manager, bankId);
    const order = new Map(kinds.map((k, i) => [k.type, i]));
    rows.sort((a, b) => (order.get(a.type) ?? 999) - (order.get(b.type) ?? 999) || a.type.localeCompare(b.type));
    const missing = kinds.map(k => k.type).filter(t => !rows.some(r => r.type === t));
    return {
      success: true,
      data: {
        branch: { id: branch.id, name: branch.name, branchCode: branch.branchCode, part },
        ranges: await Promise.all(rows.map(r => this.describe(r, part))),
        missing,
      },
    };
  }

  /** Head office's own series: branch codes and head-office ledger numbers. */
  async listForHeadOffice(user: UserEntity, requestedBankId?: string) {
    const bankId = TenantScope.resolveBankScope(user, requestedBankId ?? user.bankId);
    if (!bankId) throw new CodedBadRequestException('NUMBER_RANGES.BANK_ID_REQUIRED', 'Target Bank ID is required.');
    if (user.branchId && !TenantScope.isPlatformUser(user)) {
      throw new CodedForbiddenException('NUMBER_RANGES.HEAD_OFFICE_ONLY', "Head office's number ranges are managed by head office.");
    }
    const rows = await this.nrRepo.find({ where: { bankId, branchId: IsNull() } });
    const keep = rows.filter(r => HEAD_OFFICE_TYPES.includes(r.type) || YEARLY_TYPES.has(r.type));
    const missing = HEAD_OFFICE_TYPES.filter(t => !rows.some(r => r.type === t));
    return { success: true, data: { ranges: await Promise.all(keep.map(r => this.describe(r, null))), missing } };
  }

  /** Makes every missing series of a branch in one go (branch onboarding,
   *  or the "Create missing" button). */
  async setupBranchRanges(user: UserEntity, requestedBankId: string | undefined, branchId: string) {
    const bankId = TenantScope.resolveBankScope(user, requestedBankId ?? user.bankId);
    if (!bankId) throw new CodedBadRequestException('NUMBER_RANGES.BANK_ID_REQUIRED', 'Target Bank ID is required.');
    await this.resolveBranch(user, bankId, branchId);
    const made = await this.series.setupBranch(bankId, branchId, user.id);
    return {
      success: true,
      ...(made.length
        ? codedMessage('NUMBER_RANGES.BRANCH_SET_UP', `${made.length} number series created for this branch.`, { count: made.length })
        : codedMessage('NUMBER_RANGES.BRANCH_ALREADY_SET_UP', 'This branch already has all its number series.')),
      data: { created: made },
    };
  }

  /** What the next number will look like, without using it up. */
  async previewNext(user: UserEntity, requestedBankId: string | undefined, type: string, branchId?: string) {
    const bankId = TenantScope.resolveBankScope(user, requestedBankId ?? user.bankId);
    if (!bankId) throw new CodedBadRequestException('NUMBER_RANGES.BANK_ID_REQUIRED', 'Target Bank ID is required.');
    const t = (type || '').toUpperCase().trim();
    if (branchId) await this.resolveBranch(user, bankId, branchId);
    const row = await this.nrRepo.findOne({ where: branchId ? { bankId, branchId, type: t } : { bankId, branchId: IsNull(), type: t } });
    if (!row) return { success: true, data: { type: t, next: null } };
    const part = branchId ? await this.series.branchCodePart(this.dataSource.manager, branchId) : null;
    const d = await this.describe(row, part);
    return { success: true, data: { type: t, next: d.next, lastIssued: d.lastIssued } };
  }
}

