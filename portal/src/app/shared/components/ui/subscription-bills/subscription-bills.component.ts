import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input, OnChanges, OnDestroy, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { TranslateModule } from '@ngx-translate/core';
import { PagerComponent } from '../pager/pager.component';
import { Subject, takeUntil } from 'rxjs';
import { PdfPreviewService } from '../../../services/pdf-preview.service';
import { formatCurrencyExact } from '../../../utils/format.util';

export interface SubscriptionBill {
  id: string;
  billNumber: string;
  periodStart: string;
  periodEnd: string;
  usageFrom: string;
  usageTo: string;
  planName: string;
  billingModel: string;
  lines: { code: string; quantity: number; included: number; chargeable: number; unitPrice: number; amount: number }[];
  totalAmount: number;
  amountPaid: number;
  status: 'OPEN' | 'PARTIALLY_PAID' | 'PAID';
  paidAt: string | null;
  /** Payments put against this bill (part of a payment when it covered several bills). */
  payments?: { id: string; date: string; method: string; gateway: string | null; payMode: string | null; reference: string | null; amount: number }[];
}

/**
 * The bills of a bank's or a branch's subscription: one per billing period,
 * what it cost and how that was worked out, what has been paid against it,
 * and what is still outstanding. `basePath` is the subscription's API path
 * (…/subscription); bump `refreshKey` after recording a payment.
 */
@Component({
  selector: 'app-subscription-bills',
  standalone: true,
  imports: [CommonModule, TranslateModule, PagerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './subscription-bills.component.html',
})
export class SubscriptionBillsComponent implements OnChanges, OnDestroy {
  @Input() basePath = '';
  @Input() refreshKey = 0;

  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  private pdf = inject(PdfPreviewService);
  private destroy$ = new Subject<void>();
  /** Bill whose invoice is being fetched. */
  invoiceBusy: string | null = null;
  invoiceError: string | null = null;

  readonly money = formatCurrencyExact;
  bills: SubscriptionBill[] = [];
  summary: { outstanding: number; credit: number; openBills: number } | null = null;
  total = 0;
  loading = false;
  open: string | null = null;

  page = 1;
  readonly pageSize = 10;

  ngOnChanges() { if (this.basePath) { this.page = 1; this.load(); } }
  goTo(p: number) { this.page = p; this.open = null; this.load(); }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  load() {
    this.loading = true;
    const offset = (this.page - 1) * this.pageSize;
    this.http.get<any>(`${this.basePath}/bills?limit=${this.pageSize}&offset=${offset}`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => {
          this.bills = r.data ?? [];
          this.summary = r.summary ?? null;
          this.total = r.meta?.total ?? this.bills.length;
          this.loading = false;
          this.cdr.markForCheck();
        },
        error: () => { this.loading = false; this.cdr.markForCheck(); },
      });
  }

  due(b: SubscriptionBill): number { return Math.max(0, Number(b.totalAmount) - Number(b.amountPaid)); }
  toggle(id: string) { this.open = this.open === id ? null : id; }

  /** Every bill has an invoice: head office's and each branch's own. */
  get invoiceBankId(): string | null {
    const m = /^\/banks\/([0-9a-f-]{36})(\/branches\/[0-9a-f-]{36})?\/subscription$/i.exec(this.basePath);
    return m ? m[1] : null;
  }

  /** How it was paid, in words the screen can translate. */
  modeKey(p: { method: string; payMode: string | null }): string {
    if (p.method === 'GATEWAY') return p.payMode ? 'PAY_ONLINE.MODE.' + p.payMode : 'PAYMENTS.METHOD.GATEWAY';
    return 'PAYMENTS.METHOD.' + (p.method || 'OTHER');
  }
  /** Distinct ways a bill was paid, for the row ("Cash, UPI"). */
  modes(b: SubscriptionBill): string[] {
    return [...new Set((b.payments ?? []).map((p) => this.modeKey(p)))];
  }

  invoice(b: SubscriptionBill, ev: Event) {
    ev.stopPropagation();
    const bankId = this.invoiceBankId;
    if (!bankId || this.invoiceBusy) return;
    this.invoiceBusy = b.id;
    this.invoiceError = null;
    this.http.get(`/banks/${bankId}/invoices/${b.id}?inline=true`, { responseType: 'blob' })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (blob) => { this.invoiceBusy = null; this.pdf.open(blob, `invoice-${b.billNumber}.pdf`, b.billNumber); this.cdr.markForCheck(); },
        error: () => { this.invoiceBusy = null; this.invoiceError = b.id; this.cdr.markForCheck(); },
      });
  }
}
