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
  template: `
<p-dialog [(visible)]="visible" (visibleChange)="onVisibleChange($event)"
          [modal]="true" appendTo="body" position="center"
          [style]="{ width: '460px', maxWidth: '96vw' }"
          [showHeader]="false" contentStyleClass="p-0 bg-transparent">
  <div *ngIf="visible" class="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 p-6 animate-scale-in">
    <div class="flex items-center gap-3 mb-1">
      <div class="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center text-white shrink-0">
        <i class="pi pi-arrow-down text-sm"></i>
      </div>
      <h3 class="text-lg font-bold text-slate-900 dark:text-white">{{ 'LOAN_APP_DETAIL.RECORD_REPAYMENT' | translate }}</h3>
    </div>

    <div *ngIf="loading" class="flex items-center justify-center gap-2 py-10 text-slate-400">
      <i class="pi pi-spin pi-spinner"></i> Loading…
    </div>

    <div *ngIf="error" class="flex items-start gap-2.5 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-900/20 px-4 py-3 mt-4">
      <i class="pi pi-exclamation-triangle text-red-500 text-sm mt-0.5 shrink-0"></i>
      <p class="text-sm text-red-700 dark:text-red-300 flex-1">{{ error }}</p>
      <button type="button" (click)="error = null" class="text-red-400 hover:text-red-600 shrink-0">
        <i class="pi pi-times text-xs"></i>
      </button>
    </div>

    <ng-container *ngIf="!loading && loan">
      <p class="text-sm text-slate-500 dark:text-slate-400 mt-2 mb-4" *ngIf="loan.interestOutstanding != null">
        {{ 'LOAN_APP_DETAIL.REPAYMENT_MODAL_SUBTITLE' | translate: { interest: (loan.interestOutstanding | number:'1.2-2') } }}
      </p>
      <div class="form-group">
        <label>{{ 'LOAN_APP_DETAIL.REPAYMENT_AMOUNT_INR' | translate }}</label>
        <input type="number" [(ngModel)]="amount" [ngModelOptions]="{standalone:true}" min="1" autofocus />
      </div>
      <div class="form-group">
        <label>{{ 'LOAN_APPLICATION.NOTES' | translate }}</label>
        <input type="text" [(ngModel)]="note" [ngModelOptions]="{standalone:true}" [placeholder]="'LOAN_APP_DETAIL.RECORD_REPAYMENT' | translate" />
      </div>

      <div class="flex gap-3 mt-5">
        <button type="button" (click)="close()" [disabled]="saving" class="btn-secondary flex-1 py-2.5">{{ 'COMMON.CANCEL' | translate }}</button>
        <button type="button" (click)="submit()" [disabled]="saving || !amount" class="btn-primary flex-1 py-2.5 gap-2">
          <i *ngIf="saving" class="pi pi-spin pi-spinner text-xs"></i> {{ 'LOAN_APP_DETAIL.RECORD_REPAYMENT' | translate }}
        </button>
      </div>
    </ng-container>
  </div>
</p-dialog>
  `,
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
          this.error = m || 'Could not load this loan.';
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
