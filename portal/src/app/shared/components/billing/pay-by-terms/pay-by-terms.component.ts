import { ChangeDetectionStrategy, ChangeDetectorRef, Component, EventEmitter, Input, Output, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { ModalShellComponent } from '../../ui/modal-shell/modal-shell.component';
import { ButtonComponent } from '../../ui/button/button.component';

/**
 * Platform only: how many days a bank has to pay after each period ends,
 * and extra time for the current bill, with a reason (docs/plans.md,
 * "Paying later"). Billing still happens at the period end and nothing is
 * cancelled; reminders and suspension follow the new pay-by date.
 */
@Component({
  selector: 'app-pay-by-terms',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ModalShellComponent, ButtonComponent],
  templateUrl: './pay-by-terms.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PayByTermsComponent {
  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  private toast = inject(MessageService);
  private translate = inject(TranslateService);

  @Input() bankId = '';
  /** GET …/subscription/payment-status data. */
  @Input() status: any = null;
  @Output() saved = new EventEmitter<void>();

  open = false;
  step: 'EDIT' | 'CONFIRM' = 'EDIT';
  saving = false;
  termsDays = 0;
  extendUntil = '';
  removeExtension = false;
  reason = '';
  error = '';

  get minDate(): string {
    const d = new Date(); d.setDate(d.getDate() + 1);
    return d.toISOString().slice(0, 10);
  }

  /** The pay-by date the bank will have after saving. */
  get newPayBy(): Date | null {
    if (!this.status) return null;
    const end = new Date(this.status.periodEnd);
    const byTerms = new Date(end); byTerms.setDate(byTerms.getDate() + (Number(this.termsDays) || 0));
    const ext = this.removeExtension ? null
      : this.extendUntil ? new Date(this.extendUntil)
      : this.status.paymentExtendedUntil ? new Date(this.status.paymentExtendedUntil) : null;
    return ext && ext > byTerms ? ext : byTerms;
  }

  get changed(): boolean {
    return (Number(this.termsDays) || 0) !== (this.status?.paymentTermsDays ?? 0) || !!this.extendUntil || this.removeExtension;
  }

  get canReview(): boolean {
    const t = Number(this.termsDays);
    return this.changed && Number.isInteger(t) && t >= 0 && t <= 90 && this.reason.trim().length >= 5;
  }

  show() {
    this.termsDays = this.status?.paymentTermsDays ?? 0;
    this.extendUntil = '';
    this.removeExtension = false;
    this.reason = '';
    this.error = '';
    this.step = 'EDIT';
    this.open = true;
    this.cdr.markForCheck();
  }

  save() {
    this.saving = true; this.error = '';
    const body: any = { reason: this.reason.trim() };
    if ((Number(this.termsDays) || 0) !== (this.status?.paymentTermsDays ?? 0)) body.paymentTermsDays = Number(this.termsDays) || 0;
    if (this.removeExtension) body.extendUntil = null;
    else if (this.extendUntil) body.extendUntil = this.extendUntil;
    this.http.patch<any>(`/banks/${this.bankId}/subscription/payment-terms`, body).subscribe({
      next: (res) => {
        this.saving = false; this.open = false;
        this.toast.add({ severity: 'success', summary: res?.message ?? this.translate.instant('PAY_BY.SAVED') });
        this.saved.emit();
        this.cdr.markForCheck();
      },
      error: (e) => {
        this.saving = false; this.step = 'EDIT';
        this.error = e?.error?.message ?? this.translate.instant('PAY_BY.FAILED');
        this.cdr.markForCheck();
      },
    });
  }
}
