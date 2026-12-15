import { TxnFlowPoint } from '../components/charts/txn-flow-chart/txn-flow-chart.component';

/**
 * The arithmetic behind the totals printed above each dashboard chart —
 * shared by the branch and the bank dashboard so both add up the same way.
 * Sums are kept to the paisa (2 decimals) and come from exactly the points
 * the chart draws, so the total and the line can never disagree.
 */
const sumOf = (rows: any[], k: string) => Number(rows.reduce((s, r) => s + Number(r?.[k] ?? 0), 0).toFixed(2));

export function growthTotal(rows: any[] | null | undefined): number {
  return sumOf(rows ?? [], 'count');
}

/** Loans given and recovered, shaped for the two-line money chart. */
export function loanFlowPoints(rows: any[] | null | undefined): TxnFlowPoint[] {
  return (rows ?? []).map((r: any) => ({
    label: r.label, bucketStart: r.bucketStart, bucketEnd: r.bucketEnd,
    credit: r.count, debit: r.repaidCount ?? 0, creditAmt: r.amount, debitAmt: r.repaid ?? 0,
  }));
}

export function loanTotals(rows: any[] | null | undefined) {
  const r = rows ?? [];
  return {
    given: sumOf(r, 'amount'), givenCount: sumOf(r, 'count'),
    recovered: sumOf(r, 'repaid'), recoveredCount: sumOf(r, 'repaidCount'),
    principal: sumOf(r, 'repaidPrincipal'), interest: sumOf(r, 'repaidInterest'),
    // What a payment collected beyond principal + interest — a closure taken
    // in whole rupees. Shown, not hidden, so the parts add up to the paisa.
    rounding: Number((sumOf(r, 'repaid') - sumOf(r, 'repaidPrincipal') - sumOf(r, 'repaidInterest')).toFixed(2)),
  };
}

export function txnTotals(rows: any[] | null | undefined) {
  const r = rows ?? [];
  const inAmt = sumOf(r, 'creditAmt'), outAmt = sumOf(r, 'debitAmt');
  return { in: inAmt, out: outAmt, inCount: sumOf(r, 'credit'), outCount: sumOf(r, 'debit'), net: Number((inAmt - outAmt).toFixed(2)) };
}

/** The calendar days (IST) a chart bucket covers, for a figure page's from/to. */
export function bucketDayRange(start?: string, end?: string): { from: string; to: string } | null {
  if (!start || !end) return null;
  const d = (x: Date) => x.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  return { from: d(new Date(start)), to: d(new Date(new Date(end).getTime() - 1)) };
}

/** A point on the loans chart opens the loans paid out that day — or, on a
 *  day with none, the repayments taken. */
export function loanFigureFor(p: TxnFlowPoint | undefined): 'LOANS_GIVEN' | 'LOANS_RECOVERED' {
  return p && !p.creditAmt && p.debitAmt ? 'LOANS_RECOVERED' : 'LOANS_GIVEN';
}
