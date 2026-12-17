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

  // Starting message prices (same as migration AddMessageTemplates): SMS
  // per part and WhatsApp per message after the monthly allowance; email free.
  const messagePrices: Record<string, Partial<SubscriptionPlanEntity>> = {
    PAYG: { includedSmsPerMonth: 0, pricePerSms: 0.3, includedWhatsappPerMonth: 0, pricePerWhatsapp: 1.0 },
    BRONZE: { includedSmsPerMonth: 250, pricePerSms: 0.28, includedWhatsappPerMonth: 50, pricePerWhatsapp: 0.95 },
    SILVER: { includedSmsPerMonth: 500, pricePerSms: 0.25, includedWhatsappPerMonth: 100, pricePerWhatsapp: 0.9 },
    GOLD: { includedSmsPerMonth: 2000, pricePerSms: 0.22, includedWhatsappPerMonth: 500, pricePerWhatsapp: 0.85 },
    PLATINUM: { includedSmsPerMonth: 10000, pricePerSms: 0.2, includedWhatsappPerMonth: 2000, pricePerWhatsapp: 0.8 },
  };

  for (const plan of plans) {
    const exists = await repo.findOne({ where: { code: plan.code! } });
    if (!exists) {
      await repo.save(repo.create({ ...plan, ...(messagePrices[plan.code!] ?? {}) }));
    }
  }

  // Banks subscribed before message prices existed have none on their
  // subscription: give them their plan's message prices once (only rows
  // where every message price/allowance is still zero are touched).
  const filled = await AppDataSource.query(`
    UPDATE bank_subscriptions s SET
      "includedSmsPerMonth" = p."includedSmsPerMonth", "includedWhatsappPerMonth" = p."includedWhatsappPerMonth",
      "includedEmailsPerMonth" = p."includedEmailsPerMonth", "pricePerSms" = p."pricePerSms",
      "pricePerWhatsapp" = p."pricePerWhatsapp", "pricePerEmail" = p."pricePerEmail"
    FROM subscription_plans p
    WHERE p.id = s."planId"
      AND COALESCE(s."pricePerSms", 0) = 0 AND COALESCE(s."pricePerWhatsapp", 0) = 0 AND COALESCE(s."pricePerEmail", 0) = 0
      AND COALESCE(s."includedSmsPerMonth", 0) = 0 AND COALESCE(s."includedWhatsappPerMonth", 0) = 0 AND COALESCE(s."includedEmailsPerMonth", 0) = 0
      AND (COALESCE(p."pricePerSms", 0) > 0 OR COALESCE(p."pricePerWhatsapp", 0) > 0 OR COALESCE(p."pricePerEmail", 0) > 0)
    RETURNING s.id`);
  const n = Array.isArray(filled?.[0]) ? filled[0].length : Array.isArray(filled) ? filled.length : 0;
  if (n) console.log(`   message prices copied from the plan to ${n} existing subscription(s)`);

  console.log(`✅ Subscription plans seeded (${plans.length} entries)`);
}
