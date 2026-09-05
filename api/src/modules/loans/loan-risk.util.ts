export type LoanRiskSeverity = 'low' | 'medium' | 'high' | 'critical' | 'severe';

export interface LoanRiskBucket {
  code: 'SMA_0' | 'SMA_1' | 'SMA_2' | 'SUBSTANDARD' | 'DOUBTFUL';
  severity: LoanRiskSeverity;
}

/**
 * RBI-style overdue severity ladder (SMA-0 -> SMA-1 -> SMA-2 -> NPA
 * Substandard -> NPA Doubtful), classifying a loan purely from how many
 * whole days past its due date it is. This app has no persisted
 * npaStage/DPD column — ReportsService.getNpaReport() derives overdue
 * status the same way, on every read — so this is the single shared
 * definition of the ladder, used by:
 *  - the account-detail page's risk banner (portal-side mirror of this
 *    exact ladder — see account-detail.component.ts's loanRiskBucket()),
 *  - LoanReminderService, which uses it to compose the reminder's subject/
 *    body and to snapshot which bucket a reminder was sent for.
 * Returns null for a not-yet-overdue loan (daysOverdue <= 0) — nothing to
 * classify.
 */
export function classifyLoanRisk(daysOverdue: number): LoanRiskBucket | null {
  if (daysOverdue <= 0) return null;
  if (daysOverdue <= 30) return { code: 'SMA_0', severity: 'low' };
  if (daysOverdue <= 60) return { code: 'SMA_1', severity: 'medium' };
  if (daysOverdue <= 90) return { code: 'SMA_2', severity: 'high' };
  if (daysOverdue <= 365) return { code: 'SUBSTANDARD', severity: 'critical' };
  return { code: 'DOUBTFUL', severity: 'severe' };
}
