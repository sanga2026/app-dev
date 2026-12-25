import {
  Component, Input, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, ActivatedRoute, RouterModule } from '@angular/router';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { TooltipModule } from 'primeng/tooltip';
import { AuthService } from '../auth/auth.service';
import { RealtimeService } from '../../core/services/realtime.service';
import { GlobalSettingsService } from '../../core/services/global-settings.service';
import { readListFilters, writeListFilters } from '../../core/utils/list-filter-sync.util';
import { InfiniteScrollDirective } from '../../shared/directives/infinite-scroll.directive';
import { LoadingSkeletonComponent } from '../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { BankFilterComponent } from '../../shared/components/ui/bank-filter/bank-filter.component';
import { BranchFilterComponent } from '../../shared/components/ui/branch-filter/branch-filter.component';
import { DateRangeFilterComponent, DateRange } from '../../shared/components/ui/date-range-filter/date-range-filter.component';
import { toExclusiveDateTo } from '../../shared/utils/format.util';
import { accountTypeLabel, accountStatusLabel, LOAN_TYPE_VALUES } from '../../shared/constants/account-type-options.constant';
import { txnChannelLabel } from '../../shared/constants/transaction-channel-options.constant';
import { RecordCountComponent } from '../../shared/components/ui/record-count/record-count.component';
import { ReportDownloadMenuComponent } from '../../shared/components/ui/report-download-menu/report-download-menu.component';
import { SearchSelectComponent, SearchSelectOption } from '../../shared/components/ui/search-select/search-select.component';
import { AccountCountCardsComponent, AccountCardFilter, AccountCounts } from '../../shared/components/accounts/account-count-cards/account-count-cards.component';
import { TransactionSummaryCardsComponent, TxnCardFilter, TxnSummary } from '../../shared/components/accounts/transaction-summary-cards/transaction-summary-cards.component';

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
  imports: [CommonModule, FormsModule, TranslateModule, TooltipModule, RouterModule, InfiniteScrollDirective, LoadingSkeletonComponent, BankFilterComponent, BranchFilterComponent, DateRangeFilterComponent, RecordCountComponent, ReportDownloadMenuComponent, SearchSelectComponent, AccountCountCardsComponent, TransactionSummaryCardsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './global-accounting.component.html',
  // Fills the height <main>'s wrapper gives it, so the TABLE keeps the only
  // scrollbar (it is the infinite-scroll root) and the page itself does not
  // add a second one. Scoped to this component.
  host: { class: 'block h-full' },
})
export class GlobalAccountingComponent implements OnInit, OnDestroy {
  // Set when embedded as Branch Detail's "Accounting" tab (see
  // BranchDetailComponent) instead of routed at /accounting — pins the view
  // to one specific branch and hides the bank/branch pickers, same
  // isPlatformViewer/isBranchScoped-driven mechanism global-loans.component
  // uses for the identical embedding.
  @Input() lockedBankId: string | null = null;
  @Input() lockedBranchId: string | null = null;
  isBranchScoped = false;

  /** True when embedded as a tab (see doc comment above) rather than routed
   * as its own page — drives the heading tier: a real standalone page keeps
   * .page-title, but embedded as a tab this is a section within someone
   * else's detail page and must read at .section-title like every other
   * tab heading in the app. */
  get isEmbedded(): boolean {
    return !!(this.lockedBankId || this.lockedBranchId);
  }

  private authService = inject(AuthService);
  private http = inject(HttpClient);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private globalSettings = inject(GlobalSettingsService);
  private translate = inject(TranslateService);
  private realtimeService = inject(RealtimeService);
  readonly cdr = inject(ChangeDetectorRef);
  accountTypeLabel(value: string | null | undefined): string { return accountTypeLabel(value, this.translate); }
  accountStatusLabel(value: string | null | undefined): string { return accountStatusLabel(value, this.translate); }

  /** Same "is this account type a loan" check as branch-accounts' own copy. */
  isLoanAccountType(type: string | null | undefined): boolean {
    return !!type && LOAN_TYPE_VALUES.includes(type);
  }

  /** Same whole-day-boundary overdue convention as account-detail's own
   * dueDateStatus()/branch-accounts' copy of it. */
  dueDateStatus(dueDate: string | Date | null | undefined): { overdue: boolean; days: number } | null {
    if (!dueDate) return null;
    const due = new Date(dueDate); due.setHours(0, 0, 0, 0);
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const days = Math.round((due.getTime() - today.getTime()) / 86400000);
    return { overdue: days < 0, days: Math.abs(days) };
  }
  txnChannelLabel(value: string | null | undefined): string { return txnChannelLabel(value, this.translate); }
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
  /** Card filters: accounts DORMANT/RESTRICTED/MATURING, transactions CLEAN/REVERSED. */
  accountFlag = '';
  txnFlag = '';
  accountCounts: AccountCounts | null = null;
  txnSummary: TxnSummary | null = null;
  private profileBranchId: string | null = null;
  get accountCardState(): AccountCardFilter & { search?: string } {
    return { status: this.accountStatus, flag: this.accountFlag, search: this.state.searchQuery };
  }
  get txnCardState(): TxnCardFilter & { search?: string } {
    return { type: this.txnType, flag: this.txnFlag };
  }
  readonly txnTypeFilters = ['', 'CREDIT', 'DEBIT'];

  get txnTypeSelectOptions(): SearchSelectOption[] {
    return this.txnTypeFilters.map((t) => ({
      value: t,
      label: this.translate.instant(t === '' ? 'GLOBAL_ACCOUNTING.ALL_TXN_TYPES' : (t === 'CREDIT' ? 'GLOBAL_ACCOUNTING.DEPOSITS_LABEL' : 'GLOBAL_ACCOUNTING.WITHDRAWALS_LABEL')),
    }));
  }
  get accountTypeSelectOptions(): SearchSelectOption[] {
    return [
      { value: '', label: this.translate.instant('GLOBAL_ACCOUNTING.ALL_TYPES') },
      ...this.accountTypeOptions.map((t) => ({ value: t, label: this.accountTypeLabel(t) })),
    ];
  }
  get accountStatusSelectOptions(): SearchSelectOption[] {
    return [
      { value: '', label: this.translate.instant('GLOBAL_ACCOUNTING.ALL_STATUSES') },
      ...this.accountStatuses.map((s) => ({ value: s, label: this.accountStatusLabel(s) })),
    ];
  }

  // isLoading/isLoadingMore are deliberately separate — a "load more" append
  // must never flip isLoading, or the template's data-driven table wrapper
  // (gated on `!state.isLoading && state.data.length > 0`) tears the table
  // (and its independent scroll box) down and rebuilds it mid-append,
  // resetting scroll position back to the top. Real bug, reported live.
  state = { data: [] as any[], limit: this.globalSettings.getDefaultPageSize(), offset: 0, hasMore: true, isLoading: false, isLoadingMore: false, searchQuery: '', total: 0 };

  branchFilterBankId(): string | null {
    return this.isPlatformViewer ? this.selectedBankId : this.myBankId;
  }

  ngOnInit() {
    const profile = this.authService.getUserProfile();
    this.isPlatformViewer = !profile?.bankId;
    this.myBankId = profile?.bankId ?? null;
    this.profileBranchId = profile?.branchId ?? null;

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
    if (qp['accountFlag']) { this.accountFlag = qp['accountFlag']; this.tab = 'ACCOUNTS'; }
    if (qp['txnFlag']) { this.txnFlag = qp['txnFlag']; this.tab = 'TRANSACTIONS'; }
    // Arriving from a dashboard chart click always means "show me
    // transactions" regardless of which tab was last open.
    if (qp['dateFrom'] || qp['dateTo']) this.tab = 'TRANSACTIONS';

    // Embedded-in-Branch-Detail override — takes final precedence over
    // whatever the profile/query-params resolved above.
    if (this.lockedBankId) {
      this.isPlatformViewer = false;
      this.isBranchScoped = true;
      this.myBankId = this.lockedBankId;
      this.selectedBankId = this.lockedBankId;
      this.selectedBranchId = this.lockedBranchId;
    }

    this.searchSubject.pipe(takeUntil(this.destroy$), debounceTime(400), distinctUntilChanged()).subscribe((q) => {
      this.state.searchQuery = q;
      this.persistFilters();
      this.fetch(false);
      this.fetchCards();
    });

    this.loadAccountTypeOptions();
    this.fetch(false);
    this.fetchCards();

    this.realtimeService.onResource(['accounts', 'transactions'])
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe((event) => {
        if ((event.resource === 'accounts' && this.tab !== 'ACCOUNTS') || (event.resource === 'transactions' && this.tab !== 'TRANSACTIONS')) return;
        const bankId = this.isPlatformViewer ? this.selectedBankId : this.myBankId;
        if (!bankId || !event.bankId || event.bankId === bankId) { this.fetch(false); this.fetchCards(); }
      });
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
      accountFlag: this.accountFlag,
      txnFlag: this.txnFlag,
    });
  }

  onDateRangeChange(range: DateRange) {
    this.dateFrom = range.dateFrom;
    this.dateTo = range.dateTo;
    this.persistFilters();
    this.fetch(false);
    this.fetchCards();
  }

  onAccountTypeChange(v: string) {
    this.accountType = v;
    this.persistFilters();
    this.fetch(false);
    this.fetchCards();
  }

  onAccountStatusChange(v: string) {
    this.accountStatus = v;
    this.accountFlag = '';
    this.persistFilters();
    this.fetch(false);
  }

  setTxnTypeFilter(t: string) {
    this.txnType = t;
    this.txnFlag = '';
    this.persistFilters();
    this.fetch(false);
  }

  applyAccountCard(f: AccountCardFilter) {
    this.accountStatus = f.status; this.accountFlag = f.flag; this.state.searchQuery = '';
    this.persistFilters(); this.fetch(false);
  }

  applyTxnCard(f: TxnCardFilter) {
    this.txnType = f.type; this.txnFlag = f.flag;
    this.persistFilters(); this.fetch(false);
  }

  /**
   * Cards for the open tab. A branch view (or a branch's tab at head
   * office) uses that branch's routes; head office uses the bank-wide ones.
   * The platform sees cards only once a bank is picked under a support grant.
   */
  fetchCards() {
    let base: string;
    let params = new HttpParams();
    if (this.isBranchScoped) {
      const branchId = this.selectedBranchId || this.profileBranchId;
      if (!this.myBankId || !branchId) return;
      base = `/banks/${this.myBankId}/branches/${branchId}`;
    } else {
      const bankId = this.isPlatformViewer ? this.selectedBankId : this.myBankId;
      if (!bankId) { this.accountCounts = null; this.txnSummary = null; return; }
      base = '';
      if (this.isPlatformViewer) params = params.set('bankId', bankId);
      if (this.selectedBranchId) params = params.set('branchId', this.selectedBranchId);
    }
    if (this.tab === 'ACCOUNTS') {
      if (this.accountType) params = params.set('accountType', this.accountType);
      this.http.get<any>(`${base}/accounts/counts`, { params }).pipe(takeUntil(this.destroy$))
        .subscribe({ next: (r) => { this.accountCounts = r.data ?? null; this.cdr.detectChanges(); }, error: () => {} });
    } else {
      if (this.state.searchQuery) params = params.set('search', this.state.searchQuery);
      if (this.dateFrom) params = params.set('dateFrom', this.dateFrom + 'T00:00:00');
      if (this.dateTo)   params = params.set('dateTo', toExclusiveDateTo(this.dateTo));
      this.http.get<any>(`${base}/transactions/summary`, { params }).pipe(takeUntil(this.destroy$))
        .subscribe({ next: (r) => { this.txnSummary = r.data ?? null; this.cdr.detectChanges(); }, error: () => {} });
    }
  }

  setTab(t: Tab) {
    if (this.tab === t) return;
    this.tab = t;
    this.persistFilters();
    this.fetch(false);
    this.fetchCards();
  }

  onSearch(event: Event) { this.searchSubject.next((event.target as HTMLInputElement).value); }
  onBankFilterChange(bankId: string | null) {
    this.selectedBankId = bankId;
    this.selectedBranchId = null;
    this.accountType = ''; // the previous bank's selected type may not exist for the new one
    this.persistFilters();
    this.loadAccountTypeOptions();
    this.fetch(false);
    this.fetchCards();
  }
  onBranchFilterChange(branchId: string | null) { this.selectedBranchId = branchId; this.persistFilters(); this.fetch(false); this.fetchCards(); }

  hasActiveFilters(): boolean {
    return !!this.state.searchQuery || !!this.selectedBankId || !!this.selectedBranchId
      || !!this.dateFrom || !!this.dateTo || !!this.accountType || !!this.accountStatus || !!this.txnType
      || !!this.accountFlag || !!this.txnFlag;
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
    this.accountFlag = '';
    this.txnFlag = '';
    this.persistFilters();
    this.fetch(false);
    this.fetchCards();
  }

  fetch(isLoadMore: boolean) {
    if (this.state.isLoading || this.state.isLoadingMore || (isLoadMore && !this.state.hasMore)) return;

    if (!isLoadMore) {
      this.state.offset = 0;
      this.state.data = [];
      this.state.hasMore = true;
    }

    if (isLoadMore) { this.state.isLoadingMore = true; } else { this.state.isLoading = true; }
    this.cdr.markForCheck();

    let params = new HttpParams().set('limit', this.state.limit.toString()).set('offset', this.state.offset.toString());
    if (this.state.searchQuery) params = params.set('search', this.state.searchQuery);
    if (this.selectedBankId) params = params.set('bankId', this.selectedBankId);
    if (this.selectedBranchId) params = params.set('branchId', this.selectedBranchId);
    if (this.tab === 'TRANSACTIONS') {
      if (this.dateFrom) params = params.set('dateFrom', this.dateFrom + 'T00:00:00');
      if (this.dateTo)   params = params.set('dateTo', toExclusiveDateTo(this.dateTo));
      if (this.txnType)  params = params.set('type', this.txnType);
      if (this.txnFlag)  params = params.set('flag', this.txnFlag);
    } else {
      if (this.accountType)   params = params.set('accountType', this.accountType);
      if (this.accountStatus) params = params.set('status', this.accountStatus);
      if (this.accountFlag)   params = params.set('flag', this.accountFlag);
    }

    const path = this.tab === 'ACCOUNTS' ? '/accounts' : '/transactions';

    this.http.get<any>(path, { params })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.state.isLoading = false; this.state.isLoadingMore = false; this.cdr.detectChanges(); }))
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
    if (this.txnFlag)  params = params.set('flag', this.txnFlag);
    return params;
  };

  navigate(acc: any) {
    // The target route lives under /banks/... for routing reasons only
    // (shared AccountDetailComponent) — without `from`, the sidebar would
    // jump to "Banks" instead of staying on "Accounting".
    this.router.navigate(['/banks', acc.bankId, 'branches', acc.branchId, 'accounts', acc.id], { queryParams: { from: '/accounting' } });
  }

  /** Same branch-scoped-vs-admin route split navigate() itself uses above. */
  customerLink(row: any): any[] {
    const customerId = row.customerId ?? row.customer?.id;
    const bankId = row.bankId ?? row.bank?.id;
    const branchId = row.branchId ?? row.branch?.id;
    return this.isBranchScoped
      ? ['/branch/customers', customerId]
      : ['/banks', bankId, 'branches', branchId, 'customers', customerId];
  }

  branchLink(row: any): any[] | null {
    const bankId = row.bankId ?? row.bank?.id;
    const branchId = row.branchId ?? row.branch?.id;
    if (this.isBranchScoped || !bankId || !branchId) return null;
    return ['/banks', bankId, 'branches', branchId];
  }

  bankLink(row: any): any[] | null {
    const bankId = row.bankId ?? row.bank?.id;
    if (!this.isPlatformViewer || !bankId) return null;
    return ['/banks', bankId];
  }

  /** Transaction rows nest everything under `.account` instead of flat
   * fields — same link shapes as above, just read from that nested object. */
  txnAccountLink(t: any): any[] | null {
    const acc = t.account;
    if (!acc?.id || !acc?.bankId || !acc?.branchId) return null;
    return ['/banks', acc.bankId, 'branches', acc.branchId, 'accounts', acc.id];
  }

  txnCustomerLink(t: any): any[] | null {
    const acc = t.account;
    const customerId = acc?.customerId ?? acc?.customer?.id;
    if (!customerId) return null;
    return this.isBranchScoped
      ? ['/branch/customers', customerId]
      : acc?.bankId && acc?.branchId
        ? ['/banks', acc.bankId, 'branches', acc.branchId, 'customers', customerId]
        : null;
  }

  txnBankLink(t: any): any[] | null {
    const bankId = t.account?.bankId ?? t.account?.bank?.id;
    if (!this.isPlatformViewer || !bankId) return null;
    return ['/banks', bankId];
  }
}
