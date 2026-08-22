import { Component, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpParams } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { BankFilterComponent } from '../../../shared/components/ui/bank-filter/bank-filter.component';
import { BranchFilterComponent } from '../../../shared/components/ui/branch-filter/branch-filter.component';
import { InfiniteScrollDirective } from '../../../shared/directives/infinite-scroll.directive';
import { LoadingSkeletonComponent } from '../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { EmptyStateComponent } from '../../../shared/components/ui/empty-state/empty-state.component';
import { RecordCountComponent } from '../../../shared/components/ui/record-count/record-count.component';
import { AuthService } from '../../../features/auth/auth.service';
import { GlobalSettingsService } from '../../../core/services/global-settings.service';
import { AuditTrailComponent } from '../../../shared/components/ui/audit-trail/audit-trail.component';
import { SearchSelectComponent, SearchSelectOption } from '../../../shared/components/ui/search-select/search-select.component';
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../../shared/components/ui/modal-shell/modal-shell.component';

const SEVERITIES = ['CRITICAL', 'ERROR', 'WARNING', 'INFO'];
const CATEGORIES = [
  { value: 'API_ERROR', label: 'SYSTEM_LOGS.CATEGORIES.API_ERROR' },
  { value: 'BUSINESS_LOGIC', label: 'SYSTEM_LOGS.CATEGORIES.BUSINESS_LOGIC' },
  { value: 'DATABASE', label: 'SYSTEM_LOGS.CATEGORIES.DATABASE' },
  { value: 'EXTERNAL_SERVICE', label: 'SYSTEM_LOGS.CATEGORIES.EXTERNAL_SERVICE' },
  { value: 'SCHEDULED_JOB', label: 'SYSTEM_LOGS.CATEGORIES.SCHEDULED_JOB' },
  { value: 'STARTUP_SHUTDOWN', label: 'SYSTEM_LOGS.CATEGORIES.STARTUP_SHUTDOWN' },
  { value: 'SYSTEM', label: 'SYSTEM_LOGS.CATEGORIES.SYSTEM' },
];

const SEVERITY_STYLE: Record<string, string> = {
  CRITICAL: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400',
  ERROR: 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400',
  WARNING: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400',
  INFO: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
};

const SEVERITY_LABEL_KEY: Record<string, string> = {
  CRITICAL: 'SYSTEM_LOGS.SEVERITIES.CRITICAL',
  ERROR: 'SYSTEM_LOGS.SEVERITIES.ERROR',
  WARNING: 'SYSTEM_LOGS.SEVERITIES.WARNING',
  INFO: 'SYSTEM_LOGS.SEVERITIES.INFO',
};

/**
 * L1/L2/L3 error & incident visibility — "system-logs" resource, distinct
 * from "system-jobs" (background automation control). Tier-aware the same
 * way system-jobs.component.ts is: a bank/branch-scoped viewer's own
 * bankId/branchId decide which picker filters even show (the backend
 * already forces their real scope regardless of what's sent — see
 * SystemLogsService.applyScope() — this just avoids showing a picker that
 * would silently be ignored).
 */
@Component({
  selector: 'app-system-logs',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, BankFilterComponent, BranchFilterComponent, InfiniteScrollDirective, LoadingSkeletonComponent, EmptyStateComponent, RecordCountComponent, AuditTrailComponent, SearchSelectComponent, ButtonComponent, ModalShellComponent],
  templateUrl: './system-logs.component.html',
})
export class SystemLogsComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly authService = inject(AuthService);
  private readonly globalSettings = inject(GlobalSettingsService);
  private readonly translate = inject(TranslateService);

  readonly ownBankId = this.authService.getUserProfile()?.bankId ?? null;
  readonly ownBranchId = this.authService.getUserProfile()?.branchId ?? null;
  readonly isPlatformTier = !this.ownBankId;
  readonly isBankTier = !!this.ownBankId && !this.ownBranchId;

  readonly severities = SEVERITIES;
  readonly categories = CATEGORIES;
  readonly severityStyle = SEVERITY_STYLE;
  readonly severityLabelKey = SEVERITY_LABEL_KEY;

  get severitySelectOptions(): SearchSelectOption[] {
    return [
      { value: '', label: this.translate.instant('SYSTEM_LOGS.ALL_SEVERITIES') },
      ...this.severities.map((s) => ({ value: s, label: this.translate.instant(this.severityLabelKey[s]) })),
    ];
  }
  get categorySelectOptions(): SearchSelectOption[] {
    return [
      { value: '', label: this.translate.instant('SYSTEM_LOGS.ALL_CATEGORIES') },
      ...this.categories.map((c) => ({ value: c.value, label: this.translate.instant(c.label) })),
    ];
  }
  get resolvedSelectOptions(): SearchSelectOption[] {
    return [
      { value: '', label: this.translate.instant('SYSTEM_LOGS.ALL_STATUS') },
      { value: 'false', label: this.translate.instant('SYSTEM_LOGS.UNRESOLVED') },
      { value: 'true', label: this.translate.instant('SYSTEM_LOGS.RESOLVED') },
    ];
  }

  logs: any[] = [];
  total = 0;
  loading = false;
  private offset = 0;
  // Platform-configurable (Platform Settings → Default Page Size) instead of
  // a hardcoded literal — a Platform Owner can change how many rows load per
  // page here without a redeploy, same as every other list in the app.
  readonly limit = this.globalSettings.getDefaultPageSize();

  // Matches severitySelectOptions'/categorySelectOptions' own sentinel
  // value ('') — not null, so the search-select's resolved/checkmark/clear-
  // icon state is consistent from first render, same as every other filter
  // in the app (see feedback_search_select_default_value_convention).
  filterSeverity = '';
  filterCategory = '';
  filterResolved: string = ''; // '' = all, 'true' = resolved, 'false' = unresolved
  filterBankId: string | null = null;
  filterBranchId: string | null = null;
  filterDateFrom: string | null = SystemLogsComponent.daysAgo(7);
  filterDateTo: string | null = SystemLogsComponent.daysAgo(0);
  search = '';

  private static daysAgo(days: number): string {
    const d = new Date();
    d.setDate(d.getDate() - days);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  get hasMore(): boolean {
    return this.logs.length < this.total;
  }

  ngOnInit() {
    this.load();
  }

  onBankFilterChange(bankId: string | null) {
    this.filterBankId = bankId;
    this.filterBranchId = null;
    this.onFilterChange();
  }

  onFilterChange() {
    this.offset = 0;
    this.logs = [];
    this.load();
  }

  hasActiveFilters(): boolean {
    return !!this.search || !!this.filterSeverity || !!this.filterCategory || !!this.filterResolved
      || !!this.filterBankId || !!this.filterBranchId
      || this.filterDateFrom !== SystemLogsComponent.daysAgo(7)
      || this.filterDateTo !== SystemLogsComponent.daysAgo(0);
  }

  clearFilters() {
    this.search = '';
    this.filterSeverity = '';
    this.filterCategory = '';
    this.filterResolved = '';
    this.filterBankId = null;
    this.filterBranchId = null;
    this.filterDateFrom = SystemLogsComponent.daysAgo(7);
    this.filterDateTo = SystemLogsComponent.daysAgo(0);
    this.onFilterChange();
  }

  load(loadMore = false) {
    this.loading = true;
    const offset = loadMore ? this.offset : 0;
    let params = new HttpParams().set('limit', this.limit).set('offset', offset);
    if (this.filterSeverity) params = params.set('severity', this.filterSeverity);
    if (this.filterCategory) params = params.set('category', this.filterCategory);
    if (this.filterResolved) params = params.set('resolved', this.filterResolved);
    if (this.isPlatformTier) {
      if (this.filterBranchId) params = params.set('branchId', this.filterBranchId);
      else if (this.filterBankId) params = params.set('bankId', this.filterBankId);
    }
    if (this.filterDateFrom) params = params.set('dateFrom', new Date(this.filterDateFrom + 'T00:00:00').toISOString());
    if (this.filterDateTo) params = params.set('dateTo', new Date(this.filterDateTo + 'T23:59:59.999').toISOString());
    if (this.search) params = params.set('search', this.search);

    this.http.get<any>('/system-logs', { params }).subscribe({
      next: (r) => {
        const data = r.data ?? r ?? [];
        this.logs = loadMore ? [...this.logs, ...data] : data;
        this.total = r.total ?? this.logs.length;
        this.offset = this.logs.length;
        this.loading = false;
        this.cdr.detectChanges();
      },
      error: () => { this.loading = false; this.cdr.detectChanges(); },
    });
  }

  loadMore() {
    if (this.loading || !this.hasMore) return;
    this.load(true);
  }

  // ── Detail drill-down ──────────────────────────────────────────────────
  selectedLog: any = null;
  loadingDetail = false;
  resolutionNotes = '';
  resolving = false;

  openDetail(log: any) {
    this.selectedLog = null;
    this.loadingDetail = true;
    this.resolutionNotes = '';
    this.http.get<any>(`/system-logs/${log.id}`).subscribe({
      next: (r) => {
        this.selectedLog = r.data ?? r;
        this.loadingDetail = false;
        this.cdr.detectChanges();
      },
      error: () => { this.loadingDetail = false; this.cdr.detectChanges(); },
    });
  }

  closeDetail() {
    this.selectedLog = null;
    this.cdr.detectChanges();
  }

  /** app-modal-shell's (visibleChange) — fires false on backdrop/Escape/its
   * own close(); mirrors closeDetail() exactly since there's no separate
   * "showXxx" boolean here, [visible] is driven off selectedLog itself. */
  onDetailVisibleChange(visible: boolean) {
    if (!visible) this.closeDetail();
  }

  markResolved() {
    if (!this.selectedLog || this.resolving) return;
    this.resolving = true;
    this.http.patch<any>(`/system-logs/${this.selectedLog.id}/resolve`, { resolutionNotes: this.resolutionNotes || undefined })
      .subscribe({
        next: (r) => {
          this.resolving = false;
          this.selectedLog = r.data ?? r;
          // Reflect the change in the row live, no re-fetch/hard refresh needed.
          const idx = this.logs.findIndex((l) => l.id === this.selectedLog.id);
          if (idx >= 0) this.logs[idx] = { ...this.logs[idx], ...this.selectedLog };
          this.cdr.detectChanges();
        },
        error: () => { this.resolving = false; this.cdr.detectChanges(); },
      });
  }

  categoryLabel(value: string): string {
    return this.categories.find((c) => c.value === value)?.label ?? value;
  }
}
