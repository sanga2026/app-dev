import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { formatCurrencyExact } from '../../../utils/format.util';

/** "Your bill" — the current period, what it costs so far, the due date,
 * unpaid earlier bills, and when reminders and the automatic suspension
 * happen. Fed by GET …/subscription/payment-status, for a bank or a branch. */
@Component({
  selector: 'app-bill-summary-card',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  templateUrl: './bill-summary-card.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BillSummaryCardComponent {
  @Input() status: any = null;
  /** A branch's bill is its plan fee only; messages are on the bank's bill. */
  @Input() showMessages = true;
  @Input() titleKey = 'BANK_DETAIL.SUBSCRIPTION.BILL.TITLE';
  readonly money = formatCurrencyExact;

  /** Card tone: an unpaid onboarding deposit counts like a bill, so the
   * card never says "Paid up" while it is owed. */
  tone(ps: any): 'green' | 'blue' | 'amber' | 'red' {
    if (ps.state === 'OVERDUE' || ps.deposit?.overdue) return 'red';
    if (ps.state === 'DUE_SOON' || ps.state === 'DUE_TODAY' || ps.deposit) return 'amber';
    return ps.outstanding > 0 ? 'blue' : 'green';
  }

  /** The badge text key; the bill's own state wins when it is overdue. */
  stateKey(ps: any): string {
    if (ps.state !== 'OVERDUE' && ps.deposit) {
      return 'BANK_DETAIL.SUBSCRIPTION.BILL.STATE.' + (ps.deposit.overdue ? 'DEPOSIT_OVERDUE' : 'DEPOSIT_DUE');
    }
    return 'BANK_DETAIL.SUBSCRIPTION.BILL.STATE.' + (ps.state === 'UPCOMING' && ps.outstanding > 0 ? 'RAISED' : ps.state);
  }
}
