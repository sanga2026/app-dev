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
}
