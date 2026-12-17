import { Entity, Column, Index, OneToMany, OneToOne } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';
import { UserEntity } from '../../users/entities/user.entity';
import { BranchEntity } from '../../branches/entities/branch.entity';
import { BankProductEntity } from '../../bank-products/entities/bank-product.entity';
// 🚀 ADDED: Import the Customer entity we just worked on
import { CustomerEntity } from '../../customers/entities/customer.entity';
import { BankSubscriptionEntity } from './bank-subscription.entity';

// Was a fixed Postgres enum — now a platform-managed reference list
// (ReferenceListKey.BANK_CATEGORY, see reference-data module). Nothing in
// BanksService branches on a specific category (confirmed in the 2026-08
// dropdown audit) — it's stored/returned/whitelisted for update, never
// altering deploy checks, fee logic, or compliance workflow. These
// constants are only the values the platform ships with by default.
export const DEFAULT_BANK_CATEGORIES = [
  'PUBLIC_SECTOR',
  'PRIVATE_SECTOR',
  'COOPERATIVE',
  'REGIONAL_RURAL',
  'SMALL_FINANCE',
  'PAYMENTS_BANK',
] as const;

/**
 * A bank starts life in DRAFT (onboarded but not yet live) and moves to
 * ACTIVE once BanksService.deploy() confirms the deploy checklist passes
 * (branches, staffing, products, number ranges). See bank-deployment.util.ts.
 * This used to live as a string inside the catch-all `settings` JSONB blob;
 * it's now a real typed column so it can be added to `immutableFields` in
 * BanksService.update() — a tenant's own Bank Admin must never be able to
 * flip this via the generic profile-update endpoint, only via the dedicated
 * /deploy and /undeploy actions.
 */
export enum BankDeploymentStatus {
  DRAFT = 'DRAFT',
  ACTIVE = 'ACTIVE',
}

/**
 * Whether this bank's BRANCHES carry their own independent
 * plan/payment/activation gate (see BranchSubscriptionEntity), or simply
 * operate under the bank's own single subscription with no gate at all.
 *
 * BANK_ONLY (the default, and the only mode that existed before this
 * feature) is the right fit for the common case — a small or cooperative
 * bank with a handful of branches has no reason to manage a separate plan
 * and deposit per branch; a branch there is purely an operational location,
 * not a distinct billing customer. BANK_AND_BRANCH is opt-in, for larger
 * multi-branch chains that genuinely want per-branch cost accountability
 * ("this branch pays its own way") — see BranchesService.create()'s own
 * comment for exactly how each mode changes branch-onboarding behavior.
 *
 * Deliberately NOT retroactive in either direction: switching a bank's mode
 * only changes how its NEXT new branch is onboarded — existing branches
 * keep whatever gate state (or lack of one) they already had. See
 * BanksService.setBranchBillingMode()'s own comment.
 */
/**
 * Whether a manual journal voucher needs a second pair of eyes before it
 * touches the books.
 *
 * Manual vouchers are the one door into the ledger that is not driven by a
 * member transaction — they can move money between any two heads on one
 * person's say-so. Cooperative practice is that an officer passes them, which
 * is why ALWAYS is the default. ABOVE_THRESHOLD lets a society wave through
 * the small day-to-day ones (a stationery bill) while still holding the
 * consequential ones for approval. NEVER is there for a society that runs a
 * single-officer branch and has decided, deliberately, to carry the risk.
 *
 * Whatever the mode, nobody approves their own voucher.
 */
export enum VoucherApprovalMode {
  ALWAYS = 'ALWAYS',
  ABOVE_THRESHOLD = 'ABOVE_THRESHOLD',
  NEVER = 'NEVER',
}

/**
 * Whether this society is willing to send its members' names to Google.
 *
 * Staff who read Kannada but type on an English keyboard get an
 * English-to-Kannada aid on the customer forms. OFFLINE runs it entirely
 * inside this application — nothing leaves the server, it works in a village
 * branch with no connectivity, and it is right for the great majority of a
 * member roll. ONLINE_GOOGLE additionally consults Google's transliteration
 * service, which is a trained model and so handles unusual names better than
 * any rule can.
 *
 * OFFLINE is the default and must stay the default: turning this on means a
 * member's name leaves the co-operative's own systems and reaches a third
 * party as it is typed. That is a data-protection decision belonging to the
 * society, not to the platform and not to a branch clerk, which is why it sits
 * here on the bank and is enforced server-side in TransliterationService
 * rather than trusted to the UI.
 */
export enum TransliterationMode {
  OFFLINE = 'OFFLINE',
  ONLINE_GOOGLE = 'ONLINE_GOOGLE',
}

export enum BranchBillingMode {
  BANK_ONLY = 'BANK_ONLY',
  BANK_AND_BRANCH = 'BANK_AND_BRANCH',
}

/**
 * THE BANK (TENANT) ENTITY
 * Represents the top-level institutional tenant in the S-Market system.
 */
@Entity('banks')
export class BankEntity extends BaseBankingEntity {
  // --- 1. CORE IDENTITY & BRANDING ---

  @Column({ type: 'varchar', length: 255 })
  name: string; // e.g., "State Bank of India"

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 255, unique: true })
  slug: string; // Unique URL/System identifier (e.g., 'sbi')

  // 🚀 ADDED: Standard corporate website
  @Column({ type: 'varchar', length: 255, nullable: true })
  website: string;

  // RBI's regulatory classification of the institution — determines which
  // compliance regime applies (e.g. cooperative banks report to NABARD/RCS
  // in addition to RBI, small finance banks have different capital-adequacy
  // norms). Nullable only for pre-existing rows predating this column.
  @Column({ type: 'varchar', length: 50, nullable: true })
  bankCategory: string | null;

  // --- 2. REGULATORY & COMPLIANCE (HDFC/SBI Standard) ---

  /**
   * IFSC_PREFIX: Every bank has a unique 4-character prefix (SBIN, HDFC, ICIC).
   */
  // Nullable — cooperative banks/credit societies that aren't NEFT/RTGS
  // participants have no IFSC prefix at all.
  @Index({ unique: true })
  @Column({ type: 'char', length: 4, unique: true, nullable: true })
  ifscPrefix: string | null;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 25, unique: true, nullable: true })
  registrationNumber: string | null; // CIN (Corporate Identity Number)

  // Nullable — cooperatives registering under a Cooperative Societies Act
  // (not the Companies Act) may have no CIN-style number, and very small
  // institutions may fall below the GST registration threshold (no GSTIN).
  @Index({ unique: true })
  @Column({ type: 'varchar', length: 15, unique: true, nullable: true })
  taxIdentifier: string | null; // GSTIN (15 characters in India)

  // The Banking Regulation Act, 1949 license RBI issues to every bank —
  // distinct from the CIN (company registration) above. Nullable: small
  // cooperative credit societies operating under state Cooperative Societies
  // Acts may hold a state Registrar of Cooperative Societies license instead.
  @Index({ unique: true })
  @Column({ type: 'varchar', length: 30, unique: true, nullable: true })
  rbiLicenseNumber: string | null;

  // SWIFT/BIC code (8 or 11 chars) — required only for banks that
  // participate in international wire transfers / correspondent banking.
  @Column({ type: 'varchar', length: 11, nullable: true })
  swiftCode: string | null;

  // PAN of the institution itself (as a legal entity) — mandatory under the
  // Income Tax Act for TDS/TCS filings and high-value transaction reporting
  // regardless of whether the bank has a CIN or GSTIN, so it's tracked
  // independently of both.
  @Index({ unique: true })
  @Column({ type: 'varchar', length: 10, unique: true, nullable: true })
  panNumber: string | null;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  // Marks WHY isActive is currently false when it's THIS specific reason —
  // set by BillingReminderService once a subscription goes overdue past the
  // configured grace period, cleared automatically by
  // BankSubscriptionService.recordPayment() once a RECURRING payment
  // resolves the arrears. A platform admin's own manual suspension (via the
  // generic updateStatus()) leaves this null, so an unrelated payment can
  // never silently undo a for-cause suspension — only a suspension this
  // exact mechanism caused ever gets auto-reversed. Same "distinguish how a
  // state was reached" idiom BranchEntity.activatedAt already uses.
  @Column({ type: 'timestamptz', nullable: true })
  suspendedForNonPaymentAt: Date | null;

  /**
   * Where this bank's system runs: CLOUD (hosted by us, everything on this
   * database) or ON_PREMISE (the bank's own office server; this row is the
   * customer record for licences and analytics only). Chosen at
   * onboarding; changed only through PATCH /banks/:id/hosting, with a
   * reason (docs/on-premise.md).
   */
  @Column({ type: 'varchar', length: 20, default: 'CLOUD' })
  hostingModel: 'CLOUD' | 'ON_PREMISE';

  // Date the institution was originally established/incorporated (as
  // distinct from `createdAt`, which is when its record was created in
  // THIS platform) — standard on a banking institution's regulatory
  // profile. Nullable: not always known/provided at onboarding time.
  @Column({ type: 'date', nullable: true })
  establishedDate: Date | null;

  // --- 3. HQ CONTACT & ADDRESS ---

  @Column({ type: 'varchar', length: 100, nullable: true })
  hqEmail: string;

  // 🚀 UPDATED: Increased length to 20 to safely fit E.164 formats (+919876543210)
  @Column({ type: 'varchar', length: 20, nullable: true })
  hqPhone: string;

  @Column({ type: 'varchar', length: 255 })
  addressLine1: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  addressLine2: string;

  @Column({ type: 'varchar', length: 100 })
  city: string;

  // 🚀 ADDED: Village field to sync with our UI and DTO updates
  @Column({ type: 'varchar', length: 100, nullable: true })
  village: string;

  /** Taluk (tehsil / block) between the district (`city`) and the village. */
  @Column({ type: 'varchar', length: 100, nullable: true })
  taluk: string;

  @Column({ type: 'varchar', length: 100 })
  state: string;

  @Column({ type: 'char', length: 6 }) // Indian PIN Codes are exactly 6 digits
  postalCode: string;

  @Column({ type: 'varchar', length: 50, default: 'India' })
  country: string;

  /**
   * The bank's registered name/address fields, in a script the onboarding
   * clerk chose to type in (e.g. Kannada or Hindi), keyed by ISO language
   * code — same jsonb pattern as CustomerEntity.localizedNames. The Latin
   * columns above stay the record of truth (search, IFSC/GSTIN filings,
   * regulatory returns); this is purely additive and never replaces them.
   * Absent (null) whenever the bank was onboarded in one script only, which
   * is the normal case.
   */
  @Column({ type: 'jsonb', nullable: true })
  localizedNames: Record<string, Record<string, string>> | null;

  // --- 4. SAAS CONFIGURATIONS ---

  // 🚀 ADDED: Base currency (Crucial for reporting & loan ledgers)
  @Column({ type: 'char', length: 3, default: 'INR' })
  baseCurrency: string;

  // 🚀 ADDED: Timezone (Crucial for End-of-Day batch processing)
  @Column({ type: 'varchar', length: 50, default: 'Asia/Kolkata' })
  timezone: string;

  // --- 5. DATA LINKAGE (Multi-Tenant Hierarchy) ---

  @OneToMany(() => BranchEntity, (branch) => branch.bank)
  branches: BranchEntity[];

  @OneToMany(() => BankProductEntity, (bankProduct) => bankProduct.bank, {
    cascade: true,
  })
  bankProducts: BankProductEntity[];

  @OneToMany(() => UserEntity, (user) => user.bank)
  users: UserEntity[];

  // 🚀 ADDED: Bi-directional link to Customers
  @OneToMany(() => CustomerEntity, (customer) => customer.bank)
  customers: CustomerEntity[];

  // One row per bank capturing which subscription tier it's on and the
  // pricing snapshot billing is calculated against — see
  // BankSubscriptionEntity and BankSubscriptionService for the full model.
  @OneToOne(() => BankSubscriptionEntity, (subscription) => subscription.bank)
  subscription: BankSubscriptionEntity;

  // --- 6. LIFECYCLE STATE ---
  // Default ACTIVE so every bank row that predates this column (created
  // back when deploy status lived in the old `settings` JSONB blob, which
  // itself defaulted missing/legacy rows to ACTIVE) keeps working exactly
  // as before. New tenants are always created with this explicitly set to
  // DRAFT in BanksService.onboardTenant()/create() — the column default
  // only matters for that one-time backfill of pre-existing rows.
  @Column({
    type: 'enum',
    enum: BankDeploymentStatus,
    default: BankDeploymentStatus.ACTIVE,
  })
  deploymentStatus: BankDeploymentStatus;

  // Same "immutable outside its one dedicated action" treatment as
  // deploymentStatus above — see BanksController.setBranchBillingMode() and
  // UpdateBankDto's immutableFields.
  @Column({
    type: 'enum',
    enum: BranchBillingMode,
    default: BranchBillingMode.BANK_ONLY,
  })
  branchBillingMode: BranchBillingMode;

  @Column({
    type: 'enum',
    enum: VoucherApprovalMode,
    default: VoucherApprovalMode.ALWAYS,
  })
  voucherApprovalMode: VoucherApprovalMode;

  @Column({
    type: 'enum',
    enum: TransliterationMode,
    default: TransliterationMode.OFFLINE,
  })
  transliterationMode: TransliterationMode;

  /** Only consulted when voucherApprovalMode is ABOVE_THRESHOLD. */
  @Column('decimal', { precision: 18, scale: 2, default: 0 })
  voucherApprovalThreshold: number;
}
