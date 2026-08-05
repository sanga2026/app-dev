import { Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { Router, ActivatedRoute } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subject, takeUntil, finalize } from 'rxjs';
import { MessageService } from 'primeng/api';
import { DialogModule } from 'primeng/dialog';
import { AuthService } from '../auth/auth.service';
import { TicketsService, Ticket, TicketStatus, TicketPriority } from './tickets.service';
import { readListFilters, writeListFilters } from '../../core/utils/list-filter-sync.util';
import { BankFilterComponent } from '../../shared/components/ui/bank-filter/bank-filter.component';
import { AttachmentPickerComponent } from '../../shared/components/attachment-picker/attachment-picker.component';
import { LoadingSkeletonComponent } from '../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { TranslateService } from '@ngx-translate/core';
import { getFieldErrorMessage } from '../../shared/utils/validation.util';
import { RecordCountComponent } from '../../shared/components/ui/record-count/record-count.component';

const CATEGORY_OPTIONS = [
  { value: 'TECHNICAL_ISSUE', label: 'Technical Issue' },
  { value: 'ACCOUNT_ACCESS', label: 'Account Access' },
  { value: 'DATA_CORRECTION', label: 'Data Correction' },
  { value: 'BILLING', label: 'Billing' },
  { value: 'COMPLIANCE', label: 'Compliance' },
  { value: 'FEATURE_REQUEST', label: 'Feature Request' },
  { value: 'OTHER', label: 'Other' },
];

const PRIORITY_OPTIONS: { value: TicketPriority; label: string; slaHint: string }[] = [
  { value: 'LOW', label: 'Low', slaHint: '7 day response' },
  { value: 'MEDIUM', label: 'Medium', slaHint: '3 day response' },
  { value: 'HIGH', label: 'High', slaHint: '24 hour response' },
  { value: 'URGENT', label: 'Urgent', slaHint: '4 hour response' },
];

const STATUS_FILTERS: { value: TicketStatus | ''; label: string }[] = [
  { value: '', label: 'All' },
  { value: 'OPEN', label: 'Open' },
  { value: 'IN_PROGRESS', label: 'In Progress' },
  { value: 'WAITING_ON_REPORTER', label: 'Waiting on You' },
  { value: 'RESOLVED', label: 'Resolved' },
  { value: 'CLOSED', label: 'Closed' },
];

@Component({
  selector: 'app-tickets-list',
  standalone: true,
  imports: [CommonModule, FormsModule, ReactiveFormsModule, DialogModule, BankFilterComponent, AttachmentPickerComponent, LoadingSkeletonComponent, RecordCountComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './tickets-list.component.html',
})
export class TicketsListComponent implements OnInit, OnDestroy {
  private ticketsService = inject(TicketsService);
  private authService = inject(AuthService);
  private http = inject(HttpClient);
  private fb = inject(FormBuilder);
  private msg = inject(MessageService);
  private translate = inject(TranslateService);
  readonly cdr = inject(ChangeDetectorRef);
  readonly router = inject(Router);
  private route = inject(ActivatedRoute);
  private destroy$ = new Subject<void>();

  readonly categoryOptions = CATEGORY_OPTIONS;
  readonly priorityOptions = PRIORITY_OPTIONS;
  readonly statusFilters = STATUS_FILTERS;

  isPlatformViewer = false;
  myBankId = '';
  myBranchId = '';
  branches: any[] = [];

  isLoading = false;
  tickets: Ticket[] = [];
  searchQuery = '';
  statusFilter: TicketStatus | '' = '';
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
    const profile = this.authService.getUserProfile();
    this.isPlatformViewer = !profile?.bankId;
    this.myBankId = profile?.bankId || '';
    this.myBranchId = profile?.branchId || '';

    // Restore filters from the URL — survives a detail-page-and-back trip
    // (BackButtonComponent's Location.back() lands on this exact URL) and a
    // hard refresh (they're literally part of the current URL already).
    const qp = readListFilters(this.route);
    if (qp['search']) this.searchQuery = qp['search'];
    if (qp['status']) this.statusFilter = qp['status'] as TicketStatus;
    if (qp['priority']) this.priorityFilter = qp['priority'] as TicketPriority;
    if (qp['bankId']) this.bankFilter = qp['bankId'];

    if (this.myBankId && !this.myBranchId) this.loadBranches();
    this.fetch();
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  // Called directly from the template (search input's ngModelChange), so it
  // can't be private — Angular's template type checker rejects calls to
  // private members from the template.
  persistFilters() {
    writeListFilters(this.router, this.route, {
      search: this.searchQuery,
      status: this.statusFilter,
      priority: this.priorityFilter,
      bankId: this.bankFilter,
    });
  }

  private loadBranches() {
    this.http.get<any>(`/banks/${this.myBankId}/branches?limit=100&activeOnly=true`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({ next: (r) => { this.branches = r.data ?? r ?? []; this.cdr.markForCheck(); } });
  }

  fetch() {
    this.isLoading = true;
    this.cdr.markForCheck();
    this.ticketsService.list({ status: this.statusFilter || undefined, priority: this.priorityFilter || undefined, bankId: this.bankFilter || undefined })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoading = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (data) => { this.tickets = data; this.cdr.markForCheck(); },
        error: () => this.cdr.markForCheck(),
      });
  }

  applyFilters() { this.persistFilters(); this.fetch(); }
  setStatusFilter(status: TicketStatus | '') { this.statusFilter = status; this.applyFilters(); }
  onBankFilterChange(bankId: string | null) { this.bankFilter = bankId; this.applyFilters(); }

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

  filteredTickets(): Ticket[] {
    if (!this.searchQuery.trim()) return this.tickets;
    const q = this.searchQuery.toLowerCase();
    return this.tickets.filter(t => t.title.toLowerCase().includes(q));
  }

  categoryLabel(v: string): string { return CATEGORY_OPTIONS.find(c => c.value === v)?.label ?? v; }
  priorityLabel(v: string): string { return PRIORITY_OPTIONS.find(p => p.value === v)?.label ?? v; }
  statusLabel(v: string): string { return STATUS_FILTERS.find(s => s.value === v)?.label ?? v; }
  isOverdue(t: Ticket): boolean { return new Date(t.slaDueAt).getTime() < Date.now(); }

  isInvalid(field: string): boolean {
    const c = this.createForm.get(field);
    return !!(c && c.invalid && (c.dirty || c.touched));
  }

  errorMsg(field: string, label: string): string {
    return getFieldErrorMessage(this.createForm.get(field), label, this.translate);
  }

  openCreateModal() {
    this.createForm.reset({ category: 'TECHNICAL_ISSUE', priority: 'MEDIUM', branchId: this.myBranchId || null });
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
      branchId: v.branchId,
      attachments: this.attachments,
    })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isSubmitting = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (ticket) => {
          this.showCreateModal = false;
          this.msg.add({ severity: 'success', summary: 'Ticket Raised', detail: `#${ticket.id.slice(0, 8)} — the platform team has been notified.` });
          this.router.navigate(['/tickets', ticket.id]);
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message.join(' ') : err.error?.message;
          this.createError = m || 'Could not submit this ticket.';
        },
      });
  }
}
