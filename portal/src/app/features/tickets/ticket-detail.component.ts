import { Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy, ViewChild, ElementRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { Subject, takeUntil, finalize } from 'rxjs';
import { MessageService } from 'primeng/api';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { AuthService } from '../auth/auth.service';
import { TicketsService, Ticket, TicketComment, TicketStatus, TicketCategory, TicketPriority, SupportAgentWorkload } from './tickets.service';
import { formatTicketNumber } from '../../shared/utils/ticket-number.util';
import { AttachmentPickerComponent } from '../../shared/components/attachment-picker/attachment-picker.component';
import { BackButtonComponent } from '../../shared/components/ui/back-button/back-button.component';
import { ReferenceListService, DropdownOption } from '../../core/services/reference-list.service';
import { ButtonComponent } from '../../shared/components/ui/button/button.component';
import { SearchSelectComponent, SearchSelectOption } from '../../shared/components/ui/search-select/search-select.component';
import { ChangeHistoryModalComponent } from '../../shared/components/modals/change-history-modal/change-history-modal.component';
import { ModalShellComponent } from '../../shared/components/ui/modal-shell/modal-shell.component';
import { ConfirmModalComponent } from '../../shared/components/modals/confirm-modal/confirm-modal.component';

// Reuses TICKETS_LIST.STATUSES.* — the exact same status set the list page's
// filter pills already use (minus 'ALL', not relevant here).
const STATUS_OPTIONS: { value: TicketStatus; label: string }[] = [
  { value: 'OPEN', label: 'TICKETS_LIST.STATUSES.OPEN' },
  { value: 'IN_PROGRESS', label: 'TICKETS_LIST.STATUSES.IN_PROGRESS' },
  { value: 'WAITING_ON_REPORTER', label: 'TICKETS_LIST.STATUSES.WAITING_ON_REPORTER' },
  { value: 'RESOLVED', label: 'TICKETS_LIST.STATUSES.RESOLVED' },
  { value: 'CLOSED', label: 'TICKETS_LIST.STATUSES.CLOSED' },
];

import { SecureDocOpenDirective, SecureDocSrcDirective } from '../../shared/directives/secure-doc.directive';

@Component({
  selector: 'app-ticket-detail',
  standalone: true,
  imports: [SecureDocOpenDirective, SecureDocSrcDirective, CommonModule, FormsModule, TranslateModule, RouterModule, AttachmentPickerComponent, BackButtonComponent, ButtonComponent, SearchSelectComponent, ChangeHistoryModalComponent, ModalShellComponent, ConfirmModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './ticket-detail.component.html',
})
export class TicketDetailComponent implements OnInit, OnDestroy {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private ticketsService = inject(TicketsService);
  private authService = inject(AuthService);
  private msg = inject(MessageService);
  private translate = inject(TranslateService);
  private referenceListSvc = inject(ReferenceListService);
  readonly cdr = inject(ChangeDetectorRef);
  private destroy$ = new Subject<void>();

  readonly statusOptions = STATUS_OPTIONS;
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
  /** Thread paging: the reply box is on top, the newest item right under it;
   * scrolling to the end of the box loads the next 10 older ones. */
  readonly THREAD_PAGE = 10;
  threadTotal = 0;
  threadHasMore = false;
  loadingOlder = false;
  @ViewChild('threadBox') threadBox?: ElementRef<HTMLDivElement>;

  statusDraft: TicketStatus = 'OPEN';
  isUpdatingStatus = false;
  showChangeHistory = false;

  /** Already-translated field-key → label map for the shared change-history
   * modal — see that component's own doc comment on why it stays
   * caller-supplied rather than hardcoded there. */
  get changeHistoryFieldLabels(): Record<string, string> {
    const keys = ['status', 'assignedToUserId', 'title', 'description', 'category', 'priority'];
    const map: Record<string, string> = {};
    for (const k of keys) {
      const key = 'TICKET_DETAIL.CHANGE_LOG.FIELDS.' + k;
      const translated = this.translate.instant(key);
      if (translated !== key) map[k] = translated;
    }
    return map;
  }

  // ── Edit / Delete ────────────────────────────────────────────────────
  // Mirrors TicketsService.update()/remove()'s own server-side guards
  // exactly (see those methods' doc comments) — a Bank Admin whose role has
  // `tickets:update` still can't edit someone ELSE's ticket, and only the
  // platform team or an eligible Support agent (role.permissions.tickets
  // .agent) can delete one at all, permission checkbox notwithstanding.
  get canEditTicket(): boolean {
    if (!this.ticket || !this.authService.hasPermission('tickets', 'update')) return false;
    const myId = this.authService.getUserProfile()?.id;
    return this.ticket.creator?.id === myId && this.ticket.status === 'OPEN';
  }
  get canDeleteTicket(): boolean {
    return this.authService.hasPermission('tickets', 'delete')
      && (this.isPlatformViewer || this.authService.hasPermission('tickets', 'agent'));
  }
  get categorySelectOptions(): SearchSelectOption[] {
    return this.categoryOptions.map((c) => ({ value: c.value, label: c.label }));
  }
  get prioritySelectOptions(): SearchSelectOption[] {
    return (['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as TicketPriority[]).map((p) => ({
      value: p, label: this.translate.instant('TICKETS_LIST.PRIORITIES.' + p),
    }));
  }

  showEditModal = false;
  isSavingEdit = false;
  editError: string | null = null;
  editTitle = '';
  editDescription = '';
  editCategory: TicketCategory | '' = '';
  editPriority: TicketPriority = 'MEDIUM';

  openEditModal() {
    if (!this.ticket) return;
    this.editTitle = this.ticket.title;
    this.editDescription = this.ticket.description;
    this.editCategory = this.ticket.category;
    this.editPriority = this.ticket.priority;
    this.editError = null;
    this.showEditModal = true;
  }

  saveEdit() {
    if (!this.ticket) return;
    if (this.editTitle.trim().length < 5) {
      this.editError = this.translate.instant('TICKET_DETAIL.EDIT.TITLE_TOO_SHORT');
      return;
    }
    if (this.editDescription.trim().length < 10) {
      this.editError = this.translate.instant('TICKET_DETAIL.EDIT.DESCRIPTION_TOO_SHORT');
      return;
    }
    this.editError = null;
    this.isSavingEdit = true;
    this.ticketsService.update(this.ticket.id, {
      title: this.editTitle.trim(),
      description: this.editDescription.trim(),
      category: this.editCategory as TicketCategory,
      priority: this.editPriority,
    })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isSavingEdit = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (t) => {
          this.ticket = t;
          this.showEditModal = false;
          this.msg.add({ severity: 'success', summary: this.translate.instant('TICKET_DETAIL.TOASTS.TICKET_UPDATED') });
        },
        error: (err) => { this.editError = err?.error?.message || this.translate.instant('COMMON.TOASTS.OPERATION_FAILED'); },
      });
  }

  showDeleteModal = false;
  isDeleting = false;

  confirmDeleteTicket() {
    if (!this.ticket) return;
    this.isDeleting = true;
    this.ticketsService.remove(this.ticket.id)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isDeleting = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: () => {
          this.msg.add({ severity: 'success', summary: this.translate.instant('TICKET_DETAIL.TOASTS.TICKET_DELETED') });
          this.router.navigate(['/tickets']);
        },
        error: (err) => {
          this.showDeleteModal = false;
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('COMMON.TOASTS.OPERATION_FAILED') });
        },
      });
  }

  assigneeDraft: string = '';
  workload: SupportAgentWorkload[] = [];
  isLoadingWorkload = false;
  isReassigning = false;

  replyMessage = '';
  replyAttachments: any[] = [];
  /** Composer mode: a reply the other side sees, or an internal note only
   * your own side sees (both sides have internal notes). */
  replyIsInternal = false;
  isSendingReply = false;

  /** Support agents (tickets "agent" flag) can take a ticket themselves. */
  get isAgent(): boolean { return this.isPlatformViewer && this.authService.hasPermission('tickets', 'agent'); }
  get myId(): string | undefined { return this.authService.getUserProfile()?.id; }
  /** Bank side may close a resolved ticket and reopen a resolved/closed one. */
  get canCustomerAct(): boolean { return !this.isPlatformViewer && this.authService.hasPermission('tickets', 'create'); }
  get canReply(): boolean { return this.authService.hasPermission('tickets', 'create'); }

  priorityDraft: TicketPriority = 'MEDIUM';
  isUpdatingPriority = false;
  isClosing = false;
  showReopen = false;
  reopenMessage = '';
  isReopening = false;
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
          this.priorityDraft = t.priority;
          this.assigneeDraft = t.assignedToUserId ?? '';
          this.loading = false;
          this.cdr.markForCheck();
          this.loadComments(id);
        },
        error: () => { this.loading = false; this.cdr.markForCheck(); },
      });
  }

  /** Loads the newest page (keeping as many items as are already shown, so a
   * refresh after a reply does not drop what the user scrolled back to) and
   * jumps to the bottom. */
  private loadComments(id: string) {
    const size = Math.min(100, Math.max(this.THREAD_PAGE, this.comments.length + 2));
    this.ticketsService.listCommentsPage(id, size)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (p) => {
          this.comments = p.data;
          this.threadTotal = p.total;
          this.threadHasMore = p.hasMore;
          this.cdr.markForCheck();
          this.scrollThreadToTop();
        },
      });
  }

  /** Enter sends (reply or note); Shift+Enter adds a new line. Ignored while
   * an Indian-language keyboard is still composing a word, and while sending. */
  onComposerEnter(e: KeyboardEvent) {
    if (e.shiftKey || e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    if (this.isSendingReply || !this.replyMessage.trim()) return;
    this.sendReply();
  }

  /** Kept oldest-first from the API; shown newest-first. */
  get newestFirst(): TicketComment[] { return [...this.comments].reverse(); }
  trackComment(_: number, c: TicketComment) { return c.id; }

  onThreadScroll() {
    const box = this.threadBox?.nativeElement;
    if (!box || box.scrollTop + box.clientHeight < box.scrollHeight - 40) return;
    this.loadOlder();
  }

  loadOlder() {
    if (!this.ticket || !this.threadHasMore || this.loadingOlder || this.comments.length === 0) return;
    this.loadingOlder = true;
    this.cdr.markForCheck();
    this.ticketsService.listCommentsPage(this.ticket.id, this.THREAD_PAGE, this.comments[0].id)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loadingOlder = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (p) => {
          const seen = new Set(this.comments.map((c) => c.id));
          this.comments = [...p.data.filter((c) => !seen.has(c.id)), ...this.comments];
          this.threadTotal = p.total;
          this.threadHasMore = p.hasMore;
          this.cdr.markForCheck();
        },
      });
  }

  private scrollThreadToTop() {
    setTimeout(() => {
      const box = this.threadBox?.nativeElement;
      if (box) box.scrollTop = 0;
    });
  }

  categoryLabel(v: string): string { return this.categoryOptions.find(c => c.value === v)?.label ?? v; }
  statusLabel(v: string): string { const k = STATUS_OPTIONS.find(s => s.value === v)?.label; return k ? this.translate.instant(k) : v; }
  ticketNumberLabel(ticketNumber: number): string { return formatTicketNumber(ticketNumber); }
  priorityLabel(v: string): string { return this.translate.instant('TICKETS_LIST.PRIORITIES.' + v); }
  priorityClass(p: string): string {
    return p === 'URGENT' ? 'badge-red' : p === 'HIGH' ? 'badge-amber' : p === 'MEDIUM' ? 'badge-blue' : 'badge-gray';
  }
  statusClass(st: string): string {
    return st === 'OPEN' ? 'badge-blue' : st === 'IN_PROGRESS' || st === 'WAITING_ON_REPORTER' ? 'badge-amber' : st === 'RESOLVED' ? 'badge-green' : 'badge-gray';
  }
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
        next: () => {
          const wasNote = this.replyIsInternal;
          this.replyMessage = '';
          this.replyAttachments = [];
          this.msg.add({ severity: 'success', summary: this.translate.instant(wasNote ? 'TICKET_DETAIL.TOASTS.NOTE_SAVED' : 'TICKET_DETAIL.TOASTS.REPLY_SENT') });
          // The server may have moved the status (reply on OPEN / WAITING).
          this.refresh();
        },
        error: (err) => this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('TICKET_DETAIL.TOASTS.REPLY_FAILED') }),
      });
  }

  /** Reload the ticket and its thread after an action, without the spinner. */
  refresh() {
    if (!this.ticket) return;
    const id = this.ticket.id;
    this.ticketsService.get(id).pipe(takeUntil(this.destroy$)).subscribe({
      next: (t) => {
        this.ticket = t; this.statusDraft = t.status; this.priorityDraft = t.priority;
        this.assigneeDraft = t.assignedToUserId ?? ''; this.cdr.markForCheck();
      },
    });
    this.loadComments(id);
  }

  private fail(err: any, fallbackKey: string) {
    this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant(fallbackKey) });
  }

  changePriority() {
    if (!this.ticket || this.priorityDraft === this.ticket.priority) return;
    this.isUpdatingPriority = true;
    this.ticketsService.setPriority(this.ticket.id, this.priorityDraft)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isUpdatingPriority = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: () => { this.msg.add({ severity: 'success', summary: this.translate.instant('TICKET_DETAIL.TOASTS.PRIORITY_UPDATED') }); this.refresh(); },
        error: (err) => { this.priorityDraft = this.ticket!.priority; this.fail(err, 'COMMON.TOASTS.OPERATION_FAILED'); },
      });
  }

  assignToMe() {
    if (!this.myId) return;
    this.assigneeDraft = this.myId;
    this.changeAssignee();
  }

  closeTicket() {
    if (!this.ticket) return;
    this.isClosing = true;
    this.ticketsService.closeByCustomer(this.ticket.id)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isClosing = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: () => { this.msg.add({ severity: 'success', summary: this.translate.instant('TICKET_DETAIL.TOASTS.CLOSED') }); this.refresh(); },
        error: (err) => this.fail(err, 'COMMON.TOASTS.OPERATION_FAILED'),
      });
  }

  reopenTicket() {
    if (!this.ticket || this.reopenMessage.trim().length < 3) return;
    this.isReopening = true;
    this.ticketsService.reopen(this.ticket.id, this.reopenMessage.trim())
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isReopening = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: () => {
          this.showReopen = false; this.reopenMessage = '';
          this.msg.add({ severity: 'success', summary: this.translate.instant('TICKET_DETAIL.TOASTS.REOPENED') });
          this.refresh();
        },
        error: (err) => this.fail(err, 'COMMON.TOASTS.OPERATION_FAILED'),
      });
  }

  /** A status / priority / assignment change, in the viewer's language. */
  eventText(c: TicketComment): string {
    let e: any = null;
    try { e = JSON.parse(c.message); } catch { return c.message; }
    // A bank never sees which Platform Owner acted; the server blanks the name.
    const by = e?.by || this.translate.instant('TICKET_DETAIL.SUPPORT_TEAM');
    if (e?.e === 'STATUS') {
      const to = this.statusLabel(e.to);
      return this.translate.instant(e.reopened ? 'TICKET_DETAIL.EVENT.REOPENED' : 'TICKET_DETAIL.EVENT.STATUS', { by, to });
    }
    if (e?.e === 'PRIORITY') return this.translate.instant('TICKET_DETAIL.EVENT.PRIORITY', { by, to: this.priorityLabel(e.to) });
    if (e?.e === 'ASSIGN') {
      if (e.auto) return this.translate.instant('TICKET_DETAIL.EVENT.AUTO_ASSIGNED', { to: e.to });
      return e.to
        ? this.translate.instant('TICKET_DETAIL.EVENT.ASSIGNED', { by, to: e.to })
        : this.translate.instant('TICKET_DETAIL.EVENT.UNASSIGNED', { by });
    }
    return c.message;
  }
  eventIcon(c: TicketComment): string {
    try {
      const e = JSON.parse(c.message);
      return e.e === 'PRIORITY' ? 'pi-flag' : e.e === 'ASSIGN' ? 'pi-user' : e.reopened ? 'pi-replay' : 'pi-sync';
    } catch { return 'pi-info-circle'; }
  }
  /** Platform-side author (support team), from the bank's point of view. */
  isPlatformAuthor(c: TicketComment): boolean {
    return (c.noteSide ?? (c.creator && !(c.creator as any).bankId ? 'PLATFORM' : 'BANK')) === 'PLATFORM';
  }

  /** creator/c.creator are AuditActor-shaped (see audit-identity.util.ts) —
   * the global AuditIdentityInterceptor already resolves them app-wide, so
   * bankId/branchId ride along for free; never linked when masked as System. */
  actorLink(actor: any): any[] | null {
    if (!actor?.id || actor.isSystem) return null;
    if (actor.branchId && actor.bankId) return ['/banks', actor.bankId, 'branches', actor.branchId, 'staff', actor.id];
    if (actor.bankId) return ['/banks', actor.bankId, 'users', actor.id];
    return ['/users', actor.id];
  }

  bankLink(): any[] | null {
    return this.ticket?.bankId ? ['/banks', this.ticket.bankId] : null;
  }

  branchLink(): any[] | null {
    return this.ticket?.bankId && this.ticket?.branchId ? ['/banks', this.ticket.bankId, 'branches', this.ticket.branchId] : null;
  }
}
