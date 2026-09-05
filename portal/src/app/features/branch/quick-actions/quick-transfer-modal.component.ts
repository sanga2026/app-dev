import {
  Component, EventEmitter, Input, Output, inject,
  ChangeDetectorRef, ChangeDetectionStrategy, signal, OnChanges, SimpleChanges, OnInit, OnDestroy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpParams } from '@angular/common/http';
import { DialogModule } from 'primeng/dialog';
import { Subject } from 'rxjs';
import { takeUntil, debounceTime, distinctUntilChanged, switchMap, finalize } from 'rxjs/operators';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { accountTypeLabel, accountStatusLabel } from '../../../shared/constants/account-type-options.constant';
import { GlobalSettingsService } from '../../../core/services/global-settings.service';
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';

/**
 * Account-to-account transfer: the counter scenario where a customer asks for
 * money to be moved out of their account into someone else's at the same bank.
 *
 * Deliberately a sibling of QuickTransactionModalComponent rather than a third
 * `txnType` on it. A transfer has a second account, a beneficiary that must be
 * looked up and confirmed by name before anything moves, and a different
 * backend contract (one atomic call, not one posting) — folding that into the
 * Credit/Debit wizard would have meant conditionals on almost every line of it.
 *
 * The verify-before-you-can-continue rule is the important part: paying the
 * wrong account is the classic, unrecoverable teller error, so the Next button
 * stays disabled until the server has resolved the number to a real holder and
 * the operator has seen that name.
 */
@Component({
  selector: 'app-quick-transfer-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, DialogModule, TranslateModule, ButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './quick-transfer-modal.component.html',
})
export class QuickTransferModalComponent implements OnInit, OnChanges, OnDestroy {
  @Input() visible = false;
  @Input() bankId = '';
  @Input() branchId = '';
  /**
   * Launched from an account's own page — the source is already known, so the
   * customer/account search step is skipped entirely. Same contract as
   * QuickTransactionModalComponent.presetAccount (pass the account with its
   * .customer relation loaded).
   */
  @Input() presetAccount: any = null;
  @Output() visibleChange = new EventEmitter<boolean>();
  @Output() transferCompleted = new EventEmitter<any>();

  private http = inject(HttpClient);
  private translate = inject(TranslateService);
  private globalSettings = inject(GlobalSettingsService);
  readonly cdr = inject(ChangeDetectorRef);
  private destroy$ = new Subject<void>();
  private cusSearch$ = new Subject<string>();
  private benSearch$ = new Subject<string>();

  accountTypeLabel(v: string | null | undefined): string { return accountTypeLabel(v, this.translate); }
  accountStatusLabel(v: string | null | undefined): string { return accountStatusLabel(v, this.translate); }

  readonly steps = ['SOURCE', 'BENEFICIARY', 'CONFIRM'];
  step = 0;

  // ── Step 0: which account is the money leaving ──────────────────────────
  customerQuery = '';
  customerResults: any[] = [];
  searchingCustomers = false;
  selectedCustomer: any = null;
  customerAccounts: any[] = [];
  loadingAccounts = false;
  selectedAccount: any = null;

  // ── Step 1: where is it going, and how much ─────────────────────────────
  /**
   * How the destination gets chosen.
   *
   * CUSTOMER is the default and the one tellers actually use: search the payee
   * the same way the source was found, then pick from their accounts - nobody
   * at a counter has the beneficiary's account number memorised, and typing one
   * is the classic unrecoverable error this whole wizard exists to prevent.
   *
   * NUMBER stays because the customer search is BRANCH-scoped (there is no
   * bank-wide customer search a branch user is allowed to call) while the
   * account lookup is BANK-wide. Dropping it would have silently removed
   * transfers to another branch, which this feature already supported.
   */
  beneficiaryMode: 'CUSTOMER' | 'NUMBER' = 'CUSTOMER';

  benCustomerQuery = '';
  benCustomerResults: any[] = [];
  searchingBenCustomers = false;
  selectedBenCustomer: any = null;
  benAccounts: any[] = [];
  loadingBenAccounts = false;

  beneficiaryNumber = '';
  beneficiary: any = null;
  lookingUp = signal(false);
  lookupError = signal('');
  amount: number | null = null;
  note = '';

  saving = signal(false);
  done = signal(false);
  errorMsg = signal('');
  result: any = null;

  /** Mirrors AccountsService.postTransactionCore()'s real DEBIT check: an
   *  account with an overdraft facility can legitimately go negative down to
   *  -overdraftLimit, so warning purely against the balance would wrongly
   *  flag a valid transfer. */
  get overdraftLimit(): number { return Number(this.selectedAccount?.overdraftLimit) || 0; }
  get drawingPower(): number { return Number(this.selectedAccount?.availableBalance || 0) + this.overdraftLimit; }
  get exceedsDrawingPower(): boolean { return !!this.amount && this.amount > this.drawingPower; }

  /** Both halves have to be settled before an amount can even be reviewed. */
  get canReview(): boolean {
    return !!this.beneficiary?.canReceive && !!this.amount && this.amount > 0 && !this.exceedsDrawingPower;
  }

  get beneficiaryIsSource(): boolean {
    return !!this.beneficiary && !!this.selectedAccount
      && this.beneficiary.accountNumber === this.selectedAccount.accountNumber;
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['visible'] && this.visible && this.presetAccount) {
      this.selectedAccount = this.presetAccount;
      this.selectedCustomer = this.presetAccount.customer ?? null;
      this.step = 1;
    }
  }

  ngOnInit() {
    this.cusSearch$.pipe(
      debounceTime(300),
      distinctUntilChanged(),
      takeUntil(this.destroy$),
      switchMap((q) => {
        if (!q || q.length < 2) {
          this.customerResults = [];
          this.searchingCustomers = false;
          this.cdr.detectChanges();
          return [];
        }
        this.searchingCustomers = true;
        this.cdr.detectChanges();
        const limit = this.globalSettings.getSearchSuggestionsLimit();
        return this.http.get<any>(
          `/banks/${this.bankId}/branches/${this.branchId}/customers?search=${encodeURIComponent(q)}&limit=${limit}`,
        );
      }),
    ).subscribe({
      next: (res) => {
        this.customerResults = res?.data ?? res ?? [];
        this.searchingCustomers = false;
        this.cdr.detectChanges();
      },
      error: () => { this.searchingCustomers = false; this.cdr.detectChanges(); },
    });

    // Same shape as the source stream above, against the same branch-scoped
    // endpoint - kept separate rather than shared so typing in one step never
    // clobbers the other's results when the operator steps back and forth.
    this.benSearch$.pipe(
      debounceTime(300),
      distinctUntilChanged(),
      takeUntil(this.destroy$),
      switchMap((q) => {
        if (!q || q.trim().length < 2) {
          this.benCustomerResults = [];
          this.searchingBenCustomers = false;
          this.cdr.detectChanges();
          return [];
        }
        this.searchingBenCustomers = true;
        this.cdr.detectChanges();
        const limit = this.globalSettings.getSearchSuggestionsLimit();
        return this.http.get<any>(
          `/banks/${this.bankId}/branches/${this.branchId}/customers?search=${encodeURIComponent(q.trim())}&limit=${limit}`,
        );
      }),
    ).subscribe({
      next: (res) => {
        this.benCustomerResults = res?.data ?? res ?? [];
        this.searchingBenCustomers = false;
        this.cdr.detectChanges();
      },
      error: () => { this.searchingBenCustomers = false; this.cdr.detectChanges(); },
    });
  }

  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  onCustomerSearch(q: string) { this.cusSearch$.next(q); }

  selectCustomer(c: any) {
    this.selectedCustomer = c;
    this.selectedAccount = null;
    this.customerAccounts = [];
    this.loadingAccounts = true;
    this.cdr.detectChanges();
    this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}/customers/${c.id}/accounts`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loadingAccounts = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          // Only an ACTIVE, non-loan account can fund a transfer — a loan
          // account has no spendable balance and the server refuses a generic
          // debit on one anyway, so offering it here would be a dead end.
          this.customerAccounts = (r.data ?? r ?? []).filter(
            (a: any) => a.status === 'ACTIVE' && !a.loanApplicationId,
          );
          this.cdr.detectChanges();
        },
        error: () => { this.customerAccounts = []; this.cdr.detectChanges(); },
      });
  }

  selectAccount(acc: any) { this.selectedAccount = acc; this.cdr.detectChanges(); }

  /** Switching how the payee is chosen drops whatever the other mode had
   *  resolved, so a confirmed beneficiary can never outlive the input that
   *  produced it. */
  setBeneficiaryMode(mode: 'CUSTOMER' | 'NUMBER') {
    if (this.beneficiaryMode === mode) return;
    this.beneficiaryMode = mode;
    this.beneficiary = null;
    this.beneficiaryNumber = '';
    this.lookupError.set('');
    this.benCustomerQuery = '';
    this.benCustomerResults = [];
    this.selectedBenCustomer = null;
    this.benAccounts = [];
    this.cdr.detectChanges();
  }

  onBenCustomerSearch(q: string) { this.benSearch$.next(q); }

  selectBenCustomer(c: any) {
    this.selectedBenCustomer = c;
    this.beneficiary = null;
    this.beneficiaryNumber = '';
    this.benAccounts = [];
    this.loadingBenAccounts = true;
    this.lookupError.set('');
    this.cdr.detectChanges();
    this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}/customers/${c.id}/accounts`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loadingBenAccounts = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          // Same filter the source list uses: a CLOSED/FROZEN account cannot
          // take the money and a loan account is not a generic credit target,
          // so offering either would only produce a server rejection two
          // clicks later.
          this.benAccounts = (r.data ?? r ?? []).filter(
            (a: any) => a.status === 'ACTIVE' && !a.loanApplicationId,
          );
          this.cdr.detectChanges();
        },
        error: () => { this.benAccounts = []; this.cdr.detectChanges(); },
      });
  }

  /**
   * Picking an account fills the number and runs the SAME server verification
   * the typed path runs. Deliberately not short-circuited into trusting the
   * list we just rendered: `canReceive`, the holder's full name and the
   * branch all come from the server either way, so there is one confirmation
   * path to reason about and the submit's expectedBeneficiaryName race guard
   * keeps working unchanged.
   */
  selectBenAccount(acc: any) {
    this.beneficiaryNumber = acc.accountNumber;
    this.verifyBeneficiary();
  }

  /** Typing a new number invalidates whatever was previously confirmed —
   *  otherwise an operator could verify one account, edit the number, and
   *  submit against a name they never actually saw. */
  onBeneficiaryNumberChange() {
    this.beneficiary = null;
    this.lookupError.set('');
    this.cdr.detectChanges();
  }

  verifyBeneficiary() {
    const number = this.beneficiaryNumber.trim();
    if (!number) return;
    this.lookupError.set('');
    this.beneficiary = null;
    this.lookingUp.set(true);
    this.cdr.detectChanges();

    const params = new HttpParams().set('accountNumber', number);
    this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}/accounts/transfer-beneficiary`, { params })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.lookingUp.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: (res) => {
          this.beneficiary = res?.data ?? res ?? null;
          this.cdr.detectChanges();
        },
        error: (err) => {
          this.lookupError.set(
            err.error?.message || this.translate.instant('QUICK_TRANSFER.LOOKUP_FAILED'),
          );
          this.cdr.detectChanges();
        },
      });
  }

  nextStep() { this.clearError(); if (this.step < this.steps.length - 1) { this.step++; this.cdr.detectChanges(); } }
  prevStep() { this.clearError(); if (this.step > 0) { this.step--; this.cdr.detectChanges(); } }
  clearError() { this.errorMsg.set(''); }

  submit() {
    if (!this.selectedAccount || !this.beneficiary || !this.amount) return;
    this.clearError();
    this.saving.set(true);
    this.cdr.detectChanges();

    this.http.post<any>(
      `/banks/${this.bankId}/branches/${this.branchId}/customers/${this.selectedCustomer.id}/accounts/${this.selectedAccount.id}/transfer`,
      {
        beneficiaryAccountNumber: this.beneficiary.accountNumber,
        amount: this.amount,
        note: this.note?.trim() || undefined,
        // Echoed back so the server refuses if the account changed hands
        // between the lookup above and this submit.
        expectedBeneficiaryName: this.beneficiary.holderName || undefined,
      },
    ).pipe(takeUntil(this.destroy$), finalize(() => { this.saving.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: (res) => {
          this.result = res?.data ?? res ?? null;
          this.done.set(true);
          this.transferCompleted.emit(res);
          this.cdr.detectChanges();
        },
        error: (err) => {
          const msg = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.errorMsg.set(msg || this.translate.instant('QUICK_TRANSFER.TRANSFER_FAILED'));
          this.cdr.detectChanges();
        },
      });
  }

  closeModal() {
    this.step = 0;
    this.customerQuery = '';
    this.customerResults = [];
    this.selectedCustomer = null;
    this.selectedAccount = null;
    this.customerAccounts = [];
    this.beneficiaryMode = 'CUSTOMER';
    this.benCustomerQuery = '';
    this.benCustomerResults = [];
    this.selectedBenCustomer = null;
    this.benAccounts = [];
    this.beneficiaryNumber = '';
    this.beneficiary = null;
    this.amount = null;
    this.note = '';
    this.result = null;
    this.lookupError.set('');
    this.done.set(false);
    this.errorMsg.set('');
    this.visible = false;
    this.visibleChange.emit(false);
    this.cdr.detectChanges();
  }
}
