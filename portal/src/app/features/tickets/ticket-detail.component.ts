import { Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { Subject, takeUntil, finalize } from 'rxjs';
import { MessageService } from 'primeng/api';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { AuthService } from '../auth/auth.service';
import { TicketsService, Ticket, TicketComment, TicketStatus, SupportAgentWorkload, ticketAttachmentUrl } from './tickets.service';
import { formatTicketNumber } from '../../shared/utils/ticket-number.util';
import { AttachmentPickerComponent } from '../../shared/components/attachment-picker/attachment-picker.component';
import { BackButtonComponent } from '../../shared/components/ui/back-button/back-button.component';
import { ReferenceListService, DropdownOption } from '../../core/services/reference-list.service';
import { ButtonComponent } from '../../shared/components/ui/button/button.component';
import { SearchSelectComponent, SearchSelectOption } from '../../shared/components/ui/search-select/search-select.component';

// Reuses TICKETS_LIST.STATUSES.* — the exact same status set the list page's
// filter pills already use (minus 'ALL', not relevant here).
const STATUS_OPTIONS: { value: TicketStatus; label: string }[] = [
  { value: 'OPEN', label: 'TICKETS_LIST.STATUSES.OPEN' },
  { value: 'IN_PROGRESS', label: 'TICKETS_LIST.STATUSES.IN_PROGRESS' },
  { value: 'WAITING_ON_REPORTER', label: 'TICKETS_LIST.STATUSES.WAITING_ON_REPORTER' },
  { value: 'RESOLVED', label: 'TICKETS_LIST.STATUSES.RESOLVED' },
  { value: 'CLOSED', label: 'TICKETS_LIST.STATUSES.CLOSED' },
];

@Component({
  selector: 'app-ticket-detail',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, AttachmentPickerComponent, BackButtonComponent, ButtonComponent, SearchSelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './ticket-detail.component.html',
})
export class TicketDetailComponent implements OnInit, OnDestroy {
  private route = inject(ActivatedRoute);
  private ticketsService = inject(TicketsService);
  private authService = inject(AuthService);
  private msg = inject(MessageService);
  private translate = inject(TranslateService);
  private referenceListSvc = inject(ReferenceListService);
  readonly cdr = inject(ChangeDetectorRef);
  private destroy$ = new Subject<void>();

  readonly statusOptions = STATUS_OPTIONS;
  readonly resolveUrl = ticketAttachmentUrl;
  // Platform-managed (Reference Data > TICKET_CATEGORY).
  categoryOptions: DropdownOption[] = [];

  get statusDraftOptions(): SearchSelectOption[] {
    return this.statusOptions.map((s) => ({ value: s.value, label: this.translate.instant(s.label) }));
  }
  get assigneeSelectOptions(): SearchSelectOption[] {
    return [
      { value: '', label: this.translate.instant('TICKETS_LIST.UNASSIGNED') },
      ...this.workload.map((a) => ({
        value: a.id, label: `${a.firstName} ${a.lastName} (${a.openCount} ${this.translate.instant('TICKET_DETAIL.OPEN_COUNT_SUFFIX')})`,
      })),
    ];
  }

  isPlatformViewer = false;
  loading = true;
  ticket: Ticket | null = null;
  comments: TicketComment[] = [];

  statusDraft: TicketStatus = 'OPEN';
  isUpdatingStatus = false;

  assigneeDraft: string = '';
  workload: SupportAgentWorkload[] = [];
  isLoadingWorkload = false;
  isReassigning = false;

  replyMessage = '';
  replyAttachments: any[] = [];
  replyIsInternal = false;
  isSendingReply = false;
  /** Drives the persistent header's title size, matching bank-detail/
   * branch-detail/user-detail's own compact/standard responsiveness — see
   * AuthService.dashboardLayout$. */
  currentLayout: string = 'standard';

  ngOnInit() {
    this.authService.dashboardLayout$?.pipe(takeUntil(this.destroy$)).subscribe((layout) => {
      this.currentLayout = layout || 'standard';
      this.cdr.markForCheck();
    });

    this.referenceListSvc.options('TICKET_CATEGORY')
      .pipe(takeUntil(this.destroy$))
      .subscribe((opts) => { this.categoryOptions = opts; this.cdr.markForCheck(); });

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
          this.assigneeDraft = t.assignedToUserId ?? '';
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

  categoryLabel(v: string): string { return this.categoryOptions.find(c => c.value === v)?.label ?? v; }
  statusLabel(v: string): string { const k = STATUS_OPTIONS.find(s => s.value === v)?.label; return k ? this.translate.instant(k) : v; }
  ticketNumberLabel(ticketNumber: number): string { return formatTicketNumber(ticketNumber); }
  priorityLabel(v: string): string { return this.translate.instant('TICKETS_LIST.PRIORITIES.' + v); }
  isResolved(): boolean { return this.ticket?.status === 'RESOLVED' || this.ticket?.status === 'CLOSED'; }
  isOverdue(): boolean { return !!this.ticket && !this.isResolved() && new Date(this.ticket.slaDueAt).getTime() < Date.now(); }

  changeStatus() {
    if (!this.ticket) return;
    this.isUpdatingStatus = true;
    this.ticketsService.updateStatus(this.ticket.id, { status: this.statusDraft })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isUpdatingStatus = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (t) => { this.ticket = t; this.msg.add({ severity: 'success', summary: this.translate.instant('TICKET_DETAIL.TOASTS.STATUS_UPDATED') }); },
        error: (err) => {
          this.statusDraft = this.ticket!.status;
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('TICKET_DETAIL.TOASTS.STATUS_UPDATE_FAILED') });
        },
      });
  }

  changeAssignee() {
    if (!this.ticket) return;
    this.isReassigning = true;
    this.ticketsService.assign(this.ticket.id, this.assigneeDraft || null)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isReassigning = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (t) => {
          this.ticket = t;
          this.assigneeDraft = t.assignedToUserId ?? '';
          this.loadWorkload();
          this.loadComments(t.id);
          this.msg.add({ severity: 'success', summary: this.translate.instant('TICKET_DETAIL.TOASTS.REASSIGNED') });
        },
        error: (err) => {
          this.assigneeDraft = this.ticket!.assignedToUserId ?? '';
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('TICKET_DETAIL.TOASTS.REASSIGN_FAILED') });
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
        error: (err) => this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('TICKET_DETAIL.TOASTS.REPLY_FAILED') }),
      });
  }
}
