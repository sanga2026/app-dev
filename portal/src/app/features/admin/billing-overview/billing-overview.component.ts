import { Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { MessageService } from 'primeng/api';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { PlatformBillingOverview, PlatformBankBillingRow } from '../../../shared/models/bank.model';
import { formatCurrencyExact } from '../../../shared/utils/format.util';
import { BILLING_CYCLE_OPTIONS } from '../../../shared/constants/billing-cycle-options.constant';
import { RecordCountComponent } from '../../../shared/components/ui/record-count/record-count.component';
import { InfiniteScrollDirective } from '../../../shared/directives/infinite-scroll.directive';
import { GlobalSettingsService } from '../../../core/services/global-settings.service';
import { BranchPlansOverviewComponent } from '../../../shared/components/billing/branch-plans-overview/branch-plans-overview.component';

/**
 * PLATFORM BILLING OVERVIEW — platform-wide rollup across every bank.
 *
 * Platform-Owner/Support only (both the `banks` permission-matrix resource AND
 * an explicit backend isPlatformUser() check — see
 * BanksController.getPlatformBillingOverview()). A tenant's own Bank Admin
 * already sees their own bank's full detail via the Subscription tab
 * (bank-subscription.component.ts) — this page exists purely so a platform
 * owner can see every bank's figures in one place instead of opening banks
 * one at a time, then click through to any row for that bank's full detail.
 *
 * The KPI cards (Total Banks, Charged So Far, etc.) are always computed
 * platform-wide by the backend regardless of search/pagination — only the
 * per-bank TABLE below them is paginated + searched server-side, same
 * convention as every other list page in the app (getDefaultPageSize() +
 * infinite scroll, not a client-side fetch-everything-then-filter).
 */
@Component({
  selector: 'app-billing-overview',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, RecordCountComponent, InfiniteScrollDirective, BranchPlansOverviewComponent],
  templateUrl: './billing-overview.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BillingOverviewComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private router = inject(Router);
  private cdr = inject(ChangeDetectorRef);
  private messageService = inject(MessageService);
  private translate = inject(TranslateService);
  private globalSettings = inject(GlobalSettingsService);

  private destroy$ = new Subject<void>();
  private searchSubject = new Subject<string>();

  public isLoading = false;
  public isLoadingMore = false;
  public overview: PlatformBillingOverview | null = null;
  public banks: PlatformBankBillingRow[] = [];
  /** Bank whose branches are shown under its row. */
  public openBank: string | null = null;

  toggleBranches(bankId: string, ev: Event) {
    ev.stopPropagation();
    this.openBank = this.openBank === bankId ? null : bankId;
    this.cdr.markForCheck();
  }

  /** Bar length for one payment method, against the biggest. */
  modeShare(total: number): number {
    const max = Math.max(0, ...(this.overview?.byMethod ?? []).map((m) => m.total));
    return max > 0 ? Math.max(2, Math.round((total / max) * 100)) : 0;
  }
  public readonly formatCurrency = formatCurrencyExact;

  public searchQuery = '';
  private readonly limit = this.globalSettings.getDefaultPageSize();
  private offset = 0;
  public get hasMore(): boolean {
    return !!this.overview && this.banks.length < this.overview.filteredTotal;
  }

  ngOnInit() {
    this.fetchOverview();
    this.searchSubject.pipe(debounceTime(300), distinctUntilChanged(), takeUntil(this.destroy$))
      .subscribe(() => this.fetchOverview());
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  onSearchChange() {
    this.searchSubject.next(this.searchQuery);
  }

  clearSearch() {
    this.searchQuery = '';
    this.fetchOverview();
  }

  fetchOverview(loadMore = false) {
    if (loadMore) { this.isLoadingMore = true; } else { this.isLoading = true; this.offset = 0; }
    let params = new HttpParams().set('limit', this.limit).set('offset', loadMore ? this.offset : 0);
    if (this.searchQuery.trim()) params = params.set('search', this.searchQuery.trim());

    this.http.get<any>('/banks/billing-overview', { params })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoading = false; this.isLoadingMore = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => {
          const data: PlatformBillingOverview = res.data ?? res;
          this.overview = data;
          this.banks = loadMore ? [...this.banks, ...data.banks] : data.banks;
          this.offset = this.banks.length;
        },
        error: (err) => {
          if (!loadMore) { this.overview = null; this.banks = []; }
          this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('BILLING_OVERVIEW.LOAD_FAILED') });
        },
      });
  }

  loadMore() {
    if (this.isLoadingMore || !this.hasMore) return;
    this.fetchOverview(true);
  }

  public goToBank(row: PlatformBankBillingRow) {
    // Without `from`, the sidebar jumps to "Banks" — this list lives under
    // its own "Billing Overview" nav item, so keep that highlighted instead
    // (see LayoutComponent.isItemActive()'s `from` handling).
    this.router.navigate(['/banks', row.bankId], { queryParams: { tab: 'subscription', from: '/billing-overview' } });
  }

  public planBadgeClass(code: string | null): string {
    switch (code) {
      case 'SILVER': return 'badge-gray';
      case 'GOLD': return 'badge-amber';
      case 'PLATINUM': return 'badge-purple';
      default: return 'badge-blue';
    }
  }

  /** Same DROPDOWN_VALUES.BILLING_CYCLES dictionary the onboarding wizard's
   * cycle picker uses — was a bare `| titlecase` on the raw MONTHLY/
   * QUARTERLY/ANNUAL enum, which isn't localized. */
  public billingCycleLabel(code: string | null): string {
    if (!code) return '';
    const opt = BILLING_CYCLE_OPTIONS.find((c) => c.value === code);
    return opt ? this.translate.instant(opt.label) : code;
  }
}
