import { Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { Subject, takeUntil, finalize } from 'rxjs';
import { MessageService } from 'primeng/api';
import { AuthService } from '../auth/auth.service';
import { TicketsService, Ticket, TicketComment, TicketStatus, SupportAgentWorkload, ticketAttachmentUrl } from './tickets.service';
import { AttachmentPickerComponent } from '../../shared/components/attachment-picker/attachment-picker.component';
import { BackButtonComponent } from '../../shared/components/ui/back-button/back-button.component';

const STATUS_OPTIONS: { value: TicketStatus; label: string }[] = [
  { value: 'OPEN', label: 'Open' },
  { value: 'IN_PROGRESS', label: 'In Progress' },
  { value: 'WAITING_ON_REPORTER', label: 'Waiting on Reporter' },
  { value: 'RESOLVED', label: 'Resolved' },
  { value: 'CLOSED', label: 'Closed' },
];

const CATEGORY_LABELS: Record<string, string> = {
  TECHNICAL_ISSUE: 'Technical Issue', ACCOUNT_ACCESS: 'Account Access', DATA_CORRECTION: 'Data Correction',
  BILLING: 'Billing', COMPLIANCE: 'Compliance', FEATURE_REQUEST: 'Feature Request', OTHER: 'Other',
};

@Component({
  selector: 'app-ticket-detail',
  standalone: true,
  imports: [CommonModule, FormsModule, AttachmentPickerComponent, BackButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
<div *ngIf="loading" class="min-h-[60vh] flex items-center justify-center">
  <i class="pi pi-spin pi-spinner text-3xl text-primary-600"></i>
</div>

<div *ngIf="!loading && ticket" class="max-w-[1600px] mx-auto space-y-5 animate-fade-in-up">

  <app-back-button [fallback]="['/tickets']"></app-back-button>

  <!-- Header -->
  <div class="card p-5">
    <div class="flex flex-col md:flex-row md:items-start justify-between gap-4">
      <div class="flex-1 min-w-0">
        <div class="flex items-center gap-2 flex-wrap mb-1.5">
          <span class="badge text-[10px]"
                [class.badge-red]="ticket.priority === 'URGENT'" [class.badge-amber]="ticket.priority === 'HIGH'"
                [class.badge-blue]="ticket.priority === 'MEDIUM'" [class.badge-gray]="ticket.priority === 'LOW'">
            {{ ticket.priority }}
          </span>
          <span class="badge text-[10px]"
                [class.badge-blue]="ticket.status === 'OPEN'" [class.badge-amber]="ticket.status === 'IN_PROGRESS' || ticket.status === 'WAITING_ON_REPORTER'"
                [class.badge-green]="ticket.status === 'RESOLVED' || ticket.status === 'CLOSED'">
            {{ statusLabel(ticket.status) }}
          </span>
          <span class="text-[11px] text-slate-400">{{ categoryLabel(ticket.category) }}</span>
        </div>
        <h1 class="text-xl font-bold text-slate-900 dark:text-white">{{ ticket.title }}</h1>
        <p class="text-xs text-slate-400 mt-1">
          Raised by <strong class="text-slate-600 dark:text-slate-300">{{ ticket.creator?.firstName }} {{ ticket.creator?.lastName }}</strong>
          <span *ngIf="isPlatformViewer"> · {{ ticket.bank?.name }}<span *ngIf="ticket.branch?.name"> / {{ ticket.branch?.name }}</span></span>
          · {{ ticket.createdAt | date: 'MMM d, y, h:mm a' }}
        </p>
      </div>

      <!-- SLA badge -->
      <div class="shrink-0 rounded-xl border px-4 py-2.5 text-center"
           [class.border-red-200]="isOverdue()" [class.bg-red-50]="isOverdue()" [class.dark:bg-red-900\/10]="isOverdue()"
           [class.border-slate-200]="!isOverdue()" [class.dark:border-slate-700]="!isOverdue()">
        <p class="text-[10px] font-bold uppercase tracking-widest" [class.text-red-500]="isOverdue()" [class.text-slate-400]="!isOverdue()">
          {{ isResolved() ? 'Resolved' : (isOverdue() ? 'SLA Overdue' : 'SLA Due') }}
        </p>
        <p class="text-sm font-bold mt-0.5" [class.text-red-600]="isOverdue()" [class.text-slate-700]="!isOverdue()" [class.dark:text-slate-200]="!isOverdue()">
          {{ ticket.slaDueAt | date: 'MMM d, h:mm a' }}
        </p>
      </div>
    </div>

    <!-- Platform-only triage controls -->
    <div *ngIf="isPlatformViewer" class="flex items-center gap-3 mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 flex-wrap">
      <label class="text-xs font-bold text-slate-400 uppercase tracking-wider">Status</label>
      <select [(ngModel)]="statusDraft" (ngModelChange)="changeStatus()" [disabled]="isUpdatingStatus" class="w-52">
        <option *ngFor="let s of statusOptions" [value]="s.value">{{ s.label }}</option>
      </select>
      <i *ngIf="isUpdatingStatus" class="pi pi-spin pi-spinner text-slate-400 text-xs"></i>

      <label class="text-xs font-bold text-slate-400 uppercase tracking-wider ml-2">Assigned to</label>
      <select [(ngModel)]="assigneeDraft" (ngModelChange)="changeAssignee()" [disabled]="isReassigning || isLoadingWorkload" class="w-56">
        <option [ngValue]="null">Unassigned</option>
        <option *ngFor="let a of workload" [ngValue]="a.id">
          {{ a.firstName }} {{ a.lastName }} ({{ a.openCount }} open)
        </option>
      </select>
      <i *ngIf="isReassigning || isLoadingWorkload" class="pi pi-spin pi-spinner text-slate-400 text-xs"></i>
    </div>
  </div>

  <!-- Description + attachments -->
  <div class="card p-5">
    <p class="text-xs font-bold text-slate-400 uppercase tracking-widest mb-2">Description</p>
    <p class="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-line leading-relaxed">{{ ticket.description }}</p>
    <div *ngIf="ticket.attachments.length > 0" class="flex flex-wrap gap-2 mt-4">
      <a *ngFor="let a of ticket.attachments" [href]="resolveUrl(a.url)" target="_blank" rel="noopener"
         class="flex items-center gap-2 pl-2 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs">
        <img *ngIf="a.mimeType.startsWith('image/')" [src]="resolveUrl(a.url)" class="w-6 h-6 rounded object-cover" />
        <i *ngIf="!a.mimeType.startsWith('image/')" class="pi pi-file-pdf text-red-400"></i>
        <span class="text-slate-700 dark:text-slate-300">{{ a.filename }}</span>
      </a>
    </div>
  </div>

  <!-- Comment thread -->
  <div class="card p-5">
    <p class="text-xs font-bold text-slate-400 uppercase tracking-widest mb-4">Activity ({{ comments.length }})</p>

    <div *ngIf="comments.length === 0" class="text-sm text-slate-400 text-center py-6">No replies yet.</div>

    <div class="space-y-4">
      <div *ngFor="let c of comments" class="flex gap-3">
        <div class="w-8 h-8 rounded-full flex items-center justify-center text-white text-[11px] font-bold uppercase shrink-0"
             [class.bg-gradient-to-br]="true" [class.from-violet-500]="c.isInternalNote" [class.to-purple-600]="c.isInternalNote"
             [class.from-blue-500]="!c.isInternalNote" [class.to-cyan-500]="!c.isInternalNote">
          {{ c.creator?.firstName?.charAt(0) }}{{ c.creator?.lastName?.charAt(0) }}
        </div>
        <div class="flex-1 min-w-0 rounded-xl border p-3"
             [class.border-violet-200]="c.isInternalNote" [class.bg-violet-50\/50]="c.isInternalNote" [class.dark:bg-violet-900\/10]="c.isInternalNote"
             [class.border-slate-100]="!c.isInternalNote" [class.dark:border-slate-800]="!c.isInternalNote" [class.bg-slate-50\/50]="!c.isInternalNote" [class.dark:bg-slate-800\/40]="!c.isInternalNote">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="text-sm font-bold text-slate-900 dark:text-white">{{ c.creator?.firstName }} {{ c.creator?.lastName }}</span>
            <span *ngIf="c.isInternalNote" class="badge badge-purple text-[9px]">Internal note</span>
            <span class="text-[11px] text-slate-400">{{ c.createdAt | date: 'MMM d, h:mm a' }}</span>
          </div>
          <p class="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-line mt-1">{{ c.message }}</p>
          <div *ngIf="c.attachments.length > 0" class="flex flex-wrap gap-2 mt-2">
            <a *ngFor="let a of c.attachments" [href]="resolveUrl(a.url)" target="_blank" rel="noopener"
               class="flex items-center gap-1.5 pl-1.5 pr-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]">
              <img *ngIf="a.mimeType.startsWith('image/')" [src]="resolveUrl(a.url)" class="w-5 h-5 rounded object-cover" />
              <i *ngIf="!a.mimeType.startsWith('image/')" class="pi pi-file-pdf text-red-400 text-[10px]"></i>
              {{ a.filename }}
            </a>
          </div>
        </div>
      </div>
    </div>

    <!-- Reply box -->
    <div class="mt-5 pt-5 border-t border-slate-100 dark:border-slate-800 space-y-3">
      <textarea [(ngModel)]="replyMessage" rows="3" placeholder="Write a reply..."
                class="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700
                       bg-slate-50 dark:bg-slate-800/60 text-slate-900 dark:text-slate-100
                       placeholder:text-slate-400 resize-none outline-none
                       focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20"></textarea>
      <app-attachment-picker [attachments]="replyAttachments" (attachmentsChange)="replyAttachments = $event"></app-attachment-picker>
      <div class="flex items-center justify-between">
        <label *ngIf="isPlatformViewer" class="flex items-center gap-2 text-xs text-slate-500 cursor-pointer select-none">
          <input type="checkbox" [(ngModel)]="replyIsInternal" class="w-3.5 h-3.5 rounded accent-violet-600" />
          Internal note (not visible to the reporter)
        </label>
        <span *ngIf="!isPlatformViewer"></span>
        <button type="button" (click)="sendReply()" [disabled]="isSendingReply || !replyMessage.trim()" class="btn-primary px-4 py-2 text-sm gap-2 ml-auto">
          <i *ngIf="isSendingReply" class="pi pi-spin pi-spinner text-xs"></i>
          {{ isSendingReply ? 'Sending...' : 'Send Reply' }}
        </button>
      </div>
    </div>
  </div>
</div>
  `,
})
export class TicketDetailComponent implements OnInit, OnDestroy {
  private route = inject(ActivatedRoute);
  private ticketsService = inject(TicketsService);
  private authService = inject(AuthService);
  private msg = inject(MessageService);
  readonly cdr = inject(ChangeDetectorRef);
  private destroy$ = new Subject<void>();

  readonly statusOptions = STATUS_OPTIONS;
  readonly resolveUrl = ticketAttachmentUrl;

  isPlatformViewer = false;
  loading = true;
  ticket: Ticket | null = null;
  comments: TicketComment[] = [];

  statusDraft: TicketStatus = 'OPEN';
  isUpdatingStatus = false;

  assigneeDraft: string | null = null;
  workload: SupportAgentWorkload[] = [];
  isLoadingWorkload = false;
  isReassigning = false;

  replyMessage = '';
  replyAttachments: any[] = [];
  replyIsInternal = false;
  isSendingReply = false;

  ngOnInit() {
    this.isPlatformViewer = !this.authService.getUserProfile()?.bankId;
    const id = this.route.snapshot.paramMap.get('id');
    if (id) this.load(id);
    if (this.isPlatformViewer) this.loadWorkload();
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  private loadWorkload() {
    this.isLoadingWorkload = true;
    this.ticketsService.getWorkload()
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingWorkload = false; this.cdr.markForCheck(); }))
      .subscribe({ next: (agents) => { this.workload = agents; this.cdr.markForCheck(); } });
  }

  private load(id: string) {
    this.loading = true;
    this.ticketsService.get(id)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (t) => {
          this.ticket = t;
          this.statusDraft = t.status;
          this.assigneeDraft = t.assignedToUserId;
          this.loading = false;
          this.cdr.markForCheck();
          this.loadComments(id);
        },
        error: () => { this.loading = false; this.cdr.markForCheck(); },
      });
  }

  private loadComments(id: string) {
    this.ticketsService.listComments(id)
      .pipe(takeUntil(this.destroy$))
      .subscribe({ next: (c) => { this.comments = c; this.cdr.markForCheck(); } });
  }

  categoryLabel(v: string): string { return CATEGORY_LABELS[v] ?? v; }
  statusLabel(v: string): string { return STATUS_OPTIONS.find(s => s.value === v)?.label ?? v; }
  isResolved(): boolean { return this.ticket?.status === 'RESOLVED' || this.ticket?.status === 'CLOSED'; }
  isOverdue(): boolean { return !!this.ticket && !this.isResolved() && new Date(this.ticket.slaDueAt).getTime() < Date.now(); }

  changeStatus() {
    if (!this.ticket) return;
    this.isUpdatingStatus = true;
    this.ticketsService.updateStatus(this.ticket.id, { status: this.statusDraft })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isUpdatingStatus = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (t) => { this.ticket = t; this.msg.add({ severity: 'success', summary: 'Status updated' }); },
        error: (err) => {
          this.statusDraft = this.ticket!.status;
          this.msg.add({ severity: 'error', summary: 'Error', detail: err?.error?.message || 'Could not update status.' });
        },
      });
  }

  changeAssignee() {
    if (!this.ticket) return;
    this.isReassigning = true;
    this.ticketsService.assign(this.ticket.id, this.assigneeDraft)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isReassigning = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (t) => {
          this.ticket = t;
          this.assigneeDraft = t.assignedToUserId;
          this.loadWorkload();
          this.loadComments(t.id);
          this.msg.add({ severity: 'success', summary: 'Ticket reassigned' });
        },
        error: (err) => {
          this.assigneeDraft = this.ticket!.assignedToUserId;
          this.msg.add({ severity: 'error', summary: 'Error', detail: err?.error?.message || 'Could not reassign ticket.' });
        },
      });
  }

  sendReply() {
    if (!this.ticket || !this.replyMessage.trim()) return;
    this.isSendingReply = true;
    this.ticketsService.addComment(this.ticket.id, {
      message: this.replyMessage.trim(),
      attachments: this.replyAttachments,
      isInternalNote: this.replyIsInternal,
    })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isSendingReply = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (comment) => {
          this.comments = [...this.comments, comment];
          this.replyMessage = '';
          this.replyAttachments = [];
          this.replyIsInternal = false;
          // A platform reply on an OPEN ticket auto-advances it to IN_PROGRESS server-side.
          if (this.isPlatformViewer && this.ticket!.status === 'OPEN') {
            this.ticket = { ...this.ticket!, status: 'IN_PROGRESS' };
            this.statusDraft = 'IN_PROGRESS';
          }
        },
        error: (err) => this.msg.add({ severity: 'error', summary: 'Error', detail: err?.error?.message || 'Could not send reply.' }),
      });
  }
}
