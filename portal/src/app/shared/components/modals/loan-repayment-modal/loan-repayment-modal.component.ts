import {
  Component, EventEmitter, Input, Output, inject,
  ChangeDetectorRef, ChangeDetectionStrategy, OnChanges, OnDestroy, SimpleChanges,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { DialogModule } from 'primeng/dialog';
import { Subject } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';

/**
 * "Record Repayment" — a loan account's own version of a deposit/generic
 * account's Credit/Debit buttons. A payment against a loan is never a
 * generic "credit" or "debit"; it's always a repayment that first clears
 * accrued interest, then reduces principal (see
 * MakerCheckerService.recordRepayment()) — so it gets its own dedicated
 * modal/endpoint instead of the generic transaction modal, the same way
 * Disburse and Settle Loan already do. Self-fetches the loan on open
 * so it always shows the live interest-outstanding figure.
 */
@Component({
  selector: 'app-loan-repayment-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, DialogModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './loan-repayment-modal.component.html',
})
export class LoanRepaymentModalComponent implements OnChanges, OnDestroy {
  @Input() loanApplicationId!: string;
  @Input() visible = false;
  @Output() visibleChange = new EventEmitter<boolean>();
  @Output() repaid = new EventEmitter<any>();

  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  private translate = inject(TranslateService);
  private destroy$ = new Subject<void>();

  loading = false;
  saving = false;
  error: string | null = null;
  loan: any = null;
  amount: number | null = null;
  note = '';

  ngOnChanges(changes: SimpleChanges) {
    if (changes['visible'] && this.visible) {
      this.loadLoan();
    }
  }

  loadLoan() {
    this.loading = true;
    this.error = null;
    this.loan = null;
    this.amount = null;
    this.note = '';
    this.http.get<any>(`/maker-checker/${this.loanApplicationId}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => { this.loan = r.data ?? r; },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.error = m || this.translate.instant('LOAN_APP_DETAIL.COULD_NOT_LOAD_LOAN');
        },
      });
  }

  submit() {
    if (!this.amount) return;
    this.saving = true;
    this.error = null;
    this.http.patch(`/maker-checker/repay/${this.loanApplicationId}`, { amount: this.amount, note: this.note || undefined })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.saving = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res: any) => {
          this.repaid.emit(res.data ?? res);
          this.close();
        },
        error: (err) => {
          this.error = err.error?.message || this.translate.instant('LOAN_APP_DETAIL.TOASTS.REPAYMENT_FAILED');
        },
      });
  }

  onVisibleChange(v: boolean) {
    this.visible = v;
    this.visibleChange.emit(v);
  }

  close() {
    // No `if (this.saving) return` guard — the Cancel button is already
    // `[disabled]="saving"`, and submit()'s own success handler calls
    // close() while `saving` is still true (it only flips back to false in
    // the later finalize()), so that guard silently no-op'd the intended
    // auto-close-on-success, leaving the dialog stuck open with stale data
    // even though the repayment had already posted.
    this.visible = false;
    this.visibleChange.emit(false);
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }
}
