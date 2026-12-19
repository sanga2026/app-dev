import { Injectable, Logger } from '@nestjs/common';
import {
  CodedNotFoundException,
  CodedForbiddenException,
  CodedConflictException,
  CodedBadRequestException,
} from '../../common/utils/coded-exception.util';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Like, IsNull, DataSource } from 'typeorm';
import { GL_RESERVED_CODE_MAX_DEFAULT } from '../general-ledger/chart-of-accounts.const';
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
import { LoanApplicationEntity } from '../loans/entities/loan-application.entity';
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
import { EntityChangeLogService } from '../../common/services/entity-change-log.service';
import {
  sanitizeLocalizedNames,
  ACCOUNT_PRODUCT_LOCALIZABLE_NAME_FIELDS,
} from '../../common/utils/localized-names.util';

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
    @InjectRepository(LoanApplicationEntity)
    private readonly loanRepo: Repository<LoanApplicationEntity>,
    private readonly recordLockService: RecordLockService,
    private readonly systemLogging: SystemLoggingService,
    private readonly changeLogService: EntityChangeLogService,
    private readonly dataSource: DataSource,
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

  /** Refuse to delete a product that at least one open account was created
   * against, that at least one loan (PENDING/APPROVED/DISBURSED — same
   * "created against", no status filter, mirroring the account check above)
   * was created against, or that another product still targets via
   * targetSavingsProductId/targetShareProductId.
   *
   * The loan check mirrors BankProductService.deleteProduct()'s identical
   * guard on the legacy catalog — LoanApplicationEntity.productId has no DB
   * FK (see that entity's own comment: avoids a circular module import),
   * so without this a LOAN-category product could be deleted out from
   * under live loans, silently breaking resolveLoanProduct() for every
   * accrual/fee/target-crediting computation on them.
   *
   * The target-product check guards the newer targetSavingsProductId/
   * targetShareProductId self-reference (also FK-less, same reasoning): a
   * SAVINGS/SHARE product with zero accounts opened yet could otherwise be
   * deleted while a LOAN product still requires it, permanently breaking
   * that loan's disbursement (MakerCheckerService.disburseRequest() would
   * find no matching wallet and surface a confusing "customer has no
   * wallet" error with no trail back to the real cause). */
  private async assertNotInUse(product: AccountProductEntity) {
    const [accountsInUse, loansInUse, targetedByCount] = await Promise.all([
      this.accountRepo.count({ where: { productId: product.id } }),
      this.loanRepo.count({ where: { productId: product.id } }),
      this.repo.count({
        where: [
          { targetSavingsProductId: product.id },
          { targetShareProductId: product.id },
        ],
      }),
    ]);
    if (accountsInUse > 0) {
      throw new CodedConflictException(
        'ACCOUNT_PRODUCTS.IN_USE',
        `Cannot delete '${product.productName}': ${accountsInUse} account${accountsInUse === 1 ? ' is' : 's are'} still open against this product.`,
        { productName: product.productName, count: accountsInUse },
      );
    }
    if (loansInUse > 0) {
      throw new CodedConflictException(
        'ACCOUNT_PRODUCTS.LOANS_IN_USE',
        `Cannot delete '${product.productName}': ${loansInUse} loan${loansInUse === 1 ? ' was' : 's were'} created against this product.`,
        { productName: product.productName, count: loansInUse },
      );
    }
    if (targetedByCount > 0) {
      throw new CodedConflictException(
        'ACCOUNT_PRODUCTS.TARGETED_BY_LOAN_PRODUCT',
        `Cannot delete '${product.productName}': ${targetedByCount} other product${targetedByCount === 1 ? '' : 's'} still target it for interest/share crediting. Update those products first.`,
        { productName: product.productName, count: targetedByCount },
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

  /**
   * Deploy-order guardrail: a bank must configure at least one active
   * SAVINGS product before it can create a SHARE product, and at least one
   * active SAVINGS AND SHARE product before creating anything else (LOAN or
   * any other DEPOSIT-family type) — mirrors BanksService.getDeployChecklist()'s
   * own savingsCount/shareCount definitions exactly (same accountType
   * filters, same own-bank-only scope excluding platform templates) so the
   * two can never disagree about what "a savings/share product" means.
   * Deliberately keyed off accountType, NOT productCategory — SHARE derives
   * to ProductCategory.DEPOSIT today (deriveCategory() only distinguishes
   * LOAN_TYPES), so a productCategory-based check would never actually catch
   * "creating SHARE with zero SAVINGS products". Only called for a real
   * bank (bankId truthy) — a platform-level template has no "this bank's
   * readiness" concept, same exclusion getDeployChecklist() already makes.
   */
  private async assertProductOrder(bankId: string, accountType: AccountType) {
    if (accountType === AccountType.SAVINGS) return; // first in the order, no prerequisite

    const savingsCount = await this.repo.count({
      where: { bankId, isActive: true, accountType: AccountType.SAVINGS },
    });

    if (accountType === AccountType.SHARE) {
      if (savingsCount === 0) {
        throw new CodedBadRequestException(
          'ACCOUNT_PRODUCTS.SHARE_REQUIRES_SAVINGS',
          'Create at least one active Savings product for this bank before creating a Share product.',
        );
      }
      return;
    }

    // Everything else (LOAN and any other DEPOSIT-family type) needs both.
    const shareCount = await this.repo.count({
      where: { bankId, isActive: true, accountType: AccountType.SHARE },
    });
    if (savingsCount === 0 || shareCount === 0) {
      throw new CodedBadRequestException(
        'ACCOUNT_PRODUCTS.PRODUCT_ORDER_VIOLATION',
        'Create at least one active Savings product and one active Share product for this bank before creating this product.',
        {
          missingSavings: savingsCount === 0 ? 'true' : 'false',
          missingShare: shareCount === 0 ? 'true' : 'false',
        },
      );
    }
  }

  /**
   * LOAN-category products must link a specific SAVINGS product to credit
   * net disbursement proceeds against — enforced here (create only, never
   * update — see UpdateAccountProductDto's own comment) so a pre-existing
   * loan product is never retroactively invalidated by an unrelated field
   * edit. targetShareProductId stays optional even for LOAN — omitting it
   * means "this product never credits a Share Account", not an error (see
   * MakerCheckerService.disburseRequest()'s branching). Both references, when
   * present, are validated the same way via assertValidTargetProduct(): must
   * be an ACTIVE product of the matching accountType, owned by THIS bank
   * specifically (never a platform template, never another bank's product).
   */
  private async assertTargetProducts(
    bankId: string,
    productCategory: ProductCategory,
    dto: { targetSavingsProductId?: string | null; targetShareProductId?: string | null },
  ) {
    if (productCategory === ProductCategory.LOAN && !dto.targetSavingsProductId) {
      throw new CodedBadRequestException(
        'ACCOUNT_PRODUCTS.TARGET_SAVINGS_REQUIRED',
        'Select which Savings product this loan product credits its disbursed proceeds against.',
      );
    }
    if (dto.targetSavingsProductId) {
      await this.assertValidTargetProduct(
        bankId,
        dto.targetSavingsProductId,
        AccountType.SAVINGS,
        'ACCOUNT_PRODUCTS.INVALID_TARGET_SAVINGS_PRODUCT',
      );
    }
    if (dto.targetShareProductId) {
      await this.assertValidTargetProduct(
        bankId,
        dto.targetShareProductId,
        AccountType.SHARE,
        'ACCOUNT_PRODUCTS.INVALID_TARGET_SHARE_PRODUCT',
      );
    }
  }

  private async assertValidTargetProduct(
    bankId: string,
    productId: string,
    expectedType: AccountType,
    code: string,
  ) {
    const target = await this.repo.findOne({
      where: { id: productId, bankId, accountType: expectedType, isActive: true },
    });
    if (!target) {
      throw new CodedBadRequestException(
        code,
        `Selected ${expectedType === AccountType.SAVINGS ? 'Savings' : 'Share'} product is not a valid, active product for this bank.`,
      );
    }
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
   * Format: SAVINGS | LOAN | LOAN_SALARY | LOAN_2
   * Appends _2, _3 … if the base code is already taken by this bank.
   *
   * Every loan product codes as LOAN, not as its stand-in accountType. The
   * wizard offers ONE Loan bucket and the society names the product itself —
   * a vehicle loan, a gold loan, a Mahila loan — so PERSONAL_LOAN was never
   * a statement about the product, just the enum value the bucket happened
   * to resolve to. Printing it as the product's code said something untrue
   * about every loan product that was not a personal loan.
   */

  /**
   * Give a new LOAN product its own line in the books.
   *
   * The society names its products itself — "Vehicle Loan", "Mahila Loan" —
   * and its old system printed one line per loan under Loans and Advance.
   * Binding a ledger head to the product is what reproduces that, and asking
   * an operator to go and hand-make the head after every product is a step
   * they will forget, leaving the product silently folded into the
   * account-type head. So the head is opened with the product, named after
   * it, and bound to it.
   *
   * Loans only, deliberately. A society runs a handful of loan schemes and
   * wants each one visible; it may run many savings products it is content to
   * see as one "Savings Bank A/c" line, exactly as the printed sheet shows.
   * Widening this later is a one-line change; un-widening it would mean
   * deleting heads that already carry postings.
   *
   * Best-effort: a bank that keeps no books yet has no group to hang it under,
   * and a product must still be creatable. Failure is logged, never fatal —
   * the head can be made by hand afterwards, and the product behaves exactly
   * as it did before until then.
   */
  private async openLedgerHeadForProduct(
    bankId: string,
    productId: string,
    productName: string,
    accountType: string,
    userId: string,
  ): Promise<void> {
    try {
      const mgr = this.dataSource.manager;

      // Hang it under whatever group this bank already files this account
      // type in — no hardcoded group mapping, and it follows a bank that has
      // restructured its own chart.
      const [typeHead] = await mgr.query(
        `SELECT "groupId" FROM gl_accounts
          WHERE "bankId" = $1 AND "controlAccountType" = $2 AND "controlProductId" IS NULL
            AND deleted_at IS NULL
          LIMIT 1`,
        [bankId, accountType],
      );
      if (!typeHead?.groupId) return; // no books, or no head for this type yet

      // If the chart ALREADY has a head by this name, adopt it rather than
      // opening a second one. The seeded chart ships the heads a co-operative
      // society actually uses — "Vehicle Loan", "Cash Credit Loan" — so a
      // society naming its product after one of them meant the name appeared
      // twice in the trial balance, on two different numbers, which is worse
      // than the problem this feature set out to solve.
      //
      // Only a head that is genuinely free: not already bound to another
      // product, and with no accounts of its own type relying on it. A head
      // in use keeps doing its job and the product gets its own.
      const [existing] = await mgr.query(
        `SELECT g.id, g.code FROM gl_accounts g
          WHERE g."bankId" = $1 AND g.deleted_at IS NULL
            AND g."controlProductId" IS NULL
            AND lower(btrim(g."nameEn")) = lower(btrim($2))
            AND NOT EXISTS (
              SELECT 1 FROM accounts a
               WHERE a."bankId" = g."bankId" AND a.deleted_at IS NULL
                 AND a."accountType"::text = g."controlAccountType")
          LIMIT 1`,
        [bankId, productName],
      );
      if (existing?.id) {
        // controlAccountType is cleared, not set: a product-bound head selects
        // its members by product, and the table enforces one head per account
        // type — the type head for this product's type already exists and
        // keeps it. Naming the product is the whole of the wiring.
        await mgr.query(
          `UPDATE gl_accounts SET "controlProductId" = $1, "controlAccountType" = NULL,
                                  kind = 'CONTROL', updated_by = $2
            WHERE id = $3`,
          [productId, userId, existing.id],
        );
        this.logger.log(
          `[PRODUCT_LEDGER_HEAD] bank ${bankId}: adopted existing head ${existing.code} `
          + `"${productName}" for product ${productId}`,
        );
        return;
      }

      const [{ next }] = await mgr.query(
        `SELECT GREATEST(COALESCE(MAX(code), 0), $2) + 1 AS next
           FROM gl_accounts WHERE "bankId" = $1`,
        [bankId, GL_RESERVED_CODE_MAX_DEFAULT],
      );

      await mgr.query(
        `INSERT INTO gl_accounts
           ("bankId", "groupId", code, "nameEn", "nameKn", kind,
            "controlAccountType", "controlProductId", "isActive", created_by, updated_by)
         VALUES ($1, $2, $3, $4, $4, 'CONTROL', $5, $6, true, $7, $7)`,
        [bankId, typeHead.groupId, Number(next), productName, accountType, productId, userId],
      );
      this.logger.log(
        `[PRODUCT_LEDGER_HEAD] bank ${bankId}: head ${next} "${productName}" bound to product ${productId}`,
      );
    } catch (e: any) {
      this.logger.error(
        `[PRODUCT_LEDGER_HEAD_FAILED] bank ${bankId} product ${productId}: ${e?.message ?? e}`,
      );
    }
  }

  private async generateProductCode(
    bankId: string | null,
    accountType: string,
    accountSubtype?: string,
  ): Promise<string> {
    const stem = LOAN_TYPES.includes(accountType as AccountType) ? 'LOAN' : accountType;
    const base = accountSubtype
      ? `${stem}_${accountSubtype.toUpperCase().replace(/\s+/g, '_')}`
      : stem;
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
    forRead = false,
  ): Promise<AccountProductEntity> {
    const product = await this.repo.findOne({
      where: { id },
      relations: ['bank', 'creator', 'updater'],
    });
    if (!product)
      throw new CodedNotFoundException('ACCOUNT_PRODUCTS.NOT_FOUND', `Account product '${id}' not found.`, { id });
    if (product.bankId) {
      this.assertScope(user, product.bankId, 'AccountProductsService.findOneGlobal');
    } else if (!TenantScope.isPlatformUser(user) && !forRead) {
      // Viewing a standard product (to use it, or to copy it) is fine for a
      // bank; only changing or deleting one is reserved for the platform.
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
      // Deploy-order guardrail: Savings -> Share -> Loan/other. See
      // assertProductOrder()'s own doc comment.
      await this.assertProductOrder(bankId, dto.accountType);
    }

    const productCode = await this.generateProductCode(
      bankId,
      dto.accountType,
      dto.accountSubtype,
    );
    const productCategory = this.deriveCategory(dto.accountType);
    if (bankId) {
      // LOAN-category products must link a target Savings product (Share
      // optional) — see assertTargetProducts()'s own doc comment.
      await this.assertTargetProducts(bankId, productCategory, dto);
    }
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
      localizedNames: sanitizeLocalizedNames(rest.localizedNames, ACCOUNT_PRODUCT_LOCALIZABLE_NAME_FIELDS),
      productCode,
      productCategory,
      bankId,
      isActive: true,
      createdBy: user.id,
      updatedBy: user.id,
    });
    this.assertValidInterestRate(product);

    // generateProductCode() is a plain read-then-generate with no locking —
    // two concurrent creates for the same bank+base code (or, worse, two
    // concurrent PLATFORM-template creates, where UQ_PRODUCT_CODE's
    // (bankId, productCode) pair doesn't even protect against a NULL-bankId
    // collision under Postgres's NULL-inequality semantics) could both pass
    // that check and then race here. Defense-in-depth, same pattern as
    // AccountsService.remove()'s 23503 catch: turn the raw DB violation into
    // a clean, retryable message instead of an opaque 500.
    let saved: AccountProductEntity;
    try {
      saved = await this.repo.save(product);
    } catch (error: any) {
      if (error?.code === '23505') {
        throw new CodedConflictException(
          'ACCOUNT_PRODUCTS.CODE_COLLISION',
          `Product code '${productCode}' was just taken by a concurrent request. Please try again.`,
          { productCode },
        );
      }
      throw error;
    }
    this.logger.log(
      `[PRODUCT_CREATED] ${saved.productCode} (${saved.accountType}) for bank=${bankId ?? 'PLATFORM'} by ${user.email}`,
    );

    // A bank's own loan product gets its own ledger line. Platform templates
    // do not: they belong to no bank's chart.
    if (bankId && productCategory === ProductCategory.LOAN) {
      await this.openLedgerHeadForProduct(
        bankId, saved.id, saved.productName, String(saved.accountType), user.id,
      );
    }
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
    // A bad savings/share reference must never be writable via edit either —
    // but NOT re-enforcing "mandatory for LOAN" here (see assertTargetProducts'
    // own comment) is what keeps a pre-existing loan product (targetSavingsProductId
    // still null) editable without being forced to backfill it.
    if (dto.targetSavingsProductId) {
      await this.assertValidTargetProduct(bankId, dto.targetSavingsProductId, AccountType.SAVINGS, 'ACCOUNT_PRODUCTS.INVALID_TARGET_SAVINGS_PRODUCT');
    }
    if (dto.targetShareProductId) {
      await this.assertValidTargetProduct(bankId, dto.targetShareProductId, AccountType.SHARE, 'ACCOUNT_PRODUCTS.INVALID_TARGET_SHARE_PRODUCT');
    }
    const trackedFields = Object.keys(updateFields).filter((f) => (updateFields as any)[f] !== undefined);
    const beforeSnapshot: Record<string, unknown> = {};
    for (const field of trackedFields) beforeSnapshot[field] = (product as any)[field];

    Object.assign(product, { ...updateFields, updatedBy: user.id });
    if (updateFields.localizedNames !== undefined) {
      product.localizedNames = sanitizeLocalizedNames(updateFields.localizedNames, ACCOUNT_PRODUCT_LOCALIZABLE_NAME_FIELDS);
    }
    this.assertValidInterestRate(product);
    const saved = await this.repo.save(product);
    await this.recordLockService.release('account-products', id, user);

    await this.changeLogService.record({
      resource: 'account-product',
      entityId: id,
      before: beforeSnapshot,
      after: updateFields,
      trackedFields,
      bankId,
      userId: user.id,
    });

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
    const wasActive = product.isActive;
    product.isActive = isActive;
    product.updatedBy = user.id;
    const saved = await this.repo.save(product);

    await this.changeLogService.record({
      resource: 'account-product',
      entityId: id,
      before: { isActive: wasActive },
      after: { isActive },
      trackedFields: ['isActive'],
      bankId,
      userId: user.id,
    });

    return saved;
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
    // Only validate when this product actually belongs to a real bank — a
    // platform template (bankId null) stays bank-agnostic by design, so
    // there's no "this bank's own products" scope to validate against.
    if (product.bankId) {
      if (dto.targetSavingsProductId) {
        await this.assertValidTargetProduct(product.bankId, dto.targetSavingsProductId, AccountType.SAVINGS, 'ACCOUNT_PRODUCTS.INVALID_TARGET_SAVINGS_PRODUCT');
      }
      if (dto.targetShareProductId) {
        await this.assertValidTargetProduct(product.bankId, dto.targetShareProductId, AccountType.SHARE, 'ACCOUNT_PRODUCTS.INVALID_TARGET_SHARE_PRODUCT');
      }
    }
    const trackedFields = Object.keys(updateFields).filter((f) => (updateFields as any)[f] !== undefined);
    const beforeSnapshot: Record<string, unknown> = {};
    for (const field of trackedFields) beforeSnapshot[field] = (product as any)[field];

    Object.assign(product, { ...updateFields, updatedBy: user.id });
    if (updateFields.localizedNames !== undefined) {
      product.localizedNames = sanitizeLocalizedNames(updateFields.localizedNames, ACCOUNT_PRODUCT_LOCALIZABLE_NAME_FIELDS);
    }
    this.assertValidInterestRate(product);
    // findOneGlobal() above now loads the `updater` relation; left attached,
    // save() derives updated_by's FK from that STALE object instead of the
    // updatedBy scalar just set (same bug class fixed in Banks/Branches/
    // Roles/Customers/Accounts).
    delete (product as any).updater;
    const saved = await this.repo.save(product);
    await this.recordLockService.release('account-products', id, user);

    await this.changeLogService.record({
      resource: 'account-product',
      entityId: id,
      before: beforeSnapshot,
      after: updateFields,
      trackedFields,
      bankId: product.bankId,
      userId: user.id,
    });

    return saved;
  }

  async toggleStatusGlobal(
    id: string,
    isActive: boolean,
    user: UserEntity,
  ): Promise<AccountProductEntity> {
    const product = await this.findOneGlobal(id, user);
    const wasActive = product.isActive;
    product.isActive = isActive;
    product.updatedBy = user.id;
    delete (product as any).updater;
    const saved = await this.repo.save(product);

    await this.changeLogService.record({
      resource: 'account-product',
      entityId: id,
      before: { isActive: wasActive },
      after: { isActive },
      trackedFields: ['isActive'],
      bankId: product.bankId,
      userId: user.id,
    });

    return saved;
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
        interestCalculationMethod: dto.interestCalculationMethod,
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
      interestCalculationMethod: dto.interestCalculationMethod,
    });
  }

  /** This product's own field-level edit/status-change history, most recent
   * first — see EntityChangeLogEntity's own doc comment. Same for bank-scoped
   * and platform-level (bankId null) products — resource+entityId alone
   * identify the row. */
  async getChangeLog(
    id: string,
    filters: { limit: number; offset: number; dateFrom?: string; dateTo?: string },
  ) {
    return this.changeLogService.list('account-product', id, filters);
  }
}
