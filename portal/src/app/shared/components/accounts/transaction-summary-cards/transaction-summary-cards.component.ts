import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

/** The filters one card stands for. Empty string = not filtered. */
export interface TxnCardFilter { type: string; flag: string; }

export interface TxnSummary {
  all: number;
  deposits: { count: number; amount: number };
  withdrawals: { count: number; amount: number };
  net: number;
  reversed: number;
}

/**
 * Totals over a transaction list for the filters in force (period, channel,
 * account type, search): deposits, withdrawals, net and reversals. Clicking
 * a card narrows the list to it. Reversed entries are left out of the
 * deposit and withdrawal totals so a corrected mistake doesn't count twice.
 */
@Component({
  selector: 'app-transaction-summary-cards',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './transaction-summary-cards.component.html',
})
export class TransactionSummaryCardsComponent {
  @Input() summary: TxnSummary | null = null;
  @Input() current: TxnCardFilter & { search?: string } = { type: '', flag: '' };
  @Output() picked = new EventEmitter<TxnCardFilter>();

  isOn(type: string, flag: string): boolean {
    const cur = this.current;
    return (cur.type || '') === type && (cur.flag || '') === flag;
  }
}
