import { BranchPlansOverviewComponent } from '../../../../../../shared/components/billing/branch-plans-overview/branch-plans-overview.component';
import { PayByTermsComponent } from '../../../../../../shared/components/billing/pay-by-terms/pay-by-terms.component';
import { PayOnlineComponent } from '../../../../../../shared/components/billing/pay-online/pay-online.component';
import { PlanOverviewComponent } from '../../../../../../shared/components/billing/plan-overview/plan-overview.component';
import { BillSummaryCardComponent } from '../../../../../../shared/components/ui/bill-summary-card/bill-summary-card.component';
import { Component, Input, OnChanges, OnInit, OnDestroy, SimpleChanges, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime, distinctUntilChanged } from 'rxjs/operators';

import { AuthService } from '../../../../../auth/auth.service';
import { ButtonComponent } from '../../../../../../shared/components/ui/button/button.component';
import { ConfirmModalComponent } from '../../../../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { SubscriptionPlansService } from '../../../../../../shared/services/subscription-plans.service';
import { PromotionsService } from '../../../../../../shared/services/promotions.service';
import { BankSubscriptionDetail, SubscriptionPlan, BillingCycle, UsageBreakdownRow, BranchUsageRow, BillingProgress, UsageTrendPoint, Promotion, SubscriptionPayment, SubscriptionPaymentType } from '../../../../../../shared/models/bank.model';
import { BILLING_CYCLE_OPTIONS } from '../../../../../../shared/constants/billing-cycle-options.constant';
import { AuditTrailComponent } from '../../../../../../shared/components/ui/audit-trail/audit-trail.component';
import { UsageTrendChartComponent } from '../../../../../../shared/components/charts/usage-trend-chart/usage-trend-chart.component';
import { formatCurrencyExact } from '../../../../../../shared/utils/format.util';
import { SubscriptionBillsComponent } from '../../../../../../shared/components/ui/subscription-bills/subscription-bills.component';

/**
 * BANK SUBSCRIPTION (BILLING) TAB
 *
 * Read-only for everyone with `banks.read` — shows the current plan
 * (looked up from the platform's DB-driven subscription_plans catalog,
 * not a fixed enum), live usage against that plan's included caps across
 * Branches/Users/Reads/Writes/Workflow-Actions (see ApiCallTier — every
 * feature in the app, not just a hand-picked few, contributes to one of
 * these 3 call tiers), the resulting estimated charge for the current
 * billing cycle, a full "usage by feature" transparency breakdown, and
 * (bank/platform staff only) a "usage by branch" drill-down. The "Change
 * Plan" action is only ever rendered for a platform-scoped viewer (hierarchyLevel
 * L1 — see isPlatformScoped()) — mirrors the backend's isPlatformUser()
 * guard on PATCH .../subscription (BanksController.updateSubscription()),
 * which is itself a level check, not a role-name check.
 * A tenant's own Bank Admin/Branch Manager can see everything but can
 * never change the plan themselves; that's a platform/billing decision,
 * not a self-service tenant setting.
 */
@Component({
  selector: 'app-bank-subscription',
  standalone: true,
  imports: [BranchPlansOverviewComponent, PayByTermsComponent, PayOnlineComponent, CommonModule, FormsModule, TranslateModule, ButtonComponent, ConfirmModalComponent, UsageTrendChartComponent, AuditTrailComponent, SubscriptionBillsComponent, BillSummaryCardComponent, PlanOverviewComponent],
  templateUrl: './bank-subscription.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BankSubscriptionComponent implements OnChanges, OnInit, OnDestroy {
  @Input() bank: any;

  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  private messageService = inject(MessageService);
  private translate = inject(TranslateService);
  private plansService = inject(SubscriptionPlansService);
  private promotionsService = inject(PromotionsService);
  public authService = inject(AuthService);

  private destroy$ = new Subject<void>();

  public isLoading = false;
  public detail: BankSubscriptionDetail | null = null;

  // A branch-scoped user (Branch Manager/Staff) can see their OWN branch's
  // breakdown but never the bank-wide per-branch drill-down — matches the
  // backend's guard on GET .../usage-by-branch exactly (see
  // BanksController.getUsageByBranch()).
  public get isBranchScoped(): boolean {
    return !!this.authService.getUserProfile()?.branchId;
  }

  /** Platform scope (hierarchyLevel L1) rather than a hardcoded role-name
   * check — mirrors the backend's TenantScope.isPlatformUser(). */
  /** The bank's own user, at head office or in a branch (not the platform): may pay online. */
  public isBankOwnUser(): boolean {
    const u = this.authService.getUserProfile();
    return !!u && !this.isPlatformScoped() && u.bankId === this.bank?.id;
  }

  /** After an online payment: refresh everything money-related on the tab. */
  public onPaidOnline() {
    this.paymentOffset = 0;
    this.fetchPayments();
    this.fetchSubscription();
    this.fetchPaymentStatus();
    this.billsKey++;
  }

  public isPlatformScoped(): boolean {
    return this.authService.getUserProfile()?.hierarchyLevel === 'L1';
  }

  /** The bank's own admin, or the platform team, may change the plan. */
  public get canChangePlan(): boolean {
    if (this.isPlatformScoped()) return true;
    const u = this.authService.getUserProfile();
    return !!u && !u.branchId && u.bankId === this.bank?.id && this.authService.hasPermission('banks', 'update');
  }

  /** After a plan change: the plan, the bill card and the bills list. */
  public onPlanChanged() {
    this.fetchSubscription();
    this.fetchPaymentStatus();
    this.billsKey++;
    this.cdr.detectChanges();
  }

  public isLoadingBreakdown = false;
  public usageBreakdown: UsageBreakdownRow[] = [];
  public isLoadingByBranch = false;
  public usageByBranch: BranchUsageRow[] = [];

  // "How much have we accrued this cycle vs. what will it likely cost by
  // cycle-end" — see BankSubscriptionService.getBillingProgress() on the
  // backend. Bank-wide (billing is a bank-level construct), shown to
  // branch-scoped viewers too for context, same as the current-plan card.
  public isLoadingProgress = false;
  public billingProgress: BillingProgress | null = null;
  public readonly formatCurrency = formatCurrencyExact;

  // Daily Read/Write/Workflow call-volume trend — force-scoped to the
  // caller's own branch server-side exactly like usage-breakdown, so a
  // Branch Manager's chart is automatically their own branch's trend with
  // no extra handling needed here.
  public isLoadingTrend = false;
  public usageTrend: UsageTrendPoint[] = [];
  public readonly trendPeriods: { days: number; label: string }[] = [
    { days: 7, label: '7D' },
    { days: 30, label: '30D' },
    { days: 90, label: '90D' },
  ];
  public trendDays = 30;

  // Loaded lazily, only when the Change Plan modal is actually opened —
  // no need to fetch the whole catalog just to render the read-only view.
  public availablePlans: SubscriptionPlan[] = [];
  public isLoadingPlans = false;

  // No hardcoded "(5% off)"-style suffixes — discounts are promotion-driven
  // now (see autoApplyPromoForSelectedCycle() below for the live preview
  // of whatever actually applies today, which can change independently of
  // this static cycle list).
  public readonly billingCycles = BILLING_CYCLE_OPTIONS;

  public showChangePlanModal = false;
  public selectedPlanId: string | null = null;
  public selectedBillingCycle: BillingCycle = 'MONTHLY';
  public isChangingPlan = false;

  // --- Payment/deposit ledger (SubscriptionPaymentEntity on the backend)
  // — a manual "platform staff confirms money was received" record, since
  // this app has no live payment-gateway integration. The INITIAL_DEPOSIT
  // gate is what BanksService.getDeployChecklist()'s SUBSCRIPTION_DEPOSIT
  // item enforces before a bank can deploy. ---
  public isLoadingPayments = false;
  public paymentHistory: SubscriptionPayment[] = [];
  public paymentSearchQuery = '';
  public paymentLimit = 10;
  public paymentOffset = 0;
  public paymentTotal = 0;
  private paymentSearchSubject = new Subject<string>();

  public showRecordPaymentModal = false;
  /** Bumped after a payment so the bills list reloads. */
  public billsKey = 0;
  readonly money = formatCurrencyExact;
  public recordPaymentType: SubscriptionPaymentType = 'INITIAL_DEPOSIT';
  public recordPaymentAmount: number | null = null;
  public recordPaymentDate: string = new Date().toISOString().slice(0, 10);
  public recordPaymentReference = '';
  public recordPaymentMethod = 'UPI';
  readonly paymentMethods = ['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'OTHER'];
  public recordPaymentNotes = '';
  public isRecordingPayment = false;
  public readonly today = new Date().toISOString().slice(0, 10);

  public get depositCollected(): boolean {
    return !!this.detail?.subscription.initialDepositCollectedAt;
  }

  // --- Branch billing mode (opt-in) — whether this bank's branches must
  // each carry their own subscription. Platform-only, changed via
  // BanksController.setBranchBillingMode(). Never retroactive — switching
  // never touches branches that already exist, see BanksService.
  // setBranchBillingMode()'s doc comment on the backend. ---
  public showBillingModeModal = false;
  public pendingBillingMode: 'BANK_ONLY' | 'BANK_AND_BRANCH' = 'BANK_ONLY';
  public isSettingBillingMode = false;

  public openBillingModeModal() {
    this.pendingBillingMode = this.bank?.branchBillingMode === 'BANK_AND_BRANCH' ? 'BANK_ONLY' : 'BANK_AND_BRANCH';
    this.showBillingModeModal = true;
  }

  public cancelBillingMode() {
    this.showBillingModeModal = false;
  }

  public confirmSetBillingMode() {
    if (!this.bank?.id) return;
    this.isSettingBillingMode = true;
    this.http.patch<any>(`/banks/${this.bank.id}/branch-billing-mode`, { mode: this.pendingBillingMode })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isSettingBillingMode = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => {
          this.messageService.add({ severity: 'success', summary: this.translate.instant('COMMON.SUCCESS'), detail: res.message || this.translate.instant('BANK_DETAIL.SUBSCRIPTION.BILLING_MODE_CHANGED') });
          this.showBillingModeModal = false;
          this.bank.branchBillingMode = this.pendingBillingMode;
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('BANK_DETAIL.SUBSCRIPTION.BILLING_MODE_CHANGE_FAILED') }),
      });
  }

  ngOnInit() {
    this.paymentSearchSubject
      .pipe(takeUntil(this.destroy$), debounceTime(400), distinctUntilChanged())
      .subscribe((query) => {
        this.paymentSearchQuery = query;
        this.paymentOffset = 0;
        this.fetchPayments();
      });
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['bank'] && this.bank?.id) {
      this.fetchSubscription();
      this.fetchUsageBreakdown();
      this.fetchBillingProgress();
      this.fetchUsageTrend();
      // Reset paging/search — switching banks means a completely different
      // payment ledger, not a continuation of wherever the last bank's
      // table was scrolled to.
      this.paymentOffset = 0;
      this.paymentSearchQuery = '';
      this.fetchPayments();
      // GET /promotions is platform-only on the backend (see
      // PromotionsController.assertPlatform()) — a Bank Admin/Branch
      // Manager 403s on it, so the mismatch hint below can only ever work
      // for a platform-scoped viewer anyway (matches that it's also the only
      // viewer who can act on it via Change Plan).
      if (this.isPlatformScoped()) this.fetchActivePromotions();
      if (!this.isBranchScoped) this.fetchUsageByBranch();
    }
  }

  // Fetched passively (not just when the Change Plan modal opens) so the
  // read-only "your applied promotion vs. what would apply today" hint
  // below can render as soon as the tab loads — see
  // recommendedPromoMismatch().
  public activePromotions: Promotion[] = [];
  public fetchActivePromotions() {
    this.promotionsService.getAll(true)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (data) => { this.activePromotions = data; this.cdr.markForCheck(); },
        error: () => { this.activePromotions = []; },
      });
  }

  /** Best active AUTO_APPLY promotion for a given cycle right now — shared
   * logic between the passive mismatch hint and the Change Plan modal's
   * live preview (autoApplyPromoForSelectedCycle()). Mirrors
   * PromotionsService.resolveForSubscribe()'s eligibility rules exactly. */
  private bestAutoApplyPromoFor(cycle: BillingCycle): Promotion | null {
    const now = new Date();
    const eligible = this.activePromotions.filter((p) =>
      p.isActive && p.autoApply &&
      (!p.validFrom || new Date(p.validFrom) <= now) &&
      (!p.validUntil || new Date(p.validUntil) >= now) &&
      (!p.applicableBillingCycles || p.applicableBillingCycles.includes(cycle)),
    );
    return eligible[0] ?? null;
  }

  /** Surfaces when the promotion actually snapshotted onto this
   * subscription (possibly a code-gated one-off, possibly expired since)
   * differs from whatever would be auto-applied if the plan were
   * re-subscribed today — e.g. the applied promo's validity window has
   * lapsed, or a better standing incentive has since started. Platform-scoped
   * only: GET /promotions 403s for anyone else (see fetchActivePromotions()),
   * so activePromotions is deliberately never populated for a Bank Admin/
   * Branch Manager viewer — showing this hint to them without real data
   * behind it would be misleading, not just under-featured. */
  public recommendedPromoMismatch(): { recommended: Promotion | null; hasMismatch: boolean } | null {
    if (!this.detail || !this.isPlatformScoped()) return null;
    const cycle = this.detail.subscription.billingCycle;
    const appliedCode = this.detail.subscription.promotionCode;
    const recommended = this.bestAutoApplyPromoFor(cycle);
    const hasMismatch = (recommended?.code ?? null) !== appliedCode;
    if (!hasMismatch) return null;
    return { recommended, hasMismatch };
  }

  /** What is owed and by when (GET …/subscription/payment-status). */
  public paymentStatus: any = null;
  public fetchPaymentStatus() {
    this.http.get<any>(`/banks/${this.bank.id}/subscription/payment-status`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res) => { this.paymentStatus = res.data ?? null; this.cdr.markForCheck(); },
        error: () => { this.paymentStatus = null; this.cdr.markForCheck(); },
      });
  }
  /** Cycle code → the words on the page (Monthly, Every 3 months, …). */
  public cycleKey(c: string | undefined): string {
    return 'BANK_DETAIL.SUBSCRIPTION.BILL.CYCLE.' + (c || 'MONTHLY');
  }

  public fetchSubscription() {
    this.fetchPaymentStatus();
    this.isLoading = true;
    this.http.get<any>(`/banks/${this.bank.id}/subscription`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoading = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => { this.detail = res.data ?? res; },
        error: (err) => {
          // A bank that predates this feature (or was created via the raw
          // /banks create path, which never provisions a subscription row)
          // legitimately has none yet — that's a quiet empty state, not an
          // error toast.
          this.detail = null;
          if (err?.status !== 404) {
            this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('BANK_DETAIL.SUBSCRIPTION.LOAD_FAILED') });
          }
        },
      });
  }

  public fetchUsageBreakdown() {
    this.isLoadingBreakdown = true;
    this.http.get<any>(`/banks/${this.bank.id}/subscription/usage-breakdown`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingBreakdown = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => { this.usageBreakdown = res.data ?? []; },
        error: () => { this.usageBreakdown = []; },
      });
  }

  public fetchUsageByBranch() {
    this.isLoadingByBranch = true;
    this.http.get<any>(`/banks/${this.bank.id}/subscription/usage-by-branch`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingByBranch = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => { this.usageByBranch = res.data ?? []; },
        error: () => { this.usageByBranch = []; },
      });
  }

  public fetchBillingProgress() {
    this.isLoadingProgress = true;
    this.http.get<any>(`/banks/${this.bank.id}/subscription/billing-progress`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingProgress = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => { this.billingProgress = res.data ?? null; },
        error: () => { this.billingProgress = null; },
      });
  }

  public fetchUsageTrend() {
    this.isLoadingTrend = true;
    this.http.get<any>(`/banks/${this.bank.id}/subscription/usage-trend?days=${this.trendDays}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingTrend = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => { this.usageTrend = res.data ?? []; },
        error: () => { this.usageTrend = []; },
      });
  }

  public setTrendDays(days: number) {
    if (this.trendDays === days) return;
    this.trendDays = days;
    this.fetchUsageTrend();
  }

  public usagePct(used: number, included: number): number {
    if (!included) return 0;
    return Math.min(100, Math.round((used / included) * 100));
  }

  /** Widths for the per-branch stacked bar (reads/writes/workflow as a
   * proportion of that branch's own total, not the bank-wide total) —
   * purely visual, so a branch with few calls still gets a readable bar. */
  public branchSharePct(row: BranchUsageRow, field: 'reads' | 'writes' | 'workflowActions'): number {
    if (!row.total) return 0;
    return Math.round((row[field] / row.total) * 100);
  }

  public maxBranchTotal(): number {
    return Math.max(1, ...this.usageByBranch.map((r) => r.total));
  }

  // Promo code entry in the Change Plan modal — left blank, the best
  // active AUTO_APPLY promotion for the chosen cycle applies automatically
  // (see autoApplyPromoForSelectedCycle() below for the live preview).
  public promoCodeInput = '';

  public openChangePlanModal() {
    this.selectedPlanId = this.detail?.subscription.planId ?? null;
    this.selectedBillingCycle = this.detail?.subscription.billingCycle ?? 'MONTHLY';
    this.promoCodeInput = '';
    this.showChangePlanModal = true;
    this.cdr.markForCheck();

    // Active plans only — a retired plan shouldn't be offered here even
    // though it stays fully valid for whoever's already on it.
    this.isLoadingPlans = true;
    this.plansService.getAll(true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingPlans = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (plans) => {
          this.availablePlans = plans;
          if (!this.selectedPlanId && plans.length) this.selectedPlanId = plans[0].id;
        },
        error: () => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: this.translate.instant('BANK_DETAIL.SUBSCRIPTION.PLANS_LOAD_FAILED') }),
      });

    // Re-fetch in case a promotion's validity/active state changed since
    // the tab first loaded.
    this.fetchActivePromotions();
  }

  /** Live preview of which promotion (if any) will apply automatically for
   * the currently-selected billing cycle if the promo code field is left
   * blank — mirrors PromotionsService.resolveForSubscribe()'s auto-apply
   * eligibility rules on the backend. */
  public autoApplyPromoForSelectedCycle(): Promotion | null {
    if (this.promoCodeInput.trim()) return null; // an explicit code overrides auto-selection
    return this.bestAutoApplyPromoFor(this.selectedBillingCycle);
  }

  public cancelChangePlan() {
    this.showChangePlanModal = false;
    this.selectedPlanId = null;
  }

  public confirmChangePlan() {
    if (!this.selectedPlanId || !this.bank?.id) return;
    this.isChangingPlan = true;
    const promoCode = this.promoCodeInput.trim() || undefined;
    this.http.patch<any>(`/banks/${this.bank.id}/subscription`, { planId: this.selectedPlanId, billingCycle: this.selectedBillingCycle, promoCode })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isChangingPlan = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => {
          this.messageService.add({ severity: 'success', summary: this.translate.instant('COMMON.SUCCESS'), detail: res.message || this.translate.instant('BANK_DETAIL.SUBSCRIPTION.PLAN_CHANGED') });
          this.showChangePlanModal = false;
          this.fetchSubscription();
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('BANK_DETAIL.SUBSCRIPTION.PLAN_CHANGE_FAILED') }),
      });
  }

  public fetchPayments() {
    this.isLoadingPayments = true;
    let params = `limit=${this.paymentLimit}&offset=${this.paymentOffset}`;
    if (this.paymentSearchQuery.trim()) params += `&search=${encodeURIComponent(this.paymentSearchQuery.trim())}`;
    this.http.get<any>(`/banks/${this.bank.id}/subscription/payments?${params}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingPayments = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => { this.paymentHistory = res.data ?? []; this.paymentTotal = res.meta?.total ?? this.paymentHistory.length; },
        error: () => { this.paymentHistory = []; this.paymentTotal = 0; },
      });
  }

  public onPaymentSearch(event: Event) {
    this.paymentSearchSubject.next((event.target as HTMLInputElement).value);
  }

  public get paymentTotalPages(): number {
    return Math.max(1, Math.ceil(this.paymentTotal / this.paymentLimit));
  }

  public get paymentCurrentPage(): number {
    return Math.floor(this.paymentOffset / this.paymentLimit) + 1;
  }

  public prevPaymentsPage() {
    if (this.paymentOffset === 0) return;
    this.paymentOffset = Math.max(0, this.paymentOffset - this.paymentLimit);
    this.fetchPayments();
  }

  public nextPaymentsPage() {
    if (this.paymentOffset + this.paymentLimit >= this.paymentTotal) return;
    this.paymentOffset += this.paymentLimit;
    this.fetchPayments();
  }

  public openRecordPaymentModal() {
    // Default to whichever payment type is actually still needed — once
    // the deposit is collected, defaulting back to INITIAL_DEPOSIT every
    // time would just invite a mis-click; RECURRING is the far more common
    // action from that point on.
    this.recordPaymentType = this.depositCollected ? 'RECURRING' : 'INITIAL_DEPOSIT';
    this.recordPaymentAmount = null;
    this.recordPaymentDate = new Date().toISOString().slice(0, 10);
    this.recordPaymentReference = '';
    this.recordPaymentMethod = 'UPI';
    this.recordPaymentNotes = '';
    this.showRecordPaymentModal = true;
  }

  public cancelRecordPayment() {
    this.showRecordPaymentModal = false;
  }

  public confirmRecordPayment() {
    if (!this.recordPaymentAmount || this.recordPaymentAmount <= 0 || !this.bank?.id) return;
    this.isRecordingPayment = true;
    this.http.post<any>(`/banks/${this.bank.id}/subscription/payments`, {
      paymentType: this.recordPaymentType,
      amount: this.recordPaymentAmount,
      // The date picker only captures a date, not a time-of-day, so it
      // can't tell us the real moment a same-day payment was received. Left
      // on today's default (the common case — recording a payment as it
      // happens), send nothing and let the backend default to `new Date()`
      // (the actual current timestamp). Only when explicitly backdated (a
      // payment received a few days ago, logged today) do we send a
      // synthetic midnight timestamp for that date — see
      // SubscriptionPaymentEntity.paymentDate's own field comment.
      paymentDate: this.recordPaymentDate && this.recordPaymentDate !== this.today
        ? `${this.recordPaymentDate}T00:00:00`
        : undefined,
      referenceNumber: this.recordPaymentReference.trim() || undefined,
      method: this.recordPaymentMethod,
      notes: this.recordPaymentNotes.trim() || undefined,
    })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isRecordingPayment = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => {
          this.messageService.add({ severity: 'success', summary: this.translate.instant('COMMON.SUCCESS'), detail: res.message || this.translate.instant('BANK_DETAIL.SUBSCRIPTION.PAYMENT_RECORDED') });
          this.showRecordPaymentModal = false;
          // Newly-recorded payment sorts first (DESC by paymentDate) — jump
          // back to page 1 so it's actually visible, not left on whatever
          // page the table happened to be on.
          this.paymentOffset = 0;
          this.fetchPayments();
          this.fetchSubscription();
          // What the payment settled, in words the person recording it can check.
          const st = res?.settlement;
          if (st) {
            this.messageService.add({
              severity: st.outstanding > 0 ? 'warn' : 'info', life: 9000,
              summary: this.translate.instant('BILLS.SETTLED_TITLE'),
              detail: this.translate.instant(st.outstanding > 0 ? 'BILLS.SETTLED_OWING' : 'BILLS.SETTLED_CLEAR', {
                closed: st.advanced, outstanding: this.money(st.outstanding), credit: this.money(st.credit),
              }) + (st.reactivated ? ' ' + this.translate.instant('BILLS.REACTIVATED') : ''),
            });
          }
          this.billsKey++;
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('BANK_DETAIL.SUBSCRIPTION.PAYMENT_RECORD_FAILED') }),
      });
  }
}
