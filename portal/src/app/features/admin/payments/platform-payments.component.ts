import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpParams } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { Subject, Subscription, debounceTime, takeUntil } from 'rxjs';
import { ModalShellComponent } from '../../../shared/components/ui/modal-shell/modal-shell.component';
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';
import { SearchSelectComponent, SearchSelectOption } from '../../../shared/components/ui/search-select/search-select.component';
import { BankFilterComponent } from '../../../shared/components/ui/bank-filter/bank-filter.component';
import { DateRangeFilterComponent, DateRange } from '../../../shared/components/ui/date-range-filter/date-range-filter.component';
import { RecordCountComponent } from '../../../shared/components/ui/record-count/record-count.component';
import { EmptyStateComponent } from '../../../shared/components/ui/empty-state/empty-state.component';
import { CopyButtonComponent } from '../../../shared/components/ui/copy-button/copy-button.component';
import { InfiniteScrollDirective } from '../../../shared/directives/infinite-scroll.directive';
import { formatCurrencyExact } from '../../../shared/utils/format.util';

type Tab = 'PAYMENTS' | 'ONLINE' | 'REFUNDS';
const PATH: Record<Tab, string> = { PAYMENTS: '/platform-payments', ONLINE: '/platform-payments/online', REFUNDS: '/platform-payments/refunds' };

interface GatewayInfo {
  provider: string | null; testMode: boolean; enabled?: boolean; webhookPath: string | null; live?: boolean;
  checks?: { gatewayChosen: boolean; liveKeys: boolean; webhookSecret: boolean; publicUrl: boolean; switchedOn: boolean };
}

/**
 * Platform: every bank's and branch's money in one place (docs/payments.md) —
 * payments received by any method, online payment attempts with their exact
 * result, and refunds. Each row opens its full record. Refunds are only of
 * unused money (credit or deposit); a paid bill is never un-paid.
 */
@Component({
  selector: 'app-platform-payments',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ModalShellComponent, ButtonComponent, SearchSelectComponent, BankFilterComponent,
    DateRangeFilterComponent, RecordCountComponent, EmptyStateComponent, CopyButtonComponent, InfiniteScrollDirective],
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
  readonly orderStatuses = ['PAID', 'FAILED', 'CREATED'];
  readonly refundStatuses = ['DONE', 'PENDING', 'FAILED'];
  readonly payModes = ['UPI', 'CREDIT_CARD', 'DEBIT_CARD', 'NETBANKING', 'WALLET'];
  readonly tabs: Tab[] = ['PAYMENTS', 'ONLINE', 'REFUNDS'];
  readonly limit = 25;
  /** One colour per payment method, in a fixed order (never cycled). */
  readonly methodColour: Record<string, string> = {
    CASH: 'bg-emerald-500', UPI: 'bg-blue-500', BANK_TRANSFER: 'bg-violet-500', CHEQUE: 'bg-amber-500', GATEWAY: 'bg-cyan-500', OTHER: 'bg-slate-400',
  };

  tab: Tab = 'PAYMENTS';
  rows: any[] = [];
  total = 0;
  page = 0;
  loading = false;
  firstLoad = true;
  summary: any = null;
  gateway: GatewayInfo | null = null;
  switchAsk = false;
  switchSaving = false;
  showGoLive = false;

  // Filters
  search = '';
  bankId: string | null = null;
  level = '';
  method = '';
  type = '';
  status = '';
  payMode = '';
  dateFrom: string | null = null;
  dateTo: string | null = null;
  levelOptions: SearchSelectOption[] = [];
  methodOptions: SearchSelectOption[] = [];
  typeOptions: SearchSelectOption[] = [];
  statusOptions: Record<'ONLINE' | 'REFUNDS', SearchSelectOption[]> = { ONLINE: [], REFUNDS: [] };
  payModeOptions: SearchSelectOption[] = [];

  // Detail window
  detailKind: Tab | null = null;
  detail: any = null;
  detailLoading = false;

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
    this.buildOptions();
    this.translate.onLangChange.pipe(takeUntil(this.destroy$)).subscribe(() => { this.buildOptions(); this.cdr.markForCheck(); });
    this.search$.pipe(debounceTime(300), takeUntil(this.destroy$)).subscribe(() => this.reload());
    this.loadGateway();
    this.reload();
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  private buildOptions() {
    const t = (k: string) => this.translate.instant(k);
    this.levelOptions = [{ value: 'BANK', label: t('PAYMENTS_PAGE.LEVEL.BANK') }, { value: 'BRANCH', label: t('PAYMENTS_PAGE.LEVEL.BRANCH') }];
    this.methodOptions = this.methods.map((m) => ({ value: m, label: t('PAYMENTS.METHOD.' + m) }));
    this.typeOptions = [{ value: 'RECURRING', label: t('PAYMENTS_PAGE.TYPE_BILLS') }, { value: 'INITIAL_DEPOSIT', label: t('PAYMENTS_PAGE.TYPE_DEPOSIT') }];
    this.statusOptions = {
      ONLINE: this.orderStatuses.map((s) => ({ value: s, label: t('PAYMENTS_PAGE.ORDER_STATUS.' + s) })),
      REFUNDS: this.refundStatuses.map((s) => ({ value: s, label: t('PAYMENTS_PAGE.REFUND_STATUS.' + s) })),
    };
    this.payModeOptions = this.payModes.map((m) => ({ value: m, label: t('PAYMENTS_PAGE.PAY_MODE.' + m) }));
  }

  private loadGateway() {
    this.http.get<any>('/platform-payments/gateway').pipe(takeUntil(this.destroy$)).subscribe({
      next: (r) => { this.gateway = r?.data ?? null; this.cdr.markForCheck(); },
    });
  }

  get goLiveSteps() {
    const c = this.gateway?.checks;
    return [
      { key: 'GATEWAY', done: !!c?.gatewayChosen },
      { key: 'KEYS', done: !!c?.liveKeys },
      { key: 'WEBHOOK', done: !!c?.webhookSecret },
      { key: 'URL', done: !!c?.publicUrl },
      { key: 'SWITCH', done: !!c?.switchedOn },
    ];
  }
  get stepsDone() { return this.goLiveSteps.filter((s) => s.done).length; }

  askSwitch() { this.switchAsk = true; this.cdr.markForCheck(); }

  /** Platform Settings → ONLINE_PAYMENTS_ENABLED (created on first use). */
  saveSwitch() {
    if (!this.gateway || this.switchSaving) return;
    const next = !this.gateway.enabled;
    this.switchSaving = true;
    const done = () => {
      this.switchSaving = false; this.switchAsk = false;
      this.toast.add({ severity: 'success', summary: this.translate.instant('COMMON.SAVED'),
        detail: this.translate.instant(next ? 'PAYMENTS_PAGE.SWITCHED_ON' : 'PAYMENTS_PAGE.SWITCHED_OFF') });
      this.loadGateway();
      this.cdr.markForCheck();
    };
    const fail = (e: any) => {
      this.switchSaving = false;
      this.toast.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: e?.error?.message || this.translate.instant('COMMON.ERROR') });
      this.cdr.markForCheck();
    };
    this.http.patch<any>('/global-settings/ONLINE_PAYMENTS_ENABLED', { value: String(next) }).subscribe({
      next: done,
      error: (e) => {
        if (e?.status !== 404) return fail(e);
        this.http.post<any>('/global-settings', { key: 'ONLINE_PAYMENTS_ENABLED', value: String(next), type: 'boolean',
          description: 'Online payments for bank and branch bills. Off: they pay by cash, UPI or bank transfer and the platform team records it.' })
          .subscribe({ next: done, error: fail });
      },
    });
  }

  setTab(t: Tab) {
    if (this.tab === t) return;
    this.tab = t; this.method = ''; this.type = ''; this.status = ''; this.payMode = ''; this.summary = null;
    this.reload();
  }
  onSearch() { this.search$.next(); }
  onBank(id: string | null) { this.bankId = id; this.reload(); }
  onRange(r: DateRange) { this.dateFrom = r.dateFrom; this.dateTo = r.dateTo; this.reload(); }
  setStatus(s: string) { this.status = this.status === s ? '' : s; this.reload(); }
  get filtered() {
    return !!(this.search.trim() || this.bankId || this.level || this.method || this.type || this.status || this.payMode || this.dateFrom || this.dateTo);
  }
  clearFilters() {
    this.search = ''; this.bankId = null; this.level = ''; this.method = ''; this.type = ''; this.status = ''; this.payMode = '';
    this.dateFrom = null; this.dateTo = null; this.reload();
  }
  get hasMore() { return this.rows.length < this.total; }

  reload() { this.rows = []; this.page = 0; this.total = 0; this.load(); }

  load() {
    if (this.loading && this.page > 0) return;
    this.req?.unsubscribe();
    this.loading = true;
    let p = new HttpParams().set('page', String(this.page + 1)).set('limit', String(this.limit));
    const set = (k: string, v: string | null | undefined) => { if (v) p = p.set(k, v); };
    set('search', this.search.trim());
    set('bankId', this.bankId);
    set('level', this.level);
    set('from', this.dateFrom);
    set('to', this.dateTo);
    if (this.tab === 'PAYMENTS') { set('method', this.method); set('type', this.type); }
    if (this.tab === 'ONLINE') { set('type', this.type); set('status', this.status); set('payMode', this.payMode); }
    if (this.tab === 'REFUNDS') set('status', this.status);
    this.req = this.http.get<any>(PATH[this.tab], { params: p }).pipe(takeUntil(this.destroy$)).subscribe({
      next: (r) => {
        const d = r?.data ?? {};
        this.rows = [...this.rows, ...(d.items ?? [])];
        this.total = d.total ?? this.rows.length;
        this.page++;
        if (this.page === 1) this.summary = d.summary ?? null;
        this.loading = false; this.firstLoad = false;
        this.cdr.markForCheck();
      },
      error: () => { this.loading = false; this.firstLoad = false; this.cdr.markForCheck(); },
    });
  }
  more() { if (this.hasMore && !this.loading) this.load(); }

  /** Share of each method in the money received, for the bar under the tiles. */
  get methodBars(): { method: string; amount: number; count: number; pct: number }[] {
    const list = this.summary?.byMethod ?? [];
    const sum = list.reduce((s: number, m: any) => s + m.amount, 0);
    return list.filter((m: any) => m.amount > 0).map((m: any) => ({ ...m, pct: sum ? (m.amount / sum) * 100 : 0 }));
  }
  count(s: string) { return this.summary?.byStatus?.[s]?.count ?? 0; }
  amount(s: string) { return this.summary?.byStatus?.[s]?.amount ?? 0; }

  where(r: any) { return r.branchName ? `${r.bankName} · ${r.branchName}` : r.bankName; }
  orderBadge(s: string) { return s === 'PAID' ? 'badge-green' : s === 'FAILED' ? 'badge-red' : 'badge-amber'; }
  refundBadge(s: string) { return s === 'DONE' ? 'badge-green' : s === 'FAILED' ? 'badge-red' : 'badge-amber'; }
  paymentState(p: any): 'FULL' | 'PART' | 'NONE' {
    return p.refundedAmount >= p.amount - 0.004 && p.refundedAmount > 0 ? 'FULL' : p.refundedAmount > 0 ? 'PART' : 'NONE';
  }

  // ── Detail window ─────────────────────────────────────────────
  open(kind: Tab, row: any) {
    this.detailKind = kind;
    if (kind === 'REFUNDS') { this.detail = row; this.detailLoading = false; this.cdr.markForCheck(); return; }
    this.detail = null; this.detailLoading = true;
    const url = kind === 'PAYMENTS' ? `/platform-payments/payment/${row.id}` : `/platform-payments/online/${row.id}`;
    this.http.get<any>(url).pipe(takeUntil(this.destroy$)).subscribe({
      next: (r) => { this.detail = r?.data ?? null; this.detailLoading = false; this.cdr.markForCheck(); },
      error: (e) => {
        this.detailLoading = false; this.detailKind = null;
        this.toast.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: e?.error?.message || this.translate.instant('COMMON.ERROR') });
        this.cdr.markForCheck();
      },
    });
  }
  closeDetail() { this.detailKind = null; this.detail = null; }
  openPaymentOf(id: string) { this.open('PAYMENTS', { id }); }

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
        this.refundSaving = false; this.refundOf = null; this.closeDetail();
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
