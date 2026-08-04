import { Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink, Router, ActivatedRoute } from '@angular/router';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime } from 'rxjs/operators';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { AuthService } from '../../auth/auth.service';
import { RealtimeService } from '../../../core/services/realtime.service';
import { GlobalSettingsService } from '../../../core/services/global-settings.service';
import { readListFilters, writeListFilters } from '../../../core/utils/list-filter-sync.util';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { InfiniteScrollDirective } from '../../../shared/directives/infinite-scroll.directive';
import { LoadingSkeletonComponent } from '../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { QuickTransactionModalComponent, TxnType } from '../quick-actions/quick-transaction-modal.component';
import { CustomerSearchModalComponent } from '../quick-actions/customer-search-modal.component';
import { formatEnumLabel } from '../../../shared/utils/format.util';
import { RecordCountComponent } from '../../../shared/components/ui/record-count/record-count.component';

@Component({
  selector: 'app-branch-accounts',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, TranslateModule, HasPermissionDirective, InfiniteScrollDirective, LoadingSkeletonComponent, QuickTransactionModalComponent, CustomerSearchModalComponent, RecordCountComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
<div class="max-w-[1400px] mx-auto space-y-5 animate-fade-in-up">

  <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
    <div>
      <h1 class="text-xl font-bold text-slate-900 dark:text-white">{{ 'NAV.ACCOUNTS' | translate }}</h1>
      <p class="text-sm text-slate-400 mt-0.5">{{ 'BRANCH_ACCOUNTS.SUBTITLE' | translate }}</p>
    </div>
    <ng-container *appHasPermission="['accounting', 'create']">
      <button type="button" (click)="showCustomerSearch = true" class="btn-primary px-4 py-2 text-sm gap-2 shrink-0">
        <i class="pi pi-plus text-xs"></i> {{ 'BRANCH_DASHBOARD.ACTIONS.OPEN_ACCOUNT' | translate }}
      </button>
    </ng-container>
  </div>

  <!-- Filter tabs + search -->
  <div class="card p-4 flex flex-col sm:flex-row gap-3">
    <!-- Account type — this branch's bank's actually-CONFIGURED products
         (account-products module), not a hardcoded enum list: two banks can
         offer completely different product line-ups. See loadTypeOptions(). -->
    <div class="flex gap-1 flex-wrap">
      <button type="button" (click)="setFilter('ALL')"
              class="px-3 py-1.5 rounded-lg text-xs font-semibold transition-all"
              [class.bg-primary-600]="activeFilter === 'ALL'" [class.text-white]="activeFilter === 'ALL'"
              [class.bg-slate-100]="activeFilter !== 'ALL'" [class.dark:bg-slate-800]="activeFilter !== 'ALL'"
              [class.text-slate-500]="activeFilter !== 'ALL'">
        {{ 'GLOBAL_LOANS.STATUS_ALL' | translate }}
      </button>
      <button *ngFor="let f of typeOptions" type="button" (click)="setFilter(f)"
              class="px-3 py-1.5 rounded-lg text-xs font-semibold transition-all"
              [class.bg-primary-600]="activeFilter === f" [class.text-white]="activeFilter === f"
              [class.bg-slate-100]="activeFilter !== f" [class.dark:bg-slate-800]="activeFilter !== f"
              [class.text-slate-500]="activeFilter !== f">
        {{ formatEnumLabel(f) }}
      </button>
    </div>
    <div class="relative flex-1">
      <i class="pi pi-search absolute left-3.5 pointer-events-none z-10 top-1/2 -translate-y-1/2 text-slate-400 text-sm"></i>
      <input type="text" [(ngModel)]="searchQuery" (ngModelChange)="onSearch()"
             [placeholder]="'GLOBAL_ACCOUNTING.SEARCH_ACCOUNTS' | translate"
             style="padding-left: 2.5rem !important" class="w-full pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700
                    bg-slate-50 dark:bg-slate-800 text-sm outline-none focus:border-primary-500 text-slate-900 dark:text-slate-100" />
    </div>
    <button *ngIf="hasActiveFilters()" type="button" (click)="clearFilters()"
            class="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-500 dark:text-slate-400
                   hover:text-primary-600 dark:hover:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/20 transition-all shrink-0">
      <i class="pi pi-filter-slash text-xs"></i> {{ 'COMMON.ACTIONS.CLEAR_FILTERS' | translate }}
    </button>
  </div>

  <!-- Account status — a fixed system enum every bank shares (unlike
       account type), so a static list is correct here. -->
  <div class="flex items-center gap-1.5 flex-wrap">
    <span class="text-[10px] font-black text-slate-400 uppercase tracking-widest mr-1">Status</span>
    <button *ngFor="let s of statusOptions" type="button" (click)="setStatusFilter(s)"
            class="px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all duration-200"
            [class.bg-primary-600]="statusFilter === s" [class.text-white]="statusFilter === s"
            [class.bg-slate-100]="statusFilter !== s" [class.dark:bg-slate-800]="statusFilter !== s"
            [class.text-slate-500]="statusFilter !== s">
      {{ s === '' ? 'All' : formatEnumLabel(s) }}
    </button>
  </div>

  <app-loading-skeleton *ngIf="isLoading && accounts.length === 0" [lines]="5"></app-loading-skeleton>

  <div *ngIf="!isLoading && accounts.length === 0" class="card p-12 text-center">
    <i class="pi pi-wallet text-3xl text-slate-300 block mb-3"></i>
    <p class="font-bold text-slate-500">{{ 'GLOBAL_ACCOUNTING.EMPTY_ACCOUNTS' | translate }}</p>
  </div>

  <div *ngIf="accounts.length > 0" class="card overflow-hidden">
    <div class="flex items-center justify-end px-5 py-2 border-b border-slate-100 dark:border-slate-800">
      <app-record-count [loaded]="accounts.length" [total]="total"></app-record-count>
    </div>
    <table class="w-full data-table">
      <thead>
        <tr>
          <th>{{ 'GLOBAL_ACCOUNTING.TABLE.ACCOUNT' | translate }}</th>
          <th>{{ 'GLOBAL_LOANS.TABLE.CUSTOMER' | translate }}</th>
          <th>{{ 'GLOBAL_ACCOUNTING.TABLE.TYPE' | translate }}</th>
          <th class="text-right">{{ 'GLOBAL_ACCOUNTING.TABLE.BALANCE' | translate }}</th>
          <th>{{ 'GLOBAL_LOANS.TABLE.STATUS' | translate }}</th>
          <th *appHasPermission="['accounting', 'create']" class="text-right">{{ 'BANK_DETAIL.USERS.TABLE.ACTIONS' | translate }}</th>
        </tr>
      </thead>
      <tbody>
        <tr *ngFor="let acc of accounts" [routerLink]="['/branch/accounts', acc.id]"
            class="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer">
          <td>
            <p class="text-sm font-mono font-bold text-slate-900 dark:text-white">{{ acc.accountNumber }}</p>
            <p *ngIf="acc.interestRate" class="text-[10px] text-slate-400">{{ acc.interestRate }}% p.a.</p>
          </td>
          <td>
            <p class="text-sm font-semibold text-slate-700 dark:text-slate-300">{{ acc.customer?.firstName }} {{ acc.customer?.lastName }}</p>
            <p class="text-[10px] text-slate-400 font-mono">{{ acc.customer?.customerNumber }}</p>
          </td>
          <td>
            <span class="badge badge-blue text-[10px]">{{ formatEnumLabel(acc.accountType) }}</span>
          </td>
          <td class="text-right">
            <p class="text-sm font-bold font-mono text-slate-900 dark:text-white">₹{{ acc.availableBalance | number:'1.2-2' }}</p>
            <p class="text-[10px] text-slate-400">{{ acc.currency }}</p>
          </td>
          <td>
            <span class="badge" [class.badge-green]="acc.status === 'ACTIVE'" [class.badge-red]="acc.status !== 'ACTIVE'">
              {{ acc.status === 'ACTIVE' ? ('COMMON.ACTIVE' | translate) : formatEnumLabel(acc.status) }}
            </span>
          </td>
          <td *appHasPermission="['accounting', 'create']" class="text-right" (click)="$event.stopPropagation()">
            <div class="flex items-center justify-end gap-1">
              <button type="button" (click)="quickTxn(acc, 'CREDIT')"
                      class="px-2 py-1 rounded-lg text-xs font-bold bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors">
                <i class="pi pi-arrow-up text-[10px]"></i> {{ 'BRANCH_DASHBOARD.ACTIONS.CREDIT' | translate }}
              </button>
              <button type="button" (click)="quickTxn(acc, 'DEBIT')"
                      class="px-2 py-1 rounded-lg text-xs font-bold bg-red-50 text-red-700 hover:bg-red-100 transition-colors">
                <i class="pi pi-arrow-down text-[10px]"></i> {{ 'BRANCH_DASHBOARD.ACTIONS.DEBIT' | translate }}
              </button>
            </div>
          </td>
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

<app-quick-transaction-modal
  [(visible)]="showTxnModal"
  [txnType]="activeTxnType"
  [bankId]="bankId"
  [branchId]="branchId"
  [presetAccount]="activeTxnAccount"
  (transactionPosted)="fetch()">
</app-quick-transaction-modal>

<!-- "Open Account" starts with picking WHO it's for — the actual account form
     lives on that customer's profile, so this just gets you there. -->
<app-customer-search-modal
  [(visible)]="showCustomerSearch"
  [bankId]="bankId" [branchId]="branchId">
</app-customer-search-modal>
  `,
})
export class BranchAccountsComponent implements OnInit, OnDestroy {
  private authService = inject(AuthService);
  private http        = inject(HttpClient);
  private realtimeService = inject(RealtimeService);
  private globalSettings = inject(GlobalSettingsService);
  private router      = inject(Router);
  private route       = inject(ActivatedRoute);
  readonly cdr        = inject(ChangeDetectorRef);
  readonly formatEnumLabel = formatEnumLabel;
  private destroy$    = new Subject<void>();
  private searchTimer: any;

  bankId = ''; branchId = '';
  accounts: any[] = []; isLoading = false; hasMore = false; offset = 0; total = 0;
  readonly limit = this.globalSettings.getDefaultPageSize();
  /** Distinct accountType values from this branch's bank's actually-
   * configured account products — never a hardcoded enum list, see
   * loadTypeOptions(). */
  typeOptions: string[] = [];
  activeFilter = 'ALL'; searchQuery = '';
  statusFilter = '';
  readonly statusOptions = ['', 'ACTIVE', 'DORMANT', 'INOPERATIVE', 'FROZEN', 'BLOCKED', 'CLOSED', 'NPA', 'UNDER_LITIGATION'];
  showTxnModal = false; activeTxnType: TxnType = 'CREDIT'; activeTxnAccount: any = null;
  showCustomerSearch = false;

  ngOnInit() {
    const p = this.authService.getUserProfile();
    this.bankId = p?.bankId || ''; this.branchId = p?.branchId || '';

    // Restore filters from the URL — survives a detail-page-and-back trip
    // (BackButtonComponent's Location.back() lands on this exact URL) and a
    // hard refresh (they're literally part of the current URL already).
    const qp = readListFilters(this.route);
    if (qp['search']) this.searchQuery = qp['search'];
    if (qp['type']) this.activeFilter = qp['type'];
    if (qp['status']) this.statusFilter = qp['status'];

    this.loadTypeOptions();
    this.fetch();

    // Live: any account/transaction change in this branch (from any session) refreshes the list.
    this.realtimeService.onResource(['accounts', 'transactions'])
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe((event) => {
        if (!event.branchId || event.branchId === this.branchId) this.fetch();
      });
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); clearTimeout(this.searchTimer); }

  private persistFilters() {
    writeListFilters(this.router, this.route, {
      search: this.searchQuery,
      type: this.activeFilter === 'ALL' ? null : this.activeFilter,
      status: this.statusFilter,
    });
  }

  /** This branch's bank's actually-configured account products — see
   * loadAccountTypeOptions() in global-accounting.component.ts for the same
   * pattern used at bank/platform level. */
  private loadTypeOptions() {
    if (!this.bankId) return;
    this.http.get<any>(`/banks/${this.bankId}/account-products`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => {
          const products: any[] = r.data ?? r ?? [];
          this.typeOptions = [...new Set(products.map(p => p.accountType).filter(Boolean))].sort();
          this.cdr.detectChanges();
        },
        error: () => this.cdr.detectChanges(),
      });
  }

  setFilter(f: string) { this.activeFilter = f; this.persistFilters(); this.fetch(); }
  setStatusFilter(s: string) { this.statusFilter = s; this.persistFilters(); this.fetch(); }

  hasActiveFilters(): boolean {
    return !!this.searchQuery || this.activeFilter !== 'ALL' || !!this.statusFilter;
  }

  clearFilters() {
    this.searchQuery = '';
    this.activeFilter = 'ALL';
    this.statusFilter = '';
    this.persistFilters();
    this.fetch();
  }

  fetch(more = false) {
    if (!more) { this.offset = 0; this.accounts = []; }
    this.isLoading = true; this.cdr.detectChanges();
    let params = new HttpParams().set('limit', this.limit).set('offset', this.offset).set('search', this.searchQuery);
    if (this.activeFilter !== 'ALL') params = params.set('accountType', this.activeFilter);
    if (this.statusFilter) params = params.set('status', this.statusFilter);
    // Try branch-level accounts endpoint; fall back gracefully
    this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}/accounts`, { params })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => { const d = r.data ?? r ?? []; this.accounts = more ? [...this.accounts, ...d] : d; this.offset += d.length; this.hasMore = d.length === this.limit; this.total = r.total ?? this.accounts.length; this.cdr.detectChanges(); },
        error: () => { this.cdr.detectChanges(); }
      });
  }

  onSearch() { clearTimeout(this.searchTimer); this.searchTimer = setTimeout(() => { this.persistFilters(); this.fetch(); }, 350); }
  quickTxn(acc: any, type: TxnType) {
    this.activeTxnType    = type;
    this.activeTxnAccount = acc;
    this.showTxnModal     = true;
  }
}
