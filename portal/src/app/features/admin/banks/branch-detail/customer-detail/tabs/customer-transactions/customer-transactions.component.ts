import { Component, Input, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { DocumentTarget } from '../../../../../../../shared/components/ui/report-download-menu/report-download-menu.component';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, ActivatedRoute } from '@angular/router';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime } from 'rxjs/operators';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { AuthService } from '../../../../../../auth/auth.service';
import { RealtimeService } from '../../../../../../../core/services/realtime.service';
import { GlobalSettingsService } from '../../../../../../../core/services/global-settings.service';
import { InfiniteScrollDirective } from '../../../../../../../shared/directives/infinite-scroll.directive';
import { LoadingSkeletonComponent } from '../../../../../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { EmptyStateComponent } from '../../../../../../../shared/components/ui/empty-state/empty-state.component';
import { RecordCountComponent } from '../../../../../../../shared/components/ui/record-count/record-count.component';
import { ReportDownloadMenuComponent } from '../../../../../../../shared/components/ui/report-download-menu/report-download-menu.component';
import { SearchSelectComponent, SearchSelectOption } from '../../../../../../../shared/components/ui/search-select/search-select.component';

/**
 * A single customer's transaction history — every CREDIT/DEBIT posted
 * against ANY of their accounts (savings, current, loans, FDs, etc.), not
 * just one. Same filter/search/pagination pattern as BranchTransactionsComponent,
 * just scoped one level further down to a single customerId.
 */
@Component({
  selector: 'app-customer-transactions',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, InfiniteScrollDirective, LoadingSkeletonComponent, EmptyStateComponent, RecordCountComponent, ReportDownloadMenuComponent, SearchSelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './customer-transactions.component.html',
})
export class CustomerTransactionsComponent implements OnInit, OnDestroy {
  @Input() bankId!: string;
  @Input() branchId!: string;
  @Input() customerId!: string;

  private authService = inject(AuthService);
  private http = inject(HttpClient);
  private router = inject(Router);
  private route  = inject(ActivatedRoute);
  private realtimeService = inject(RealtimeService);
  private globalSettings = inject(GlobalSettingsService);
  private translate = inject(TranslateService);
  readonly cdr = inject(ChangeDetectorRef);
  private destroy$ = new Subject<void>();
  private searchTimer: any;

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

  ngOnInit() {
    this.fetch();

    // Live: a transaction posted against any of this customer's accounts
    // elsewhere (e.g. Account Detail page) appears here immediately.
    this.realtimeService.onResource(['transactions', 'accounts'])
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe(() => this.fetch());
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  onSearch() {
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.fetch(), 300);
  }

  hasActiveFilters(): boolean {
    return !!this.searchQuery || this.activeFilter !== 'ALL';
  }

  clearFilters() {
    this.searchQuery = '';
    this.activeFilter = 'ALL';
    this.fetch();
  }

  private _docTarget: DocumentTarget | null = null;
  /** Account summary and letter for this customer. */
  get docTarget(): DocumentTarget | null {
    if (!this.bankId || !this.customerId) return null;
    if (!this._docTarget || this._docTarget.customerId !== this.customerId) this._docTarget = { bankId: this.bankId, customerId: this.customerId };
    return this._docTarget;
  }

  get exportUrl(): string {
    return `/banks/${this.bankId}/branches/${this.branchId}/customers/${this.customerId}/transactions/export`;
  }

  buildExportParams = (): HttpParams => {
    let params = new HttpParams();
    if (this.searchQuery) params = params.set('search', this.searchQuery);
    if (this.activeFilter !== 'ALL') params = params.set('type', this.activeFilter);
    return params;
  };

  fetch(loadMore = false) {
    this.isLoading = true;
    const offset = loadMore ? this.offset : 0;
    let params = new HttpParams().set('limit', this.limit).set('offset', offset);
    if (this.searchQuery) params = params.set('search', this.searchQuery);
    if (this.activeFilter !== 'ALL') params = params.set('type', this.activeFilter);

    this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}/customers/${this.customerId}/transactions`, { params })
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

  openAccount(t: any) {
    if (!t.accountId) return;
    const isBranchScoped = !!this.authService.getUserProfile()?.branchId;
    const path = isBranchScoped
      ? ['/branch/accounts', t.accountId]
      : ['/banks', this.bankId, 'branches', this.branchId, 'accounts', t.accountId];
    // Same reasoning as customer-accounts.component.ts's openDetail() — without
    // `from`, the sidebar jumps to "Accounts" (or "Banks") instead of staying
    // on "Customers", since neither route is nested under this page. Forwards
    // the incoming `from` first (e.g. '/customers' when this customer-detail
    // page was itself reached from the global Customers list) so that origin
    // isn't silently overwritten by the hardcoded fallback.
    const from = this.route.snapshot.queryParams['from'] ?? (isBranchScoped ? '/branch/customers' : '/banks');
    this.router.navigate(path, { queryParams: { customerId: this.customerId, from } });
  }
}
