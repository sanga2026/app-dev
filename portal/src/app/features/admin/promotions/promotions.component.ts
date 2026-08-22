import { Component, OnInit, OnDestroy, inject, signal, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { scrollToFirstInvalidField } from '../../../core/utils/form-scroll.util';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { Subject } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';
import { MessageService } from 'primeng/api';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { LoadingSkeletonComponent } from '../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { ConfirmModalComponent } from '../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { PromotionsService } from '../../../shared/services/promotions.service';
import { Promotion, PromotionDiscountType, BillingCycle } from '../../../shared/models/bank.model';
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
    // Mandatory — see PromotionEntity's class comment on the backend for
    // why an indefinite "always valid" promotion isn't allowed anymore.
    validFrom: ['', Validators.required],
    validUntil: ['', Validators.required],
  });

  ngOnInit() { this.load(); }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  load() {
    this.loading.set(true);
    this.promotionsService.getAll(false)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading.set(false); this.cdr.detectChanges(); }))
      .subscribe({ next: (data) => this.promotions.set(data) });
  }

  /** EXPIRED/UPCOMING/CURRENT relative to today — independent of the
   * isActive toggle, so an admin can spot a lapsed-but-still-"Active"
   * promotion at a glance. */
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
      discountType: 'PERCENTAGE', discountValue: 0, applicableBillingCycles: [], autoApply: false,
      validFrom: today.toISOString().slice(0, 10), validUntil: oneYearOut.toISOString().slice(0, 10),
    });
    if (p) {
      this.form.patchValue({
        ...p,
        applicableBillingCycles: p.applicableBillingCycles ?? [],
        validFrom: p.validFrom ? p.validFrom.slice(0, 10) : '',
        validUntil: p.validUntil ? p.validUntil.slice(0, 10) : '',
      });
    }
    this.showDialog = true;
    this.cdr.detectChanges();
  }

  save() {
    if (this.form.invalid) { this.form.markAllAsTouched(); this.cdr.detectChanges(); scrollToFirstInvalidField(document.body); return; }
    this.saving.set(true);
    const raw = this.form.getRawValue();
    const payload: any = {
      ...raw,
      applicableBillingCycles: raw.applicableBillingCycles?.length ? raw.applicableBillingCycles : null,
      validFrom: raw.validFrom || null,
      validUntil: raw.validUntil || null,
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
