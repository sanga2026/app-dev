import {
  Component, EventEmitter, Input, Output, inject,
  ChangeDetectorRef, ChangeDetectionStrategy, signal, OnChanges, SimpleChanges,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { DialogModule } from 'primeng/dialog';
import { Subject } from 'rxjs';
import { takeUntil, debounceTime, switchMap, finalize, catchError } from 'rxjs/operators';
import { of } from 'rxjs';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { accountTypeLabel, accountStatusLabel } from '../../../shared/constants/account-type-options.constant';
import { txnChannelLabel } from '../../../shared/constants/transaction-channel-options.constant';
import { GlobalSettingsService } from '../../../core/services/global-settings.service';
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';
import { OfflineService } from '../../../core/offline/offline.service';
import { OfflineEntry } from '../../../core/offline/offline.models';
import { SearchSelectComponent, SearchSelectOption } from '../../../shared/components/ui/search-select/search-select.component';
import { Router } from '@angular/router';
import { AuthService } from '../../auth/auth.service';
import { formatCurrencyExact } from '../../../shared/utils/format.util';

export type TxnType = 'CREDIT' | 'DEBIT';

@Component({
  selector: 'app-quick-transaction-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, DialogModule, TranslateModule, ButtonComponent, SearchSelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './quick-transaction-modal.component.html',
})
export class QuickTransactionModalComponent implements OnChanges {
  @Input()  visible  = false;
  @Input()  txnType: TxnType = 'CREDIT';
  @Input()  bankId   = '';
  @Input()  branchId = '';
  // When launched from a page that already knows which account this is for
  // (e.g. the Credit/Debit buttons on a specific account row), pass the
  // account here (with its .customer relation loaded) to skip straight to
  // "Enter Amount" — asking the teller to search for a customer they just
  // clicked on is pure friction. Left unset, the modal falls back to its
  // generic customer-search flow (e.g. a dashboard "New Transaction" tile
  // with no row context to start from).
  @Input()  presetAccount: any = null;
  @Output() visibleChange      = new EventEmitter<boolean>();
  @Output() transactionPosted  = new EventEmitter<any>();

  private http     = inject(HttpClient);
  private translate = inject(TranslateService);
  private globalSettings = inject(GlobalSettingsService);
  /** Offline mode: deposits are saved on the PC; withdrawals need the internet. */
  readonly offline = inject(OfflineService);
  /** Set when the deposit was saved offline (temporary receipt). */
  offlineEntry: OfflineEntry | null = null;
  readonly cdr     = inject(ChangeDetectorRef);
  accountTypeLabel(value: string | null | undefined): string { return accountTypeLabel(value, this.translate); }
  accountStatusLabel(value: string | null | undefined): string { return accountStatusLabel(value, this.translate); }
  txnChannelLabel(value: string | null | undefined): string { return txnChannelLabel(value, this.translate); }
  private destroy$ = new Subject<void>();
  private cusSearch$ = new Subject<string>();

  readonly steps = ['Find Account', 'Enter Amount', 'Confirm'];
  step = 0;

  customerQuery      = '';
  customerResults: any[] = [];
  searchingCustomers = false;
  selectedCustomer: any = null;
  customerAccounts: any[] = [];
  loadingAccounts    = false;
  selectedAccount: any  = null;

  amount      = 0;
  reasonOption = '';
  description = '';
  reference   = '';
  channel     = 'BRANCH';
  readonly channelOptions = ['BRANCH', 'ATM', 'ONLINE', 'MOBILE', 'NEFT', 'RTGS', 'IMPS', 'UPI'];

  private readonly creditReasons = [
    'Cash Deposit', 'Cheque Deposit', 'Salary Credit', 'Interest Credit',
    'Refund', 'Fund Transfer In',
  ];
  private readonly debitReasons = [
    'Cash Withdrawal', 'Cheque Payment', 'EMI Payment', 'Bill Payment',
    'Fund Transfer Out', 'Service Charge',
  ];
  get reasonOptions(): string[] { return this.txnType === 'CREDIT' ? this.creditReasons : this.debitReasons; }
  get reasonSelectOptions(): SearchSelectOption[] {
    return [
      { value: '', label: this.translate.instant('QUICK_TXN_MODAL.SELECT_REASON') },
      ...this.reasonOptions.map((r) => ({ value: r, label: this.reasonLabel(r) })),
      { value: 'OTHER', label: this.translate.instant('ACCOUNT_DETAIL.STATUS_MODAL.REASON_OTHER_OPTION') },
    ];
  }
  get channelSelectOptions(): SearchSelectOption[] {
    return this.channelOptions.map((c) => ({ value: c, label: this.txnChannelLabel(c) }));
  }

  onReasonChange(value: string) {
    this.description = value === 'OTHER' ? '' : value;
  }

  // The dropdown VALUE stays the canonical English reason text (it's what
  // gets submitted as the transaction narration) — only the visible label is
  // translated, so posted narrations stay consistent regardless of locale.
  private readonly reasonKeys: Record<string, string> = {
    'Cash Deposit': 'CASH_DEPOSIT', 'Cheque Deposit': 'CHEQUE_DEPOSIT', 'Salary Credit': 'SALARY_CREDIT',
    'Interest Credit': 'INTEREST_CREDIT', 'Refund': 'REFUND', 'Fund Transfer In': 'FUND_TRANSFER_IN',
    'Cash Withdrawal': 'CASH_WITHDRAWAL', 'Cheque Payment': 'CHEQUE_PAYMENT', 'EMI Payment': 'EMI_PAYMENT',
    'Bill Payment': 'BILL_PAYMENT', 'Fund Transfer Out': 'FUND_TRANSFER_OUT', 'Service Charge': 'SERVICE_CHARGE',
  };
  reasonLabel(r: string): string {
    const key = this.reasonKeys[r];
    return key ? this.translate.instant('QUICK_TXN_MODAL.REASONS.' + key) : r;
  }

  saving   = signal(false);
  done     = signal(false);
  errorMsg = signal('');
  /** Set when the branch has less cash in the drawer than is being paid out. */
  cashShort = signal<{ available: number; requested: number } | null>(null);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  get canMoveCash(): boolean { return this.auth.hasPermission('general-ledger', 'bankTransfer'); }
  money(n: number): string { return formatCurrencyExact(n); }

  /** Pay what the drawer holds in cash; the member takes the rest by transfer. */
  useAvailableCash(available: number) {
    this.amount = Math.floor(available * 100) / 100;
    this.cashShort.set(null);
    this.errorMsg.set('');
    this.step = 1;
    this.cdr.detectChanges();
  }

  /** The ledger's Cash & bank tab, where bank money is drawn into cash. */
  openCashBank() {
    this.closeModal();
    this.router.navigate(['/ledger'], { queryParams: { tab: 'CASH_BANK' } });
  }

  // Holds the balance returned from the API after success
  private _newBalance = 0;
  newBalance() { return this._newBalance; }

  ngOnChanges(changes: SimpleChanges) {
    // Fires on open (visible: false -> true) — jump straight past the
    // search step if the caller already told us which account this is for.
    if (changes['visible'] && this.visible && this.presetAccount) {
      this.selectedAccount  = this.presetAccount;
      this.selectedCustomer = this.presetAccount.customer ?? null;
      this.step = 1;
    }
  }

  ngOnInit() {
    this.cusSearch$.pipe(
      // No distinctUntilChanged: typing the same name after reopening the
      // window must search again (the input only emits on a real change).
      debounceTime(300),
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
        // A failed search must not end the stream, or search stays dead
        // until the page is reloaded.
        return this.http.get<any>(
          `/banks/${this.bankId}/branches/${this.branchId}/customers?search=${encodeURIComponent(q)}&limit=${limit}`
        ).pipe(catchError(() => of({ data: [] })));
      })
    ).subscribe({
      next: (res) => {
        this.customerResults = res?.data ?? res ?? [];
        this.searchingCustomers = false;
        this.cdr.detectChanges();
      },
      error: () => { this.searchingCustomers = false; this.cdr.detectChanges(); }
    });
  }

  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  onCustomerSearch(q: string) { this.cusSearch$.next(q); }

  selectCustomer(c: any) {
    this.selectedCustomer = c;
    this.selectedAccount  = null;
    this.customerAccounts = [];
    this.loadingAccounts  = true;
    this.cdr.detectChanges();
    this.http.get<any>(
      `/banks/${this.bankId}/branches/${this.branchId}/customers/${c.id}/accounts`
    ).pipe(
      takeUntil(this.destroy$),
      finalize(() => { this.loadingAccounts = false; this.cdr.detectChanges(); })
    ).subscribe({
      next: (r) => {
        this.customerAccounts = (r.data ?? r ?? []).filter((a: any) => a.status === 'ACTIVE');
        this.cdr.detectChanges();
      },
      error: () => { this.customerAccounts = []; this.cdr.detectChanges(); }
    });
  }

  selectAccount(acc: any) { this.selectedAccount = acc; this.cdr.detectChanges(); }

  // Mirrors AccountsService.postTransaction()'s real DEBIT check exactly —
  // an account with a configured overdraft facility can legitimately draw
  // negative down to -overdraftLimit, so a warning that only ever compares
  // against availableBalance would wrongly flag a perfectly valid debit.
  overdraftLimit(): number { return Number(this.selectedAccount?.overdraftLimit) || 0; }
  drawingPower(): number { return Number(this.selectedAccount?.availableBalance || 0) + this.overdraftLimit(); }

  nextStep() {
    this.clearError();
    if (this.step < this.steps.length - 1) { this.step++; this.cdr.detectChanges(); }
  }

  prevStep() {
    this.clearError();
    if (this.step > 0) { this.step--; this.cdr.detectChanges(); }
  }

  clearError() { this.errorMsg.set(''); this.cashShort.set(null); }

  submit() {
    if (!this.selectedAccount || !this.amount || this.amount <= 0) return;
    this.clearError();
    this.saving.set(true);

    const payload = {
      type:      this.txnType,
      amount:    this.amount,
      note:      this.description || undefined,
      reference: this.reference   || undefined,
      channel:   this.channel,
    };

    this.http.post<any>(
      `/banks/${this.bankId}/branches/${this.branchId}/customers/${this.selectedCustomer.id}/accounts/${this.selectedAccount.id}/transactions`,
      payload
    ).pipe(
      takeUntil(this.destroy$),
      finalize(() => { this.saving.set(false); this.cdr.detectChanges(); })
    ).subscribe({
      next: (res) => {
        this._newBalance = res?.runningBalanceSnapshot
          ?? (this.txnType === 'CREDIT'
              ? Number(this.selectedAccount.availableBalance) + this.amount
              : Number(this.selectedAccount.availableBalance) - this.amount);
        this.offlineEntry = res?.offline ? (this.offline.entries().find((e) => e.id === res.id) ?? null) : null;
        this.done.set(true);
        this.transactionPosted.emit(res);
        this.cdr.detectChanges();
      },
      error: (err) => {
        const msg = Array.isArray(err.error?.message)
          ? err.error.message[0]
          : (err.error?.message || err.message || this.translate.instant('QUICK_TXN_MODAL.POST_FAILED'));
        this.errorMsg.set(msg);
        const p = err.error?.messageParams;
        this.cashShort.set(err.error?.messageCode === 'ACCOUNTS.BRANCH_CASH_INSUFFICIENT' && p
          ? { available: Number(p.available) || 0, requested: Number(p.requested) || 0 }
          : null);
        this.cdr.detectChanges();
      }
    });
  }

  closeModal() {
    this.step             = 0;
    this.customerQuery    = '';
    this.customerResults  = [];
    this.selectedCustomer = null;
    this.selectedAccount  = null;
    this.customerAccounts = [];
    this.amount           = 0;
    this.reasonOption     = '';
    this.description      = '';
    this.reference        = '';
    this.channel          = 'BRANCH';
    this.done.set(false);
    this.offlineEntry = null;
    this.errorMsg.set('');
    this.cashShort.set(null);
    this.visible = false;
    this.visibleChange.emit(false);
    this.cdr.detectChanges();
  }
}