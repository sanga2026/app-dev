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

export type LoanSettleMode = 'FULL' | 'INTEREST_ONLY' | 'PRINCIPAL_ONLY';

/**
 * "Settle Loan" — three server-computed settlement modes for a disbursed
 * loan. Named for the general action, not "Close Loan Account" — only the
 * FULL mode actually closes the account; INTEREST_ONLY/PRINCIPAL_ONLY are
 * partial repayments that leave it open. The client only ever picks a MODE
 * (and, for INTEREST_ONLY, an optional smaller amount) — every actual rupee
 * figure is computed and re-validated by MakerCheckerService.settleLoan() on
 * the server, never trusted as submitted. See loan-interest.util.ts /
 * maker-checker.service.ts for the accrual math this modal is just a front
 * end for.
 */
@Component({
  selector: 'app-loan-settle-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, DialogModule, TranslateModule],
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
          this.mode = 'FULL';
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.error = m || this.translate.instant('LOAN_SETTLE_MODAL.ERRORS.LOAD_FAILED');
        },
      });
  }

  submit() {
    if (!this.preview) return;
    this.saving = true;
    this.error = null;
    const body: any = { mode: this.mode };
    if (this.mode === 'INTEREST_ONLY') body.amount = this.interestAmount;

    this.http.patch<any>(`/maker-checker/settle/${this.loanApplicationId}`, body)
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
