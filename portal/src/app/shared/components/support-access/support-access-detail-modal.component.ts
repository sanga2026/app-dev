import { Component, Input, Output, EventEmitter, OnChanges, SimpleChanges, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { ButtonComponent } from '../ui/button/button.component';
import { ModalShellComponent } from '../ui/modal-shell/modal-shell.component';
import {
  SupportAccessActivity,
  SupportAccessGrant,
  SupportAccessViewItem,
  areaKey,
  durationParts,
  grantActorName,
  grantStatusLabel,
} from './support-access.types';
import { SupportViewService } from '../../../core/support-view/support-view.service';

/**
 * The one support-access detail view, shared by every screen that lists
 * grants (platform's My Requests, Bank Admin's/Branch Manager's Access
 * Requests queue) — row click opens this, both requester and approver
 * side, same as bank-detail's original tab used to before it moved to
 * dedicated pages. Presentational only: emits intents, the consuming page
 * decides what "approve"/"deny"/"revoke" actually does (call the API,
 * open a reason-confirm sub-modal, refresh its own list).
 */
@Component({
  selector: 'app-support-access-detail-modal',
  standalone: true,
  imports: [CommonModule, TranslateModule, ButtonComponent, ModalShellComponent],
  templateUrl: './support-access-detail-modal.component.html',
})
export class SupportAccessDetailModalComponent implements OnChanges {
  @Input() visible = false;
  @Input() grant: SupportAccessGrant | null = null;
  /** Whether THIS viewer may approve/deny THIS grant — the caller already
   * knows its own scope (bank-level vs. the exact branch) and computes
   * this per-row; the modal itself makes no authority decision, the
   * backend re-checks independently regardless. */
  @Input() canDecide = false;
  @Input() canRevoke = false;
  @Input() isDeciding = false;
  /** Shows the bank/branch this grant targets — irrelevant on a
   * single-bank/branch queue page (every row is already "this one"), but
   * essential on the platform's cross-bank My Requests list. */
  @Input() showScope = false;
  /** Platform side: offer "Open bank" on an active request. */
  @Input() canOpen = false;
  @Input() isOpening = false;

  @Output() visibleChange = new EventEmitter<boolean>();
  @Output() approveClick = new EventEmitter<string>();
  @Output() denyClick = new EventEmitter<string>();
  @Output() revokeClick = new EventEmitter<string>();
  @Output() openClick = new EventEmitter<string>();

  private router = inject(Router);
  private supportView = inject(SupportViewService);

  readonly statusLabel = grantStatusLabel;
  readonly actorName = grantActorName;
  readonly areaKey = areaKey;
  readonly durationParts = durationParts;

  activity: SupportAccessActivity | null = null;
  items: SupportAccessViewItem[] = [];
  activityLoading = false;
  activityError = false;
  kindFilter = '';
  private readonly PAGE = 50;

  ngOnChanges(changes: SimpleChanges): void {
    if ((changes['visible'] || changes['grant']) && this.visible && this.grant) {
      this.kindFilter = '';
      this.loadActivity(true);
    }
    if (changes['visible'] && !this.visible) {
      this.activity = null;
      this.items = [];
    }
  }

  /** Requests the bank never approved have nothing to show. */
  get hasActivity(): boolean {
    const g = this.grant;
    return !!g && g.status !== 'PENDING' && g.status !== 'DENIED';
  }

  loadActivity(reset = false): void {
    const g = this.grant;
    if (!g || !this.hasActivity) return;
    this.activityLoading = true;
    this.activityError = false;
    const offset = reset ? 0 : this.items.length;
    this.supportView.activity(g.id, { limit: this.PAGE, offset, kind: this.kindFilter || undefined }).subscribe({
      next: (res: any) => {
        const a: SupportAccessActivity = res?.data ?? res;
        this.activity = a;
        this.items = reset ? a.items : [...this.items, ...a.items];
        this.activityLoading = false;
      },
      error: () => {
        this.activityLoading = false;
        this.activityError = true;
      },
    });
  }

  setKind(kind: string): void {
    this.kindFilter = this.kindFilter === kind ? '' : kind;
    this.loadActivity(true);
  }

  /** The address without the /api/v1 prefix — easier to read. */
  shortPath(path: string): string {
    return (path || '').replace(/^\/api\/v\d+/, '');
  }

  close() {
    this.visible = false;
    this.visibleChange.emit(false);
  }

  viewTicket(ticketId: string, event: Event) {
    event.stopPropagation();
    this.close();
    this.router.navigate(['/tickets', ticketId]);
  }
}
