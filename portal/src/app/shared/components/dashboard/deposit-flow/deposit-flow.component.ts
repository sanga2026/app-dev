import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { RouterModule } from '@angular/router';
import { formatCurrencyExact } from '../../../utils/format.util';

/** Mirrors the API's balanceSummary (DashboardService.balanceSummary()). */
export interface DepositFlow {
  openingBalance: number;
  closingBalance: number;
  creditInPeriod: number;
  loanProceedsInPeriod?: number;
  interestInPeriod?: number;
  debitInPeriod: number;
  netChange: number;
}

/**
 * Members' deposits over the selected period, as five tiles that visibly
 * add up: start + paid in + interest credited − taken out = end. Deposit
 * accounts only — loans and share capital live in the position summary.
 */
@Component({
  selector: 'app-deposit-flow',
  standalone: true,
  imports: [CommonModule, TranslateModule, RouterModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './deposit-flow.component.html',
})
export class DepositFlowComponent {
  @Input() flow: DepositFlow | null = null;
  /** Shown in the equation line, e.g. "1M" or "custom range". */
  @Input() periodLabel = '';
  /** period/from/to + scope, passed to the breakdown pages. */
  @Input() linkQuery: Record<string, string> = {};
  readonly money = formatCurrencyExact;
  abs(n: number): number { return Math.abs(n); }

  /** linkQuery without the period — "deposits now" is today's figure. */
  get scopeOnly(): Record<string, string> {
    const { period, from, to, ...rest } = this.linkQuery;
    return rest;
  }
}
