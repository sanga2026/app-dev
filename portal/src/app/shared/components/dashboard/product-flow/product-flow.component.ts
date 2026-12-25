import { ChangeDetectionStrategy, Component, Input, OnChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { formatCurrencyExact } from '../../../utils/format.util';
import { MoneyUpDirective } from '../../../directives/money-up.directive';
import { FAMILY_LOOK, ProductFamilyKey } from '../position-summary/position-summary.component';

/** One family's figures from the API's balanceSummary(). */
export interface FamilyFlow {
  openingBalance: number;
  closingBalance: number;
  depositedInPeriod: number;
  loanProceedsInPeriod: number;
  interestInPeriod: number;
  withdrawnInPeriod: number;
  chargesInPeriod: number;
  netChange: number;
}

export interface ProductFlowInput extends FamilyFlow {
  byFamily?: Partial<Record<'SAVINGS_CURRENT' | 'PIGMY' | 'TERM_DEPOSIT' | 'SHARE', FamilyFlow>>;
}

/** Loans given and recovered in the period (dashboard-chart.util loanTotals()). */
export interface LoanPeriod {
  given: number;
  givenCount: number;
  recovered: number;
  recoveredCount: number;
  principal: number;
  interest: number;
}

interface Part { key: string; label: string; amount: number; dot: string }

interface FlowCard {
  key: ProductFamilyKey;
  start: number;
  end: number;
  moneyIn: number;
  moneyOut: number;
  net: number;
  ins: Part[];
  outs: Part[];
  /** Width of the in / out bars, 0-100, against the bigger of the two. */
  inPct: number;
  outPct: number;
  query: Record<string, string>;
  endLink: string[];
}

/**
 * How money moved in each product type over the chosen period. For the three
 * deposit-side types (Savings & Current, Fixed / Recurring Deposit, Share):
 * at start + money in − money out = at end, to the paisa. For loans: given,
 * recovered and what is still out today. Every figure opens its list.
 */
@Component({
  selector: 'app-product-flow',
  standalone: true,
  imports: [CommonModule, RouterModule, TranslateModule, MoneyUpDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './product-flow.component.html',
})
export class ProductFlowComponent implements OnChanges {
  @Input() flow: ProductFlowInput | null = null;
  @Input() loans: LoanPeriod | null = null;
  /** Loan principal out today (position summary). */
  @Input() loansOutNow = 0;
  @Input() periodLabel = '';
  /** period/from/to + scope, passed to the breakdown pages. */
  @Input() linkQuery: Record<string, string> = {};

  readonly LOOK = FAMILY_LOOK;
  readonly money = formatCurrencyExact;
  cards: FlowCard[] = [];
  /** linkQuery without the period — "now" figures are today's. */
  scopeOnly: Record<string, string> = {};
  addsUp = true;

  ngOnChanges(): void {
    const { period, from, to, ...rest } = this.linkQuery ?? {};
    this.scopeOnly = rest;
    const fams = this.flow?.byFamily;
    if (!fams) { this.cards = []; return; }
    const r2 = (n: number) => Number(n.toFixed(2));
    this.addsUp = true;
    this.cards = (['SAVINGS_CURRENT', 'PIGMY', 'TERM_DEPOSIT', 'SHARE'] as const).filter((k) => fams[k]).map((k) => {
      const f = fams[k]!;
      const ins: Part[] = [
        { key: 'FLOW_PAID_IN', label: k === 'SHARE' ? 'HOME_FLOW.SHARES_BOUGHT' : 'DEPOSIT_FLOW.DEPOSITED', amount: f.depositedInPeriod, dot: 'bg-emerald-500' },
        { key: 'FLOW_LOANS_IN', label: 'DEPOSIT_FLOW.LOANS_IN', amount: f.loanProceedsInPeriod, dot: 'bg-blue-500' },
        { key: 'FLOW_INTEREST', label: 'DEPOSIT_FLOW.INTEREST', amount: f.interestInPeriod, dot: 'bg-violet-500' },
      ].filter((p, i) => i === 0 || Math.abs(p.amount) >= 0.005);
      const outs: Part[] = [
        { key: 'FLOW_TAKEN_OUT', label: k === 'SHARE' ? 'HOME_FLOW.SHARES_RETURNED' : 'DEPOSIT_FLOW.WITHDRAWN', amount: f.withdrawnInPeriod, dot: 'bg-rose-500' },
        { key: 'FLOW_CHARGES', label: 'DEPOSIT_FLOW.CHARGES', amount: f.chargesInPeriod, dot: 'bg-amber-500' },
      ].filter((p, i) => i === 0 || Math.abs(p.amount) >= 0.005);
      const moneyIn = r2(f.depositedInPeriod + f.loanProceedsInPeriod + f.interestInPeriod);
      const moneyOut = r2(f.withdrawnInPeriod + f.chargesInPeriod);
      if (Math.abs(f.openingBalance + moneyIn - moneyOut - f.closingBalance) >= 0.01) this.addsUp = false;
      const max = Math.max(moneyIn, moneyOut, 0);
      const pct = (v: number) => (max > 0 && v > 0 ? Math.max(4, Math.round((v / max) * 100)) : 0);
      return {
        key: k, start: f.openingBalance, end: f.closingBalance, moneyIn, moneyOut, net: r2(moneyIn - moneyOut),
        ins, outs, inPct: pct(moneyIn), outPct: pct(moneyOut),
        query: k === 'SHARE' ? { ...this.linkQuery, family: 'SHARE' } : { ...this.linkQuery, family: k },
        endLink: k === 'SHARE' ? ['/figures', 'SHARE_CAPITAL'] : ['/figures', 'DEPOSITS'],
      };
    });
  }

  endQuery(c: FlowCard): Record<string, string> {
    return c.key === 'SHARE' ? this.scopeOnly : { ...this.scopeOnly, family: c.key };
  }

  /** "+₹2,000.00" / "−₹100.00" / "₹0.00". */
  signed(v: number): string {
    if (Math.abs(v) < 0.005) return this.money(0);
    return (v < 0 ? '−' : '+') + this.money(Math.abs(v));
  }

  /** Loan money and fees changed deposits without moving cash. */
  get nonCash(): { loans: number; fees: number } | null {
    const b = this.flow;
    if (!b) return null;
    const loans = b.loanProceedsInPeriod ?? 0;
    const fees = b.chargesInPeriod ?? 0;
    return loans > 0 || fees > 0 ? { loans, fees } : null;
  }

  get loanPct(): { given: number; recovered: number } {
    const g = this.loans?.given ?? 0;
    const r = this.loans?.recovered ?? 0;
    const max = Math.max(g, r, 0);
    const pct = (v: number) => (max > 0 && v > 0 ? Math.max(4, Math.round((v / max) * 100)) : 0);
    return { given: pct(g), recovered: pct(r) };
  }

  trackCard(_: number, c: FlowCard): string { return c.key; }
}
