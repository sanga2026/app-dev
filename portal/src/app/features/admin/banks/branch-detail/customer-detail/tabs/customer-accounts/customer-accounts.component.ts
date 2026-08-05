import { Component, Input, OnInit, OnDestroy, inject, signal, ChangeDetectorRef } from '@angular/core';
import { scrollToFirstInvalidField } from '../../../../../../../core/utils/form-scroll.util';
import { CommonModule, DecimalPipe } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { HttpClient } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime } from 'rxjs/operators';
import { DialogModule }      from 'primeng/dialog';
import { TooltipModule } from 'primeng/tooltip';
import { MessageService } from 'primeng/api';
import { HasPermissionDirective } from '../../../../../../../shared/directives/has-permission.directive';
import { StatusBadgeComponent }   from '../../../../../../../shared/components/ui/status-badge/status-badge.component';
import { EmptyStateComponent }    from '../../../../../../../shared/components/ui/empty-state/empty-state.component';
import { LoadingSkeletonComponent } from '../../../../../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { ConfirmModalComponent }  from '../../../../../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { RealtimeService } from '../../../../../../../core/services/realtime.service';
import { AuthService } from '../../../../../../auth/auth.service';
import { formatEnumLabel, isDailyLoanFrequency } from '../../../../../../../shared/utils/format.util';

// ─── Types ─────────────────────────────────────────────────────────────────

const ACCOUNT_TYPES = [
  { value: 'SAVINGS',           label: 'Savings Account'         },
  { value: 'SAVINGS_BASIC',     label: 'Basic Savings (PMJDY)'   },
  { value: 'CURRENT',           label: 'Current Account'         },
  { value: 'FIXED_DEPOSIT',     label: 'Fixed Deposit'           },
  { value: 'RECURRING_DEPOSIT', label: 'Recurring Deposit'       },
  { value: 'NRE_SAVINGS',       label: 'NRE Savings'             },
  { value: 'NRO_SAVINGS',       label: 'NRO Savings'             },
  { value: 'SHARE',             label: 'Share Account'           },
  { value: 'CASH_CREDIT',       label: 'Cash Credit'             },
  { value: 'OVERDRAFT',         label: 'Overdraft'               },
  { value: 'HOME_LOAN',         label: 'Home Loan'               },
  { value: 'PERSONAL_LOAN',     label: 'Personal Loan'           },
  { value: 'AUTO_LOAN',         label: 'Auto / Vehicle Loan'     },
  { value: 'GOLD_LOAN',         label: 'Gold Loan'               },
  { value: 'EDUCATION_LOAN',    label: 'Education Loan'          },
];

const ACCOUNT_STATUSES = [
  { value: 'ACTIVE',          label: 'Active'            },
  { value: 'DORMANT',         label: 'Dormant'           },
  { value: 'INOPERATIVE',     label: 'Inoperative'       },
  { value: 'FROZEN',          label: 'Frozen'            },
  { value: 'BLOCKED',         label: 'Blocked'           },
  { value: 'CLOSED',          label: 'Closed'            },
  { value: 'NPA',             label: 'NPA'               },
  { value: 'UNDER_LITIGATION','label': 'Under Litigation' },
];

const STATUS_BADGE: Record<string, string> = {
  ACTIVE: 'active', DORMANT: 'pending', INOPERATIVE: 'pending',
  FROZEN: 'rejected', BLOCKED: 'rejected', CLOSED: 'inactive',
  NPA: 'rejected', UNDER_LITIGATION: 'rejected',
};

const LOAN_APP_STATUS_BADGE: Record<string, string> = {
  PENDING: 'pending', APPROVED: 'active', REJECTED: 'rejected', DISBURSED: 'active',
};

@Component({
  selector: 'app-customer-accounts',
  standalone: true,
  imports: [
    CommonModule, FormsModule, ReactiveFormsModule, TranslateModule,
    DialogModule, TooltipModule, DecimalPipe,
    HasPermissionDirective, StatusBadgeComponent, EmptyStateComponent, LoadingSkeletonComponent,
    ConfirmModalComponent,
  ],
  providers: [MessageService],
  template: `
    <!-- Header -->
    <div class="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800 mb-5">
      <div>
        <h3 class="text-base font-bold text-slate-900 dark:text-white">
          {{ filterCategory === 'LOAN' ? 'Loan Facilities' : 'Deposit Accounts' }}
        </h3>
        <p class="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
          {{ filterCategory === 'LOAN' ? 'All loan accounts and credit facilities for this customer.' : 'All savings, current and deposit accounts linked to this customer.' }}
        </p>
      </div>
      <ng-container *appHasPermission="['accounting', 'create']">
        <button *ngIf="filterCategory !== 'LOAN'" (click)="openCreateDialog()" class="btn-primary px-4 py-2 text-sm gap-2">
          <i class="pi pi-plus text-xs"></i> Open Account
        </button>
      </ng-container>
      <ng-container *appHasPermission="['loans', 'create']">
        <button *ngIf="filterCategory === 'LOAN'" (click)="openApplyLoanDialog()" class="btn-primary px-4 py-2 text-sm gap-2">
          <i class="pi pi-plus text-xs"></i> {{ 'LOAN_APPLICATION.APPLY_BTN' | translate }}
        </button>
      </ng-container>
    </div>

    <!-- Loan applications in the maker-checker approval pipeline (not yet disbursed accounts) -->
    <div *ngIf="filterCategory === 'LOAN' && loanApplications().length > 0" class="mb-5 space-y-2">
      <p class="text-[11px] font-bold text-slate-400 uppercase tracking-widest mb-1">{{ 'LOAN_APPLICATION.APPLICATIONS_IN_PROGRESS' | translate }}</p>
      <div *ngFor="let app of loanApplications()"
           (click)="openLoanDetail(app)"
           class="flex items-center gap-3 p-3.5 rounded-xl border border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 cursor-pointer hover:border-primary-300 dark:hover:border-primary-700 transition-colors">
        <div class="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
             [class]="getTypeIconBg(app.loanType)">
          <i class="pi text-sm" [class]="getTypeIcon(app.loanType)"></i>
        </div>
        <div class="flex-1 min-w-0">
          <p class="text-sm font-bold text-slate-900 dark:text-white">{{ app.loanType }} &middot; {{ app.loanAmount | number:'1.2-2' }}</p>
          <p class="text-[11px] text-slate-400">Applied {{ app.createdAt | date:'mediumDate' }}</p>
          <p *ngIf="app.status === 'REJECTED' && app.rejectionReason" class="text-[11px] text-red-500 mt-0.5">Reason: {{ app.rejectionReason }}</p>
        </div>
        <app-status-badge [status]="LOAN_APP_STATUS_BADGE[app.status] || 'custom'" [label]="app.status"></app-status-badge>
        <i class="pi pi-chevron-right text-slate-300 text-xs shrink-0"></i>
      </div>
    </div>

    <app-loading-skeleton *ngIf="loading()" [lines]="4"></app-loading-skeleton>

    <app-empty-state *ngIf="!loading() && displayAccounts.length === 0"
                     icon="pi-wallet"
                     title="No Accounts"
                     message="This customer has no bank accounts. Open one using the button above.">
    </app-empty-state>

    <!-- Account cards grid -->
    <div *ngIf="!loading() && displayAccounts.length > 0"
         class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">

      <div *ngFor="let acc of displayAccounts"
           class="card p-5 flex flex-col gap-3 cursor-pointer hover:shadow-card-md transition-all duration-200"
           (click)="openDetail(acc)">

        <!-- Card header -->
        <div class="flex items-start justify-between">
          <div class="flex items-center gap-3">
            <div class="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                 [class]="getTypeIconBg(acc.accountType)">
              <i class="pi text-base" [class]="getTypeIcon(acc.accountType)"></i>
            </div>
            <div>
              <p class="text-sm font-bold text-slate-900 dark:text-white leading-none">
                {{ getTypeLabel(acc.accountType) }}
              </p>
              <p class="text-[11px] font-mono text-slate-400 mt-0.5">{{ acc.accountNumber }}</p>
            </div>
          </div>
          <app-status-badge [status]="STATUS_BADGE[acc.status] || 'custom'"
                            [label]="acc.status"></app-status-badge>
        </div>

        <!-- Balance -->
        <div class="bg-slate-50 dark:bg-slate-800/40 rounded-xl px-4 py-3">
          <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">
            {{ isLoanAccountType(acc.accountType) ? 'Outstanding Loan Amount' : 'Available Balance' }}
          </p>
          <p class="text-2xl font-black text-slate-900 dark:text-white">
            <span class="text-base font-semibold mr-1">{{ acc.currency || 'INR' }}</span>
            {{ (isLoanAccountType(acc.accountType) ? acc.totalOutstanding : acc.availableBalance) | number:'1.2-2' }}
          </p>
          <p *ngIf="acc.lienAmount > 0" class="text-[11px] text-amber-600 dark:text-amber-400 mt-1 flex items-center gap-1">
            <i class="pi pi-lock text-[9px]"></i> Lien: {{ acc.currency }} {{ acc.lienAmount | number:'1.2-2' }}
          </p>
        </div>

        <!-- Key details -->
        <div *ngIf="!isLoanAccountType(acc.accountType)" class="grid grid-cols-2 gap-2 text-xs">
          <div *ngIf="acc.interestRate">
            <p class="text-slate-400 font-medium">Interest Rate</p>
            <p class="font-bold text-slate-800 dark:text-slate-200">{{ acc.interestRate }}% p.a.</p>
          </div>
          <div *ngIf="acc.minimumBalance > 0">
            <p class="text-slate-400 font-medium">Min Balance</p>
            <p class="font-bold text-slate-800 dark:text-slate-200">₹ {{ acc.minimumBalance | number:'1.0-0' }}</p>
          </div>
          <div *ngIf="acc.maturityDate">
            <p class="text-slate-400 font-medium">Maturity</p>
            <p class="font-bold text-slate-800 dark:text-slate-200">{{ acc.maturityDate | date:'mediumDate' }}</p>
          </div>
          <div *ngIf="acc.ifscCode">
            <p class="text-slate-400 font-medium">IFSC</p>
            <p class="font-bold font-mono text-slate-800 dark:text-slate-200">{{ acc.ifscCode }}</p>
          </div>
        </div>

        <!-- Key details — loan-specific -->
        <div *ngIf="isLoanAccountType(acc.accountType)" class="grid grid-cols-2 gap-2 text-xs">
          <div *ngIf="acc.interestRate">
            <p class="text-slate-400 font-medium">Interest Rate</p>
            <p class="font-bold text-slate-800 dark:text-slate-200">{{ acc.interestRate }}% p.a.</p>
          </div>
          <div *ngIf="acc.dueDate">
            <p class="text-slate-400 font-medium">Due Date</p>
            <p class="font-bold text-slate-800 dark:text-slate-200" [class.text-red-500]="acc.isOverdue">
              {{ acc.dueDate | date:'mediumDate' }}{{ acc.isOverdue ? ' — Overdue' : '' }}
            </p>
          </div>
          <div *ngIf="acc.processingFeeCharged > 0">
            <p class="text-slate-400 font-medium">Processing Fee</p>
            <p class="font-bold text-slate-800 dark:text-slate-200">₹ {{ acc.processingFeeCharged | number:'1.0-0' }}</p>
          </div>
          <div *ngIf="acc.penalInterestRate > 0">
            <p class="text-slate-400 font-medium">Penal Rate (overdue)</p>
            <p class="font-bold text-slate-800 dark:text-slate-200">+{{ acc.penalInterestRate }}% p.a.</p>
          </div>
        </div>

        <!-- Actions -->
        <div class="flex items-center justify-end gap-1 pt-2 border-t border-slate-100 dark:border-slate-800">
          <ng-container *appHasPermission="['accounting', 'update']">
            <button type="button" (click)="openEditDialog(acc); $event.stopPropagation()"
                    class="btn-ghost btn-icon w-8 h-8 rounded-lg text-slate-400
                           hover:text-primary-600 hover:bg-primary-50 dark:hover:bg-primary-900/20">
              <i class="pi pi-pencil text-sm"></i>
            </button>
            <button type="button" (click)="openStatusDialog(acc); $event.stopPropagation()"
                    class="btn-ghost btn-icon w-8 h-8 rounded-lg text-slate-400
                           hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-900/20"
                    title="Change Status">
              <i class="pi pi-sliders-h text-sm"></i>
            </button>
          </ng-container>
          <ng-container *appHasPermission="['accounting', 'delete']">
            <button *ngIf="acc.status === 'CLOSED' && acc.currentBalance === 0"
                    type="button" (click)="deleteAccount(acc); $event.stopPropagation()"
                    class="btn-ghost btn-icon w-8 h-8 rounded-lg text-slate-400
                           hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20"
                    title="Delete (closed zero-balance only)">
              <i class="pi pi-trash text-sm"></i>
            </button>
          </ng-container>
        </div>
      </div>
    </div>

    <!-- ── CREATE / EDIT DIALOG ──────────────────────────────────────── -->
    <p-dialog [(visible)]="showFormDialog" [modal]="true" appendTo="body" position="center"
              [style]="{ width: '600px', maxWidth: '98vw', maxHeight: '92vh' }"
              [showHeader]="false" contentStyleClass="p-0 bg-transparent">
      <div *ngIf="showFormDialog"
           class="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 animate-scale-in flex flex-col"
           style="max-height:90vh">

        <!-- Fixed header -->
        <div class="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-800/30 shrink-0 rounded-t-2xl">
          <div class="flex items-center gap-3">
            <div class="w-9 h-9 rounded-xl bg-primary-50 dark:bg-primary-900/30 flex items-center justify-center">
              <i class="pi pi-wallet text-primary-600 dark:text-primary-400"></i>
            </div>
            <h3 class="text-base font-bold text-slate-900 dark:text-white">
              {{ editing ? 'Edit Account' : 'Open New Account' }}
            </h3>
          </div>
          <button (click)="showFormDialog = false"
                  class="btn-icon w-8 h-8 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700">
            <i class="pi pi-times text-sm"></i>
          </button>
        </div>

        <!-- Save error — pinned right under the header, above the scrollable
             body, so it's visible immediately instead of requiring a scroll
             down past a potentially long form to notice it. -->
        <div *ngIf="saveError" class="mx-6 mt-4 flex items-start gap-2.5 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-900/20 px-4 py-3 shrink-0">
          <i class="pi pi-exclamation-triangle text-red-500 text-sm mt-0.5 shrink-0"></i>
          <p class="text-sm text-red-700 dark:text-red-300 flex-1">{{ saveError }}</p>
          <button type="button" (click)="saveError = null" class="text-red-400 hover:text-red-600 shrink-0">
            <i class="pi pi-times text-xs"></i>
          </button>
        </div>

        <!-- Scrollable form body -->
        <form [formGroup]="form" (ngSubmit)="saveAccount()"
              class="overflow-y-auto flex-1 modal-scrollbar p-6 space-y-4">

          <!-- ── CREATE: Product selector (REQUIRED) ─── -->
          <ng-container *ngIf="!editing">

            <div class="form-group">
              <label class="flex items-center gap-1.5 mb-2">
                <i class="pi pi-th-large text-primary-500 text-xs"></i>
                Account Product <span class="text-red-500">*</span>
              </label>

              <!-- Product cards grid -->
              <div *ngIf="products().length === 0"
                   class="text-center py-6 text-slate-400 text-sm">
                <i class="pi pi-th-large text-2xl mb-2 block"></i>
                No active products defined for this bank. Ask your Bank Admin or Platform Admin to create one first.
              </div>

              <div *ngIf="products().length > 0" class="space-y-2">
                <!-- Category filter mini-tabs -->
                <div class="flex gap-1 mb-3">
                  <button *ngFor="let cat of ['ALL','DEPOSIT']" type="button"
                          (click)="filterCat = cat"
                          class="px-3 py-1 rounded-lg text-xs font-semibold transition-all"
                          [class.bg-primary-600]="filterCat === cat"
                          [class.text-white]="filterCat === cat"
                          [class.bg-slate-100]="filterCat !== cat"
                          [class.dark:bg-slate-800]="filterCat !== cat"
                          [class.text-slate-500]="filterCat !== cat">
                    {{ cat === 'ALL' ? 'All' : '💰 Deposits' }}
                  </button>
                </div>

                <div class="grid grid-cols-1 gap-2 max-h-52 overflow-y-auto modal-scrollbar pr-1">
                  <button *ngFor="let p of getFilteredProducts()" type="button"
                          (click)="onProductSelect(p.id)"
                          class="flex items-center gap-3 p-3 rounded-xl border-2 text-left transition-all"
                          [class.border-primary-500]="form.get('productId')?.value === p.id"
                          [class.bg-primary-50]="form.get('productId')?.value === p.id"
                          [class.dark:bg-primary-900\/20]="form.get('productId')?.value === p.id"
                          [class.border-slate-200]="form.get('productId')?.value !== p.id"
                          [class.dark:border-slate-700]="form.get('productId')?.value !== p.id"
                          [class.hover:border-primary-300]="form.get('productId')?.value !== p.id">
                    <div class="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                         [class]="getTypeIconBg(p.accountType)">
                      <i class="pi text-sm" [class]="getTypeIcon(p.accountType)"></i>
                    </div>
                    <div class="flex-1 min-w-0">
                      <p class="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">{{ p.productName }}</p>
                      <div class="flex items-center gap-2 mt-0.5">
                        <span class="font-mono text-[10px] text-primary-600 bg-primary-50 dark:bg-primary-900/30 px-1.5 py-0.5 rounded">{{ p.productCode }}</span>
                        <span *ngIf="p.interestRate" class="text-[10px] text-slate-400">{{ p.interestRate }}% p.a.</span>
                        <span *ngIf="p.minimumBalance > 0" class="text-[10px] text-slate-400">MAB ₹{{ p.minimumBalance | number:'1.0-0' }}</span>
                      </div>
                    </div>
                    <i *ngIf="form.get('productId')?.value === p.id"
                       class="pi pi-check-circle text-primary-500 text-lg shrink-0"></i>
                  </button>
                </div>
              </div>

              <p *ngIf="!form.get('productId')?.value && form.get('productId')?.touched"
                 class="text-xs text-red-500 mt-1 flex items-center gap-1">
                <i class="pi pi-exclamation-circle text-[10px]"></i>Please select a product.
              </p>
            </div>

            <!-- Selected product summary card -->
            <div *ngIf="selectedProduct"
                 class="rounded-2xl border border-primary-200 dark:border-primary-800/50
                        bg-primary-50/60 dark:bg-primary-900/10 p-4 animate-fade-in-up">
              <p class="text-[10px] font-bold text-primary-600 uppercase tracking-widest mb-3 flex items-center gap-2">
                <i class="pi pi-info-circle text-[10px]"></i> Product Configuration (from {{ selectedProduct.productCode }})
              </p>
              <div class="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                <div *ngIf="selectedProduct.interestRate">
                  <p class="text-slate-400 font-medium">Interest Rate</p>
                  <p class="font-bold text-slate-800 dark:text-slate-200">{{ selectedProduct.interestRate }}% p.a.</p>
                </div>
                <div *ngIf="selectedProduct.interestPayoutFreq">
                  <p class="text-slate-400 font-medium">Payout</p>
                  <p class="font-bold text-slate-800 dark:text-slate-200">{{ selectedProduct.interestPayoutFreq }}</p>
                </div>
                <div *ngIf="selectedProduct.minimumBalance > 0">
                  <p class="text-slate-400 font-medium">Min Balance</p>
                  <p class="font-bold text-slate-800 dark:text-slate-200">₹{{ selectedProduct.minimumBalance | number:'1.0-0' }}</p>
                </div>
                <div *ngIf="selectedProduct.minimumOpeningAmount > 0">
                  <p class="text-slate-400 font-medium">Min Opening</p>
                  <p class="font-bold text-slate-800 dark:text-slate-200">₹{{ selectedProduct.minimumOpeningAmount | number:'1.0-0' }}</p>
                </div>
                <div *ngIf="selectedProduct.dailyWithdrawalLimit">
                  <p class="text-slate-400 font-medium">Daily Withdrawal</p>
                  <p class="font-bold text-slate-800 dark:text-slate-200">₹{{ selectedProduct.dailyWithdrawalLimit | number:'1.0-0' }}</p>
                </div>
                <div *ngIf="selectedProduct.defaultTenureMonths">
                  <p class="text-slate-400 font-medium">Default Tenure</p>
                  <p class="font-bold text-slate-800 dark:text-slate-200">{{ selectedProduct.defaultTenureMonths }} months</p>
                </div>
                <div *ngIf="selectedProduct.maxLoanAmount">
                  <p class="text-slate-400 font-medium">Max Loan</p>
                  <p class="font-bold text-slate-800 dark:text-slate-200">₹{{ selectedProduct.maxLoanAmount | number:'1.0-0' }}</p>
                </div>
                <div *ngIf="selectedProduct.currency !== 'INR'">
                  <p class="text-slate-400 font-medium">Currency</p>
                  <p class="font-bold text-slate-800 dark:text-slate-200">{{ selectedProduct.currency }}</p>
                </div>
                <!-- Only called out when non-default (Calendar Boundary) —
                     Full Period is the vast majority case and would just be
                     noise here; see accrual-period.util.ts on the backend. -->
                <div *ngIf="selectedProduct.accrualTimingMode === 'CALENDAR_BOUNDARY'">
                  <p class="text-slate-400 font-medium">Interest Posting</p>
                  <p class="font-bold text-slate-800 dark:text-slate-200">Calendar Boundary</p>
                </div>
              </div>
              <p class="text-[11px] text-primary-600 dark:text-primary-400 mt-3 flex items-center gap-1">
                <i class="pi pi-check-circle text-[10px]"></i>
                These values will be applied to the account. You can override maturity date and risk below.
              </p>
            </div>

            <!-- Account-specific overrides (only shown after product is selected) -->
            <ng-container *ngIf="selectedProduct">

              <!-- Opening Date + Maturity Date (FD/RD only — other product
                   types have no maturity concept; offering the field for
                   them let a stray value get saved even though nothing
                   downstream (renew(), the deposit-interest job) ever reads
                   it for a non-FD/RD account, so it was pure dead data. -->
              <div class="grid grid-cols-2 gap-3">
                <div class="form-group">
                  <label>Account Opening Date</label>
                  <input type="date" formControlName="openedAt" />
                </div>
                <div class="form-group" *ngIf="isFdOrRdProduct(selectedProduct)">
                  <label class="inline-flex items-center gap-1.5">
                    Maturity Date
                    <span *ngIf="selectedProduct.defaultTenureMonths" class="text-slate-400 font-normal text-[10px] ml-1">
                      (default {{ selectedProduct.defaultTenureMonths }}m from today)
                    </span>
                    <i class="pi pi-info-circle text-slate-400 text-[11px] cursor-help"
                       [pTooltip]="'TOOLTIPS.MATURITY_DATE' | translate" tooltipPosition="top"></i>
                  </label>
                  <input type="date" formControlName="maturityDate" />
                </div>
              </div>

              <!-- Risk Category -->
              <div class="grid grid-cols-2 gap-3">
                <div class="form-group">
                  <label class="inline-flex items-center gap-1.5">
                    Risk Category
                    <i class="pi pi-info-circle text-slate-400 text-[11px] cursor-help"
                       [pTooltip]="'TOOLTIPS.RISK_CATEGORY' | translate" tooltipPosition="top"></i>
                  </label>
                  <select formControlName="riskCategory">
                    <option value="">— Not Set —</option>
                    <option value="LOW">Low Risk</option>
                    <option value="MEDIUM">Medium Risk</option>
                    <option value="HIGH">High Risk</option>
                  </select>
                </div>
              </div>

              <!-- Nominee -->
              <div class="grid grid-cols-2 gap-3">
                <div class="form-group">
                  <label class="inline-flex items-center gap-1.5">
                    {{ 'ACCOUNTS.NOMINEE_NAME' | translate }}
                    <span class="text-slate-400 font-normal text-[10px]">{{ 'COMMON.FORM.OPTIONAL' | translate }}</span>
                  </label>
                  <input type="text" formControlName="nomineeName" maxlength="100" />
                </div>
                <div class="form-group">
                  <label>{{ 'ACCOUNTS.NOMINEE_RELATIONSHIP' | translate }}</label>
                  <select formControlName="nomineeRelationship">
                    <option value="">— {{ 'COMMON.FORM.NOT_SET' | translate }} —</option>
                    <option value="SPOUSE">Spouse</option>
                    <option value="SON">Son</option>
                    <option value="DAUGHTER">Daughter</option>
                    <option value="FATHER">Father</option>
                    <option value="MOTHER">Mother</option>
                    <option value="SIBLING">Sibling</option>
                    <option value="OTHER">Other</option>
                  </select>
                </div>
              </div>
              <p *ngIf="!form.get('nomineeName')?.value" class="text-[11px] text-amber-600 dark:text-amber-400 flex items-center gap-1">
                <i class="pi pi-exclamation-triangle text-[10px]"></i>
                {{ 'ACCOUNTS.NOMINEE_HINT' | translate }}
              </p>

            </ng-container>
          </ng-container>

          <!-- ── EDIT: only override-able fields ─── -->
          <ng-container *ngIf="editing">

            <!-- Product info (read-only reminder) -->
            <div class="flex items-center gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700">
              <i class="pi pi-th-large text-slate-400 shrink-0"></i>
              <div>
                <p class="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-widest">Account</p>
                <p class="text-sm font-bold text-slate-800 dark:text-slate-200 font-mono">{{ editing.accountNumber }}</p>
              </div>
              <span class="ml-auto badge badge-blue">{{ getTypeLabel(editing.accountType) }}</span>
            </div>

            <!-- Editable fields -->
            <div class="grid grid-cols-2 gap-3">
              <div class="form-group" *ngIf="isFdOrRdProduct(editing)">
                <label class="inline-flex items-center gap-1.5">
                  Maturity Date
                  <i class="pi pi-info-circle text-slate-400 text-[11px] cursor-help"
                     [pTooltip]="'TOOLTIPS.MATURITY_DATE' | translate" tooltipPosition="top"></i>
                </label>
                <input type="date" formControlName="maturityDate" />
              </div>
              <div class="form-group">
                <label class="inline-flex items-center gap-1.5">
                  Risk Category
                  <i class="pi pi-info-circle text-slate-400 text-[11px] cursor-help"
                     [pTooltip]="'TOOLTIPS.RISK_CATEGORY' | translate" tooltipPosition="top"></i>
                </label>
                <select formControlName="riskCategory">
                  <option value="">— Not Set —</option>
                  <option value="LOW">Low Risk</option>
                  <option value="MEDIUM">Medium Risk</option>
                  <option value="HIGH">High Risk</option>
                </select>
              </div>
              <div class="form-group">
                <label>Overdraft Limit (₹) <span class="text-slate-400 font-normal text-[10px] ml-1">(OD/CC)</span></label>
                <div class="relative">
                  <span class="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm font-semibold z-10 pointer-events-none">₹</span>
                  <input type="number" formControlName="overdraftLimit" min="0" style="padding-left:1.8rem!important" />
                </div>
              </div>
              <div class="form-group">
                <label>{{ 'ACCOUNTS.NOMINEE_NAME' | translate }}</label>
                <input type="text" formControlName="nomineeName" maxlength="100" />
              </div>
              <div class="form-group">
                <label>{{ 'ACCOUNTS.NOMINEE_RELATIONSHIP' | translate }}</label>
                <select formControlName="nomineeRelationship">
                  <option value="">— {{ 'COMMON.FORM.NOT_SET' | translate }} —</option>
                  <option value="SPOUSE">Spouse</option>
                  <option value="SON">Son</option>
                  <option value="DAUGHTER">Daughter</option>
                  <option value="FATHER">Father</option>
                  <option value="MOTHER">Mother</option>
                  <option value="SIBLING">Sibling</option>
                  <option value="OTHER">Other</option>
                </select>
              </div>
            </div>

          </ng-container>

          <div class="flex justify-end gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 sticky bottom-0 bg-white dark:bg-slate-900 -mx-6 px-6 pb-1 mt-2">
            <button type="button" (click)="showFormDialog = false" class="btn-secondary px-4 py-2 text-sm">Cancel</button>
            <button type="submit" [disabled]="saving() || (!editing && !form.get('productId')?.value)"
                    class="btn-primary px-5 py-2 text-sm gap-2">
              <i *ngIf="saving()" class="pi pi-spin pi-spinner text-xs"></i>
              <i *ngIf="!saving()" class="pi pi-check text-xs"></i>
              {{ saving() ? 'Saving...' : (editing ? 'Save Changes' : 'Open Account') }}
            </button>
          </div>
        </form>
      </div>
    </p-dialog>

    <!-- ── STATUS DIALOG ──────────────────────────────────────────────── -->
    <p-dialog [(visible)]="showStatusDialog" [modal]="true" appendTo="body" position="center"
              [style]="{ width: '420px' }" [showHeader]="false" contentStyleClass="p-0 bg-transparent">
      <div *ngIf="showStatusDialog"
           class="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden animate-scale-in p-6 space-y-4">
        <h3 class="text-base font-bold text-slate-900 dark:text-white">Update Account Status</h3>
        <p class="text-sm text-slate-500">
          Account: <span class="font-mono font-bold">{{ selectedAccount?.accountNumber }}</span>
        </p>

        <div class="form-group">
          <label>New Status <span class="text-red-500">*</span></label>
          <select [(ngModel)]="newStatus">
            <option *ngFor="let s of accountStatuses" [value]="s.value">{{ s.label }}</option>
          </select>
        </div>

        <div class="form-group">
          <label>Reason Code <span class="text-slate-400 font-normal text-[10px] ml-1">(Optional)</span></label>
          <input type="text" [(ngModel)]="statusReason" placeholder="COURT_ORDER, AML_FLAG, CUSTOMER_REQUEST..." maxlength="30" />
        </div>

        <div *ngIf="newStatus === 'FROZEN' || newStatus === 'BLOCKED'" class="form-group">
          <label>Authority / Reference <span class="text-slate-400 font-normal text-[10px] ml-1">(Optional)</span></label>
          <input type="text" [(ngModel)]="freezeRef" placeholder="Court order no. or authority name" maxlength="100" />
        </div>

        <div class="flex gap-3 pt-2">
          <button type="button" (click)="showStatusDialog = false" class="btn-secondary flex-1 py-2.5 text-sm">Cancel</button>
          <button type="button" (click)="updateStatus()" [disabled]="saving()"
                  class="btn-primary flex-1 py-2.5 text-sm gap-2">
            <i *ngIf="saving()" class="pi pi-spin pi-spinner text-xs"></i>
            Update Status
          </button>
        </div>
      </div>
    </p-dialog>

    <!-- ── APPLY FOR LOAN DIALOG ─────────────────────────────────────── -->
    <p-dialog [(visible)]="showApplyLoanDialog" [modal]="true" appendTo="body" position="center"
              [style]="{ width: '520px', maxWidth: '98vw', maxHeight: '92vh' }"
              [showHeader]="false" contentStyleClass="p-0 bg-transparent">
      <div *ngIf="showApplyLoanDialog"
           class="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 animate-scale-in flex flex-col"
           style="max-height:90vh">

        <!-- Fixed header -->
        <div class="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-800/30 shrink-0 rounded-t-2xl">
          <div class="flex items-center gap-3">
            <div class="w-9 h-9 rounded-xl bg-primary-50 dark:bg-primary-900/30 flex items-center justify-center">
              <i class="pi pi-file text-primary-600 dark:text-primary-400"></i>
            </div>
            <h3 class="text-base font-bold text-slate-900 dark:text-white">{{ 'LOAN_APPLICATION.MODAL_TITLE' | translate }}</h3>
          </div>
          <button (click)="showApplyLoanDialog = false"
                  class="btn-icon w-8 h-8 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700">
            <i class="pi pi-times text-sm"></i>
          </button>
        </div>

        <!-- Error banner — pinned right under the header, above the scrollable
             body, matching the account-open dialog's pattern. -->
        <div *ngIf="loanSaveError" class="mx-6 mt-4 flex items-start gap-2.5 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-900/20 px-4 py-3 shrink-0">
          <i class="pi pi-exclamation-triangle text-red-500 text-sm mt-0.5 shrink-0"></i>
          <p class="text-sm text-red-700 dark:text-red-300 flex-1">{{ loanSaveError }}</p>
          <button type="button" (click)="loanSaveError = null" class="text-red-400 hover:text-red-600 shrink-0">
            <i class="pi pi-times text-xs"></i>
          </button>
        </div>

        <form [formGroup]="loanForm" (ngSubmit)="submitLoanApplication()" class="overflow-y-auto flex-1 modal-scrollbar p-6 space-y-4">

          <div class="form-group">
            <label>{{ 'LOAN_APPLICATION.PRODUCT' | translate }} <span class="text-red-500">*</span></label>

            <div *ngIf="loanProducts.length === 0" class="text-center py-6 text-slate-400 text-sm">
              <i class="pi pi-file text-2xl mb-2 block"></i>
              {{ 'LOAN_APPLICATION.NO_PRODUCTS' | translate }}
            </div>

            <div *ngIf="loanProducts.length > 0" class="grid grid-cols-1 gap-2 max-h-52 overflow-y-auto modal-scrollbar pr-1">
              <button *ngFor="let p of loanProducts" type="button"
                      (click)="onLoanProductChange(p.id)"
                      class="flex items-center gap-3 p-3 rounded-xl border-2 text-left transition-all"
                      [class.border-primary-500]="loanForm.get('productId')?.value === p.id"
                      [class.bg-primary-50]="loanForm.get('productId')?.value === p.id"
                      [class.dark:bg-primary-900\/20]="loanForm.get('productId')?.value === p.id"
                      [class.border-slate-200]="loanForm.get('productId')?.value !== p.id"
                      [class.dark:border-slate-700]="loanForm.get('productId')?.value !== p.id"
                      [class.hover:border-primary-300]="loanForm.get('productId')?.value !== p.id">
                <div class="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 bg-red-50 dark:bg-red-900/30 text-red-600 dark:text-red-400">
                  <i class="pi pi-file text-sm"></i>
                </div>
                <div class="flex-1 min-w-0">
                  <p class="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">{{ p.productName }}</p>
                  <div class="flex items-center gap-2 mt-0.5 flex-wrap">
                    <span class="font-mono text-[10px] text-primary-600 bg-primary-50 dark:bg-primary-900/30 px-1.5 py-0.5 rounded">{{ 'DROPDOWN_VALUES.LOAN_TYPES.' + p.accountType | translate }}</span>
                    <span class="text-[10px] text-slate-400">{{ p.interestRate }}% p.a.</span>
                    <span class="text-[10px] text-slate-400">{{ formatAmountRange(p.minLoanAmount, p.maxLoanAmount) }}</span>
                  </div>
                </div>
                <i *ngIf="loanForm.get('productId')?.value === p.id" class="pi pi-check-circle text-primary-500 text-lg shrink-0"></i>
              </button>
            </div>

            <p *ngIf="!loanForm.get('productId')?.value && loanForm.get('productId')?.touched"
               class="text-xs text-red-500 mt-1 flex items-center gap-1">
              <i class="pi pi-exclamation-circle text-[10px]"></i>{{ 'LOAN_APPLICATION.PRODUCT_REQUIRED_ERROR' | translate }}
            </p>
          </div>

          <!-- Selected product summary — same "from product" pattern as account creation -->
          <div *ngIf="selectedLoanProduct"
               class="rounded-2xl border border-primary-200 dark:border-primary-800/50 bg-primary-50/60 dark:bg-primary-900/10 p-4 animate-fade-in-up">
            <p class="text-[10px] font-bold text-primary-600 uppercase tracking-widest mb-3 flex items-center gap-2">
              <i class="pi pi-info-circle text-[10px]"></i> {{ 'LOAN_APPLICATION.PRODUCT_CONFIG_BANNER' | translate: { code: selectedLoanProduct.productName } }}
            </p>
            <div class="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
              <div>
                <p class="text-slate-400 font-medium">{{ 'LOAN_APPLICATION.INTEREST_RATE' | translate }}</p>
                <p class="font-bold text-slate-800 dark:text-slate-200">{{ selectedLoanProduct.interestRate }}% p.a.</p>
              </div>
              <div>
                <p class="text-slate-400 font-medium">Accrual Frequency</p>
                <p class="font-bold text-slate-800 dark:text-slate-200">{{ formatEnumLabel(selectedLoanProduct.compoundingFreq) }}</p>
              </div>
              <div>
                <p class="text-slate-400 font-medium">{{ 'LOAN_APPLICATION.AMOUNT_RANGE' | translate }}</p>
                <p class="font-bold text-slate-800 dark:text-slate-200">{{ formatAmountRange(selectedLoanProduct.minLoanAmount, selectedLoanProduct.maxLoanAmount) }}</p>
              </div>
              <div>
                <p class="text-slate-400 font-medium">{{ 'LOAN_APPLICATION.TERM_RANGE' | translate }}</p>
                <p class="font-bold text-slate-800 dark:text-slate-200">{{ formatTenureRange(selectedLoanProduct.minTenureMonths, selectedLoanProduct.maxTenureMonths, selectedLoanProduct.compoundingFreq) }}</p>
              </div>
            </div>

            <!-- What will actually happen at disbursement, computed live from
                 the entered amount — so the maker sees real numbers, not just
                 rates, before submitting. -->
            <div *ngIf="loanForm.get('requestedAmount')?.value" class="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs mt-3 pt-3 border-t border-primary-200/50 dark:border-primary-800/30">
              <div>
                <p class="text-slate-400 font-medium">Processing Fee</p>
                <p class="font-bold text-amber-600 dark:text-amber-400">₹{{ computedProcessingFee() | number:'1.2-2' }}</p>
              </div>
              <div>
                <p class="text-slate-400 font-medium">Share Account Credit</p>
                <p class="font-bold text-emerald-600 dark:text-emerald-400">₹{{ computedShareCredit() | number:'1.2-2' }}</p>
              </div>
              <div>
                <p class="text-slate-400 font-medium">Net to Wallet</p>
                <p class="font-bold text-slate-800 dark:text-slate-200">₹{{ computedNetToWallet() | number:'1.2-2' }}</p>
              </div>
              <div *ngIf="computedDueDate() as dueDate">
                <p class="text-slate-400 font-medium inline-flex items-center gap-1">
                  Est. Due Date
                  <i class="pi pi-info-circle text-[9px] cursor-help"
                     [pTooltip]="'TOOLTIPS.LOAN_DUE_DATE_ESTIMATE' | translate" tooltipPosition="top"></i>
                </p>
                <p class="font-bold text-slate-800 dark:text-slate-200">{{ dueDate | date:'mediumDate' }}</p>
              </div>
            </div>
            <p *ngIf="selectedLoanProduct.penalInterestRate > 0" class="text-[11px] text-red-500 mt-2 flex items-center gap-1.5">
              <i class="pi pi-exclamation-triangle text-[10px]"></i>
              +{{ selectedLoanProduct.penalInterestRate }}% p.a. extra interest applies if not repaid by the due date{{ computedDueDate() ? ' (see estimate above)' : '' }}.
            </p>
          </div>

          <!-- Loan Against Deposit: pick the FD/RD securing this loan. The
               deposit keeps earning its own rate untouched — this loan only
               places a lien on it (up to 90% of its balance), never touches
               its interest configuration. -->
          <div *ngIf="isLoanAgainstDeposit" class="form-group">
            <label>Secure Against Deposit <span class="text-red-500">*</span></label>
            <div *ngIf="eligibleDepositAccounts.length === 0" class="text-center py-4 text-slate-400 text-sm">
              No active Fixed/Recurring Deposit accounts found for this customer. Open one first.
            </div>
            <div *ngIf="eligibleDepositAccounts.length > 0" class="grid grid-cols-1 gap-2 max-h-40 overflow-y-auto modal-scrollbar pr-1">
              <button *ngFor="let d of eligibleDepositAccounts" type="button"
                      (click)="loanForm.patchValue({ linkedDepositAccountId: d.id })"
                      class="flex items-center justify-between gap-3 p-3 rounded-xl border-2 text-left transition-all"
                      [class.border-primary-500]="loanForm.get('linkedDepositAccountId')?.value === d.id"
                      [class.bg-primary-50]="loanForm.get('linkedDepositAccountId')?.value === d.id"
                      [class.border-slate-200]="loanForm.get('linkedDepositAccountId')?.value !== d.id"
                      [class.dark:border-slate-700]="loanForm.get('linkedDepositAccountId')?.value !== d.id">
                <div>
                  <p class="text-sm font-bold font-mono text-slate-900 dark:text-slate-100">{{ d.accountNumber }}</p>
                  <p class="text-[10px] text-slate-400">{{ d.accountType }} &middot; ₹{{ d.currentBalance | number:'1.2-2' }} &middot; max borrowable ₹{{ (d.currentBalance * 0.9) | number:'1.2-2' }}</p>
                </div>
                <i *ngIf="loanForm.get('linkedDepositAccountId')?.value === d.id" class="pi pi-check-circle text-primary-500 text-lg shrink-0"></i>
              </button>
            </div>
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div class="form-group">
              <label>{{ 'LOAN_APPLICATION.REQUESTED_AMOUNT' | translate }} <span class="text-red-500">*</span></label>
              <input type="number" formControlName="requestedAmount"
                     [class.border-red-400]="isLoanFieldInvalid('requestedAmount') || (loanForm.get('requestedAmount')?.touched && loanAmountRangeError)" />
              <p *ngIf="isLoanFieldInvalid('requestedAmount')" class="text-xs text-red-500 mt-1">{{ 'LOAN_APPLICATION.MIN_AMOUNT_ERROR' | translate }}</p>
              <p *ngIf="!isLoanFieldInvalid('requestedAmount') && loanForm.get('requestedAmount')?.touched && loanAmountRangeError" class="text-xs text-red-500 mt-1">{{ loanAmountRangeError }}</p>
            </div>
            <div class="form-group">
              <label>{{ (isDailyLoanTenure ? 'LOAN_APPLICATION.TERM_DAYS' : 'LOAN_APPLICATION.TERM_MONTHS') | translate }} <span class="text-red-500">*</span></label>
              <input type="number" formControlName="termInMonths"
                     [class.border-red-400]="isLoanFieldInvalid('termInMonths') || (loanForm.get('termInMonths')?.touched && loanTermRangeError)" />
              <p *ngIf="isLoanFieldInvalid('termInMonths')" class="text-xs text-red-500 mt-1">{{ 'LOAN_APPLICATION.MIN_TERM_ERROR' | translate }}</p>
              <p *ngIf="!isLoanFieldInvalid('termInMonths') && loanForm.get('termInMonths')?.touched && loanTermRangeError" class="text-xs text-red-500 mt-1">{{ loanTermRangeError }}</p>
            </div>
          </div>

          <div class="form-group">
            <label>{{ 'LOAN_APPLICATION.NOTES' | translate }} <span class="text-slate-400 font-normal text-[10px] ml-1">({{ 'COMMON.FORM.OPTIONAL' | translate }})</span></label>
            <textarea formControlName="notes" rows="2" [placeholder]="'LOAN_APPLICATION.NOTES_PLACEHOLDER' | translate"></textarea>
          </div>

          <div class="flex items-center gap-3 p-3 rounded-xl bg-blue-50 dark:bg-blue-900/20 border border-blue-100 dark:border-blue-900/30">
            <i class="pi pi-info-circle text-blue-500 shrink-0"></i>
            <p class="text-xs text-blue-700 dark:text-blue-400">
              {{ 'LOAN_APPLICATION.INFO_BANNER' | translate }}
            </p>
          </div>

          <div class="flex justify-end gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 sticky bottom-0 bg-white dark:bg-slate-900 -mx-6 px-6 pb-1 mt-2">
            <button type="button" (click)="showApplyLoanDialog = false" class="btn-secondary px-4 py-2 text-sm">{{ 'LOAN_APPLICATION.CANCEL_BTN' | translate }}</button>
            <button type="submit" [disabled]="isApplyingLoan" class="btn-primary px-5 py-2 text-sm gap-2">
              <i *ngIf="isApplyingLoan" class="pi pi-spin pi-spinner text-xs"></i>
              <i *ngIf="!isApplyingLoan" class="pi pi-check text-xs"></i>
              {{ (isApplyingLoan ? 'LOAN_APPLICATION.SUBMITTING' : 'LOAN_APPLICATION.SUBMIT_BTN') | translate }}
            </button>
          </div>
        </form>
      </div>
    </p-dialog>

    <!-- ── DELETE CONFIRM MODAL ── matches user-general / account-product-detail pattern ── -->
    <app-confirm-modal
      [(visible)]="showDeleteDialog"
      [isProcessing]="isDeleting"
      title="Delete Account?"
      confirmText="Delete"
      processingText="Deleting..."
      (confirm)="executeDeleteAccount()">
      Are you sure you want to permanently delete account
      <span class="font-bold text-slate-900 dark:text-white">{{ deletingAccount?.accountNumber }}</span>?
      This action cannot be undone.
    </app-confirm-modal>
  `,
})
export class CustomerAccountsComponent implements OnInit, OnDestroy {
  @Input() bankId!: string;
  @Input() branchId!: string;
  @Input() customerId!: string;
  /** When set, pre-filters the account list and hides the category tabs (e.g. 'LOAN' for Loan Facilities tab) */
  @Input() filterCategory: string | null = null;

  private http = inject(HttpClient);
  private fb   = inject(FormBuilder);
  private cdr  = inject(ChangeDetectorRef);
  private msg  = inject(MessageService);
  private translate = inject(TranslateService);
  private realtimeService = inject(RealtimeService);
  private router = inject(Router);
  private authService = inject(AuthService);
  private destroy$ = new Subject<void>();

  loading  = signal(true);
  saving   = signal(false);
  accounts = signal<any[]>([]);
  products = signal<any[]>([]);
  /** Last save failure, shown as a persistent banner in the dialog itself (not just a toast). */
  saveError: string | null = null;

  showFormDialog   = false;
  showStatusDialog = false;
  showDeleteDialog = false;
  deletingAccount: any = null;
  isDeleting = false;
  editing: any     = null;
  selectedAccount: any = null;
  selectedProduct: any = null;   // currently chosen product in create form
  filterCat = 'ALL';             // category filter in product selector

  newStatus   = 'ACTIVE';
  statusReason = '';
  freezeRef    = '';

  readonly accountTypes   = ACCOUNT_TYPES;
  readonly accountStatuses = ACCOUNT_STATUSES;
  readonly STATUS_BADGE   = STATUS_BADGE;
  readonly LOAN_APP_STATUS_BADGE = LOAN_APP_STATUS_BADGE;

  loanApplications = signal<any[]>([]);
  showApplyLoanDialog = false;
  isApplyingLoan = false;
  /** Last save failure, shown as a persistent banner in the loan dialog itself (not just a toast). */
  loanSaveError: string | null = null;
  selectedLoanProduct: any = null;   // currently chosen loan product in the apply form

  readonly formatEnumLabel = formatEnumLabel;

  // A DAILY-accrual product is a short-cycle/daily-collection loan — its
  // term is entered and means DAYS, not months (see isDailyLoanFrequency()).
  get isDailyLoanTenure(): boolean {
    return isDailyLoanFrequency(this.selectedLoanProduct?.compoundingFreq);
  }

  loanForm = this.fb.group({
    loanType:         ['', Validators.required],   // derived from the selected product, not user-editable
    productId:        [null as string | null, Validators.required],
    // Just a structural "must be positive" floor — the REAL minimum (which
    // varies per product, and may not exist at all) is enforced separately
    // by loanAmountRangeError/loanTermRangeError below. A hardcoded
    // Validators.min(1000)/min(6) here used to silently override a
    // product's own (possibly lower, or unconfigured) bounds.
    requestedAmount:  [null as number | null, [Validators.required, Validators.min(1)]],
    termInMonths:     [null as number | null, [Validators.required, Validators.min(1)]],
    linkedDepositAccountId: [null as string | null],
    notes:            [''],
  });

  /** Loan Against Deposit products require picking one of the customer's
   * existing active FD/RD accounts as collateral — reuses the accounts()
   * signal already loaded for the account-cards grid, no new API call. */
  get isLoanAgainstDeposit(): boolean {
    return this.selectedLoanProduct?.accountType === 'LOAN_AGAINST_DEPOSIT';
  }

  get eligibleDepositAccounts(): any[] {
    return this.accounts().filter((a: any) =>
      (a.accountType === 'FIXED_DEPOSIT' || a.accountType === 'RECURRING_DEPOSIT') && a.status === 'ACTIVE');
  }

  loanProducts: any[] = [];

  // Loan products now live in the Account Products catalog (LOAN category)
  // — the same catalog used to open deposit accounts, filtered here to the
  // loan-only rows so the Apply-for-Loan picker and the Open-Account picker
  // stay two views over one product system.
  private loadLoanProducts() {
    this.http.get<any>(`/banks/${this.bankId}/account-products?activeOnly=true`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => { this.loanProducts = (r.data ?? r ?? []).filter((p: any) => p.isActive && p.productCategory === 'LOAN'); this.cdr.detectChanges(); },
        error: () => { this.loanProducts = []; },
      });
  }

  /** Product selected — this is the sole source of loanType/interestRate; the
   * bank's configured products are the only loan types offered, and their
   * amount/tenure bounds are enforced authoritatively by the backend too. */
  onLoanProductChange(productId: string) {
    const product = this.loanProducts.find((p) => p.id === productId);
    this.selectedLoanProduct = product ?? null;
    if (!product) return;
    // accountType (PERSONAL_LOAN/HOME_LOAN/LOAN_AGAINST_DEPOSIT/etc.) is what
    // the backend actually persists as loanType — matches productCode for a
    // product with no subtype, but productCode can carry a "_2" suffix for a
    // second product under the same base type, which wouldn't translate.
    this.loanForm.patchValue({ productId: product.id, loanType: product.accountType, linkedDepositAccountId: null });
    this.cdr.detectChanges();
  }

  // Same FLAT/PERCENTAGE math as the backend's disburseRequest() — computed
  // client-side purely for preview, the server recomputes authoritatively
  // (or applies an explicit override) at actual disbursement time.
  private computeCharge(type: 'FLAT' | 'PERCENTAGE' | null | undefined, value: number | null | undefined): number {
    const amount = Number(this.loanForm.get('requestedAmount')?.value) || 0;
    if (!type || value == null) return 0;
    return Number((type === 'FLAT' ? value : amount * (value / 100)).toFixed(2));
  }

  computedProcessingFee(): number {
    return this.computeCharge(this.selectedLoanProduct?.processingFeeType, this.selectedLoanProduct?.processingFeeValue);
  }

  computedShareCredit(): number {
    return this.computeCharge(this.selectedLoanProduct?.shareCreditType, this.selectedLoanProduct?.shareCreditValue);
  }

  // Mirrors the backend's RENEWABLE_DEPOSIT_TYPES (accounts.service.ts) —
  // maturityDate is only ever read/enforced for these two types, so the
  // field is hidden entirely for anything else instead of accepting a
  // value nothing downstream will ever use.
  isFdOrRdProduct(x: any): boolean {
    return x?.accountType === 'FIXED_DEPOSIT' || x?.accountType === 'RECURRING_DEPOSIT';
  }

  computedNetToWallet(): number {
    const amount = Number(this.loanForm.get('requestedAmount')?.value) || 0;
    return Number((amount - this.computedProcessingFee() - this.computedShareCredit()).toFixed(2));
  }

  // Mirrors MakerCheckerService's disburseRequest() dueDate math exactly,
  // using today as a stand-in for disbursedAt — an estimate, since the real
  // disbursement (and so the real due date) happens later, after approval.
  computedDueDate(): Date | null {
    const term = Number(this.loanForm.get('termInMonths')?.value);
    if (!term || term <= 0) return null;
    const now = new Date();
    return this.isDailyLoanTenure
      ? new Date(now.getTime() + term * 86400000)
      : new Date(now.getFullYear(), now.getMonth() + term, now.getDate());
  }

  get loanAmountRangeError(): string | null {
    const p = this.selectedLoanProduct;
    const amt = this.loanForm.get('requestedAmount')?.value;
    if (!p || amt == null) return null;
    if (p.minLoanAmount != null && amt < Number(p.minLoanAmount)) return `Minimum ₹${p.minLoanAmount} for this product.`;
    if (p.maxLoanAmount != null && amt > Number(p.maxLoanAmount)) return `Maximum ₹${p.maxLoanAmount} for this product.`;
    return null;
  }

  get loanTermRangeError(): string | null {
    const p = this.selectedLoanProduct;
    const term = this.loanForm.get('termInMonths')?.value;
    if (!p || term == null) return null;
    // Both bounds are optional on a product — a null bound means "no limit
    // configured", never a limit of zero. Without the != null guard,
    // Number(null) coerces to 0 and every term/amount would incorrectly
    // fail the ">" check for a product with no configured maximum.
    const unit = isDailyLoanFrequency(p.compoundingFreq) ? 'days' : 'months';
    if (p.minTenureMonths != null && term < Number(p.minTenureMonths)) return `Minimum ${p.minTenureMonths} ${unit} for this product.`;
    if (p.maxTenureMonths != null && term > Number(p.maxTenureMonths)) return `Maximum ${p.maxTenureMonths} ${unit} for this product.`;
    return null;
  }

  /** "₹min – ₹max", or a sensible fallback when either bound is unconfigured
   * (a product can legitimately have no min/max amount set). */
  formatAmountRange(min: number | null | undefined, max: number | null | undefined): string {
    const fmt = (n: number) => '₹' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 });
    if (min != null && max != null) return `${fmt(min)} – ${fmt(max)}`;
    if (min != null) return `${fmt(min)}+`;
    if (max != null) return `Up to ${fmt(max)}`;
    return 'No limit';
  }

  /** Same fallback handling as formatAmountRange(), for tenure bounds.
   * `compoundingFreq` switches the unit to days for a DAILY-accrual loan
   * product — see isDailyLoanFrequency(). */
  formatTenureRange(min: number | null | undefined, max: number | null | undefined, compoundingFreq?: string | null): string {
    const unit = this.translate.instant(isDailyLoanFrequency(compoundingFreq) ? 'BANK_DETAIL.PRODUCTS.METRICS.DAYS' : 'BANK_DETAIL.PRODUCTS.METRICS.MONTHS');
    if (min != null && max != null) return `${min}–${max} ${unit}`;
    if (min != null) return `${min}+ ${unit}`;
    if (max != null) return `Up to ${max} ${unit}`;
    return 'Flexible';
  }

  form = this.fb.group({
    productId:           [''],    // selected product (auto-fills below fields)
    accountType:         ['SAVINGS', Validators.required],
    accountSubtype:      [''],
    currency:            ['INR'],
    interestRate:        [null],
    interestRateType:    ['FIXED'],
    interestPayoutFreq:  ['QUARTERLY'],
    maturityDate:        [''],
    minimumBalance:      [0],
    dailyWithdrawalLimit:  [25000],
    atmDailyLimit:         [10000],
    onlineTxnDailyLimit:   [200000],
    overdraftLimit:        [null],
    riskCategory:          [''],
    openedAt:              [''],
    nomineeName:           [''],
    nomineeRelationship:   [''],
  });

  ngOnInit() {
    if (this.filterCategory) this.filterCat = this.filterCategory;
    this.loadAccounts();
    this.loadProducts();
    if (this.filterCategory === 'LOAN') this.loadLoanApplications();

    // Live: a transaction posted elsewhere (balance change) or an account
    // opened/closed elsewhere refreshes this customer's account cards.
    this.realtimeService.onResource(['accounts', 'transactions'])
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe((event) => {
        if (!event.branchId || event.branchId === this.branchId) this.loadAccounts();
      });

    // Live: a loan application this customer applied for gets approved/rejected/
    // disbursed elsewhere (e.g. from My Tasks) — refresh the applications list,
    // and the account list too since disbursement creates a new loan account.
    if (this.filterCategory === 'LOAN') {
      this.realtimeService.onResource('loans')
        .pipe(debounceTime(500), takeUntil(this.destroy$))
        .subscribe((event) => {
          if (!event.branchId || event.branchId === this.branchId) {
            this.loadLoanApplications();
            this.loadAccounts();
          }
        });
    }

    // Live: someone deactivates/deletes/edits an account product — usually a
    // platform template (bankId null, so every bank's branches are affected)
    // or this bank's own product — while a staff member has the "Open Account"
    // picker sitting open. Re-fetch immediately so a deactivated/deleted
    // product can't keep being offered (or silently used) after the fact.
    this.realtimeService.onResource('account-products')
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe((event) => {
        if (event.bankId && event.bankId !== this.bankId) return;
        this.loadProducts(true);
      });
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  loadAccounts() {
    this.loading.set(true);
    this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}/customers/${this.customerId}/accounts`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading.set(false); this.cdr.detectChanges(); }))
      .subscribe({ next: (r) => { this.accounts.set(r.data ?? r ?? []); this.cdr.detectChanges(); } });
  }

  private readonly loanAccountTypes = [
    'HOME_LOAN','PERSONAL_LOAN','AUTO_LOAN','GOLD_LOAN','EDUCATION_LOAN','CASH_CREDIT','OVERDRAFT',
    'AGRICULTURE_LOAN','MICROFINANCE','CONSUMER_DURABLE_LOAN','TERM_LOAN','WORKING_CAPITAL',
    'TRADE_FINANCE','SYNDICATED_LOAN','BILL_DISCOUNTING','LOAN_AGAINST_DEPOSIT',
  ];

  isLoanAccountType(type: string): boolean {
    return this.loanAccountTypes.includes(type);
  }

  /** Returns accounts filtered by filterCategory (if set as Input), with
   * CLOSED accounts always sunk to the bottom — shared by both the Accounts
   * (deposit) and Loan Facilities tabs, so this one sort covers both.
   * Everything else keeps the backend's original order (a stable sort),
   * just with closed accounts no longer buried among still-relevant ones. */
  get displayAccounts(): any[] {
    const all = this.accounts();
    let filtered = all;
    if (this.filterCategory) {
      const cat = this.filterCategory.toUpperCase();
      if (cat === 'LOAN') filtered = all.filter((a: any) => this.isLoanAccountType(a.accountType));
      else if (cat === 'DEPOSIT') filtered = all.filter((a: any) => !this.isLoanAccountType(a.accountType));
    }
    return [...filtered].sort((a: any, b: any) => (a.status === 'CLOSED' ? 1 : 0) - (b.status === 'CLOSED' ? 1 : 0));
  }

  loadProducts(isLiveUpdate = false) {
    this.http.get<any>(`/banks/${this.bankId}/account-products?activeOnly=true`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => {
          this.products.set(r.data ?? r ?? []);
          // A live update landed while the picker was open with a product
          // already selected — if that product just dropped out of the
          // (still-active) list, it was deactivated/deleted out from under
          // the form. Don't let the user submit against it silently.
          const stillOffered = !this.selectedProduct
            || this.products().some((p: any) => p.id === this.selectedProduct.id);
          if (isLiveUpdate && this.selectedProduct && !stillOffered) {
            this.selectedProduct = null;
            this.form.patchValue({ productId: '' });
            this.msg.add({
              severity: 'warn', summary: 'Product No Longer Available',
              detail: 'The product you had selected was just deactivated or removed — please choose another.',
            });
          }
          this.cdr.detectChanges();
        },
      });
  }

  loadLoanApplications() {
    this.http.get<any>(`/loans/onboarding/search`, {
      params: { customerId: this.customerId, branchId: this.branchId },
    })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r: any) => {
          const apps = r.data ?? r ?? [];
          // A DISBURSED application already has a matching loan account card
          // below — and once that loan is later fully paid off and CLOSED,
          // it's still that same card (now showing CLOSED), never "in
          // progress" again. Excluding only DISBURSED left a settled loan
          // reappearing here after closure — CLOSED is a terminal status
          // just as much as DISBURSED is, just reached one step later.
          this.loanApplications.set(apps.filter((a: any) => a.status !== 'DISBURSED' && a.status !== 'CLOSED'));
          this.cdr.detectChanges();
        },
      });
  }

  openApplyLoanDialog() {
    this.loanForm.reset({ loanType: '', productId: null, requestedAmount: null, termInMonths: null, linkedDepositAccountId: null, notes: '' });
    this.selectedLoanProduct = null;
    this.loanSaveError = null;
    this.loadLoanProducts();
    this.showApplyLoanDialog = true;
  }

  isLoanFieldInvalid(field: string): boolean {
    const c = this.loanForm.get(field);
    return !!(c?.invalid && (c.dirty || c.touched));
  }

  submitLoanApplication() {
    if (this.loanForm.invalid || this.loanAmountRangeError || this.loanTermRangeError) {
      this.loanForm.markAllAsTouched();
      this.cdr.detectChanges();
      scrollToFirstInvalidField(document.body);
      return;
    }
    if (this.isLoanAgainstDeposit && !this.loanForm.get('linkedDepositAccountId')?.value) {
      this.loanSaveError = 'Select the Fixed/Recurring Deposit account securing this loan.';
      this.cdr.detectChanges();
      return;
    }

    this.isApplyingLoan = true;
    this.loanSaveError = null;
    const vals = this.loanForm.getRawValue();
    const payload = {
      loanType:        vals.loanType,
      productId:       vals.productId,
      requestedAmount: vals.requestedAmount,
      interestRate:    this.selectedLoanProduct?.interestRate,
      termInMonths:    vals.termInMonths,
      linkedDepositAccountId: vals.linkedDepositAccountId || undefined,
      notes:           vals.notes || undefined,
      customerId:      this.customerId,
      branchId:        this.branchId,
    };

    this.http.post(`/loans/onboarding/initiate`, payload)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isApplyingLoan = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res: any) => {
          const status = res.status || res.data?.status;
          this.msg.add({
            severity: 'success',
            summary: this.translate.instant(status === 'APPROVED' ? 'LOAN_APPLICATION.TOASTS.AUTO_APPROVED' : 'LOAN_APPLICATION.TOASTS.APPLICATION_SUBMITTED'),
            detail: res.message || this.translate.instant(status === 'APPROVED' ? 'LOAN_APPLICATION.TOASTS.AUTO_APPROVED_DETAIL' : 'LOAN_APPLICATION.TOASTS.PENDING_DETAIL'),
          });
          this.showApplyLoanDialog = false;
          this.loadLoanApplications();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.loanSaveError = m || this.translate.instant('LOAN_APPLICATION.TOASTS.SUBMIT_FAILED');
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: this.loanSaveError as string });
        },
      });
  }

  /** Product selected — auto-fill ALL account fields from the product config */
  onProductSelect(productId: string) {
    const product = this.products().find((p: any) => p.id === productId);
    this.selectedProduct = product ?? null;
    if (!product) return;

    // Auto-fill form with product values
    this.form.patchValue({
      productId:            productId,
      accountType:          product.accountType,
      accountSubtype:       product.accountSubtype ?? '',
      currency:             product.currency       ?? 'INR',
      interestRate:         product.interestRate,
      interestRateType:     product.interestRateType    ?? 'FIXED',
      interestPayoutFreq:   product.interestPayoutFreq  ?? 'QUARTERLY',
      minimumBalance:       product.minimumBalance      ?? 0,
      dailyWithdrawalLimit: product.dailyWithdrawalLimit ?? 25000,
      atmDailyLimit:        product.atmDailyLimit        ?? 10000,
      onlineTxnDailyLimit:  product.onlineTxnDailyLimit  ?? 200000,
      overdraftLimit:       product.overdraftLimit       ?? null,
    });

    // Auto-set maturity date if default tenure is configured
    if (product.defaultTenureMonths) {
      const maturity = new Date();
      maturity.setMonth(maturity.getMonth() + product.defaultTenureMonths);
      this.form.patchValue({ maturityDate: maturity.toISOString().split('T')[0] });
    }

    this.cdr.detectChanges();
  }

  // Loan-category products are deliberately excluded here — every loan-type
  // account in this app is created exclusively via the loan application +
  // disbursement workflow (see Manage Loans), never by opening an account
  // directly. Showing them in this picker was dead-end UX: picking one would
  // open a zero-balance account with no interest accrual, no maker-checker
  // approval, and no connection to the actual loan machinery.
  getFilteredProducts(): any[] {
    const openable = this.products().filter((p: any) => p.productCategory !== 'LOAN');
    if (this.filterCat === 'ALL') return openable;
    return openable.filter((p: any) => p.productCategory === this.filterCat);
  }

  openCreateDialog() {
    this.editing        = null;
    this.selectedProduct = null;
    this.filterCat      = 'ALL';
    // Opening date defaults to today (still freely editable) rather than
    // sitting blank — almost every account is opened the day it's created.
    this.form.reset({ riskCategory: '', openedAt: new Date().toISOString().split('T')[0] });
    this.form.get('accountType')?.enable();
    this.saveError = null;
    this.showFormDialog = true;
  }

  openEditDialog(acc: any) {
    this.editing         = acc;
    this.selectedProduct = null;
    this.form.patchValue({ ...acc });
    this.form.get('accountType')?.disable();
    this.saveError = null;
    this.showFormDialog = true;
  }

  openStatusDialog(acc: any) {
    this.selectedAccount = acc;
    this.newStatus    = acc.status;
    this.statusReason = acc.statusReasonCode ?? '';
    this.freezeRef    = acc.freezeReference  ?? '';
    this.showStatusDialog = true;
  }

  /**
   * Opens the account's own full detail page (Overview + Transactions tabs)
   * instead of the old cramped summary modal — carrying customerId along so
   * that page's "Back" link returns here, straight to the Accounts tab,
   * rather than a generic branch-wide accounts list. `from` mirrors
   * openLoanDetail()'s same reasoning below: without it the sidebar jumps to
   * "Accounts" (or "Banks") since neither route is nested under this page,
   * instead of staying on "Customers" where the click actually happened.
   */
  openDetail(acc: any) {
    const isBranchScoped = !!this.authService.getUserProfile()?.branchId;
    const path = isBranchScoped
      ? ['/branch/accounts', acc.id]
      : ['/banks', this.bankId, 'branches', this.branchId, 'accounts', acc.id];
    const from = isBranchScoped ? '/branch/customers' : '/banks';
    this.router.navigate(path, { queryParams: { customerId: this.customerId, from } });
  }

  /** Loan applications route to a single global detail page (/loans/:id) —
   * no branch-scoped variant, since getLoanDetail() enforces row-level
   * tenant isolation server-side. That page shows the full status,
   * including exactly who it's currently pending approval with.
   * `from` mirrors this page's own sidebar highlight (Customers for a
   * branch-scoped viewer, Banks for the admin drill-down route this
   * component is also mounted under) so clicking through doesn't jump
   * the sidebar to "Loans" — matches the reverse link's convention in
   * loan-application-detail.component.ts's customerLinkQueryParams. */
  openLoanDetail(app: any) {
    const isBranchScoped = !!this.authService.getUserProfile()?.branchId;
    const from = isBranchScoped ? '/branch/customers' : '/banks';
    this.router.navigate(['/loans', app.id], { queryParams: { from } });
  }

  saveAccount() {
    if (this.form.invalid) { this.form.markAllAsTouched(); this.cdr.detectChanges(); scrollToFirstInvalidField(document.body); return; }
    this.saving.set(true);
    this.saveError = null;
    // productId is only accepted on CREATE (UpdateAccountDto doesn't whitelist
    // it — the product an account was opened against is immutable, same as
    // accountType) — it's what lets AccountProductsService refuse to delete a
    // product that's still in use by at least one open account.
    const { productId, ...val } = this.form.getRawValue();
    const createVal: any = { ...val, productId };
    const base = `/banks/${this.bankId}/branches/${this.branchId}/customers/${this.customerId}/accounts`;

    const req = this.editing
      ? this.http.patch(`${base}/${this.editing.id}`, val)
      : this.http.post(base, createVal);

    req.pipe(takeUntil(this.destroy$), finalize(() => { this.saving.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: (r: any) => {
          this.msg.add({ severity: 'success', summary: this.editing ? 'Updated' : 'Account Opened',
            detail: this.editing ? 'Account updated.' : `Account ${(r.data ?? r).accountNumber} opened.` });
          this.showFormDialog = false;
          this.loadAccounts();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          const errorText: string = m || 'Operation failed.';
          this.saveError = errorText;
          this.msg.add({ severity: 'error', summary: 'Error', detail: errorText });
        },
      });
  }

  updateStatus() {
    if (!this.selectedAccount) return;
    this.saving.set(true);
    const payload = { status: this.newStatus, statusReasonCode: this.statusReason || null, freezeReference: this.freezeRef || null };
    this.http.patch(
      `/banks/${this.bankId}/branches/${this.branchId}/customers/${this.customerId}/accounts/${this.selectedAccount.id}/status`,
      payload
    ).pipe(takeUntil(this.destroy$), finalize(() => { this.saving.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.msg.add({ severity: 'success', summary: 'Status Updated', detail: `Account is now ${this.newStatus}.` });
          this.showStatusDialog = false;
          this.loadAccounts();
        },
        error: (err) => this.msg.add({ severity: 'error', summary: 'Error', detail: err?.error?.message || 'Operation failed. Please try again.' }),
      });
  }

  deleteAccount(acc: any) {
    this.deletingAccount = acc;
    this.showDeleteDialog = true;
    this.cdr.detectChanges();
  }

  executeDeleteAccount() {
    if (!this.deletingAccount) return;
    this.isDeleting = true;
    const acc = this.deletingAccount;
    this.http.delete(`/banks/${this.bankId}/branches/${this.branchId}/customers/${this.customerId}/accounts/${acc.id}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isDeleting = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.msg.add({ severity: 'success', summary: 'Deleted', detail: `Account ${acc.accountNumber} deleted.` });
          this.showDeleteDialog = false;
          this.deletingAccount = null;
          this.loadAccounts();
        },
        error: (err) => this.msg.add({ severity: 'error', summary: 'Error', detail: err?.error?.message || 'Operation failed. Please try again.' }),
      });
  }

  isInvalid(f: string) { const c = this.form.get(f); return !!(c?.invalid && (c.dirty || c.touched)); }

  getTypeLabel(type: string)  { return ACCOUNT_TYPES.find(t => t.value === type)?.label ?? type; }

  getTypeIcon(type: string): string {
    const map: Record<string, string> = {
      SAVINGS: 'pi-wallet', SAVINGS_BASIC: 'pi-wallet', CURRENT: 'pi-building',
      FIXED_DEPOSIT: 'pi-lock', RECURRING_DEPOSIT: 'pi-calendar',
      NRE_SAVINGS: 'pi-globe', NRO_SAVINGS: 'pi-globe', SHARE: 'pi-percentage',
      CASH_CREDIT: 'pi-credit-card', OVERDRAFT: 'pi-arrows-h',
      HOME_LOAN: 'pi-home', PERSONAL_LOAN: 'pi-user', AUTO_LOAN: 'pi-car',
      GOLD_LOAN: 'pi-star', EDUCATION_LOAN: 'pi-book',
    };
    return map[type] ?? 'pi-wallet';
  }

  getTypeIconBg(type: string): string {
    const isLoan = ['HOME_LOAN','PERSONAL_LOAN','AUTO_LOAN','GOLD_LOAN','EDUCATION_LOAN','CASH_CREDIT','OVERDRAFT'].includes(type);
    const isDeposit = ['FIXED_DEPOSIT','RECURRING_DEPOSIT'].includes(type);
    const isNri  = ['NRE_SAVINGS','NRO_SAVINGS'].includes(type);
    const isShare = type === 'SHARE';
    if (isLoan)    return 'bg-red-50 dark:bg-red-900/30 text-red-600 dark:text-red-400';
    if (isDeposit) return 'bg-purple-50 dark:bg-purple-900/30 text-purple-600 dark:text-purple-400';
    if (isNri)     return 'bg-amber-50 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400';
    if (isShare)   return 'bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400';
    return 'bg-primary-50 dark:bg-primary-900/30 text-primary-600 dark:text-primary-400';
  }

}
