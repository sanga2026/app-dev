import { Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { Router, ActivatedRoute, RouterModule } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subject, takeUntil, finalize, debounceTime } from 'rxjs';
import { MessageService } from 'primeng/api';
import { AuthService } from '../auth/auth.service';
import { RealtimeService } from '../../core/services/realtime.service';
import { TicketsService, Ticket, TicketStatus, TicketPriority, TicketSummary } from './tickets.service';
import { readListFilters, writeListFilters } from '../../core/utils/list-filter-sync.util';
import { BankFilterComponent } from '../../shared/components/ui/bank-filter/bank-filter.component';
import { AttachmentPickerComponent } from '../../shared/components/attachment-picker/attachment-picker.component';
import { LoadingSkeletonComponent } from '../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { getFieldErrorMessage } from '../../shared/utils/validation.util';
import { formatTicketNumber } from '../../shared/utils/ticket-number.util';
import { RecordCountComponent } from '../../shared/components/ui/record-count/record-count.component';
import { GlobalSettingsService } from '../../core/services/global-settings.service';
import { InfiniteScrollDirective } from '../../shared/directives/infinite-scroll.directive';
import { ReferenceListService, DropdownOption } from '../../core/services/reference-list.service';
import { SearchSelectComponent, SearchSelectOption } from '../../shared/components/ui/search-select/search-select.component';
import { ButtonComponent } from '../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../shared/components/ui/modal-shell/modal-shell.component';

const PRIORITY_OPTIONS: { value: TicketPriority; label: string; slaHint: string }[] = [
  { value: 'LOW', label: 'TICKETS_LIST.PRIORITIES.LOW', slaHint: 'TICKETS_LIST.PRIORITIES.LOW_SLA' },
  { value: 'MEDIUM', label: 'TICKETS_LIST.PRIORITIES.MEDIUM', slaHint: 'TICKETS_LIST.PRIORITIES.MEDIUM_SLA' },
  { value: 'HIGH', label: 'TICKETS_LIST.PRIORITIES.HIGH', slaHint: 'TICKETS_LIST.PRIORITIES.HIGH_SLA' },
  { value: 'URGENT', label: 'TICKETS_LIST.PRIORITIES.URGENT', slaHint: 'TICKETS_LIST.PRIORITIES.URGENT_SLA' },
];

const STATUS_FILTERS: { value: TicketStatus | 'ACTIVE' | 'DONE' | ''; label: string }[] = [
  { value: '', label: 'TICKETS_LIST.STATUSES.ALL' },
  { value: 'ACTIVE', label: 'TICKETS_LIST.STATUSES.ACTIVE' },
  { value: 'DONE', label: 'TICKETS_LIST.STATUSES.DONE' },
  { value: 'OPEN', label: 'TICKETS_LIST.STATUSES.OPEN' },
  { value: 'IN_PROGRESS', label: 'TICKETS_LIST.STATUSES.IN_PROGRESS' },
  { value: 'WAITING_ON_REPORTER', label: 'TICKETS_LIST.STATUSES.WAITING_ON_REPORTER' },
  { value: 'RESOLVED', label: 'TICKETS_LIST.STATUSES.RESOLVED' },
  { value: 'CLOSED', label: 'TICKETS_LIST.STATUSES.CLOSED' },
];

@Component({
  selector: 'app-tickets-list',
  standalone: true,
  imports: [CommonModule, FormsModule, ReactiveFormsModule, TranslateModule, RouterModule, BankFilterComponent, AttachmentPickerComponent, LoadingSkeletonComponent, RecordCountComponent, InfiniteScrollDirective, SearchSelectComponent, ButtonComponent, ModalShellComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './tickets-list.component.html',
})
export class TicketsListComponent implements OnInit, OnDestroy {
  private ticketsService = inject(TicketsService);
  private globalSettings = inject(GlobalSettingsService);
  private referenceListSvc = inject(ReferenceListService);
  private authService = inject(AuthService);
  private http = inject(HttpClient);
  private fb = inject(FormBuilder);
  private msg = inject(MessageService);
  private translate = inject(TranslateService);
  private realtimeService = inject(RealtimeService);
  readonly cdr = inject(ChangeDetectorRef);
  readonly router = inject(Router);
  private route = inject(ActivatedRoute);
  private destroy$ = new Subject<void>();
  private searchTimer: any;

  // Platform-managed (Reference Data > TICKET_CATEGORY) — loaded once,
  // read synchronously by categoryLabel() for the table's already-rendered rows.
  categoryOptions: DropdownOption[] = [];
  readonly priorityOptions = PRIORITY_OPTIONS;
  readonly statusFilters = STATUS_FILTERS;

  get statusSelectOptions(): SearchSelectOption[] {
    return this.statusFilters.map((f) => ({ value: f.value, label: this.translate.instant(f.label) }));
  }
  get prioritySelectOptions(): SearchSelectOption[] {
    return [
      { value: '', label: this.translate.instant('TICKETS_LIST.ALL_PRIORITIES') },
      ...this.priorityOptions.map((p) => ({ value: p.value, label: this.translate.instant(p.label) })),
    ];
  }
  get createPriorityOptions(): SearchSelectOption[] {
    return this.priorityOptions.map((p) => ({
      value: p.value, label: this.translate.instant(p.label), sublabel: this.translate.instant(p.slaHint),
    }));
  }
  get branchSelectOptions(): SearchSelectOption[] {
    return [
      { value: '', label: this.translate.instant('TICKETS_LIST.BANK_WIDE_ISSUE') },
      ...this.branches.map((b) => ({ value: b.id, label: b.name })),
    ];
  }

  isPlatformViewer = false;
  myBankId = '';
  myBranchId = '';
  branches: any[] = [];

  isLoading = false;
  isLoadingMore = false;
  tickets: Ticket[] = [];
  ticketTotal = 0;
  ticketOffset = 0;
  readonly ticketLimit = this.globalSettings.getPageSize('tickets');
  searchQuery = '';
  // Every filter starts on All (2026-12-24).
  statusFilter: TicketStatus | 'ACTIVE' | 'DONE' | '' = '';
  /** Tab: platform → mine (assigned to me) / unassigned / all;
   * bank → mine (raised by me) / all. */
  view: 'mine' | 'unassigned' | 'all' = 'all';
  summary: TicketSummary | null = null;
  get isAgent(): boolean { return this.isPlatformViewer && this.authService.hasPermission('tickets', 'agent'); }
  get tabs(): { key: 'mine' | 'unassigned' | 'all'; label: string; count: number | null }[] {
    const s = this.summary;
    if (this.isPlatformViewer) {
      return [
        ...(this.isAgent ? [{ key: 'mine' as const, label: 'TICKETS_LIST.TABS.ASSIGNED_TO_ME', count: s?.mine ?? null }] : []),
        { key: 'unassigned' as const, label: 'TICKETS_LIST.TABS.UNASSIGNED', count: s?.unassigned ?? null },
        { key: 'all' as const, label: 'TICKETS_LIST.TABS.ALL', count: s?.active ?? null },
      ];
    }
    return [
      { key: 'mine' as const, label: 'TICKETS_LIST.TABS.RAISED_BY_ME', count: s?.mine ?? null },
      { key: 'all' as const, label: 'TICKETS_LIST.TABS.ALL', count: s?.active ?? null },
    ];
  }
  setView(v: 'mine' | 'unassigned' | 'all') { this.view = v; this.applyFilters(); }
  loadSummary() {
    this.ticketsService.summary().pipe(takeUntil(this.destroy$)).subscribe({
      next: (s) => { this.summary = s; this.cdr.markForCheck(); },
    });
  }
  priorityFilter: TicketPriority | '' = '';
  bankFilter: string | null = null;

  showCreateModal = false;
  isSubmitting = false;
  createError: string | null = null;
  attachments: any[] = [];

  createForm = this.fb.group({
    title: ['', [Validators.required, Validators.minLength(5)]],
    category: ['TECHNICAL_ISSUE', Validators.required],
    priority: ['MEDIUM', Validators.required],
    branchId: [null as string | null],
    description: ['', [Validators.required, Validators.minLength(10)]],
  });

  ngOnInit() {
    this.referenceListSvc.options('TICKET_CATEGORY')
      .pipe(takeUntil(this.destroy$))
      .subscribe((opts) => { this.categoryOptions = opts; this.cdr.markForCheck(); });

    const profile = this.authService.getUserProfile();
    this.isPlatformViewer = !profile?.bankId;
    this.myBankId = profile?.bankId || '';
    this.myBranchId = profile?.branchId || '';

    // Restore filters from the URL — survives a detail-page-and-back trip
    // (BackButtonComponent's Location.back() lands on this exact URL) and a
    // hard refresh (they're literally part of the current URL already).
    const qp = readListFilters(this.route);
    if (qp['search']) this.searchQuery = qp['search'];
    if (qp['status'] !== undefined) this.statusFilter = (qp['status'] === 'ALL' ? '' : qp['status']) as any;
    // Agents land on their own queue; everyone else on all tickets.
    this.view = (qp['view'] as any) || (this.isPlatformViewer && this.authService.hasPermission('tickets', 'agent') ? 'mine' : 'all');
    if (qp['priority']) this.priorityFilter = qp['priority'] as TicketPriority;
    if (qp['bankId']) this.bankFilter = qp['bankId'];

    if (this.myBankId && !this.myBranchId) this.loadBranches();
    this.fetch();
    this.loadSummary();

    this.realtimeService.onResource('tickets')
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe((event) => {
        if (this.isPlatformViewer) {
          if (!this.bankFilter || !event.bankId || event.bankId === this.bankFilter) this.fetch();
        } else if (!event.bankId || event.bankId === this.myBankId) {
          this.fetch();
        }
      });
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); clearTimeout(this.searchTimer); }

  // Called directly from the template (search input's ngModelChange), so it
  // can't be private — Angular's template type checker rejects calls to
  // private members from the template.
  persistFilters() {
    writeListFilters(this.router, this.route, {
      search: this.searchQuery,
      status: this.statusFilter === '' ? 'ALL' : this.statusFilter === 'ACTIVE' ? '' : this.statusFilter,
      view: this.view,
      priority: this.priorityFilter,
      bankId: this.bankFilter,
    });
  }

  private loadBranches() {
    this.http.get<any>(`/banks/${this.myBankId}/branches?limit=100&activeOnly=true`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({ next: (r) => { this.branches = r.data ?? r ?? []; this.cdr.markForCheck(); } });
  }

  fetch(loadMore = false) {
    // Separate flags on purpose — a "load more" append must never flip the
    // fresh-load flag, or the table (and its independent scroll box) gets
    // torn down and rebuilt mid-append, resetting scroll position back to
    // the top. Real bug, reported live: scrolling down to trigger the next
    // page visibly jumped back to the top every time.
    if (loadMore) { this.isLoadingMore = true; } else { this.isLoading = true; }
    this.cdr.markForCheck();
    const offset = loadMore ? this.ticketOffset : 0;
    this.ticketsService.list({
      status: this.statusFilter || undefined,
      view: this.view,
      priority: this.priorityFilter || undefined,
      bankId: this.bankFilter || undefined,
      search: this.searchQuery || undefined,
      limit: this.ticketLimit,
      offset,
    })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoading = false; this.isLoadingMore = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: ({ data, total }) => {
          this.tickets = loadMore ? [...this.tickets, ...data] : data;
          this.ticketTotal = total;
          this.ticketOffset = this.tickets.length;
          this.cdr.markForCheck();
        },
        error: () => this.cdr.markForCheck(),
      });
  }

  loadMore() { this.fetch(true); }

  applyFilters() { this.persistFilters(); this.fetch(); this.loadSummary(); }
  setStatusFilter(status: TicketStatus | 'ACTIVE' | 'DONE' | '') { this.statusFilter = status; this.applyFilters(); }
  onBankFilterChange(bankId: string | null) { this.bankFilter = bankId; this.applyFilters(); }

  // Debounced — called on every keystroke from the search input, matching
  // the same 350ms pattern used by every other server-searched list in the
  // app. A real re-fetch, not an in-memory filter: search now has to run
  // server-side since the list is genuinely paginated and most matches
  // outside the current page wouldn't be in memory to filter otherwise.
  onSearch() {
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => { this.applyFilters(); }, 350);
  }

  hasActiveFilters(): boolean {
    return !!this.searchQuery || !!this.statusFilter || !!this.priorityFilter || !!this.bankFilter;
  }

  clearFilters() {
    this.searchQuery = '';
    this.statusFilter = '';
    this.priorityFilter = '';
    this.bankFilter = null;
    this.applyFilters();
  }

  categoryLabel(v: string): string { return this.categoryOptions.find(c => c.value === v)?.label ?? v; }
  priorityLabel(v: string): string { const k = PRIORITY_OPTIONS.find(p => p.value === v)?.label; return k ? this.translate.instant(k) : v; }
  statusLabel(v: string): string { const k = STATUS_FILTERS.find(s => s.value === v)?.label; return k ? this.translate.instant(k) : v; }
  isOverdue(t: Ticket): boolean { return new Date(t.slaDueAt).getTime() < Date.now(); }

  isInvalid(field: string): boolean {
    const c = this.createForm.get(field);
    return !!(c && c.invalid && (c.dirty || c.touched));
  }

  errorMsg(field: string, labelKey: string): string {
    return getFieldErrorMessage(this.createForm.get(field), this.translate.instant(labelKey), this.translate);
  }

  ticketNumberLabel(ticketNumber: number): string {
    return formatTicketNumber(ticketNumber);
  }

  openCreateModal() {
    this.createForm.reset({ category: 'TECHNICAL_ISSUE', priority: 'MEDIUM', branchId: this.myBranchId || '' });
    this.attachments = [];
    this.createError = null;
    this.showCreateModal = true;
  }

  submitTicket() {
    if (this.createForm.invalid) {
      this.createForm.markAllAsTouched();
      this.cdr.markForCheck();
      return;
    }
    this.isSubmitting = true;
    this.createError = null;
    const v = this.createForm.getRawValue();
    this.ticketsService.create({
      title: v.title!.trim(),
      description: v.description!.trim(),
      category: v.category as any,
      priority: v.priority as any,
      branchId: v.branchId || null,
      attachments: this.attachments,
    })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isSubmitting = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (ticket) => {
          this.showCreateModal = false;
          this.msg.add({ severity: 'success', summary: this.translate.instant('TICKETS_LIST.TOASTS.RAISED_TITLE'), detail: this.translate.instant('TICKETS_LIST.TOASTS.RAISED_DETAIL', { id: ticket.id.slice(0, 8) }) });
          this.router.navigate(['/tickets', ticket.id]);
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message.join(' ') : err.error?.message;
          this.createError = m || this.translate.instant('TICKETS_LIST.TOASTS.SUBMIT_FAILED');
        },
      });
  }

  bankLink(t: any): any[] | null {
    return t.bankId ? ['/banks', t.bankId] : null;
  }

  branchLink(t: any): any[] | null {
    return t.bankId && t.branchId ? ['/banks', t.bankId, 'branches', t.branchId] : null;
  }

  /** Assigned Support staff is always platform-scoped (no bankId/branchId
   * of their own) — same staff-link fallback used across the app. */
  assigneeLink(t: any): any[] | null {
    const a = t.assignedTo;
    if (!a?.id) return null;
    if (a.branchId && a.bankId) return ['/banks', a.bankId, 'branches', a.branchId, 'staff', a.id];
    if (a.bankId) return ['/banks', a.bankId, 'users', a.id];
    return ['/users', a.id];
  }
}
