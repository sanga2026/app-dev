import { Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpParams } from '@angular/common/http';
import { RouterModule } from '@angular/router';
import { Subject, takeUntil } from 'rxjs';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { TooltipModule } from 'primeng/tooltip';
import { AuthService } from '../auth/auth.service';
import { BankFilterComponent } from '../../shared/components/ui/bank-filter/bank-filter.component';
import { BranchFilterComponent } from '../../shared/components/ui/branch-filter/branch-filter.component';
import { LoadingSkeletonComponent } from '../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { RecordCountComponent } from '../../shared/components/ui/record-count/record-count.component';
import { CopyButtonComponent } from '../../shared/components/ui/copy-button/copy-button.component';
import { toExclusiveDateTo } from '../../shared/utils/format.util';
import { accountTypeLabel } from '../../shared/constants/account-type-options.constant';
import { downloadFile } from '../../shared/utils/file-download.util';
import { extractErrorMessage } from '../../shared/utils/error.util';
import { DATE_RANGE_PRESETS, resolveDateRangePreset } from '../../shared/utils/date-range-presets.util';
import { InfiniteScrollDirective } from '../../shared/directives/infinite-scroll.directive';
import { GlobalSettingsService } from '../../core/services/global-settings.service';
import { ButtonComponent } from '../../shared/components/ui/button/button.component';

type ReportTab = 'INTEREST' | 'LOAN_INTEREST' | 'NPA' | 'BALANCE_CONFIRMATION';

/**
 * Bank-wide/branch-wide oversight & compliance reports for a CA/auditor/tax
 * filer — Bank Admin (own bank) and Branch Manager (own branch), per the
 * `reports` permission key. Distinct from the per-account Statement/
 * Passbook/CSV download already on Account Detail (a teller/customer-facing
 * single-account document) — this page is bulk, multi-account documents.
 * Download is hidden for anyone without `reports:export` (Branch Manager
 * views every tab on-screen but can't download — matches the seeded matrix).
 */
@Component({
  selector: 'app-reports',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, RouterModule, TooltipModule, BankFilterComponent, BranchFilterComponent, LoadingSkeletonComponent, RecordCountComponent, CopyButtonComponent, InfiniteScrollDirective, ButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './reports.component.html',
})
export class ReportsComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private authService = inject(AuthService);
  private messageService = inject(MessageService);
  private globalSettings = inject(GlobalSettingsService);
  private translate = inject(TranslateService);
  readonly cdr = inject(ChangeDetectorRef);
  private destroy$ = new Subject<void>();

  accountTypeLabel(value: string | null | undefined): string { return accountTypeLabel(value, this.translate); }
  readonly presets = DATE_RANGE_PRESETS;

  isPlatformViewer = false;
  myBankId: string | null = null;
  tab: ReportTab = 'INTEREST';
  canExport = false;

  selectedBankId: string | null = null;
  selectedBranchId: string | null = null;
  selectedPreset = 'CURRENT_FY';
  customFrom: string | null = null;
  customTo: string | null = null;

  isLoading = false;
  isDownloading = false;

  interestData: any[] = [];
  interestGrandTotal = 0;
  loanInterestData: any[] = [];
  loanInterestGrandTotal = { interestPaid: 0, principalPaid: 0 };
  npaData: any[] = [];

  // Each report tab's full dataset (bounded by the selected scope/date
  // range) is fetched in one request — Grand Total and CSV export both need
  // the complete set regardless. What's RENDERED on screen is paginated
  // client-side off that already-fetched array, platform-page-size at a
  // time, instead of dumping potentially hundreds of rows into the DOM at
  // once — same "X of Y + load more" convention every other list in the
  // app follows, just sliced locally since there's nothing more to fetch.
  readonly pageSize = this.globalSettings.getDefaultPageSize();
  visibleCount = this.pageSize;

  get currentTabData(): any[] {
    return this.tab === 'INTEREST' ? this.interestData
      : this.tab === 'LOAN_INTEREST' ? this.loanInterestData
      : this.tab === 'NPA' ? this.npaData
      : [];
  }
  get hasMoreVisible(): boolean {
    return this.visibleCount < this.currentTabData.length;
  }
  loadMoreVisible() {
    this.visibleCount = Math.min(this.visibleCount + this.pageSize, this.currentTabData.length);
    this.cdr.markForCheck();
  }

  // Balance Confirmation tab
  accountSearchQuery = '';
  accountSearchResults: any[] = [];
  selectedAccount: any = null;
  asOfDate: string = new Date().toISOString().slice(0, 10);
  readonly today = new Date().toISOString().slice(0, 10);
  private searchTimer: any;

  branchFilterBankId(): string | null {
    return this.isPlatformViewer ? this.selectedBankId : this.myBankId;
  }

  ngOnInit() {
    const profile = this.authService.getUserProfile();
    this.isPlatformViewer = !profile?.bankId;
    this.myBankId = profile?.bankId ?? null;
    this.canExport = this.authService.hasPermission('reports', 'export');
    this.fetchCurrentTab();
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  setTab(tab: ReportTab) {
    if (this.tab === tab) return;
    this.tab = tab;
    this.fetchCurrentTab();
  }

  onScopeChange() {
    this.fetchCurrentTab();
  }

  selectPreset(key: string) {
    this.selectedPreset = key;
    if (key !== 'CUSTOM') this.fetchCurrentTab();
  }

  applyCustomRange() {
    if (this.customFrom && this.customTo) this.fetchCurrentTab();
  }

  private resolvedRange(): { dateFrom?: string; dateTo?: string } {
    const range = this.selectedPreset === 'CUSTOM'
      ? { dateFrom: this.customFrom, dateTo: this.customTo }
      : resolveDateRangePreset(this.selectedPreset);
    return {
      dateFrom: range.dateFrom ? `${range.dateFrom}T00:00:00` : undefined,
      dateTo: range.dateTo ? toExclusiveDateTo(range.dateTo) : undefined,
    };
  }

  private baseParams(): HttpParams {
    let params = new HttpParams();
    if (this.selectedBankId) params = params.set('bankId', this.selectedBankId);
    if (this.selectedBranchId) params = params.set('branchId', this.selectedBranchId);
    return params;
  }

  fetchCurrentTab() {
    if (this.tab === 'BALANCE_CONFIRMATION') return;
    this.isLoading = true;
    this.visibleCount = this.pageSize;
    this.cdr.markForCheck();

    let params = this.baseParams();
    if (this.tab !== 'NPA') {
      const { dateFrom, dateTo } = this.resolvedRange();
      if (dateFrom) params = params.set('dateFrom', dateFrom);
      if (dateTo) params = params.set('dateTo', dateTo);
    }

    const path = this.tab === 'INTEREST' ? '/reports/interest-summary'
      : this.tab === 'LOAN_INTEREST' ? '/reports/loan-interest-summary'
      : '/reports/npa';

    this.http.get<any>(path, { params })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => {
          if (this.tab === 'INTEREST') { this.interestData = r.data; this.interestGrandTotal = r.grandTotal; }
          else if (this.tab === 'LOAN_INTEREST') { this.loanInterestData = r.data; this.loanInterestGrandTotal = r.grandTotal; }
          else { this.npaData = r.data; }
          this.isLoading = false;
          this.cdr.markForCheck();
        },
        error: (err) => {
          this.isLoading = false;
          this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.TOAST.REPORT_LOAD_FAILED'), detail: extractErrorMessage(err) });
          this.cdr.markForCheck();
        },
      });
  }

  async downloadPdf() {
    const path = this.tab === 'INTEREST' ? '/reports/interest-summary/export'
      : this.tab === 'LOAN_INTEREST' ? '/reports/loan-interest-summary/export'
      : '/reports/npa/export';
    const filename = this.tab === 'INTEREST' ? 'interest-summary.pdf'
      : this.tab === 'LOAN_INTEREST' ? 'loan-interest-summary.pdf'
      : 'npa-overdue-report.pdf';

    let params = this.baseParams();
    if (this.tab !== 'NPA') {
      const { dateFrom, dateTo } = this.resolvedRange();
      if (dateFrom) params = params.set('dateFrom', dateFrom);
      if (dateTo) params = params.set('dateTo', dateTo);
    }

    this.isDownloading = true;
    this.cdr.markForCheck();
    try {
      await downloadFile(this.http, path, params, filename);
    } catch (err) {
      this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.TOAST.DOWNLOAD_FAILED'), detail: extractErrorMessage(err) });
    } finally {
      this.isDownloading = false;
      this.cdr.markForCheck();
    }
  }

  async downloadLoanCertificate(row: any) {
    const { dateFrom, dateTo } = this.resolvedRange();
    let params = new HttpParams();
    if (dateFrom) params = params.set('dateFrom', dateFrom);
    if (dateTo) params = params.set('dateTo', dateTo);
    this.isDownloading = true;
    this.cdr.markForCheck();
    try {
      await downloadFile(this.http, `/reports/loan-interest-summary/${row.loanId}/certificate`, params, `loan-interest-certificate-${row.loanNumber}.pdf`);
    } catch (err) {
      this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.TOAST.DOWNLOAD_FAILED'), detail: extractErrorMessage(err) });
    } finally {
      this.isDownloading = false;
      this.cdr.markForCheck();
    }
  }

  // ── Balance Confirmation ──
  onAccountSearch() {
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => {
      if (!this.accountSearchQuery.trim()) { this.accountSearchResults = []; this.cdr.markForCheck(); return; }
      let params = this.baseParams().set('search', this.accountSearchQuery).set('limit', 10).set('offset', 0);
      this.http.get<any>('/accounts', { params })
        .pipe(takeUntil(this.destroy$))
        .subscribe({
          next: (r) => { this.accountSearchResults = r.data ?? []; this.cdr.markForCheck(); },
          error: () => { this.accountSearchResults = []; this.cdr.markForCheck(); },
        });
    }, 300);
  }

  pickAccount(account: any) {
    this.selectedAccount = account;
    this.accountSearchResults = [];
    this.accountSearchQuery = `${account.accountNumber} — ${account.customer?.firstName ?? ''} ${account.customer?.lastName ?? ''}`.trim();
    this.cdr.markForCheck();
  }

  clearSelectedAccount() {
    this.selectedAccount = null;
    this.accountSearchQuery = '';
    this.cdr.markForCheck();
  }

  async downloadBalanceConfirmation() {
    if (!this.selectedAccount || !this.asOfDate) return;
    const params = new HttpParams().set('accountId', this.selectedAccount.id).set('asOfDate', this.asOfDate);
    this.isDownloading = true;
    this.cdr.markForCheck();
    try {
      await downloadFile(this.http, '/reports/balance-confirmation', params, `balance-confirmation-${this.selectedAccount.accountNumber}.pdf`);
    } catch (err) {
      this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.TOAST.DOWNLOAD_FAILED'), detail: extractErrorMessage(err) });
    } finally {
      this.isDownloading = false;
      this.cdr.markForCheck();
    }
  }

  /** Same branch-scoped-vs-admin route split used across the app (see
   * loan-application-detail's customerLink) — this page is reachable by a
   * Branch Manager too, who can't use the /banks/... admin routes. */
  customerLink(row: { customerId?: string | null; bankId?: string | null; branchId?: string | null }): any[] | null {
    if (!row.customerId) return null;
    const isBranchScoped = !!this.authService.getUserProfile()?.branchId;
    if (isBranchScoped) return ['/branch/customers', row.customerId];
    if (!row.bankId || !row.branchId) return null;
    return ['/banks', row.bankId, 'branches', row.branchId, 'customers', row.customerId];
  }

  accountLink(row: { accountId?: string | null; bankId?: string | null; branchId?: string | null }): any[] | null {
    if (!row.accountId) return null;
    const isBranchScoped = !!this.authService.getUserProfile()?.branchId;
    if (isBranchScoped) return ['/branch/accounts', row.accountId];
    if (!row.bankId || !row.branchId) return null;
    return ['/banks', row.bankId, 'branches', row.branchId, 'accounts', row.accountId];
  }

  loanLink(row: { loanId?: string | null }): any[] | null {
    return row.loanId ? ['/loans', row.loanId] : null;
  }

  get loanLinkQueryParams(): { from: string } {
    const isBranchScoped = !!this.authService.getUserProfile()?.branchId;
    return { from: isBranchScoped ? 'branch-loans' : 'reports' };
  }
}
