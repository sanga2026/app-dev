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

/**
 * Recent-runs history + filters + line-item drill-down for the Automatic
 * Deposit Renewal job — split out from the System Jobs overview page, same
 * rationale as InterestCreditingRunsComponent (see that file's doc comment).
 */
@Component({
  selector: 'app-deposit-renewal-runs',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, BankFilterComponent, BranchFilterComponent, InfiniteScrollDirective, RecordCountComponent, ButtonComponent, ModalShellComponent],
  templateUrl: './deposit-renewal-runs.component.html',
})
export class DepositRenewalRunsComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly msg = inject(MessageService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);
  private readonly globalSettings = inject(GlobalSettingsService);
  private readonly translate = inject(TranslateService);

  /** "FIXED_DEPOSIT" -> "Fixed Deposit" — same translated vocabulary the
   * account-detail page uses, so a renewal-run line item reads like the rest
   * of the app rather than showing the raw backend enum. */
  accountTypeLabel(value: string | null | undefined): string { return accountTypeLabel(value, this.translate); }

  readonly ownBankId: string | null = this.authService.getUserProfile()?.bankId ?? null;
  readonly isPlatformTier = !this.ownBankId;

  goBack() { this.router.navigate(['/system-jobs']); }

  readonly ownBranchId: string | null = this.authService.getUserProfile()?.branchId ?? null;
  /** Run details → the account (and its transactions) or the loan. */
  goAccount(d: RunLine, txn = false) { this.selectedRenewalRun = null; openRunAccount(this.router, this.ownBranchId, d, this.router.url, txn); }
  goLoan(d: RunLine) { this.selectedRenewalRun = null; openRunLoan(this.router, d, this.router.url); }

  renewalRuns: any[] = [];
  loadingRenewalRuns = false;
  renewalRunsTotal = 0;
  readonly renewalRunsLimit = this.globalSettings.getDefaultPageSize();
  private renewalRunsOffset = 0;

  filterBankIdRenewal: string | null = null;
  filterBranchIdRenewal: string | null = null;
  filterDateFromRenewal: string | null = DepositRenewalRunsComponent.daysAgo(7);
  filterDateToRenewal: string | null = DepositRenewalRunsComponent.daysAgo(0);

  private static daysAgo(days: number): string {
    const d = new Date();
    d.setDate(d.getDate() - days);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  get hasMoreRenewalRuns(): boolean {
    return this.renewalRuns.length < this.renewalRunsTotal;
  }

  ngOnInit() {
    this.loadRenewalRuns();
  }

  onBankFilterChangeRenewal(bankId: string | null) {
    this.filterBankIdRenewal = bankId;
    this.filterBranchIdRenewal = null;
    this.onRenewalFilterChange();
  }

  hasActiveRenewalFilters(): boolean {
    return !!this.filterBankIdRenewal || !!this.filterBranchIdRenewal
      || this.filterDateFromRenewal !== DepositRenewalRunsComponent.daysAgo(7)
      || this.filterDateToRenewal !== DepositRenewalRunsComponent.daysAgo(0);
  }

  clearRenewalFilters() {
    this.filterBankIdRenewal = null;
    this.filterBranchIdRenewal = null;
    this.filterDateFromRenewal = DepositRenewalRunsComponent.daysAgo(7);
    this.filterDateToRenewal = DepositRenewalRunsComponent.daysAgo(0);
    this.onRenewalFilterChange();
  }

  onRenewalFilterChange() {
    this.renewalRunsOffset = 0;
    this.renewalRuns = [];
    this.loadRenewalRuns();
  }

  loadRenewalRuns(loadMore = false) {
    this.loadingRenewalRuns = true;
    const offset = loadMore ? this.renewalRunsOffset : 0;
    let params = new HttpParams().set('limit', this.renewalRunsLimit).set('offset', offset);
    if (this.isPlatformTier) {
      if (this.filterBranchIdRenewal) params = params.set('branchId', this.filterBranchIdRenewal);
      else if (this.filterBankIdRenewal) params = params.set('bankId', this.filterBankIdRenewal);
    }
    if (this.filterDateFromRenewal) params = params.set('dateFrom', new Date(this.filterDateFromRenewal + 'T00:00:00').toISOString());
    if (this.filterDateToRenewal) params = params.set('dateTo', new Date(this.filterDateToRenewal + 'T23:59:59.999').toISOString());

    this.http.get<any>('/accounts/deposit-renewal-runs', { params }).subscribe({
      next: (r) => {
        const data = r.data ?? r ?? [];
        this.renewalRuns = loadMore ? [...this.renewalRuns, ...data] : data;
        this.renewalRunsTotal = r.total ?? this.renewalRuns.length;
        this.renewalRunsOffset = this.renewalRuns.length;
        this.loadingRenewalRuns = false;
        this.cdr.detectChanges();
      },
      error: () => { this.loadingRenewalRuns = false; this.cdr.detectChanges(); },
    });
  }

  selectedRenewalRun: any = null;
  loadingRenewalRunDetail = false;
  readonly detailPageSize = 5;
  renewalDetailPage = 0;

  openRenewalRunDetail(run: any) {
    this.selectedRenewalRun = null;
    this.loadingRenewalRunDetail = true;
    this.renewalDetailPage = 0;
    this.http.get<any>(`/accounts/deposit-renewal-runs/${run.id}`).subscribe({
      next: (r) => {
        this.selectedRenewalRun = r.data ?? r;
        this.loadingRenewalRunDetail = false;
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.loadingRenewalRunDetail = false;
        this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.TOAST.ERROR'), detail: err?.error?.message || this.translate.instant('COMMON.TOAST.LOAD_FAILED') });
        this.cdr.detectChanges();
      },
    });
  }

  closeRenewalRunDetail() { this.selectedRenewalRun = null; this.cdr.detectChanges(); }

  get pagedRenewalDetails(): any[] {
    const start = this.renewalDetailPage * this.detailPageSize;
    return (this.selectedRenewalRun?.details ?? []).slice(start, start + this.detailPageSize);
  }
  get renewalDetailsTotalPages(): number {
    return Math.max(1, Math.ceil((this.selectedRenewalRun?.details ?? []).length / this.detailPageSize));
  }
  prevRenewalDetailsPage() { if (this.renewalDetailPage > 0) this.renewalDetailPage--; }
  nextRenewalDetailsPage() { if (this.renewalDetailPage < this.renewalDetailsTotalPages - 1) this.renewalDetailPage++; }
}
