import { Component, Input, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { ButtonComponent } from '../../ui/button/button.component';
import { ModalShellComponent, ModalSize } from '../../ui/modal-shell/modal-shell.component';

/** Thin wrapper around app-modal-shell for the single "are you sure?"
 * confirm-prompt shape — this used to hand-roll its own backdrop/card/
 * teleport-to-body boilerplate (the ORIGINAL source modal-shell's own doc
 * comment credits for that fix), which now all lives in modal-shell
 * instead. Public API (inputs/outputs) is unchanged from before this
 * conversion — every existing `<app-confirm-modal>` call site across the
 * app keeps working with zero changes. */
@Component({
  selector: 'app-confirm-modal',
  standalone: true,
  imports: [CommonModule, TranslateModule, ButtonComponent, ModalShellComponent],
  templateUrl: './confirm-modal.component.html',
})
export class ConfirmModalComponent {
  // 🎛️ State Controls
  @Input() visible: boolean = false;
  @Input() isProcessing: boolean = false;
  /** Defaults to 'md' (the size every existing confirm-modal call site was
   * already implicitly built around) — override for a confirm modal that
   * wraps a real form rather than a one-line "are you sure?" prompt (e.g.
   * a bank/branch picker + resource chips + reason field), which needs
   * more width than 'md' (max-w-md) gives it. */
  @Input() size: ModalSize = 'md';

  // 📝 Text Configuration — empty means "use the component's own translated default" (see template)
  @Input() title: string = '';
  @Input() confirmText: string = '';
  @Input() processingText: string = '';
  @Input() cancelText: string = '';

  /**
   * Colour of the confirm button, and of the header icon that goes with it.
   *
   * Defaults to 'danger' because the overwhelming majority of confirmations
   * in this app are destructive — delete, deactivate, revoke, deny, clear.
   * The one case that must override it is a modal whose confirm flips
   * direction: the same dialog that says "Yes, Deactivate" also says "Yes,
   * Activate", and painting a positive action in the destructive colour
   * trains people to ignore red. Pass 'primary' for the positive branch.
   */
  @Input() confirmVariant: 'danger' | 'primary' = 'danger';

  // 📡 Event Emitters
  @Output() visibleChange = new EventEmitter<boolean>();
  @Output() confirm = new EventEmitter<void>();

  public close() {
    if (this.isProcessing) return; // Lock the modal while API is running
    this.visible = false;
    this.visibleChange.emit(this.visible); // Supports two-way binding: [(visible)]
  }

  public onConfirm() {
    this.confirm.emit();
  }
}
