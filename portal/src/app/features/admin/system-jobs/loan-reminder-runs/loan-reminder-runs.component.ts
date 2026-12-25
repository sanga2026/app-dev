import { Component, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Router } from '@angular/router';
import { openRunAccount, openRunLoan, RunLine } from '../run-links';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { BankFilterComponent } from '../../../../shared/components/ui/bank-filter/bank-filter.component';
import { InfiniteScrollDirective } from '../../../../shared/directives/infinite-scroll.directive';
import { RecordCountComponent } from '../../../../shared/components/ui/record-count/record-count.component';
import { AuthService } from '../../../auth/auth.service';
import { GlobalSettingsService } from '../../../../core/services/global-settings.service';
import { ButtonComponent } from '../../../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../../../shared/components/ui/modal-shell/modal-shell.component';

/**
 * Recent-runs history + filters + line-item drill-down for the Loan Overdue
 * Reminder job — split out from the System Jobs overview page, same
 * rationale/shape as BillingReminderRunsComponent (see that file's doc
 * comment). No branch filter here — a run's own detail items are already
 * per-loan (accountId/loanNumber), not aggregated to branch level.
 */
@Component({
  selector: 'app-loan-reminder-runs',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, BankFilterComponent, InfiniteScrollDirective, RecordCountComponent, ButtonComponent, ModalShellComponent],
  templateUrl: './loan-reminder-runs.component.html',
})
export class LoanReminderRunsComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly msg = inject(MessageService);
  private readonly translate = inject(TranslateService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);
  private readonly globalSettings = inject(GlobalSettingsService);

  readonly ownBankId: string | null = this.authService.getUserProfile()?.bankId ?? null;
  readonly isPlatformTier = !this.ownBankId;

  goBack() { this.router.navigate(['/system-jobs']); }

  readonly ownBranchId: string | null = this.authService.getUserProfile()?.branchId ?? null;
  /** Run details → the account (and its transactions) or the loan. */
  goAccount(d: RunLine, txn = false) { this.selectedRun = null; openRunAccount(this.router, this.ownBranchId, d, this.router.url, txn); }
  goLoan(d: RunLine) { this.selectedRun = null; openRunLoan(this.router, d, this.router.url); }

  runs: any[] = [];
  loadingRuns = false;
  runsTotal = 0;
  readonly runsLimit = this.globalSettings.getDefaultPageSize();
  private runsOffset = 0;

  filterBankId: string | null = null;
  filterDateFrom: string | null = LoanReminderRunsComponent.daysAgo(7);
  filterDateTo: string | null = LoanReminderRunsComponent.daysAgo(0);

  private static daysAgo(days: number): string {
    const d = new Date();
    d.setDate(d.getDate() - days);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  get hasMoreRuns(): boolean {
    return this.runs.length < this.runsTotal;
  }

  ngOnInit() {
    this.loadRuns();
  }

  onBankFilterChange(bankId: string | null) {
    this.filterBankId = bankId;
    this.onFilterChange();
  }

  hasActiveFilters(): boolean {
    return !!this.filterBankId
      || this.filterDateFrom !== LoanReminderRunsComponent.daysAgo(7)
      || this.filterDateTo !== LoanReminderRunsComponent.daysAgo(0);
  }

  clearFilters() {
    this.filterBankId = null;
    this.filterDateFrom = LoanReminderRunsComponent.daysAgo(7);
    this.filterDateTo = LoanReminderRunsComponent.daysAgo(0);
    this.onFilterChange();
  }

  onFilterChange() {
    this.runsOffset = 0;
    this.runs = [];
    this.loadRuns();
  }

  loadRuns(loadMore = false) {
    this.loadingRuns = true;
    const offset = loadMore ? this.runsOffset : 0;
    let params = new HttpParams().set('limit', this.runsLimit).set('offset', offset);
    if (this.isPlatformTier && this.filterBankId) params = params.set('bankId', this.filterBankId);
    if (this.filterDateFrom) params = params.set('dateFrom', new Date(this.filterDateFrom + 'T00:00:00').toISOString());
    if (this.filterDateTo) params = params.set('dateTo', new Date(this.filterDateTo + 'T23:59:59.999').toISOString());

    this.http.get<any>('/loan-reminders/runs', { params }).subscribe({
      next: (r) => {
        const data = r.data ?? r ?? [];
        this.runs = loadMore ? [...this.runs, ...data] : data;
        this.runsTotal = r.total ?? this.runs.length;
        this.runsOffset = this.runs.length;
        this.loadingRuns = false;
        this.cdr.detectChanges();
      },
      error: () => { this.loadingRuns = false; this.cdr.detectChanges(); },
    });
  }

  selectedRun: any = null;
  loadingRunDetail = false;
  readonly detailPageSize = 5;
  detailPage = 0;

  openRunDetail(run: any) {
    this.selectedRun = null;
    this.loadingRunDetail = true;
    this.detailPage = 0;
    this.http.get<any>(`/loan-reminders/runs/${run.id}`).subscribe({
      next: (r) => {
        this.selectedRun = r.data ?? r;
        this.loadingRunDetail = false;
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.loadingRunDetail = false;
        this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.TOAST.ERROR'), detail: err?.error?.message || this.translate.instant('COMMON.TOAST.LOAD_FAILED') });
        this.cdr.detectChanges();
      },
    });
  }

  closeRunDetail() { this.selectedRun = null; this.cdr.detectChanges(); }

  get pagedDetails(): any[] {
    const start = this.detailPage * this.detailPageSize;
    return (this.selectedRun?.details ?? []).slice(start, start + this.detailPageSize);
  }
  get detailsTotalPages(): number {
    return Math.max(1, Math.ceil((this.selectedRun?.details ?? []).length / this.detailPageSize));
  }
  prevDetailsPage() { if (this.detailPage > 0) this.detailPage--; }
  nextDetailsPage() { if (this.detailPage < this.detailsTotalPages - 1) this.detailPage++; }

  bucketLabel(bucket: string): string {
    switch (bucket) {
      case 'SMA_0': return 'SMA-0';
      case 'SMA_1': return 'SMA-1';
      case 'SMA_2': return 'SMA-2';
      case 'SUBSTANDARD': return 'Substandard';
      case 'DOUBTFUL': return 'Doubtful';
      default: return bucket;
    }
  }
}
