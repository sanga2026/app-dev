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
import { OfflineService } from '../../../../core/offline/offline.service';
import { formatCurrencyRounded } from '../../../utils/format.util';

export type LoanSettleMode = 'FULL' | 'INTEREST_ONLY' | 'PRINCIPAL_ONLY';

/**
 * "Settle Loan" — also this loan account's Record Repayment surface (the
 * two used to be separate modals; merged here so a teller has one place to
 * pay against a loan, whether that's a small partial repayment or paying it
 * off entirely). Three modes:
 *  - FULL ("Repayment"): a free-editable amount, defaulted to the full
 *    payoff figure but reducible to any partial amount. Submitting the FULL
 *    payoff figure (or MORE — see below) routes through
 *    MakerCheckerService.settleLoan()'s FULL mode (closes the account,
 *    applies any foreclosure charge); any smaller amount routes through
 *    recordRepayment() instead (interest-then-principal, account stays
 *    open) — see isFullPayoff()/submit() below.
 *  - INTEREST_ONLY / PRINCIPAL_ONLY: each a free-editable amount up to its
 *    own outstanding figure (interest or principal respectively), leaving
 *    the account open — a customer not ready to pay the full principal can
 *    pay whatever partial amount they have, and the remainder just stays
 *    outstanding for next time.
 * Every actual rupee figure is computed and re-validated server-side — every
 * mode's amount and the FULL-mode repayment amount are all re-checked
 * against a freshly recomputed outstanding figure on submit
 * (MakerCheckerService.settleLoan()/recordRepayment()), never trusted as
 * submitted. See loan-interest.util.ts / maker-checker.service.ts.
 *
 * Rounding / manual override: a settlement figure (Repayment when it's
 * closing the loan, Interest Only, or Principal Only) may be entered as
 * something OTHER than the exact calculated figure — most commonly rounding
 * up for a convenient cash amount (₹10.80 → ₹11), but a lower amount is
 * allowed too. The server never blocks this, but requires a `reason`
 * whenever the two differ (see the *Deviates/*Reason getters below) — the
 * excess/shortfall itself is waived, never posted as its own transaction;
 * it's recorded ONLY as an audit row (LoanSettlementAdjustmentEntity,
 * surfaced on account-detail's "Settlement History" tab) so a later
 * "why doesn't this figure match" question always has a documented answer.
 */
@Component({
  selector: 'app-loan-settle-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, DialogModule, TranslateModule, ButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './loan-settle-modal.component.html',
})
export class LoanSettleModalComponent implements OnChanges, OnDestroy {
  readonly formatCurrencyRounded = formatCurrencyRounded;

  @Input() loanApplicationId!: string;
  @Input() visible = false;
  @Output() visibleChange = new EventEmitter<boolean>();
  @Output() settled = new EventEmitter<any>();

  /** Offline mode: only a part repayment can be taken (saved on this PC). */
  readonly offline = inject(OfflineService);
  /** True while the modal is in its offline "take a repayment" form. */
  offlineMode = false;
  offlineAmount: number | null = null;
  offlineNote = '';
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
  // PRINCIPAL_ONLY's amount — like interestAmount, editable and defaulted
  // to the full outstanding figure so leaving it untouched behaves exactly
  // like the old "always full principal" behavior did.
  principalAmount: number | null = 0;

  /** 0 = choose what/how much to pay, 1 = review the computed effect before
   * actually submitting — nothing is charged until Confirm on step 1. */
  step: 0 | 1 = 0;

  // FULL-mode ("Repayment") fields — a plain repayment amount, prefilled to
  // the full payoff figure so leaving it untouched behaves exactly like the
  // old dedicated "Full Payoff & Close" option did.
  repaymentAmount: number | null = null;
  repaymentNote = '';
  /** How the borrower paid. Cash at the counter goes to Cash in Hand; the
   *  electronic ones land in the branch's bank account (Balance with Apex /
   *  Scheduled Banks) — the API picks the head from this. */
  channel = 'BRANCH';
  readonly channelOptions = [
    { value: 'BRANCH', label: 'LOAN_SETTLE_MODAL.CHANNEL.CASH' },
    { value: 'UPI', label: 'DROPDOWN_VALUES.TXN_CHANNELS.UPI' },
    { value: 'NEFT', label: 'DROPDOWN_VALUES.TXN_CHANNELS.NEFT' },
    { value: 'IMPS', label: 'DROPDOWN_VALUES.TXN_CHANNELS.IMPS' },
    { value: 'RTGS', label: 'DROPDOWN_VALUES.TXN_CHANNELS.RTGS' },
    { value: 'ONLINE', label: 'DROPDOWN_VALUES.TXN_CHANNELS.ONLINE' },
  ];
  get channelLabel(): string {
    return this.channelOptions.find((c) => c.value === this.channel)?.label ?? 'LOAN_SETTLE_MODAL.CHANNEL.CASH';
  }

  // Mandatory only when the corresponding *Deviates getter is true (i.e.
  // the entered amount doesn't match the server-calculated figure) — see
  // this class's own doc comment.
  repaymentReason = '';
  interestReason = '';
  principalReason = '';

  ngOnChanges(changes: SimpleChanges) {
    if (changes['visible'] && this.visible) {
      this.loadPreview();
    }
  }

  loadPreview() {
    // No internet: the payoff figures can't be worked out on this PC, so the
    // modal offers only a part repayment, sent when the line returns.
    this.offlineMode = !this.offline.online();
    if (this.offlineMode) {
      this.preview = null;
      this.error = null;
      this.offlineAmount = null;
      this.offlineNote = '';
      this.loading = false;
      return;
    }
    this.loading = true;
    this.error = null;
    this.preview = null;
    this.http.get<any>(`/maker-checker/${this.loanApplicationId}/closure-preview`, { params: { days: 0 } })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          this.preview = r.data ?? r;
          this.interestAmount = Math.round(this.preview.interestOutstanding);
          this.principalAmount = Math.round(this.preview.principalOutstanding);
          // The whole-rupee figure, matching what the server will actually
          // post — pre-filling the paisa-exact one made the field disagree
          // with both the label above it and the resulting transaction.
          this.repaymentAmount = this.closeTarget;
          this.repaymentNote = '';
          this.channel = 'BRANCH';
          this.repaymentReason = '';
          this.interestReason = '';
          this.principalReason = '';
          this.mode = 'FULL';
          this.step = 0;
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.error = m || this.translate.instant('LOAN_SETTLE_MODAL.ERRORS.LOAD_FAILED');
        },
      });
  }

  /** True once the FULL-mode ("Repayment") amount actually reaches the full
   * payoff figure (a small epsilon absorbs float rounding) — this is
   * specifically the routing signal submit() uses to decide settleLoan()
   * vs recordRepayment() for that one card. For "will this settlement
   * actually close the account" (which ALL three modes can now do — see
   * willClose below), use that instead; the two only coincide for FULL. */
  get isFullPayoff(): boolean {
    return this.mode === 'FULL' && !!this.preview && this.repaymentAmount != null
      && this.repaymentAmount >= this.closeTarget - 0.005;
  }

  /** Working on a past date: the server sends what closing costs TODAY. */
  get backdated(): boolean { return !!this.preview?.closeToday; }

  /** What closes the loan: today's amount on a past working date, else the payoff shown. */
  get closeTarget(): number {
    if (!this.preview) return 0;
    return this.preview.closeToday ? Math.round(this.preview.closeToday.rounded)
      : Math.round(this.preview.totalPayableToClose);
  }

  /** On a past date, a part payment must stay below what was owed that day. */
  get partLimit(): number {
    return this.preview?.closeToday ? Math.round(this.preview.closeToday.owedOnDate) : Infinity;
  }

  /** Past date: an amount that would clear the loan that day but is short of today's figure. */
  get repaymentInGap(): boolean {
    return this.backdated && this.mode === 'FULL' && this.repaymentAmount != null
      && this.repaymentAmount >= this.partLimit - 0.005 && this.repaymentAmount < this.closeTarget - 0.005;
  }

  /** Past date: the whole principal cannot be paid off. */
  get principalClearsOnPastDate(): boolean {
    return this.backdated && this.mode === 'PRINCIPAL_ONLY' && this.principalAmount != null
      && this.principalAmount >= Number(this.preview.principalOutstanding) - 0.005;
  }

  /** True once the CURRENT mode's payment will leave both principal and
   * interest at zero — the server closes the loan on outcome, not on which
   * mode was used (see MakerCheckerService.settleLoan()'s own doc comment).
   * Interest Only/Principal Only each only ever touch their own component,
   * so either can close the loan too, but only in the (fairly common) case
   * where the OTHER component already happened to be zero beforehand — e.g.
   * paying off the last of the principal when interest has already been
   * fully cleared closes the loan exactly like Repayment would. */
  get willClose(): boolean {
    if (!this.preview) return false;
    if (this.mode === 'FULL') return this.isFullPayoff;
    if (this.backdated) return false;
    if (this.mode === 'INTEREST_ONLY') {
      return this.interestAmount >= Math.round(this.preview.interestOutstanding) - 0.005
        && this.preview.principalOutstanding <= 0.005;
    }
    return (this.principalAmount ?? 0) >= Math.round(this.preview.principalOutstanding) - 0.005
      && this.preview.interestOutstanding <= 0.005;
  }

  // Only a positive-amount check now — there's no longer an upper cap on
  // any of the three modes (see this class's own doc comment on rounding/
  // manual override). A FULL-mode amount below the payoff figure is still
  // valid too; it just routes through recordRepayment() instead of closing
  // the loan (see isFullPayoff()/submit()).
  get repaymentAmountInvalid(): boolean {
    if (this.mode !== 'FULL' || !this.preview) return false;
    return this.repaymentAmount == null || !(this.repaymentAmount > 0);
  }

  get interestAmountInvalid(): boolean {
    if (this.mode !== 'INTEREST_ONLY' || !this.preview) return false;
    return !(this.interestAmount > 0);
  }

  get principalAmountInvalid(): boolean {
    if (this.mode !== 'PRINCIPAL_ONLY' || !this.preview) return false;
    return this.principalAmount == null || !(this.principalAmount > 0);
  }

  // Only entering MORE than the calculated figure counts as a "deviation"
  // needing a reason — a lower amount is just an ordinary partial payment
  // (the whole reason Interest Only/Principal Only/a partial Repayment
  // exist as options at all) and never needs justifying. Only rounding up/
  // overpaying-and-waiving is the deliberate action worth auditing. Mirrors
  // MakerCheckerService.settleLoan()/recordRepayment()'s identical
  // server-side rule exactly — see either's own doc comment.
  get repaymentDeviates(): boolean {
    return !!this.preview && this.repaymentAmount != null
      && this.repaymentAmount - this.closeTarget > 0.005;
  }

  get interestDeviates(): boolean {
    return this.mode === 'INTEREST_ONLY' && !!this.preview
      && this.interestAmount - Math.round(this.preview.interestOutstanding) > 0.005;
  }

  get principalDeviates(): boolean {
    return this.mode === 'PRINCIPAL_ONLY' && !!this.preview && this.principalAmount != null
      && this.principalAmount - Math.round(this.preview.principalOutstanding) > 0.005;
  }

  get repaymentReasonInvalid(): boolean { return this.repaymentDeviates && !this.repaymentReason.trim(); }
  get interestReasonInvalid(): boolean { return this.interestDeviates && !this.interestReason.trim(); }
  get principalReasonInvalid(): boolean { return this.principalDeviates && !this.principalReason.trim(); }

  /** Gates moving from step 0 (choose) to step 1 (review), and Confirm on
   * step 1 — an amount deviating from the calculated figure additionally
   * needs its reason filled in before either is allowed. */
  get currentAmountInvalid(): boolean {
    if (this.mode === 'FULL') return this.repaymentAmountInvalid || this.repaymentReasonInvalid || this.repaymentInGap;
    if (this.mode === 'INTEREST_ONLY') return this.interestAmountInvalid || this.interestReasonInvalid;
    return this.principalAmountInvalid || this.principalReasonInvalid || this.principalClearsOnPastDate;
  }

  /** The exact amount the review step shows and the same figure submit()
   * sends for every mode. */
  get reviewAmount(): number {
    if (!this.preview) return 0;
    if (this.mode === 'FULL') return this.repaymentAmount ?? 0;
    if (this.mode === 'INTEREST_ONLY') return this.interestAmount;
    return this.principalAmount ?? 0;
  }

  /** True once the current mode's amount deviates from its calculated
   * figure — drives the Review step's extra "Calculated"/"Reason" rows. */
  get reviewDeviates(): boolean {
    if (this.mode === 'FULL') return this.repaymentDeviates;
    if (this.mode === 'INTEREST_ONLY') return this.interestDeviates;
    return this.principalDeviates;
  }

  get reviewCalculatedAmount(): number {
    if (!this.preview) return 0;
    // Compared against the ROUNDED payoff: that is the quoted figure, so
    // "deviates from the calculated amount" has to mean deviating from it.
    if (this.mode === 'FULL') return this.closeTarget;
    if (this.mode === 'INTEREST_ONLY') return Math.round(this.preview.interestOutstanding);
    return Math.round(this.preview.principalOutstanding);
  }

  get reviewReason(): string {
    if (this.mode === 'FULL') return this.repaymentReason;
    if (this.mode === 'INTEREST_ONLY') return this.interestReason;
    return this.principalReason;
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
      // A lower amount always routes here (recordRepayment) and never needs
      // a reason — see repaymentDeviates' own comment.
      ? this.http.patch<any>(`/maker-checker/repay/${this.loanApplicationId}`, { amount: this.repaymentAmount, note: this.repaymentNote || undefined, channel: this.channel })
      : this.http.patch<any>(`/maker-checker/settle/${this.loanApplicationId}`,
          this.mode === 'INTEREST_ONLY' ? { mode: this.mode, amount: this.interestAmount, reason: this.interestDeviates ? this.interestReason.trim() : undefined, channel: this.channel }
          : this.mode === 'PRINCIPAL_ONLY' ? { mode: this.mode, amount: this.principalAmount, reason: this.principalDeviates ? this.principalReason.trim() : undefined, channel: this.channel }
          : { mode: this.mode, amount: this.repaymentAmount, reason: this.repaymentDeviates ? this.repaymentReason.trim() : undefined, channel: this.channel });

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

  /** Offline: record a part repayment on this PC. */
  submitOffline() {
    const amount = Number(this.offlineAmount);
    if (!(amount > 0) || this.saving) return;
    this.saving = true;
    this.error = null;
    this.http.patch<any>(`/maker-checker/repay/${this.loanApplicationId}`, { amount, note: this.offlineNote.trim() || undefined })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.saving = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => { this.settled.emit(r.data ?? r); this.close(); },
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
