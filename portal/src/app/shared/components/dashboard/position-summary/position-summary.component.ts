import { ChangeDetectionStrategy, Component, Input, OnChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { TooltipModule } from 'primeng/tooltip';
import { formatCurrencyExact } from '../../../utils/format.util';
import { MoneyUpDirective } from '../../../directives/money-up.directive';

/** One of the four product types the platform delivers. */
export type ProductFamilyKey = 'SAVINGS_CURRENT' | 'PIGMY' | 'TERM_DEPOSIT' | 'SHARE' | 'LOAN';

export interface ProductFamilyPosition {
  key: ProductFamilyKey;
  accounts: number;
  balance: number;
  products: { productId: string | null; name: string; type: string | null; count: number; balance: number }[];
}

/** Mirrors DashboardService.positionSummary() on the API. */
export interface PositionSummary {
  asOf: string;
  /** Today's money by product type (newer API; older ones leave it out). */
  families?: ProductFamilyPosition[];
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

/** Look of each product type; literal class lists so Tailwind keeps them. */
export const FAMILY_LOOK: Record<ProductFamilyKey, {
  icon: string; ring: string; iconBox: string; bar: string; glow: string; text: string;
}> = {
  SAVINGS_CURRENT: {
    icon: 'pi-wallet',
    ring: 'hover:border-blue-300 dark:hover:border-blue-700',
    iconBox: 'bg-gradient-to-br from-blue-500 to-blue-600 text-white shadow-blue-500/30',
    bar: 'bg-blue-500', glow: 'from-blue-500/10', text: 'text-blue-700 dark:text-blue-300',
  },
  PIGMY: {
    icon: 'pi-calendar-plus',
    ring: 'hover:border-sky-300 dark:hover:border-sky-700',
    iconBox: 'bg-gradient-to-br from-sky-500 to-sky-600 text-white shadow-sky-500/30',
    bar: 'bg-sky-500', glow: 'from-sky-500/10', text: 'text-sky-700 dark:text-sky-300',
  },
  TERM_DEPOSIT: {
    icon: 'pi-lock',
    ring: 'hover:border-violet-300 dark:hover:border-violet-700',
    iconBox: 'bg-gradient-to-br from-violet-500 to-violet-600 text-white shadow-violet-500/30',
    bar: 'bg-violet-500', glow: 'from-violet-500/10', text: 'text-violet-700 dark:text-violet-300',
  },
  SHARE: {
    icon: 'pi-chart-pie',
    ring: 'hover:border-teal-300 dark:hover:border-teal-700',
    iconBox: 'bg-gradient-to-br from-teal-500 to-teal-600 text-white shadow-teal-500/30',
    bar: 'bg-teal-500', glow: 'from-teal-500/10', text: 'text-teal-700 dark:text-teal-300',
  },
  LOAN: {
    icon: 'pi-money-bill',
    ring: 'hover:border-orange-300 dark:hover:border-orange-700',
    iconBox: 'bg-gradient-to-br from-orange-500 to-orange-600 text-white shadow-orange-500/30',
    bar: 'bg-orange-500', glow: 'from-orange-500/10', text: 'text-orange-700 dark:text-orange-300',
  },
};

interface FamilyCard extends ProductFamilyPosition {
  link: string[];
  query: Record<string, string>;
  top: { name: string; count: number; balance: number; pct: number }[];
  more: number;
}

/**
 * "Where we stand today": one card for each product type the platform
 * delivers (Savings & Current, Fixed / Recurring Deposit, Share, Loan) with
 * the products under it, then the cash figures. Every figure is today's (it
 * does not move with the period buttons), comes from the member accounts and
 * is checked against the general ledger. Used by the branch and bank dashboards.
 */
@Component({
  selector: 'app-position-summary',
  standalone: true,
  imports: [CommonModule, RouterModule, TranslateModule, TooltipModule, MoneyUpDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './position-summary.component.html',
})
export class PositionSummaryComponent implements OnChanges {
  @Input() position: PositionSummary | null = null;
  /** 'BRANCH' or 'BANK' — changes the wording and the cash tiles. */
  @Input() scope: 'BRANCH' | 'BANK' = 'BRANCH';
  @Input() loading = false;
  /** Scope for the breakdown pages (branchId/bankId), passed through as query params. */
  @Input() linkQuery: Record<string, string> = {};

  readonly LOOK = FAMILY_LOOK;
  readonly money = formatCurrencyExact;
  cards: FamilyCard[] = [];

  q(extra: Record<string, string> = {}): Record<string, string> { return { ...this.linkQuery, ...extra }; }

  ngOnChanges(): void {
    const fams = this.position?.families ?? [];
    this.cards = fams.map((f) => {
      const link = f.key === 'LOAN' ? ['/figures', 'LOANS'] : f.key === 'SHARE' ? ['/figures', 'SHARE_CAPITAL'] : ['/figures', 'DEPOSITS'];
      const query = f.key === 'SAVINGS_CURRENT' || f.key === 'PIGMY' || f.key === 'TERM_DEPOSIT' ? this.q({ family: f.key }) : this.q();
      const max = Math.max(1, ...f.products.map((p) => Math.abs(p.balance)));
      const top = f.products.slice(0, 3).map((p) => ({
        name: p.name, count: p.count, balance: p.balance,
        pct: p.balance > 0 ? Math.max(4, Math.round((p.balance / max) * 100)) : 0,
      }));
      return { ...f, link, query, top, more: Math.max(0, f.products.length - top.length) };
    });
  }

  get booksMatch(): boolean {
    const l = this.position?.ledger;
    return !!l && l.depositsMatch && l.loansMatch;
  }

  get overdueCount(): number { return this.position?.loans?.overdue?.count ?? 0; }

  /** Share of the loan book in each age band (on time + the three late bands). */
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

  trackCard(_: number, c: FamilyCard): string { return c.key; }
}
