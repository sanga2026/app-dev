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
  templateUrl: './ticket-detail.component.html',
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
