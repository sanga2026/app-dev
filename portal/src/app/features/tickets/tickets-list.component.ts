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
  template: `
<div class="max-w-[1400px] mx-auto space-y-5 animate-fade-in-up">

  <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
    <div>
      <h1 class="text-xl font-bold text-slate-900 dark:text-white">Support Tickets</h1>
      <p class="text-sm text-slate-400 mt-0.5">
        {{ isPlatformViewer ? 'Every bank\\'s open issues — respond and track resolution.' : 'Raise an issue to the BankingOS platform team and track its status.' }}
      </p>
    </div>
    <button *ngIf="!isPlatformViewer" type="button" (click)="openCreateModal()" class="btn-primary px-4 py-2.5 text-sm gap-2 shrink-0">
      <i class="pi pi-plus text-xs"></i> Raise Ticket
    </button>
  </div>

  <!-- Search + priority/bank dropdowns — own row. -->
  <div class="card p-4 flex flex-col sm:flex-row gap-3 items-center">
    <div class="relative flex-1">
      <i class="pi pi-search absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm pointer-events-none z-10"></i>
      <input type="text" [(ngModel)]="searchQuery" (ngModelChange)="persistFilters()" placeholder="Search by title..."
             style="padding-left: 2.5rem !important"
             class="w-full pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700
                    bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm
                    outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 transition-all" />
    </div>
    <select [(ngModel)]="priorityFilter" (ngModelChange)="applyFilters()" class="w-full sm:w-44 shrink-0">
      <option value="">All Priorities</option>
      <option *ngFor="let p of priorityOptions" [value]="p.value">{{ p.label }}</option>
    </select>
    <app-bank-filter *ngIf="isPlatformViewer" [selectedBankId]="bankFilter" (selectedBankIdChange)="onBankFilterChange($event)"></app-bank-filter>
    <button *ngIf="hasActiveFilters()" type="button" (click)="clearFilters()"
            class="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-500 dark:text-slate-400
                   hover:text-primary-600 dark:hover:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/20 transition-all shrink-0">
      <i class="pi pi-filter-slash text-xs"></i> Clear Filters
    </button>
  </div>

  <!-- Status filter — its own row below the search/dropdown row. -->
  <div class="flex gap-1 flex-wrap">
    <button *ngFor="let s of statusFilters" type="button" (click)="setStatusFilter(s.value)"
            class="px-3 py-1.5 rounded-xl text-xs font-semibold transition-all"
            [class.bg-primary-600]="statusFilter === s.value" [class.text-white]="statusFilter === s.value"
            [class.bg-slate-100]="statusFilter !== s.value" [class.dark:bg-slate-800]="statusFilter !== s.value"
            [class.text-slate-500]="statusFilter !== s.value">
      {{ s.label }}
    </button>
  </div>

  <app-loading-skeleton *ngIf="isLoading" [lines]="6"></app-loading-skeleton>

  <div *ngIf="!isLoading && filteredTickets().length === 0" class="card p-12 text-center">
    <div class="w-16 h-16 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center mx-auto mb-4">
      <i class="pi pi-ticket text-2xl text-slate-400"></i>
    </div>
    <p class="font-bold text-slate-700 dark:text-slate-300">No tickets found</p>
    <p class="text-sm text-slate-400 mt-1">{{ isPlatformViewer ? 'Nothing matches these filters.' : 'Raise a ticket if you run into an issue.' }}</p>
  </div>

  <div *ngIf="!isLoading && filteredTickets().length > 0" class="card overflow-hidden">
    <div class="flex items-center justify-end px-5 py-2 border-b border-slate-100 dark:border-slate-800">
      <app-record-count [loaded]="filteredTickets().length" [total]="tickets.length"></app-record-count>
    </div>
    <table class="w-full data-table">
      <thead>
        <tr>
          <th>Ticket</th>
          <th *ngIf="isPlatformViewer">Bank</th>
          <th *ngIf="isPlatformViewer">Assigned To</th>
          <th>Priority</th>
          <th>Status</th>
          <th>SLA</th>
          <th>Raised</th>
        </tr>
      </thead>
      <tbody>
        <tr *ngFor="let t of filteredTickets()" (click)="router.navigate(['/tickets', t.id])"
            class="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer">
          <td>
            <p class="text-sm font-bold text-slate-900 dark:text-white">{{ t.title }}</p>
            <p class="text-[11px] text-slate-400 mt-0.5">{{ categoryLabel(t.category) }}</p>
          </td>
          <td *ngIf="isPlatformViewer" class="text-sm text-slate-600 dark:text-slate-300">
            {{ t.bank?.name || '—' }}
            <div *ngIf="t.branch?.name" class="text-[10px] text-slate-400">{{ t.branch?.name }}</div>
          </td>
          <td *ngIf="isPlatformViewer" class="text-xs">
            <span *ngIf="t.assignedTo" class="text-slate-600 dark:text-slate-300">{{ t.assignedTo.firstName }} {{ t.assignedTo.lastName }}</span>
            <span *ngIf="!t.assignedTo" class="text-slate-400 italic">Unassigned</span>
          </td>
          <td>
            <span class="badge text-[10px]"
                  [class.badge-red]="t.priority === 'URGENT'" [class.badge-amber]="t.priority === 'HIGH'"
                  [class.badge-blue]="t.priority === 'MEDIUM'" [class.badge-gray]="t.priority === 'LOW'">
              {{ priorityLabel(t.priority) }}
            </span>
          </td>
          <td>
            <span class="badge text-[10px]"
                  [class.badge-blue]="t.status === 'OPEN'" [class.badge-amber]="t.status === 'IN_PROGRESS' || t.status === 'WAITING_ON_REPORTER'"
                  [class.badge-green]="t.status === 'RESOLVED' || t.status === 'CLOSED'">
              {{ statusLabel(t.status) }}
            </span>
          </td>
          <td class="text-xs">
            <span *ngIf="t.status === 'RESOLVED' || t.status === 'CLOSED'" class="text-slate-400">—</span>
            <span *ngIf="t.status !== 'RESOLVED' && t.status !== 'CLOSED'"
                  [class.text-red-600]="isOverdue(t)" [class.font-bold]="isOverdue(t)" [class.text-slate-500]="!isOverdue(t)">
              {{ isOverdue(t) ? 'Overdue' : 'Due' }} {{ t.slaDueAt | date: 'MMM d, h:mm a' }}
            </span>
          </td>
          <td class="text-xs text-slate-500">{{ t.createdAt | date: 'MMM d, y' }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</div>

<!-- New Ticket modal -->
<p-dialog [(visible)]="showCreateModal" [modal]="true" appendTo="body" position="center"
          [style]="{ width: '580px', maxWidth: '95vw' }" [showHeader]="false" contentStyleClass="p-0 bg-transparent">
  <div class="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 animate-scale-in">
    <div class="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-800/30">
      <div class="flex items-center gap-3">
        <div class="w-9 h-9 rounded-xl bg-primary-50 dark:bg-primary-900/30 flex items-center justify-center">
          <i class="pi pi-ticket text-primary-600 dark:text-primary-400"></i>
        </div>
        <h3 class="text-base font-bold text-slate-900 dark:text-white">Raise a Support Ticket</h3>
      </div>
      <button (click)="showCreateModal = false" class="btn-icon w-8 h-8 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700">
        <i class="pi pi-times text-sm"></i>
      </button>
    </div>

    <div *ngIf="createError" class="mx-6 mt-4 flex items-start gap-2.5 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-900/20 px-4 py-3">
      <i class="pi pi-exclamation-triangle text-red-500 text-sm mt-0.5 shrink-0"></i>
      <p class="text-sm text-red-700 dark:text-red-300 flex-1">{{ createError }}</p>
    </div>

    <form [formGroup]="createForm" (ngSubmit)="submitTicket()" class="px-6 py-5 space-y-4 max-h-[70vh] overflow-y-auto modal-scrollbar">
      <div class="form-group">
        <label>Title <span class="text-red-500">*</span></label>
        <input type="text" formControlName="title" placeholder="Short summary of the issue" maxlength="150"
               [class.border-red-400]="isInvalid('title')" />
        <p *ngIf="isInvalid('title')" class="text-xs text-red-500 mt-1">{{ errorMsg('title', 'Title') }}</p>
      </div>

      <div class="grid grid-cols-2 gap-4">
        <div class="form-group">
          <label>Category <span class="text-red-500">*</span></label>
          <select formControlName="category">
            <option *ngFor="let c of categoryOptions" [value]="c.value">{{ c.label }}</option>
          </select>
        </div>
        <div class="form-group">
          <label>Priority <span class="text-red-500">*</span></label>
          <select formControlName="priority">
            <option *ngFor="let p of priorityOptions" [value]="p.value">{{ p.label }} — {{ p.slaHint }}</option>
          </select>
        </div>
      </div>

      <div class="form-group" *ngIf="!myBranchId && branches.length > 0">
        <label>Branch <span class="text-slate-400 font-normal text-[10px] ml-1">(Optional — leave blank for a bank-wide issue)</span></label>
        <select formControlName="branchId">
          <option [ngValue]="null">Bank-wide issue</option>
          <option *ngFor="let b of branches" [value]="b.id">{{ b.name }}</option>
        </select>
      </div>

      <div class="form-group">
        <label>Description <span class="text-red-500">*</span></label>
        <textarea formControlName="description" rows="4" placeholder="Describe what happened, what you expected, and any error messages..."
                   [class.border-red-400]="isInvalid('description')"></textarea>
        <p *ngIf="isInvalid('description')" class="text-xs text-red-500 mt-1">{{ errorMsg('description', 'Description') }}</p>
      </div>

      <div class="form-group">
        <label>Attachments <span class="text-slate-400 font-normal text-[10px] ml-1">(Optional)</span></label>
        <app-attachment-picker [attachments]="attachments" (attachmentsChange)="attachments = $event"></app-attachment-picker>
      </div>
    </form>

    <div class="px-6 py-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 flex justify-end gap-2">
      <button type="button" (click)="showCreateModal = false" class="btn-secondary px-4 py-2 text-sm">Cancel</button>
      <button type="button" (click)="submitTicket()" [disabled]="isSubmitting" class="btn-primary px-5 py-2 text-sm gap-2">
        <i *ngIf="isSubmitting" class="pi pi-spin pi-spinner text-xs"></i>
        {{ isSubmitting ? 'Submitting...' : 'Submit Ticket' }}
      </button>
    </div>
  </div>
</p-dialog>
  `,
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
