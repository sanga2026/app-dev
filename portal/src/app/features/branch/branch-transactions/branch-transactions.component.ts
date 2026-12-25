import { Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy, Input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, ActivatedRoute } from '@angular/router';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime } from 'rxjs/operators';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { AuthService } from '../../auth/auth.service';
import { RealtimeService } from '../../../core/services/realtime.service';
import { GlobalSettingsService } from '../../../core/services/global-settings.service';
import { readListFilters, writeListFilters } from '../../../core/utils/list-filter-sync.util';
import { InfiniteScrollDirective } from '../../../shared/directives/infinite-scroll.directive';
import { LoadingSkeletonComponent } from '../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { DateRangeFilterComponent, DateRange } from '../../../shared/components/ui/date-range-filter/date-range-filter.component';
import { toExclusiveDateTo } from '../../../shared/utils/format.util';
import { RecordCountComponent } from '../../../shared/components/ui/record-count/record-count.component';
import { ReportDownloadMenuComponent } from '../../../shared/components/ui/report-download-menu/report-download-menu.component';
import { SearchSelectComponent, SearchSelectOption } from '../../../shared/components/ui/search-select/search-select.component';
import { ModalShellComponent } from '../../../shared/components/ui/modal-shell/modal-shell.component';
import { CopyButtonComponent } from '../../../shared/components/ui/copy-button/copy-button.component';

@Component({
  selector: 'app-branch-transactions',
  standalone: true,
  imports: [ModalShellComponent, CopyButtonComponent, CommonModule, FormsModule, TranslateModule, InfiniteScrollDirective, LoadingSkeletonComponent, DateRangeFilterComponent, RecordCountComponent, ReportDownloadMenuComponent, SearchSelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './branch-transactions.component.html',
})
export class BranchTransactionsComponent implements OnInit, OnDestroy {
  private authService = inject(AuthService);
  private http        = inject(HttpClient);
  private realtimeService = inject(RealtimeService);
  private globalSettings = inject(GlobalSettingsService);
  private router      = inject(Router);
  private route       = inject(ActivatedRoute);
  private translate   = inject(TranslateService);
  readonly cdr        = inject(ChangeDetectorRef);
  private destroy$    = new Subject<void>();
  private searchTimer: any;

  bankId = ''; branchId = '';
  /** Set when head office opens one branch (Branch → Transactions tab). */
  @Input() lockedBankId: string | null = null;
  @Input() lockedBranchId: string | null = null;

  /** The transaction whose details window is open (from the clicked row). */
  selectedTxn: any = null;
  openTxn(t: any) { this.selectedTxn = t; this.cdr.markForCheck(); }
  closeTxn() { this.selectedTxn = null; this.cdr.markForCheck(); }
  openTxnAccount() {
    const t = this.selectedTxn; if (!t) return;
    this.selectedTxn = null;
    if (this.lockedBranchId) { this.router.navigate(['/banks', this.bankId, 'branches', this.branchId, 'accounts', t.accountId]); return; }
    this.router.navigate(['/branch/accounts', t.accountId], { queryParams: { from: '/branch/transactions' } });
  }
  openTxnCustomer() {
    const c = this.selectedTxn?.account?.customer; if (!c?.id) return;
    this.selectedTxn = null;
    if (this.lockedBranchId) { this.router.navigate(['/banks', this.bankId, 'branches', this.branchId, 'customers', c.id]); return; }
    this.router.navigate(['/branch/customers', c.id], { queryParams: { from: '/branch/transactions' } });
  }
  channelLabel(c: string | null | undefined): string {
    if (!c) return '—';
    const k = 'DROPDOWN_VALUES.TXN_CHANNELS.' + c;
    const v = this.translate.instant(k);
    return v === k ? c : v;
  }
  transactions: any[] = []; isLoading = false; hasMore = false; offset = 0; total = 0;
  readonly limit = this.globalSettings.getDefaultPageSize();
  typeFilters = ['ALL', 'CREDIT', 'DEBIT'];
  activeFilter = 'ALL'; searchQuery = '';

  get typeSelectOptions(): SearchSelectOption[] {
    return this.typeFilters.map((f) => ({
      value: f,
      label: this.translate.instant(f === 'ALL' ? 'GLOBAL_LOANS.STATUS_ALL' : (f === 'CREDIT' ? 'BRANCH_TRANSACTIONS.CREDITS' : 'BRANCH_TRANSACTIONS.DEBITS')),
    }));
  }
  dateFrom: string | null = null;
  dateTo: string | null = null;

  ngOnInit() {
    const p = this.authService.getUserProfile();
    this.bankId = this.lockedBankId || p?.bankId || ''; this.branchId = this.lockedBranchId || p?.branchId || '';

    // Restore filters from the URL — survives a detail-page-and-back trip
    // (BackButtonComponent's Location.back() lands on this exact URL) and a
    // hard refresh (they're literally part of the current URL already).
    const qp = readListFilters(this.route);
    if (qp['search']) this.searchQuery = qp['search'];
    if (qp['type']) this.activeFilter = qp['type'];
    if (qp['dateFrom']) this.dateFrom = qp['dateFrom'];
    if (qp['dateTo']) this.dateTo = qp['dateTo'];

    this.fetch();

    // Live: a transaction posted anywhere at this branch (e.g. from the
    // Account Detail page, or another teller) appears here immediately.
    this.realtimeService.onResource('transactions')
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe(() => this.fetch());
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  private persistFilters() {
    writeListFilters(this.router, this.route, {
      search: this.searchQuery,
      type: this.activeFilter === 'ALL' ? null : this.activeFilter,
      dateFrom: this.dateFrom,
      dateTo: this.dateTo,
    });
  }

  setFilter(f: string) { this.activeFilter = f; this.persistFilters(); this.fetch(); }

  onDateRangeChange(range: DateRange) {
    this.dateFrom = range.dateFrom;
    this.dateTo = range.dateTo;
    this.persistFilters();
    this.fetch();
  }

  onSearch() {
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => { this.persistFilters(); this.fetch(); }, 300);
  }

  hasActiveFilters(): boolean {
    return !!this.searchQuery || this.activeFilter !== 'ALL' || !!this.dateFrom || !!this.dateTo;
  }

  clearFilters() {
    this.searchQuery = '';
    this.activeFilter = 'ALL';
    this.dateFrom = null;
    this.dateTo = null;
    this.persistFilters();
    this.fetch();
  }

  get exportUrl(): string {
    return `/banks/${this.bankId}/branches/${this.branchId}/transactions/export`;
  }

  // Arrow-function class property (not a method) so `this` stays bound when
  // ReportDownloadMenuComponent calls it as a plain function reference.
  buildExportParams = (): HttpParams => {
    let params = new HttpParams();
    if (this.searchQuery) params = params.set('search', this.searchQuery);
    if (this.activeFilter !== 'ALL') params = params.set('type', this.activeFilter);
    if (this.dateFrom) params = params.set('dateFrom', this.dateFrom + 'T00:00:00');
    if (this.dateTo)   params = params.set('dateTo', toExclusiveDateTo(this.dateTo));
    return params;
  };

  fetch(loadMore = false) {
    this.isLoading = true;
    const offset = loadMore ? this.offset : 0;
    let params = new HttpParams().set('limit', this.limit).set('offset', offset);
    if (this.searchQuery) params = params.set('search', this.searchQuery);
    if (this.activeFilter !== 'ALL') params = params.set('type', this.activeFilter);
    if (this.dateFrom) params = params.set('dateFrom', this.dateFrom + 'T00:00:00');
    if (this.dateTo)   params = params.set('dateTo', toExclusiveDateTo(this.dateTo));

    this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}/transactions`, { params })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          const data = r.data ?? r ?? [];
          this.transactions = loadMore ? [...this.transactions, ...data] : data;
          this.offset  = this.transactions.length;
          this.total   = r.total ?? this.transactions.length;
          this.hasMore = this.transactions.length < (r.total ?? 0);
          this.cdr.detectChanges();
        },
      });
  }
}
