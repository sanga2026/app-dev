import { ChangeDetectionStrategy, ChangeDetectorRef, Component, EventEmitter, Input, OnChanges, OnDestroy, Output, SimpleChanges, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { Subject } from 'rxjs';
import { finalize, takeUntil } from 'rxjs/operators';
import { ButtonComponent } from '../../ui/button/button.component';
import { ModalShellComponent } from '../../ui/modal-shell/modal-shell.component';
import { ConfirmModalComponent } from '../../modals/confirm-modal/confirm-modal.component';
import { SubscriptionPlansService } from '../../../services/subscription-plans.service';
import { BillingCycle, PlanCatalogue, PlanFeature, PlanOption, PlanSwitchPreview } from '../../../models/bank.model';
import { formatCurrencyExact } from '../../../utils/format.util';

/**
 * What the bank pays for and what it gets (docs/plans.md): the plan's
 * features (core always, optional ticked or not), its price for the bank's
 * billing frequency, limits, message terms, a planned switch, and the
 * "Compare and change plan" window — compare table, frequency, when the
 * switch happens, a preview of what it means, and a second confirmation.
 */
@Component({
  selector: 'app-plan-overview',
  standalone: true,
  imports: [CommonModule, TranslateModule, ButtonComponent, ModalShellComponent, ConfirmModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './plan-overview.component.html',
})
export class PlanOverviewComponent implements OnChanges, OnDestroy {
  private plans = inject(SubscriptionPlansService);
  private translate = inject(TranslateService);
  private msg = inject(MessageService);
  private cdr = inject(ChangeDetectorRef);
  private destroy$ = new Subject<void>();

  @Input() bankId = '';
  /** GET /banks/:id/subscription data (subscription, features, pending, cycleTotal). */
  @Input() detail: any = null;
  /** The bank admin or the platform team may change the plan. */
  @Input() canChange = false;
  @Input() isPlatform = false;
  @Output() changed = new EventEmitter<void>();

  readonly money = formatCurrencyExact;
  readonly cycles: BillingCycle[] = ['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'ANNUAL'];

  catalogue: PlanCatalogue | null = null;
  showCompare = false;
  loadingCatalogue = false;
  cycle: BillingCycle = 'MONTHLY';
  chosen: PlanOption | null = null;
  when: 'NOW' | 'RENEWAL' = 'RENEWAL';
  preview: PlanSwitchPreview | null = null;
  loadingPreview = false;
  understood = false;
  showConfirm = false;
  saving = false;
  showCancelConfirm = false;
  cancelling = false;

  ngOnChanges(c: SimpleChanges) {
    if (c['detail'] && this.detail?.subscription?.billingCycle) this.cycle = this.detail.subscription.billingCycle;
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  get sub() { return this.detail?.subscription; }
  get optional(): PlanFeature[] { return this.detail?.features?.optional ?? []; }
  get core(): PlanFeature[] { return this.detail?.features?.core ?? []; }
  get includedCount() { return this.optional.filter((f) => f.included).length; }

  cycleKey(c: string | undefined) { return 'SUBSCRIPTION_PLANS.CYCLE.' + (c ?? 'MONTHLY'); }
  monthsOf(c: string | undefined) { return ({ MONTHLY: 1, QUARTERLY: 3, HALF_YEARLY: 6, ANNUAL: 12 } as any)[c ?? 'MONTHLY'] ?? 1; }
  unlimited(n: number | null | undefined) { return Number(n ?? 0) >= 9999; }

  // ── Compare window ──────────────────────────────────────────────────

  openCompare() {
    this.showCompare = true;
    this.chosen = null;
    this.preview = null;
    this.understood = false;
    this.when = 'RENEWAL';
    this.cycle = this.sub?.billingCycle ?? 'MONTHLY';
    if (!this.catalogue) {
      this.loadingCatalogue = true;
      this.plans.forBank(this.bankId)
        .pipe(takeUntil(this.destroy$), finalize(() => { this.loadingCatalogue = false; this.cdr.detectChanges(); }))
        .subscribe({ next: (c) => { this.catalogue = c; } });
    }
    this.cdr.detectChanges();
  }

  priceOf(p: PlanOption, c: BillingCycle = this.cycle) { return p.prices.find((x) => x.cycle === c); }
  has(p: PlanOption, key: string) { return p.features.includes(key); }
  isCurrent(p: PlanOption) { return p.id === this.catalogue?.currentPlanId && this.cycle === this.catalogue?.currentCycle; }
  /** A negotiated plan is arranged by the platform team, not picked by the bank. */
  needsPlatform(p: PlanOption) { return p.contactPlatform && !this.isPlatform; }
  bestSaving(c: BillingCycle) {
    return Math.max(0, ...(this.catalogue?.plans ?? []).map((p) => this.priceOf(p, c)?.savePercent ?? 0));
  }

  setCycle(c: BillingCycle) {
    this.cycle = c;
    if (this.chosen) this.loadPreview();
    this.cdr.detectChanges();
  }

  choose(p: PlanOption) {
    if (this.isCurrent(p) || this.needsPlatform(p)) return;
    this.chosen = p;
    this.understood = false;
    this.loadPreview();
  }

  setWhen(w: 'NOW' | 'RENEWAL') {
    this.when = w;
    this.understood = false;
    this.loadPreview();
  }

  loadPreview() {
    if (!this.chosen) return;
    this.loadingPreview = true;
    this.preview = null;
    this.cdr.detectChanges();
    this.plans.previewSwitch(this.bankId, this.chosen.id, this.cycle, this.when)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loadingPreview = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (p) => { this.preview = p; },
        error: (e) => this.toastError(e),
      });
  }

  featureName(key: string) {
    const f = (this.catalogue?.optional ?? this.optional).find((x) => x.key === key);
    return f ? this.translate.instant(f.labelKey) : key;
  }

  askConfirm() {
    if (!this.chosen || !this.preview || !this.understood) return;
    this.showConfirm = true;
    this.cdr.detectChanges();
  }

  confirmSwitch() {
    if (!this.chosen || !this.preview) return;
    this.saving = true;
    this.cdr.detectChanges();
    this.plans.switchPlan(this.bankId, { planId: this.chosen.id, billingCycle: this.cycle, when: this.preview.when })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.saving = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res) => {
          this.msg.add({ severity: 'success', summary: this.translate.instant('COMMON.SUCCESS'), detail: res?.message });
          this.showConfirm = false;
          this.showCompare = false;
          this.catalogue = null;
          this.changed.emit();
        },
        error: (e) => { this.showConfirm = false; this.toastError(e); },
      });
  }

  // ── Planned switch ──────────────────────────────────────────────────

  confirmCancelPlanned() {
    this.cancelling = true;
    this.cdr.detectChanges();
    this.plans.cancelPlannedSwitch(this.bankId)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.cancelling = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res) => {
          this.msg.add({ severity: 'success', summary: this.translate.instant('COMMON.SUCCESS'), detail: res?.message });
          this.showCancelConfirm = false;
          this.changed.emit();
        },
        error: (e) => { this.showCancelConfirm = false; this.toastError(e); },
      });
  }

  private toastError(e: any) {
    const m = Array.isArray(e?.error?.message) ? e.error.message[0] : e?.error?.message;
    this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: m || this.translate.instant('PLAN.SWITCH_FAILED') });
  }
}
