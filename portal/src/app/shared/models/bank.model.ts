import { AuditActor } from './audit-actor.model';

export type BankDeploymentStatus = 'DRAFT' | 'ACTIVE';

export interface Bank {
  id: string;
  name: string;
  slug: string;
  website?: string;
  bankCategory?: string;
  // Nullable on the backend (BankEntity) — cooperative banks/credit
  // societies commonly have neither (not NEFT/RTGS participants, and/or
  // registered under a Cooperative Societies Act rather than the Companies
  // Act). Every real usage site already null-guards; keep this type
  // honest so a future `.toUpperCase()`-without-`?.` doesn't slip through.
  ifscPrefix?: string | null;
  registrationNumber?: string;
  taxIdentifier?: string | null;
  rbiLicenseNumber?: string;
  swiftCode?: string;
  panNumber?: string;
  isActive: boolean;
  establishedDate?: string | null;
  hqEmail?: string;
  hqPhone?: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  village?: string;
  state: string;
  postalCode: string;
  country: string;
  baseCurrency: string;
  timezone: string;
  // Real typed column now (was previously read off a `settings` JSONB
  // blob) — see BankEntity.deploymentStatus on the backend.
  deploymentStatus: BankDeploymentStatus;
  // Present when the backend query joins it in (findAll/findOne both do)
  // — absent only if a bank predates the subscription feature and was
  // never backfilled.
  subscription?: BankSubscription;
  createdAt?: string;
  updatedAt?: string;
}

export interface BankOnboardPayload {
  name: string;
  bankCategory?: string;
  ifscPrefix: string;
  registrationNumber?: string;
  taxIdentifier: string;
  rbiLicenseNumber?: string;
  swiftCode?: string;
  panNumber?: string;
  establishedDate?: string;
  hqEmail?: string;
  hqPhone?: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  village?: string;
  state: string;
  postalCode: string;
  country: string;
  baseCurrency?: string;
  timezone?: string;
  website?: string;
  // References a row in the subscription_plans catalog (SubscriptionPlan
  // below) — NOT a fixed SILVER/GOLD/PLATINUM enum anymore, a Super Admin
  // can define arbitrary plans via the Subscription Plans admin page.
  planId: string;
  billingCycle?: BillingCycle;
  // Optional code-gated promotion — omit to let the best active AUTO_APPLY
  // promotion for the chosen cycle apply automatically, if any.
  promoCode?: string;
}

export type BillingCycle = 'MONTHLY' | 'QUARTERLY' | 'ANNUAL';

/**
 * How a plan charges — see BillingModel's doc comment on the backend
 * entity. All three reuse the exact same base+cap+overage fields below,
 * just configured differently (enforced server-side by
 * SubscriptionPlansService.normalizeFields()); this only drives which
 * fields the admin form shows/hides and how a plan is badged in the UI.
 */
export type BillingModel = 'TIERED' | 'PAY_AS_YOU_GO' | 'CUSTOM';

/**
 * A row in the platform's subscription plan catalog (subscription_plans
 * table) — CRUD-managed by a Super Admin via the Subscription Plans admin
 * page, not a hardcoded list. `code` is still useful for badge-color
 * fallback styling on the handful of well-known starter plans
 * (SILVER/GOLD/PLATINUM), but any plan can exist here.
 */
export interface SubscriptionPlan {
  id: string;
  name: string;
  code: string;
  description?: string | null;
  billingModel: BillingModel;
  basePriceMonthly: number;
  includedBranches: number;
  includedUsers: number;
  includedConcurrentSessions: number;
  // Every 'read' / write / workflow-action API call, on ANY feature in the
  // app (chat, tickets, loans, accounting, customers, everything) — see
  // ApiCallTier's doc comment on the backend for the full rationale.
  includedReadsPerMonth: number;
  includedWritesPerMonth: number;
  includedWorkflowActionsPerMonth: number;
  overagePricePerBranch: number;
  overagePricePerUser: number;
  overagePricePerRead: number;
  overagePricePerWrite: number;
  overagePricePerWorkflowAction: number;
  isActive: boolean;
}

/** A bank's actual subscription row — see BankSubscriptionEntity's class
 * comment on the backend for why this snapshots the plan's terms rather
 * than always reading them live off `plan`. */
export interface BankSubscription {
  id: string;
  bankId: string;
  planId: string;
  plan: SubscriptionPlan;
  billingCycle: BillingCycle;
  billingModel: BillingModel;
  basePriceMonthly: number;
  includedBranches: number;
  includedUsers: number;
  includedConcurrentSessions: number;
  includedReadsPerMonth: number;
  includedWritesPerMonth: number;
  includedWorkflowActionsPerMonth: number;
  overagePricePerBranch: number;
  overagePricePerUser: number;
  overagePricePerRead: number;
  overagePricePerWrite: number;
  overagePricePerWorkflowAction: number;
  // Promotion snapshot, resolved + frozen at subscribe/change-plan time —
  // see PromotionsService.resolveForSubscribe() on the backend. Null when
  // no promotion applied.
  promotionId: string | null;
  promotionCode: string | null;
  promotionName: string | null;
  promotionDiscountAmount: number;
  subscribedAt: string;
  // Reminder-only marker, not a real invoice due date — see
  // BankSubscriptionEntity's class comment on the backend.
  nextBillingDate: string;
  creator?: AuditActor;
  updater?: AuditActor;
  updatedAt?: string;
}

export type PromotionDiscountType = 'PERCENTAGE' | 'FLAT_AMOUNT';

/** A row in the platform's promotions catalog (promotions table) —
 * CRUD-managed by a Super Admin via the Promotions admin page. Replaces
 * what used to be a hardcoded 5%/15% cycle-discount constant — see
 * PromotionEntity's class comment on the backend for the full rationale
 * and the autoApply vs. code-entry distinction. */
export interface Promotion {
  id: string;
  name: string;
  code: string;
  description?: string | null;
  discountType: PromotionDiscountType;
  discountValue: number;
  applicableBillingCycles: BillingCycle[] | null;
  autoApply: boolean;
  validFrom: string | null;
  validUntil: string | null;
  isActive: boolean;
}

export interface BankSubscriptionUsage {
  branches: number;
  users: number;
  reads: number;
  writes: number;
  workflowActions: number;
}

export type ApiCallTier = 'READ' | 'WRITE' | 'WORKFLOW';

/** One row of the "usage by feature" transparency breakdown — see
 * BankSubscriptionService.getUsageBreakdown() on the backend. */
export interface UsageBreakdownRow {
  resource: string;
  action: string;
  tier: ApiCallTier;
  count: number;
}

/** One row of the bank-level "usage by branch" drill-down — see
 * BankSubscriptionService.getUsageByBranch() on the backend. `branchId`/
 * `branchName` are null for calls made by bank-level staff with no branch
 * context (still billable, just not attributable to one branch). */
export interface BranchUsageRow {
  branchId: string | null;
  branchName: string | null;
  reads: number;
  writes: number;
  workflowActions: number;
  total: number;
  // Estimated share of this cycle's usage-tier overage attributable to this
  // branch (weighted by the plan's own per-call rates, not raw call
  // counts) — a transparency estimate, not a real per-branch invoice line.
  // See BankSubscriptionService.getUsageByBranch() on the backend.
  estimatedCost: number;
}

/** One day's Read/Write/Workflow-Action call volume — powers the usage
 * trend chart. See BankSubscriptionService.getUsageTrend() on the backend. */
export interface UsageTrendPoint {
  date: string; // 'YYYY-MM-DD'
  reads: number;
  writes: number;
  workflowActions: number;
}

/** "How much has accrued this cycle vs. what will it likely cost by
 * cycle-end" — see BankSubscriptionService.getBillingProgress() on the
 * backend for the exact chargedSoFar/projectedTotal/pendingAdditional math. */
export interface BillingProgress {
  chargedSoFar: number;
  projectedTotal: number;
  pendingAdditional: number;
  cycleStart: string;
  cycleEnd: string;
  daysElapsed: number;
  daysTotal: number;
  percentElapsed: number;
}

export interface BankSubscriptionCharge {
  base: number;
  overage: number;
  total: number;
  cycleMonths: number;
  // Rupee amount off this cycle's base fee from the applied promotion (0 if
  // none applied) — replaces what used to be a flat cycle-discount fraction.
  discountAmount: number;
  promotionCode: string | null;
  promotionName: string | null;
  isEstimate: boolean;
}

export interface BankSubscriptionDetail {
  subscription: BankSubscription;
  usage: BankSubscriptionUsage;
  charge: BankSubscriptionCharge;
}

/** One row of the platform-wide Billing overview's per-bank breakdown —
 * see BankSubscriptionService.getPlatformBillingOverview() on the backend.
 * `hasSubscription: false` means the bank predates the subscription feature
 * (no row yet), shown as a gap rather than silently dropped. */
export interface PlatformBankBillingRow {
  bankId: string;
  bankName: string;
  isActive: boolean;
  hasSubscription: boolean;
  planName: string | null;
  planCode: string | null;
  billingCycle: BillingCycle | null;
  chargedSoFar: number;
  projectedTotal: number;
  usage: BankSubscriptionUsage;
}

export interface PlatformBillingOverview {
  totalBanks: number;
  banksWithSubscription: number;
  totalChargedSoFar: number;
  totalProjectedRevenue: number;
  banks: PlatformBankBillingRow[];
  filteredTotal: number;
}
