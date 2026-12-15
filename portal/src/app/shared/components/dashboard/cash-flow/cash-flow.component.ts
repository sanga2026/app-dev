import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { formatCurrencyExact } from '../../../utils/format.util';

export interface CashFlowLine { opening: number; received: number; paidOut: number; closing: number; entries?: number }

/** Mirrors the API's cashFlow (DashboardService.cashFlowSummary()). */
export interface CashFlow {
  from: string;
  to: string;
  cash: CashFlowLine;
  banks: CashFlowLine;
  total: CashFlowLine;
}

/**
 * Opening and closing balance of the society's own money for the selected
 * period — cash in the drawer and money held at other banks — set out so it
 * visibly adds up: opening + received − paid out = closing. The closing
 * figures are the same as the "Cash in hand" and "Balance at banks" tiles.
 */
@Component({
  selector: 'app-cash-flow',
  standalone: true,
  imports: [CommonModule, RouterModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './cash-flow.component.html',
})
export class CashFlowComponent {
  @Input() flow: CashFlow | null = null;
  /** Scope (bankId/branchId) for the figure pages a row opens. */
  @Input() linkQuery: Record<string, string> = {};
  readonly money = formatCurrencyExact;

  /** The figure pages show the whole history with a running balance, so only the scope is passed. */
  get scopeOnly(): Record<string, string> {
    const { period, from, to, ...rest } = this.linkQuery;
    return rest;
  }

  /** Does this line add up to the paisa? (It always should — shown, not assumed.) */
  adds(l: CashFlowLine): boolean {
    return Math.abs(l.opening + l.received - l.paidOut - l.closing) < 0.005;
  }
}
