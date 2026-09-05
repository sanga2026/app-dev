import {
  Component, EventEmitter, Input, Output, inject,
  ChangeDetectorRef, ChangeDetectionStrategy, OnChanges, OnDestroy, SimpleChanges,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Subject } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';
import { ModalShellComponent } from '../../ui/modal-shell/modal-shell.component';
import { ButtonComponent } from '../../ui/button/button.component';
import { formatCurrencyRounded } from '../../../utils/format.util';

export interface DepositClosurePreview {
  isMatured: boolean;
  daysHeld: number;
  contractedRatePercent: number;
  penaltyRatePercent: number;
  effectiveRatePercent: number;
  principal: number;
  accruedInterest: number;
  payoutAmount: number;
}

/**
 * "Close Deposit" — the FD/RD-specific counterpart to Settle Loan, replacing
 * the generic Close Account action for renewable deposit types only (see
 * account-detail's own gate: RENEWABLE_DEPOSIT_TYPES get this modal, every
 * other account type keeps the plain Close Account flow). Single-step by
 * design (unlike Settle Loan's three modes) — there's only ever one real
 * question here: "close it now, at whatever rate currently applies." The
 * backend (AccountsService.closeDeposit()) re-derives every figure fresh on
 * confirm, exactly mirroring getClosurePreview() — this modal's preview is
 * never trusted as the actual amount applied, only shown as what it should
 * be a moment before the real one lands.
 */
@Component({
  selector: 'app-close-deposit-modal',
  standalone: true,
  imports: [CommonModule, TranslateModule, ModalShellComponent, ButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './close-deposit-modal.component.html',
})
export class CloseDepositModalComponent implements OnChanges, OnDestroy {
  readonly formatCurrencyRounded = formatCurrencyRounded;

  @Input() bankId!: string;
  @Input() branchId!: string;
  @Input() customerId!: string;
  @Input() accountId!: string;
  @Input() visible = false;
  @Output() visibleChange = new EventEmitter<boolean>();
  @Output() closed = new EventEmitter<any>();

  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  private translate = inject(TranslateService);
  private destroy$ = new Subject<void>();

  loading = false;
  closing = false;
  error: string | null = null;
  preview: DepositClosurePreview | null = null;
  result: { account: any; closure: DepositClosurePreview } | null = null;

  ngOnChanges(changes: SimpleChanges) {
    if (changes['visible'] && this.visible) {
      this.result = null;
      this.loadPreview();
    }
  }

  loadPreview() {
    this.loading = true;
    this.error = null;
    this.preview = null;
    this.http.get<DepositClosurePreview>(
      `/banks/${this.bankId}/branches/${this.branchId}/customers/${this.customerId}/accounts/${this.accountId}/closure-preview`,
    ).pipe(takeUntil(this.destroy$), finalize(() => { this.loading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r: any) => { this.preview = r.data ?? r; },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.error = m || this.translate.instant('CLOSE_DEPOSIT_MODAL.LOAD_FAILED');
        },
      });
  }

  confirmClose() {
    if (this.closing || !this.preview) return;
    this.closing = true;
    this.error = null;
    this.http.post<any>(
      `/banks/${this.bankId}/branches/${this.branchId}/customers/${this.customerId}/accounts/${this.accountId}/close-deposit`, {},
    ).pipe(takeUntil(this.destroy$), finalize(() => { this.closing = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          this.result = r.data ?? r;
          this.closed.emit(this.result);
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.error = m || this.translate.instant('CLOSE_DEPOSIT_MODAL.CLOSE_FAILED');
        },
      });
  }

  onVisibleChange(v: boolean) {
    this.visible = v;
    this.visibleChange.emit(v);
  }

  close() {
    if (this.closing) return;
    this.visible = false;
    this.visibleChange.emit(false);
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }
}
