import { AuditActor } from './audit-actor.model';

export type BankDeploymentStatus = 'DRAFT' | 'ACTIVE';

/** Whether this bank's branches must each carry their own subscription —
 * see BranchBillingMode's doc comment on the backend (BankEntity) for the
 * full reasoning. BANK_ONLY (default) is the original, zero-friction
 * behavior — a branch activates immediately on creation, billing stays a
 * bank-level-only concern. BANK_AND_BRANCH is an opt-in a Platform Owner
 * turns on per-bank for chains that want each branch to carry its own
 * plan/payment/deposit gate. Switching modes is NEVER retroactive — see
 * BanksService.setBranchBillingMode() on the backend. */
export type BranchBillingMode = 'BANK_ONLY' | 'BANK_AND_BRANCH';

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
  taluk?: string;
  state: string;
  postalCode: string;
  country: string;
  baseCurrency: string;
  timezone: string;
  // Real typed column now (was previously read off a `settings` JSONB
  // blob) — see BankEntity.deploymentStatus on the backend.
  deploymentStatus: BankDeploymentStatus;
  // Defaults to 'BANK_ONLY' on every bank — see BranchBillingMode above.
  branchBillingMode: BranchBillingMode;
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
  taluk?: string;
  state: string;
  postalCode: string;
  country: string;
  baseCurrency?: string;
  timezone?: string;
  website?: string;
  // References a row in the subscription_plans catalog (SubscriptionPlan
  // below) — NOT a fixed SILVER/GOLD/PLATINUM enum anymore, a Platform Owner
  // can define arbitrary plans via the Subscription Plans admin page.
  planId: string;
  billingCycle?: BillingCycle;
  // Optional code-gated promotion — omit to let the best active AUTO_APPLY
  // promotion for the chosen cycle apply automatically, if any.
  promoCode?: string;
}

export type BillingCycle = 'MONTHLY' | 'QUARTERLY' | 'HALF_YEARLY' | 'ANNUAL';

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
 * table) — CRUD-managed by a Platform Owner via the Subscription Plans admin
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
  maxBranches?: number | null;
  maxUsers?: number | null;
  includedUsersPerBranch?: number | null;
  maxUsersPerBranch?: number | null;
  branchSetupFee?: number;
  onboardingFee?: number;
  overagePricePerUser: number;
  overagePricePerRead: number;
  overagePricePerWrite: number;
  overagePricePerWorkflowAction: number;
  /** Messages: free each month, then a price per SMS part / WhatsApp / email. */
  includedSmsPerMonth?: number;
  includedWhatsappPerMonth?: number;
  includedEmailsPerMonth?: number;
  pricePerSms?: number;
  pricePerWhatsapp?: number;
  pricePerEmail?: number;
  isActive: boolean;
  /** Optional features the plan includes; null = every optional feature. */
  features?: string[] | null;
  /** Full price for that billing frequency; null = monthly x months. */
  priceQuarterly?: number | null;
  priceHalfYearly?: number | null;
  priceAnnual?: number | null;
  sortOrder?: number;
}

/** One feature a plan can include (docs/plans.md). */
export interface PlanFeature {
  key: string;
  labelKey: string;
  descKey: string;
  icon: string;
  metered?: 'SMS' | 'WHATSAPP' | 'EMAIL';
  included?: boolean;
}

/** A plan's price for one billing frequency. */
export interface PlanPrice {
  cycle: BillingCycle;
  months: number;
  total: number;
  perMonth: number;
  savePercent: number;
}

/** A plan as the bank compares it (GET /banks/:id/subscription/plans). */
export interface PlanOption {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  billingModel: BillingModel;
  isActive: boolean;
  contactPlatform: boolean;
  features: string[];
  prices: PlanPrice[];
  includedBranches: number;
  includedUsers: number;
  overagePricePerBranch: number;
  maxBranches?: number | null;
  maxUsers?: number | null;
  includedUsersPerBranch?: number | null;
  maxUsersPerBranch?: number | null;
  branchSetupFee?: number;
  onboardingFee?: number;
  overagePricePerUser: number;
  includedSmsPerMonth?: number;
  includedWhatsappPerMonth?: number;
  includedEmailsPerMonth?: number;
  pricePerSms?: number;
  pricePerWhatsapp?: number;
  pricePerEmail?: number;
}

export interface PlanCatalogue {
  core: PlanFeature[];
  optional: PlanFeature[];
  currentPlanId: string | null;
  currentCycle: BillingCycle | null;
  plans: PlanOption[];
}

/** What a plan change would mean, before it is confirmed. */
export interface PlanSwitchPreview {
  planName: string;
  cycle: BillingCycle;
  when: 'NOW' | 'RENEWAL';
  startsOn: string;
  firstDue: string;
  cycleTotal: number;
  discount: number;
  promotionName: string | null;
  periodBilled: boolean;
  closing: null | {
    periodStart: string; periodEnd: string; days: number; periodDays: number;
    base: number; discount: number; overage: number; total: number;
  };
  featuresGained: string[];
  featuresLost: string[];
  includedBranches: number;
  includedUsers: number;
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
  maxBranches?: number | null;
  maxUsers?: number | null;
  includedUsersPerBranch?: number | null;
  maxUsersPerBranch?: number | null;
  branchSetupFee?: number;
  onboardingFee?: number;
  overagePricePerUser: number;
  overagePricePerRead: number;
  overagePricePerWrite: number;
  overagePricePerWorkflowAction: number;
  /** Messages: free each month, then a price per SMS part / WhatsApp / email. */
  includedSmsPerMonth?: number;
  includedWhatsappPerMonth?: number;
  includedEmailsPerMonth?: number;
  pricePerSms?: number;
  pricePerWhatsapp?: number;
  pricePerEmail?: number;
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
  // Set the first time an INITIAL_DEPOSIT payment is recorded (see
  // SubscriptionPaymentEntity) and never cleared afterwards — null means
  // the bank cannot deploy yet (BanksService.getDeployChecklist()'s
  // SUBSCRIPTION_DEPOSIT check).
  initialDepositCollectedAt: string | null;
  /** A bank plan from before branch plans ends here; branches then carry on on their own plans. */
  endsAt?: string | null;
  convertedAt?: string | null;
  creator?: AuditActor;
  updater?: AuditActor;
  updatedAt?: string;
}

export type SubscriptionPaymentType = 'INITIAL_DEPOSIT' | 'RECURRING';

/** A recorded payment/deposit for a bank's (or branch's — see `branchId`)
 * subscription — see SubscriptionPaymentEntity's class comment on the
 * backend for why this is a manual ledger entry, not a live
 * payment-gateway transaction. */
export interface SubscriptionPayment {
  id: string;
  bankId: string;
  /** How it was paid: CASH, UPI, BANK_TRANSFER, CHEQUE, GATEWAY (online) or OTHER. */
  method?: string;
  /** Online payments only: razorpay, stripe or mock. */
  gateway?: string | null;
  /** Money given back on this payment (unused credit or deposit). */
  refundedAmount?: number | string;
  // Null = a BANK-level payment. Set = a BRANCH-level payment (against that
  // branch's own subscription) — bankId still identifies the owning bank
  // either way.
  branchId?: string | null;
  paymentType: SubscriptionPaymentType;
  amount: number;
  paymentDate: string;
  referenceNumber: string | null;
  notes: string | null;
  creator?: AuditActor;
  createdAt?: string;
}

/** A branch's own subscription row — the branch-level counterpart to
 * BankSubscription, see BranchSubscriptionEntity's class comment on the
 * backend for why it's deliberately a smaller snapshot (no usage-cap/
 * overage fields — those stay a bank-level aggregate concern). */
export interface BranchSubscription {
  id: string;
  branchId: string;
  bankId: string;
  planId: string;
  plan: SubscriptionPlan;
  billingCycle: BillingCycle;
  basePriceMonthly: number;
  promotionId: string | null;
  promotionCode: string | null;
  promotionName: string | null;
  promotionDiscountAmount: number;
  promotionCyclesLeft?: number | null;
  subscribedAt: string;
  nextBillingDate: string;
  initialDepositCollectedAt: string | null;
  creator?: AuditActor;
  updater?: AuditActor;
  updatedAt?: string;
}

export interface BranchSubscriptionCharge {
  base: number;
  total: number;
  cycleMonths: number;
  discountAmount: number;
  promotionCode: string | null;
  promotionName: string | null;
}

export interface BranchSubscriptionDetail {
  subscription: BranchSubscription;
  charge: BranchSubscriptionCharge;
}

/** A branch's activation gate — see BranchesService.getDeployChecklist() on
 * the backend. Always carries a STAFF item (at least one active user
 * assigned to this branch); a SUBSCRIPTION_DEPOSIT item is added only when
 * the parent bank opted into BranchBillingMode.BANK_AND_BRANCH. */
export interface BranchDeployChecklist {
  billingMode: BranchBillingMode;
  activated: boolean;
  isActive: boolean;
  ready: boolean;
  checklist: { key: string; passed: boolean; meta: Record<string, unknown> }[];
}

export type PromotionDiscountType = 'PERCENTAGE' | 'FLAT_AMOUNT';

/** A row in the platform's promotions catalog (promotions table) —
 * CRUD-managed by a Platform Owner via the Promotions admin page. Replaces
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
  forExisting?: boolean;
  validFrom: string | null;
  validUntil: string | null;
  isActive: boolean;
  /** ALL = any bank; SELECTED = only the banks listed. */
  audience?: 'ALL' | 'SELECTED';
  bankIds?: string[] | null;
  banks?: { id: string; name: string }[];
  /** Total uses allowed; null = no limit. */
  maxRedemptions?: number | null;
  /** Bills that get the discount; null = while the plan lasts. */
  durationCycles?: number | null;
}

/** One row of the Offers dashboard (GET /promotions/stats). */
export interface OfferStat {
  id: string; code: string; name: string; audience: 'ALL' | 'SELECTED';
  state: 'LIVE' | 'UPCOMING' | 'ENDED' | 'USED_UP' | 'OFF';
  uses: number; usesLeft: number | null; banks: number; newBranches: number; banksWon: number;
  onOfferNow: number; lastUsedAt: string | null; bills: number;
  discountGiven: number; billed: number; collected: number;
}
export interface OfferStats {
  totals: { offers: number; live: number; uses: number; newBranches: number; onOfferNow: number; banksReached: number;
    discountGiven: number; billed: number; collected: number };
  offers: OfferStat[];
  trend: { month: string; uses: number; newCustomers: number }[];
}

/** An offer a bank can use now (GET /promotions/for-bank/:bankId). */
export interface BankOffer {
  id: string; code: string; name: string; description: string | null;
  discountType: PromotionDiscountType; discountValue: number; applicableBillingCycles: BillingCycle[] | null;
  durationCycles: number | null; validUntil: string | null; forYou: boolean; appliesOnItsOwn: boolean;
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

/** One message channel on the bill estimate: used vs free, then the plan's price. */
export interface MessageChargeLine {
  channel: 'SMS' | 'WHATSAPP' | 'EMAIL';
  used: number;
  included: number;
  unitPrice: number;
  chargeable: number;
  amount: number;
}

export interface BankSubscriptionCharge {
  base: number;
  overage: number;
  total: number;
  /** Messages beyond the free allowance, at the platform's prices. */
  messageCharge?: number;
  messages?: MessageChargeLine[];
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
  /** Branches/users used and allowed, the onboarding deposit, one-time charges waiting. */
  limits?: any;
  usage: BankSubscriptionUsage;
  charge: BankSubscriptionCharge;
  /** What the plan includes (core always; optional with included flags). */
  features?: { core: PlanFeature[]; optional: PlanFeature[] };
  /** One full period's price for the bank's billing frequency. */
  cycleTotal?: number;
  /** A switch planned for the end of the current period. */
  pending?: { planId: string; planName: string; billingCycle: BillingCycle; from: string; cycleTotal: number; requestedAt: string } | null;
}

/** One row of the platform-wide Billing overview's per-bank breakdown —
 * see BankSubscriptionService.getPlatformBillingOverview() on the backend.
 * `hasSubscription: false` means the bank predates the subscription feature
 * (no row yet), shown as a gap rather than silently dropped. */
export interface PlatformBankBillingRow {
  bankId: string;
  bankName: string;
  isActive: boolean;
  branchPlans?: number;
  branchMrr?: number;
  branchesOverdue?: number;
  branchesStopped?: number;
  hasSubscription: boolean;
  planName: string | null;
  planCode: string | null;
  billingCycle: BillingCycle | null;
  // Estimate only — see BankSubscriptionService.getPlatformBillingOverview()'s
  // class comment on the backend for why this is plan-price-derived, not
  // actual received money.
  chargedSoFar: number;
  projectedTotal: number;
  // REAL money — all-time sum of every recorded SubscriptionPaymentEntity
  // for this bank. The only field here backed by an actual payment.
  collectedToDate: number;
  outstanding: number;
  usage: BankSubscriptionUsage;
}

export interface PlatformBillingOverview {
  totalBanks: number;
  banksWithSubscription: number;
  totalChargedSoFar: number;
  totalOutstanding?: number;
  branchPlans?: number;
  branchesOverdue?: number;
  branchesStopped?: number;
  byMethod?: { method: string; total: number; count: number }[];
  totalProjectedRevenue: number;
  // REAL money collected platform-wide, all banks, all-time.
  totalCollected: number;
  // Monthly Recurring Revenue run-rate (active banks' base prices only) —
  // see getPlatformBillingOverview()'s field comment on the backend.
  mrr: number;
  banks: PlatformBankBillingRow[];
  filteredTotal: number;
}

/** One day's real recorded-payment revenue, split by payment type — see
 * BankSubscriptionService.getPlatformRevenueTrend() on the backend. */
export interface PlatformRevenueTrendPoint {
  date: string; // 'YYYY-MM-DD'
  deposits: number;
  recurring: number;
}
