import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpParams } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { Subject, Subscription, debounceTime, takeUntil } from 'rxjs';
import { ModalShellComponent } from '../../../shared/components/ui/modal-shell/modal-shell.component';
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';
import { InfiniteScrollDirective } from '../../../shared/directives/infinite-scroll.directive';
import { formatCurrencyExact } from '../../../shared/utils/format.util';

type Tab = 'PAYMENTS' | 'ONLINE' | 'REFUNDS';
const PATH: Record<Tab, string> = { PAYMENTS: '/platform-payments', ONLINE: '/platform-payments/online', REFUNDS: '/platform-payments/refunds' };

/**
 * Platform: every bank's money in one place (docs/payments.md) — payments
 * received by any method, online payment attempts, and refunds. Refunds are
 * only ever of unused money (credit or deposit); a paid bill is never
 * un-paid.
 */
@Component({
  selector: 'app-platform-payments',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ModalShellComponent, ButtonComponent, InfiniteScrollDirective],
  templateUrl: './platform-payments.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlatformPaymentsComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  private toast = inject(MessageService);
  private translate = inject(TranslateService);
  private destroy$ = new Subject<void>();
  private search$ = new Subject<void>();
  private req?: Subscription;

  readonly money = formatCurrencyExact;
  readonly methods = ['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'GATEWAY', 'OTHER'];
  readonly refundMethods = ['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'OTHER'];
  readonly limit = 25;

  tab: Tab = 'PAYMENTS';
  rows: any[] = [];
  total = 0;
  page = 0;
  loading = false;
  summary: { received: number; refunded: number; net: number } | null = null;
  gateway: { provider: string | null; testMode: boolean; webhookPath: string | null } | null = null;
  search = '';
  method = '';
  type = '';

  // Refund window
  refundOf: any = null;
  refundStep: 'EDIT' | 'CONFIRM' = 'EDIT';
  refundAmount: number | null = null;
  refundReason = '';
  refundMethod = 'BANK_TRANSFER';
  refundReference = '';
  refundSaving = false;
  refundError = '';

  ngOnInit() {
    this.search$.pipe(debounceTime(300), takeUntil(this.destroy$)).subscribe(() => this.reload());
    this.http.get<any>('/platform-payments/gateway').pipe(takeUntil(this.destroy$)).subscribe({
      next: (r) => { this.gateway = r?.data ?? null; this.cdr.markForCheck(); },
    });
    this.reload();
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  setTab(t: Tab) { if (this.tab !== t) { this.tab = t; this.method = ''; this.type = ''; this.reload(); } }
  onSearch() { this.search$.next(); }
  get hasMore() { return this.rows.length < this.total; }

  reload() { this.rows = []; this.page = 0; this.total = 0; this.load(); }

  load() {
    if (this.loading && this.page > 0) return;
    this.req?.unsubscribe();
    this.loading = true;
    let p = new HttpParams().set('page', String(this.page + 1)).set('limit', String(this.limit));
    if (this.search.trim()) p = p.set('search', this.search.trim());
    if (this.method && this.tab === 'PAYMENTS') p = p.set('method', this.method);
    if (this.type) p = p.set('type', this.type);
    this.req = this.http.get<any>(PATH[this.tab], { params: p }).pipe(takeUntil(this.destroy$)).subscribe({
      next: (r) => {
        const d = r?.data ?? {};
        this.rows = [...this.rows, ...(d.items ?? [])];
        this.total = d.total ?? this.rows.length;
        this.page++;
        if (this.tab === 'PAYMENTS') this.summary = d.summary ?? null;
        this.loading = false;
        this.cdr.markForCheck();
      },
      error: () => { this.loading = false; this.cdr.markForCheck(); },
    });
  }
  more() { if (this.hasMore && !this.loading) this.load(); }

  openRefund(p: any) {
    this.refundOf = p;
    this.refundStep = 'EDIT';
    this.refundAmount = p.refundable;
    this.refundReason = '';
    this.refundMethod = 'BANK_TRANSFER';
    this.refundReference = '';
    this.refundError = '';
  }
  get viaGateway() { return !!this.refundOf?.gateway; }
  get canReview() {
    const a = Number(this.refundAmount);
    return a >= 0.01 && a <= (this.refundOf?.refundable ?? 0) + 0.001 && this.refundReason.trim().length >= 5;
  }
  saveRefund() {
    if (!this.refundOf || this.refundSaving) return;
    this.refundSaving = true; this.refundError = '';
    const body: any = { amount: Number(this.refundAmount), reason: this.refundReason.trim() };
    if (!this.viaGateway) { body.method = this.refundMethod; if (this.refundReference.trim()) body.reference = this.refundReference.trim(); }
    this.http.post<any>(`/platform-payments/${this.refundOf.id}/refund`, body).subscribe({
      next: (r) => {
        this.refundSaving = false; this.refundOf = null;
        this.toast.add({ severity: 'success', summary: r?.message ?? this.translate.instant('PAYMENTS_PAGE.REFUND_DONE') });
        this.reload();
      },
      error: (e) => {
        this.refundSaving = false; this.refundStep = 'EDIT';
        this.refundError = e?.error?.message ?? this.translate.instant('PAYMENTS_PAGE.REFUND_FAILED');
        this.cdr.markForCheck();
      },
    });
  }
}
