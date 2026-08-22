import { Component, Input, Output, EventEmitter, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { ButtonComponent } from '../ui/button/button.component';
import { ModalShellComponent } from '../ui/modal-shell/modal-shell.component';
import { SupportAccessGrant, grantStatusLabel, grantActorName } from './support-access.types';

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
export class SupportAccessDetailModalComponent {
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

  @Output() visibleChange = new EventEmitter<boolean>();
  @Output() approveClick = new EventEmitter<string>();
  @Output() denyClick = new EventEmitter<string>();
  @Output() revokeClick = new EventEmitter<string>();

  private router = inject(Router);

  readonly statusLabel = grantStatusLabel;
  readonly actorName = grantActorName;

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
