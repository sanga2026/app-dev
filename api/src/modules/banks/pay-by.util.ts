/**
 * The date a bank must pay its bill by (docs/plans.md). Billing happens at
 * the period end (nextBillingDate); the bank then has `paymentTermsDays`
 * to pay, or until a later date the platform granted. Reminders, "overdue"
 * and the automatic suspension all count from this date.
 */
export function payByDate(sub: {
  nextBillingDate: Date | string;
  paymentTermsDays?: number | null;
  paymentExtendedUntil?: Date | string | null;
}): Date {
  const d = new Date(sub.nextBillingDate);
  d.setDate(d.getDate() + Math.max(0, Number(sub.paymentTermsDays ?? 0)));
  const ext = sub.paymentExtendedUntil ? new Date(sub.paymentExtendedUntil) : null;
  return ext && ext.getTime() > d.getTime() ? ext : d;
}

/** The pay-by date of one bill ending on `periodEnd`, under the same terms. */
export function billPayBy(periodEnd: Date | string, sub: { paymentTermsDays?: number | null; paymentExtendedUntil?: Date | string | null }): Date {
  return payByDate({ nextBillingDate: periodEnd, ...sub });
}
