import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

/** The filters one card stands for. Empty string = not filtered. */
export interface AccountCardFilter { status: string; flag: string; }

export interface AccountCounts {
  all: number; active: number; dormant: number; restricted: number;
  npa: number; closed: number; maturing: number;
}

interface Card { key: keyof AccountCounts; label: string; icon: string; tone: string; filter: AccountCardFilter; }

/**
 * Count cards over an account list (branch Accounts page, head office
 * Accounting page). Clicking a card applies its filter; the parent owns the
 * filters and the fetch.
 */
@Component({
  selector: 'app-account-count-cards',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './account-count-cards.component.html',
})
export class AccountCountCardsComponent {
  @Input() counts: AccountCounts | null = null;
  /** The parent's current filters, to ring the matching card. */
  @Input() current: AccountCardFilter & { search?: string } = { status: '', flag: '' };
  @Output() picked = new EventEmitter<AccountCardFilter>();

  readonly cards: Card[] = [
    { key: 'all', label: 'ACCOUNTS_LIST.COUNTS.ALL', icon: 'pi-wallet',
      tone: 'bg-primary-50 text-primary-600 dark:bg-primary-900/30 dark:text-primary-300', filter: { status: '', flag: '' } },
    { key: 'active', label: 'ACCOUNTS_LIST.COUNTS.ACTIVE', icon: 'pi-check-circle',
      tone: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-300', filter: { status: 'ACTIVE', flag: '' } },
    { key: 'maturing', label: 'ACCOUNTS_LIST.COUNTS.MATURING', icon: 'pi-calendar-clock',
      tone: 'bg-sky-50 text-sky-600 dark:bg-sky-900/30 dark:text-sky-300', filter: { status: '', flag: 'MATURING' } },
    { key: 'dormant', label: 'ACCOUNTS_LIST.COUNTS.DORMANT', icon: 'pi-moon',
      tone: 'bg-amber-50 text-amber-600 dark:bg-amber-900/30 dark:text-amber-300', filter: { status: '', flag: 'DORMANT' } },
    { key: 'restricted', label: 'ACCOUNTS_LIST.COUNTS.RESTRICTED', icon: 'pi-lock',
      tone: 'bg-orange-50 text-orange-600 dark:bg-orange-900/30 dark:text-orange-300', filter: { status: '', flag: 'RESTRICTED' } },
    { key: 'npa', label: 'ACCOUNTS_LIST.COUNTS.NPA', icon: 'pi-exclamation-triangle',
      tone: 'bg-red-50 text-red-600 dark:bg-red-900/30 dark:text-red-300', filter: { status: 'NPA', flag: '' } },
    { key: 'closed', label: 'ACCOUNTS_LIST.COUNTS.CLOSED', icon: 'pi-times-circle',
      tone: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300', filter: { status: 'CLOSED', flag: '' } },
  ];

  isOn(c: Card): boolean {
    const cur = this.current;
    return !cur.search && (cur.status || '') === c.filter.status && (cur.flag || '') === c.filter.flag;
  }
}
