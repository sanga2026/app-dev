import { Component, Input, OnChanges, SimpleChanges, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { Subject } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';

import { AuthService } from '../../../../../auth/auth.service';
import { ButtonComponent } from '../../../../../../shared/components/ui/button/button.component';
import { ConfirmModalComponent } from '../../../../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { SubscriptionPlansService } from '../../../../../../shared/services/subscription-plans.service';
import { PromotionsService } from '../../../../../../shared/services/promotions.service';
import { BankSubscriptionDetail, SubscriptionPlan, BillingCycle, UsageBreakdownRow, BranchUsageRow, BillingProgress, UsageTrendPoint, Promotion } from '../../../../../../shared/models/bank.model';
import { BILLING_CYCLE_OPTIONS } from '../../../../../../shared/constants/billing-cycle-options.constant';
import { AuditTrailComponent } from '../../../../../../shared/components/ui/audit-trail/audit-trail.component';
import { UsageTrendChartComponent } from '../../../../../../shared/components/charts/usage-trend-chart/usage-trend-chart.component';
import { formatCurrencyExact } from '../../../../../../shared/utils/format.util';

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
  imports: [CommonModule, FormsModule, TranslateModule, ButtonComponent, ConfirmModalComponent, UsageTrendChartComponent, AuditTrailComponent],
  templateUrl: './bank-subscription.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BankSubscriptionComponent implements OnChanges {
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
  public isPlatformScoped(): boolean {
    return this.authService.getUserProfile()?.hierarchyLevel === 'L1';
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

  ngOnChanges(changes: SimpleChanges) {
    if (changes['bank'] && this.bank?.id) {
      this.fetchSubscription();
      this.fetchUsageBreakdown();
      this.fetchBillingProgress();
      this.fetchUsageTrend();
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

  public fetchSubscription() {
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
}
