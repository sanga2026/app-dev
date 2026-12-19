import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

/** One row as returned by the loan's closure preview (`periods`). */
export interface LoanPeriodRow {
  kind: 'NOW' | 'PERIOD' | 'DUE';
  date: string | Date;
  periodNo: number | null;
  interest: number;
  penalty: number;
  interestOwed: number;
  principal: number;
  payable: number;
  pastDue: boolean;
}

/**
 * A loan's interest, one row per real posting in the loan's own frequency
 * (a monthly loan shows each month's posting date, a daily loan each day),
 * starting from what is owed today. The server works every row out from the
 * loan as it stands — after part payments and interest-only payments — so the
 * table never shows a figure the account will not actually charge.
 */
@Component({
  selector: 'app-loan-period-schedule',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './loan-period-schedule.component.html',
})
export class LoanPeriodScheduleComponent {
  @Input() rows: LoanPeriodRow[] = [];
  /** DAILY / WEEKLY / MONTHLY / QUARTERLY / HALF_YEARLY / YEARLY */
  @Input() frequency = 'MONTHLY';
  /** ROLLING_24H (full period) or CALENDAR_BOUNDARY */
  @Input() timingMode = 'ROLLING_24H';
  @Input() chargedSoFar: number | null = null;
  @Input() paidSoFar: number | null = null;

  expanded = false;

  get freqKey(): string {
    return ['DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'YEARLY'].includes(this.frequency) ? this.frequency : 'MONTHLY';
  }
  get owedNow(): number { return this.rows[0]?.interestOwed ?? 0; }
  get hasPenalty(): boolean { return this.rows.some((r) => r.penalty > 0.004); }
  get postings(): number { return this.rows.filter((r) => r.kind === 'PERIOD').length; }
  /** The due-date row is far beyond the listed postings (a daily loan). */
  get dueJumps(): boolean {
    const i = this.rows.findIndex((r) => r.kind === 'DUE');
    if (i < 1) return false;
    const prev = this.rows[i - 1];
    const step = this.rows.length > 2 && this.rows[1].kind === 'PERIOD' && this.rows[2]
      ? new Date(this.rows[2].date).getTime() - new Date(this.rows[1].date).getTime() : 0;
    return step > 0 && new Date(this.rows[i].date).getTime() - new Date(prev.date).getTime() > step * 1.5;
  }
  toggle() { this.expanded = !this.expanded; }
}
