import { AppDataSource } from '../../config/data-source';

/**
 * A branch that is already running but never paid its onboarding deposit
 * (it went live before branch deposits existed) gets a pay-by date: its next
 * bill date. From then on the deposit is reminded and enforced like a bill
 * (docs/plans.md, "Unpaid deposit"). Only fills an empty date; never moves
 * one that is set. The reminder job does the same for any later case.
 */
export async function seedBranchDepositDue() {
  const rows = await AppDataSource.query(`
    UPDATE branch_subscriptions s
       SET "depositDueDate" = (s."nextBillingDate" AT TIME ZONE 'Asia/Kolkata')::date
      FROM branches b
     WHERE b.id = s."branchId"
       AND (b."isActive" = true OR b."suspendedForNonPaymentAt" IS NOT NULL)
       AND s."depositDueDate" IS NULL
       AND s."initialDepositCollectedAt" IS NULL
       AND COALESCE(s."onboardingFee", 0) > 0
       AND COALESCE((SELECT SUM(p.amount) FROM subscription_payments p
                      WHERE p."branchId" = s."branchId" AND p."paymentType" = 'INITIAL_DEPOSIT'
                        AND p.deleted_at IS NULL), 0) < s."onboardingFee"
    RETURNING s.id`);
  console.log(`  Branch deposits given a pay-by date: ${Array.isArray(rows?.[0]) ? rows[0].length : (rows?.length ?? 0)}`);
}
