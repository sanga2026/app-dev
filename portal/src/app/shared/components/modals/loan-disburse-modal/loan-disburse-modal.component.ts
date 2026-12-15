import {
  Component, EventEmitter, Input, Output, inject,
  ChangeDetectorRef, ChangeDetectionStrategy, OnChanges, OnDestroy, SimpleChanges,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormArray, FormBuilder, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Subject } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';
import { ModalShellComponent } from '../../ui/modal-shell/modal-shell.component';
import { ButtonComponent } from '../../ui/button/button.component';
import {
  BranchFundsPanelComponent,
  BranchFunds,
} from '../../ui/branch-funds-panel/branch-funds-panel.component';
import {
  LoanDeductionsInputComponent,
  buildDeductionRow,
  collectDeductions,
  mapDeductionHeadOptions,
} from '../../ui/loan-deductions-input/loan-deductions-input.component';
import { SearchSelectOption } from '../../ui/search-select/search-select.component';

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
  imports: [
    CommonModule, FormsModule, ReactiveFormsModule, TranslateModule,
    ModalShellComponent, ButtonComponent,
    BranchFundsPanelComponent, LoanDeductionsInputComponent,
  ],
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
  private fb = inject(FormBuilder);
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

  // What the branch has to lend with, and the heads a deduction may credit —
  // both from one /funding-context call, fired once the loan tells us which
  // branch it belongs to.
  funds: BranchFunds | null = null;
  fundsLoading = false;
  headOptions: SearchSelectOption[] = [];
  deductionsArray: FormArray = this.fb.array([]);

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
          // Carried over from the application so the approver sees what the
          // maker asked for — and can still change it, since the amount only
          // becomes final here.
          this.deductionsArray = this.fb.array(
            (this.loan.deductions ?? []).map((d: any) =>
              buildDeductionRow(this.fb, { glAccountId: d.glAccountId, amount: Number(d.amount) }),
            ),
          );
          this.loadFundingContext();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.error = m || this.translate.instant('LOAN_APP_DETAIL.COULD_NOT_LOAD_LOAN');
        },
      });
  }

  /**
   * The branch's position and the postable heads. Failure is deliberately
   * silent: this is context around the disbursement, and losing it must never
   * stop someone paying out a loan they are entitled to pay out. The API
   * enforces both rules regardless of what this call returned.
   */
  private loadFundingContext() {
    const bankId = this.loan?.bankId;
    const branchId = this.loan?.branchId;
    if (!bankId || !branchId) return;
    this.fundsLoading = true;
    this.http.get<any>(`/banks/${bankId}/branches/${branchId}/loans/funding-context`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.fundsLoading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          const data = r.data ?? r;
          this.funds = data.funds ?? null;
          this.headOptions = mapDeductionHeadOptions(
            data.deductionHeads,
            this.translate.currentLang,
          );
        },
        error: () => { this.funds = null; this.headOptions = []; },
      });
  }

  /** Everything held back by the product's own rules, so the deductions
   *  editor can show what actually reaches the borrower. */
  get otherHeldBack(): number {
    return (Number(this.disburseProcessingFee) || 0) + (Number(this.disburseShareCredit) || 0);
  }

  onDeductionsChanged() {
    this.cdr.detectChanges();
  }

  submit() {
    if (!this.loan) return;
    this.saving = true;
    this.error = null;
    this.doDisburse();
  }

  private doDisburse() {
    const body: any = this.disburseAmount ? { disbursedAmount: this.disburseAmount } : {};
    if (this.disburseProcessingFee != null && this.disburseProcessingFee !== this.computedProcessingFee) {
      body.processingFeeOverride = this.disburseProcessingFee;
    }
    if (this.disburseShareCredit != null && this.disburseShareCredit !== this.computedShareCredit) {
      body.shareCreditOverride = this.disburseShareCredit;
    }
    // Always sent, never conditionally: an empty list is a real instruction
    // here ("the approver removed the maker's deductions"), and omitting it
    // would silently fall back to what the application asked for.
    body.deductions = collectDeductions(this.deductionsArray);
    // One atomic server call when the loan still needs approving, instead of
    // the old approve-then-disburse pair of requests: if the disbursement
    // half fails, the approval half rolls back with it, so a retry starts
    // from a clean PENDING loan. The old sequence could commit the approval
    // and then fail the payout, leaving this modal permanently stuck —
    // every retry re-sent the approve call and got back "Loan is in
    // APPROVED status, but PENDING is required".
    const url = this.alsoApprove
      ? `/maker-checker/approve-and-disburse/${this.loanApplicationId}`
      : `/maker-checker/disburse/${this.loanApplicationId}`;
    this.http.patch<any>(url, body)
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
