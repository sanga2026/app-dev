import { SearchSelectComponent, SearchSelectOption } from '../../../../../../shared/components/ui/search-select/search-select.component';
import { PayOnlineComponent } from '../../../../../../shared/components/billing/pay-online/pay-online.component';
import { BillSummaryCardComponent } from '../../../../../../shared/components/ui/bill-summary-card/bill-summary-card.component';
import { Component, Input, Output, EventEmitter, OnChanges, OnInit, OnDestroy, SimpleChanges, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { SubscriptionBillsComponent } from '../../../../../../shared/components/ui/subscription-bills/subscription-bills.component';
import { formatCurrencyExact } from '../../../../../../shared/utils/format.util';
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
import { BranchSubscriptionDetail, PlanOption, BillingCycle, SubscriptionPayment, SubscriptionPaymentType, BankOffer } from '../../../../../../shared/models/bank.model';
import { BILLING_CYCLE_OPTIONS } from '../../../../../../shared/constants/billing-cycle-options.constant';
import { AuditTrailComponent } from '../../../../../../shared/components/ui/audit-trail/audit-trail.component';
import { PagerComponent } from '../../../../../../shared/components/ui/pager/pager.component';

/**
 * BRANCH SUBSCRIPTION (BILLING) TAB
 *
 * The branch-level counterpart to BankSubscriptionComponent — see
 * BranchSubscriptionEntity's class comment on the backend for why it's a
 * much smaller tab: no usage-breakdown/usage-by-branch/usage-trend/
 * billing-progress sections at all, since a branch has no usage-cap
 * metering of its own (that stays a bank-level aggregate concern).
 *
 * The branch's own Activation/readiness checklist does NOT live here —
 * it's owned by the parent BranchDetailComponent's persistent header,
 * mirroring exactly where BankDetailComponent puts the bank's own deploy
 * checklist (never inside a tab, always visible regardless of which tab is
 * selected). `isBankOnlyMode` below arrives as an @Input from that same
 * parent instead of being fetched again here.
 *
 * Read-only for everyone with `branches.read`. Plan changes, payment
 * recording, and activation are gated to bank-tier-or-platform (see
 * canManage()) — NOT platform-only like the bank-level tab's Change Plan,
 * since a branch's own Bank Admin is the natural financially-responsible
 * party for its branches (see BranchesController.assertBankTierOrPlatform()
 * on the backend, the exact guard this mirrors).
 */
@Component({
  selector: 'app-branch-subscription',
  standalone: true,
  imports: [PayOnlineComponent, CommonModule, FormsModule, TranslateModule, ButtonComponent, ConfirmModalComponent, AuditTrailComponent, SubscriptionBillsComponent, BillSummaryCardComponent, SearchSelectComponent, PagerComponent],
  templateUrl: './branch-subscription.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BranchSubscriptionComponent implements OnChanges, OnInit, OnDestroy {
  @Input() bankId!: string;
  /** Bumped after a payment so the bills list reloads. */
  public billsKey = 0;
  readonly money = formatCurrencyExact;
  @Input() branchId!: string;
  @Input() branch: any;
  @Input() currentLayout = 'standard';
  /** Whether the parent bank is in BANK_ONLY billing mode — resolved once
   * by BranchDetailComponent (which already fetches the deploy checklist
   * for its own header) and passed down, instead of this tab fetching the
   * checklist a second time just to read one field off it. */
  @Input() isBankOnlyMode = false;
  /** Fired after a payment is recorded — the branch's own SUBSCRIPTION_DEPOSIT
   * checklist item may have just flipped, and the checklist itself lives in
   * the parent BranchDetailComponent's header now. */
  @Output() checklistMayHaveChanged = new EventEmitter<void>();

  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  private messageService = inject(MessageService);
  private translate = inject(TranslateService);
  private plansService = inject(SubscriptionPlansService);
  private promotionsService = inject(PromotionsService);
  public authService = inject(AuthService);

  private destroy$ = new Subject<void>();

  public isLoading = false;
  public detail: BranchSubscriptionDetail | null = null;

  /** Bank-tier (Bank Admin) or platform — mirrors
   * BranchesController.assertBankTierOrPlatform() exactly. A branch's own
   * staff (L3+) can view everything on this tab but never act on it —
   * that's a bank/platform billing decision, not a branch self-service
   * setting. */
  public canManage(): boolean {
    const level = this.authService.getUserProfile()?.hierarchyLevel;
    return level === 'L1' || level === 'L2';
  }
  /** Platform team (no bank): the only ones who record cash/transfer payments. */
  public isPlatform(): boolean { return !this.authService.getUserProfile()?.bankId; }
  /** Head office of this bank, or anyone in this branch, can pay online. */
  public canPay(): boolean {
    const p: any = this.authService.getUserProfile();
    if (!this.authService.hasPermission('billing', 'pay')) return false;
    if (!p?.bankId || p.bankId !== this.bankId) return false;
    return !p.branchId || p.branchId === this.branchId;
  }
  /** Anyone with the "Change plan" permission who can reach this branch
   * (the platform, head office, or someone at this branch). */
  public canChangePlan(): boolean {
    const p: any = this.authService.getUserProfile();
    if (!this.authService.hasPermission('billing', 'changePlan')) return false;
    if (this.isPlatform() || this.canManage()) return true;
    return p?.branchId === this.branchId && p?.bankId === this.bankId;
  }
  public planSummary: any = null;
  public fetchPlanSummary() {
    this.http.get<any>(`${this.baseUrl}/plan-summary`).pipe(takeUntil(this.destroy$)).subscribe({
      next: (res) => { this.planSummary = res?.data ?? null; this.cdr.markForCheck(); },
      error: () => { this.planSummary = null; this.cdr.markForCheck(); },
    });
  }
  public onPaid() { this.billsKey++; this.fetchSubscription(); this.fetchPayments(); }
  public planPriceFor(p: PlanOption): number {
    return Number(p.prices?.find((x) => x.cycle === this.selectedBillingCycle)?.total ?? 0);
  }

  public readonly billingCycles = BILLING_CYCLE_OPTIONS;

  public showChangePlanModal = false;
  public selectedPlanId: string | null = null;
  public selectedBillingCycle: BillingCycle = 'MONTHLY';
  public isChangingPlan = false;
  public availablePlans: PlanOption[] = [];
  public isLoadingPlans = false;
  public promoCodeInput = '';

  // --- Offer on this branch's plan ---
  public showOfferModal = false;
  public showRemoveOfferModal = false;
  public offerCode = '';
  public offerReason = '';
  public offerSaving = false;
  public bankOffers: BankOffer[] = [];
  public offerOptions: SearchSelectOption[] = [];
  /** Head office, the branch's manager or the platform may add an offer; only the platform may replace one. */
  public canAddOffer(): boolean {
    if (!this.canChangePlan()) return false;
    return this.isPlatform() || !this.detail?.subscription?.promotionId;
  }
  public openOfferModal() {
    this.offerCode = ''; this.offerReason = ''; this.showOfferModal = true;
    this.promotionsService.forBank(this.bankId).pipe(takeUntil(this.destroy$)).subscribe({
      next: (o) => {
        const cycle = this.detail?.subscription?.billingCycle;
        this.bankOffers = o.filter((x) => !x.appliesOnItsOwn && (!x.applicableBillingCycles?.length || x.applicableBillingCycles.includes(cycle as any)));
        this.offerOptions = PromotionsService.searchOptions(this.bankOffers, this.translate);
        this.cdr.markForCheck();
      },
      error: () => { this.bankOffers = []; this.offerOptions = []; this.cdr.markForCheck(); },
    });
    this.cdr.markForCheck();
  }
  public get offerReady(): boolean {
    return !!this.offerCode.trim() && (!this.isPlatform() || this.offerReason.trim().length >= 5);
  }
  private warnOffer() {
    this.messageService.add({ severity: 'warn', summary: this.translate.instant('COMMON.ERROR'),
      detail: this.translate.instant(this.offerCode.trim() || this.showRemoveOfferModal ? 'BRANCH_OFFER.NEED_REASON' : 'BRANCH_OFFER.NEED_CODE') });
  }
  public confirmOffer() {
    if (!this.offerReady) { this.warnOffer(); return; }
    this.offerSaving = true;
    this.http.post<any>(`${this.baseUrl}/subscription/offer`, { code: this.offerCode.trim().toUpperCase(), reason: this.offerReason.trim() || undefined })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.offerSaving = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => {
          this.messageService.add({ severity: 'success', summary: this.translate.instant('COMMON.SUCCESS'), detail: res.message });
          this.showOfferModal = false; this.fetchSubscription();
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('BRANCH_OFFER.FAILED') }),
      });
  }
  public confirmRemoveOffer() {
    if (this.offerReason.trim().length < 5) { this.warnOffer(); return; }
    this.offerSaving = true;
    this.http.delete<any>(`${this.baseUrl}/subscription/offer`, { body: { reason: this.offerReason.trim() } })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.offerSaving = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => {
          this.messageService.add({ severity: 'success', summary: this.translate.instant('COMMON.SUCCESS'), detail: res.message });
          this.showRemoveOfferModal = false; this.fetchSubscription();
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('BRANCH_OFFER.FAILED') }),
      });
  }

  // --- Payment ledger — mirrors BankSubscriptionComponent's exactly. ---
  public isLoadingPayments = false;
  public paymentHistory: SubscriptionPayment[] = [];
  public paymentSearchQuery = '';
  public paymentLimit = 10;
  public paymentOffset = 0;
  public paymentTotal = 0;
  private paymentSearchSubject = new Subject<string>();

  public showRecordPaymentModal = false;
  public recordPaymentType: SubscriptionPaymentType = 'INITIAL_DEPOSIT';
  public recordPaymentAmount: number | null = null;
  public recordPaymentDate: string = new Date().toISOString().slice(0, 10);
  public recordPaymentReference = '';
  public recordPaymentNotes = '';
  public isRecordingPayment = false;
  public readonly today = new Date().toISOString().slice(0, 10);

  public get depositCollected(): boolean {
    return !!this.detail?.subscription.initialDepositCollectedAt;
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
    if ((changes['branchId'] || changes['bankId']) && this.bankId && this.branchId) {
      this.fetchSubscription();
      this.paymentOffset = 0;
      this.paymentSearchQuery = '';
      this.fetchPayments();
    }
  }

  private get baseUrl(): string {
    return `/banks/${this.bankId}/branches/${this.branchId}`;
  }

  /** The branch's current bill (GET …/subscription/payment-status). */
  public paymentStatus: any = null;
  public fetchPaymentStatus() {
    this.http.get<any>(`${this.baseUrl}/subscription/payment-status`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res) => { this.paymentStatus = res.data ?? null; this.cdr.markForCheck(); },
        error: () => { this.paymentStatus = null; this.cdr.markForCheck(); },
      });
  }

  public fetchSubscription() {
    this.fetchPaymentStatus();
    this.fetchPlanSummary();
    this.isLoading = true;
    this.http.get<any>(`${this.baseUrl}/subscription`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoading = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => { this.detail = res.data ?? res; },
        error: (err) => {
          this.detail = null;
          if (err?.status !== 404) {
            this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('BRANCH_DETAIL.SUBSCRIPTION.LOAD_FAILED') });
          }
        },
      });
  }

  /** When a plan change starts: at the end of the period (default — the
   *  period already running stays on the plan it started on) or now. */
  public changeWhen: 'RENEWAL' | 'NOW' = 'RENEWAL';
  /** The plan change waiting for the end of the period, if any. */
  public get pending(): any { return (this.detail as any)?.pending ?? null; }
  /** What the branch owes right now (bills raised and not paid). */
  public get amountDue(): number { return Number(this.paymentStatus?.outstanding ?? 0); }
  public isCancellingPending = false;
  public showCancelPending = false;

  public cancelPending() {
    this.isCancellingPending = true;
    this.http.delete<any>(`${this.baseUrl}/subscription/pending`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isCancellingPending = false; this.showCancelPending = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => {
          this.messageService.add({ severity: 'success', summary: this.translate.instant('COMMON.SUCCESS'), detail: res.message });
          this.fetchSubscription();
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('BANK_DETAIL.SUBSCRIPTION.PLAN_CHANGE_FAILED') }),
      });
  }

  public goPaymentsPage(p: number) {
    this.paymentOffset = (p - 1) * this.paymentLimit;
    this.fetchPayments();
  }

  public openChangePlanModal() {
    this.changeWhen = 'RENEWAL';
    this.selectedPlanId = this.detail?.subscription.planId ?? null;
    this.selectedBillingCycle = this.detail?.subscription.billingCycle ?? 'MONTHLY';
    this.promoCodeInput = '';
    this.showChangePlanModal = true;
    this.cdr.markForCheck();

    this.isLoadingPlans = true;
    this.plansService.forBank(this.bankId)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoadingPlans = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (cat) => {
          const plans = (cat?.plans ?? []).filter((p) => (p.isActive || p.id === this.selectedPlanId) && !p.contactPlatform);
          this.availablePlans = plans;
          if (!this.selectedPlanId && plans.length) this.selectedPlanId = plans[0].id;
        },
        error: () => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: this.translate.instant('BANK_DETAIL.SUBSCRIPTION.PLANS_LOAD_FAILED') }),
      });
  }

  public cancelChangePlan() {
    this.showChangePlanModal = false;
    this.selectedPlanId = null;
  }

  public confirmChangePlan() {
    if (!this.selectedPlanId) return;
    this.isChangingPlan = true;
    const promoCode = this.promoCodeInput.trim() || undefined;
    this.http.patch<any>(`${this.baseUrl}/subscription`, { planId: this.selectedPlanId, billingCycle: this.selectedBillingCycle, promoCode, when: this.changeWhen })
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
    this.http.get<any>(`${this.baseUrl}/subscription/payments?${params}`)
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
    this.recordPaymentType = this.depositCollected ? 'RECURRING' : 'INITIAL_DEPOSIT';
    this.recordPaymentAmount = null;
    this.recordPaymentDate = new Date().toISOString().slice(0, 10);
    this.recordPaymentReference = '';
    this.recordPaymentNotes = '';
    this.showRecordPaymentModal = true;
  }

  public cancelRecordPayment() {
    this.showRecordPaymentModal = false;
  }

  public confirmRecordPayment() {
    if (!this.recordPaymentAmount || this.recordPaymentAmount <= 0) return;
    this.isRecordingPayment = true;
    this.http.post<any>(`${this.baseUrl}/subscription/payments`, {
      paymentType: this.recordPaymentType,
      amount: this.recordPaymentAmount,
      // Same "leave on today = real current time, backdate = synthetic
      // midnight" reasoning as the bank-level tab — see
      // SubscriptionPaymentEntity.paymentDate's own field comment.
      paymentDate: this.recordPaymentDate && this.recordPaymentDate !== this.today
        ? `${this.recordPaymentDate}T00:00:00`
        : undefined,
      referenceNumber: this.recordPaymentReference.trim() || undefined,
      notes: this.recordPaymentNotes.trim() || undefined,
    })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isRecordingPayment = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => {
          this.messageService.add({ severity: 'success', summary: this.translate.instant('COMMON.SUCCESS'), detail: res.message || this.translate.instant('BANK_DETAIL.SUBSCRIPTION.PAYMENT_RECORDED') });
          this.showRecordPaymentModal = false;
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
          // The checklist itself (SUBSCRIPTION_DEPOSIT may have just
          // flipped) lives in the parent's header now, not here — ask it
          // to refresh rather than fetching a copy of state we no longer
          // own.
          this.checklistMayHaveChanged.emit();
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('BANK_DETAIL.SUBSCRIPTION.PAYMENT_RECORD_FAILED') }),
      });
  }
}
