import { Component, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Router } from '@angular/router';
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
 * Recent-runs history + filters + line-item drill-down for the Billing
 * Reminder job — split out from the System Jobs overview page, same
 * rationale as InterestCreditingRunsComponent/DepositRenewalRunsComponent
 * (see those files' doc comments). No branch filter here — billing
 * reminders have no per-branch concept (a reminder targets a bank's own
 * managers as a group, not a specific branch), unlike the other two jobs.
 */
@Component({
  selector: 'app-billing-reminder-runs',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, BankFilterComponent, InfiniteScrollDirective, RecordCountComponent, ButtonComponent, ModalShellComponent],
  templateUrl: './billing-reminder-runs.component.html',
})
export class BillingReminderRunsComponent implements OnInit {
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

  runs: any[] = [];
  loadingRuns = false;
  runsTotal = 0;
  readonly runsLimit = this.globalSettings.getDefaultPageSize();
  private runsOffset = 0;

  filterBankId: string | null = null;
  filterDateFrom: string | null = BillingReminderRunsComponent.daysAgo(7);
  filterDateTo: string | null = BillingReminderRunsComponent.daysAgo(0);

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
      || this.filterDateFrom !== BillingReminderRunsComponent.daysAgo(7)
      || this.filterDateTo !== BillingReminderRunsComponent.daysAgo(0);
  }

  clearFilters() {
    this.filterBankId = null;
    this.filterDateFrom = BillingReminderRunsComponent.daysAgo(7);
    this.filterDateTo = BillingReminderRunsComponent.daysAgo(0);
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

    this.http.get<any>('/banks/billing-reminder-runs', { params }).subscribe({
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
    this.http.get<any>(`/banks/billing-reminder-runs/${run.id}`).subscribe({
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

  stageLabel(stage: string): string {
    switch (stage) {
      case 'T_MINUS_7': case 'T_MINUS_1': case 'DUE_TODAY': case 'OVERDUE':
        return this.translate.instant('BILLING_REMINDER_RUNS.STAGE.' + stage);
      default: return stage;
    }
  }
}
