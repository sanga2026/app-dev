import { AppDataSource } from '../../config/data-source';
import { SubscriptionPlanEntity } from '../../modules/banks/entities/subscription-plan.entity';

/**
 * Seeds the starter catalog rows — these used to be a hardcoded
 * TypeScript enum + constant (SUBSCRIPTION_PLAN_CATALOG); now they're
 * just the initial rows in a platform-managed table. A Platform Owner can
 * add, edit, or retire plans from here on via the Subscription Plans
 * admin screen — this seed only needs to run once to bootstrap these
 * starting points; it never overwrites a plan a Platform Owner has since
 * edited (matched + skipped by `code`, same idempotent pattern as every
 * other seed in this directory).
 *
 * Pricing model: every metered API call (see UsageLogEntity/
 * UsageMeterInterceptor) falls into one of 3 tiers — Read (cheapest, so
 * using dashboards/reports never feels expensive), Write (create/update/
 * delete — the default "doing business" tier), Workflow Action (approve/
 * disburse/reject/export/changepassword — the compute/audit-heavy tier).
 * See api-call-tiers.constant.ts for the full rationale.
 */
export async function seedSubscriptionPlans() {
  const repo = AppDataSource.getRepository(SubscriptionPlanEntity);

  const plans: Partial<SubscriptionPlanEntity>[] = [
    {
      billingModel: 'TIERED' as any,
      code: 'SILVER',
      name: 'Silver',
      description:
        'Entry tier for small/regional institutions getting started on the platform.',
      basePriceMonthly: 4999,
      includedBranches: 5,
      includedUsers: 50,
      includedConcurrentSessions: 1,
      includedReadsPerMonth: 50000,
      includedWritesPerMonth: 5000,
      includedWorkflowActionsPerMonth: 500,
      overagePricePerBranch: 499,
      overagePricePerUser: 49,
      overagePricePerRead: 0.02,
      overagePricePerWrite: 0.5,
      overagePricePerWorkflowAction: 2,
      isActive: true,
    },
    {
      billingModel: 'TIERED' as any,
      code: 'GOLD',
      name: 'Gold',
      description:
        'Mid tier for multi-branch banks with active lending and support operations.',
      basePriceMonthly: 19999,
      includedBranches: 25,
      includedUsers: 500,
      includedConcurrentSessions: 3,
      includedReadsPerMonth: 500000,
      includedWritesPerMonth: 50000,
      includedWorkflowActionsPerMonth: 5000,
      overagePricePerBranch: 399,
      overagePricePerUser: 39,
      overagePricePerRead: 0.015,
      overagePricePerWrite: 0.35,
      overagePricePerWorkflowAction: 1.5,
      isActive: true,
    },
    {
      billingModel: 'TIERED' as any,
      code: 'PLATINUM',
      name: 'Platinum',
      description:
        'Enterprise tier — caps set high enough that no realistic tenant crosses them.',
      basePriceMonthly: 49999,
      includedBranches: 9999,
      includedUsers: 9999,
      includedConcurrentSessions: 5,
      includedReadsPerMonth: 999999999,
      includedWritesPerMonth: 999999999,
      includedWorkflowActionsPerMonth: 999999999,
      overagePricePerBranch: 0,
      overagePricePerUser: 0,
      overagePricePerRead: 0,
      overagePricePerWrite: 0,
      overagePricePerWorkflowAction: 0,
      isActive: true,
    },
    // Pure usage-based billing — no base fee, EVERY feature metered from
    // the first call. The automated, auditable alternative to the legacy
    // competitor's per-transaction pricing (see BillingModel's doc comment
    // on the entity for why PROFIT-based pricing isn't offered here at
    // all — CUSTOM below is the honest stand-in for that).
    {
      billingModel: 'PAY_AS_YOU_GO' as any,
      code: 'PAYG',
      name: 'Pay As You Go',
      description:
        'No base fee — every API call, on every feature (chat, tickets, loans, accounting, customers, everything), is billed at these per-call rates from the very first one.',
      basePriceMonthly: 0,
      includedBranches: 0,
      includedUsers: 0,
      includedConcurrentSessions: 1,
      includedReadsPerMonth: 0,
      includedWritesPerMonth: 0,
      includedWorkflowActionsPerMonth: 0,
      overagePricePerBranch: 999,
      overagePricePerUser: 99,
      overagePricePerRead: 0.03,
      overagePricePerWrite: 1.5,
      overagePricePerWorkflowAction: 5,
      isActive: true,
    },
    // Negotiated flat fee for bespoke enterprise deals — see BillingModel's
    // doc comment. Included caps are set to the UNLIMITED_CAP sentinel and
    // overage rates to 0 by SubscriptionPlansService's normalizeFields()
    // logic; listed explicitly here too so the seed data is self-describing.
    {
      billingModel: 'CUSTOM' as any,
      code: 'ENTERPRISE_CUSTOM',
      name: 'Enterprise (Custom)',
      description:
        'Flat negotiated fee for bespoke enterprise agreements — set per deal by the platform team, not metered.',
      basePriceMonthly: 75000,
      includedBranches: 999_999_999,
      includedUsers: 999_999_999,
      includedConcurrentSessions: 20,
      includedReadsPerMonth: 999_999_999,
      includedWritesPerMonth: 999_999_999,
      includedWorkflowActionsPerMonth: 999_999_999,
      overagePricePerBranch: 0,
      overagePricePerUser: 0,
      overagePricePerRead: 0,
      overagePricePerWrite: 0,
      overagePricePerWorkflowAction: 0,
      isActive: true,
    },
    // A genuine flat-fee option — same CUSTOM billing model as Enterprise
    // above (unlimited caps, zero overage rates, the base fee IS the whole
    // charge), just priced for a small/legacy tenant rather than a
    // bespoke enterprise deal. Purpose-built for migrating a tenant off a
    // legacy per-transaction system who's used to paying one fixed amount
    // regardless of volume (~₹20,000/year is a common legacy rate this
    // matches) and doesn't want usage-based billing surprises. Pair with
    // the Feature Access platform-settings screen to exclude this tenant
    // from non-essential features (Chat, Notifications, etc.) if the
    // economics of the fixed price call for a lighter footprint.
    {
      billingModel: 'CUSTOM' as any,
      code: 'LEGACY_FIXED',
      name: 'Legacy Fixed',
      description:
        'One fixed fee per cycle, regardless of usage — for tenants migrating off a legacy flat-rate system who want a predictable bill instead of usage-based pricing. Pair with Feature Access (Platform Settings) to trim non-essential features if needed.',
      basePriceMonthly: 1667,
      includedBranches: 999_999_999,
      includedUsers: 999_999_999,
      includedConcurrentSessions: 2,
      includedReadsPerMonth: 999_999_999,
      includedWritesPerMonth: 999_999_999,
      includedWorkflowActionsPerMonth: 999_999_999,
      overagePricePerBranch: 0,
      overagePricePerUser: 0,
      overagePricePerRead: 0,
      overagePricePerWrite: 0,
      overagePricePerWorkflowAction: 0,
      isActive: true,
    },
  ];

  for (const plan of plans) {
    const exists = await repo.findOne({ where: { code: plan.code! } });
    if (!exists) {
      await repo.save(repo.create(plan));
    }
  }

  console.log(`✅ Subscription plans seeded (${plans.length} entries)`);
}
