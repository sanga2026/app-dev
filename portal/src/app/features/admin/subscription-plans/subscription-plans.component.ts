import { Component, OnInit, OnDestroy, inject, signal, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { scrollToFirstInvalidField } from '../../../core/utils/form-scroll.util';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { Subject } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';
import { MessageService } from 'primeng/api';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { DialogModule } from 'primeng/dialog';
import { InputSwitchModule } from 'primeng/inputswitch';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { LoadingSkeletonComponent } from '../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { ConfirmModalComponent } from '../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { SubscriptionPlansService } from '../../../shared/services/subscription-plans.service';
import { PromotionsService } from '../../../shared/services/promotions.service';
import { SubscriptionPlan, BillingModel, BillingCycle, Promotion } from '../../../shared/models/bank.model';
import { getFieldErrorMessage } from '../../../shared/utils/validation.util';

/**
 * PLATFORM SUBSCRIPTION PLAN CATALOG — admin management page.
 *
 * Super-Admin-only (both via the `subscription-plans` permission-matrix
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
    CommonModule, FormsModule, ReactiveFormsModule, TranslateModule,
    DialogModule, InputSwitchModule,
    HasPermissionDirective, LoadingSkeletonComponent, ConfirmModalComponent,
  ],
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
<div class="max-w-[1400px] mx-auto space-y-5 animate-fade-in-up">

  <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
    <div>
      <h1 class="text-xl font-bold text-slate-900 dark:text-white">{{ 'SUBSCRIPTION_PLANS.TITLE' | translate }}</h1>
      <p class="text-sm text-slate-400 mt-0.5">{{ 'SUBSCRIPTION_PLANS.SUBTITLE' | translate }}</p>
    </div>
    <ng-container *appHasPermission="['subscription-plans', 'create']">
      <button type="button" (click)="openDialog()" class="btn-primary px-4 py-2 text-sm gap-2 shrink-0">
        <i class="pi pi-plus text-xs"></i> {{ 'SUBSCRIPTION_PLANS.ADD_BTN' | translate }}
      </button>
    </ng-container>
  </div>

  <app-loading-skeleton *ngIf="loading()" [lines]="4"></app-loading-skeleton>

  <div *ngIf="!loading()" class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
    <div *ngFor="let p of plans()" class="card p-5 flex flex-col gap-4"
         [class.opacity-60]="!p.isActive">
      <div class="flex items-start justify-between">
        <div>
          <div class="flex items-center gap-2 flex-wrap">
            <h3 class="text-base font-bold text-slate-900 dark:text-white">{{ p.name }}</h3>
            <span class="badge text-[10px]">{{ p.code }}</span>
            <span class="text-[9px] font-bold uppercase tracking-widest px-1.5 py-0.5 rounded"
                  [ngClass]="{
                    'bg-blue-50 text-blue-600 dark:bg-blue-900/20 dark:text-blue-400': p.billingModel === 'TIERED',
                    'bg-teal-50 text-teal-600 dark:bg-teal-900/20 dark:text-teal-400': p.billingModel === 'PAY_AS_YOU_GO',
                    'bg-fuchsia-50 text-fuchsia-600 dark:bg-fuchsia-900/20 dark:text-fuchsia-400': p.billingModel === 'CUSTOM'
                  }">
              {{ billingModelLabel(p.billingModel) }}
            </span>
          </div>
          <p class="text-xs text-slate-400 mt-1 leading-relaxed">{{ p.description || ('SUBSCRIPTION_PLANS.NO_DESCRIPTION' | translate) }}</p>
        </div>
        <span class="text-[10px] font-bold uppercase tracking-widest px-2 py-1 rounded-lg shrink-0"
              [class.bg-green-50]="p.isActive" [class.text-green-600]="p.isActive"
              [class.dark:bg-green-900/20]="p.isActive" [class.dark:text-green-400]="p.isActive"
              [class.bg-slate-100]="!p.isActive" [class.text-slate-400]="!p.isActive" [class.dark:bg-slate-800]="!p.isActive">
          {{ (p.isActive ? 'SUBSCRIPTION_PLANS.ACTIVE' : 'SUBSCRIPTION_PLANS.RETIRED') | translate }}
        </span>
      </div>

      <p class="text-2xl font-black text-slate-900 dark:text-white">
        ₹{{ p.basePriceMonthly | number }}<span class="text-xs font-medium text-slate-400">/{{ 'SUBSCRIPTION_PLANS.MONTH_ABBR' | translate }}</span>
      </p>

      <div *ngIf="p.billingModel === 'TIERED'" class="grid grid-cols-2 gap-2 text-[11px]">
        <div class="flex justify-between"><span class="text-slate-400">{{ 'SUBSCRIPTION_PLANS.CAPS.BRANCHES' | translate }}</span><span class="font-bold text-slate-700 dark:text-slate-300">{{ p.includedBranches | number }}</span></div>
        <div class="flex justify-between"><span class="text-slate-400">{{ 'SUBSCRIPTION_PLANS.CAPS.USERS' | translate }}</span><span class="font-bold text-slate-700 dark:text-slate-300">{{ p.includedUsers | number }}</span></div>
        <div class="flex justify-between"><span class="text-slate-400">{{ 'SUBSCRIPTION_PLANS.CAPS.READS' | translate }}</span><span class="font-bold text-slate-700 dark:text-slate-300">{{ p.includedReadsPerMonth | number }}</span></div>
        <div class="flex justify-between"><span class="text-slate-400">{{ 'SUBSCRIPTION_PLANS.CAPS.WRITES' | translate }}</span><span class="font-bold text-slate-700 dark:text-slate-300">{{ p.includedWritesPerMonth | number }}</span></div>
        <div class="flex justify-between col-span-2"><span class="text-slate-400">{{ 'SUBSCRIPTION_PLANS.CAPS.WORKFLOW' | translate }}</span><span class="font-bold text-slate-700 dark:text-slate-300">{{ p.includedWorkflowActionsPerMonth | number }}</span></div>
      </div>

      <div *ngIf="p.billingModel === 'PAY_AS_YOU_GO'" class="grid grid-cols-1 gap-1.5 text-[11px]">
        <div class="flex justify-between"><span class="text-slate-400">{{ 'SUBSCRIPTION_PLANS.CAPS.READS' | translate }}</span><span class="font-bold text-slate-700 dark:text-slate-300">₹{{ p.overagePricePerRead }} {{ 'SUBSCRIPTION_PLANS.PER_CALL' | translate }}</span></div>
        <div class="flex justify-between"><span class="text-slate-400">{{ 'SUBSCRIPTION_PLANS.CAPS.WRITES' | translate }}</span><span class="font-bold text-slate-700 dark:text-slate-300">₹{{ p.overagePricePerWrite }} {{ 'SUBSCRIPTION_PLANS.PER_CALL' | translate }}</span></div>
        <div class="flex justify-between"><span class="text-slate-400">{{ 'SUBSCRIPTION_PLANS.CAPS.WORKFLOW' | translate }}</span><span class="font-bold text-slate-700 dark:text-slate-300">₹{{ p.overagePricePerWorkflowAction }} {{ 'SUBSCRIPTION_PLANS.PER_CALL' | translate }}</span></div>
        <div class="flex justify-between"><span class="text-slate-400">{{ 'SUBSCRIPTION_PLANS.CAPS.USERS' | translate }}</span><span class="font-bold text-slate-700 dark:text-slate-300">₹{{ p.overagePricePerUser }} {{ 'SUBSCRIPTION_PLANS.PER_USER' | translate }}</span></div>
      </div>

      <p *ngIf="p.billingModel === 'CUSTOM'" class="text-[11px] text-slate-400 italic">
        {{ 'SUBSCRIPTION_PLANS.CUSTOM_HINT' | translate }}
      </p>

      <div class="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800 mt-auto">
        <ng-container *appHasPermission="['subscription-plans', 'update']">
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

  <div class="card p-5 space-y-4">
    <div>
      <h2 class="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
        <i class="pi pi-calculator text-primary-500"></i> {{ 'SUBSCRIPTION_PLANS.ESTIMATOR.TITLE' | translate }}
      </h2>
      <p class="text-xs text-slate-400 mt-0.5">{{ 'SUBSCRIPTION_PLANS.ESTIMATOR.SUBTITLE' | translate }}</p>
    </div>

    <div class="grid grid-cols-2 md:grid-cols-6 gap-3">
      <div class="form-group !mb-0">
        <label>{{ 'SUBSCRIPTION_PLANS.CAPS.BRANCHES' | translate }}</label>
        <input type="number" min="0" [(ngModel)]="simBranches" [ngModelOptions]="{standalone:true}" />
      </div>
      <div class="form-group !mb-0">
        <label>{{ 'SUBSCRIPTION_PLANS.CAPS.USERS' | translate }}</label>
        <input type="number" min="0" [(ngModel)]="simUsers" [ngModelOptions]="{standalone:true}" />
      </div>
      <div class="form-group !mb-0">
        <label>{{ 'SUBSCRIPTION_PLANS.CAPS.READS' | translate }}</label>
        <input type="number" min="0" step="1000" [(ngModel)]="simReads" [ngModelOptions]="{standalone:true}" />
      </div>
      <div class="form-group !mb-0">
        <label>{{ 'SUBSCRIPTION_PLANS.CAPS.WRITES' | translate }}</label>
        <input type="number" min="0" step="100" [(ngModel)]="simWrites" [ngModelOptions]="{standalone:true}" />
      </div>
      <div class="form-group !mb-0">
        <label>{{ 'SUBSCRIPTION_PLANS.CAPS.WORKFLOW' | translate }}</label>
        <input type="number" min="0" step="10" [(ngModel)]="simWorkflow" [ngModelOptions]="{standalone:true}" />
      </div>
      <div class="form-group !mb-0">
        <label>{{ 'SUBSCRIPTION_PLANS.ESTIMATOR.CYCLE_LABEL' | translate }}</label>
        <select [(ngModel)]="simCycle" [ngModelOptions]="{standalone:true}">
          <option value="MONTHLY">{{ 'SUBSCRIPTION_PLANS.ESTIMATOR.CYCLE_MONTHLY' | translate }}</option>
          <option value="QUARTERLY">{{ 'SUBSCRIPTION_PLANS.ESTIMATOR.CYCLE_QUARTERLY' | translate }}</option>
          <option value="ANNUAL">{{ 'SUBSCRIPTION_PLANS.ESTIMATOR.CYCLE_ANNUAL' | translate }}</option>
        </select>
      </div>
    </div>

    <div class="overflow-x-auto">
      <table class="w-full text-xs">
        <thead>
          <tr class="text-left text-slate-400 border-b border-slate-100 dark:border-slate-800">
            <th class="py-2 pr-3 font-bold uppercase tracking-widest text-[10px]">{{ 'SUBSCRIPTION_PLANS.FORM.NAME' | translate }}</th>
            <th class="py-2 pr-3 font-bold uppercase tracking-widest text-[10px]">{{ 'SUBSCRIPTION_PLANS.ESTIMATOR.BASE' | translate }}</th>
            <th class="py-2 pr-3 font-bold uppercase tracking-widest text-[10px]">{{ 'SUBSCRIPTION_PLANS.ESTIMATOR.OVERAGE' | translate }}</th>
            <th class="py-2 pr-3 font-bold uppercase tracking-widest text-[10px]">{{ 'SUBSCRIPTION_PLANS.ESTIMATOR.TOTAL' | translate }}</th>
            <th class="py-2 font-bold uppercase tracking-widest text-[10px]">{{ 'SUBSCRIPTION_PLANS.ESTIMATOR.PER_MONTH' | translate }}</th>
          </tr>
        </thead>
        <tbody>
          <tr *ngFor="let p of activePlansForEstimate()" class="border-b border-slate-50 dark:border-slate-800/50"
              [class.bg-green-50]="p.id === cheapestPlanId()" [class.dark:bg-green-900/10]="p.id === cheapestPlanId()">
            <td class="py-2.5 pr-3 whitespace-nowrap">
              <span class="font-bold text-slate-700 dark:text-slate-200">{{ p.name }}</span>
              <span class="badge text-[9px] ml-1">{{ p.code }}</span>
              <i *ngIf="p.id === cheapestPlanId()" class="pi pi-star-fill text-amber-400 text-[10px] ml-1" [title]="'SUBSCRIPTION_PLANS.ESTIMATOR.BEST_FIT' | translate"></i>
            </td>
            <td class="py-2.5 pr-3 text-slate-500">
              ₹{{ estimateFor(p).base | number }}
              <span *ngIf="estimateFor(p).promotion as promo" class="block text-[10px] text-emerald-500 font-semibold">
                {{ promo.code }} · -₹{{ estimateFor(p).discountAmount | number }}
              </span>
            </td>
            <td class="py-2.5 pr-3 text-slate-500">₹{{ estimateFor(p).overage | number }}</td>
            <td class="py-2.5 pr-3 font-bold text-slate-900 dark:text-white">₹{{ estimateFor(p).total | number }}</td>
            <td class="py-2.5 font-bold text-primary-600 dark:text-primary-400">₹{{ estimateFor(p).perMonth | number }}</td>
          </tr>
        </tbody>
      </table>
      <p *ngIf="!activePlansForEstimate().length" class="text-xs text-slate-400 text-center py-4">{{ 'SUBSCRIPTION_PLANS.NO_DESCRIPTION' | translate }}</p>
    </div>
    <p class="text-[11px] text-slate-400 italic">{{ 'SUBSCRIPTION_PLANS.ESTIMATOR.DISCLAIMER' | translate }}</p>
  </div>
</div>

<!-- Create / Edit Modal -->
<p-dialog [(visible)]="showDialog" [modal]="true" appendTo="body" position="center"
          [style]="{ width: '680px', maxWidth: '98vw' }"
          [showHeader]="false" contentStyleClass="p-0 bg-transparent">
  <div *ngIf="showDialog" class="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden animate-scale-in">

    <div class="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-800/30">
      <div class="flex items-center gap-3">
        <div class="w-9 h-9 rounded-xl bg-primary-50 dark:bg-primary-900/30 flex items-center justify-center">
          <i class="pi pi-credit-card text-primary-600 dark:text-primary-400"></i>
        </div>
        <div>
          <h3 class="font-bold text-slate-900 dark:text-white text-base">{{ (editing ? 'SUBSCRIPTION_PLANS.EDIT_TITLE' : 'SUBSCRIPTION_PLANS.ADD_TITLE') | translate }}</h3>
          <p class="text-xs text-slate-400">{{ editing ? (editing.code + ' · ' + editing.name) : ('SUBSCRIPTION_PLANS.ADD_SUBTITLE' | translate) }}</p>
        </div>
      </div>
      <button (click)="showDialog = false" class="btn-icon w-8 h-8 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700">
        <i class="pi pi-times text-sm"></i>
      </button>
    </div>

    <form [formGroup]="form" (ngSubmit)="save()" class="p-6 space-y-5 max-h-[70vh] overflow-y-auto modal-scrollbar">

      <div>
        <label class="text-xs font-bold text-slate-500 uppercase tracking-widest mb-2 block">{{ 'SUBSCRIPTION_PLANS.FORM.BILLING_MODEL' | translate }}</label>
        <div class="grid grid-cols-3 gap-2">
          <button type="button" *ngFor="let m of billingModels" (click)="form.get('billingModel')?.setValue(m)"
                  class="px-2 py-2.5 rounded-xl text-xs font-bold border-2 transition-all text-center"
                  [class.border-primary-500]="form.get('billingModel')?.value === m" [class.bg-primary-50]="form.get('billingModel')?.value === m"
                  [class.dark:bg-primary-900/20]="form.get('billingModel')?.value === m" [class.text-primary-700]="form.get('billingModel')?.value === m"
                  [class.dark:text-primary-300]="form.get('billingModel')?.value === m" [class.border-slate-200]="form.get('billingModel')?.value !== m"
                  [class.dark:border-slate-700]="form.get('billingModel')?.value !== m" [class.text-slate-500]="form.get('billingModel')?.value !== m">
            {{ billingModelLabel(m) }}
          </button>
        </div>
        <p class="text-[11px] text-slate-400 mt-2">{{ billingModelHint(form.get('billingModel')?.value) }}</p>
      </div>

      <div class="grid grid-cols-2 gap-4">
        <div class="form-group !mb-0">
          <label>{{ 'SUBSCRIPTION_PLANS.FORM.NAME' | translate }} <span class="text-red-500">*</span></label>
          <input type="text" formControlName="name" placeholder="Gold" [class.border-red-400]="isInvalid('name')" />
          <p *ngIf="isInvalid('name')" class="text-xs text-red-500 mt-1">{{ errorMsg('name', 'Name') }}</p>
        </div>
        <div class="form-group !mb-0">
          <label>{{ 'SUBSCRIPTION_PLANS.FORM.CODE' | translate }} <span class="text-red-500">*</span>
            <span class="text-[10px] text-slate-400 font-normal ml-1">{{ 'SUBSCRIPTION_PLANS.FORM.CODE_HINT' | translate }}</span>
          </label>
          <input type="text" formControlName="code" placeholder="GOLD" style="text-transform:uppercase"
                 [class.!opacity-50]="!!editing" [attr.readonly]="!!editing ? true : null"
                 [class.border-red-400]="isInvalid('code')" />
          <p *ngIf="isInvalid('code')" class="text-xs text-red-500 mt-1">
            {{ form.get('code')?.errors?.['required'] ? errorMsg('code', 'Code') : 'Uppercase letters, numbers and underscores only (2-50 chars).' }}
          </p>
        </div>
      </div>

      <div class="form-group !mb-0">
        <label>{{ 'SUBSCRIPTION_PLANS.FORM.DESCRIPTION' | translate }}</label>
        <textarea formControlName="description" rows="2" maxlength="500"
                   [placeholder]="'SUBSCRIPTION_PLANS.FORM.DESCRIPTION_PLACEHOLDER' | translate"></textarea>
      </div>

      <div class="form-group !mb-0">
        <label>{{ basePriceLabel(form.get('billingModel')?.value) | translate }} <span class="text-red-500">*</span></label>
        <input type="number" formControlName="basePriceMonthly" min="0" step="0.01" [class.border-red-400]="isInvalid('basePriceMonthly')" />
        <p *ngIf="isInvalid('basePriceMonthly')" class="text-xs text-red-500 mt-1">{{ errorMsg('basePriceMonthly', 'Base Price') }}</p>
      </div>

      <div *ngIf="form.get('billingModel')?.value === 'TIERED'">
        <p class="text-xs font-bold text-slate-500 uppercase tracking-widest mb-2">{{ 'SUBSCRIPTION_PLANS.FORM.INCLUDED_CAPS' | translate }}</p>
        <div class="grid grid-cols-3 gap-3">
          <div class="form-group !mb-0"><label>{{ 'SUBSCRIPTION_PLANS.CAPS.BRANCHES' | translate }}</label><input type="number" formControlName="includedBranches" min="0" /></div>
          <div class="form-group !mb-0"><label>{{ 'SUBSCRIPTION_PLANS.CAPS.USERS' | translate }}</label><input type="number" formControlName="includedUsers" min="0" /></div>
          <div class="form-group !mb-0"><label>{{ 'SUBSCRIPTION_PLANS.CAPS.SESSIONS' | translate }}</label><input type="number" formControlName="includedConcurrentSessions" min="0" /></div>
          <div class="form-group !mb-0">
            <label>{{ 'SUBSCRIPTION_PLANS.CAPS.READS' | translate }}</label>
            <input type="number" formControlName="includedReadsPerMonth" min="0" />
          </div>
          <div class="form-group !mb-0">
            <label>{{ 'SUBSCRIPTION_PLANS.CAPS.WRITES' | translate }}</label>
            <input type="number" formControlName="includedWritesPerMonth" min="0" />
          </div>
          <div class="form-group !mb-0">
            <label>{{ 'SUBSCRIPTION_PLANS.CAPS.WORKFLOW' | translate }}</label>
            <input type="number" formControlName="includedWorkflowActionsPerMonth" min="0" />
          </div>
        </div>
        <p class="text-[11px] text-slate-400 mt-2">{{ 'SUBSCRIPTION_PLANS.FORM.TIER_EXPLAINER' | translate }}</p>
      </div>

      <div *ngIf="form.get('billingModel')?.value !== 'CUSTOM'">
        <p class="text-xs font-bold text-slate-500 uppercase tracking-widest mb-2">{{ 'SUBSCRIPTION_PLANS.FORM.OVERAGE_RATES' | translate }}</p>
        <p class="text-[11px] text-slate-400 mb-2">
          {{ (form.get('billingModel')?.value === 'PAY_AS_YOU_GO' ? 'SUBSCRIPTION_PLANS.FORM.PAYG_RATE_HINT' : 'SUBSCRIPTION_PLANS.FORM.OVERAGE_HINT') | translate }}
        </p>
        <div class="grid grid-cols-3 gap-3">
          <div class="form-group !mb-0">
            <label>{{ 'SUBSCRIPTION_PLANS.CAPS.BRANCHES' | translate }} <span class="text-[9px] text-slate-400 font-normal">{{ 'SUBSCRIPTION_PLANS.PER_BRANCH' | translate }}</span></label>
            <input type="number" formControlName="overagePricePerBranch" min="0" step="0.01" />
          </div>
          <div class="form-group !mb-0">
            <label>{{ 'SUBSCRIPTION_PLANS.CAPS.USERS' | translate }} <span class="text-[9px] text-slate-400 font-normal">{{ 'SUBSCRIPTION_PLANS.PER_USER' | translate }}</span></label>
            <input type="number" formControlName="overagePricePerUser" min="0" step="0.01" />
          </div>
          <div></div>
          <div class="form-group !mb-0">
            <label>{{ 'SUBSCRIPTION_PLANS.CAPS.READS' | translate }} <span class="text-[9px] text-slate-400 font-normal">{{ 'SUBSCRIPTION_PLANS.PER_CALL' | translate }}</span></label>
            <input type="number" formControlName="overagePricePerRead" min="0" step="0.0001" />
          </div>
          <div class="form-group !mb-0">
            <label>{{ 'SUBSCRIPTION_PLANS.CAPS.WRITES' | translate }} <span class="text-[9px] text-slate-400 font-normal">{{ 'SUBSCRIPTION_PLANS.PER_CALL' | translate }}</span></label>
            <input type="number" formControlName="overagePricePerWrite" min="0" step="0.01" />
          </div>
          <div class="form-group !mb-0">
            <label>{{ 'SUBSCRIPTION_PLANS.CAPS.WORKFLOW' | translate }} <span class="text-[9px] text-slate-400 font-normal">{{ 'SUBSCRIPTION_PLANS.PER_CALL' | translate }}</span></label>
            <input type="number" formControlName="overagePricePerWorkflowAction" min="0" step="0.01" />
          </div>
        </div>
      </div>

      <p *ngIf="form.get('billingModel')?.value === 'CUSTOM'" class="text-[11px] text-slate-400 italic">
        {{ 'SUBSCRIPTION_PLANS.CUSTOM_HINT' | translate }}
      </p>

      <div class="flex justify-end gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
        <button type="button" (click)="showDialog = false" class="btn-secondary px-4 py-2 text-sm">{{ 'COMMON.ACTIONS.CANCEL' | translate }}</button>
        <button type="submit" [disabled]="saving() || form.invalid" class="btn-primary px-5 py-2 text-sm gap-2">
          <i *ngIf="saving()" class="pi pi-spin pi-spinner text-xs"></i>
          <i *ngIf="!saving()" class="pi pi-check text-xs"></i>
          {{ (saving() ? 'COMMON.ACTIONS.SAVING' : 'SUBSCRIPTION_PLANS.SAVE_BTN') | translate }}
        </button>
      </div>
    </form>
  </div>
</p-dialog>

<app-confirm-modal
  [(visible)]="showToggleConfirm"
  [isProcessing]="isToggling()"
  [title]="(pendingToggle?.isActive ? 'SUBSCRIPTION_PLANS.RETIRE_TITLE' : 'SUBSCRIPTION_PLANS.REACTIVATE_TITLE') | translate"
  [confirmText]="(pendingToggle?.isActive ? 'SUBSCRIPTION_PLANS.RETIRE_CONFIRM' : 'SUBSCRIPTION_PLANS.REACTIVATE_CONFIRM') | translate"
  [processingText]="'COMMON.ACTIONS.SAVING' | translate"
  (confirm)="confirmToggleActive()">
  {{ (pendingToggle?.isActive ? 'SUBSCRIPTION_PLANS.RETIRE_BODY' : 'SUBSCRIPTION_PLANS.REACTIVATE_BODY') | translate:{ name: pendingToggle?.name } }}
</app-confirm-modal>
  `,
})
export class SubscriptionPlansComponent implements OnInit, OnDestroy {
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
  });

  ngOnInit() { this.load(); this.loadPromotions(); }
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

  openDialog(p?: SubscriptionPlan) {
    this.editing = p ?? null;
    this.form.reset({
      billingModel: 'TIERED', basePriceMonthly: 0, includedBranches: 0, includedUsers: 0, includedConcurrentSessions: 0,
      includedReadsPerMonth: 0, includedWritesPerMonth: 0, includedWorkflowActionsPerMonth: 0,
      overagePricePerBranch: 0, overagePricePerUser: 0, overagePricePerRead: 0, overagePricePerWrite: 0, overagePricePerWorkflowAction: 0,
    });
    if (p) this.form.patchValue(p);
    this.showDialog = true;
    this.cdr.detectChanges();
  }

  save() {
    if (this.form.invalid) { this.form.markAllAsTouched(); this.cdr.detectChanges(); scrollToFirstInvalidField(document.body); return; }
    this.saving.set(true);
    const val = this.form.getRawValue();
    const { code, ...updateVal } = val as any;
    const obs = this.editing
      ? this.plansService.update(this.editing.id, updateVal)
      : this.plansService.create({ ...val, code: (val.code || '').toUpperCase() } as any);

    obs.pipe(takeUntil(this.destroy$), finalize(() => { this.saving.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.msg.add({ severity: 'success', summary: this.translate.instant('COMMON.SUCCESS'), detail: this.translate.instant('SUBSCRIPTION_PLANS.SAVED') });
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
  // Lets a Super Admin (or whoever's pitching a plan to a prospective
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

  private readonly CYCLE_MONTHS: Record<BillingCycle, number> = { MONTHLY: 1, QUARTERLY: 3, ANNUAL: 12 };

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
