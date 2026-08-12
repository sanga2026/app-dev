import {
  Component, EventEmitter, Input, Output, inject,
  ChangeDetectorRef, ChangeDetectionStrategy, OnChanges, OnDestroy, SimpleChanges,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Subject } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';
import { ModalShellComponent } from '../../ui/modal-shell/modal-shell.component';
import { ButtonComponent } from '../../ui/button/button.component';

/**
 * "Disburse Loan" — extracted out of loan-application-detail.component.ts so
 * the same flow (fetch the loan's product-driven fee/share-credit defaults,
 * let the disburser override either, submit) can also run inside My Tasks'
 * reading pane for an already-approved loan, without duplicating the logic.
 * Self-fetches the loan on open (like LoanSettleModalComponent) so it always
 * has fresh product data regardless of what the caller already loaded.
 */
@Component({
  selector: 'app-loan-disburse-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ModalShellComponent, ButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './loan-disburse-modal.component.html',
})
export class LoanDisburseModalComponent implements OnChanges, OnDestroy {
  @Input() loanApplicationId!: string;
  @Input() visible = false;
  // When true, the loan is still PENDING — submit() approves it first, then
  // immediately disburses with the (possibly adjusted) fee/share-credit
  // figures, in one confirm click. Used by My Tasks' inbox for an approver
  // who also holds disburse rights, so they don't have to leave the reading
  // pane and separately track down the now-approved loan to pay it out.
  @Input() alsoApprove = false;
  @Output() visibleChange = new EventEmitter<boolean>();
  @Output() disbursed = new EventEmitter<any>();

  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  private translate = inject(TranslateService);
  private destroy$ = new Subject<void>();

  loading = false;
  saving = false;
  error: string | null = null;
  loan: any = null;
  disburseAmount: number | null = null;
  disburseProcessingFee: number | null = null;
  disburseShareCredit: number | null = null;
  private computedProcessingFee = 0;
  private computedShareCredit = 0;

  ngOnChanges(changes: SimpleChanges) {
    if (changes['visible'] && this.visible) {
      this.loadLoan();
    }
  }

  // Same FLAT/PERCENTAGE math as disburseRequest() on the backend — a
  // client-side preview only; the server recomputes authoritatively (or
  // applies the override, if the branch changed it from this default).
  private computeCharge(type: string | null | undefined, value: number | null | undefined, amount: number): number {
    if (!type || value == null) return 0;
    return Number((type === 'FLAT' ? value : amount * (value / 100)).toFixed(2));
  }

  loadLoan() {
    this.loading = true;
    this.error = null;
    this.loan = null;
    this.http.get<any>(`/maker-checker/${this.loanApplicationId}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          this.loan = r.data ?? r;
          this.disburseAmount = this.loan.loanAmount ?? null;
          const amount = Number(this.disburseAmount) || 0;
          this.computedProcessingFee = this.computeCharge(this.loan.product?.processingFeeType, this.loan.product?.processingFeeValue, amount);
          this.computedShareCredit = this.computeCharge(this.loan.product?.shareCreditType, this.loan.product?.shareCreditValue, amount);
          this.disburseProcessingFee = this.computedProcessingFee;
          this.disburseShareCredit = this.computedShareCredit;
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.error = m || this.translate.instant('LOAN_APP_DETAIL.COULD_NOT_LOAD_LOAN');
        },
      });
  }

  submit() {
    if (!this.loan) return;
    this.saving = true;
    this.error = null;
    if (this.alsoApprove) {
      // Approve first — disburse requires status APPROVED server-side, so
      // this must complete before the disburse call fires. If approval
      // itself fails (e.g. someone else already acted on it), stop here
      // rather than attempting a disbursement that would also be rejected.
      this.http.patch(`/maker-checker/approve/${this.loanApplicationId}`, {})
        .pipe(takeUntil(this.destroy$))
        .subscribe({
          next: () => this.doDisburse(),
          error: (err) => {
            this.saving = false;
            this.error = err.error?.message || this.translate.instant('LOAN_APP_DETAIL.TOASTS.APPROVE_FAILED');
            this.cdr.detectChanges();
          },
        });
    } else {
      this.doDisburse();
    }
  }

  private doDisburse() {
    const body: any = this.disburseAmount ? { disbursedAmount: this.disburseAmount } : {};
    if (this.disburseProcessingFee != null && this.disburseProcessingFee !== this.computedProcessingFee) {
      body.processingFeeOverride = this.disburseProcessingFee;
    }
    if (this.disburseShareCredit != null && this.disburseShareCredit !== this.computedShareCredit) {
      body.shareCreditOverride = this.disburseShareCredit;
    }
    this.http.patch<any>(`/maker-checker/disburse/${this.loanApplicationId}`, body)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.saving = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res) => {
          // close()'s own guard (`if (this.saving) return`) exists so a user
          // can't dismiss the modal mid-request via Cancel/backdrop — but
          // `saving` isn't cleared until finalize() runs, which fires AFTER
          // this callback, so calling close() here always hit that same
          // guard and silently no-op'd. Clear it first so the programmatic
          // close-on-success actually closes.
          this.saving = false;
          this.disbursed.emit(res.data ?? res);
          this.close();
        },
        error: (err) => {
          this.error = err.error?.message || this.translate.instant('LOAN_APP_DETAIL.TOASTS.DISBURSE_FAILED');
        },
      });
  }

  onVisibleChange(v: boolean) {
    this.visible = v;
    this.visibleChange.emit(v);
  }

  close() {
    if (this.saving) return;
    this.visible = false;
    this.visibleChange.emit(false);
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }
}
