import { ChangeDetectionStrategy, Component, Input, OnChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { RouterModule } from '@angular/router';
import { formatCurrencyExact } from '../../../utils/format.util';

/** Mirrors the API's balanceSummary (DashboardService.balanceSummary()). */
export interface DepositFlow {
  openingBalance: number;
  closingBalance: number;
  depositedInPeriod?: number;
  loanProceedsInPeriod?: number;
  interestInPeriod?: number;
  withdrawnInPeriod?: number;
  chargesInPeriod?: number;
  creditInPeriod: number;
  debitInPeriod: number;
  afterPeriod?: number;
  netChange: number;
}

/** One line of money moving in or out of members' deposits. */
interface FlowLine {
  key: string;
  label: string;
  sub: string;
  amount: number;
  /** +1 money in, −1 money out. Interest can be negative after reversals. */
  dir: 1 | -1;
  icon: string;
  tone: 'emerald' | 'blue' | 'violet' | 'rose' | 'amber';
  /** Bar length, 0-100, against the biggest line. */
  pct: number;
}

/**
 * Members' deposits over the selected period, as a statement that visibly
 * adds up: deposits at start + money in − money out = deposits at end.
 * Money in is split into members' own deposits, loans paid into accounts
 * and interest; money out into withdrawals and fees/deductions, so a loan
 * fee never reads as a withdrawal. Deposit accounts only — loans and share
 * capital live in the position summary.
 */
@Component({
  selector: 'app-deposit-flow',
  standalone: true,
  imports: [CommonModule, TranslateModule, RouterModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './deposit-flow.component.html',
})
export class DepositFlowComponent implements OnChanges {
  @Input() flow: DepositFlow | null = null;
  /** Shown in the header, e.g. "1M" or "chosen dates". */
  @Input() periodLabel = '';
  /** period/from/to + scope, passed to the breakdown pages. */
  @Input() linkQuery: Record<string, string> = {};
  readonly money = formatCurrencyExact;
  abs(n: number): number { return Math.abs(n); }

  lines: FlowLine[] = [];
  moneyIn = 0;
  moneyOut = 0;
  /** linkQuery without the period — "deposits now" is today's figure. */
  scopeOnly: Record<string, string> = {};

  ngOnChanges(): void {
    const { period, from, to, ...rest } = this.linkQuery ?? {};
    this.scopeOnly = rest;
    const b = this.flow;
    if (!b) { this.lines = []; return; }
    // Older API shapes had only the two totals: fall back to them.
    const deposited = b.depositedInPeriod ?? (b.creditInPeriod - (b.loanProceedsInPeriod ?? 0));
    const loans = b.loanProceedsInPeriod ?? 0;
    const interest = b.interestInPeriod ?? 0;
    const withdrawn = b.withdrawnInPeriod ?? b.debitInPeriod;
    const charges = b.chargesInPeriod ?? 0;
    const raw: Omit<FlowLine, 'pct'>[] = [
      { key: 'FLOW_PAID_IN', label: 'DEPOSIT_FLOW.DEPOSITED', sub: 'DEPOSIT_FLOW.DEPOSITED_SUB', amount: deposited, dir: 1, icon: 'pi-arrow-down-left', tone: 'emerald' },
      { key: 'FLOW_LOANS_IN', label: 'DEPOSIT_FLOW.LOANS_IN', sub: 'DEPOSIT_FLOW.LOANS_IN_SUB', amount: loans, dir: 1, icon: 'pi-wallet', tone: 'blue' },
      { key: 'FLOW_INTEREST', label: 'DEPOSIT_FLOW.INTEREST', sub: 'DEPOSIT_FLOW.INTEREST_SUB', amount: interest, dir: 1, icon: 'pi-percentage', tone: 'violet' },
      { key: 'FLOW_TAKEN_OUT', label: 'DEPOSIT_FLOW.WITHDRAWN', sub: 'DEPOSIT_FLOW.WITHDRAWN_SUB', amount: withdrawn, dir: -1, icon: 'pi-arrow-up-right', tone: 'rose' },
      { key: 'FLOW_CHARGES', label: 'DEPOSIT_FLOW.CHARGES', sub: 'DEPOSIT_FLOW.CHARGES_SUB', amount: charges, dir: -1, icon: 'pi-receipt', tone: 'amber' },
    ];
    const max = Math.max(...raw.map((l) => Math.abs(l.amount)), 0);
    this.lines = raw.map((l) => ({
      ...l,
      pct: max > 0 && Math.abs(l.amount) > 0 ? Math.max(3, Math.round((Math.abs(l.amount) / max) * 100)) : 0,
    }));
    this.moneyIn = Number((deposited + loans + interest).toFixed(2));
    this.moneyOut = Number((withdrawn + charges).toFixed(2));
  }

  /** Signed text for a line: "+₹2,000.00" / "−₹100.00". */
  signed(l: FlowLine): string {
    const v = l.amount * l.dir;
    if (Math.abs(v) < 0.005) return this.money(0);
    return (v < 0 ? '−' : '+') + this.money(Math.abs(v));
  }

  /** Money that changed deposits without moving cash: loans in, fees out. */
  get nonCash(): { loans: number; fees: number } | null {
    const b = this.flow;
    if (!b) return null;
    const loans = b.loanProceedsInPeriod ?? 0;
    const fees = b.chargesInPeriod ?? 0;
    return loans > 0 || fees > 0 ? { loans, fees } : null;
  }

  trackLine(_: number, l: FlowLine): string { return l.key + ':' + l.amount; }

  /** Literal class lists per tone, so Tailwind keeps them in the build. */
  readonly TONE: Record<FlowLine['tone'], { chip: string; bar: string; text: string }> = {
    emerald: { chip: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-300', bar: 'bg-emerald-500', text: 'text-emerald-700 dark:text-emerald-300' },
    blue: { chip: 'bg-blue-50 text-blue-600 dark:bg-blue-900/30 dark:text-blue-300', bar: 'bg-blue-500', text: 'text-blue-700 dark:text-blue-300' },
    violet: { chip: 'bg-violet-50 text-violet-600 dark:bg-violet-900/30 dark:text-violet-300', bar: 'bg-violet-500', text: 'text-violet-700 dark:text-violet-300' },
    rose: { chip: 'bg-rose-50 text-rose-600 dark:bg-rose-900/30 dark:text-rose-300', bar: 'bg-rose-500', text: 'text-rose-700 dark:text-rose-300' },
    amber: { chip: 'bg-amber-50 text-amber-600 dark:bg-amber-900/30 dark:text-amber-300', bar: 'bg-amber-500', text: 'text-amber-700 dark:text-amber-300' },
  };
}
