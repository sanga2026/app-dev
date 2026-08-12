import {
  Component, EventEmitter, Input, Output, inject,
  ChangeDetectorRef, ChangeDetectionStrategy, OnChanges, OnDestroy, SimpleChanges,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { DialogModule } from 'primeng/dialog';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Subject } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';
import { ButtonComponent } from '../../ui/button/button.component';

export type LoanSettleMode = 'FULL' | 'INTEREST_ONLY' | 'PRINCIPAL_ONLY';

/**
 * "Settle Loan" — also this loan account's Record Repayment surface (the
 * two used to be separate modals; merged here so a teller has one place to
 * pay against a loan, whether that's a small partial repayment or paying it
 * off entirely). Three modes:
 *  - FULL ("Repayment"): a free-editable amount, defaulted to the full
 *    payoff figure but reducible to any partial amount. Submitting the FULL
 *    payoff figure routes through MakerCheckerService.settleLoan()'s FULL
 *    mode (closes the account, applies any foreclosure charge); any smaller
 *    amount routes through recordRepayment() instead (interest-then-
 *    principal, account stays open) — see isFullPayoff()/submit() below.
 *  - INTEREST_ONLY / PRINCIPAL_ONLY: unchanged server-computed partial
 *    settlements that leave the account open.
 * Every actual rupee figure is computed and re-validated server-side —
 * INTEREST_ONLY's amount and the FULL-mode repayment amount are both
 * re-checked against a freshly recomputed outstanding figure on submit
 * (MakerCheckerService.settleLoan()/recordRepayment()), never trusted as
 * submitted. See loan-interest.util.ts / maker-checker.service.ts.
 */
@Component({
  selector: 'app-loan-settle-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, DialogModule, TranslateModule, ButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './loan-settle-modal.component.html',
})
export class LoanSettleModalComponent implements OnChanges, OnDestroy {
  @Input() loanApplicationId!: string;
  @Input() visible = false;
  @Output() visibleChange = new EventEmitter<boolean>();
  @Output() settled = new EventEmitter<any>();

  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  private translate = inject(TranslateService);
  private destroy$ = new Subject<void>();

  loading = false;
  saving = false;
  error: string | null = null;
  preview: any = null;
  mode: LoanSettleMode = 'FULL';
  interestAmount = 0;

  /** 0 = choose what/how much to pay, 1 = review the computed effect before
   * actually submitting — nothing is charged until Confirm on step 1. */
  step: 0 | 1 = 0;

  // FULL-mode ("Repayment") fields — a plain repayment amount, prefilled to
  // the full payoff figure so leaving it untouched behaves exactly like the
  // old dedicated "Full Payoff & Close" option did.
  repaymentAmount: number | null = null;
  repaymentNote = '';

  ngOnChanges(changes: SimpleChanges) {
    if (changes['visible'] && this.visible) {
      this.loadPreview();
    }
  }

  loadPreview() {
    this.loading = true;
    this.error = null;
    this.preview = null;
    this.http.get<any>(`/maker-checker/${this.loanApplicationId}/closure-preview`, { params: { days: 0 } })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          this.preview = r.data ?? r;
          this.interestAmount = this.preview.interestOutstanding;
          this.repaymentAmount = this.preview.totalPayableToClose;
          this.repaymentNote = '';
          this.mode = 'FULL';
          this.step = 0;
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.error = m || this.translate.instant('LOAN_SETTLE_MODAL.ERRORS.LOAD_FAILED');
        },
      });
  }

  /** True once the FULL-mode amount actually equals the full payoff figure
   * (a small epsilon absorbs float rounding on the input) — that's the one
   * case that closes the account instead of just recording a repayment. */
  get isFullPayoff(): boolean {
    return this.mode === 'FULL' && !!this.preview && this.repaymentAmount != null
      && this.repaymentAmount >= this.preview.totalPayableToClose - 0.005;
  }

  get repaymentAmountInvalid(): boolean {
    if (this.mode !== 'FULL' || !this.preview) return false;
    if (this.repaymentAmount == null || !(this.repaymentAmount > 0)) return true;
    return this.repaymentAmount > this.preview.totalPayableToClose + 0.005;
  }

  get interestAmountInvalid(): boolean {
    if (this.mode !== 'INTEREST_ONLY' || !this.preview) return false;
    if (!(this.interestAmount > 0)) return true;
    return this.interestAmount > this.preview.interestOutstanding + 0.005;
  }

  /** Gates moving from step 0 (choose) to step 1 (review) — PRINCIPAL_ONLY
   * has no editable amount, so it's never invalid. */
  get currentAmountInvalid(): boolean {
    if (this.mode === 'FULL') return this.repaymentAmountInvalid;
    if (this.mode === 'INTEREST_ONLY') return this.interestAmountInvalid;
    return false;
  }

  /** The exact amount the review step shows and (for FULL/INTEREST_ONLY)
   * the same figure submit() sends — PRINCIPAL_ONLY's is always the live
   * principalOutstanding since that mode has no editable amount. */
  get reviewAmount(): number {
    if (!this.preview) return 0;
    if (this.mode === 'FULL') return this.repaymentAmount ?? 0;
    if (this.mode === 'INTEREST_ONLY') return this.interestAmount;
    return this.preview.principalOutstanding;
  }

  goToReview() {
    if (!this.preview || this.currentAmountInvalid) return;
    this.step = 1;
  }

  backToSelect() {
    this.step = 0;
  }

  submit() {
    if (!this.preview) return;
    if (this.currentAmountInvalid) return;
    this.saving = true;
    this.error = null;

    const request$ = (this.mode === 'FULL' && !this.isFullPayoff)
      ? this.http.patch<any>(`/maker-checker/repay/${this.loanApplicationId}`, { amount: this.repaymentAmount, note: this.repaymentNote || undefined })
      : this.http.patch<any>(`/maker-checker/settle/${this.loanApplicationId}`, this.mode === 'INTEREST_ONLY' ? { mode: this.mode, amount: this.interestAmount } : { mode: this.mode });

    request$
      .pipe(takeUntil(this.destroy$), finalize(() => { this.saving = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          this.settled.emit(r.data ?? r);
          this.close();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.error = m || this.translate.instant('LOAN_SETTLE_MODAL.ERRORS.SETTLE_FAILED');
        },
      });
  }

  onVisibleChange(v: boolean) {
    this.visible = v;
    this.visibleChange.emit(v);
  }

  close() {
    this.visible = false;
    this.visibleChange.emit(false);
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }
}
