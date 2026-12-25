import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

/** The filters one card stands for. Empty string = not filtered. */
export interface CustomerCardFilter { status: string; kyc: string; flag: string; }

export interface CustomerCounts { all: number; active: number; inactive: number; kycPending: number; kycRejected: number; blocked: number; }

interface Card { key: keyof CustomerCounts; label: string; icon: string; tone: string; filter: CustomerCardFilter; }

/**
 * Count cards over a customer list (branch page, head office page, a branch's
 * Customers tab). Clicking a card applies its filter; the parent owns the
 * filters and the fetch.
 */
@Component({
  selector: 'app-customer-count-cards',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './customer-count-cards.component.html',
})
export class CustomerCountCardsComponent {
  @Input() counts: CustomerCounts | null = null;
  /** The parent's current filters, to ring the matching card. */
  @Input() current: CustomerCardFilter & { search?: string } = { status: '', kyc: '', flag: '' };
  @Output() picked = new EventEmitter<CustomerCardFilter>();

  readonly cards: Card[] = [
    { key: 'all', label: 'CUSTOMERS_LIST.COUNTS.ALL', icon: 'pi-users',
      tone: 'bg-primary-50 text-primary-600 dark:bg-primary-900/30 dark:text-primary-300', filter: { status: '', kyc: '', flag: '' } },
    { key: 'active', label: 'CUSTOMERS_LIST.COUNTS.ACTIVE', icon: 'pi-check-circle',
      tone: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-300', filter: { status: 'true', kyc: '', flag: '' } },
    { key: 'kycPending', label: 'CUSTOMERS_LIST.COUNTS.KYC_PENDING', icon: 'pi-hourglass',
      tone: 'bg-amber-50 text-amber-600 dark:bg-amber-900/30 dark:text-amber-300', filter: { status: '', kyc: 'PENDING', flag: '' } },
    { key: 'inactive', label: 'CUSTOMERS_LIST.COUNTS.INACTIVE', icon: 'pi-pause-circle',
      tone: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300', filter: { status: 'false', kyc: '', flag: '' } },
    { key: 'blocked', label: 'CUSTOMERS_LIST.COUNTS.BLOCKED', icon: 'pi-ban',
      tone: 'bg-red-50 text-red-600 dark:bg-red-900/30 dark:text-red-300', filter: { status: '', kyc: '', flag: 'BLOCKED' } },
  ];

  isOn(c: Card): boolean {
    const cur = this.current;
    return !cur.search && cur.status === c.filter.status && cur.kyc === c.filter.kyc && (cur.flag || '') === c.filter.flag;
  }
}
