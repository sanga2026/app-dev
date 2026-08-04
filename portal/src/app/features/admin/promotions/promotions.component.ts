import { Component, OnInit, OnDestroy, inject, signal, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { scrollToFirstInvalidField } from '../../../core/utils/form-scroll.util';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { Subject } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';
import { MessageService } from 'primeng/api';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { DialogModule } from 'primeng/dialog';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { LoadingSkeletonComponent } from '../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { ConfirmModalComponent } from '../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { PromotionsService } from '../../../shared/services/promotions.service';
import { Promotion, PromotionDiscountType, BillingCycle } from '../../../shared/models/bank.model';
import { getFieldErrorMessage } from '../../../shared/utils/validation.util';

/**
 * PLATFORM PROMOTIONS CATALOG — admin management page.
 *
 * Super-Admin-only (see PromotionsController). Replaces what used to be a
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
    DialogModule, HasPermissionDirective, LoadingSkeletonComponent, ConfirmModalComponent,
  ],
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
<div class="max-w-[1400px] mx-auto space-y-5 animate-fade-in-up">

  <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
    <div>
      <h1 class="text-xl font-bold text-slate-900 dark:text-white">{{ 'PROMOTIONS.TITLE' | translate }}</h1>
      <p class="text-sm text-slate-400 mt-0.5">{{ 'PROMOTIONS.SUBTITLE' | translate }}</p>
    </div>
    <ng-container *appHasPermission="['promotions', 'create']">
      <button type="button" (click)="openDialog()" class="btn-primary px-4 py-2 text-sm gap-2 shrink-0">
        <i class="pi pi-plus text-xs"></i> {{ 'PROMOTIONS.ADD_BTN' | translate }}
      </button>
    </ng-container>
  </div>

  <app-loading-skeleton *ngIf="loading()" [lines]="4"></app-loading-skeleton>

  <div *ngIf="!loading() && !promotions().length" class="card p-10 text-center text-slate-400">
    <i class="pi pi-tag text-2xl mb-2 block text-slate-300"></i>
    <p class="text-sm">{{ 'PROMOTIONS.NONE_YET' | translate }}</p>
  </div>

  <div *ngIf="!loading()" class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
    <div *ngFor="let p of promotions()" class="card p-5 flex flex-col gap-4" [class.opacity-60]="!p.isActive">
      <div class="flex items-start justify-between">
        <div>
          <div class="flex items-center gap-2 flex-wrap">
            <h3 class="text-base font-bold text-slate-900 dark:text-white">{{ p.name }}</h3>
            <span class="badge text-[10px]">{{ p.code }}</span>
            <span class="text-[9px] font-bold uppercase tracking-widest px-1.5 py-0.5 rounded"
                  [class.bg-emerald-50]="p.autoApply" [class.text-emerald-600]="p.autoApply"
                  [class.dark:bg-emerald-900/20]="p.autoApply" [class.dark:text-emerald-400]="p.autoApply"
                  [class.bg-purple-50]="!p.autoApply" [class.text-purple-600]="!p.autoApply"
                  [class.dark:bg-purple-900/20]="!p.autoApply" [class.dark:text-purple-400]="!p.autoApply">
              {{ (p.autoApply ? 'PROMOTIONS.AUTO_APPLY' : 'PROMOTIONS.CODE_REQUIRED') | translate }}
            </span>
          </div>
          <p class="text-xs text-slate-400 mt-1 leading-relaxed">{{ p.description || ('PROMOTIONS.NO_DESCRIPTION' | translate) }}</p>
        </div>
        <span class="text-[10px] font-bold uppercase tracking-widest px-2 py-1 rounded-lg shrink-0"
              [class.bg-green-50]="p.isActive" [class.text-green-600]="p.isActive"
              [class.dark:bg-green-900/20]="p.isActive" [class.dark:text-green-400]="p.isActive"
              [class.bg-slate-100]="!p.isActive" [class.text-slate-400]="!p.isActive" [class.dark:bg-slate-800]="!p.isActive">
          {{ (p.isActive ? 'PROMOTIONS.ACTIVE' : 'PROMOTIONS.DISABLED') | translate }}
        </span>
      </div>

      <p class="text-2xl font-black text-slate-900 dark:text-white">
        {{ p.discountType === 'PERCENTAGE' ? (p.discountValue + '%') : ('₹' + (p.discountValue | number)) }}
        <span class="text-xs font-medium text-slate-400">{{ 'PROMOTIONS.OFF_BASE_FEE' | translate }}</span>
      </p>

      <div class="text-[11px] text-slate-500 dark:text-slate-400 space-y-1">
        <div class="flex justify-between">
          <span class="text-slate-400">{{ 'PROMOTIONS.APPLIES_TO' | translate }}</span>
          <span class="font-bold">{{ p.applicableBillingCycles?.length ? p.applicableBillingCycles!.join(', ') : ('PROMOTIONS.ALL_CYCLES' | translate) }}</span>
        </div>
        <div class="flex justify-between" *ngIf="p.validFrom || p.validUntil">
          <span class="text-slate-400">{{ 'PROMOTIONS.VALID_WINDOW' | translate }}</span>
          <span class="font-bold">{{ (p.validFrom ? (p.validFrom | date:'MMM d, y') : '—') }} – {{ (p.validUntil ? (p.validUntil | date:'MMM d, y') : ('PROMOTIONS.NO_END' | translate)) }}</span>
        </div>
      </div>

      <!-- Validity status — surfaced separately from the ACTIVE/DISABLED
           toggle above: a promotion can be left "Active" but have quietly
           lapsed past its own validUntil date, which is exactly the state
           an admin needs to notice and act on (renew the window or retire
           it) rather than assume it's still being applied. -->
      <div *ngIf="p.isActive && validityStatus(p) !== 'CURRENT'"
           class="flex items-center gap-1.5 text-[11px] font-bold px-2 py-1.5 rounded-lg"
           [class.bg-red-50]="validityStatus(p) === 'EXPIRED'" [class.text-red-600]="validityStatus(p) === 'EXPIRED'"
           [class.dark:bg-red-900/20]="validityStatus(p) === 'EXPIRED'" [class.dark:text-red-400]="validityStatus(p) === 'EXPIRED'"
           [class.bg-blue-50]="validityStatus(p) === 'UPCOMING'" [class.text-blue-600]="validityStatus(p) === 'UPCOMING'"
           [class.dark:bg-blue-900/20]="validityStatus(p) === 'UPCOMING'" [class.dark:text-blue-400]="validityStatus(p) === 'UPCOMING'">
        <i class="pi" [class.pi-exclamation-triangle]="validityStatus(p) === 'EXPIRED'" [class.pi-clock]="validityStatus(p) === 'UPCOMING'"></i>
        {{ (validityStatus(p) === 'EXPIRED' ? 'PROMOTIONS.EXPIRED_HINT' : 'PROMOTIONS.UPCOMING_HINT') | translate }}
      </div>

      <div class="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800 mt-auto">
        <ng-container *appHasPermission="['promotions', 'update']">
          <button type="button" (click)="openDialog(p)" class="btn-ghost btn-icon w-8 h-8 rounded-lg text-slate-400 hover:text-primary-600 hover:bg-primary-50 dark:hover:bg-primary-900/20">
            <i class="pi pi-pencil text-sm"></i>
          </button>
          <button type="button" (click)="toggleActive(p)" [disabled]="p.isUpdating"
                  class="btn-ghost btn-icon w-8 h-8 rounded-lg text-slate-400 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-900/20">
            <i class="pi text-sm" [class.pi-eye-slash]="p.isActive" [class.pi-eye]="!p.isActive" [class.pi-spin]="p.isUpdating" [class.pi-spinner]="p.isUpdating"></i>
          </button>
        </ng-container>
      </div>
    </div>
  </div>
</div>

<!-- Create / Edit Modal -->
<p-dialog [(visible)]="showDialog" [modal]="true" appendTo="body" position="center"
          [style]="{ width: '620px', maxWidth: '98vw' }"
          [showHeader]="false" contentStyleClass="p-0 bg-transparent">
  <div *ngIf="showDialog" class="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden animate-scale-in">

    <div class="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-800/30">
      <div class="flex items-center gap-3">
        <div class="w-9 h-9 rounded-xl bg-primary-50 dark:bg-primary-900/30 flex items-center justify-center">
          <i class="pi pi-tag text-primary-600 dark:text-primary-400"></i>
        </div>
        <div>
          <h3 class="font-bold text-slate-900 dark:text-white text-base">{{ (editing ? 'PROMOTIONS.EDIT_TITLE' : 'PROMOTIONS.ADD_TITLE') | translate }}</h3>
          <p class="text-xs text-slate-400">{{ editing ? (editing.code + ' · ' + editing.name) : ('PROMOTIONS.ADD_SUBTITLE' | translate) }}</p>
        </div>
      </div>
      <button (click)="showDialog = false" class="btn-icon w-8 h-8 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700">
        <i class="pi pi-times text-sm"></i>
      </button>
    </div>

    <form [formGroup]="form" (ngSubmit)="save()" class="p-6 space-y-5 max-h-[70vh] overflow-y-auto modal-scrollbar">

      <div class="grid grid-cols-2 gap-4">
        <div class="form-group !mb-0">
          <label>{{ 'PROMOTIONS.FORM.NAME' | translate }} <span class="text-red-500">*</span></label>
          <input type="text" formControlName="name" placeholder="Annual Commitment Discount" [class.border-red-400]="isInvalid('name')" />
          <p *ngIf="isInvalid('name')" class="text-xs text-red-500 mt-1">{{ errorMsg('name', 'Name') }}</p>
        </div>
        <div class="form-group !mb-0">
          <label>{{ 'PROMOTIONS.FORM.CODE' | translate }} <span class="text-red-500">*</span>
            <span class="text-[10px] text-slate-400 font-normal ml-1">{{ 'PROMOTIONS.FORM.CODE_HINT' | translate }}</span>
          </label>
          <input type="text" formControlName="code" placeholder="ANNUAL15" style="text-transform:uppercase"
                 [class.!opacity-50]="!!editing" [attr.readonly]="!!editing ? true : null"
                 [class.border-red-400]="isInvalid('code')" />
          <p *ngIf="isInvalid('code')" class="text-xs text-red-500 mt-1">
            {{ form.get('code')?.errors?.['required'] ? errorMsg('code', 'Code') : 'Uppercase letters, numbers and underscores only (2-50 chars).' }}
          </p>
        </div>
      </div>

      <div class="form-group !mb-0">
        <label>{{ 'PROMOTIONS.FORM.DESCRIPTION' | translate }}</label>
        <textarea formControlName="description" rows="2" maxlength="500"
                   [placeholder]="'PROMOTIONS.FORM.DESCRIPTION_PLACEHOLDER' | translate"></textarea>
      </div>

      <div class="grid grid-cols-2 gap-4">
        <div class="form-group !mb-0">
          <label>{{ 'PROMOTIONS.FORM.DISCOUNT_TYPE' | translate }}</label>
          <select formControlName="discountType">
            <option value="PERCENTAGE">{{ 'PROMOTIONS.PERCENTAGE' | translate }}</option>
            <option value="FLAT_AMOUNT">{{ 'PROMOTIONS.FLAT_AMOUNT' | translate }}</option>
          </select>
        </div>
        <div class="form-group !mb-0">
          <label>{{ (form.get('discountType')?.value === 'PERCENTAGE' ? 'PROMOTIONS.FORM.DISCOUNT_VALUE_PCT' : 'PROMOTIONS.FORM.DISCOUNT_VALUE_FLAT') | translate }} <span class="text-red-500">*</span></label>
          <input type="number" formControlName="discountValue" min="0" [max]="form.get('discountType')?.value === 'PERCENTAGE' ? 100 : null" step="0.01" [class.border-red-400]="isInvalid('discountValue')" />
          <p *ngIf="isInvalid('discountValue')" class="text-xs text-red-500 mt-1">{{ errorMsg('discountValue', 'Discount Value') }}</p>
        </div>
      </div>

      <div>
        <label class="text-xs font-bold text-slate-500 uppercase tracking-widest mb-2 block">{{ 'PROMOTIONS.FORM.APPLIES_TO_CYCLES' | translate }}</label>
        <div class="grid grid-cols-3 gap-2">
          <button type="button" *ngFor="let c of billingCycles" (click)="toggleCycle(c)"
                  class="px-2 py-2.5 rounded-xl text-xs font-bold border-2 transition-all text-center"
                  [class.border-primary-500]="isCycleSelected(c)" [class.bg-primary-50]="isCycleSelected(c)"
                  [class.dark:bg-primary-900/20]="isCycleSelected(c)" [class.text-primary-700]="isCycleSelected(c)"
                  [class.dark:text-primary-300]="isCycleSelected(c)" [class.border-slate-200]="!isCycleSelected(c)"
                  [class.dark:border-slate-700]="!isCycleSelected(c)" [class.text-slate-500]="!isCycleSelected(c)">
            {{ c | titlecase }}
          </button>
        </div>
        <p class="text-[11px] text-slate-400 mt-2">{{ 'PROMOTIONS.FORM.CYCLES_HINT' | translate }}</p>
      </div>

      <div class="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50">
        <div>
          <p class="text-sm font-bold text-slate-700 dark:text-slate-300">{{ 'PROMOTIONS.FORM.AUTO_APPLY' | translate }}</p>
          <p class="text-[11px] text-slate-400">{{ 'PROMOTIONS.FORM.AUTO_APPLY_HINT' | translate }}</p>
        </div>
        <label class="relative inline-flex items-center cursor-pointer">
          <input type="checkbox" formControlName="autoApply" class="sr-only peer">
          <div class="w-10 h-5 bg-slate-200 dark:bg-slate-700 rounded-full peer peer-checked:bg-primary-600 transition-colors"></div>
          <div class="absolute left-0.5 top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform peer-checked:translate-x-5"></div>
        </label>
      </div>

      <div class="grid grid-cols-2 gap-4">
        <div class="form-group !mb-0">
          <label>{{ 'PROMOTIONS.FORM.VALID_FROM' | translate }} <span class="text-red-500">*</span></label>
          <input type="date" formControlName="validFrom" [class.border-red-400]="isInvalid('validFrom')" />
          <p *ngIf="isInvalid('validFrom')" class="text-xs text-red-500 mt-1">{{ errorMsg('validFrom', 'Valid From') }}</p>
        </div>
        <div class="form-group !mb-0">
          <label>{{ 'PROMOTIONS.FORM.VALID_UNTIL' | translate }} <span class="text-red-500">*</span></label>
          <input type="date" formControlName="validUntil" [class.border-red-400]="isInvalid('validUntil')" />
          <p *ngIf="isInvalid('validUntil')" class="text-xs text-red-500 mt-1">{{ errorMsg('validUntil', 'Valid Until') }}</p>
        </div>
      </div>
      <p class="text-[11px] text-slate-400 -mt-3">{{ 'PROMOTIONS.FORM.VALIDITY_HINT' | translate }}</p>

      <div class="flex justify-end gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
        <button type="button" (click)="showDialog = false" class="btn-secondary px-4 py-2 text-sm">{{ 'COMMON.ACTIONS.CANCEL' | translate }}</button>
        <button type="submit" [disabled]="saving() || form.invalid" class="btn-primary px-5 py-2 text-sm gap-2">
          <i *ngIf="saving()" class="pi pi-spin pi-spinner text-xs"></i>
          <i *ngIf="!saving()" class="pi pi-check text-xs"></i>
          {{ (saving() ? 'COMMON.ACTIONS.SAVING' : 'PROMOTIONS.SAVE_BTN') | translate }}
        </button>
      </div>
    </form>
  </div>
</p-dialog>

<app-confirm-modal
  [(visible)]="showToggleConfirm"
  [isProcessing]="isToggling()"
  [title]="(pendingToggle?.isActive ? 'PROMOTIONS.DISABLE_TITLE' : 'PROMOTIONS.ENABLE_TITLE') | translate"
  [confirmText]="(pendingToggle?.isActive ? 'PROMOTIONS.DISABLE_CONFIRM' : 'PROMOTIONS.ENABLE_CONFIRM') | translate"
  [processingText]="'COMMON.ACTIONS.SAVING' | translate"
  (confirm)="confirmToggleActive()">
  {{ (pendingToggle?.isActive ? 'PROMOTIONS.DISABLE_BODY' : 'PROMOTIONS.ENABLE_BODY') | translate:{ name: pendingToggle?.name } }}
</app-confirm-modal>
  `,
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

  showToggleConfirm = false;
  pendingToggle: (Promotion & { isUpdating?: boolean }) | null = null;

  public readonly billingCycles: BillingCycle[] = ['MONTHLY', 'QUARTERLY', 'ANNUAL'];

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
