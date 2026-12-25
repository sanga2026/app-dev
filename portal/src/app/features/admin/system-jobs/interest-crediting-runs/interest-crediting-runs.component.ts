import { Component, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Router } from '@angular/router';
import { openRunAccount, openRunLoan, RunLine } from '../run-links';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { BankFilterComponent } from '../../../../shared/components/ui/bank-filter/bank-filter.component';
import { BranchFilterComponent } from '../../../../shared/components/ui/branch-filter/branch-filter.component';
import { InfiniteScrollDirective } from '../../../../shared/directives/infinite-scroll.directive';
import { RecordCountComponent } from '../../../../shared/components/ui/record-count/record-count.component';
import { AuthService } from '../../../auth/auth.service';
import { GlobalSettingsService } from '../../../../core/services/global-settings.service';
import { ButtonComponent } from '../../../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../../../shared/components/ui/modal-shell/modal-shell.component';
import { accountTypeLabel } from '../../../../shared/constants/account-type-options.constant';
import { frequencyLabel } from '../../../../shared/utils/format.util';

/**
 * Recent-runs history + filters + line-item drill-down for the Automatic
 * Interest Crediting job — split out from the System Jobs overview page
 * (which now only shows the schedule card + a "View Recent Runs" link here)
 * so the schedule config isn't buried under a long, ever-growing run list.
 */
@Component({
  selector: 'app-interest-crediting-runs',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, BankFilterComponent, BranchFilterComponent, InfiniteScrollDirective, RecordCountComponent, ButtonComponent, ModalShellComponent],
  templateUrl: './interest-crediting-runs.component.html',
})
export class InterestCreditingRunsComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly msg = inject(MessageService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);
  private readonly translate = inject(TranslateService);
  private readonly globalSettings = inject(GlobalSettingsService);

  /** "FIXED_DEPOSIT" -> "Fixed Deposit" — same translated vocabulary the
   * account-detail page uses, so a run line item reads like the rest of the
   * app rather than showing the raw backend enum. */
  accountTypeLabel(value: string | null | undefined): string { return accountTypeLabel(value, this.translate); }
  /** "MONTHLY" -> "Monthly" — see format.util.ts's frequencyLabel. */
  frequencyLabel(value: string | null | undefined): string { return frequencyLabel(value, this.translate); }

  readonly ownBankId: string | null = this.authService.getUserProfile()?.bankId ?? null;
  readonly isPlatformTier = !this.ownBankId;

  goBack() { this.router.navigate(['/system-jobs']); }

  readonly ownBranchId: string | null = this.authService.getUserProfile()?.branchId ?? null;
  /** Run details → the account (and its transactions) or the loan. */
  goAccount(d: RunLine, txn = false) { this.selectedRun = null; openRunAccount(this.router, this.ownBranchId, d, this.router.url, txn); }
  goLoan(d: RunLine) { this.selectedRun = null; openRunLoan(this.router, d, this.router.url); }

  interestRuns: any[] = [];
  loadingRuns = false;
  runsTotal = 0;
  readonly runsLimit = this.globalSettings.getDefaultPageSize();
  private runsOffset = 0;

  filterBankId: string | null = null;
  filterBranchId: string | null = null;
  filterDateFrom: string | null = InterestCreditingRunsComponent.daysAgo(7);
  filterDateTo: string | null = InterestCreditingRunsComponent.daysAgo(0);

  // Local calendar date, NOT toISOString().slice(0,10) — that normalizes to
  // UTC first, which silently shifts "today" back a day for any timezone
  // ahead of UTC (e.g. IST) during the first ~5.5 hours after local midnight.
  private static daysAgo(days: number): string {
    const d = new Date();
    d.setDate(d.getDate() - days);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  get hasMoreRuns(): boolean {
    return this.interestRuns.length < this.runsTotal;
  }

  ngOnInit() {
    this.loadInterestRuns();
  }

  onBankFilterChange(bankId: string | null) {
    this.filterBankId = bankId;
    this.filterBranchId = null;
    this.onFilterChange();
  }

  hasActiveFilters(): boolean {
    return !!this.filterBankId || !!this.filterBranchId
      || this.filterDateFrom !== InterestCreditingRunsComponent.daysAgo(7)
      || this.filterDateTo !== InterestCreditingRunsComponent.daysAgo(0);
  }

  clearFilters() {
    this.filterBankId = null;
    this.filterBranchId = null;
    this.filterDateFrom = InterestCreditingRunsComponent.daysAgo(7);
    this.filterDateTo = InterestCreditingRunsComponent.daysAgo(0);
    this.onFilterChange();
  }

  onFilterChange() {
    this.runsOffset = 0;
    this.interestRuns = [];
    this.loadInterestRuns();
  }

  loadInterestRuns(loadMore = false) {
    this.loadingRuns = true;
    const offset = loadMore ? this.runsOffset : 0;
    let params = new HttpParams().set('limit', this.runsLimit).set('offset', offset);
    if (this.isPlatformTier) {
      if (this.filterBranchId) params = params.set('branchId', this.filterBranchId);
      else if (this.filterBankId) params = params.set('bankId', this.filterBankId);
    }
    if (this.filterDateFrom) params = params.set('dateFrom', new Date(this.filterDateFrom + 'T00:00:00').toISOString());
    if (this.filterDateTo) params = params.set('dateTo', new Date(this.filterDateTo + 'T23:59:59.999').toISOString());

    this.http.get<any>('/accounts/interest-crediting-runs', { params }).subscribe({
      next: (r) => {
        const data = r.data ?? r ?? [];
        this.interestRuns = loadMore ? [...this.interestRuns, ...data] : data;
        this.runsTotal = r.total ?? this.interestRuns.length;
        this.runsOffset = this.interestRuns.length;
        this.loadingRuns = false;
        this.cdr.detectChanges();
      },
      error: () => { this.loadingRuns = false; this.cdr.detectChanges(); },
    });
  }

  // ── Run detail drill-down — same shape as before the page split. ──
  selectedRun: any = null;
  loadingRunDetail = false;

  readonly detailPageSize = 5;
  depositsPage = 0;
  loansPage = 0;

  openRunDetail(run: any) {
    this.selectedRun = null;
    this.loadingRunDetail = true;
    this.depositsPage = 0;
    this.loansPage = 0;
    this.http.get<any>(`/accounts/interest-crediting-runs/${run.id}`).subscribe({
      next: (r) => {
        this.selectedRun = r.data ?? r;
        this.loadingRunDetail = false;
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.loadingRunDetail = false;
        this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('INTEREST_CREDITING_RUNS.TOASTS.LOAD_DETAIL_FAILED') });
        this.cdr.detectChanges();
      },
    });
  }

  closeRunDetail() { this.selectedRun = null; this.cdr.detectChanges(); }

  get selectedRunDeposits(): any[] {
    return (this.selectedRun?.details ?? []).filter((d: any) => d.type === 'DEPOSIT');
  }
  get selectedRunLoans(): any[] {
    return (this.selectedRun?.details ?? []).filter((d: any) => d.type === 'LOAN');
  }

  get pagedDeposits(): any[] {
    const start = this.depositsPage * this.detailPageSize;
    return this.selectedRunDeposits.slice(start, start + this.detailPageSize);
  }
  get pagedLoans(): any[] {
    const start = this.loansPage * this.detailPageSize;
    return this.selectedRunLoans.slice(start, start + this.detailPageSize);
  }

  get depositsTotalPages(): number { return Math.max(1, Math.ceil(this.selectedRunDeposits.length / this.detailPageSize)); }
  get loansTotalPages(): number { return Math.max(1, Math.ceil(this.selectedRunLoans.length / this.detailPageSize)); }

  prevDepositsPage() { if (this.depositsPage > 0) this.depositsPage--; }
  nextDepositsPage() { if (this.depositsPage < this.depositsTotalPages - 1) this.depositsPage++; }
  prevLoansPage() { if (this.loansPage > 0) this.loansPage--; }
  nextLoansPage() { if (this.loansPage < this.loansTotalPages - 1) this.loansPage++; }
}
