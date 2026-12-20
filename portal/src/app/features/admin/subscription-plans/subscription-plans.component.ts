import { Component, OnInit, OnDestroy, inject, signal, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { scrollToFirstInvalidField } from '../../../core/utils/form-scroll.util';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { Subject } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';
import { MessageService } from 'primeng/api';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { InputSwitchModule } from 'primeng/inputswitch';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { LoadingSkeletonComponent } from '../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { ConfirmModalComponent } from '../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { SubscriptionPlansService } from '../../../shared/services/subscription-plans.service';
import { PromotionsService } from '../../../shared/services/promotions.service';
import { SubscriptionPlan, BillingModel, BillingCycle, Promotion, PlanFeature } from '../../../shared/models/bank.model';
import { getFieldErrorMessage } from '../../../shared/utils/validation.util';
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../../shared/components/ui/modal-shell/modal-shell.component';
import { SearchSelectComponent, SearchSelectOption } from '../../../shared/components/ui/search-select/search-select.component';
import { enumSelectOptions } from '../../../shared/utils/select-options.util';
import { PlanSubscribersComponent } from './plan-subscribers/plan-subscribers.component';

/**
 * PLATFORM SUBSCRIPTION PLAN CATALOG — admin management page.
 *
 * Platform-Owner-only (both via the `subscription-plans` permission-matrix
 * resource AND an explicit backend isPlatformUser() check on every route —
 * see SubscriptionPlansController). Replaces what used to be a hardcoded
 * SILVER/GOLD/PLATINUM enum + TS constant: a plan is just a row here now,
 * so the business can add/reprice/retire tiers without a code change.
 *
 * Editing a plan's pricing here only affects future subscribers — any
 * bank already on a plan keeps the terms it was snapshotted onto at
 * subscribe/upgrade time (see BankSubscriptionEntity's class comment on
 * the backend). There's no hard delete — only activate/retire — since a
 * plan referenced by a bank's historical subscription must never vanish
 * (enforced at the DB level too: bank_subscriptions.planId has an
 * onDelete: RESTRICT foreign key).
 */
@Component({
  selector: 'app-subscription-plans',
  standalone: true,
  imports: [
    PlanSubscribersComponent,
    CommonModule, FormsModule, ReactiveFormsModule, TranslateModule,
    InputSwitchModule,
    HasPermissionDirective, LoadingSkeletonComponent, ConfirmModalComponent,
    ButtonComponent, ModalShellComponent, SearchSelectComponent,
  ],
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './subscription-plans.component.html',
})
export class SubscriptionPlansComponent implements OnInit, OnDestroy {
  /** "Banks on this plan" window. */
  subsPlan: SubscriptionPlan | null = null;
  showSubs = false;
  openSubscribers(p: SubscriptionPlan) {
    this.subsPlan = p;
    this.showSubs = true;
    this.cdr.markForCheck();
  }

  private plansService = inject(SubscriptionPlansService);
  private promotionsService = inject(PromotionsService);
  private fb            = inject(FormBuilder);
  private msg           = inject(MessageService);
  private translate     = inject(TranslateService);
  readonly cdr          = inject(ChangeDetectorRef);
  private destroy$      = new Subject<void>();

  plans   = signal<(SubscriptionPlan & { isUpdating?: boolean })[]>([]);
  loading = signal(true);
  saving  = signal(false);
  isToggling = signal(false);

  showDialog = false;
  editing: SubscriptionPlan | null = null;

  showToggleConfirm = false;
  pendingToggle: (SubscriptionPlan & { isUpdating?: boolean }) | null = null;

  public readonly billingModels: BillingModel[] = ['TIERED', 'PAY_AS_YOU_GO', 'CUSTOM'];

  public billingModelLabel(model: BillingModel | null | undefined): string {
    switch (model) {
      case 'PAY_AS_YOU_GO': return this.translate.instant('SUBSCRIPTION_PLANS.MODEL.PAYG');
      case 'CUSTOM': return this.translate.instant('SUBSCRIPTION_PLANS.MODEL.CUSTOM');
      default: return this.translate.instant('SUBSCRIPTION_PLANS.MODEL.TIERED');
    }
  }

  public billingModelHint(model: BillingModel | null | undefined): string {
    switch (model) {
      case 'PAY_AS_YOU_GO': return this.translate.instant('SUBSCRIPTION_PLANS.MODEL.PAYG_HINT');
      case 'CUSTOM': return this.translate.instant('SUBSCRIPTION_PLANS.MODEL.CUSTOM_HINT');
      default: return this.translate.instant('SUBSCRIPTION_PLANS.MODEL.TIERED_HINT');
    }
  }

  public basePriceLabel(model: BillingModel | null | undefined): string {
    switch (model) {
      case 'PAY_AS_YOU_GO': return 'SUBSCRIPTION_PLANS.FORM.PLATFORM_FEE';
      case 'CUSTOM': return 'SUBSCRIPTION_PLANS.FORM.NEGOTIATED_FEE';
      default: return 'SUBSCRIPTION_PLANS.FORM.BASE_PRICE';
    }
  }

  form = this.fb.group({
    name: ['', Validators.required],
    code: ['', [Validators.required, Validators.pattern(/^[A-Z0-9_]{2,50}$/)]],
    billingModel: ['TIERED' as BillingModel, Validators.required],
    description: [''],
    basePriceMonthly: [0, [Validators.required, Validators.min(0)]],
    includedBranches: [0, Validators.min(0)],
    includedUsers: [0, Validators.min(0)],
    includedConcurrentSessions: [0, Validators.min(0)],
    includedReadsPerMonth: [0, Validators.min(0)],
    includedWritesPerMonth: [0, Validators.min(0)],
    includedWorkflowActionsPerMonth: [0, Validators.min(0)],
    overagePricePerBranch: [0, Validators.min(0)],
    overagePricePerUser: [0, Validators.min(0)],
    overagePricePerRead: [0, Validators.min(0)],
    overagePricePerWrite: [0, Validators.min(0)],
    overagePricePerWorkflowAction: [0, Validators.min(0)],
    includedSmsPerMonth: [0, Validators.min(0)],
    includedWhatsappPerMonth: [0, Validators.min(0)],
    includedEmailsPerMonth: [0, Validators.min(0)],
    pricePerSms: [0, Validators.min(0)],
    pricePerWhatsapp: [0, Validators.min(0)],
    pricePerEmail: [0, Validators.min(0)],
    // Full price for that frequency; empty = monthly price x months.
    priceQuarterly: [null as number | null, Validators.min(0)],
    priceHalfYearly: [null as number | null, Validators.min(0)],
    priceAnnual: [null as number | null, Validators.min(0)],
    // Branches & users: most allowed (empty = no limit) and one-time fees.
    maxBranches: [null as number | null, Validators.min(1)],
    maxUsers: [null as number | null, Validators.min(1)],
    includedUsersPerBranch: [null as number | null, Validators.min(0)],
    maxUsersPerBranch: [null as number | null, Validators.min(1)],
    onboardingFee: [0, [Validators.required, Validators.min(0)]],
    branchSetupFee: [0, [Validators.required, Validators.min(0)]],
    sortOrder: [100, [Validators.min(0), Validators.max(10000)]],
  });

  /** Every feature a plan can include, and the ones this plan has ticked. */
  coreFeatures: PlanFeature[] = [];
  optionalFeatures: PlanFeature[] = [];
  chosenFeatures = new Set<string>();
  /** Editing: also give banks already on this plan its new features and prices. */
  applyTermsToSubscribers = false;

  toggleFeature(key: string, on: boolean) {
    if (on) this.chosenFeatures.add(key); else this.chosenFeatures.delete(key);
    this.cdr.detectChanges();
  }

  /** Features a plan card lists: its own list, or every optional one. */
  planFeatureKeys(p: SubscriptionPlan): string[] {
    return Array.isArray(p.features) ? p.features : this.optionalFeatures.map((f) => f.key);
  }

  featureLabel(key: string): string {
    return this.optionalFeatures.find((f) => f.key === key)?.labelKey ?? key;
  }

  /** "Monthly x months" shown as the hint when no frequency price is set. */
  monthlyTimes(months: number): number {
    return Math.round(Number(this.form.get('basePriceMonthly')?.value || 0) * months * 100) / 100;
  }

  /** The yearly total a card shows: its own yearly price, or monthly x 12. */
  yearly(p: SubscriptionPlan): number {
    return p.priceAnnual != null ? Number(p.priceAnnual) : Number(p.basePriceMonthly) * 12;
  }

  ngOnInit() {
    this.load();
    this.loadPromotions();
    this.plansService.getFeatures().pipe(takeUntil(this.destroy$)).subscribe({
      next: (f) => { this.coreFeatures = f.core; this.optionalFeatures = f.optional; this.cdr.detectChanges(); },
    });
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  load() {
    this.loading.set(true);
    this.plansService.getAll(false)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading.set(false); this.cdr.detectChanges(); }))
      .subscribe({ next: (data) => this.plans.set(data) });
  }

  // Active promotions, fetched once for the estimator below — mirrors
  // PromotionsService.resolveForSubscribe()'s auto-apply resolution
  // client-side so the estimate reflects whatever discount would ACTUALLY
  // apply today, not a hardcoded cycle percentage.
  public activePromotions: Promotion[] = [];
  loadPromotions() {
    this.promotionsService.getAll(true)
      .pipe(takeUntil(this.destroy$))
      .subscribe({ next: (data) => { this.activePromotions = data; this.cdr.detectChanges(); } });
  }

  /** Editing a plan: also give banks already on it the new message terms. */
  public applyMessagesToSubscribers = false;

  openDialog(p?: SubscriptionPlan) {
    this.editing = p ?? null;
    this.applyMessagesToSubscribers = false;
    this.applyTermsToSubscribers = false;
    this.chosenFeatures = new Set(p ? this.planFeatureKeys(p) : this.optionalFeatures.map((f) => f.key));
    this.form.reset({
      priceQuarterly: null, priceHalfYearly: null, priceAnnual: null, sortOrder: 100,
      maxBranches: null, maxUsers: null, onboardingFee: 0, branchSetupFee: 0, includedUsersPerBranch: null, maxUsersPerBranch: null,
      billingModel: 'TIERED', basePriceMonthly: 0, includedBranches: 0, includedUsers: 0, includedConcurrentSessions: 0,
      includedReadsPerMonth: 0, includedWritesPerMonth: 0, includedWorkflowActionsPerMonth: 0,
      overagePricePerBranch: 0, overagePricePerUser: 0, overagePricePerRead: 0, overagePricePerWrite: 0, overagePricePerWorkflowAction: 0,
      includedSmsPerMonth: 0, includedWhatsappPerMonth: 0, includedEmailsPerMonth: 0, pricePerSms: 0, pricePerWhatsapp: 0, pricePerEmail: 0,
    });
    if (p) this.form.patchValue(p);
    this.showDialog = true;
    this.cdr.detectChanges();
  }

  save() {
    if (this.form.invalid) { this.form.markAllAsTouched(); this.cdr.detectChanges(); scrollToFirstInvalidField(document.body); return; }
    this.saving.set(true);
    const raw = this.form.getRawValue() as any;
    // An empty frequency price means "monthly x months" (null), never ₹0.
    for (const k of ['priceQuarterly', 'priceHalfYearly', 'priceAnnual', 'maxBranches', 'maxUsers', 'includedUsersPerBranch', 'maxUsersPerBranch']) {
      if (raw[k] === '' || raw[k] === undefined) raw[k] = null;
    }
    const val = { ...raw, features: this.optionalFeatures.map((f) => f.key).filter((k) => this.chosenFeatures.has(k)) };
    const { code, ...updateVal } = val as any;
    const obs = this.editing
      ? this.plansService.update(this.editing.id, {
          ...updateVal,
          ...(this.applyMessagesToSubscribers ? { applyMessagePricesToSubscribers: true } : {}),
          ...(this.applyTermsToSubscribers ? { applyTermsToSubscribers: true } : {}),
        } as any)
      : this.plansService.create({ ...val, code: (val.code || '').toUpperCase() } as any);

    obs.pipe(takeUntil(this.destroy$), finalize(() => { this.saving.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: (res: any) => {
          const detail = this.editing && this.applyTermsToSubscribers
            ? this.translate.instant('SUBSCRIPTION_PLANS.SAVED_TERMS', { count: res?.banksScheduled ?? 0 })
            : this.editing && this.applyMessagesToSubscribers
            ? this.translate.instant('SUBSCRIPTION_PLANS.SAVED_APPLIED', { count: res?.banksUpdated ?? 0 })
            : this.translate.instant('SUBSCRIPTION_PLANS.SAVED');
          this.msg.add({ severity: 'success', summary: this.translate.instant('COMMON.SUCCESS'), detail });
          this.showDialog = false;
          this.load();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: m || this.translate.instant('SUBSCRIPTION_PLANS.SAVE_FAILED') });
        },
      });
  }

  toggleActive(p: SubscriptionPlan) {
    this.pendingToggle = p;
    this.showToggleConfirm = true;
    this.cdr.detectChanges();
  }

  confirmToggleActive() {
    const p = this.pendingToggle;
    if (!p) return;
    p.isUpdating = true;
    this.isToggling.set(true);
    this.cdr.detectChanges();
    this.plansService.setActive(p.id, !p.isActive)
      .pipe(takeUntil(this.destroy$), finalize(() => {
        p.isUpdating = false;
        this.isToggling.set(false);
        this.showToggleConfirm = false;
        this.pendingToggle = null;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: () => {
          this.msg.add({ severity: 'success', summary: this.translate.instant('COMMON.SUCCESS'), detail: this.translate.instant('SUBSCRIPTION_PLANS.STATUS_UPDATED') });
          this.load();
        },
        error: (err) => this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err.error?.message || this.translate.instant('COMMON.TOASTS.OPERATION_FAILED') }),
      });
  }

  isInvalid(f: string) { const c = this.form.get(f); return !!(c?.invalid && (c.dirty || c.touched)); }

  errorMsg(f: string, label: string) { return getFieldErrorMessage(this.form.get(f), label, this.translate); }

  // ---- Plan Comparison / Estimator simulator ------------------------
  // Lets a Platform Owner (or whoever's pitching a plan to a prospective
  // tenant at onboarding) punch in a hypothetical monthly usage profile
  // and see every active plan's cost side-by-side. Mirrors
  // BankSubscriptionService.calculateCharge() on the backend exactly (same
  // cycle-discount-on-base-only, same overage-projected-across-cycle-
  // months logic) so the estimate here never drifts from what a bank
  // would actually be billed once subscribed — this is a client-side
  // preview, not a separate pricing engine.
  public simBranches = 5;
  public simUsers = 50;
  public simReads = 100000;
  public simWrites = 10000;
  public simWorkflow = 1000;
  public simCycle: BillingCycle = 'MONTHLY';
  public get simCycleOptions(): SearchSelectOption[] {
    return enumSelectOptions(this.translate, 'SUBSCRIPTION_PLANS.ESTIMATOR', ['MONTHLY', 'QUARTERLY', 'ANNUAL'], (v) => `CYCLE_${v}`);
  }

  private readonly CYCLE_MONTHS: Record<BillingCycle, number> = { MONTHLY: 1, QUARTERLY: 3, HALF_YEARLY: 6, ANNUAL: 12 };

  public activePlansForEstimate(): SubscriptionPlan[] {
    return this.plans().filter((p) => p.isActive);
  }

  /** Best active AUTO_APPLY promotion for a cycle, by resulting discount
   * amount against `cycleBase` — mirrors PromotionsService.resolveForSubscribe()
   * on the backend exactly (same eligibility rules: active, date-window
   * valid, cycle-eligible), so this estimator never overstates what a bank
   * would actually get applied automatically at subscribe time. */
  public bestPromotionFor(cycle: BillingCycle, cycleBase: number): Promotion | null {
    const now = new Date();
    const eligible = this.activePromotions.filter((p) =>
      p.isActive && p.autoApply &&
      (!p.validFrom || new Date(p.validFrom) <= now) &&
      (!p.validUntil || new Date(p.validUntil) >= now) &&
      (!p.applicableBillingCycles || p.applicableBillingCycles.includes(cycle)),
    );
    if (!eligible.length) return null;
    const amountFor = (p: Promotion) => p.discountType === 'PERCENTAGE' ? cycleBase * (Number(p.discountValue) / 100) : Number(p.discountValue);
    return eligible.reduce((best, p) => (amountFor(p) > amountFor(best) ? p : best), eligible[0]);
  }

  public estimateFor(p: SubscriptionPlan): { base: number; overage: number; total: number; perMonth: number; promotion: Promotion | null; discountAmount: number } {
    const months = this.CYCLE_MONTHS[this.simCycle];
    const cycleBaseBeforeDiscount = Number(p.basePriceMonthly) * months;
    const promotion = this.bestPromotionFor(this.simCycle, cycleBaseBeforeDiscount);
    const discountAmount = promotion
      ? Math.min(promotion.discountType === 'PERCENTAGE' ? cycleBaseBeforeDiscount * (Number(promotion.discountValue) / 100) : Number(promotion.discountValue), cycleBaseBeforeDiscount)
      : 0;
    const base = cycleBaseBeforeDiscount - discountAmount;

    const overageFor = (used: number, included: number, unitPrice: number) =>
      Math.max(0, used - included) * Number(unitPrice);

    const branchUserOverage =
      overageFor(this.simBranches, p.includedBranches, p.overagePricePerBranch) +
      overageFor(this.simUsers, p.includedUsers, p.overagePricePerUser);

    const monthlyUsageOverage =
      overageFor(this.simReads, p.includedReadsPerMonth, p.overagePricePerRead) +
      overageFor(this.simWrites, p.includedWritesPerMonth, p.overagePricePerWrite) +
      overageFor(this.simWorkflow, p.includedWorkflowActionsPerMonth, p.overagePricePerWorkflowAction);
    const projectedUsageOverage = monthlyUsageOverage * months;

    const totalOverage = branchUserOverage + projectedUsageOverage;
    const total = base + totalOverage;

    return {
      base: Math.round(base * 100) / 100,
      overage: Math.round(totalOverage * 100) / 100,
      total: Math.round(total * 100) / 100,
      perMonth: Math.round((total / months) * 100) / 100,
      promotion,
      discountAmount: Math.round(discountAmount * 100) / 100,
    };
  }

  public cheapestPlanId(): string | null {
    const active = this.activePlansForEstimate();
    if (!active.length) return null;
    return active.reduce((best, p) => (this.estimateFor(p).total < this.estimateFor(best).total ? p : best), active[0]).id;
  }
}
