import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input, OnChanges, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { RouterModule } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { FormsModule } from '@angular/forms';
import { MessageService } from 'primeng/api';
import { ConfirmModalComponent } from '../../modals/confirm-modal/confirm-modal.component';
import { PromotionsService } from '../../../services/promotions.service';
import { SearchSelectComponent, SearchSelectOption } from '../../ui/search-select/search-select.component';
import { BankOffer } from '../../../models/bank.model';
import { PayOnlineComponent } from '../pay-online/pay-online.component';
import { formatCurrencyExact } from '../../../utils/format.util';

/** Every branch of a bank with its own plan, next bill and what it owes.
 * Head office sees all branches here (read-only) and can pay for any of
 * them; the platform sees the same list. */
@Component({
  selector: 'app-branch-plans-overview',
  standalone: true,
  imports: [CommonModule, RouterModule, TranslateModule, FormsModule, PayOnlineComponent, ConfirmModalComponent, SearchSelectComponent],
  templateUrl: './branch-plans-overview.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BranchPlansOverviewComponent implements OnChanges {
  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);

  @Input() bankId = '';
  /** The bank's own head-office users may pay for a branch. */
  @Input() canPay = false;
  /** Platform billing team: add, replace or remove a branch's offer here. */
  @Input() canManageOffers = false;

  private promotions = inject(PromotionsService);
  private toast = inject(MessageService);
  private translate = inject(TranslateService);
  showOffer = false;
  showRemove = false;
  saving = false;
  offerRow: any = null;
  offers: BankOffer[] = [];
  offerOptions: SearchSelectOption[] = [];
  code = '';
  reason = '';

  openOffer(r: any) {
    this.offerRow = r; this.code = ''; this.reason = ''; this.showOffer = true;
    this.promotions.forBank(this.bankId).subscribe({
      next: (o) => {
        this.offers = o.filter((x) => !x.appliesOnItsOwn && (!x.applicableBillingCycles?.length || x.applicableBillingCycles.includes(r.billingCycle)));
        this.offerOptions = PromotionsService.searchOptions(this.offers, this.translate);
        this.cdr.markForCheck();
      },
      error: () => { this.offers = []; this.cdr.markForCheck(); },
    });
    this.cdr.markForCheck();
  }
  openRemove(r: any) { this.offerRow = r; this.reason = ''; this.showRemove = true; this.cdr.markForCheck(); }
  private warn(key: string) {
    this.toast.add({ severity: 'warn', summary: this.translate.instant('COMMON.ERROR'), detail: this.translate.instant(key) });
  }
  private done(ok: boolean, res: any) {
    this.saving = false;
    this.toast.add({ severity: ok ? 'success' : 'error', summary: this.translate.instant(ok ? 'COMMON.SUCCESS' : 'COMMON.ERROR'),
      detail: ok ? res?.message : (res?.error?.message || this.translate.instant('BRANCH_OFFER.FAILED')) });
    if (ok) { this.showOffer = false; this.showRemove = false; this.load(); }
    this.cdr.markForCheck();
  }
  saveOffer() {
    if (!this.code.trim()) return this.warn('BRANCH_OFFER.NEED_CODE');
    if (this.reason.trim().length < 5) return this.warn('BRANCH_OFFER.NEED_REASON');
    this.saving = true;
    this.http.post<any>(`/banks/${this.bankId}/branches/${this.offerRow.branchId}/subscription/offer`, { code: this.code.trim().toUpperCase(), reason: this.reason.trim() })
      .subscribe({ next: (res) => this.done(true, res), error: (e) => this.done(false, e) });
  }
  removeOffer() {
    if (this.reason.trim().length < 5) return this.warn('BRANCH_OFFER.NEED_REASON');
    this.saving = true;
    this.http.delete<any>(`/banks/${this.bankId}/branches/${this.offerRow.branchId}/subscription/offer`, { body: { reason: this.reason.trim() } })
      .subscribe({ next: (res) => this.done(true, res), error: (e) => this.done(false, e) });
  }

  rows: any[] = [];
  loading = false;
  failed = false;
  payKey = 0;

  ngOnChanges() { if (this.bankId) this.load(); }

  load() {
    this.loading = true; this.failed = false;
    this.http.get<any>(`/banks/${this.bankId}/branches/billing/overview`).subscribe({
      next: (r) => { this.rows = r?.data ?? []; this.loading = false; this.cdr.markForCheck(); },
      error: () => { this.rows = []; this.loading = false; this.failed = true; this.cdr.markForCheck(); },
    });
  }

  readonly money = formatCurrencyExact;
  get totalOwed(): number { return Math.round(this.rows.reduce((a, r) => a + Number(r.owed || 0), 0) * 100) / 100; }
  get totalPaid(): number { return Math.round(this.rows.reduce((a, r) => a + Number(r.paid || 0), 0) * 100) / 100; }
  get withPlan(): number { return this.rows.filter((r) => r.subId).length; }
  get owing(): number { return this.rows.filter((r) => Number(r.owed) > 0).length; }
  /** How many branches are on each kind of plan (fixed, pay as you go …). */
  get models(): { model: string; n: number }[] {
    const m = new Map<string, number>();
    for (const r of this.rows) if (r.billingModel) m.set(r.billingModel, (m.get(r.billingModel) ?? 0) + 1);
    return [...m].map(([model, n]) => ({ model, n }));
  }
  count(state: string): number { return this.rows.filter((r) => r.state === state).length; }

  stateClass(state: string): string {
    switch (state) {
      case 'PAID_UP': return 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-300';
      case 'OVERDUE': return 'bg-orange-50 text-orange-700 dark:bg-orange-900/20 dark:text-orange-300';
      case 'OWES': return 'bg-amber-50 text-amber-700 dark:bg-amber-900/20 dark:text-amber-300';
      case 'DEPOSIT_DUE': return 'bg-blue-50 text-blue-700 dark:bg-blue-900/20 dark:text-blue-300';
      case 'SUSPENDED': return 'bg-red-50 text-red-700 dark:bg-red-900/20 dark:text-red-300';
      default: return 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400';
    }
  }
  onPaid() { this.payKey++; this.load(); }
}
