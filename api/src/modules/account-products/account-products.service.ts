import { Injectable, Logger } from '@nestjs/common';
import {
  CodedNotFoundException,
  CodedForbiddenException,
  CodedConflictException,
  CodedBadRequestException,
} from '../../common/utils/coded-exception.util';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Like, IsNull } from 'typeorm';
import {
  AccountProductEntity,
  ProductCategory,
  PenaltyChargeType,
} from './entities/account-product.entity';
import {
  AccountType,
  AccountEntity,
} from '../accounting/entities/account.entity';
import { UserEntity } from '../users/entities/user.entity';
import { BankEntity } from '../banks/entities/bank.entity';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { codedMessage } from '../../common/utils/coded-message.util';
import {
  CreateAccountProductDto,
  UpdateAccountProductDto,
  SimulateInterestDto,
  SimulateProductCategory,
} from './dto/account-product.dto';
import { RecordLockService } from '../record-locks/record-lock.service';
import {
  simulateLoanInterest,
  simulateDepositInterest,
} from './interest-simulation.util';
import { AccrualTimingMode } from '../../common/utils/accrual-period.util';
import { SystemLoggingService } from '../system-logs/system-logging.service';

// Which AccountType values belong to LOAN vs DEPOSIT
const LOAN_TYPES: AccountType[] = [
  AccountType.HOME_LOAN,
  AccountType.PERSONAL_LOAN,
  AccountType.AUTO_LOAN,
  AccountType.GOLD_LOAN,
  AccountType.EDUCATION_LOAN,
  AccountType.CASH_CREDIT,
  AccountType.OVERDRAFT,
  AccountType.AGRICULTURE_LOAN,
  AccountType.MICROFINANCE,
  AccountType.CONSUMER_DURABLE_LOAN,
  AccountType.TERM_LOAN,
  AccountType.WORKING_CAPITAL,
  AccountType.TRADE_FINANCE,
  AccountType.SYNDICATED_LOAN,
  AccountType.BILL_DISCOUNTING,
  AccountType.LOAN_AGAINST_DEPOSIT,
];

@Injectable()
export class AccountProductsService {
  private readonly logger = new Logger(AccountProductsService.name);

  constructor(
    @InjectRepository(AccountProductEntity)
    private readonly repo: Repository<AccountProductEntity>,
    @InjectRepository(AccountEntity)
    private readonly accountRepo: Repository<AccountEntity>,
    @InjectRepository(BankEntity)
    private readonly bankRepo: Repository<BankEntity>,
    private readonly recordLockService: RecordLockService,
    private readonly systemLogging: SystemLoggingService,
  ) {}

  /** Fire-and-forget System Log capture for high-risk rejections — mirrors the
   * identical helper already proven in BranchesService/BankProductService. */
  private logSecurityEvent(params: {
    message: string;
    operation: string;
    user: UserEntity;
    context?: Record<string, unknown>;
  }): void {
    this.systemLogging
      .logError({
        severity: 'WARNING',
        category: 'BUSINESS_LOGIC',
        message: params.message,
        operation: params.operation,
        bankId: params.user.bankId ?? null,
        userId: params.user.id,
        statusCode: 403,
        context: params.context,
      })
      .catch(() => {});
  }

  /** Refuse to delete a product that at least one open account was created against. */
  private async assertNotInUse(product: AccountProductEntity) {
    const inUse = await this.accountRepo.count({
      where: { productId: product.id },
    });
    if (inUse > 0) {
      throw new CodedConflictException(
        'ACCOUNT_PRODUCTS.IN_USE',
        `Cannot delete '${product.productName}': ${inUse} account${inUse === 1 ? ' is' : 's are'} still open against this product.`,
        { productName: product.productName, count: inUse },
      );
    }
  }

  private assertScope(
    user: UserEntity,
    bankId: string,
    operation = 'AccountProductsService.assertScope',
  ) {
    try {
      TenantScope.assertBankAccess(
        user,
        bankId,
        'account products for this institution',
      );
      // assertBankAccess fully bypasses for platform callers — this is the
      // finer, dual-use-aware gate for the tenant-scoped case. account-
      // products is dual-use the same way users/roles are: a platform-
      // owned template (bankId null) stays freely manageable, but a
      // SPECIFIC bank's own products (its own rates/limits) are tenant
      // configuration now walled off the same as branches/number-ranges.
      // See TenantScope.assertPlatformResourceGrant()'s own doc comment.
      TenantScope.assertPlatformResourceGrant(user, bankId, 'account-products');
    } catch (error) {
      this.logSecurityEvent({
        message:
          'Tenant bypass attempt: user tried to access account products outside their own bank.',
        operation,
        user,
        context: { attemptedBankId: bankId },
      });
      throw error;
    }
  }

  /** Derive ProductCategory from AccountType */
  private deriveCategory(accountType: AccountType): ProductCategory {
    return LOAN_TYPES.includes(accountType)
      ? ProductCategory.LOAN
      : ProductCategory.DEPOSIT;
  }

  // A deposit product can legitimately sit at "no rate configured yet"
  // while a bank admin is still setting it up (the UI already shows a soft
  // "this product currently earns no interest" note for that case) — but a
  // LOAN product with no/zero rate is never valid; it's unusable the moment
  // a customer tries to apply (create-loan-application.dto.ts's own
  // `@Min(0.1, {message: 'Interest Rate must be greater than zero.'})`
  // already rejects it there). Catching it here, at the source, instead of
  // only downstream at application time, is what stops a product like that
  // from ever being saved in the first place. Same message both places on
  // purpose, so a bank admin sees the identical wording that later blocked
  // the loan officer.
  private assertValidInterestRate(product: {
    productCategory: ProductCategory;
    interestRate: number | null;
    productName?: string;
  }) {
    if (
      product.productCategory === ProductCategory.LOAN &&
      !(Number(product.interestRate) > 0)
    ) {
      throw new CodedBadRequestException(
        'ACCOUNT_PRODUCTS.INTEREST_RATE_MUST_BE_POSITIVE',
        `Interest Rate must be greater than zero${product.productName ? ` (${product.productName})` : ''}.`,
        { productName: product.productName ?? '' },
      );
    }
  }

  /**
   * Auto-generate productCode from accountType + accountSubtype.
   * Format: SAVINGS | PERSONAL_LOAN | PERSONAL_LOAN_SALARY | PERSONAL_LOAN_2
   * Appends _2, _3 … if the base code is already taken by this bank.
   */
  private async generateProductCode(
    bankId: string | null,
    accountType: string,
    accountSubtype?: string,
  ): Promise<string> {
    const base = accountSubtype
      ? `${accountType}_${accountSubtype.toUpperCase().replace(/\s+/g, '_')}`
      : accountType;
    const bankScope = bankId ? { bankId } : { bankId: IsNull() };

    // Check if base code is free
    const existing = await this.repo.findOne({
      where: { ...bankScope, productCode: base },
    });
    if (!existing) return base;

    // Find next available suffix
    const withPrefix = await this.repo.find({
      where: { ...bankScope, productCode: Like(`${base}_%`) },
      select: ['productCode'],
    });
    const usedSuffixes = withPrefix
      .map((p) => {
        const suffix = p.productCode.slice(base.length + 1);
        return parseInt(suffix, 10);
      })
      .filter((n) => !isNaN(n));
    const next = usedSuffixes.length > 0 ? Math.max(...usedSuffixes) + 1 : 2;
    return `${base}_${next}`;
  }

  // ── READ ──────────────────────────────────────────────────────────────

  /**
   * A bank's own products PLUS every platform-level template (bankId null) —
   * so a branch opening an account, or the bank's own product-management tab,
   * sees global templates a Platform Owner defined as reusable by everyone,
   * alongside whatever this bank defined for itself.
   */
  findAll(
    bankId: string,
    activeOnly = false,
    user: UserEntity,
  ): Promise<AccountProductEntity[]> {
    this.assertScope(user, bankId, 'AccountProductsService.findAll');
    const scopes = [{ bankId }, { bankId: IsNull() }];
    return this.repo.find({
      where: activeOnly
        ? scopes.map((s) => ({ ...s, isActive: true }))
        : scopes,
      order: { productCategory: 'ASC', accountType: 'ASC', productName: 'ASC' },
      // Defensive cap — this is an admin-curated catalog (realistically dozens
      // of products per bank), not a transactional table, so a manual "load
      // more" isn't warranted; this just guards against pathological growth.
      take: 500,
    });
  }

  /**
   * Global "Manage Bank Products" list — a platform caller sees only
   * platform-owned templates (bankId null) here now, not every bank's own
   * products (that was a genuine cross-tenant leak — every bank's own rates
   * and limits, visible with zero restriction). A bank-scoped viewer is
   * unaffected: their own bank's products plus platform templates (mirrors
   * RolesService.findAll's identical global-template visibility rule).
   */
  findAllGlobal(user: UserEntity): Promise<AccountProductEntity[]> {
    const where = TenantScope.isPlatformUser(user)
      ? { bankId: IsNull() }
      : [{ bankId: user.bankId as string }, { bankId: IsNull() }];
    return this.repo.find({
      where,
      relations: ['bank'],
      order: { productCategory: 'ASC', accountType: 'ASC', productName: 'ASC' },
      take: 500,
    });
  }

  async findOne(bankId: string, id: string): Promise<AccountProductEntity> {
    const product = await this.repo.findOne({ where: { id, bankId } });
    if (!product)
      throw new CodedNotFoundException('ACCOUNT_PRODUCTS.NOT_FOUND', `Account product '${id}' not found.`, { id });
    return product;
  }

  /**
   * Read-only lookup for a bank's own Account Products tab — also matches
   * platform-level templates (bankId null), since findAll() surfaces those
   * too as reusable and a bank should be able to open/view one it's actually
   * using. Mutations deliberately stay on the stricter findOne() above: a
   * bank-scoped user must never modify a platform-wide template out from
   * under every other bank relying on it (only a Platform Admin can, via
   * the global routes).
   */
  async findOneForBank(
    bankId: string,
    id: string,
    user: UserEntity,
  ): Promise<AccountProductEntity> {
    this.assertScope(user, bankId, 'AccountProductsService.findOneForBank');
    // View-only path — never reused by a save(), so eager-loading these
    // relations here carries none of the stale-relation risk that findOne()
    // (the mutation path) would.
    const product = await this.repo.findOne({
      where: { id },
      relations: ['creator', 'updater'],
    });
    if (!product || (product.bankId !== null && product.bankId !== bankId)) {
      throw new CodedNotFoundException('ACCOUNT_PRODUCTS.NOT_FOUND', `Account product '${id}' not found.`, { id });
    }
    return product;
  }

  /**
   * Looked up by id alone (no bankId URL segment on the global routes), then
   * scope-checked against whatever bank that product actually belongs to. A
   * platform-level template (bankId null) may only be mutated by a Super
   * Admin — a bank can reuse a shared template but shouldn't be able to edit
   * or delete it out from under every other bank relying on it.
   */
  async findOneGlobal(
    id: string,
    user: UserEntity,
  ): Promise<AccountProductEntity> {
    const product = await this.repo.findOne({
      where: { id },
      relations: ['bank', 'creator', 'updater'],
    });
    if (!product)
      throw new CodedNotFoundException('ACCOUNT_PRODUCTS.NOT_FOUND', `Account product '${id}' not found.`, { id });
    if (product.bankId) {
      this.assertScope(user, product.bankId, 'AccountProductsService.findOneGlobal');
    } else if (!TenantScope.isPlatformUser(user)) {
      this.logSecurityEvent({
        message:
          'Access denied: non-platform user tried to modify a platform-level product template.',
        operation: 'AccountProductsService.findOneGlobal',
        user,
        context: { productId: id },
      });
      throw new CodedForbiddenException(
        'ACCOUNT_PRODUCTS.PLATFORM_TEMPLATE_MODIFY_DENIED',
        'Access Denied: Only a Platform Admin can modify a platform-level product template.',
      );
    }
    return product;
  }

  // ── CREATE ────────────────────────────────────────────────────────────

  async create(
    bankId: string,
    dto: CreateAccountProductDto,
    user: UserEntity,
  ): Promise<AccountProductEntity> {
    this.assertScope(user, bankId);
    return this.createInternal(bankId, dto, user);
  }

  /**
   * Global create — bankId comes from the request body (resolved by the
   * controller via TenantScope.resolveBankScope) rather than a URL segment,
   * so it can be null for a platform-level template.
   */
  async createGlobal(
    bankId: string | null,
    dto: CreateAccountProductDto,
    user: UserEntity,
  ): Promise<AccountProductEntity> {
    if (bankId) this.assertScope(user, bankId);
    return this.createInternal(bankId, dto, user);
  }

  private async createInternal(
    bankId: string | null,
    dto: CreateAccountProductDto,
    user: UserEntity,
  ): Promise<AccountProductEntity> {
    if (!dto.accountType) {
      throw new Error(
        'accountType is required when creating an account product.',
      );
    }

    if (bankId) {
      const bank = await this.bankRepo.findOne({ where: { id: bankId } });
      if (!bank) throw new CodedNotFoundException('ACCOUNT_PRODUCTS.BANK_NOT_FOUND', 'Bank not found.');
      if (!bank.isActive)
        throw new CodedForbiddenException(
          'ACCOUNT_PRODUCTS.BANK_DISABLED',
          'Cannot create a product for a disabled bank.',
        );
    }

    const productCode = await this.generateProductCode(
      bankId,
      dto.accountType,
      dto.accountSubtype,
    );
    const productCategory = this.deriveCategory(dto.accountType);
    const { bankId: _ignored, ...rest } = dto;

    const product = this.repo.create({
      ...rest,
      // penaltyChargeType/Value are NOT NULL columns with a DB default — but a
      // default only applies when the column is left OFF the insert entirely.
      // An explicit null (e.g. a client that never touched these fields) is
      // still written as literal NULL and violates the constraint, so it's
      // coalesced here rather than trusted to always arrive as undefined.
      penaltyChargeType: rest.penaltyChargeType ?? PenaltyChargeType.NONE,
      penaltyChargeValue: rest.penaltyChargeValue ?? 0,
      productCode,
      productCategory,
      bankId,
      isActive: true,
      createdBy: user.id,
      updatedBy: user.id,
    });
    this.assertValidInterestRate(product);

    const saved = await this.repo.save(product);
    this.logger.log(
      `[PRODUCT_CREATED] ${saved.productCode} (${saved.accountType}) for bank=${bankId ?? 'PLATFORM'} by ${user.email}`,
    );
    return saved;
  }

  // ── UPDATE ────────────────────────────────────────────────────────────

  async update(
    bankId: string,
    id: string,
    dto: UpdateAccountProductDto,
    user: UserEntity,
  ): Promise<AccountProductEntity> {
    this.assertScope(user, bankId);
    const product = await this.findOne(bankId, id);
    await this.recordLockService.checkLock(
      'account-products',
      id,
      user,
      product.productName,
    );
    // productCode and accountType are immutable after creation
    const { accountType: _type, ...updateFields } = dto as any;
    Object.assign(product, { ...updateFields, updatedBy: user.id });
    this.assertValidInterestRate(product);
    const saved = await this.repo.save(product);
    await this.recordLockService.release('account-products', id, user);
    return saved;
  }

  async toggleStatus(
    bankId: string,
    id: string,
    isActive: boolean,
    user: UserEntity,
  ): Promise<AccountProductEntity> {
    this.assertScope(user, bankId);
    const product = await this.findOne(bankId, id);
    product.isActive = isActive;
    product.updatedBy = user.id;
    return this.repo.save(product);
  }

  async updateGlobal(
    id: string,
    dto: UpdateAccountProductDto,
    user: UserEntity,
  ): Promise<AccountProductEntity> {
    const product = await this.findOneGlobal(id, user);
    await this.recordLockService.checkLock(
      'account-products',
      id,
      user,
      product.productName,
    );
    const { accountType: _type, ...updateFields } = dto as any;
    Object.assign(product, { ...updateFields, updatedBy: user.id });
    this.assertValidInterestRate(product);
    // findOneGlobal() above now loads the `updater` relation; left attached,
    // save() derives updated_by's FK from that STALE object instead of the
    // updatedBy scalar just set (same bug class fixed in Banks/Branches/
    // Roles/Customers/Accounts).
    delete (product as any).updater;
    const saved = await this.repo.save(product);
    await this.recordLockService.release('account-products', id, user);
    return saved;
  }

  async toggleStatusGlobal(
    id: string,
    isActive: boolean,
    user: UserEntity,
  ): Promise<AccountProductEntity> {
    const product = await this.findOneGlobal(id, user);
    product.isActive = isActive;
    product.updatedBy = user.id;
    delete (product as any).updater;
    return this.repo.save(product);
  }

  // ── DELETE ────────────────────────────────────────────────────────────

  async remove(
    bankId: string,
    id: string,
    user: UserEntity,
  ): Promise<{ message: string }> {
    this.assertScope(user, bankId);
    const product = await this.findOne(bankId, id);
    await this.assertNotInUse(product);
    await this.repo.remove(product);
    return codedMessage('ACCOUNT_PRODUCTS.DELETED', `Product '${product.productName}' deleted.`, { name: product.productName });
  }

  async removeGlobal(
    id: string,
    user: UserEntity,
  ): Promise<{ message: string }> {
    const product = await this.findOneGlobal(id, user);
    await this.assertNotInUse(product);
    await this.repo.remove(product);
    return codedMessage('ACCOUNT_PRODUCTS.DELETED', `Product '${product.productName}' deleted.`, { name: product.productName });
  }

  // ── Interest simulation ("Test this product") ────────────────────────────
  // Pure delegation to interest-simulation.util.ts, which itself calls the
  // exact same computeAccrual()/computeDepositAccrual() the real
  // interest-crediting job and manual-apply paths use — this method's only
  // job is mapping the DTO's flat field names onto each simulator's input
  // shape. No DB read/write at all (a hypothetical scenario, not a real
  // product), so unlike every other method here this never touches `repo`.
  simulateInterest(dto: SimulateInterestDto) {
    const accrualTimingMode = (dto.accrualTimingMode ??
      'ROLLING_24H') as AccrualTimingMode;

    if (dto.category === SimulateProductCategory.LOAN) {
      return simulateLoanInterest({
        principal: dto.principal,
        annualRatePercent: dto.annualRatePercent,
        accrualFrequency: dto.accrualFrequency ?? 'MONTHLY',
        accrualTimingMode,
        penalInterestRate: dto.penalInterestRate ?? null,
        tenureMonths: dto.tenureMonths ?? null,
        closureDays: dto.closureDays ?? 30,
        foreclosureChargePercent: dto.foreclosureChargePercent ?? null,
        processingFeeType: dto.processingFeeType ?? null,
        processingFeeValue: dto.processingFeeValue ?? null,
        shareCreditType: dto.shareCreditType ?? null,
        shareCreditValue: dto.shareCreditValue ?? null,
      });
    }

    return simulateDepositInterest({
      principal: dto.principal,
      annualRatePercent: dto.annualRatePercent,
      compoundingFreq: dto.compoundingFreq ?? null,
      payoutFreq: dto.payoutFreq ?? null,
      accrualTimingMode,
      tenureMonths: dto.tenureMonths ?? null,
      seniorCitizenExtraRatePercent: dto.seniorCitizenExtraRatePercent ?? null,
    });
  }
}
