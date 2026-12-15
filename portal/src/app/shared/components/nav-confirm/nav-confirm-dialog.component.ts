import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { NavConfirmService } from '../../../core/services/nav-confirm.service';
import { ModalShellComponent } from '../ui/modal-shell/modal-shell.component';
import { ButtonComponent } from '../ui/button/button.component';

/** Path prefix → the page's name, most specific first. */
const DESTINATIONS: Array<[RegExp, string]> = [
  [/^\/figures\//, 'FIGURES'],
  [/^\/branch\/transactions/, 'TRANSACTIONS'],
  [/^\/accounting/, 'ACCOUNTING'],
  [/^\/branch\/customers\/[^/]+/, 'CUSTOMER'],
  [/^\/branch\/customers/, 'CUSTOMERS'],
  [/^\/customers/, 'CUSTOMERS'],
  [/^\/branch\/accounts\/[^/]+/, 'ACCOUNT'],
  [/^\/branch\/accounts/, 'ACCOUNTS'],
  [/^\/my-tasks/, 'MY_TASKS'],
  [/^\/branch\/loans/, 'BRANCH_LOANS'],
  [/^\/loans\/[^/]+/, 'LOAN_APP'],
  [/^\/tickets\/[^/]+/, 'TICKET'],
  [/^\/tickets/, 'TICKETS'],
  [/^\/loans/, 'LOANS'],
  [/^\/ledger/, 'LEDGER'],
  [/^\/banks\/[^/]+\/branches\/[^/]+/, 'BRANCH'],
  [/^\/banks\//, 'BANK'],
  [/^\/billing-overview/, 'BILLING'],
  [/^\/system-logs/, 'SYSTEM_LOGS'],
  [/^\/system-jobs/, 'SYSTEM_JOBS'],
];

/** Query parameters worth saying out loud, in the order they read best. */
const FILTER_KEYS = ['period', 'from', 'to', 'dateFrom', 'dateTo', 'type', 'accountType', 'status', 'kycStatus', 'bucket', 'tab'];

/**
 * The question asked before a dashboard click leaves the page: what was
 * clicked, which page it opens, and with which filters — so the person can
 * tell at a glance whether it is the page they meant.
 */
@Component({
  selector: 'app-nav-confirm-dialog',
  standalone: true,
  imports: [CommonModule, TranslateModule, ModalShellComponent, ButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './nav-confirm-dialog.component.html',
})
export class NavConfirmDialogComponent {
  private svc = inject(NavConfirmService);
  private router = inject(Router);
  private translate = inject(TranslateService);

  readonly req = this.svc.pending;

  readonly view = computed(() => {
    const r = this.req();
    if (!r) return null;
    const tree = this.router.parseUrl(r.url);
    const path = '/' + (tree.root.children['primary']?.segments.map((s) => s.path).join('/') ?? '');
    const dest = DESTINATIONS.find(([re]) => re.test(path))?.[1] ?? 'OTHER';
    const q = tree.queryParams;
    const filters: string[] = [];
    const from = q['from'] ?? q['dateFrom'];
    const to = q['to'] ?? q['dateTo'];
    if (from && to) filters.push(this.translate.instant('NAV_CONFIRM.F.RANGE', { from: this.day(from), to: this.day(to) }));
    else if (q['period']) filters.push(this.translate.instant('NAV_CONFIRM.F.PERIOD', { period: q['period'] }));
    for (const k of FILTER_KEYS) {
      if (['period', 'from', 'to', 'dateFrom', 'dateTo', 'tab'].includes(k) || !q[k]) continue;
      filters.push(`${this.translate.instant('NAV_CONFIRM.F.' + k.toUpperCase())}: ${this.pretty(String(q[k]))}`);
    }
    if (dest === 'FIGURES') {
      const key = path.split('/')[2] ?? '';
      const title = this.translate.instant('BREAKDOWN.TITLE.' + key, { type: q['type'] ? this.pretty(q['type']) : '' });
      if (title && !title.startsWith('BREAKDOWN.')) filters.unshift(title);
    }
    return { label: r.label, dest, filters };
  });

  private day(d: string): string {
    const x = new Date(String(d).slice(0, 10) + 'T00:00:00');
    return isNaN(x.getTime()) ? d : x.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  private pretty(v: string): string {
    const t = this.translate.instant('DROPDOWN_VALUES.ACCOUNT_TYPES.' + v);
    if (t && !t.startsWith('DROPDOWN_VALUES.')) return t;
    return v.toLowerCase().split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  }

  answer(ok: boolean) { this.req()?.resolve(ok); }
}
