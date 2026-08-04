import {
  Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, ActivatedRoute } from '@angular/router';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { AuthService } from '../auth/auth.service';
import { GlobalSettingsService } from '../../core/services/global-settings.service';
import { readListFilters, writeListFilters } from '../../core/utils/list-filter-sync.util';
import { InfiniteScrollDirective } from '../../shared/directives/infinite-scroll.directive';
import { LoadingSkeletonComponent } from '../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { BankFilterComponent } from '../../shared/components/ui/bank-filter/bank-filter.component';
import { BranchFilterComponent } from '../../shared/components/ui/branch-filter/branch-filter.component';
import { DateRangeFilterComponent, DateRange } from '../../shared/components/ui/date-range-filter/date-range-filter.component';
import { formatEnumLabel, toExclusiveDateTo } from '../../shared/utils/format.util';
import { RecordCountComponent } from '../../shared/components/ui/record-count/record-count.component';
import { ReportDownloadMenuComponent } from '../../shared/components/ui/report-download-menu/report-download-menu.component';

type Tab = 'ACCOUNTS' | 'TRANSACTIONS';

/**
 * Cross-bank Accounting view (Accounts + Transactions tabs) — backs the
 * "Accounting" sidebar item for platform (read-only, every bank, filterable
 * to one) and bank (Bank Admin, always their own bank across every branch)
 * viewers. Deliberately no Credit/Debit actions here — posting transactions
 * stays a branch-level operation; this page is oversight/reporting only.
 */
@Component({
  selector: 'app-global-accounting',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, InfiniteScrollDirective, LoadingSkeletonComponent, BankFilterComponent, BranchFilterComponent, DateRangeFilterComponent, RecordCountComponent, ReportDownloadMenuComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
<div class="max-w-[1400px] mx-auto space-y-5 animate-fade-in-up">

  <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
    <div>
      <h1 class="text-xl font-bold text-slate-900 dark:text-white">{{ 'NAV.ACCOUNTING' | translate }}</h1>
      <p class="text-sm text-slate-400 mt-0.5">
        {{ (isPlatformViewer ? 'GLOBAL_ACCOUNTING.SUBTITLE_PLATFORM' : 'GLOBAL_ACCOUNTING.SUBTITLE_BANK') | translate }}
      </p>
    </div>
  </div>

  <!-- Tabs -->
  <div class="flex gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl w-fit">
    <button type="button" (click)="setTab('ACCOUNTS')"
            class="px-4 py-1.5 rounded-lg text-sm font-semibold transition-all"
            [class.bg-white]="tab === 'ACCOUNTS'" [class.dark:bg-slate-700]="tab === 'ACCOUNTS'"
            [class.shadow-sm]="tab === 'ACCOUNTS'" [class.text-slate-900]="tab === 'ACCOUNTS'"
            [class.dark:text-white]="tab === 'ACCOUNTS'" [class.text-slate-500]="tab !== 'ACCOUNTS'">
      {{ 'NAV.ACCOUNTS' | translate }}
    </button>
    <button type="button" (click)="setTab('TRANSACTIONS')"
            class="px-4 py-1.5 rounded-lg text-sm font-semibold transition-all"
            [class.bg-white]="tab === 'TRANSACTIONS'" [class.dark:bg-slate-700]="tab === 'TRANSACTIONS'"
            [class.shadow-sm]="tab === 'TRANSACTIONS'" [class.text-slate-900]="tab === 'TRANSACTIONS'"
            [class.dark:text-white]="tab === 'TRANSACTIONS'" [class.text-slate-500]="tab !== 'TRANSACTIONS'">
      {{ 'NAV.TRANSACTIONS' | translate }}
    </button>
  </div>

  <div class="card p-4 flex flex-col sm:flex-row gap-3 items-center">
    <div class="relative flex-1">
      <i class="pi pi-search absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm pointer-events-none z-10"></i>
      <input type="text" (input)="onSearch($event)" [value]="state.searchQuery"
             [placeholder]="(tab === 'ACCOUNTS' ? 'GLOBAL_ACCOUNTING.SEARCH_ACCOUNTS' : 'GLOBAL_ACCOUNTING.SEARCH_TRANSACTIONS') | translate"
             style="padding-left: 2.5rem !important"
             class="w-full pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700
                    bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm
                    outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 transition-all" />
    </div>
    <app-bank-filter *ngIf="isPlatformViewer" [selectedBankId]="selectedBankId"
                      (selectedBankIdChange)="onBankFilterChange($event)"
                      [placeholder]="'GLOBAL_LOANS.ALL_BANKS' | translate"></app-bank-filter>
    <app-branch-filter [bankId]="branchFilterBankId()" [selectedBranchId]="selectedBranchId"
                        (selectedBranchIdChange)="onBranchFilterChange($event)"
                        placeholder="All Branches"></app-branch-filter>
    <app-date-range-filter *ngIf="tab === 'TRANSACTIONS'" [dateFrom]="dateFrom" [dateTo]="dateTo"
                            (rangeChange)="onDateRangeChange($event)"></app-date-range-filter>
    <!-- Account type — the bank's own CONFIGURED products (account-products
         module), not a hardcoded enum list: two banks can offer completely
         different product line-ups, and this filter should only ever offer
         types that actually exist to pick from. Also what an Account Mix
         chart slice click-through lands on (via the accountType query
         param). Re-fetched whenever the bank filter changes. -->
    <select *ngIf="tab === 'ACCOUNTS' && accountTypeOptions.length > 0" [ngModel]="accountType" (ngModelChange)="onAccountTypeChange($event)"
            class="text-sm px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 outline-none focus:border-primary-500">
      <option value="">All Types</option>
      <option *ngFor="let t of accountTypeOptions" [value]="t">{{ formatEnumLabel(t) }}</option>
    </select>
    <!-- Account status — fixed system enum (unlike accountType, every bank
         shares the identical set of account lifecycle statuses). -->
    <select *ngIf="tab === 'ACCOUNTS'" [ngModel]="accountStatus" (ngModelChange)="onAccountStatusChange($event)"
            class="text-sm px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 outline-none focus:border-primary-500">
      <option value="">All Statuses</option>
      <option *ngFor="let s of accountStatuses" [value]="s">{{ formatEnumLabel(s) }}</option>
    </select>
    <button *ngIf="hasActiveFilters()" type="button" (click)="clearFilters()"
            class="flex items-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold text-slate-500 dark:text-slate-400
                   hover:text-primary-600 dark:hover:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/20 transition-all shrink-0">
      <i class="pi pi-filter-slash text-xs"></i> {{ 'COMMON.ACTIONS.CLEAR_FILTERS' | translate }}
    </button>
    <app-report-download-menu *ngIf="tab === 'TRANSACTIONS'" csvUrl="/transactions/export" [getParams]="buildExportParams" filenamePrefix="transactions"></app-report-download-menu>
  </div>

  <!-- Transaction type — Credit/Debit, same button-row pattern as
       branch-transactions.component.ts / customer-transactions.component.ts. -->
  <div *ngIf="tab === 'TRANSACTIONS'" class="flex items-center gap-1.5 flex-wrap">
    <span class="text-[10px] font-black text-slate-400 uppercase tracking-widest mr-1">Type</span>
    <button *ngFor="let t of txnTypeFilters" type="button" (click)="setTxnTypeFilter(t)"
            class="px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all duration-200"
            [class.bg-primary-600]="txnType === t" [class.text-white]="txnType === t"
            [class.bg-slate-100]="txnType !== t" [class.dark:bg-slate-800]="txnType !== t"
            [class.text-slate-500]="txnType !== t">
      {{ t === '' ? 'All' : (t === 'CREDIT' ? 'Deposits' : 'Withdrawals') }}
    </button>
  </div>

  <app-loading-skeleton *ngIf="state.isLoading && state.data.length === 0" [lines]="6"></app-loading-skeleton>

  <div *ngIf="!state.isLoading && state.data.length === 0" class="card p-12 text-center">
    <i class="pi" [class.pi-wallet]="tab === 'ACCOUNTS'" [class.pi-receipt]="tab === 'TRANSACTIONS'"
       class="text-3xl text-slate-300 block mb-3"></i>
    <p class="font-bold text-slate-500">{{ (tab === 'ACCOUNTS' ? 'GLOBAL_ACCOUNTING.EMPTY_ACCOUNTS' : 'GLOBAL_ACCOUNTING.EMPTY_TRANSACTIONS') | translate }}</p>
  </div>

  <!-- Accounts table -->
  <div *ngIf="!state.isLoading && state.data.length > 0 && tab === 'ACCOUNTS'" class="card overflow-hidden">
    <div class="flex items-center justify-end px-5 py-2 border-b border-slate-100 dark:border-slate-800">
      <app-record-count [loaded]="state.data.length" [total]="state.total"></app-record-count>
    </div>
    <table class="w-full data-table">
      <thead>
        <tr>
          <th>{{ 'GLOBAL_ACCOUNTING.TABLE.ACCOUNT' | translate }}</th>
          <th>{{ 'GLOBAL_LOANS.TABLE.CUSTOMER' | translate }}</th>
          <th *ngIf="isPlatformViewer">{{ 'GLOBAL_LOANS.TABLE.BANK' | translate }}</th>
          <th>{{ 'GLOBAL_LOANS.TABLE.BRANCH' | translate }}</th>
          <th>{{ 'GLOBAL_ACCOUNTING.TABLE.TYPE' | translate }}</th>
          <th class="text-right">{{ 'GLOBAL_ACCOUNTING.TABLE.BALANCE' | translate }}</th>
          <th>{{ 'GLOBAL_LOANS.TABLE.STATUS' | translate }}</th>
        </tr>
      </thead>
      <tbody>
        <tr *ngFor="let acc of state.data" (click)="navigate(acc)"
            class="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer">
          <td>
            <p class="text-sm font-mono font-bold text-slate-900 dark:text-white">{{ acc.accountNumber }}</p>
          </td>
          <td>
            <p class="text-sm font-semibold text-slate-700 dark:text-slate-300">{{ acc.customer?.firstName }} {{ acc.customer?.lastName }}</p>
            <p class="text-[10px] text-slate-400 font-mono">{{ acc.customer?.customerNumber }}</p>
          </td>
          <td *ngIf="isPlatformViewer"><span class="text-xs font-semibold text-slate-700 dark:text-slate-300">{{ acc.bank?.name || '—' }}</span></td>
          <td><span class="text-xs text-slate-500">{{ acc.branch?.name || '—' }}</span></td>
          <td><span class="badge badge-blue text-[10px]">{{ formatEnumLabel(acc.accountType) }}</span></td>
          <td class="text-right">
            <p class="text-sm font-bold font-mono text-slate-900 dark:text-white">₹{{ acc.availableBalance | number:'1.2-2' }}</p>
          </td>
          <td>
            <span class="badge" [class.badge-green]="acc.status === 'ACTIVE'" [class.badge-red]="acc.status !== 'ACTIVE'">
              {{ acc.status === 'ACTIVE' ? ('COMMON.ACTIVE' | translate) : formatEnumLabel(acc.status) }}
            </span>
          </td>
        </tr>
      </tbody>
    </table>
    <div *ngIf="state.hasMore" appInfiniteScroll [scrollDisabled]="state.isLoading" (scrolled)="fetch(true)"
         class="flex justify-center items-center gap-2 px-5 py-4 border-t border-slate-100 dark:border-slate-800 min-h-[52px]">
      <ng-container *ngIf="state.isLoading">
        <i class="pi pi-spin pi-spinner text-slate-400 text-sm"></i>
        <span class="text-xs text-slate-400">{{ 'COMMON.MISC.LOADING' | translate }}</span>
      </ng-container>
    </div>
  </div>

  <!-- Transactions table -->
  <div *ngIf="!state.isLoading && state.data.length > 0 && tab === 'TRANSACTIONS'" class="card overflow-hidden">
    <div class="flex items-center justify-end px-5 py-2 border-b border-slate-100 dark:border-slate-800">
      <app-record-count [loaded]="state.data.length" [total]="state.total"></app-record-count>
    </div>
    <table class="w-full data-table">
      <thead>
        <tr>
          <th>{{ 'GLOBAL_ACCOUNTING.TABLE.TXN_ID' | translate }}</th>
          <th>{{ 'GLOBAL_ACCOUNTING.TABLE.DATE_TIME' | translate }}</th>
          <th>{{ 'GLOBAL_ACCOUNTING.TABLE.ACCOUNT_CUSTOMER' | translate }}</th>
          <th *ngIf="isPlatformViewer">{{ 'GLOBAL_LOANS.TABLE.BANK' | translate }}</th>
          <th>{{ 'GLOBAL_ACCOUNTING.TABLE.TYPE' | translate }}</th>
          <th>{{ 'GLOBAL_ACCOUNTING.TABLE.CHANNEL' | translate }}</th>
          <th class="text-right">{{ 'GLOBAL_ACCOUNTING.TABLE.AMOUNT' | translate }}</th>
        </tr>
      </thead>
      <tbody>
        <tr *ngFor="let t of state.data">
          <td><span class="font-mono text-xs font-bold text-primary-600 dark:text-primary-400 bg-primary-50 dark:bg-primary-900/30 px-2 py-0.5 rounded-lg">{{ t.transactionNumber || '—' }}</span></td>
          <td class="text-sm text-slate-500">{{ t.createdAt | date:'dd MMM yyyy, h:mm a' }}</td>
          <td>
            <p class="text-sm font-mono font-semibold text-slate-700 dark:text-slate-300">{{ t.account?.accountNumber }}</p>
            <p class="text-[10px] text-slate-400">{{ t.account?.customer?.firstName }} {{ t.account?.customer?.lastName }}</p>
          </td>
          <td *ngIf="isPlatformViewer"><span class="text-xs font-semibold text-slate-700 dark:text-slate-300">{{ t.account?.bank?.name || '—' }}</span></td>
          <td>
            <span class="badge text-[10px]" [class.badge-green]="t.type === 'CREDIT'" [class.badge-red]="t.type === 'DEBIT'">
              <i class="pi" [class.pi-arrow-up]="t.type === 'CREDIT'" [class.pi-arrow-down]="t.type === 'DEBIT'"></i>
              {{ formatEnumLabel(t.type) }}
            </span>
          </td>
          <td class="text-xs text-slate-500">{{ formatEnumLabel(t.channel || 'BRANCH') }}</td>
          <td class="text-right font-mono text-sm font-bold" [class.text-emerald-600]="t.type === 'CREDIT'" [class.text-red-600]="t.type === 'DEBIT'">
            {{ t.type === 'CREDIT' ? '+' : '-' }}₹{{ t.amount | number:'1.2-2' }}
          </td>
        </tr>
      </tbody>
    </table>
    <div *ngIf="state.hasMore" appInfiniteScroll [scrollDisabled]="state.isLoading" (scrolled)="fetch(true)"
         class="flex justify-center items-center gap-2 px-5 py-4 border-t border-slate-100 dark:border-slate-800 min-h-[52px]">
      <ng-container *ngIf="state.isLoading">
        <i class="pi pi-spin pi-spinner text-slate-400 text-sm"></i>
        <span class="text-xs text-slate-400">{{ 'COMMON.MISC.LOADING' | translate }}</span>
      </ng-container>
    </div>
  </div>

</div>
  `,
})
export class GlobalAccountingComponent implements OnInit, OnDestroy {
  private authService = inject(AuthService);
  private http = inject(HttpClient);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private globalSettings = inject(GlobalSettingsService);
  readonly cdr = inject(ChangeDetectorRef);
  readonly formatEnumLabel = formatEnumLabel;
  private destroy$ = new Subject<void>();
  private searchSubject = new Subject<string>();

  isPlatformViewer = false;
  myBankId: string | null = null;
  selectedBankId: string | null = null;
  selectedBranchId: string | null = null;
  dateFrom: string | null = null;
  dateTo: string | null = null;
  tab: Tab = 'ACCOUNTS';
  accountType = '';
  /** Distinct accountType values from this bank's actually-configured
   * account products (or, with no bank picked, every bank's products
   * combined) — never a hardcoded enum list, see loadAccountTypeOptions(). */
  accountTypeOptions: string[] = [];
  /** Account lifecycle status — a fixed system enum shared by every bank
   * (unlike accountType), so a static list is correct here. */
  accountStatus = '';
  readonly accountStatuses = ['ACTIVE', 'DORMANT', 'INOPERATIVE', 'FROZEN', 'BLOCKED', 'CLOSED', 'NPA', 'UNDER_LITIGATION'];
  txnType = '';
  readonly txnTypeFilters = ['', 'CREDIT', 'DEBIT'];

  state = { data: [] as any[], limit: this.globalSettings.getDefaultPageSize(), offset: 0, hasMore: true, isLoading: false, searchQuery: '', total: 0 };

  branchFilterBankId(): string | null {
    return this.isPlatformViewer ? this.selectedBankId : this.myBankId;
  }

  ngOnInit() {
    const profile = this.authService.getUserProfile();
    this.isPlatformViewer = !profile?.bankId;
    this.myBankId = profile?.bankId ?? null;

    // Restore filters from the URL — survives a detail-page-and-back trip
    // (BackButtonComponent's Location.back() lands on this exact URL) and a
    // hard refresh (they're literally part of the current URL already).
    const qp = readListFilters(this.route);
    if (qp['search']) this.state.searchQuery = qp['search'];
    if (qp['bankId']) this.selectedBankId = qp['bankId'];
    if (qp['branchId']) this.selectedBranchId = qp['branchId'];
    if (qp['dateFrom']) this.dateFrom = qp['dateFrom'];
    if (qp['dateTo']) this.dateTo = qp['dateTo'];
    if (qp['tab'] === 'ACCOUNTS' || qp['tab'] === 'TRANSACTIONS') this.tab = qp['tab'] as Tab;
    if (qp['accountType']) { this.accountType = qp['accountType']; this.tab = 'ACCOUNTS'; }
    if (qp['accountStatus']) { this.accountStatus = qp['accountStatus']; this.tab = 'ACCOUNTS'; }
    if (qp['txnType']) { this.txnType = qp['txnType']; this.tab = 'TRANSACTIONS'; }
    // Arriving from a dashboard chart click always means "show me
    // transactions" regardless of which tab was last open.
    if (qp['dateFrom'] || qp['dateTo']) this.tab = 'TRANSACTIONS';

    this.searchSubject.pipe(takeUntil(this.destroy$), debounceTime(400), distinctUntilChanged()).subscribe((q) => {
      this.state.searchQuery = q;
      this.persistFilters();
      this.fetch(false);
    });

    this.loadAccountTypeOptions();
    this.fetch(false);
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  /** Distinct accountType values from whatever bank(s) are in scope's
   * actually-configured account products — a bank-scoped viewer (or a
   * platform viewer who's picked one bank) sees only that bank's product
   * line-up; a platform viewer with no bank picked sees every bank's
   * products combined, since /account-products with no bankId already
   * returns exactly that (see AccountProductsGlobalController). */
  private loadAccountTypeOptions() {
    const bankId = this.isPlatformViewer ? this.selectedBankId : this.myBankId;
    const url = bankId ? `/banks/${bankId}/account-products` : '/account-products';
    this.http.get<any>(url)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => {
          const products: any[] = r.data ?? r ?? [];
          this.accountTypeOptions = [...new Set(products.map(p => p.accountType).filter(Boolean))].sort();
          this.cdr.detectChanges();
        },
        error: () => this.cdr.detectChanges(),
      });
  }

  private persistFilters() {
    writeListFilters(this.router, this.route, {
      search: this.state.searchQuery,
      bankId: this.selectedBankId,
      branchId: this.selectedBranchId,
      dateFrom: this.dateFrom,
      dateTo: this.dateTo,
      tab: this.tab,
      accountType: this.accountType,
      accountStatus: this.accountStatus,
      txnType: this.txnType,
    });
  }

  onDateRangeChange(range: DateRange) {
    this.dateFrom = range.dateFrom;
    this.dateTo = range.dateTo;
    this.persistFilters();
    this.fetch(false);
  }

  onAccountTypeChange(v: string) {
    this.accountType = v;
    this.persistFilters();
    this.fetch(false);
  }

  onAccountStatusChange(v: string) {
    this.accountStatus = v;
    this.persistFilters();
    this.fetch(false);
  }

  setTxnTypeFilter(t: string) {
    this.txnType = t;
    this.persistFilters();
    this.fetch(false);
  }

  setTab(t: Tab) {
    if (this.tab === t) return;
    this.tab = t;
    this.persistFilters();
    this.fetch(false);
  }

  onSearch(event: Event) { this.searchSubject.next((event.target as HTMLInputElement).value); }
  onBankFilterChange(bankId: string | null) {
    this.selectedBankId = bankId;
    this.selectedBranchId = null;
    this.accountType = ''; // the previous bank's selected type may not exist for the new one
    this.persistFilters();
    this.loadAccountTypeOptions();
    this.fetch(false);
  }
  onBranchFilterChange(branchId: string | null) { this.selectedBranchId = branchId; this.persistFilters(); this.fetch(false); }

  hasActiveFilters(): boolean {
    return !!this.state.searchQuery || !!this.selectedBankId || !!this.selectedBranchId
      || !!this.dateFrom || !!this.dateTo || !!this.accountType || !!this.accountStatus || !!this.txnType;
  }

  clearFilters() {
    this.state.searchQuery = '';
    this.selectedBankId = null;
    this.selectedBranchId = null;
    this.dateFrom = null;
    this.dateTo = null;
    this.accountType = '';
    this.accountStatus = '';
    this.txnType = '';
    this.persistFilters();
    this.fetch(false);
  }

  fetch(isLoadMore: boolean) {
    if (this.state.isLoading || (isLoadMore && !this.state.hasMore)) return;

    if (!isLoadMore) {
      this.state.offset = 0;
      this.state.data = [];
      this.state.hasMore = true;
    }

    this.state.isLoading = true;
    this.cdr.markForCheck();

    let params = new HttpParams().set('limit', this.state.limit.toString()).set('offset', this.state.offset.toString());
    if (this.state.searchQuery) params = params.set('search', this.state.searchQuery);
    if (this.selectedBankId) params = params.set('bankId', this.selectedBankId);
    if (this.selectedBranchId) params = params.set('branchId', this.selectedBranchId);
    if (this.tab === 'TRANSACTIONS') {
      if (this.dateFrom) params = params.set('dateFrom', this.dateFrom + 'T00:00:00');
      if (this.dateTo)   params = params.set('dateTo', toExclusiveDateTo(this.dateTo));
      if (this.txnType)  params = params.set('type', this.txnType);
    } else {
      if (this.accountType)   params = params.set('accountType', this.accountType);
      if (this.accountStatus) params = params.set('status', this.accountStatus);
    }

    const path = this.tab === 'ACCOUNTS' ? '/accounts' : '/transactions';

    this.http.get<any>(path, { params })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.state.isLoading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          const data = r.data ?? r ?? [];
          this.state.data = [...this.state.data, ...data];
          this.state.offset += data.length;
          this.state.total = r.total ?? this.state.data.length;
          this.state.hasMore = data.length === this.state.limit && this.state.offset < (r.total ?? 0);
          this.cdr.detectChanges();
        },
        error: () => this.cdr.detectChanges(),
      });
  }

  buildExportParams = (): HttpParams => {
    let params = new HttpParams();
    if (this.state.searchQuery) params = params.set('search', this.state.searchQuery);
    if (this.selectedBankId) params = params.set('bankId', this.selectedBankId);
    if (this.selectedBranchId) params = params.set('branchId', this.selectedBranchId);
    if (this.dateFrom) params = params.set('dateFrom', this.dateFrom + 'T00:00:00');
    if (this.dateTo)   params = params.set('dateTo', toExclusiveDateTo(this.dateTo));
    if (this.txnType)  params = params.set('type', this.txnType);
    return params;
  };

  navigate(acc: any) {
    // The target route lives under /banks/... for routing reasons only
    // (shared AccountDetailComponent) — without `from`, the sidebar would
    // jump to "Banks" instead of staying on "Accounting".
    this.router.navigate(['/banks', acc.bankId, 'branches', acc.branchId, 'accounts', acc.id], { queryParams: { from: '/accounting' } });
  }
}
