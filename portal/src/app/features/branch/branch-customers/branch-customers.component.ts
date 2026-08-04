import {
  Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, ActivatedRoute } from '@angular/router';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime } from 'rxjs/operators';
import { TranslateModule } from '@ngx-translate/core';
import { AuthService } from '../../auth/auth.service';
import { RealtimeService } from '../../../core/services/realtime.service';
import { GlobalSettingsService } from '../../../core/services/global-settings.service';
import { readListFilters, writeListFilters } from '../../../core/utils/list-filter-sync.util';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { InfiniteScrollDirective } from '../../../shared/directives/infinite-scroll.directive';
import { LoadingSkeletonComponent } from '../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { CustomerOnboardModalComponent } from '../../../shared/components/modals/customer-onboard-modal/customer-onboard-modal.component';
import { RecordCountComponent } from '../../../shared/components/ui/record-count/record-count.component';

@Component({
  selector: 'app-branch-customers',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, HasPermissionDirective, InfiniteScrollDirective, LoadingSkeletonComponent, CustomerOnboardModalComponent, RecordCountComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
<div class="max-w-[1400px] mx-auto space-y-5 animate-fade-in-up">

  <!-- Page header -->
  <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
    <div>
      <h1 class="text-xl font-bold text-slate-900 dark:text-white">{{ 'NAV.CUSTOMERS' | translate }}</h1>
      <p class="text-sm text-slate-400 mt-0.5">{{ 'BRANCH_CUSTOMERS.SUBTITLE' | translate }}</p>
    </div>
    <ng-container *appHasPermission="['customers', 'create']">
      <button type="button" (click)="showCreateModal = true"
              class="btn-primary px-4 py-2 text-sm gap-2">
        <i class="pi pi-user-plus text-xs"></i> {{ 'BRANCH_DASHBOARD.ACTIONS.NEW_CUSTOMER' | translate }}
      </button>
    </ng-container>
  </div>

  <!-- Search & filters -->
  <div class="card p-4 flex flex-col sm:flex-row gap-3 items-center">
    <div class="relative flex-1">
      <i class="pi pi-search absolute left-3.5 pointer-events-none z-10 top-1/2 -translate-y-1/2 text-slate-400 text-sm"></i>
      <input type="text" [(ngModel)]="searchQuery" (ngModelChange)="onSearch($event)"
             [placeholder]="'GLOBAL_CUSTOMERS.SEARCH_PLACEHOLDER' | translate"
             style="padding-left: 2.5rem !important" class="w-full pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700
                    bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm
                    outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 transition-all" />
    </div>
    <button *ngIf="hasActiveFilters()" type="button" (click)="clearFilters()"
            class="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-500 dark:text-slate-400
                   hover:text-primary-600 dark:hover:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/20 transition-all shrink-0">
      <i class="pi pi-filter-slash text-xs"></i> {{ 'COMMON.ACTIONS.CLEAR_FILTERS' | translate }}
    </button>
  </div>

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

  <!-- Loading -->
  <div *ngIf="isLoading && customers.length === 0">
    <app-loading-skeleton [lines]="6"></app-loading-skeleton>
  </div>

  <!-- Empty state -->
  <div *ngIf="!isLoading && customers.length === 0" class="card p-12 text-center">
    <div class="w-16 h-16 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center mx-auto mb-4">
      <i class="pi pi-users text-2xl text-slate-400"></i>
    </div>
    <p class="font-bold text-slate-700 dark:text-slate-300">{{ 'GLOBAL_CUSTOMERS.EMPTY_TITLE' | translate }}</p>
    <p class="text-sm text-slate-400 mt-1">{{ (searchQuery ? 'GLOBAL_CUSTOMERS.EMPTY_SEARCH' : 'BRANCH_CUSTOMERS.EMPTY_DEFAULT') | translate }}</p>
  </div>

  <!-- Customer list -->
  <div *ngIf="customers.length > 0" class="card overflow-hidden">
    <div class="flex items-center justify-end px-5 py-2 border-b border-slate-100 dark:border-slate-800">
      <app-record-count [loaded]="customers.length" [total]="total"></app-record-count>
    </div>
    <table class="w-full data-table">
      <thead>
        <tr>
          <th>{{ 'GLOBAL_CUSTOMERS.TABLE.CUSTOMER' | translate }}</th>
          <th>{{ 'GLOBAL_CUSTOMERS.TABLE.CIF_KYC' | translate }}</th>
          <th>{{ 'GLOBAL_CUSTOMERS.TABLE.CONTACT' | translate }}</th>
          <th>{{ 'GLOBAL_LOANS.TABLE.STATUS' | translate }}</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        <tr *ngFor="let c of customers"
            (click)="navigate(c)"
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
                <span class="text-[10px] font-bold px-2 py-0.5 rounded-full"
                      [class.bg-blue-100]="c.customerCategory === 'PUBLIC_SECTOR'"
                      [class.text-blue-700]="c.customerCategory === 'PUBLIC_SECTOR'"
                      [class.bg-slate-100]="c.customerCategory !== 'PUBLIC_SECTOR'"
                      [class.text-slate-600]="c.customerCategory !== 'PUBLIC_SECTOR'">
                  {{ 'DROPDOWN_VALUES.CATEGORIES.' + (c.customerCategory || 'PUBLIC') | translate }}
                </span>
              </div>
            </div>
          </td>

          <td>
            <p class="text-xs font-mono font-bold text-slate-700 dark:text-slate-300">{{ c.customerNumber }}</p>
            <span class="text-[10px] font-bold px-2 py-0.5 rounded-full mt-0.5 inline-block"
                  [class.bg-emerald-100]="c.kycStatus === 'VERIFIED'"
                  [class.text-emerald-700]="c.kycStatus === 'VERIFIED'"
                  [class.bg-amber-100]="c.kycStatus === 'PENDING'"
                  [class.text-amber-700]="c.kycStatus === 'PENDING'"
                  [class.bg-red-100]="c.kycStatus === 'REJECTED'"
                  [class.text-red-700]="c.kycStatus === 'REJECTED'"
                  [class.bg-slate-100]="!['VERIFIED','PENDING','REJECTED'].includes(c.kycStatus)"
                  [class.text-slate-500]="!['VERIFIED','PENDING','REJECTED'].includes(c.kycStatus)">
              {{ 'COMMON.KYC_STATUS.' + c.kycStatus | translate }}
            </span>
          </td>

          <td>
            <div class="flex items-center gap-1.5 text-sm text-slate-600 dark:text-slate-400">
              <i class="pi pi-phone text-[10px] opacity-50"></i>
              <span class="font-mono">{{ c.phoneNumber }}</span>
            </div>
            <div *ngIf="c.email" class="flex items-center gap-1.5 text-xs text-slate-400 mt-0.5">
              <i class="pi pi-envelope text-[10px] opacity-50"></i>
              <span class="truncate max-w-[160px]">{{ c.email }}</span>
            </div>
          </td>

          <td>
            <span class="badge" [class.badge-green]="c.isActive" [class.badge-red]="!c.isActive">
              {{ (c.isActive ? 'COMMON.ACTIVE' : 'CUSTOMER_DETAIL.KYC_BANNER.SUSPENDED') | translate }}
            </span>
          </td>

          <td class="text-right">
            <button class="h-8 w-8 text-slate-400 hover:text-primary-600 hover:bg-primary-50 dark:hover:bg-primary-900/30 rounded transition-colors">
              <i class="pi pi-chevron-right text-xs"></i>
            </button>
          </td>
        </tr>
      </tbody>
    </table>

    <!-- Auto-loads the next page as this sentinel scrolls into view. -->
    <div *ngIf="hasMore" appInfiniteScroll [scrollDisabled]="isLoading" (scrolled)="loadMore()"
         class="flex justify-center items-center gap-2 px-5 py-4 border-t border-slate-100 dark:border-slate-800 min-h-[52px]">
      <ng-container *ngIf="isLoading">
        <i class="pi pi-spin pi-spinner text-slate-400 text-sm"></i>
        <span class="text-xs text-slate-400">{{ 'COMMON.MISC.LOADING' | translate }}</span>
      </ng-container>
    </div>
  </div>

</div>

<!-- New customer modal -->
<ng-container *appHasPermission="['customers', 'create']">
  <app-customer-onboard-modal
    [(visible)]="showCreateModal"
    [bankId]="bankId"
    [branchId]="branchId"
    (onCustomerCreated)="handleCreated($event)">
  </app-customer-onboard-modal>
</ng-container>
  `,
})
export class BranchCustomersComponent implements OnInit, OnDestroy {
  private authService = inject(AuthService);
  private realtimeService = inject(RealtimeService);
  private http        = inject(HttpClient);
  private globalSettings = inject(GlobalSettingsService);
  readonly cdr        = inject(ChangeDetectorRef);
  readonly router     = inject(Router);
  private route       = inject(ActivatedRoute);
  private destroy$    = new Subject<void>();
  private searchTimer: any;

  bankId   = '';
  branchId = '';

  customers: any[] = [];
  isLoading  = false;
  hasMore     = false;
  offset      = 0;
  total       = 0;
  readonly limit = this.globalSettings.getDefaultPageSize();
  searchQuery = '';

  kycStatus = '';
  readonly kycStatusFilters = [
    { label: 'All', value: '' }, { label: 'Verified', value: 'VERIFIED' }, { label: 'Pending', value: 'PENDING' },
    { label: 'Rejected', value: 'REJECTED' }, { label: 'Expired', value: 'EXPIRED' },
  ];

  showCreateModal = false;

  ngOnInit() {
    const p = this.authService.getUserProfile();
    this.bankId   = p?.bankId   || '';
    this.branchId = p?.branchId || '';

    // Restore filters from the URL — survives a detail-page-and-back trip
    // (BackButtonComponent's Location.back() lands on this exact URL) and a
    // hard refresh (they're literally part of the current URL already).
    const qp = readListFilters(this.route);
    if (qp['search']) this.searchQuery = qp['search'];
    if (qp['kycStatus']) this.kycStatus = qp['kycStatus'];

    this.fetch();

    // Live: a customer created/updated anywhere in this branch refreshes the list.
    this.realtimeService.onResource('customers')
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe((event) => {
        if (!event.branchId || event.branchId === this.branchId) this.fetch();
      });
  }

  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); clearTimeout(this.searchTimer); }

  private persistFilters() {
    writeListFilters(this.router, this.route, { search: this.searchQuery, kycStatus: this.kycStatus });
  }

  setKycStatusFilter(v: string) {
    this.kycStatus = v;
    this.persistFilters();
    this.fetch();
  }

  hasActiveFilters(): boolean {
    return !!this.searchQuery || !!this.kycStatus;
  }

  clearFilters() {
    this.searchQuery = '';
    this.kycStatus = '';
    this.persistFilters();
    this.fetch();
  }

  fetch(loadMore = false) {
    if (!loadMore) { this.offset = 0; this.customers = []; }
    this.isLoading = true;
    this.cdr.detectChanges();

    let params = new HttpParams()
      .set('limit', this.limit)
      .set('offset', this.offset)
      .set('search', this.searchQuery);
    if (this.kycStatus) params = params.set('kycStatus', this.kycStatus);

    this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}/customers`, { params })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoading = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (r) => {
        const data = r.data ?? r ?? [];
        this.customers = loadMore ? [...this.customers, ...data] : data;
        this.offset += data.length;
        this.hasMore = r.meta ? r.meta.hasMore : data.length === this.limit;
        this.total = r.meta ? r.meta.total : this.customers.length;
        this.cdr.detectChanges();
      }});
  }

  onSearch(q: string) {
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => { this.persistFilters(); this.fetch(); }, 350);
  }

  loadMore() { this.fetch(true); }

  navigate(c: any) {
    this.router.navigate(['/branch', 'customers', c.id], {
      queryParams: { bankId: this.bankId, branchId: this.branchId }
    });
  }

  handleCreated(c: any) { this.customers.unshift(c); this.cdr.detectChanges(); }
}
