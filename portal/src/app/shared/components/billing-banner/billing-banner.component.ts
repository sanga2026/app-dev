import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { NavigationEnd, Router, RouterModule } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { Subject, filter, takeUntil } from 'rxjs';
import { AuthService } from '../../../features/auth/auth.service';
import { formatCurrencyExact } from '../../utils/format.util';

interface BillingAlert {
  branchId: string;
  name: string;
  branchCode: string;
  state: 'SUSPENDED' | 'OVERDUE' | 'OWES' | 'DEPOSIT_DUE' | 'PAID_UP' | 'NO_PLAN';
  owed: number;
  payBy: string | null;
  suspendedAt: string | null;
}

/**
 * Billing notice on every screen (docs/plans.md):
 *  red     the branch is stopped for an unpaid bill; only viewing and paying work
 *  orange  the pay-by date has passed (it stops on the next daily check)
 *  amber   a bill is due within 7 days (branch staff only)
 * Branch staff see their own branch; head office sees every branch that is
 * stopped or overdue. Re-checked on each page change (at most once a minute).
 */
@Component({
  selector: 'app-billing-banner',
  standalone: true,
  imports: [CommonModule, RouterModule, TranslateModule],
  templateUrl: './billing-banner.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BillingBannerComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private auth = inject(AuthService);
  private router = inject(Router);
  private cdr = inject(ChangeDetectorRef);
  private destroy$ = new Subject<void>();
  private lastCheck = 0;

  readonly money = formatCurrencyExact;
  alerts: BillingAlert[] = [];
  bankId: string | null = null;
  isBranchUser = false;

  ngOnInit() {
    this.check(true);
    this.router.events.pipe(filter((e) => e instanceof NavigationEnd), takeUntil(this.destroy$)).subscribe(() => this.check());
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  private check(force = false) {
    const u: any = this.auth.getUserProfile();
    this.bankId = u?.bankId ?? null;
    this.isBranchUser = !!u?.branchId;
    if (!this.bankId) { this.alerts = []; this.cdr.markForCheck(); return; }
    if (!force && Date.now() - this.lastCheck < 60_000) return;
    this.lastCheck = Date.now();
    this.http.get<any>(`/banks/${this.bankId}/branches/billing/alert`).pipe(takeUntil(this.destroy$)).subscribe({
      next: (r) => { this.alerts = r?.data ?? []; this.cdr.markForCheck(); },
      error: () => { this.alerts = []; this.cdr.markForCheck(); },
    });
  }

  /** The most urgent notice decides the colour. */
  get level(): 'SUSPENDED' | 'OVERDUE' | 'SOON' | null {
    if (!this.alerts.length) return null;
    if (this.alerts.some((a) => a.state === 'SUSPENDED')) return 'SUSPENDED';
    if (this.alerts.some((a) => a.state === 'OVERDUE')) return 'OVERDUE';
    return 'SOON';
  }
  get first(): BillingAlert | null { return this.alerts[0] ?? null; }
  count(state: string) { return this.alerts.filter((a) => a.state === state).length; }

  /** Where to pay: branch staff → their branch's Billing; head office → that branch (or the list). */
  get payLink(): any[] {
    if (this.isBranchUser) return ['/branch/subscription'];
    return this.alerts.length === 1 ? ['/banks', this.bankId, 'branches', this.alerts[0].branchId] : ['/bank/subscription'];
  }
  get payParams(): any { return !this.isBranchUser && this.alerts.length === 1 ? { tab: 'subscription' } : null; }
}
