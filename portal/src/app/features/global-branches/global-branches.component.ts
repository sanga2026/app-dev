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
import { BranchOnboardModalComponent } from '../../shared/components/modals/branch-onboard-modal/branch-onboard-modal.component';
import { BankFilterComponent } from '../../shared/components/ui/bank-filter/bank-filter.component';
import { RecordCountComponent } from '../../shared/components/ui/record-count/record-count.component';

/**
 * Cross-bank Branches view — backs the "Branches" sidebar item for platform
 * (Super Admin, sees every bank's branches, filterable down to one) and bank
 * (Bank Admin, always scoped to their own bank) viewers. Branch-scoped users
 * never reach this — they already have exactly one branch, which they manage
 * from Branch Home instead; the backend refuses a branch-scoped caller here too.
 *
 * Creation reuses the existing BranchOnboardModalComponent (same one used from
 * a bank's own Branches tab) — it's bank-scoped by design (manager search,
 * role list and the POST itself all hang off a single bankId), so a platform
 * viewer picks the target bank first, then the modal opens exactly as it
 * would from within that bank's own detail page.
 */
@Component({
  selector: 'app-global-branches',
  standalone: true,
  imports: [
    CommonModule, FormsModule, TranslateModule, HasPermissionDirective, InfiniteScrollDirective,
    LoadingSkeletonComponent, BranchOnboardModalComponent, BankFilterComponent, RecordCountComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
<div class="max-w-[1400px] mx-auto space-y-5 animate-fade-in-up">

  <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
    <div>
      <h1 class="text-xl font-bold text-slate-900 dark:text-white">{{ 'NAV.BRANCHES' | translate }}</h1>
      <p class="text-sm text-slate-400 mt-0.5">{{ subtitleText() }}</p>
    </div>
    <ng-container *appHasPermission="['branches', 'create']">
      <button type="button" (click)="onCreateClick()" class="btn-primary px-4 py-2.5 text-sm gap-2 shrink-0">
        <i class="pi pi-plus text-xs"></i> {{ 'GLOBAL_BRANCHES.CREATE_BTN' | translate }}
      </button>
    </ng-container>
  </div>

  <!-- Bank-picker panel — only shown for a platform viewer who just clicked
       "Create Branch" and hasn't chosen which bank to create it under yet. -->
  <div *ngIf="showCreateBankPicker" class="card p-4 flex flex-col sm:flex-row items-center gap-3 border-2 border-primary-200 dark:border-primary-800/50">
    <i class="pi pi-building-columns text-primary-500"></i>
    <p class="text-sm font-semibold text-slate-700 dark:text-slate-300 shrink-0">{{ 'GLOBAL_BRANCHES.PICK_BANK_PROMPT' | translate }}</p>
    <select [(ngModel)]="createBankId" class="w-full sm:w-72">
      <option [ngValue]="null">{{ 'GLOBAL_BRANCHES.SELECT_BANK_PLACEHOLDER' | translate }}</option>
      <option *ngFor="let b of banks" [ngValue]="b.id">{{ b.name }}</option>
    </select>
    <div class="flex gap-2 sm:ml-auto shrink-0">
      <button type="button" (click)="showCreateBankPicker = false" class="btn-secondary px-4 py-2 text-sm">{{ 'COMMON.CANCEL' | translate }}</button>
      <button type="button" (click)="confirmCreateBank()" [disabled]="!createBankId" class="btn-primary px-4 py-2 text-sm disabled:opacity-50">{{ 'COMMON.ACTIONS.NEXT' | translate }}</button>
    </div>
  </div>

  <div class="card p-4 flex flex-col sm:flex-row gap-3 items-center">
    <div class="relative flex-1">
      <i class="pi pi-search absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm pointer-events-none z-10"></i>
      <input type="text" (input)="onSearch($event)" [value]="state.searchQuery"
             [placeholder]="'GLOBAL_BRANCHES.SEARCH_PLACEHOLDER' | translate"
             style="padding-left: 2.5rem !important"
             class="w-full pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700
                    bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm
                    outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 transition-all" />
    </div>
    <app-bank-filter *ngIf="isPlatformViewer" [selectedBankId]="selectedBankId"
                      (selectedBankIdChange)="onBankFilterChange($event)"
                      [placeholder]="'GLOBAL_LOANS.ALL_BANKS' | translate"></app-bank-filter>
    <button *ngIf="hasActiveFilters()" type="button" (click)="clearFilters()"
            class="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-500 dark:text-slate-400
                   hover:text-primary-600 dark:hover:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/20 transition-all shrink-0">
      <i class="pi pi-filter-slash text-xs"></i> {{ 'COMMON.ACTIONS.CLEAR_FILTERS' | translate }}
    </button>
  </div>

  <div class="flex items-center gap-1.5 flex-wrap">
    <span class="text-[10px] font-black text-slate-400 uppercase tracking-widest mr-1">Status</span>
    <button *ngFor="let f of statusFilters" type="button" (click)="setStatusFilter(f.value)"
            class="px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all duration-200"
            [class.bg-primary-600]="statusFilter === f.value" [class.text-white]="statusFilter === f.value"
            [class.bg-slate-100]="statusFilter !== f.value" [class.dark:bg-slate-800]="statusFilter !== f.value"
            [class.text-slate-500]="statusFilter !== f.value">
      {{ f.label }}
    </button>
  </div>

  <app-loading-skeleton *ngIf="state.isLoading && state.data.length === 0" [lines]="6"></app-loading-skeleton>

  <div *ngIf="!state.isLoading && state.data.length === 0" class="card p-12 text-center">
    <div class="w-16 h-16 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center mx-auto mb-4">
      <i class="pi pi-map-marker text-2xl text-slate-400"></i>
    </div>
    <p class="font-bold text-slate-700 dark:text-slate-300">{{ 'GLOBAL_BRANCHES.EMPTY_TITLE' | translate }}</p>
    <p class="text-sm text-slate-400 mt-1">{{ (state.searchQuery ? 'GLOBAL_CUSTOMERS.EMPTY_SEARCH' : 'GLOBAL_BRANCHES.EMPTY_DEFAULT') | translate }}</p>
  </div>

  <div *ngIf="state.data.length > 0" class="card overflow-hidden">
    <div class="flex items-center justify-end px-5 py-2 border-b border-slate-100 dark:border-slate-800">
      <app-record-count [loaded]="state.data.length" [total]="state.total"></app-record-count>
    </div>
    <table class="w-full data-table">
      <thead>
        <tr>
          <th>{{ 'GLOBAL_BRANCHES.TABLE.BRANCH' | translate }}</th>
          <th>{{ 'GLOBAL_BRANCHES.TABLE.CODE_IFSC' | translate }}</th>
          <th *ngIf="isPlatformViewer">{{ 'GLOBAL_LOANS.TABLE.BANK' | translate }}</th>
          <th>{{ 'GLOBAL_BRANCHES.TABLE.LOCATION' | translate }}</th>
          <th>{{ 'GLOBAL_LOANS.TABLE.STATUS' | translate }}</th>
        </tr>
      </thead>
      <tbody>
        <tr *ngFor="let b of state.data" (click)="navigate(b)"
            class="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer">
          <td>
            <div class="flex items-center gap-3">
              <div class="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-white shrink-0">
                <i class="pi pi-building text-sm"></i>
              </div>
              <p class="text-sm font-bold text-slate-900 dark:text-white">{{ b.name }}</p>
            </div>
          </td>
          <td>
            <p class="text-xs font-mono font-bold text-slate-700 dark:text-slate-300">{{ b.branchCode || '—' }}</p>
            <p class="text-[10px] text-slate-400 font-mono">{{ b.ifsc || '—' }}</p>
          </td>
          <td *ngIf="isPlatformViewer">
            <span class="text-xs font-semibold text-slate-700 dark:text-slate-300">{{ b.bank?.name || '—' }}</span>
          </td>
          <td>
            <span class="text-xs text-slate-500">{{ b.city }}{{ b.city && b.state ? ', ' : '' }}{{ b.state }}</span>
          </td>
          <td>
            <span class="badge" [class.badge-green]="b.isActive" [class.badge-red]="!b.isActive">
              {{ (b.isActive ? 'COMMON.ACTIVE' : 'CUSTOMER_DETAIL.KYC_BANNER.SUSPENDED') | translate }}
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

<app-branch-onboard-modal
  *ngIf="createBankId"
  [(visible)]="showBranchModal"
  [bankId]="createBankId"
  (onBranchCreated)="handleBranchCreated($event)">
</app-branch-onboard-modal>
  `,
})
export class GlobalBranchesComponent implements OnInit, OnDestroy {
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
  myBankName = '';
  banks: any[] = [];
  selectedBankId: string | null = null;

  showCreateBankPicker = false;
  showBranchModal = false;
  createBankId: string | null = null;

  statusFilter = '';
  readonly statusFilters = [{ label: 'All', value: '' }, { label: 'Active', value: 'true' }, { label: 'Suspended', value: 'false' }];

  state = { data: [] as any[], limit: this.globalSettings.getDefaultPageSize(), offset: 0, hasMore: true, isLoading: false, searchQuery: '', total: 0 };

  subtitleText(): string {
    if (this.isPlatformViewer) return this.translate.instant('GLOBAL_BRANCHES.SUBTITLE_PLATFORM');
    return this.translate.instant('GLOBAL_BRANCHES.SUBTITLE_BANK', { bank: this.myBankName || this.translate.instant('GLOBAL_CUSTOMERS.YOUR_BANK_FALLBACK') });
  }

  ngOnInit() {
    const profile = this.authService.getUserProfile();
    this.isPlatformViewer = !profile?.bankId;

    // Restore filters from the URL — survives a detail-page-and-back trip
    // (BackButtonComponent's Location.back() lands on this exact URL) and a
    // hard refresh (they're literally part of the current URL already).
    const qp = readListFilters(this.route);
    if (qp['search']) this.state.searchQuery = qp['search'];
    if (qp['bankId']) this.selectedBankId = qp['bankId'];
    if (qp['status']) this.statusFilter = qp['status'];

    this.searchSubject.pipe(takeUntil(this.destroy$), debounceTime(400), distinctUntilChanged()).subscribe((q) => {
      this.state.searchQuery = q;
      this.persistFilters();
      this.fetch(false);
    });

    if (this.isPlatformViewer) this.loadBanks();
    this.fetch(false);
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  private persistFilters() {
    writeListFilters(this.router, this.route, {
      search: this.state.searchQuery,
      bankId: this.selectedBankId,
      status: this.statusFilter,
    });
  }

  private loadBanks() {
    this.http.get<any>('/banks?limit=100&offset=0')
      .pipe(takeUntil(this.destroy$))
      .subscribe({ next: (r) => { this.banks = r.data ?? r ?? []; this.cdr.markForCheck(); } });
  }

  onSearch(event: Event) { this.searchSubject.next((event.target as HTMLInputElement).value); }
  onBankFilterChange(bankId: string | null) { this.selectedBankId = bankId; this.persistFilters(); this.fetch(false); }
  setStatusFilter(v: string) { this.statusFilter = v; this.persistFilters(); this.fetch(false); }

  hasActiveFilters(): boolean {
    return !!this.state.searchQuery || !!this.selectedBankId || !!this.statusFilter;
  }

  clearFilters() {
    this.state.searchQuery = '';
    this.selectedBankId = null;
    this.statusFilter = '';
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
    if (this.statusFilter) params = params.set('isActive', this.statusFilter);

    this.http.get<any>('/branches', { params })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.state.isLoading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          const data = r.data ?? r ?? [];
          this.state.data = [...this.state.data, ...data];
          this.state.offset += data.length;
          this.state.total = r.total ?? this.state.data.length;
          this.state.hasMore = data.length === this.state.limit && this.state.offset < (r.total ?? 0);
          if (!this.isPlatformViewer && data[0]?.bank?.name) this.myBankName = data[0].bank.name;
          this.cdr.detectChanges();
        },
        error: () => this.cdr.detectChanges(),
      });
  }

  onCreateClick() {
    const profile = this.authService.getUserProfile();
    if (!this.isPlatformViewer && profile?.bankId) {
      // Bank-scoped admin has exactly one bank — no picker needed.
      this.createBankId = profile.bankId;
      this.showBranchModal = true;
      this.cdr.markForCheck();
      return;
    }
    // Platform viewer: choose which bank this branch belongs to first.
    this.createBankId = null;
    this.showCreateBankPicker = true;
    this.cdr.markForCheck();
  }

  confirmCreateBank() {
    if (!this.createBankId) return;
    this.showCreateBankPicker = false;
    this.showBranchModal = true;
    this.cdr.markForCheck();
  }

  handleBranchCreated(_branch: any) {
    this.createBankId = null;
    this.fetch(false);
  }

  navigate(b: any) {
    // Keeps the sidebar on "Branches" instead of jumping to "Banks" — the
    // target route only lives under /banks/... for routing reasons.
    this.router.navigate(['/banks', b.bankId, 'branches', b.id], { queryParams: { from: '/branches' } });
  }
}
