import { Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink, Router, ActivatedRoute } from '@angular/router';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime } from 'rxjs/operators';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { TooltipModule } from 'primeng/tooltip';
import { AuthService } from '../../auth/auth.service';
import { RealtimeService } from '../../../core/services/realtime.service';
import { GlobalSettingsService } from '../../../core/services/global-settings.service';
import { readListFilters, writeListFilters } from '../../../core/utils/list-filter-sync.util';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { InfiniteScrollDirective } from '../../../shared/directives/infinite-scroll.directive';
import { LoadingSkeletonComponent } from '../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { QuickTransactionModalComponent, TxnType } from '../quick-actions/quick-transaction-modal.component';
import { CustomerAccountsComponent } from '../../admin/banks/branch-detail/customer-detail/tabs/customer-accounts/customer-accounts.component';
import { accountTypeLabel, accountStatusLabel, LOAN_TYPE_VALUES } from '../../../shared/constants/account-type-options.constant';
import { RecordCountComponent } from '../../../shared/components/ui/record-count/record-count.component';
import { SearchSelectComponent, SearchSelectOption } from '../../../shared/components/ui/search-select/search-select.component';
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';

@Component({
  selector: 'app-branch-accounts',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, TranslateModule, TooltipModule, HasPermissionDirective, InfiniteScrollDirective, LoadingSkeletonComponent, QuickTransactionModalComponent, CustomerAccountsComponent, RecordCountComponent, SearchSelectComponent, ButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './branch-accounts.component.html',
})
export class BranchAccountsComponent implements OnInit, OnDestroy {
  private authService = inject(AuthService);
  private http        = inject(HttpClient);
  private realtimeService = inject(RealtimeService);
  private globalSettings = inject(GlobalSettingsService);
  private router      = inject(Router);
  private route       = inject(ActivatedRoute);
  private translate   = inject(TranslateService);
  readonly cdr        = inject(ChangeDetectorRef);
  accountTypeLabel(value: string | null | undefined): string { return accountTypeLabel(value, this.translate); }
  accountStatusLabel(value: string | null | undefined): string { return accountStatusLabel(value, this.translate); }

  /** A loan account has no plain deposit/withdrawal concept — real money
   * movement only ever happens through Settle Loan / Record Repayment
   * (which correctly split principal/interest), never a generic quick
   * Credit/Debit. Showing those buttons here let exactly that mistake
   * happen once already (a stray Credit silently corrupted a real
   * account's balance — see accounts.service.ts's postTransaction() for
   * the matching backend guard, now the authoritative enforcement; this
   * is the UI-side half so staff never see the option in the first
   * place). */
  isLoanAccountType(type: string | null | undefined): boolean {
    return !!type && LOAN_TYPE_VALUES.includes(type);
  }

  /** Whole-day-boundary overdue check — same convention as account-detail's
   * own dueDateStatus() (a due date of "today" reads as not-yet-overdue,
   * not a stray off-by-one from time-of-day components not lining up). */
  dueDateStatus(dueDate: string | Date | null | undefined): { overdue: boolean; days: number } | null {
    if (!dueDate) return null;
    const due = new Date(dueDate); due.setHours(0, 0, 0, 0);
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const days = Math.round((due.getTime() - today.getTime()) / 86400000);
    return { overdue: days < 0, days: Math.abs(days) };
  }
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

  get typeSelectOptions(): SearchSelectOption[] {
    return [
      { value: 'ALL', label: this.translate.instant('GLOBAL_LOANS.STATUS_ALL') },
      ...this.typeOptions.map((f) => ({ value: f, label: this.accountTypeLabel(f) })),
    ];
  }

  get statusSelectOptions(): SearchSelectOption[] {
    return this.statusOptions.map((s) => ({ value: s, label: s === '' ? this.translate.instant('COMMON.FILTERS.ALL') : this.accountStatusLabel(s) }));
  }
  showTxnModal = false; activeTxnType: TxnType = 'CREDIT'; activeTxnAccount: any = null;
  // The Open-Account form is the customer-profile one, hosted here in
  // standalone mode — see CustomerAccountsComponent.standalone. Driving it by
  // handle rather than a visible-flag keeps its open/reset logic in the one
  // place that owns the form.
  @ViewChild('accountForm') accountForm?: CustomerAccountsComponent;

  openAccountForm() { this.accountForm?.openCreateDialog(); }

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

  // A dropdown also reports its value when it first settles; only a real
  // change of filter should fetch the list again.
  setFilter(f: string) { if (f === this.activeFilter) return; this.activeFilter = f; this.persistFilters(); this.fetch(); }
  setStatusFilter(s: string) { if (s === this.statusFilter) return; this.statusFilter = s; this.persistFilters(); this.fetch(); }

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
