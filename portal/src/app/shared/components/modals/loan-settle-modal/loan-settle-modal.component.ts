import {
  Component, EventEmitter, Input, Output, inject,
  ChangeDetectorRef, ChangeDetectionStrategy, OnChanges, OnDestroy, SimpleChanges,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { DialogModule } from 'primeng/dialog';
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
  imports: [CommonModule, FormsModule, DialogModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
<p-dialog [(visible)]="visible" (visibleChange)="onVisibleChange($event)"
          [modal]="true" appendTo="body" position="center"
          [style]="{ width: '560px', maxWidth: '96vw' }"
          [showHeader]="false" contentStyleClass="p-0 bg-transparent">
  <div *ngIf="visible" class="bg-white dark:bg-slate-900 rounded-2xl overflow-hidden shadow-2xl border border-slate-200 dark:border-slate-700 flex flex-col animate-scale-in" style="max-height:90vh">

    <!-- Header -->
    <div class="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between shrink-0 bg-red-50 dark:bg-red-900/10">
      <div class="flex items-center gap-3">
        <div class="w-10 h-10 rounded-xl bg-gradient-to-br from-red-500 to-rose-600 flex items-center justify-center text-white">
          <i class="pi pi-lock-open"></i>
        </div>
        <div>
          <p class="font-bold text-slate-900 dark:text-white">Settle Loan</p>
          <p class="text-xs text-slate-400">Every amount below is computed by the server, live</p>
        </div>
      </div>
      <button (click)="close()" class="w-8 h-8 rounded-xl bg-white/60 dark:bg-slate-800/60 flex items-center justify-center text-slate-400 hover:text-slate-700 transition-colors">
        <i class="pi pi-times text-xs"></i>
      </button>
    </div>

    <div class="overflow-y-auto flex-1 p-5 space-y-4" style="min-height:0;">

      <div *ngIf="error" class="flex items-start gap-2.5 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-900/20 px-4 py-3">
        <i class="pi pi-exclamation-circle text-red-500 text-sm mt-0.5 shrink-0"></i>
        <p class="text-sm text-red-700 dark:text-red-300 flex-1">{{ error }}</p>
        <button type="button" (click)="error = null" class="text-red-400 hover:text-red-600 shrink-0">
          <i class="pi pi-times text-xs"></i>
        </button>
      </div>

      <div *ngIf="loading" class="flex items-center justify-center gap-2 py-10 text-slate-400">
        <i class="pi pi-spin pi-spinner"></i> Calculating live figures…
      </div>

      <ng-container *ngIf="!loading && preview">

        <!-- FULL -->
        <button type="button" (click)="mode = 'FULL'"
                class="w-full text-left p-4 rounded-2xl border-2 transition-all"
                [class.border-red-500]="mode === 'FULL'" [class.bg-red-50]="mode === 'FULL'" [class.dark:bg-red-900\/10]="mode === 'FULL'"
                [class.border-slate-200]="mode !== 'FULL'" [class.dark:border-slate-700]="mode !== 'FULL'">
          <div class="flex items-center justify-between gap-3">
            <div class="flex items-center gap-2.5">
              <i class="pi text-lg" [class.pi-check-circle]="mode === 'FULL'" [class.text-red-600]="mode === 'FULL'" [class.pi-circle]="mode !== 'FULL'" [class.text-slate-300]="mode !== 'FULL'"></i>
              <div>
                <p class="font-bold text-slate-900 dark:text-white text-sm">Full Payoff &amp; Close</p>
                <p class="text-[11px] text-slate-400">Clears principal + interest{{ preview.foreclosureChargePercent ? ' + foreclosure charge' : '' }}, then closes the account</p>
              </div>
            </div>
            <p class="text-lg font-black text-red-600 shrink-0">&#8377;{{ preview.totalPayableToClose | number:'1.2-2' }}</p>
          </div>
        </button>

        <!-- INTEREST_ONLY -->
        <button *ngIf="preview.interestOutstanding > 0" type="button" (click)="mode = 'INTEREST_ONLY'"
                class="w-full text-left p-4 rounded-2xl border-2 transition-all"
                [class.border-amber-500]="mode === 'INTEREST_ONLY'" [class.bg-amber-50]="mode === 'INTEREST_ONLY'" [class.dark:bg-amber-900\/10]="mode === 'INTEREST_ONLY'"
                [class.border-slate-200]="mode !== 'INTEREST_ONLY'" [class.dark:border-slate-700]="mode !== 'INTEREST_ONLY'">
          <div class="flex items-center justify-between gap-3">
            <div class="flex items-center gap-2.5">
              <i class="pi text-lg" [class.pi-check-circle]="mode === 'INTEREST_ONLY'" [class.text-amber-600]="mode === 'INTEREST_ONLY'" [class.pi-circle]="mode !== 'INTEREST_ONLY'" [class.text-slate-300]="mode !== 'INTEREST_ONLY'"></i>
              <div>
                <p class="font-bold text-slate-900 dark:text-white text-sm">Interest Only</p>
                <p class="text-[11px] text-slate-400">Account stays open; principal keeps accruing interest</p>
              </div>
            </div>
            <p class="text-lg font-black text-amber-600 shrink-0">&#8377;{{ preview.interestOutstanding | number:'1.2-2' }}</p>
          </div>
          <div *ngIf="mode === 'INTEREST_ONLY'" class="mt-3 pt-3 border-t border-amber-200 dark:border-amber-800/40" (click)="$event.stopPropagation()">
            <label class="text-[11px] font-bold text-amber-700 dark:text-amber-400 uppercase tracking-widest">Amount to pay (editable, up to &#8377;{{ preview.interestOutstanding | number:'1.2-2' }})</label>
            <input type="number" [(ngModel)]="interestAmount" [ngModelOptions]="{standalone:true}"
                   [min]="0.01" [max]="preview.interestOutstanding" (click)="$event.stopPropagation()"
                   class="mt-1 w-full" />
          </div>
        </button>

        <!-- PRINCIPAL_ONLY -->
        <button type="button" (click)="mode = 'PRINCIPAL_ONLY'"
                class="w-full text-left p-4 rounded-2xl border-2 transition-all"
                [class.border-blue-500]="mode === 'PRINCIPAL_ONLY'" [class.bg-blue-50]="mode === 'PRINCIPAL_ONLY'" [class.dark:bg-blue-900\/10]="mode === 'PRINCIPAL_ONLY'"
                [class.border-slate-200]="mode !== 'PRINCIPAL_ONLY'" [class.dark:border-slate-700]="mode !== 'PRINCIPAL_ONLY'">
          <div class="flex items-center justify-between gap-3">
            <div class="flex items-center gap-2.5">
              <i class="pi text-lg" [class.pi-check-circle]="mode === 'PRINCIPAL_ONLY'" [class.text-blue-600]="mode === 'PRINCIPAL_ONLY'" [class.pi-circle]="mode !== 'PRINCIPAL_ONLY'" [class.text-slate-300]="mode !== 'PRINCIPAL_ONLY'"></i>
              <div>
                <p class="font-bold text-slate-900 dark:text-white text-sm">Principal Only</p>
                <p class="text-[11px] text-slate-400">Clears principal now; interest stays pending and account remains open</p>
              </div>
            </div>
            <p class="text-lg font-black text-blue-600 shrink-0">&#8377;{{ preview.principalOutstanding | number:'1.2-2' }}</p>
          </div>
        </button>

        <p *ngIf="mode === 'FULL'" class="text-[11px] text-red-500 flex items-center gap-1.5">
          <i class="pi pi-exclamation-triangle text-[10px]"></i> This permanently closes the loan account — it cannot be reopened.
        </p>

      </ng-container>
    </div>

    <!-- Footer -->
    <div class="px-5 py-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2 shrink-0 bg-slate-50/50 dark:bg-slate-800/30">
      <button type="button" (click)="close()" class="btn-secondary px-4 py-2 text-sm">Cancel</button>
      <button type="button" (click)="submit()" [disabled]="!preview || saving"
              class="btn-primary px-5 py-2 text-sm gap-2 !bg-red-600 hover:!bg-red-700">
        <i *ngIf="saving" class="pi pi-spin pi-spinner text-xs"></i>
        {{ saving ? 'Processing…' : (mode === 'FULL' ? 'Pay & Close Account' : mode === 'INTEREST_ONLY' ? 'Pay Interest' : 'Pay Principal') }}
      </button>
    </div>
  </div>
</p-dialog>
  `,
})
export class LoanSettleModalComponent implements OnChanges, OnDestroy {
  @Input() loanApplicationId!: string;
  @Input() visible = false;
  @Output() visibleChange = new EventEmitter<boolean>();
  @Output() settled = new EventEmitter<any>();

  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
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
          this.error = m || 'Could not load closure figures.';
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
          this.error = m || 'Could not settle this loan.';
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
