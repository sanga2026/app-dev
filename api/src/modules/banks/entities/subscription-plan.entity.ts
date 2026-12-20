import { Entity, Column, Index } from 'typeorm';
import { BaseBankingEntity } from '../../../common/entities/base-banking.entity';

/**
 * How a plan actually charges a bank — chosen deliberately as a small,
 * closed set rather than an open-ended "billing formula" the platform
 * would have to trust: every mode reuses the exact same base+cap+overage
 * fields on this entity, just configured differently, so
 * BankSubscriptionService.calculateCharge() never needs to branch on this
 * at all. It exists purely for UI labeling and to drive
 * SubscriptionPlansService's field-normalization on create/update.
 *
 *  - TIERED: the standard model (Silver/Gold/Platinum) — a base fee,
 *    included usage caps, metered overage beyond them.
 *  - PAY_AS_YOU_GO: no included caps (all zeroed) — usage is charged from
 *    the first unit at the configured per-unit rates, closest to how the
 *    legacy competitor's "per-transaction" pricing works, but automated
 *    and auditable off this platform's own metering instead of a
 *    self-reported number.
 *  - CUSTOM: a flat negotiated fee per billing cycle with usage caps
 *    effectively unlimited and all overage rates zeroed — for bespoke
 *    enterprise deals (including the "we agreed on X% of revenue"
 *    conversations that happen off-platform) where the actual number was
 *    negotiated manually, not calculated. This is the honest stand-in for
 *    "profit-based" pricing: the platform has no visibility into a bank's
 *    real profit, so it can't be metered — a Custom plan makes that
 *    explicit instead of pretending to calculate something it can't see.
 */
export enum BillingModel {
  TIERED = 'TIERED',
  PAY_AS_YOU_GO = 'PAY_AS_YOU_GO',
  CUSTOM = 'CUSTOM',
}

/**
 * THE SUBSCRIPTION PLAN CATALOG
 *
 * A platform-managed (Platform-Owner-only) price list — NOT a fixed enum.
 * Originally this app only had three hardcoded tiers (SILVER/GOLD/
 * PLATINUM); this table replaces that so the platform owner can define,
 * price, and retire as many plans as the business needs without a code
 * change. See SubscriptionPlansService for the CRUD and
 * BankSubscriptionService for how a bank actually gets billed against one.
 *
 * Every price/cap field here is a CATALOG value — what a NEW subscriber
 * would get today. Existing subscribers are unaffected by edits here: see
 * BankSubscriptionEntity's class comment for why their own row snapshots
 * these numbers at subscribe/upgrade time instead of reading this table
 * live every time a charge is calculated.
 *
 * Metering dimensions were chosen deliberately to reflect what actually
 * costs this platform money to run, rather than either extreme the
 * business considered: a competitor's legacy system charges per-profit
 * (would require auditing a tenant bank's financials — a compliance/trust
 * problem, not just a technical one) or a flat/unlimited fee regardless of
 * usage (doesn't scale with the extra backend load every feature adds).
 * Branches/users are the "how big is this tenant" axis; Read/Write/
 * Workflow-action calls are the "how hard are they actually driving the
 * backend" axis — see api-call-tiers.constant.ts for why EVERY feature
 * (chat, tickets, loans, accounting, customers, whatever gets added next)
 * is covered by exactly one of those 3 call tiers rather than needing its
 * own hand-picked dimension and its own column here.
 */
@Entity('subscription_plans')
export class SubscriptionPlanEntity extends BaseBankingEntity {
  @Column({ type: 'varchar', length: 100 })
  name: string; // e.g. "Gold", "Enterprise Custom"

  // Short unique slug — used for badge styling/display fallback in the UI.
  // Free-form (not an enum) so the platform can add plans beyond
  // SILVER/GOLD/PLATINUM without a code change.
  @Index({ unique: true })
  @Column({ type: 'varchar', length: 50 })
  code: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  description: string | null;

  @Column({ type: 'enum', enum: BillingModel, default: BillingModel.TIERED })
  billingModel: BillingModel;

  @Column({ type: 'decimal', precision: 12, scale: 2 })
  basePriceMonthly: number;

  // --- Included caps (usage up to these is covered by the base fee) ---
  @Column({ type: 'int' })
  includedBranches: number;

  @Column({ type: 'int' })
  includedUsers: number;

  @Column({ type: 'int' })
  includedConcurrentSessions: number;

  // Every 'read' call, any resource — see api-call-tiers.constant.ts.
  // Deliberately the most generous cap of the three: using the dashboards
  // and reports this platform provides should never feel expensive.
  @Column({ type: 'int', default: 0 })
  includedReadsPerMonth: number;

  // create/update/delete calls, any resource — the default "doing
  // business on the platform" tier.
  @Column({ type: 'int', default: 0 })
  includedWritesPerMonth: number;

  // approve/disburse/reject/export/changepassword — the compute/audit-
  // heavy tier (maker-checker decisions, report exports, credential resets).
  @Column({ type: 'int', default: 0 })
  includedWorkflowActionsPerMonth: number;

  // --- Per-unit overage price once usage exceeds the caps above ---
  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  overagePricePerBranch: number;

  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  overagePricePerUser: number;

  @Column({ type: 'decimal', precision: 12, scale: 4, default: 0 })
  overagePricePerRead: number;

  @Column({ type: 'decimal', precision: 12, scale: 4, default: 0 })
  overagePricePerWrite: number;

  @Column({ type: 'decimal', precision: 12, scale: 4, default: 0 })
  overagePricePerWorkflowAction: number;

  // --- Messages on the bill: included each month, then a price each
  // (see message_log; zero = free). ---
  @Column({ type: 'int', default: 0 })
  includedSmsPerMonth: number;

  @Column({ type: 'int', default: 0 })
  includedWhatsappPerMonth: number;

  @Column({ type: 'int', default: 0 })
  includedEmailsPerMonth: number;

  @Column({ type: 'decimal', precision: 12, scale: 4, default: 0 })
  pricePerSms: number;

  @Column({ type: 'decimal', precision: 12, scale: 4, default: 0 })
  pricePerWhatsapp: number;

  @Column({ type: 'decimal', precision: 12, scale: 4, default: 0 })
  pricePerEmail: number;

  // Soft-disable rather than delete: retiring a plan should stop it being
  // offered to NEW subscribers without breaking the historical snapshot
  // any already-subscribed bank's BankSubscriptionEntity row holds.
  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  /** Optional features this plan includes (keys from PLAN_FEATURES).
   * NULL = every optional feature (plans made before features existed). */
  @Column({ type: 'jsonb', nullable: true })
  features: string[] | null;

  /** Full price for that billing frequency. NULL = monthly price x months. */
  @Column({ type: 'decimal', precision: 12, scale: 2, nullable: true })
  priceQuarterly: number | null;

  @Column({ type: 'decimal', precision: 12, scale: 2, nullable: true })
  priceHalfYearly: number | null;

  @Column({ type: 'decimal', precision: 12, scale: 2, nullable: true })
  priceAnnual: number | null;

  /** Order on the compare-plans table (lowest first). */
  @Column({ type: 'int', default: 100 })
  sortOrder: number;

  /** The most branches a bank on this plan may have; NULL = no upper limit (extras are charged monthly). */
  @Column({ type: 'int', nullable: true })
  maxBranches: number | null;

  /** The most bank-level (head office) users; with the older single pool, the most users in all. NULL = no limit. */
  @Column({ type: 'int', nullable: true })
  maxUsers: number | null;

  /** Users each branch gets in the plan price; NULL = older single pool (all users against includedUsers). */
  @Column({ type: 'int', nullable: true })
  includedUsersPerBranch: number | null;

  /** The most active users one branch may have; NULL = no limit. */
  @Column({ type: 'int', nullable: true })
  maxUsersPerBranch: number | null;

  /** One-time deposit a new bank pays before it goes live. 0 = none. */
  @Column({ type: 'decimal', precision: 12, scale: 2, nullable: true, transformer: { to: (v: any) => v, from: (v: any) => (v === null ? 0 : Number(v)) } })
  onboardingFee: number;

  /** One-time charge for each branch opened above the included branches, added to the next bill. */
  @Column({ type: 'decimal', precision: 12, scale: 2, nullable: true, transformer: { to: (v: any) => v, from: (v: any) => (v === null ? 0 : Number(v)) } })
  branchSetupFee: number;
}
