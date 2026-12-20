import { BillingCycle } from './entities/bank-subscription.entity';
import { SubscriptionPlanEntity } from './entities/subscription-plan.entity';

/** Months in each billing frequency. */
export const PLAN_CYCLE_MONTHS: Record<string, number> = {
  [BillingCycle.MONTHLY]: 1,
  [BillingCycle.QUARTERLY]: 3,
  [BillingCycle.HALF_YEARLY]: 6,
  [BillingCycle.ANNUAL]: 12,
};

const r2 = (n: number) => Math.round(Number(n) * 100) / 100;
const num = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v));

/** The plan's own price for a frequency, or null when the plan has none
 * (the bill then uses the monthly price x months). */
export function cyclePriceFor(
  plan: Pick<SubscriptionPlanEntity, 'priceQuarterly' | 'priceHalfYearly' | 'priceAnnual'>,
  cycle: string,
): number | null {
  switch (cycle) {
    case BillingCycle.QUARTERLY: return num(plan.priceQuarterly);
    case BillingCycle.HALF_YEARLY: return num(plan.priceHalfYearly);
    case BillingCycle.ANNUAL: return num(plan.priceAnnual);
    default: return null;
  }
}

/** What one full period costs before discounts: the frequency's own price,
 * or the monthly price x months. */
export function cycleBaseOf(sub: { basePriceMonthly: number; cyclePrice?: number | null; billingCycle: string }): number {
  const own = num(sub.cyclePrice);
  if (own !== null) return r2(own);
  return r2(Number(sub.basePriceMonthly) * (PLAN_CYCLE_MONTHS[sub.billingCycle] ?? 1));
}

/** A plan's price for every frequency, as the compare table shows it. */
export function planPrices(plan: SubscriptionPlanEntity) {
  const m = Number(plan.basePriceMonthly);
  const at = (cycle: string) => {
    const months = PLAN_CYCLE_MONTHS[cycle];
    const own = cyclePriceFor(plan, cycle);
    const total = own !== null ? r2(own) : r2(m * months);
    const full = r2(m * months);
    return { cycle, months, total, perMonth: r2(total / months), savePercent: full > 0 ? Math.max(0, Math.round((1 - total / full) * 100)) : 0 };
  };
  return [BillingCycle.MONTHLY, BillingCycle.QUARTERLY, BillingCycle.HALF_YEARLY, BillingCycle.ANNUAL].map(at);
}

/** The plan's terms a bank's subscription keeps its own copy of. */
/** The terms a branch copies from its plan (no branch counts: a branch is one branch). */
export function branchPlanTerms(plan: SubscriptionPlanEntity, cycle: BillingCycle) {
  return {
    planId: plan.id,
    billingCycle: cycle,
    basePriceMonthly: plan.basePriceMonthly,
    cyclePrice: cyclePriceFor(plan, cycle),
    features: Array.isArray(plan.features) ? [...plan.features] : null,
    includedUsersPerBranch: plan.includedUsersPerBranch ?? null,
    maxUsersPerBranch: plan.maxUsersPerBranch ?? null,
    overagePricePerUser: plan.overagePricePerUser ?? 0,
    includedSmsPerMonth: plan.includedSmsPerMonth ?? 0,
    includedWhatsappPerMonth: plan.includedWhatsappPerMonth ?? 0,
    includedEmailsPerMonth: plan.includedEmailsPerMonth ?? 0,
    pricePerSms: plan.pricePerSms ?? 0,
    pricePerWhatsapp: plan.pricePerWhatsapp ?? 0,
    pricePerEmail: plan.pricePerEmail ?? 0,
    onboardingFee: plan.onboardingFee === null || plan.onboardingFee === undefined ? null : Number(plan.onboardingFee),
    termsSnapshotAt: new Date(),
  };
}

export function planTerms(plan: SubscriptionPlanEntity, cycle: string) {
  return {
    planId: plan.id,
    billingCycle: cycle,
    billingModel: plan.billingModel,
    basePriceMonthly: plan.basePriceMonthly,
    cyclePrice: cyclePriceFor(plan, cycle),
    features: Array.isArray(plan.features) ? [...plan.features] : null,
    includedBranches: plan.includedBranches,
    includedUsers: plan.includedUsers,
    includedConcurrentSessions: plan.includedConcurrentSessions,
    includedReadsPerMonth: plan.includedReadsPerMonth,
    includedWritesPerMonth: plan.includedWritesPerMonth,
    includedWorkflowActionsPerMonth: plan.includedWorkflowActionsPerMonth,
    overagePricePerBranch: plan.overagePricePerBranch,
    overagePricePerUser: plan.overagePricePerUser,
    overagePricePerRead: plan.overagePricePerRead,
    overagePricePerWrite: plan.overagePricePerWrite,
    overagePricePerWorkflowAction: plan.overagePricePerWorkflowAction,
    includedSmsPerMonth: plan.includedSmsPerMonth ?? 0,
    includedWhatsappPerMonth: plan.includedWhatsappPerMonth ?? 0,
    includedEmailsPerMonth: plan.includedEmailsPerMonth ?? 0,
    pricePerSms: plan.pricePerSms ?? 0,
    pricePerWhatsapp: plan.pricePerWhatsapp ?? 0,
    pricePerEmail: plan.pricePerEmail ?? 0,
    maxBranches: plan.maxBranches ?? null,
    maxUsers: plan.maxUsers ?? null,
    includedUsersPerBranch: plan.includedUsersPerBranch ?? null,
    maxUsersPerBranch: plan.maxUsersPerBranch ?? null,
    branchSetupFee: Number(plan.branchSetupFee ?? 0),
  };
}
