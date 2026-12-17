import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

export type LifecycleAction = 'SUSPENDED' | 'UNDEPLOYED' | 'BRANCH_SUSPENDED' | 'HOSTING_CHANGED';

export interface LifecycleReason {
  reasonCode: string;
  note: string;
}

/** Same lists as api/src/modules/tenant-lifecycle/lifecycle.constants.ts. */
export const LIFECYCLE_REASONS: Record<LifecycleAction, string[]> = {
  SUSPENDED: ['NON_PAYMENT', 'COMPLIANCE', 'BANK_REQUEST', 'SECURITY', 'CONTRACT_ENDED', 'MOVED_TO_OFFICE_SERVER', 'OTHER'],
  UNDEPLOYED: ['SETUP_INCOMPLETE', 'COMPLIANCE', 'BANK_REQUEST', 'NON_PAYMENT', 'MOVED_TO_OFFICE_SERVER', 'OTHER'],
  BRANCH_SUSPENDED: ['BRANCH_CLOSED', 'BRANCH_MERGED', 'TEMPORARY_CLOSURE', 'NON_PAYMENT', 'BANK_REQUEST', 'COMPLIANCE', 'OTHER'],
  HOSTING_CHANGED: ['BANK_REQUEST', 'NO_INTERNET', 'DATA_IN_OFFICE', 'COST', 'OTHER'],
};

export const emptyReason = (): LifecycleReason => ({ reasonCode: '', note: '' });

/** True when the reason can be sent: one is chosen, and "Other" has a note. */
export const reasonComplete = (r: LifecycleReason | null | undefined): boolean =>
  !!r?.reasonCode && (r.reasonCode !== 'OTHER' || !!r.note.trim());

/**
 * Reason picker shown inside a confirm dialog whenever a bank or branch is
 * suspended, undeployed or moved between cloud and office server. The
 * choice is stored in the bank's life history (Platform → Customers).
 */
@Component({
  selector: 'app-lifecycle-reason',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './lifecycle-reason.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LifecycleReasonComponent {
  @Input({ required: true }) action!: LifecycleAction;
  @Input() value: LifecycleReason = emptyReason();
  @Input() showError = false;
  @Output() valueChange = new EventEmitter<LifecycleReason>();

  get reasons(): string[] {
    return LIFECYCLE_REASONS[this.action] ?? [];
  }

  setCode(code: string) {
    this.valueChange.emit({ ...this.value, reasonCode: code });
  }

  setNote(note: string) {
    this.valueChange.emit({ ...this.value, note: note.slice(0, 500) });
  }
}
