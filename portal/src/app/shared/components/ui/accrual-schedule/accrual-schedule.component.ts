import { Component, Input, ChangeDetectionStrategy, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

/** One row as returned by /account-products/simulate's accrualOverTime. The
 *  deposit and loan simulators share `days`/`label`/`date`/`interest`; each
 *  adds its own trailing figure (running balance vs amount payable). */
export interface AccrualMilestone {
  days: number;
  label: string;
  date: string | Date;
  /** CUMULATIVE interest at this milestone, not the period's own. */
  interest: number;
  balance?: number;   // deposit
  total?: number;     // loan — principal + interest (+ penalty) payable
  /** Loan only, and note the asymmetry with `interest` above: this is the
   *  penalty for THIS period alone, not a running total. Differencing it like
   *  a cumulative field zeroed out every period after the first overdue one. */
  penalty?: number;
  pastDue?: boolean;  // loan
}

interface ScheduleRow extends AccrualMilestone {
  /** What THIS period alone added — the per-day/per-week/per-month figure. */
  periodInterest: number;
  /** The penalty portion of THIS period, for a loan running past its due
   *  date. Taken straight from the API, which — unlike `interest` — reports
   *  penalty PER PERIOD rather than cumulatively. */
  periodPenalty: number;
  isLast: boolean;
}

/**
 * The period-by-period accrual schedule behind a simulated account.
 *
 * The headline maturity figure answers "how much", but not "how it gets
 * there" — and the period a customer actually asks about is the one their
 * product accrues on. A DAILY product should show a daily figure, a WEEKLY one
 * a weekly figure. The server already walks real accrual-period boundaries and
 * labels each milestone in the product's own frequency ("1 Day", "3 Weeks",
 * "6 Months"), so this renders those rows rather than inventing a schedule of
 * its own.
 *
 * What it adds is the per-period delta. The API reports interest CUMULATIVELY,
 * which answers "how much so far" but never "how much per period" — the number
 * someone at the counter is actually asking for.
 */
@Component({
  selector: 'app-accrual-schedule',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './accrual-schedule.component.html',
})
export class AccrualScheduleComponent {
  private translate = inject(TranslateService);

  @Input() set milestones(value: AccrualMilestone[] | null | undefined) {
    this._rows = this.buildRows(value ?? []);
  }
  /** 'deposit' shows a running Balance, 'loan' shows Amount Payable. */
  @Input() mode: 'deposit' | 'loan' = 'deposit';
  /** The product's own accrual/compounding frequency, for the column heading
   *  ("Interest per Day" / "per Week" …) so the unit is never ambiguous. */
  @Input() frequencyLabel = '';
  /** Principal, so the schedule can open with the opening position rather than
   *  starting mid-story at the first accrual. */
  @Input() principal: number | null = null;
  @Input() openedAt: string | Date | null = null;

  private _rows: ScheduleRow[] = [];
  expanded = false;

  get rows(): ScheduleRow[] { return this._rows; }
  get hasRows(): boolean { return this._rows.length > 0; }

  /** Rows are capped and thinned server-side (60 milestones) for a long tenure.
   *  When that happens each visible row spans several real periods, so the
   *  per-period column is labelled as a step rather than pretending to be one
   *  period — quietly showing a multi-period figure under a "per day" heading
   *  would be a lie. */
  get isThinned(): boolean {
    if (this._rows.length < 2) return false;
    const first = this._rows[0];
    const second = this._rows[1];
    return (second.days - first.days) > this.expectedStepDays(first, second);
  }

  private expectedStepDays(a: ScheduleRow, b: ScheduleRow): number {
    // A single step from the walk never exceeds ~1 period; anything much
    // larger means rows were dropped. 40 days covers a monthly period plus
    // calendar slack without flagging a normal month as thinned.
    return /day/i.test(a.label) || /day/i.test(b.label) ? 1 : 40;
  }

  /**
   * How many real accrual periods the visible rows actually cover.
   *
   * When the server samples the walk, row N is not period N — a 71-month
   * deposit sampled to 36 rows produced labels "1 Month, 3 Months, 5 Months",
   * which reads as though the engine skipped every other month. It did not:
   * every period is walked and compounded server-side, only the ROWS are
   * sampled. This is what lets the header say "36 of 71" instead of quietly
   * presenting a sample as the complete schedule.
   *
   * Derived from the last row's own label rather than a separate field, so it
   * stays right whatever the server's cap happens to be.
   */
  get totalPeriods(): number {
    if (!this._rows.length) return 0;
    // Scan BACKWARDS for the last numbered label, not just the final row: a
    // deposit's walk ends on a "Maturity" row and a loan's can end on "Due
    // Date", neither of which carries a period number. Reading only the last
    // row made totalPeriods fall back to rows.length on exactly the schedules
    // that have one, which would have silently disabled the sampled warning.
    for (let i = this._rows.length - 1; i >= 0; i--) {
      const n = parseInt((this._rows[i].label || '').trim(), 10);
      if (Number.isFinite(n) && n > 0) return n;
    }
    return this._rows.length;
  }

  /** True only when rows were actually dropped — drives the honest header. */
  get isSampled(): boolean {
    return this.isThinned && this.totalPeriods > this._rows.length;
  }

  get rowCountLabel(): string {
    return this.isSampled
      ? this.translate.instant('ACCRUAL_SCHEDULE.ROW_COUNT_SAMPLED', {
          shown: this._rows.length, total: this.totalPeriods,
        })
      : this.translate.instant('ACCRUAL_SCHEDULE.ROW_COUNT', { count: this._rows.length });
  }

  get periodColumnLabel(): string {
    const unit = (this.frequencyLabel || '').trim();
    if (this.isThinned || !unit) {
      return this.translate.instant('ACCRUAL_SCHEDULE.COL_THIS_STEP');
    }
    return this.translate.instant('ACCRUAL_SCHEDULE.COL_PER_PERIOD', { unit });
  }

  toggle() { this.expanded = !this.expanded; }

  /** True when any row carries a penalty, so the column only appears on a
   *  loan that actually runs past its due date. */
  get hasPenalty(): boolean {
    return this._rows.some((r) => (r.periodPenalty || 0) > 0.004);
  }

  private buildRows(list: AccrualMilestone[]): ScheduleRow[] {
    let previousCumulative = 0;
    const rows: ScheduleRow[] = [];

    for (let i = 0; i < list.length; i++) {
      const m = list[i];
      const cumulative = Number(m.interest) || 0;
      const periodInterest = Number((cumulative - previousCumulative).toFixed(2));

      // The walk can emit a separate "Due Date" row at the same instant as the
      // period boundary that already landed on it, which shows up as a second
      // row adding +0.00 over the same totals. Keep the labelled Due Date row
      // and drop whichever duplicate adds nothing, rather than showing both.
      const previousRow = rows[rows.length - 1];
      const isZeroDuplicate =
        previousRow &&
        Math.abs(periodInterest) < 0.005 &&
        Math.abs((Number(m.total ?? m.balance) || 0) - (Number(previousRow.total ?? previousRow.balance) || 0)) < 0.005;
      if (isZeroDuplicate) {
        // Prefer the more meaningful label of the two.
        if (/due date/i.test(m.label || '')) previousRow.label = m.label;
        continue;
      }

      rows.push({
        ...m,
        periodInterest,
        // Used as-is: already per-period on the API side.
        periodPenalty: Number(m.penalty) || 0,
        isLast: false,
      });
      previousCumulative = cumulative;
    }
    if (rows.length) rows[rows.length - 1].isLast = true;
    return rows;
  }
}
