import { Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink, Router, ActivatedRoute } from '@angular/router';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime } from 'rxjs/operators';
import { TranslateModule } from '@ngx-translate/core';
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

@Component({
  selector: 'app-branch-transactions',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, TranslateModule, InfiniteScrollDirective, LoadingSkeletonComponent, DateRangeFilterComponent, RecordCountComponent, ReportDownloadMenuComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
<div class="max-w-[1400px] mx-auto space-y-5 animate-fade-in-up">

  <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
    <div>
      <h1 class="text-xl font-bold text-slate-900 dark:text-white">{{ 'NAV.TRANSACTIONS' | translate }}</h1>
      <p class="text-sm text-slate-400 mt-0.5">{{ 'BRANCH_TRANSACTIONS.SUBTITLE' | translate }}</p>
    </div>
  </div>

  <!-- Filter tabs + search -->
  <div class="card p-4 flex flex-col sm:flex-row gap-3">
    <div class="flex gap-1">
      <button *ngFor="let f of typeFilters" type="button" (click)="setFilter(f)"
              class="px-3 py-1.5 rounded-lg text-xs font-semibold transition-all"
              [class.bg-primary-600]="activeFilter === f" [class.text-white]="activeFilter === f"
              [class.bg-slate-100]="activeFilter !== f" [class.dark:bg-slate-800]="activeFilter !== f"
              [class.text-slate-500]="activeFilter !== f">
        {{ (f === 'ALL' ? 'GLOBAL_LOANS.STATUS_ALL' : (f === 'CREDIT' ? 'BRANCH_TRANSACTIONS.CREDITS' : 'BRANCH_TRANSACTIONS.DEBITS')) | translate }}
      </button>
    </div>
    <div class="relative flex-1">
      <i class="pi pi-search absolute left-3.5 pointer-events-none z-10 top-1/2 -translate-y-1/2 text-slate-400 text-sm"></i>
      <input type="text" [(ngModel)]="searchQuery" (ngModelChange)="onSearch()"
             [placeholder]="'BRANCH_TRANSACTIONS.SEARCH_PLACEHOLDER' | translate"
             style="padding-left: 2.5rem !important" class="w-full pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700
                    bg-slate-50 dark:bg-slate-800 text-sm outline-none focus:border-primary-500 text-slate-900 dark:text-slate-100" />
    </div>
    <app-date-range-filter [dateFrom]="dateFrom" [dateTo]="dateTo" (rangeChange)="onDateRangeChange($event)"></app-date-range-filter>
    <button *ngIf="hasActiveFilters()" type="button" (click)="clearFilters()"
            class="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-500 dark:text-slate-400
                   hover:text-primary-600 dark:hover:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/20 transition-all shrink-0">
      <i class="pi pi-filter-slash text-xs"></i> {{ 'COMMON.ACTIONS.CLEAR_FILTERS' | translate }}
    </button>
    <app-report-download-menu [csvUrl]="exportUrl" [getParams]="buildExportParams" filenamePrefix="branch-transactions"></app-report-download-menu>
  </div>

  <app-loading-skeleton *ngIf="isLoading && transactions.length === 0" [lines]="6"></app-loading-skeleton>

  <div *ngIf="!isLoading && transactions.length === 0" class="card p-12 text-center">
    <i class="pi pi-receipt text-3xl text-slate-300 block mb-3"></i>
    <p class="font-bold text-slate-500">{{ 'GLOBAL_ACCOUNTING.EMPTY_TRANSACTIONS' | translate }}</p>
  </div>

  <div *ngIf="transactions.length > 0" class="card overflow-hidden">
    <div class="flex items-center justify-end px-5 py-2 border-b border-slate-100 dark:border-slate-800">
      <app-record-count [loaded]="transactions.length" [total]="total"></app-record-count>
    </div>
    <table class="w-full data-table">
      <thead>
        <tr>
          <th>{{ 'GLOBAL_ACCOUNTING.TABLE.TXN_ID' | translate }}</th>
          <th>{{ 'GLOBAL_ACCOUNTING.TABLE.DATE_TIME' | translate }}</th>
          <th>{{ 'GLOBAL_ACCOUNTING.TABLE.ACCOUNT' | translate }}</th>
          <th>{{ 'GLOBAL_LOANS.TABLE.CUSTOMER' | translate }}</th>
          <th>{{ 'GLOBAL_ACCOUNTING.TABLE.TYPE' | translate }}</th>
          <th class="text-right">{{ 'GLOBAL_ACCOUNTING.TABLE.AMOUNT' | translate }}</th>
          <th class="text-right">{{ 'BRANCH_TRANSACTIONS.BALANCE_AFTER' | translate }}</th>
        </tr>
      </thead>
      <tbody>
        <tr *ngFor="let t of transactions" [routerLink]="['/branch/accounts', t.accountId]"
            [queryParams]="{ from: '/branch/transactions' }"
            class="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer">
          <td><span class="font-mono text-xs font-bold text-primary-600 dark:text-primary-400 bg-primary-50 dark:bg-primary-900/30 px-2 py-0.5 rounded-lg">{{ t.transactionNumber || '—' }}</span></td>
          <td class="text-sm text-slate-500">{{ t.createdAt | date:'dd MMM yyyy, h:mm a' }}</td>
          <td class="font-mono text-sm text-slate-700 dark:text-slate-300">{{ t.account?.accountNumber }}</td>
          <td>
            <p class="text-sm font-semibold text-slate-700 dark:text-slate-300">{{ t.account?.customer?.firstName }} {{ t.account?.customer?.lastName }}</p>
            <p class="text-[10px] text-slate-400 font-mono">{{ t.account?.customer?.customerNumber }}</p>
          </td>
          <td>
            <span class="badge text-[10px]" [class.badge-green]="t.type === 'CREDIT'" [class.badge-red]="t.type === 'DEBIT'">
              <i class="pi" [class.pi-arrow-up]="t.type === 'CREDIT'" [class.pi-arrow-down]="t.type === 'DEBIT'"></i>
              {{ (t.type === 'CREDIT' ? 'BRANCH_TRANSACTIONS.CREDITS' : 'BRANCH_TRANSACTIONS.DEBITS') | translate }}
            </span>
          </td>
          <td class="text-right font-mono text-sm font-bold" [class.text-emerald-600]="t.type === 'CREDIT'" [class.text-red-600]="t.type === 'DEBIT'">
            {{ t.type === 'CREDIT' ? '+' : '-' }}₹{{ t.amount | number:'1.2-2' }}
          </td>
          <td class="text-right font-mono text-sm text-slate-500">₹{{ t.runningBalanceSnapshot | number:'1.2-2' }}</td>
        </tr>
      </tbody>
    </table>
    <div *ngIf="hasMore" appInfiniteScroll [scrollDisabled]="isLoading" (scrolled)="fetch(true)"
         class="flex justify-center items-center gap-2 px-5 py-4 border-t border-slate-100 dark:border-slate-800 min-h-[52px]">
      <ng-container *ngIf="isLoading">
        <i class="pi pi-spin pi-spinner text-slate-400 text-sm"></i>
        <span class="text-xs text-slate-400">{{ 'COMMON.MISC.LOADING' | translate }}</span>
      </ng-container>
    </div>
  </div>
</div>
  `,
})
export class BranchTransactionsComponent implements OnInit, OnDestroy {
  private authService = inject(AuthService);
  private http        = inject(HttpClient);
  private realtimeService = inject(RealtimeService);
  private globalSettings = inject(GlobalSettingsService);
  private router      = inject(Router);
  private route       = inject(ActivatedRoute);
  readonly cdr        = inject(ChangeDetectorRef);
  private destroy$    = new Subject<void>();
  private searchTimer: any;

  bankId = ''; branchId = '';
  transactions: any[] = []; isLoading = false; hasMore = false; offset = 0; total = 0;
  readonly limit = this.globalSettings.getDefaultPageSize();
  typeFilters = ['ALL', 'CREDIT', 'DEBIT'];
  activeFilter = 'ALL'; searchQuery = '';
  dateFrom: string | null = null;
  dateTo: string | null = null;

  ngOnInit() {
    const p = this.authService.getUserProfile();
    this.bankId = p?.bankId || ''; this.branchId = p?.branchId || '';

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
