import { Component, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { MessageService } from 'primeng/api';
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

const STATUSES = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'IGNORED'];
const STATUS_STYLE: Record<string, string> = {
  OPEN: 'badge-red',
  IN_PROGRESS: 'badge-amber',
  RESOLVED: 'badge-green',
  IGNORED: 'badge-gray',
};
/** Routine refusals the API gives, each of which can be left out of the logs. */
const REFUSALS = ['403', '408', '409', '422', '429'];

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
  private readonly route = inject(ActivatedRoute);
  private readonly toast = inject(MessageService);

  readonly ownBankId = this.authService.getUserProfile()?.bankId ?? null;
  readonly ownBranchId = this.authService.getUserProfile()?.branchId ?? null;
  readonly isPlatformTier = !this.ownBankId;
  readonly isBankTier = !!this.ownBankId && !this.ownBranchId;
  /** The platform team works entries (assign, status, notes, recording rules). */
  readonly canWork = this.isPlatformTier && this.authService.hasPermission('system-logs', 'update');
  readonly statuses = STATUSES;
  readonly statusStyle = STATUS_STYLE;
  readonly refusals = REFUSALS;
  readonly authProfileId = this.authService.getUserProfile()?.id ?? null;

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
  get statusSelectOptions(): SearchSelectOption[] {
    return [
      { value: '', label: this.translate.instant('SYSTEM_LOGS.ALL_STATUS') },
      { value: 'ACTIVE', label: this.translate.instant('SYSTEM_LOGS.STATUS.ACTIVE') },
      ...this.statuses.map((s) => ({ value: s, label: this.translate.instant('SYSTEM_LOGS.STATUS.' + s) })),
    ];
  }
  get assigneeSelectOptions(): SearchSelectOption[] {
    return [
      { value: '', label: this.translate.instant('SYSTEM_LOGS.ASSIGNEE.ANYONE') },
      { value: 'me', label: this.translate.instant('SYSTEM_LOGS.ASSIGNEE.ME') },
      { value: 'none', label: this.translate.instant('SYSTEM_LOGS.ASSIGNEE.NONE') },
      ...this.assignees.map((a) => ({ value: a.id, label: a.name || a.email })),
    ];
  }
  /** For the detail window's "Assigned to" picker. */
  get assignToOptions(): SearchSelectOption[] {
    return [
      { value: '', label: this.translate.instant('SYSTEM_LOGS.ASSIGNEE.NONE') },
      ...this.assignees.map((a) => ({ value: a.id, label: a.name || a.email })),
    ];
  }
  assignees: { id: string; name: string | null; email: string }[] = [];
  summary: { open: number; inProgress: number; resolved: number; ignored: number; openCritical: number; mine: number; unassigned: number } | null = null;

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
  /** ACTIVE = open or being worked on; '' = every status. */
  // Every filter starts on All (2026-12-24).
  filterStatus = '';
  filterAssignee = '';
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
    this.loadSummary();
    if (this.canWork) {
      this.http.get<any>('/system-logs/assignees').subscribe({
        next: (r) => { this.assignees = (r.data ?? r) || []; this.cdr.detectChanges(); },
        error: () => {},
      });
    }
    // A bell message links to one entry: /system-logs?log=<id>.
    const id = this.route.snapshot.queryParamMap.get('log');
    if (id) this.openDetail({ id });
  }

  /** Bank/branch, dates, kind and search: shared by the list and the chips,
   *  so a chip's count matches the list it opens. */
  private scopeParams(): HttpParams {
    let params = new HttpParams();
    if (this.filterCategory) params = params.set('category', this.filterCategory);
    if (this.isPlatformTier) {
      if (this.filterBranchId) params = params.set('branchId', this.filterBranchId);
      else if (this.filterBankId) params = params.set('bankId', this.filterBankId);
    } else if (this.isBankTier && this.filterBranchId) {
      params = params.set('branchId', this.filterBranchId);
    }
    if (this.filterDateFrom) params = params.set('dateFrom', new Date(this.filterDateFrom + 'T00:00:00').toISOString());
    if (this.filterDateTo) params = params.set('dateTo', new Date(this.filterDateTo + 'T23:59:59.999').toISOString());
    if (this.search.trim()) params = params.set('search', this.search.trim());
    return params;
  }

  private summarySeq = 0;
  loadSummary() {
    const seq = ++this.summarySeq;
    this.http.get<any>('/system-logs/summary', { params: this.scopeParams() }).subscribe({
      next: (r) => { if (seq !== this.summarySeq) return; this.summary = r.data ?? r; this.cdr.detectChanges(); },
      error: () => {},
    });
  }

  /** Header chip → the matching filter. */
  quickFilter(kind: 'OPEN' | 'IN_PROGRESS' | 'MINE' | 'UNASSIGNED' | 'CRITICAL') {
    this.filterAssignee = '';
    this.filterSeverity = '';
    if (kind === 'OPEN' || kind === 'IN_PROGRESS') this.filterStatus = kind;
    else this.filterStatus = '';
    if (kind === 'MINE') this.filterAssignee = 'me';
    if (kind === 'UNASSIGNED') this.filterAssignee = 'none';
    if (kind === 'CRITICAL') this.filterSeverity = 'CRITICAL';
    this.onFilterChange();
  }

  onBankFilterChange(bankId: string | null) {
    this.filterBankId = bankId;
    this.filterBranchId = null;
    this.onFilterChange();
  }

  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  /** Typing in search waits 300 ms, so one word is one request. */
  onSearchChange() {
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => { this.searchTimer = null; this.onFilterChange(); }, 300);
  }

  onFilterChange() {
    this.offset = 0;
    this.logs = [];
    this.load();
    this.loadSummary();
  }

  hasActiveFilters(): boolean {
    return !!this.search || !!this.filterSeverity || !!this.filterCategory || !!this.filterStatus || !!this.filterAssignee
      || !!this.filterBankId || !!this.filterBranchId
      || this.filterDateFrom !== SystemLogsComponent.daysAgo(7)
      || this.filterDateTo !== SystemLogsComponent.daysAgo(0);
  }

  clearFilters() {
    this.search = '';
    this.filterSeverity = '';
    this.filterCategory = '';
    this.filterStatus = '';
    this.filterAssignee = '';
    this.filterBankId = null;
    this.filterBranchId = null;
    this.filterDateFrom = SystemLogsComponent.daysAgo(7);
    this.filterDateTo = SystemLogsComponent.daysAgo(0);
    this.onFilterChange();
  }

  private listSeq = 0;
  load(loadMore = false) {
    this.loading = true;
    const offset = loadMore ? this.offset : 0;
    let params = this.scopeParams().set('limit', this.limit).set('offset', offset);
    if (this.filterSeverity) params = params.set('severity', this.filterSeverity);
    if (this.filterStatus) params = params.set('status', this.filterStatus);
    if (this.canWork && this.filterAssignee) params = params.set('assignee', this.filterAssignee);

    // A slower older reply (filters changed meanwhile) must not replace the new list.
    const seq = ++this.listSeq;
    this.http.get<any>('/system-logs', { params }).subscribe({
      next: (r) => {
        if (seq !== this.listSeq) return;
        const data = r.data ?? r ?? [];
        this.logs = loadMore ? [...this.logs, ...data] : data;
        this.total = r.total ?? this.logs.length;
        this.offset = this.logs.length;
        this.loading = false;
        this.cdr.detectChanges();
      },
      error: () => { if (seq !== this.listSeq) return; this.loading = false; this.cdr.detectChanges(); },
    });
  }

  loadMore() {
    if (this.loading || !this.hasMore) return;
    this.load(true);
  }

  // ── Detail drill-down ──────────────────────────────────────────────────
  selectedLog: any = null;
  loadingDetail = false;
  /** Note typed in the detail window — used for a status change or on its own. */
  note = '';
  busy = false;
  assignTo = '';
  showCloseSimilar = false;
  closeSimilarStatus: 'RESOLVED' | 'IGNORED' = 'IGNORED';

  openDetail(log: { id: string }) {
    this.selectedLog = null;
    this.loadingDetail = true;
    this.note = '';
    this.showCloseSimilar = false;
    this.http.get<any>(`/system-logs/${log.id}`).subscribe({
      next: (r) => {
        this.showDetail(r.data ?? r);
        this.loadingDetail = false;
        this.cdr.detectChanges();
      },
      error: () => { this.loadingDetail = false; this.cdr.detectChanges(); },
    });
  }

  private showDetail(log: any) {
    this.selectedLog = log;
    this.assignTo = log?.assigneeId ?? '';
    // Reflect the change in the row live, no re-fetch needed.
    const idx = this.logs.findIndex((l) => l.id === log?.id);
    if (idx >= 0) this.logs[idx] = { ...this.logs[idx], ...log };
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

  private act(call: ReturnType<HttpClient['patch']>, doneKey: string) {
    if (this.busy) return;
    this.busy = true;
    call.subscribe({
      next: (r: any) => {
        this.busy = false;
        this.note = '';
        this.showDetail(r.data ?? r);
        this.loadSummary();
        this.toast.add({ severity: 'success', summary: this.translate.instant(doneKey) });
        this.cdr.detectChanges();
      },
      error: (e) => {
        this.busy = false;
        this.toast.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: e?.error?.message });
        this.cdr.detectChanges();
      },
    });
  }

  setStatus(status: string) {
    if (!this.selectedLog) return;
    this.act(this.http.patch<any>(`/system-logs/${this.selectedLog.id}/status`, { status, note: this.note || undefined }), 'SYSTEM_LOGS.WORK.SAVED');
  }

  assign(assigneeId: string | null) {
    if (!this.selectedLog) return;
    this.assignTo = assigneeId ?? '';
    this.act(this.http.patch<any>(`/system-logs/${this.selectedLog.id}/assign`, { assigneeId: assigneeId || undefined }), 'SYSTEM_LOGS.WORK.ASSIGNED');
  }

  assignToMe() {
    const me = this.authService.getUserProfile()?.id;
    if (me) this.assign(me);
  }

  addNote() {
    if (!this.selectedLog || !this.note.trim()) return;
    this.act(this.http.post<any>(`/system-logs/${this.selectedLog.id}/notes`, { note: this.note }) as any, 'SYSTEM_LOGS.WORK.NOTE_ADDED');
  }

  closeSimilar() {
    if (!this.selectedLog || this.busy || !this.note.trim()) return;
    this.busy = true;
    this.http.post<any>(`/system-logs/${this.selectedLog.id}/close-similar`, { status: this.closeSimilarStatus, note: this.note })
      .subscribe({
        next: (r) => {
          const closed = (r.data ?? r)?.closed ?? 0;
          this.busy = false;
          this.showCloseSimilar = false;
          this.toast.add({ severity: 'success', summary: this.translate.instant('SYSTEM_LOGS.WORK.CLOSED_SIMILAR', { count: closed }) });
          this.openDetail(this.selectedLog);
          this.onFilterChange();
          this.loadSummary();
        },
        error: (e) => {
          this.busy = false;
          this.toast.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: e?.error?.message });
          this.cdr.detectChanges();
        },
      });
  }

  // ── What we record (platform team) ─────────────────────────────────────
  showCapture = false;
  capture: any = null;
  savingCapture = false;

  openCapture() {
    this.showCapture = true;
    this.capture = null;
    this.http.get<any>('/system-logs/capture').subscribe({
      next: (r) => { this.capture = JSON.parse(JSON.stringify(r.data ?? r)); this.cdr.detectChanges(); },
      error: () => { this.showCapture = false; this.cdr.detectChanges(); },
    });
  }

  saveCapture() {
    if (!this.capture || this.savingCapture) return;
    this.savingCapture = true;
    this.http.put<any>('/system-logs/capture', this.capture).subscribe({
      next: (r) => {
        this.capture = r.data ?? r;
        this.savingCapture = false;
        this.showCapture = false;
        this.toast.add({ severity: 'success', summary: this.translate.instant('SYSTEM_LOGS.CAPTURE.SAVED') });
        this.cdr.detectChanges();
      },
      error: (e) => {
        this.savingCapture = false;
        this.toast.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: e?.error?.message });
        this.cdr.detectChanges();
      },
    });
  }

  personName(u: any): string {
    if (!u) return '';
    return [u.firstName, u.lastName].filter(Boolean).join(' ') || u.email || '';
  }

  categoryLabel(value: string): string {
    return this.categories.find((c) => c.value === value)?.label ?? value;
  }
}
