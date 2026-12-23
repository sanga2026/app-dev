import { Component, OnInit, OnDestroy, inject, signal, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { scrollToFirstInvalidField } from '../../../core/utils/form-scroll.util';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime, distinctUntilChanged, switchMap } from 'rxjs/operators';
import { HttpClient } from '@angular/common/http';
import { AuthService } from '../../auth/auth.service';
import { MessageService } from 'primeng/api';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { LoadingSkeletonComponent } from '../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { ConfirmModalComponent } from '../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { PromotionsService } from '../../../shared/services/promotions.service';
import { Promotion, PromotionDiscountType, BillingCycle, OfferStats, OfferStat } from '../../../shared/models/bank.model';
import { BILLING_CYCLE_OPTIONS } from '../../../shared/constants/billing-cycle-options.constant';
import { getFieldErrorMessage } from '../../../shared/utils/validation.util';
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../../shared/components/ui/modal-shell/modal-shell.component';
import { SearchSelectComponent, SearchSelectOption } from '../../../shared/components/ui/search-select/search-select.component';
import { enumSelectOptions } from '../../../shared/utils/select-options.util';

/**
 * PLATFORM PROMOTIONS CATALOG — admin management page.
 *
 * Platform-Owner-only (see PromotionsController). Replaces what used to be a
 * hardcoded 5%/15% Quarterly/Annual cycle-discount constant on the backend
 * — a promotion is just a row here now, editable/retirable/addable without
 * a deploy. See PromotionEntity's class comment on the backend for the
 * autoApply ("standing incentive, no code needed") vs. code-entry
 * ("marketing campaign, bank/admin enters the code") distinction.
 *
 * Editing a promotion here only affects future subscribe/change-plan
 * actions — any bank already subscribed keeps the discount it was
 * snapshotted onto (see BankSubscriptionEntity's promotion* columns on the
 * backend). No hard delete, only activate/disable, for the same reason.
 */
@Component({
  selector: 'app-promotions',
  standalone: true,
  imports: [
    CommonModule, FormsModule, ReactiveFormsModule, TranslateModule,
    HasPermissionDirective, LoadingSkeletonComponent, ConfirmModalComponent,
    ButtonComponent, ModalShellComponent, SearchSelectComponent,
  ],
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './promotions.component.html',
})
export class PromotionsComponent implements OnInit, OnDestroy {
  private promotionsService = inject(PromotionsService);
  private fb              = inject(FormBuilder);
  private msg              = inject(MessageService);
  private translate        = inject(TranslateService);
  readonly cdr              = inject(ChangeDetectorRef);
  private destroy$          = new Subject<void>();
  private http              = inject(HttpClient);
  private authService       = inject(AuthService);

  /** Offers dashboard (money figures: billing team and owner only). */
  readonly canSeeStats = this.authService.hasPermission('platform-billing', 'read');
  stats = signal<OfferStats | null>(null);
  statsLoading = signal(false);

  /** Banks chosen for an offer meant for chosen banks. */
  chosenBanks: { id: string; name: string }[] = [];
  bankSearch = '';
  bankResults: { id: string; name: string; bankCode?: string }[] = [];
  bankSearching = false;
  private bankSearch$ = new Subject<string>();

  promotions = signal<(Promotion & { isUpdating?: boolean })[]>([]);
  loading    = signal(true);
  saving     = signal(false);
  isToggling = signal(false);

  showDialog = false;
  editing: Promotion | null = null;

  get discountTypeOptions(): SearchSelectOption[] {
    return enumSelectOptions(this.translate, 'PROMOTIONS', ['PERCENTAGE', 'FLAT_AMOUNT']);
  }

  showToggleConfirm = false;
  pendingToggle: (Promotion & { isUpdating?: boolean }) | null = null;

  public readonly billingCycles: BillingCycle[] = ['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'ANNUAL'];

  form = this.fb.group({
    name: ['', Validators.required],
    code: ['', [Validators.required, Validators.pattern(/^[A-Z0-9_]{2,50}$/)]],
    description: [''],
    discountType: ['PERCENTAGE' as PromotionDiscountType, Validators.required],
    discountValue: [0, [Validators.required, Validators.min(0)]],
    applicableBillingCycles: [[] as BillingCycle[]],
    autoApply: [false],
    forExisting: [false],
    // Mandatory — see PromotionEntity's class comment on the backend for
    // why an indefinite "always valid" promotion isn't allowed anymore.
    validFrom: ['', Validators.required],
    validUntil: ['', Validators.required],
    audience: ['ALL' as 'ALL' | 'SELECTED'],
    maxRedemptions: [null as number | null, [Validators.min(1), Validators.max(100000)]],
    durationCycles: [null as number | null, [Validators.min(1), Validators.max(120)]],
  });

  ngOnInit() {
    this.load();
    this.bankSearch$.pipe(
      debounceTime(250), distinctUntilChanged(),
      switchMap((term) => {
        this.bankSearching = true; this.cdr.detectChanges();
        return this.http.get<any>('/banks', { params: { limit: 10, offset: 0, ...(term ? { search: term } : {}) } });
      }),
      takeUntil(this.destroy$),
    ).subscribe({
      next: (res) => {
        const rows: any[] = res?.data ?? [];
        this.bankResults = rows.filter((b) => !this.chosenBanks.some((c) => c.id === b.id))
          .map((b) => ({ id: b.id, name: b.name, bankCode: b.bankCode }));
        this.bankSearching = false; this.cdr.detectChanges();
      },
      error: () => { this.bankSearching = false; this.cdr.detectChanges(); },
    });
  }

  loadStats() {
    if (!this.canSeeStats) return;
    this.statsLoading.set(true);
    this.promotionsService.stats()
      .pipe(takeUntil(this.destroy$), finalize(() => { this.statsLoading.set(false); this.cdr.detectChanges(); }))
      .subscribe({ next: (d) => this.stats.set(d), error: () => this.stats.set(null) });
  }

  bankNames(p: Promotion): string {
    return (p.banks ?? []).map((b) => b.name).join(', ');
  }

  statOf(id: string): OfferStat | undefined {
    return this.stats()?.offers.find((o) => o.id === id);
  }

  /** Tallest month in the trend, for bar heights. */
  trendMax(): number {
    return Math.max(1, ...(this.stats()?.trend ?? []).map((t) => t.uses));
  }

  monthLabel(m: string): string {
    const [y, mo] = m.split('-').map(Number);
    return new Date(y, mo - 1, 1).toLocaleDateString(this.translate.currentLang || 'en', { month: 'short' });
  }

  onBankSearch(term: string) { this.bankSearch = term; this.bankSearch$.next(term.trim()); }

  addBank(b: { id: string; name: string }) {
    if (!this.chosenBanks.some((c) => c.id === b.id)) this.chosenBanks = [...this.chosenBanks, { id: b.id, name: b.name }];
    this.bankResults = this.bankResults.filter((r) => r.id !== b.id);
    this.cdr.detectChanges();
  }

  removeBank(id: string) {
    this.chosenBanks = this.chosenBanks.filter((c) => c.id !== id);
    this.cdr.detectChanges();
  }

  /** An offer for chosen banks needs at least one bank before it can be saved. */
  get audienceIncomplete(): boolean {
    return this.form.get('audience')?.value === 'SELECTED' && !this.chosenBanks.length;
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  load() {
    this.loading.set(true);
    this.promotionsService.getAll(false)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading.set(false); this.cdr.detectChanges(); }))
      .subscribe({ next: (data) => this.promotions.set(data) });
    this.loadStats();
  }

  /** EXPIRED/UPCOMING/CURRENT relative to today — independent of the
   * isActive toggle, so an admin can spot a lapsed-but-still-"Active"
   * promotion at a glance. */
  /** Today's date in India time, as YYYY-MM-DD. */
  private static day(d: Date | string = new Date()): string {
    return new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  }
  get today(): string { return PromotionsComponent.day(); }
  get tomorrow(): string { return PromotionsComponent.day(new Date(Date.now() + 86400000)); }
  /** Start today, or schedule a start date. */
  startMode: 'TODAY' | 'LATER' = 'TODAY';
  setStartMode(m: 'TODAY' | 'LATER') {
    this.startMode = m;
    const from = this.form.get('validFrom');
    if (m === 'TODAY') from?.setValue(this.today);
    else if (!from?.value || from.value <= this.today) from?.setValue(this.tomorrow);
    this.cdr.detectChanges();
  }
  get minUntil(): string {
    const f = this.form.get('validFrom')?.value as string;
    return f && f > this.today ? f : this.today;
  }
  /** A date mistake to show under the dates, or null. */
  get dateProblem(): string | null {
    const f = this.form.get('validFrom')?.value as string, u = this.form.get('validUntil')?.value as string;
    if (!f || !u) return null;
    const endChanged = !this.editing || u !== (this.editing.validUntil ? PromotionsComponent.day(this.editing.validUntil) : '');
    if (endChanged && u < this.today) return 'PROMOTIONS.FORM.END_IN_PAST';
    if (u < f) return 'PROMOTIONS.FORM.END_BEFORE_START';
    if (this.startMode === 'LATER' && f <= this.today && (!this.editing || f !== PromotionsComponent.day(this.editing.validFrom!))) return 'PROMOTIONS.FORM.START_NOT_LATER';
    return null;
  }
  get windowDays(): number {
    const f = this.form.get('validFrom')?.value as string, u = this.form.get('validUntil')?.value as string;
    return f && u ? Math.round((new Date(u).getTime() - new Date(f).getTime()) / 86400000) + 1 : 0;
  }
  /** Where an offer stands today: switched off, waiting for its start date, running, or over. */
  stateOf(p: Promotion): 'OFF' | 'SCHEDULED' | 'LIVE' | 'ENDED' {
    if (!p.isActive) return 'OFF';
    const now = Date.now();
    if (p.validFrom && new Date(p.validFrom).getTime() > now) return 'SCHEDULED';
    if (p.validUntil && new Date(p.validUntil).getTime() < now) return 'ENDED';
    return 'LIVE';
  }
  daysLeft(p: Promotion): number {
    const s = this.stateOf(p);
    const to = s === 'SCHEDULED' ? p.validFrom : p.validUntil;
    return to ? Math.max(0, Math.ceil((new Date(to).getTime() - Date.now()) / 86400000)) : 0;
  }
  stateClass(s: string): string {
    switch (s) {
      case 'LIVE': return 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-300';
      case 'SCHEDULED': return 'bg-blue-50 text-blue-700 dark:bg-blue-900/20 dark:text-blue-300';
      case 'ENDED': return 'bg-red-50 text-red-700 dark:bg-red-900/20 dark:text-red-300';
      default: return 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400';
    }
  }
  /** Filter chips above the list. */
  stateFilter: 'ALL' | 'OFF' | 'SCHEDULED' | 'LIVE' | 'ENDED' = 'ALL';
  readonly stateFilters = ['ALL', 'LIVE', 'SCHEDULED', 'ENDED', 'OFF'] as const;
  countIn(f: string): number { return f === 'ALL' ? this.promotions().length : this.promotions().filter((p) => this.stateOf(p) === f).length; }
  shown(): (Promotion & { isUpdating?: boolean })[] { return this.stateFilter === 'ALL' ? this.promotions() : this.promotions().filter((p) => this.stateOf(p) === this.stateFilter); }

  validityStatus(p: Promotion): 'EXPIRED' | 'UPCOMING' | 'CURRENT' {
    const now = new Date();
    if (p.validUntil && new Date(p.validUntil) < now) return 'EXPIRED';
    if (p.validFrom && new Date(p.validFrom) > now) return 'UPCOMING';
    return 'CURRENT';
  }

  cycleLabel(c: BillingCycle): string {
    return BILLING_CYCLE_OPTIONS.find((o) => o.value === c)?.label ?? c;
  }

  /** Translated, comma-joined cycle list for a promotion card's "Applies To"
   * row — was a raw `.join(', ')` over the MONTHLY/QUARTERLY/ANNUAL enum
   * values themselves, unlocalized. */
  cyclesLabel(cycles: BillingCycle[] | null | undefined): string {
    if (!cycles?.length) return '';
    return cycles.map((c) => this.translate.instant(this.cycleLabel(c))).join(', ');
  }

  isCycleSelected(c: BillingCycle): boolean {
    return (this.form.get('applicableBillingCycles')?.value ?? []).includes(c);
  }

  toggleCycle(c: BillingCycle) {
    const current: BillingCycle[] = this.form.get('applicableBillingCycles')?.value ?? [];
    const next = current.includes(c) ? current.filter((x) => x !== c) : [...current, c];
    this.form.get('applicableBillingCycles')?.setValue(next);
  }

  openDialog(p?: Promotion) {
    this.editing = p ?? null;
    // Sensible default window for a brand-new promotion — today through
    // one year out — rather than forcing the admin to type both dates from
    // scratch every time; still fully editable before saving.
    const today = new Date();
    const oneYearOut = new Date(today);
    oneYearOut.setFullYear(oneYearOut.getFullYear() + 1);
    this.form.reset({
      discountType: 'PERCENTAGE', discountValue: 0, applicableBillingCycles: [], autoApply: false, forExisting: false,
      validFrom: PromotionsComponent.day(today), validUntil: PromotionsComponent.day(oneYearOut),
      audience: 'ALL', maxRedemptions: null, durationCycles: null,
    });
    this.chosenBanks = p?.banks ? [...p.banks] : [];
    this.bankSearch = '';
    this.bankResults = [];
    this.bankSearch$.next('');
    if (p) {
      this.form.patchValue({
        ...p,
        applicableBillingCycles: p.applicableBillingCycles ?? [],
        validFrom: p.validFrom ? PromotionsComponent.day(p.validFrom) : '',
        validUntil: p.validUntil ? PromotionsComponent.day(p.validUntil) : '',
        audience: p.audience ?? 'ALL',
        maxRedemptions: p.maxRedemptions ?? null,
        durationCycles: p.durationCycles ?? null,
      });
    }
    this.startMode = p?.validFrom && PromotionsComponent.day(p.validFrom) > this.today ? 'LATER' : 'TODAY';
    this.showDialog = true;
    this.cdr.detectChanges();
  }

  save() {
    if (this.form.invalid || this.audienceIncomplete || this.dateProblem) { this.form.markAllAsTouched(); this.cdr.detectChanges(); scrollToFirstInvalidField(document.body); return; }
    this.saving.set(true);
    const raw = this.form.getRawValue();
    const payload: any = {
      ...raw,
      applicableBillingCycles: raw.applicableBillingCycles?.length ? raw.applicableBillingCycles : null,
      validFrom: raw.validFrom || null,
      validUntil: raw.validUntil || null,
      bankIds: raw.audience === 'SELECTED' ? this.chosenBanks.map((b) => b.id) : null,
      // Empty box = no limit.
      maxRedemptions: raw.maxRedemptions ? Number(raw.maxRedemptions) : null,
      durationCycles: raw.durationCycles ? Number(raw.durationCycles) : null,
      forExisting: !!raw.autoApply && !!raw.forExisting,
    };
    const { code, ...updatePayload } = payload;
    const obs = this.editing
      ? this.promotionsService.update(this.editing.id, updatePayload)
      : this.promotionsService.create({ ...payload, code: (payload.code || '').toUpperCase() });

    obs.pipe(takeUntil(this.destroy$), finalize(() => { this.saving.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.msg.add({ severity: 'success', summary: this.translate.instant('COMMON.SUCCESS'), detail: this.translate.instant('PROMOTIONS.SAVED') });
          this.showDialog = false;
          this.load();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: m || this.translate.instant('PROMOTIONS.SAVE_FAILED') });
        },
      });
  }

  toggleActive(p: Promotion) {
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
    this.promotionsService.setActive(p.id, !p.isActive)
      .pipe(takeUntil(this.destroy$), finalize(() => {
        p.isUpdating = false;
        this.isToggling.set(false);
        this.showToggleConfirm = false;
        this.pendingToggle = null;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: () => {
          this.msg.add({ severity: 'success', summary: this.translate.instant('COMMON.SUCCESS'), detail: this.translate.instant('PROMOTIONS.STATUS_UPDATED') });
          this.load();
        },
        error: (err) => this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err.error?.message || this.translate.instant('COMMON.TOASTS.OPERATION_FAILED') }),
      });
  }

  isInvalid(f: string) { const c = this.form.get(f); return !!(c?.invalid && (c.dirty || c.touched)); }

  errorMsg(f: string, label: string) { return getFieldErrorMessage(this.form.get(f), label, this.translate); }
}
