import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { TooltipModule } from 'primeng/tooltip';
import { formatCurrencyExact } from '../../../utils/format.util';

/** Mirrors DashboardService.positionSummary() on the API. */
export interface PositionSummary {
  asOf: string;
  deposits: { total: number; accounts: number; byType: { type: string; count: number; balance: number }[] };
  shareCapital: { total: number; accounts: number };
  loans: {
    count: number;
    principal: number;
    interestDue: number;
    total: number;
    overdue: {
      count: number;
      principal: number;
      buckets: Record<'d1_30' | 'd31_90' | 'd90plus', { count: number; amount: number }>;
    };
  };
  cash: { inHand: number; atBanks: number; total: number } | null;
  /** Branch only: today's cash, as the ledger's day book counts it. */
  cashToday?: { date: string; opening: number; receipts: number; payments: number; closing: number } | null;
  creditDepositRatio: number | null;
  ledger: { deposits: number; loans: number; depositsMatch: boolean; loansMatch: boolean } | null;
}

/**
 * "Where we stand today" — the money position a manager is asked about first,
 * in plain words: what members have deposited, what is lent out and how much
 * of it is late, and the cash on hand. Every figure is today's (it does not
 * move with the period buttons), comes from the member accounts, and is
 * checked against the general ledger — the badge says whether they agree.
 * Used by both the branch and the bank dashboard.
 */
@Component({
  selector: 'app-position-summary',
  standalone: true,
  imports: [CommonModule, RouterModule, TranslateModule, TooltipModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './position-summary.component.html',
})
export class PositionSummaryComponent {
  @Input() position: PositionSummary | null = null;
  /** 'BRANCH' or 'BANK' — only changes the wording. */
  @Input() scope: 'BRANCH' | 'BANK' = 'BRANCH';
  @Input() loading = false;
  /** Scope for the breakdown pages (branchId/bankId), passed through as query params. */
  @Input() linkQuery: Record<string, string> = {};

  q(extra: Record<string, string> = {}): Record<string, string> { return { ...this.linkQuery, ...extra }; }

  readonly money = formatCurrencyExact;

  get booksMatch(): boolean {
    const l = this.position?.ledger;
    return !!l && l.depositsMatch && l.loansMatch;
  }

  depositBarPct(balance: number): number {
    const max = Math.max(1, ...(this.position?.deposits.byType ?? []).map((t) => t.balance));
    return Math.round((balance / max) * 100);
  }

  /** Share of the loan book in each age band (current + the three overdue bands). */
  get loanHealth(): { key: string; bucket: string | null; count: number; amount: number; pct: number; cls: string }[] {
    const l = this.position?.loans;
    if (!l || !l.count) return [];
    const b = l.overdue.buckets;
    const current = Math.max(0, l.principal - l.overdue.principal);
    const rows = [
      { key: 'CURRENT', bucket: null, count: l.count - l.overdue.count, amount: current, cls: 'bg-emerald-500' },
      { key: 'D1_30', bucket: 'd1_30', count: b.d1_30.count, amount: b.d1_30.amount, cls: 'bg-amber-400' },
      { key: 'D31_90', bucket: 'd31_90', count: b.d31_90.count, amount: b.d31_90.amount, cls: 'bg-orange-500' },
      { key: 'D90PLUS', bucket: 'd90plus', count: b.d90plus.count, amount: b.d90plus.amount, cls: 'bg-red-600' },
    ];
    const total = Math.max(1, l.principal);
    return rows.map((r) => ({ ...r, pct: Math.round((r.amount / total) * 1000) / 10 }));
  }
}
