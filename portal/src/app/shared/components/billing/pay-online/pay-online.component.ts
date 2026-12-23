import { ChangeDetectionStrategy, ChangeDetectorRef, Component, EventEmitter, Input, OnChanges, OnDestroy, Output, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { ModalShellComponent } from '../../ui/modal-shell/modal-shell.component';
import { ButtonComponent } from '../../ui/button/button.component';

type Checkout =
  | { kind: 'RAZORPAY'; keyId: string; orderId: string; amountPaise: number; currency: string; method?: string; customerId?: string; remember?: boolean }
  | { kind: 'REDIRECT'; url: string }
  | { kind: 'MOCK'; orderId: string };

export type PayMode = 'UPI' | 'CREDIT_CARD' | 'DEBIT_CARD' | 'NETBANKING' | 'WALLET' | 'CASH';

/** The ways to pay shown in the pop-up; CASH means paying the platform team directly. */
export const PAY_MODES: { code: PayMode; icon: string }[] = [
  { code: 'UPI', icon: 'pi-qrcode' },
  { code: 'CREDIT_CARD', icon: 'pi-credit-card' },
  { code: 'DEBIT_CARD', icon: 'pi-credit-card' },
  { code: 'NETBANKING', icon: 'pi-building-columns' },
  { code: 'WALLET', icon: 'pi-wallet' },
  { code: 'CASH', icon: 'pi-money-bill' },
];

/**
 * The bank's own users (head office or a branch): pay the bank's bills or
 * onboarding deposit online
 * (docs/payments.md). Razorpay opens its own window; Stripe goes to its
 * page and comes back with ?payOrder=…; the test gateway shows two buttons.
 * The payment is recorded by the server only after the gateway confirms it.
 */
@Component({
  selector: 'app-pay-online',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ModalShellComponent, ButtonComponent],
  templateUrl: './pay-online.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PayOnlineComponent implements OnChanges, OnDestroy {
  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  private toast = inject(MessageService);
  private translate = inject(TranslateService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  @Input() bankId = '';
  /** Pay this branch's own bill (branch plans). Empty = the bank's bill. */
  @Input() branchId = '';
  /** Bump to reload the options (e.g. after a payment was recorded). */
  @Input() refreshKey = 0;
  @Output() paid = new EventEmitter<void>();

  options: any = null;
  open = false;
  step: 'CHOOSE' | 'PAYING' | 'DONE' | 'FAILED' = 'CHOOSE';
  paymentType: 'RECURRING' | 'INITIAL_DEPOSIT' = 'RECURRING';
  amount: number | null = null;
  readonly modes = PAY_MODES;
  /** Online off (platform switch or no gateway): only the cash / transfer way. */
  get modeList() { return this.options?.enabled ? this.modes : this.modes.filter((m) => m.code === 'CASH'); }
  mode: PayMode = 'UPI';
  /** Keep this way to pay for next time (the gateway, not us, may also keep the card). */
  remember = false;
  busy = false;
  error = '';
  order: { orderId: string; checkout: Checkout; amount: number } | null = null;
  private poll: any = null;

  ngOnChanges() {
    if (!this.bankId) return;
    this.load();
    const back = this.route.snapshot.queryParamMap.get('payOrder');
    if (back) this.watch(back, true);
  }
  ngOnDestroy() { clearTimeout(this.poll); }

  load() {
    this.http.get<any>(`/banks/${this.bankId}/subscription/pay-online`, { params: this.branchId ? { branchId: this.branchId } : {} }).subscribe({
      next: (r) => { this.options = r?.data ?? null; this.cdr.markForCheck(); },
      error: () => { this.options = null; this.cdr.markForCheck(); },
    });
  }

  get max(): number {
    if (!this.options) return 0;
    return this.paymentType === 'INITIAL_DEPOSIT' ? this.options.depositDue : this.options.maxRecurring;
  }
  get canPay(): boolean {
    const a = Number(this.amount);
    return !this.busy && this.mode !== 'CASH' && a >= 1 && a <= this.max + 0.001;
  }
  get offline(): { payee: string | null; email: string | null; phone: string | null } {
    return this.options?.offline ?? { payee: null, email: null, phone: null };
  }

  /** Cash or bank transfer: nothing goes online, but the choice can still be remembered. */
  rememberCash() {
    if (!this.remember) return;
    this.http.post<any>(`/banks/${this.bankId}/subscription/pay-online/remember`, { mode: 'CASH' }).subscribe({ error: () => undefined });
  }

  show() {
    this.step = 'CHOOSE'; this.error = ''; this.order = null;
    this.paymentType = this.options?.depositDue > 0 && !(this.options?.outstanding > 0) ? 'INITIAL_DEPOSIT' : 'RECURRING';
    this.setDefaultAmount();
    this.mode = this.options?.enabled ? ((this.options?.preferredMode as PayMode) || 'UPI') : 'CASH';
    this.remember = !!this.options?.preferredMode;
    this.open = true;
  }
  setDefaultAmount() {
    const o = this.options;
    this.amount = this.paymentType === 'INITIAL_DEPOSIT' ? o?.depositDue : (o?.outstanding > 0 ? o.outstanding : null);
  }

  start() {
    if (!this.canPay) return;
    this.busy = true; this.error = '';
    this.http.post<any>(`/banks/${this.bankId}/subscription/pay-online`, { paymentType: this.paymentType, amount: Number(this.amount), mode: this.mode, remember: this.remember, ...(this.branchId ? { branchId: this.branchId } : {}) }).subscribe({
      next: (r) => {
        this.busy = false;
        this.order = r.data;
        this.step = 'PAYING';
        const c = this.order!.checkout;
        if (c.kind === 'REDIRECT') { window.location.href = c.url; return; }
        if (c.kind === 'RAZORPAY') this.openRazorpay(c);
        this.cdr.markForCheck();
      },
      error: (e) => { this.busy = false; this.error = e?.error?.message ?? this.translate.instant('PAY_ONLINE.FAILED'); this.cdr.markForCheck(); },
    });
  }

  /** Test gateway only: decide the outcome. */
  finishTest(outcome: 'PAID' | 'FAILED') {
    if (!this.order) return;
    this.busy = true;
    this.http.post<any>(`/banks/${this.bankId}/subscription/pay-online/test-finish`, { orderId: this.order.orderId, outcome }).subscribe({
      next: (r) => { this.busy = false; this.result(r.data); },
      error: (e) => { this.busy = false; this.error = e?.error?.message ?? this.translate.instant('PAY_ONLINE.FAILED'); this.cdr.markForCheck(); },
    });
  }

  private openRazorpay(c: Extract<Checkout, { kind: 'RAZORPAY' }>) {
    const go = () => {
      const Rzp = (window as any).Razorpay;
      if (!Rzp) { this.error = this.translate.instant('PAY_ONLINE.GATEWAY_NOT_LOADED'); this.step = 'CHOOSE'; this.cdr.markForCheck(); return; }
      const rzp = new Rzp({
        key: c.keyId, order_id: c.orderId, amount: c.amountPaise, currency: c.currency,
        name: this.translate.instant('PAY_ONLINE.RZP_NAME'),
        // Opens on the way the user picked; the others stay a click away.
        ...(c.method ? { prefill: { method: c.method } } : {}),
        ...(c.customerId ? { customer_id: c.customerId, remember_customer: !!c.remember } : {}),
        handler: (resp: any) => {
          this.http.post<any>(`/banks/${this.bankId}/subscription/pay-online/razorpay-return`, {
            orderId: this.order!.orderId, razorpayOrderId: resp.razorpay_order_id,
            razorpayPaymentId: resp.razorpay_payment_id, razorpaySignature: resp.razorpay_signature,
          }).subscribe({
            next: (r) => this.result(r.data),
            // The webhook still records it if the money left the account.
            error: () => this.watch(this.order!.orderId, false),
          });
        },
        modal: { ondismiss: () => { this.step = 'CHOOSE'; this.cdr.markForCheck(); } },
      });
      rzp.on('payment.failed', () => this.watch(this.order!.orderId, false));
      rzp.open();
    };
    if ((window as any).Razorpay) { go(); return; }
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = go;
    s.onerror = () => { this.error = this.translate.instant('PAY_ONLINE.GATEWAY_NOT_LOADED'); this.step = 'CHOOSE'; this.cdr.markForCheck(); };
    document.body.appendChild(s);
  }

  /** Wait for the gateway's confirmation (after a redirect or a closed window). */
  private watch(orderId: string, fromRedirect: boolean, tries = 0) {
    if (fromRedirect && tries === 0) { this.open = true; this.step = 'PAYING'; this.order = { orderId, checkout: { kind: 'REDIRECT', url: '' }, amount: 0 }; this.cdr.markForCheck(); }
    this.http.get<any>(`/banks/${this.bankId}/subscription/pay-online/${orderId}`).subscribe({
      next: (r) => {
        const o = r?.data;
        if (o?.status === 'CREATED' && tries < 20) { this.poll = setTimeout(() => this.watch(orderId, fromRedirect, tries + 1), 3000); return; }
        this.result(o);
        if (fromRedirect) this.router.navigate([], { queryParams: { payOrder: null }, queryParamsHandling: 'merge', replaceUrl: true });
      },
      error: () => { this.step = 'FAILED'; this.cdr.markForCheck(); },
    });
  }

  private result(o: any) {
    if (o?.status === 'PAID') {
      this.step = 'DONE';
      this.toast.add({ severity: 'success', summary: this.translate.instant('PAY_ONLINE.DONE_TOAST', { amount: Number(o.amount).toFixed(2) }) });
      this.paid.emit();
      this.load();
    } else if (o?.status === 'FAILED') {
      this.step = 'FAILED'; this.error = o.failureReason ?? '';
    } else {
      this.step = 'PAYING'; this.error = this.translate.instant('PAY_ONLINE.STILL_WAITING');
    }
    this.cdr.markForCheck();
  }
}
