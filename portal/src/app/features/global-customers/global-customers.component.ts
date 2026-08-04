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
import { HasPermissionDirective } from '../../shared/directives/has-permission.directive';
import { InfiniteScrollDirective } from '../../shared/directives/infinite-scroll.directive';
import { LoadingSkeletonComponent } from '../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { BankFilterComponent } from '../../shared/components/ui/bank-filter/bank-filter.component';
import { BranchFilterComponent } from '../../shared/components/ui/branch-filter/branch-filter.component';
import { RecordCountComponent } from '../../shared/components/ui/record-count/record-count.component';

const KYC_STATUS_FILTERS: { value: string; label: string }[] = [
  { value: '', label: 'All' },
  { value: 'VERIFIED', label: 'Verified' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'EXPIRED', label: 'Expired' },
];

/**
 * Cross-bank Customers view — backs the "Customers" sidebar item for
 * platform (Super Admin, sees every bank, filterable down to one) and bank
 * (Bank Admin, always scoped to their own bank across every branch) viewers.
 * Branch-scoped users never reach this: they use /branch/customers instead,
 * and the backend's /customers endpoint outright refuses a branch-scoped caller.
 */
@Component({
  selector: 'app-global-customers',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, HasPermissionDirective, InfiniteScrollDirective, LoadingSkeletonComponent, BankFilterComponent, BranchFilterComponent, RecordCountComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
<div class="max-w-[1400px] mx-auto space-y-5 animate-fade-in-up">

  <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
    <div>
      <h1 class="text-xl font-bold text-slate-900 dark:text-white">{{ 'NAV.CUSTOMERS' | translate }}</h1>
      <p class="text-sm text-slate-400 mt-0.5">{{ subtitleText() }}</p>
    </div>
  </div>

  <div class="card p-4 flex flex-col sm:flex-row gap-3 items-center">
    <div class="relative flex-1">
      <i class="pi pi-search absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm pointer-events-none z-10"></i>
      <input type="text" (input)="onSearch($event)" [value]="state.searchQuery"
             [placeholder]="'GLOBAL_CUSTOMERS.SEARCH_PLACEHOLDER' | translate"
             style="padding-left: 2.5rem !important"
             class="w-full pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700
                    bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm
                    outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 transition-all" />
    </div>
    <!-- Bank filter — only meaningful (and only shown) for a platform viewer,
         who otherwise sees every bank mixed together. -->
    <app-bank-filter *ngIf="isPlatformViewer" [selectedBankId]="selectedBankId"
                      (selectedBankIdChange)="onBankFilterChange($event)"
                      [placeholder]="'GLOBAL_LOANS.ALL_BANKS' | translate"></app-bank-filter>
    <!-- Branch filter — a Bank Admin narrows within their own bank; a
         platform viewer needs a bank picked first (branches belong to one bank). -->
    <app-branch-filter [bankId]="branchFilterBankId()" [selectedBranchId]="selectedBranchId"
                        (selectedBranchIdChange)="onBranchFilterChange($event)"
                        placeholder="All Branches"></app-branch-filter>
    <button *ngIf="hasActiveFilters()" type="button" (click)="clearFilters()"
            class="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-500 dark:text-slate-400
                   hover:text-primary-600 dark:hover:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/20 transition-all shrink-0">
      <i class="pi pi-filter-slash text-xs"></i> {{ 'COMMON.ACTIONS.CLEAR_FILTERS' | translate }}
    </button>
  </div>

  <!-- KYC status filter — also what a dashboard KYC Health chart slice
       click-through lands on (via the kycStatus query param). -->
  <div class="flex items-center gap-1.5 flex-wrap">
    <span class="text-[10px] font-black text-slate-400 uppercase tracking-widest mr-1">KYC Status</span>
    <button *ngFor="let f of kycStatusFilters" type="button" (click)="setKycStatusFilter(f.value)"
            class="px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all duration-200"
            [class.bg-primary-600]="kycStatus === f.value" [class.text-white]="kycStatus === f.value"
            [class.bg-slate-100]="kycStatus !== f.value" [class.dark:bg-slate-800]="kycStatus !== f.value"
            [class.text-slate-500]="kycStatus !== f.value">
      {{ f.label }}
    </button>
  </div>

  <app-loading-skeleton *ngIf="state.isLoading && state.data.length === 0" [lines]="6"></app-loading-skeleton>

  <div *ngIf="!state.isLoading && state.data.length === 0" class="card p-12 text-center">
    <div class="w-16 h-16 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center mx-auto mb-4">
      <i class="pi pi-id-card text-2xl text-slate-400"></i>
    </div>
    <p class="font-bold text-slate-700 dark:text-slate-300">{{ 'GLOBAL_CUSTOMERS.EMPTY_TITLE' | translate }}</p>
    <p class="text-sm text-slate-400 mt-1">{{ (state.searchQuery ? 'GLOBAL_CUSTOMERS.EMPTY_SEARCH' : 'GLOBAL_CUSTOMERS.EMPTY_DEFAULT') | translate }}</p>
  </div>

  <div *ngIf="state.data.length > 0" class="card overflow-hidden">
    <div class="flex items-center justify-end px-5 py-2 border-b border-slate-100 dark:border-slate-800">
      <app-record-count [loaded]="state.data.length" [total]="state.total"></app-record-count>
    </div>
    <table class="w-full data-table">
      <thead>
        <tr>
          <th>{{ 'GLOBAL_CUSTOMERS.TABLE.CUSTOMER' | translate }}</th>
          <th>{{ 'GLOBAL_CUSTOMERS.TABLE.CIF_KYC' | translate }}</th>
          <th>{{ 'GLOBAL_CUSTOMERS.TABLE.CONTACT' | translate }}</th>
          <th *ngIf="isPlatformViewer">{{ 'GLOBAL_LOANS.TABLE.BANK' | translate }}</th>
          <th>{{ 'GLOBAL_LOANS.TABLE.BRANCH' | translate }}</th>
          <th>{{ 'GLOBAL_LOANS.TABLE.STATUS' | translate }}</th>
        </tr>
      </thead>
      <tbody>
        <tr *ngFor="let c of state.data" (click)="navigate(c)"
            class="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer">
          <td>
            <div class="flex items-center gap-3">
              <div class="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-white font-bold text-sm shrink-0 uppercase">
                {{ c.firstName?.charAt(0) }}{{ c.lastName?.charAt(0) }}
              </div>
              <div>
                <p class="text-sm font-bold text-slate-900 dark:text-white">
                  {{ c.title ? c.title + ' ' : '' }}{{ c.firstName }} {{ c.lastName }}
                </p>
                <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {{ 'DROPDOWN_VALUES.CATEGORIES.' + (c.customerCategory || 'PUBLIC') | translate }}
                </span>
              </div>
            </div>
          </td>
          <td>
            <p class="text-xs font-mono font-bold text-slate-700 dark:text-slate-300">{{ c.customerNumber }}</p>
            <span class="text-[10px] font-bold px-2 py-0.5 rounded-full mt-0.5 inline-block"
                  [class.bg-emerald-100]="c.kycStatus === 'VERIFIED'" [class.text-emerald-700]="c.kycStatus === 'VERIFIED'"
                  [class.bg-amber-100]="c.kycStatus === 'PENDING'" [class.text-amber-700]="c.kycStatus === 'PENDING'"
                  [class.bg-red-100]="c.kycStatus === 'REJECTED'" [class.text-red-700]="c.kycStatus === 'REJECTED'">
              {{ 'COMMON.KYC_STATUS.' + c.kycStatus | translate }}
            </span>
          </td>
          <td>
            <div class="flex items-center gap-1.5 text-sm text-slate-600 dark:text-slate-400">
              <i class="pi pi-phone text-[10px] opacity-50"></i>
              <span class="font-mono">{{ c.phoneNumber }}</span>
            </div>
          </td>
          <td *ngIf="isPlatformViewer">
            <span class="text-xs font-semibold text-slate-700 dark:text-slate-300">{{ c.bank?.name || '—' }}</span>
          </td>
          <td>
            <span class="text-xs text-slate-500">{{ c.branch?.name || '—' }}</span>
          </td>
          <td>
            <span class="badge" [class.badge-green]="c.isActive" [class.badge-red]="!c.isActive">
              {{ (c.isActive ? 'COMMON.ACTIVE' : 'CUSTOMER_DETAIL.KYC_BANNER.SUSPENDED') | translate }}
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

</div>
  `,
})
export class GlobalCustomersComponent implements OnInit, OnDestroy {
  private authService = inject(AuthService);
  private http = inject(HttpClient);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private translate = inject(TranslateService);
  private globalSettings = inject(GlobalSettingsService);
  readonly cdr = inject(ChangeDetectorRef);
  private destroy$ = new Subject<void>();
  private searchSubject = new Subject<string>();

  isPlatformViewer = false;
  myBankId: string | null = null;
  myBankName = '';
  selectedBankId: string | null = null;
  selectedBranchId: string | null = null;
  kycStatus = '';
  readonly kycStatusFilters = KYC_STATUS_FILTERS;

  /** Bank scope the branch filter searches within — a platform viewer must
   * pick a bank first (BankFilterComponent), a bank viewer is always
   * implicitly scoped to their own. */
  branchFilterBankId(): string | null {
    return this.isPlatformViewer ? this.selectedBankId : this.myBankId;
  }

  state = { data: [] as any[], limit: this.globalSettings.getDefaultPageSize(), offset: 0, hasMore: true, isLoading: false, searchQuery: '', total: 0 };

  subtitleText(): string {
    if (this.isPlatformViewer) return this.translate.instant('GLOBAL_CUSTOMERS.SUBTITLE_PLATFORM');
    return this.translate.instant('GLOBAL_CUSTOMERS.SUBTITLE_BANK', { bank: this.myBankName || this.translate.instant('GLOBAL_CUSTOMERS.YOUR_BANK_FALLBACK') });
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
    if (qp['kycStatus']) this.kycStatus = qp['kycStatus'];

    this.searchSubject.pipe(takeUntil(this.destroy$), debounceTime(400), distinctUntilChanged()).subscribe((q) => {
      this.state.searchQuery = q;
      this.persistFilters();
      this.fetch(false);
    });

    this.fetch(false);
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  private persistFilters() {
    writeListFilters(this.router, this.route, {
      search: this.state.searchQuery,
      bankId: this.selectedBankId,
      branchId: this.selectedBranchId,
      kycStatus: this.kycStatus,
    });
  }

  onSearch(event: Event) { this.searchSubject.next((event.target as HTMLInputElement).value); }
  onBankFilterChange(bankId: string | null) {
    this.selectedBankId = bankId;
    this.selectedBranchId = null; // a new bank invalidates whatever branch was picked under the old one
    this.persistFilters();
    this.fetch(false);
  }
  onBranchFilterChange(branchId: string | null) { this.selectedBranchId = branchId; this.persistFilters(); this.fetch(false); }
  setKycStatusFilter(v: string) { this.kycStatus = v; this.persistFilters(); this.fetch(false); }

  hasActiveFilters(): boolean {
    return !!this.state.searchQuery || !!this.selectedBankId || !!this.selectedBranchId || !!this.kycStatus;
  }

  clearFilters() {
    this.state.searchQuery = '';
    this.selectedBankId = null;
    this.selectedBranchId = null;
    this.kycStatus = '';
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
    if (this.kycStatus) params = params.set('kycStatus', this.kycStatus);

    this.http.get<any>('/customers', { params })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.state.isLoading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          const data = r.data ?? r ?? [];
          this.state.data = [...this.state.data, ...data];
          this.state.offset += data.length;
          this.state.hasMore = r.meta ? r.meta.hasMore : data.length === this.state.limit;
          this.state.total = r.meta ? r.meta.total : this.state.data.length;
          if (!this.isPlatformViewer && data[0]?.bank?.name) this.myBankName = data[0].bank.name;
          this.cdr.detectChanges();
        },
        error: () => this.cdr.detectChanges(),
      });
  }

  navigate(c: any) {
    // Keeps the sidebar on "Customers" instead of jumping to "Banks" — the
    // target route only lives under /banks/... for routing reasons.
    this.router.navigate(['/banks', c.bankId, 'branches', c.branchId, 'customers', c.id], { queryParams: { from: '/customers' } });
  }
}
