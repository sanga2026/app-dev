import {
  Component, EventEmitter, Input, Output, inject,
  ChangeDetectorRef, ChangeDetectionStrategy, OnChanges, SimpleChanges,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { timeUntilParts } from '../../../utils/format.util';
import { ModalShellComponent } from '../../ui/modal-shell/modal-shell.component';
import { ButtonComponent } from '../../ui/button/button.component';

/**
 * "Calculate & Apply Interest" — the manual fallback for any account whose
 * bank/branch has no automatic schedule running (see System Jobs and
 * InterestCreditingService's platform/bank tiers). Always reachable from
 * account-detail regardless of schedule state, by anyone who already holds
 * Credit/Debit rights on that page (Branch Staff included) — they're the
 * ones actually handling these accounts for customers day to day.
 *
 * Shows the account's already-loaded live preview (accruedInterest/
 * currentValue for a deposit, interestOutstanding/totalOutstanding for a
 * loan — attachDisplayExtras() on the backend already computes these on
 * every account-detail load, so no extra fetch is needed here) as a
 * before/after preview; on confirm, the backend RECOMPUTES fresh (never
 * trusts this preview) and returns the real applied amount, which may
 * differ slightly if any time passed between preview and click.
 */
@Component({
  selector: 'app-interest-apply-modal',
  standalone: true,
  imports: [CommonModule, TranslateModule, ModalShellComponent, ButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './interest-apply-modal.component.html',
})
export class InterestApplyModalComponent implements OnChanges {
  @Input() bankId!: string;
  @Input() branchId!: string;
  @Input() customerId!: string;
  @Input() accountId!: string;
  @Input() account: any = null;
  @Input() visible = false;
  @Output() visibleChange = new EventEmitter<boolean>();
  @Output() applied = new EventEmitter<any>();

  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  private translate = inject(TranslateService);

  applying = false;
  error: string | null = null;
  result: { type: 'DEPOSIT' | 'LOAN' | 'NONE'; amountApplied: number; newBalance?: number; newInterestOutstanding?: number } | null = null;

  get isLoanAccount(): boolean {
    return !!this.account?.loanApplicationId;
  }

  /** Non-null only when previewAmount is genuinely 0 because a full accrual
   * period hasn't elapsed yet (not a zero rate/balance, which has no
   * meaningful forecast) — backend distinguishes the two via nextAccrualAt
   * itself being null in the latter case. */
  get nextAccrualText(): string | null {
    if (this.previewAmount !== 0) return null;
    const parts = timeUntilParts(this.account?.nextAccrualAt);
    if (!parts) return null;
    return parts.literal ?? this.translate.instant(parts.key!, parts.params);
  }

  /** Deposit: the live (unpersisted) accrual delta itself — exactly what
   * would be credited. Loan: attachDisplayExtras() only exposes the live
   * PROSPECTIVE total (not a separate "how much is newly due" delta), so
   * this is the account's current interestOutstanding — the figure that
   * gets locked in on Apply, not necessarily the exact delta added. */
  get previewAmount(): number {
    return this.isLoanAccount ? Number(this.account?.interestOutstanding ?? 0) : Number(this.account?.accruedInterest ?? 0);
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['visible'] && this.visible) {
      this.result = null;
      this.error = null;
    }
  }

  apply() {
    if (this.applying) return;
    this.applying = true;
    this.error = null;
    this.http.post<any>(
      `/banks/${this.bankId}/branches/${this.branchId}/customers/${this.customerId}/accounts/${this.accountId}/apply-interest`, {},
    ).subscribe({
      next: (r) => {
        this.applying = false;
        this.result = r.data ?? r;
        this.applied.emit(this.result);
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.applying = false;
        this.error = err?.error?.message || this.translate.instant('INTEREST_APPLY_MODAL.APPLY_FAILED');
        this.cdr.detectChanges();
      },
    });
  }

  close() {
    if (this.applying) return;
    this.visible = false;
    this.visibleChange.emit(false);
  }

  onVisibleChange(v: boolean) {
    this.visible = v;
    this.visibleChange.emit(v);
  }
}
