import { scrollToFirstInvalidField } from '../../../../../../core/utils/form-scroll.util';
import {
  Component, Input, OnInit, OnDestroy, OnChanges, SimpleChanges,
  inject, signal, ChangeDetectorRef, ViewChild, ElementRef
} from '@angular/core';
import { CommonModule, DecimalPipe, TitleCasePipe } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { RouterLink, Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { HttpClient } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { MessageService } from 'primeng/api';
import { DialogModule }      from 'primeng/dialog';
import { TooltipModule } from 'primeng/tooltip';
import { AuthService } from '../../../../../auth/auth.service';
import { CurrenciesService } from '../../../../../../shared/services/currencies.service';
import { HasPermissionDirective }   from '../../../../../../shared/directives/has-permission.directive';
import { StatusBadgeComponent }     from '../../../../../../shared/components/ui/status-badge/status-badge.component';
import { EmptyStateComponent }      from '../../../../../../shared/components/ui/empty-state/empty-state.component';
import { LoadingSkeletonComponent } from '../../../../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { BankFilterComponent } from '../../../../../../shared/components/ui/bank-filter/bank-filter.component';
import { isDailyLoanFrequency } from '../../../../../../shared/utils/format.util';
import { getFieldErrorMessage } from '../../../../../../shared/utils/validation.util';
import { RecordCountComponent } from '../../../../../../shared/components/ui/record-count/record-count.component';

// ─── Static data ──────────────────────────────────────────────────────────────

const ACCOUNT_TYPES = [
  // Deposits
  { value: 'SAVINGS',           label: 'Savings Account',        category: 'DEPOSIT' },
  { value: 'SAVINGS_BASIC',     label: 'Basic Savings (PMJDY)',   category: 'DEPOSIT' },
  { value: 'CURRENT',           label: 'Current Account',         category: 'DEPOSIT' },
  { value: 'FIXED_DEPOSIT',     label: 'Fixed Deposit (FD)',      category: 'DEPOSIT' },
  { value: 'RECURRING_DEPOSIT', label: 'Recurring Deposit (RD)', category: 'DEPOSIT' },
  { value: 'NRE_SAVINGS',       label: 'NRE Savings',             category: 'DEPOSIT' },
  { value: 'NRO_SAVINGS',       label: 'NRO Savings',             category: 'DEPOSIT' },
  { value: 'SHARE',             label: 'Share Account',           category: 'DEPOSIT' },
  // Loans
  { value: 'CASH_CREDIT',       label: 'Cash Credit (CC)',        category: 'LOAN'    },
  { value: 'OVERDRAFT',         label: 'Overdraft (OD)',          category: 'LOAN'    },
  { value: 'HOME_LOAN',         label: 'Home Loan',               category: 'LOAN'    },
  { value: 'PERSONAL_LOAN',     label: 'Personal Loan',           category: 'LOAN'    },
  { value: 'AUTO_LOAN',         label: 'Auto / Vehicle Loan',     category: 'LOAN'    },
  { value: 'GOLD_LOAN',         label: 'Gold Loan',               category: 'LOAN'    },
  { value: 'EDUCATION_LOAN',    label: 'Education Loan',          category: 'LOAN'    },
  { value: 'AGRICULTURE_LOAN',      label: 'Agriculture Loan',        category: 'LOAN' },
  { value: 'MICROFINANCE',          label: 'Microfinance',           category: 'LOAN' },
  { value: 'CONSUMER_DURABLE_LOAN', label: 'Consumer Durable Loan',  category: 'LOAN' },
  { value: 'TERM_LOAN',             label: 'Corporate Term Loan',    category: 'LOAN' },
  { value: 'WORKING_CAPITAL',       label: 'Working Capital / OD',   category: 'LOAN' },
  { value: 'TRADE_FINANCE',         label: 'Trade Finance',          category: 'LOAN' },
  { value: 'SYNDICATED_LOAN',       label: 'Syndicated Loan',        category: 'LOAN' },
  { value: 'BILL_DISCOUNTING',      label: 'Bill Discounting',       category: 'LOAN' },
  { value: 'LOAN_AGAINST_DEPOSIT',  label: 'Loan Against Deposit',   category: 'LOAN' },
];

const SUBTYPE_MAP: Record<string, string[]> = {
  SAVINGS:           ['REGULAR', 'SALARY', 'BSBD_PMJDY', 'SENIOR_CITIZEN', 'MINOR', 'NRI'],
  SAVINGS_BASIC:     ['REGULAR', 'BSBD_PMJDY'],
  CURRENT:           ['REGULAR', 'PREMIUM', 'STARTUP', 'CORPORATE', 'FLEXI'],
  FIXED_DEPOSIT:     ['REGULAR', 'SENIOR_CITIZEN', 'TAX_SAVER_80C', 'FLEXI_FD', 'CUMULATIVE', 'NON_CUMULATIVE', 'RECURRING'],
  RECURRING_DEPOSIT: ['REGULAR', 'FLEXIBLE', 'SENIOR_CITIZEN'],
  NRE_SAVINGS:       ['REGULAR', 'PREMIUM', 'JOINT'],
  NRO_SAVINGS:       ['REGULAR', 'PREMIUM'],
  SHARE:             ['REGULAR'],
  HOME_LOAN:         ['REGULAR', 'TOP_UP', 'PLOT_PURCHASE', 'UNDER_CONSTRUCTION', 'BALANCE_TRANSFER', 'NRI'],
  PERSONAL_LOAN:     ['REGULAR', 'SALARY', 'PENSIONER', 'GOLD_SECURITY', 'DOCTOR_LOAN', 'CONSUMER_DURABLE'],
  AUTO_LOAN:         ['CAR_NEW', 'CAR_USED', 'TWO_WHEELER', 'COMMERCIAL_VEHICLE', 'ELECTRIC_VEHICLE'],
  GOLD_LOAN:         ['REGULAR', 'OVERDRAFT_AGAINST_GOLD', 'BULLET_REPAYMENT'],
  EDUCATION_LOAN:    ['DOMESTIC', 'ABROAD', 'VOCATIONAL', 'SKILL_DEVELOPMENT'],
  CASH_CREDIT:       ['AGAINST_STOCK', 'AGAINST_PROPERTY', 'AGAINST_RECEIVABLES'],
  OVERDRAFT:         ['AGAINST_FD', 'AGAINST_SALARY', 'AGAINST_PROPERTY', 'AGAINST_SHARES'],
  LOAN_AGAINST_DEPOSIT: ['REGULAR'],
};

const LOAN_TYPES = [
  'CASH_CREDIT','OVERDRAFT','HOME_LOAN','PERSONAL_LOAN','AUTO_LOAN','GOLD_LOAN','EDUCATION_LOAN',
  'AGRICULTURE_LOAN','MICROFINANCE','CONSUMER_DURABLE_LOAN','TERM_LOAN','WORKING_CAPITAL',
  'TRADE_FINANCE','SYNDICATED_LOAN','BILL_DISCOUNTING','LOAN_AGAINST_DEPOSIT',
];
const DEPOSIT_WITH_TENURE = ['FIXED_DEPOSIT','RECURRING_DEPOSIT'];

@Component({
  selector: 'app-bank-account-products',
  standalone: true,
  imports: [
    CommonModule, FormsModule, ReactiveFormsModule, TranslateModule, RouterLink,
    DialogModule, TooltipModule, DecimalPipe, TitleCasePipe,
    HasPermissionDirective, EmptyStateComponent, LoadingSkeletonComponent, BankFilterComponent, RecordCountComponent,
  ],
  providers: [MessageService],
  template: `
    <!-- Header -->
    <div class="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800 mb-5">
      <div>
        <h3 class="text-base font-bold text-slate-900 dark:text-white">{{ isGlobalMode ? 'Bank Products' : 'Account Products' }}</h3>
        <p class="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
          {{ isGlobalMode
             ? 'Create platform-level templates every bank can reuse, or bank-specific products for one institution.'
             : 'Define the account types, interest rates and limits your branches offer to customers.' }}
        </p>
      </div>
      <ng-container *appHasPermission="['account-products', 'create']">
        <button (click)="openCreateDialog()" class="btn-primary px-4 py-2 text-sm gap-2">
          <i class="pi pi-plus text-xs"></i> New Product
        </button>
      </ng-container>
    </div>

    <app-loading-skeleton *ngIf="loading()" [lines]="5"></app-loading-skeleton>

    <app-empty-state *ngIf="!loading() && products().length === 0"
                     icon="pi-th-large"
                     title="No Account Products"
                     message="Create account products (Savings, FD, Personal Loan…) that your branches can offer to customers.">
    </app-empty-state>

    <!-- Category tabs + table -->
    <div *ngIf="!loading() && products().length > 0">

      <!-- Bank filter — global mode only; the whole catalog is already loaded
           client-side (same as the pills below), so this narrows it down the
           same way rather than round-tripping to the server. Its own row,
           same convention as every other list page's dropdown filters. -->
      <div *ngIf="isGlobalMode" class="card p-3 flex justify-end mb-3">
        <app-bank-filter [selectedBankId]="listBankFilter"
                          (selectedBankIdChange)="onListBankFilterChange($event)"></app-bank-filter>
      </div>

      <!-- Category + status pills — filters at left, grouped together below
           the dropdown row (same convention as Customers' KYC Status row). -->
      <div class="flex flex-wrap items-center gap-3 mb-4">
        <div class="flex gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl w-fit">
          <button *ngFor="let cat of ['ALL','DEPOSIT','LOAN']"
                  (click)="activeCategory = cat"
                  class="px-4 py-1.5 rounded-lg text-sm font-semibold transition-all"
                  [class.bg-white]="activeCategory === cat"
                  [class.dark:bg-slate-700]="activeCategory === cat"
                  [class.shadow-sm]="activeCategory === cat"
                  [class.text-slate-900]="activeCategory === cat"
                  [class.text-slate-500]="activeCategory !== cat">
            {{ cat === 'ALL' ? 'All Products' : cat === 'DEPOSIT' ? '💰 Deposits' : '🏦 Loans' }}
            <span class="ml-1 text-[10px] font-bold px-1.5 py-0.5 rounded-full"
                  [class.bg-primary-100]="activeCategory === cat"
                  [class.text-primary-700]="activeCategory === cat"
                  [class.bg-slate-200]="activeCategory !== cat"
                  [class.text-slate-500]="activeCategory !== cat">
              {{ getCategoryCount(cat) }}
            </span>
          </button>
        </div>

        <!-- Status filter — same client-side narrowing as the category pills. -->
        <div class="flex gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl w-fit">
          <button *ngFor="let f of statusFilters" type="button" (click)="activeStatusFilter = f.value"
                  class="px-3 py-1.5 rounded-lg text-xs font-semibold transition-all"
                  [class.bg-white]="activeStatusFilter === f.value" [class.dark:bg-slate-700]="activeStatusFilter === f.value"
                  [class.shadow-sm]="activeStatusFilter === f.value" [class.text-slate-900]="activeStatusFilter === f.value"
                  [class.text-slate-500]="activeStatusFilter !== f.value">
            {{ f.label }}
          </button>
        </div>

        <button *ngIf="hasActiveFilters()" type="button" (click)="clearFilters()"
                class="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-slate-500 dark:text-slate-400
                       hover:text-primary-600 dark:hover:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/20 transition-all ml-auto">
          <i class="pi pi-filter-slash text-xs"></i> Clear Filters
        </button>
      </div>

      <!-- Kept deliberately lean — Interest Rate, Min Balance/Opening, Tenure,
           and inline status/delete actions all moved to the product detail
           page (opened via the row / chevron) instead of cluttering the list. -->
      <div class="card overflow-hidden">
        <div class="flex items-center justify-end px-5 py-2 border-b border-slate-100 dark:border-slate-800">
          <app-record-count [loaded]="filteredProducts().length" [total]="products().length"></app-record-count>
        </div>
        <table class="w-full data-table">
          <thead>
            <tr>
              <th>Product</th>
              <th *ngIf="isGlobalMode">Bank</th>
              <th>Type</th>
              <th>Status</th>
              <th class="text-right"></th>
            </tr>
          </thead>
          <tbody>
            <tr *ngFor="let p of filteredProducts()"
                [routerLink]="productLink(p)"
                class="border-b border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer">
              <td>
                <p class="text-sm font-bold text-slate-900 dark:text-slate-100">{{ p.productName }}</p>
                <p class="text-[11px] text-slate-400 font-mono mt-0.5">{{ p.productCode }}</p>
              </td>
              <td *ngIf="isGlobalMode" class="text-sm text-slate-500 dark:text-slate-400">
                <span *ngIf="!p.bankId" class="inline-flex items-center gap-1"><i class="pi pi-globe text-[10px]"></i>Platform</span>
                <span *ngIf="p.bankId" class="inline-flex items-center gap-1"><i class="pi pi-building-columns text-[10px]"></i>{{ p.bank?.name || '—' }}</span>
              </td>
              <td class="text-sm">
                <span [class.text-blue-600]="p.productCategory === 'DEPOSIT'" [class.dark:text-blue-400]="p.productCategory === 'DEPOSIT'"
                      [class.text-red-600]="p.productCategory === 'LOAN'" [class.dark:text-red-400]="p.productCategory === 'LOAN'">
                  {{ getTypeLabel(p.accountType) }}
                </span>
              </td>
              <td class="text-sm font-semibold" [class.text-green-600]="p.isActive" [class.dark:text-green-400]="p.isActive" [class.text-gray-400]="!p.isActive">
                {{ p.isActive ? 'Active' : 'Inactive' }}
              </td>
              <td class="text-right">
                <button class="h-8 w-8 text-slate-400 hover:text-primary-600 hover:bg-primary-50 dark:hover:bg-primary-900/30 rounded transition-colors focus:outline-none">
                  <i class="pi pi-chevron-right text-xs"></i>
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- ══ 3-STEP WIZARD DIALOG ══════════════════════════════════════════ -->
    <!-- Dialog itself now resizes with the simulator: narrow (just the
         wizard) when closed, wide (98vw/1600px, wizard + sim side by side)
         once opened. The .p-dialog-mask centers its child via flexbox (not
         a transform), so a plain CSS width/max-width transition on the
         panel just gets recentered by the browser for free — no JS math
         needed. -->
    <p-dialog [(visible)]="showDialog" [modal]="true" appendTo="body" position="center"
              [draggable]="false" [resizable]="false"
              [style]="{ height: '94vh', maxHeight: '94vh' }"
              [contentStyle]="{ padding: '0', background: 'transparent', overflow: 'hidden' }"
              [showHeader]="false" contentStyleClass="h-full"
              [styleClass]="'account-product-wizard-dialog ' + (showSimPanel ? 'wizard-dialog-wide' : 'wizard-dialog-narrow')">
      <div *ngIf="showDialog" class="flex gap-0 h-full bg-white dark:bg-slate-900"
           style="border-radius:1rem; overflow:hidden; box-shadow:0 32px 80px -12px rgb(0 0 0 / .35); min-height:0;">

        <!-- ── MAIN WIZARD PANE ── shares the dialog with the simulator pane once it's opened; the outer dialog's own width now does the resizing, so this pane just fills whatever width it's given ─────────── -->
        <div class="bg-white dark:bg-slate-900 flex flex-col h-full"
             [class.border-r]="showSimPanel" [class.border-slate-200]="showSimPanel" [class.dark:border-slate-700]="showSimPanel"
             style="flex:1 1 0%; width:100%; min-width:480px; min-height:0; transition: border-color .2s ease;">

        <!-- Dialog Header -->
        <div class="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-800/30 shrink-0">
          <div class="flex items-center gap-3">
            <div class="w-9 h-9 rounded-xl bg-primary-50 dark:bg-primary-900/30 flex items-center justify-center">
              <i class="pi pi-th-large text-primary-600 dark:text-primary-400"></i>
            </div>
            <div>
              <h3 class="text-base font-bold text-slate-900 dark:text-white leading-none">
                {{ editing ? 'Edit Account Product' : 'Create Account Product' }}
              </h3>
              <p class="text-[11px] text-slate-400 mt-0.5">Step {{ currentStep + 1 }} of {{ steps.length }}</p>
            </div>
          </div>
          <div class="flex items-center gap-2">
            <!-- Simulate toggle — visible on every step, not just Financial Config -->
            <button type="button" (click)="toggleSimPanel()"
                    class="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all"
                    [class.bg-violet-600]="showSimPanel"
                    [class.text-white]="showSimPanel"
                    [class.shadow-md]="showSimPanel"
                    [class.bg-violet-50]="!showSimPanel"
                    [class.dark:bg-violet-900\/30]="!showSimPanel"
                    [class.text-violet-700]="!showSimPanel"
                    [class.dark:text-violet-400]="!showSimPanel">
              <i class="pi text-[11px]" [class.pi-calculator]="!showSimPanel" [class.pi-times]="showSimPanel"></i>
              {{ showSimPanel ? 'Hide Simulator' : '▶ Simulate' }}
            </button>
            <button (click)="showDialog = false; showSimPanel = false"
                    class="btn-icon w-8 h-8 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700">
              <i class="pi pi-times text-sm"></i>
            </button>
          </div>
        </div>

        <!-- Save error — pinned right under the header so it's visible immediately,
             regardless of which step or scroll position the user is on (a banner
             down by the footer buttons was easy to miss on a tall, scrollable form). -->
        <div *ngIf="saveError" class="mx-6 mt-4 flex items-start gap-2.5 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-900/20 px-4 py-3 shrink-0">
          <i class="pi pi-exclamation-triangle text-red-500 text-sm mt-0.5 shrink-0"></i>
          <p class="text-sm text-red-700 dark:text-red-300 flex-1">{{ saveError }}</p>
          <button type="button" (click)="saveError = null" class="text-red-400 hover:text-red-600 shrink-0">
            <i class="pi pi-times text-xs"></i>
          </button>
        </div>

        <!-- Step indicator -->
        <div class="px-6 pt-5 pb-1 shrink-0">
          <div class="flex items-center">
            <ng-container *ngFor="let s of steps; let i = index; let last = last">
              <div class="flex flex-col items-center gap-1.5">
                <div class="w-8 h-8 rounded-full border-2 flex items-center justify-center text-xs font-bold transition-all duration-300"
                     [class.border-primary-600]="currentStep >= i"
                     [class.bg-primary-600]="currentStep > i"
                     [class.text-white]="currentStep > i"
                     [class.text-primary-600]="currentStep === i"
                     [class.bg-white]="currentStep === i"
                     [class.dark:bg-slate-900]="currentStep === i"
                     [class.border-slate-200]="currentStep < i"
                     [class.dark:border-slate-700]="currentStep < i"
                     [class.text-slate-400]="currentStep < i">
                  <i *ngIf="currentStep > i" class="pi pi-check text-[11px]"></i>
                  <span *ngIf="currentStep <= i">{{ i + 1 }}</span>
                </div>
                <span class="text-[10px] font-bold uppercase tracking-wide whitespace-nowrap"
                      [class.text-primary-600]="currentStep >= i"
                      [class.dark:text-primary-400]="currentStep >= i"
                      [class.text-slate-400]="currentStep < i">
                  {{ s }}
                </span>
              </div>
              <div *ngIf="!last" class="flex-1 h-[2px] mx-2 mb-5 rounded-full transition-all duration-500"
                   [class.bg-primary-500]="currentStep > i"
                   [class.bg-slate-200]="currentStep <= i"
                   [class.dark:bg-slate-700]="currentStep <= i"></div>
            </ng-container>
          </div>
        </div>

        <!-- Form body -->
        <div #wizardBody class="overflow-y-auto flex-1 modal-scrollbar" style="min-height:0;">
          <form [formGroup]="form" class="p-6 space-y-4">

            <!-- ── STEP 1: Product Identity ─────────────────────────────── -->
            <ng-container *ngIf="currentStep === 0">

              <!-- Bank scope (global "Manage Bank Products" mode only) -->
              <div *ngIf="isGlobalMode" class="rounded-2xl border border-slate-200 dark:border-slate-700
                          bg-slate-50 dark:bg-slate-800/40 p-4 space-y-3">
                <p class="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest flex items-center gap-1.5">
                  <i class="pi pi-sitemap text-[10px]"></i> Product Scope (Bank)
                </p>

                <div class="form-group bank-autocomplete">
                  <label>
                    Bank
                    <span *ngIf="!bankFieldLocked" class="text-slate-400 font-normal text-[10px] ml-1">
                      (Optional — leave empty for platform-level)
                    </span>
                    <span *ngIf="bankFieldLocked && editing" class="text-[10px] font-bold text-primary-600 ml-1">
                      <i class="pi pi-lock text-[9px]"></i> Locked after creation
                    </span>
                    <span *ngIf="bankFieldLocked && !editing" class="text-[10px] font-bold text-primary-600 ml-1">
                      <i class="pi pi-lock text-[9px]"></i> Auto-filled — your bank
                    </span>
                  </label>

                  <div class="relative">
                    <div class="input-icon-wrap">
                      <i class="pi"
                         [class.pi-building-columns]="!resolvedBank"
                         [class.pi-check-circle]="!!resolvedBank"
                         [class.text-emerald-500]="!!resolvedBank"></i>
                      <input type="text"
                             [(ngModel)]="bankQuery"
                             [ngModelOptions]="{ standalone: true }"
                             (ngModelChange)="!bankFieldLocked && onBankQueryChange($event)"
                             (focus)="!bankFieldLocked && resolvedBank === null && (showBankDropdown = bankSuggestions.length > 0)"
                             (blur)="onBankBlur()"
                             [readonly]="bankFieldLocked"
                             placeholder="Search bank..."
                             autocomplete="off"
                             [style.padding-right.rem]="resolvedBank && !bankFieldLocked ? 2 : null"
                             [class.border-emerald-400]="!!resolvedBank"
                             [class.bg-emerald-50]="!!resolvedBank"
                             [class.dark:bg-emerald-900\/20]="!!resolvedBank"
                             [class.cursor-not-allowed]="bankFieldLocked"
                             [class.opacity-80]="bankFieldLocked" />
                      <i *ngIf="isSearchingBank"
                         class="pi pi-spinner pi-spin text-xs text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"></i>
                    </div>

                    <!-- Clear button -->
                    <button *ngIf="!bankFieldLocked && resolvedBank"
                            type="button" (click)="clearBank()"
                            class="absolute right-3 top-1/2 -translate-y-1/2 z-10
                                   text-red-400 hover:text-red-600 focus:outline-none">
                      <i class="pi pi-times-circle text-sm"></i>
                    </button>

                    <!-- Bank suggestions dropdown -->
                    <div *ngIf="!bankFieldLocked && showBankDropdown && (bankSuggestions.length > 0 || isSearchingBank)"
                         class="absolute top-full left-0 right-0 mt-1 z-50
                                bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700
                                shadow-xl overflow-hidden">
                      <div *ngIf="isSearchingBank && bankSuggestions.length === 0"
                           class="flex items-center gap-2 px-4 py-3 text-sm text-slate-400">
                        <i class="pi pi-spinner pi-spin text-xs"></i> Searching...
                      </div>
                      <button *ngFor="let b of bankSuggestions" type="button"
                              (mousedown)="selectBank(b)"
                              class="w-full flex items-center gap-3 px-4 py-2.5 text-left
                                     hover:bg-primary-50 dark:hover:bg-primary-900/20
                                     border-b border-slate-100 dark:border-slate-800 last:border-0 transition-colors">
                        <div class="w-7 h-7 rounded-lg bg-gradient-to-br from-primary-500 to-indigo-600
                                    text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                          {{ b.name?.slice(0,2)?.toUpperCase() }}
                        </div>
                        <div class="flex-1 min-w-0">
                          <p class="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">{{ b.name }}</p>
                          <p class="text-[10px] text-slate-400 font-mono">{{ b.ifscPrefix }}</p>
                        </div>
                        <span *ngIf="b.isActive"  class="badge badge-green text-[9px]">Active</span>
                        <span *ngIf="!b.isActive" class="badge badge-gray text-[9px]">Inactive</span>
                      </button>
                      <div *ngIf="!isSearchingBank && bankSuggestions.length === 0"
                           class="px-4 py-3 text-sm text-slate-400 text-center">No banks found.</div>
                    </div>
                  </div>
                </div>

                <span *ngIf="!resolvedBank" class="badge badge-gray text-[10px]"><i class="pi pi-globe text-[9px] mr-1"></i>Platform-level (no bank)</span>
                <span *ngIf="resolvedBank"  class="badge badge-blue text-[10px]"><i class="pi pi-building-columns text-[9px] mr-1"></i>{{ resolvedBank.name }} (bank-level)</span>
              </div>

              <!-- Account Type -->
              <div class="form-group">
                <label>Account Type <span class="text-red-500">*</span></label>
                <div class="grid grid-cols-2 gap-2">
                  <ng-container *ngFor="let grp of typeGroups">
                    <div class="col-span-2 text-[10px] font-bold text-slate-400 uppercase tracking-widest mt-1">
                      {{ grp.label }}
                    </div>
                    <button *ngFor="let t of grp.types" type="button"
                            (click)="!editing && selectType(t.value)"
                            class="flex items-center gap-2.5 p-3 rounded-xl border-2 text-left transition-all"
                            [class.border-primary-500]="!customTypeActive && form.get('accountType')?.value === t.value"
                            [class.bg-primary-50]="!customTypeActive && form.get('accountType')?.value === t.value"
                            [class.dark:bg-primary-900\/20]="!customTypeActive && form.get('accountType')?.value === t.value"
                            [class.border-slate-200]="customTypeActive || form.get('accountType')?.value !== t.value"
                            [class.dark:border-slate-700]="customTypeActive || form.get('accountType')?.value !== t.value"
                            [class.hover:border-primary-300]="!editing && (customTypeActive || form.get('accountType')?.value !== t.value)"
                            [class.cursor-not-allowed]="!!editing"
                            [class.opacity-70]="!!editing && form.get('accountType')?.value !== t.value">
                      <div class="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
                           [class.bg-primary-100]="!customTypeActive && form.get('accountType')?.value === t.value"
                           [class.bg-slate-100]="customTypeActive || form.get('accountType')?.value !== t.value"
                           [class.dark:bg-slate-800]="customTypeActive || form.get('accountType')?.value !== t.value">
                        <i class="pi text-sm"
                           [class]="getTypeIcon(t.value)"
                           [class.text-primary-600]="!customTypeActive && form.get('accountType')?.value === t.value"
                           [class.text-slate-400]="customTypeActive || form.get('accountType')?.value !== t.value"></i>
                      </div>
                      <span class="text-xs font-semibold"
                            [class.text-primary-700]="!customTypeActive && form.get('accountType')?.value === t.value"
                            [class.text-slate-600]="customTypeActive || form.get('accountType')?.value !== t.value"
                            [class.dark:text-slate-300]="customTypeActive || form.get('accountType')?.value !== t.value">
                        {{ t.label }}
                      </span>
                    </button>

                    <!-- ── + Custom type card for this group ── -->
                    <ng-container *ngIf="!editing">
                      <!-- Selected custom card — only in the matching group -->
                      <div *ngIf="customTypeActive === grp.types[0].category"
                           class="flex items-center gap-2.5 p-3 rounded-xl border-2 border-violet-500 bg-violet-50 dark:bg-violet-900/20 col-span-2">
                        <div class="w-7 h-7 rounded-lg bg-violet-100 dark:bg-violet-900/40 flex items-center justify-center shrink-0">
                          <i class="pi pi-sparkles text-violet-600 text-sm"></i>
                        </div>
                        <div class="flex-1 min-w-0">
                          <p class="text-xs font-bold text-violet-700 dark:text-violet-300 truncate">
                            {{ customTypeSlug.replace(/_/g, ' ') }}
                          </p>
                          <p class="text-[10px] text-violet-500 mt-0.5">
                            Custom {{ grp.types[0].category === 'LOAN' ? 'Loan' : 'Deposit' }}
                          </p>
                        </div>
                        <button type="button" (click)="clearCustomType()"
                                class="w-5 h-5 rounded-full bg-violet-200 dark:bg-violet-800 flex items-center justify-center text-violet-600 hover:bg-violet-300 transition-colors shrink-0">
                          <i class="pi pi-times text-[8px]"></i>
                        </button>
                      </div>

                      <!-- Input mode — active for this group -->
                      <div *ngIf="showCustomTypeInput[grp.types[0].category]"
                           class="col-span-2 flex items-center gap-2 p-2.5 rounded-xl border-2 border-violet-400 dark:border-violet-600 bg-violet-50 dark:bg-violet-900/20">
                        <i class="pi pi-tag text-violet-500 text-sm shrink-0"></i>
                        <input type="text"
                               [(ngModel)]="customTypeInput[grp.types[0].category]"
                               [ngModelOptions]="{ standalone: true }"
                               (keydown.enter)="selectCustomType(grp.types[0].category)"
                               (keydown.escape)="showCustomTypeInput[grp.types[0].category] = false; customTypeInput[grp.types[0].category] = ''"
                               [placeholder]="grp.types[0].category === 'LOAN' ? 'e.g. Microfinance Loan' : 'e.g. Youth Savings'"
                               maxlength="50"
                               autofocus
                               class="flex-1 bg-transparent text-xs font-semibold text-violet-700 dark:text-violet-300
                                      outline-none placeholder:text-violet-300 font-mono" />
                        <button type="button" (click)="selectCustomType(grp.types[0].category)"
                                class="px-2.5 py-1 rounded-lg bg-violet-600 text-white text-xs font-bold hover:bg-violet-700 transition-colors shrink-0">✓</button>
                        <button type="button"
                                (click)="showCustomTypeInput[grp.types[0].category] = false; customTypeInput[grp.types[0].category] = ''"
                                class="px-2 py-1 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 text-xs hover:bg-slate-300 transition-colors shrink-0">✕</button>
                      </div>

                      <!-- + Custom button — show when no input open AND this group not already selected -->
                      <button *ngIf="!showCustomTypeInput[grp.types[0].category] && customTypeActive !== grp.types[0].category"
                              type="button"
                              (click)="clearCustomType(); showCustomTypeInput[grp.types[0].category] = true"
                              class="flex items-center gap-2 p-3 rounded-xl border-2 border-dashed text-left transition-all
                                     border-violet-300 dark:border-violet-700 hover:bg-violet-50 dark:hover:bg-violet-900/20
                                     text-violet-600 dark:text-violet-400">
                        <div class="w-7 h-7 rounded-lg bg-violet-100 dark:bg-violet-900/30 flex items-center justify-center shrink-0">
                          <i class="pi pi-plus text-violet-500 text-sm"></i>
                        </div>
                        <span class="text-xs font-semibold">Custom {{ grp.types[0].category === 'LOAN' ? 'Loan' : 'Deposit' }}</span>
                      </button>
                    </ng-container>

                  </ng-container>
                </div>
                <p *ngIf="editing" class="text-[11px] text-amber-600 dark:text-amber-400 mt-2 flex items-center gap-1">
                  <i class="pi pi-lock text-[9px]"></i> Account type is locked after creation.
                </p>
              </div>

              <!-- Sub-type (dynamic based on type) -->
              <div class="form-group" *ngIf="availableSubtypes.length > 0">
                <label>
                  Sub-type
                  <span class="text-slate-400 font-normal text-[10px] ml-1">(Optional — defines the product variant)</span>
                </label>
                <div class="flex flex-wrap gap-2">
                  <button *ngFor="let sub of availableSubtypes" type="button"
                          (click)="form.get('accountSubtype')?.setValue(form.get('accountSubtype')?.value === sub ? '' : sub)"
                          class="px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all"
                          [class.border-primary-500]="form.get('accountSubtype')?.value === sub"
                          [class.bg-primary-50]="form.get('accountSubtype')?.value === sub"
                          [class.text-primary-700]="form.get('accountSubtype')?.value === sub"
                          [class.border-slate-200]="form.get('accountSubtype')?.value !== sub"
                          [class.dark:border-slate-700]="form.get('accountSubtype')?.value !== sub"
                          [class.text-slate-500]="form.get('accountSubtype')?.value !== sub"
                          [class.hover:border-primary-300]="form.get('accountSubtype')?.value !== sub">
                    {{ sub.replace(/_/g, ' ') | titlecase }}
                  </button>

                  <!-- Custom subtype input pill -->
                  <ng-container *ngIf="!showCustomSubtypeInput">
                    <button type="button" (click)="showCustomSubtypeInput = true"
                            class="px-3 py-1.5 rounded-xl border-2 border-dashed text-xs font-semibold transition-all
                                   border-violet-300 dark:border-violet-700 text-violet-600 dark:text-violet-400
                                   hover:bg-violet-50 dark:hover:bg-violet-900/20 flex items-center gap-1">
                      <i class="pi pi-plus text-[10px]"></i> Custom
                    </button>
                  </ng-container>

                  <!-- Custom subtype text input -->
                  <ng-container *ngIf="showCustomSubtypeInput">
                    <div class="flex items-center gap-1.5">
                      <input type="text" [(ngModel)]="customSubtypeInput"
                             [ngModelOptions]="{ standalone: true }"
                             (keydown.enter)="selectCustomSubtype()"
                             (keydown.escape)="showCustomSubtypeInput = false; customSubtypeInput = ''"
                             placeholder="e.g. WOMENS_SAVINGS"
                             maxlength="50"
                             style="text-transform:uppercase"
                             autofocus
                             class="px-3 py-1.5 rounded-xl border-2 border-violet-400 dark:border-violet-600
                                    bg-violet-50 dark:bg-violet-900/20 text-xs font-semibold text-violet-700 dark:text-violet-300
                                    outline-none w-40 font-mono" />
                      <button type="button" (click)="selectCustomSubtype()"
                              class="px-2.5 py-1.5 rounded-xl bg-violet-600 text-white text-xs font-bold hover:bg-violet-700 transition-colors">
                        ✓
                      </button>
                      <button type="button" (click)="showCustomSubtypeInput = false; customSubtypeInput = ''"
                              class="px-2 py-1.5 rounded-xl bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 text-xs hover:bg-slate-300 transition-colors">
                        ✕
                      </button>
                    </div>
                  </ng-container>

                  <!-- Show currently selected custom subtype as a purple pill if it's not in the predefined list -->
                  <span *ngIf="form.get('accountSubtype')?.value && !availableSubtypes.includes(form.get('accountSubtype')?.value ?? '')"
                        class="px-3 py-1.5 rounded-xl border-2 border-violet-500 bg-violet-50 dark:bg-violet-900/20 text-xs font-semibold text-violet-700 dark:text-violet-300 flex items-center gap-1">
                    <i class="pi pi-sparkles text-[9px]"></i>
                    {{ (form.get('accountSubtype')?.value ?? '').replace(/_/g, ' ') | titlecase }}
                    <button type="button" (click)="form.get('accountSubtype')?.setValue('')"
                            class="ml-1 text-violet-400 hover:text-violet-700 focus:outline-none">
                      <i class="pi pi-times text-[9px]"></i>
                    </button>
                  </span>

                </div>
              </div>

              <!-- Product Code preview (read-only) -->
              <div class="flex items-center gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700">
                <i class="pi pi-tag text-slate-400 shrink-0"></i>
                <div>
                  <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest">System Product Code (auto-generated)</p>
                  <p class="font-mono font-bold text-primary-600 dark:text-primary-400 text-sm mt-0.5">
                    {{ previewProductCode() }}
                  </p>
                </div>
                <span *ngIf="editing"
                      class="ml-auto font-mono text-xs font-bold text-primary-600 bg-primary-50 px-2 py-0.5 rounded-lg">
                  {{ editing.productCode }}
                </span>
              </div>

              <!-- Product Name + Description -->
              <div class="form-group">
                <label>Product Name <span class="text-red-500">*</span></label>
                <input type="text" formControlName="productName"
                       placeholder="e.g. Prime Savings Account, Home Loan Flexi" maxlength="100"
                       [class.border-red-400]="isInvalid('productName')" />
                <p *ngIf="isInvalid('productName')" class="text-xs text-red-500 mt-1 flex items-center gap-1">
                  <i class="pi pi-exclamation-circle text-[10px]"></i>{{ errorMsg('productName', 'Product Name') }}
                </p>
              </div>

              <div class="form-group">
                <label>Description <span class="text-slate-400 font-normal text-[10px] ml-1">(Optional)</span></label>
                <textarea formControlName="description" rows="2"
                          placeholder="Brief description for branch staff..."
                          class="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700
                                 bg-slate-50 dark:bg-slate-800/60 text-slate-900 dark:text-slate-100
                                 placeholder:text-slate-400 resize-none outline-none
                                 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20"></textarea>
              </div>

              <div class="form-group">
                <label>Currency <span class="text-red-500">*</span></label>
                <div class="relative">
                  <span *ngIf="form.get('currency')?.value" class="absolute left-3 top-1/2 -translate-y-1/2 z-10 flex items-center gap-1.5 pointer-events-none">
                    <i class="pi pi-check-circle text-emerald-500 text-xs"></i>
                    <span class="font-mono font-bold text-sm text-emerald-700 dark:text-emerald-400">{{ form.get('currency')?.value }}</span>
                  </span>
                  <input type="text" [(ngModel)]="currencySearch" [ngModelOptions]="{standalone:true}"
                         (focus)="showCurrencyDropdown=true"
                         (blur)="onCurrencyBlur()"
                         [placeholder]="form.get('currency')?.value ? 'Search to change...' : 'Search currencies...'"
                         [style.padding-left.rem]="form.get('currency')?.value ? 3.75 : null"
                         [class.border-emerald-400]="!!form.get('currency')?.value"
                         [class.bg-emerald-50]="!!form.get('currency')?.value"
                         [class.dark:bg-emerald-900\/20]="!!form.get('currency')?.value"
                         class="w-full" />
                  <div *ngIf="showCurrencyDropdown && filteredCurrencies().length > 0"
                       class="absolute z-50 bottom-full left-0 right-0 mb-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl max-h-48 overflow-y-auto">
                    <button *ngFor="let c of filteredCurrencies()" type="button"
                            (mousedown)="selectCurrency(c)"
                            class="w-full text-left px-4 py-2.5 text-sm hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between transition-colors"
                            [class.bg-primary-50]="form.get('currency')?.value === c.code"
                            [class.text-primary-700]="form.get('currency')?.value === c.code">
                      <span class="font-bold">{{ c.code }}</span>
                      <span class="text-slate-400 text-xs">{{ c.name }} {{ c.symbol }}</span>
                    </button>
                  </div>
                </div>
                <p *ngIf="isInvalid('currency')" class="text-xs text-red-500 mt-1 flex items-center gap-1">
                  <i class="pi pi-exclamation-circle text-[10px]"></i>{{ errorMsg('currency', 'Currency') }}
                </p>
              </div>

            </ng-container>

            <!-- ── STEP 2: Financial Configuration ────────────────────── -->
            <ng-container *ngIf="currentStep === 1">

              <!-- Balance Rules — deposit-only (loans track outstanding balance via EMI, not a maintained balance) -->
              <div *ngIf="!isLoanType" class="bg-blue-50/50 dark:bg-blue-900/10 rounded-2xl p-4 border border-blue-100 dark:border-blue-900/40 space-y-3">
                <p class="text-[11px] font-bold text-blue-500 uppercase tracking-widest flex items-center gap-2">
                  <i class="pi pi-wallet text-[10px]"></i> Balance Rules
                </p>
                <div class="grid grid-cols-3 gap-3">
                  <div class="form-group">
                    <label>Min Opening (₹)</label>
                    <div class="relative">
                      <span class="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm font-semibold z-10 pointer-events-none">₹</span>
                      <input type="number" formControlName="minimumOpeningAmount" min="0" style="padding-left:1.8rem!important" placeholder="0" />
                    </div>
                  </div>
                  <div class="form-group">
                    <label class="inline-flex items-center gap-1.5">
                      Min Balance / MAB (₹)
                      <i class="pi pi-info-circle text-slate-400 text-[11px] cursor-help"
                         [pTooltip]="'TOOLTIPS.MAB' | translate" tooltipPosition="top"></i>
                    </label>
                    <div class="relative">
                      <span class="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm font-semibold z-10 pointer-events-none">₹</span>
                      <input type="number" formControlName="minimumBalance" min="0" style="padding-left:1.8rem!important" placeholder="0" />
                    </div>
                  </div>
                  <div class="form-group">
                    <label>Max Balance (₹) <span class="text-slate-400 text-[10px] ml-1">(Opt)</span></label>
                    <div class="relative">
                      <span class="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm font-semibold z-10 pointer-events-none">₹</span>
                      <input type="number" formControlName="maximumBalance" min="0" style="padding-left:1.8rem!important" placeholder="No cap" />
                    </div>
                  </div>
                </div>

                <!-- Non-maintenance penalty — only meaningful once there's a Min Balance/MAB to enforce -->
                <!-- grid-cols-3 (not -2) so this row's columns line up with the Min/Balance row above -->
                <div class="grid grid-cols-3 gap-3 pt-1">
                  <div class="form-group">
                    <label class="inline-flex items-center gap-1.5">
                      Non-Maintenance Penalty
                      <i class="pi pi-info-circle text-slate-400 text-[11px] cursor-help"
                         [pTooltip]="'TOOLTIPS.NON_MAINTENANCE_PENALTY' | translate" tooltipPosition="top"></i>
                    </label>
                    <select formControlName="penaltyChargeType">
                      <option value="NONE">None</option>
                      <option value="FLAT">Flat Amount (₹)</option>
                      <option value="PERCENTAGE">% of Shortfall</option>
                    </select>
                  </div>
                  <div class="form-group" *ngIf="form.get('penaltyChargeType')?.value !== 'NONE'">
                    <label>{{ form.get('penaltyChargeType')?.value === 'PERCENTAGE' ? 'Penalty (%)' : 'Penalty (₹)' }}</label>
                    <input type="number" formControlName="penaltyChargeValue" min="0"
                           [step]="form.get('penaltyChargeType')?.value === 'PERCENTAGE' ? 0.01 : 1"
                           [placeholder]="form.get('penaltyChargeType')?.value === 'PERCENTAGE' ? 'e.g. 2' : 'e.g. 250'" />
                  </div>
                </div>
              </div>

              <!-- Interest Configuration -->
              <div class="bg-emerald-50/50 dark:bg-emerald-900/10 rounded-2xl p-4 border border-emerald-100 dark:border-emerald-900/40 space-y-3">
                <p class="text-[11px] font-bold text-emerald-600 uppercase tracking-widest flex items-center gap-2">
                  <i class="pi pi-percentage text-[10px]"></i> Interest Configuration
                </p>
                <div class="grid grid-cols-3 gap-3">
                  <div class="form-group">
                    <label class="inline-flex items-center gap-1.5">
                      Annual Rate (% p.a.)
                      <i *ngIf="isDailyLoanTenure" class="pi pi-info-circle text-slate-400 text-[11px] cursor-help"
                         pTooltip="Still the ANNUAL rate even though this product accrues daily — interest is posted every day at rate/365, same convention as a bank FD compounded daily. Enter the annualized rate, not a per-day rate." tooltipPosition="top"></i>
                    </label>
                    <input type="number" formControlName="interestRate" min="0" max="100" step="0.0001" placeholder="e.g. 3.5" />
                  </div>
                  <div class="form-group">
                    <label class="inline-flex items-center gap-1.5">
                      Rate Type
                      <i class="pi pi-info-circle text-slate-400 text-[11px] cursor-help"
                         [pTooltip]="'TOOLTIPS.RATE_TYPE' | translate" tooltipPosition="top"></i>
                    </label>
                    <select formControlName="interestRateType">
                      <option value="FIXED">Fixed Rate</option>
                      <option value="FLOATING">Floating (MCLR-linked)</option>
                    </select>
                  </div>
                  <div class="form-group">
                    <label class="inline-flex items-center gap-1.5">
                      Senior Citizen Extra (%)
                      <i class="pi pi-info-circle text-slate-400 text-[11px] cursor-help"
                         [pTooltip]="'TOOLTIPS.SENIOR_CITIZEN_EXTRA' | translate" tooltipPosition="top"></i>
                    </label>
                    <input type="number" formControlName="seniorCitizenExtraRate" min="0" max="5" step="0.25" placeholder="e.g. 0.5" />
                  </div>
                </div>

                <!-- Payout / compounding — deposit-only (loans fold interest into the EMI, they
                     don't "pay out" or "credit" it), AND only meaningful once an Annual Rate is
                     actually set: computeDepositAccrual() short-circuits to zero interest whenever
                     the rate is 0/blank, regardless of what frequency is configured, so showing
                     these with a confident-looking default (Yearly/Quarterly) before a rate exists
                     implied they were already doing something. -->
                <!-- grid-cols-3 (not -2) so this row's columns line up with the Rate/Type/Senior row above -->
                <ng-container *ngIf="!isLoanType">
                  <div class="grid grid-cols-3 gap-3" *ngIf="form.get('interestRate')?.value; else noRateHint">
                    <div class="form-group">
                      <label class="inline-flex items-center gap-1.5">
                        Payout Frequency
                        <i class="pi pi-info-circle text-slate-400 text-[11px] cursor-help"
                           [pTooltip]="'TOOLTIPS.PAYOUT_FREQUENCY' | translate" tooltipPosition="top"></i>
                      </label>
                      <select formControlName="interestPayoutFreq">
                        <option value="MONTHLY">Monthly</option>
                        <option value="QUARTERLY">Quarterly</option>
                        <option value="HALF_YEARLY">Half-Yearly</option>
                        <option value="YEARLY">Yearly</option>
                        <option value="AT_MATURITY">At Maturity</option>
                      </select>
                    </div>
                    <div class="form-group">
                      <label class="inline-flex items-center gap-1.5">
                        Compounding Frequency
                        <i class="pi pi-info-circle text-slate-400 text-[11px] cursor-help"
                           [pTooltip]="'TOOLTIPS.COMPOUNDING_FREQUENCY' | translate" tooltipPosition="top"></i>
                      </label>
                      <select formControlName="compoundingFreq">
                        <option value="DAILY">Daily</option>
                        <option value="MONTHLY">Monthly</option>
                        <option value="QUARTERLY">Quarterly</option>
                        <option value="HALF_YEARLY">Half-Yearly</option>
                        <option value="YEARLY">Yearly</option>
                      </select>
                    </div>
                  </div>
                  <ng-template #noRateHint>
                    <p class="text-[11px] text-slate-400 flex items-center gap-1.5">
                      <i class="pi pi-info-circle text-[10px]"></i>
                      Set an Annual Rate above to configure how it's paid out and compounded — this product currently earns no interest.
                    </p>
                  </ng-template>
                </ng-container>

                <!-- Loans: how often interest accrues on the outstanding
                     principal — not cosmetic. Daily/Weekly count every
                     elapsed day/week; Monthly/Quarterly/Half-Yearly/Yearly
                     only count once a whole period has passed (no proration),
                     mirroring how most Indian retail loans actually bill
                     interest. Reuses the same compoundingFreq column. -->
                <div *ngIf="isLoanType" class="form-group">
                  <label class="inline-flex items-center gap-1.5">
                    Interest Accrual Frequency
                    <i class="pi pi-info-circle text-slate-400 text-[11px] cursor-help"
                       pTooltip="How often interest accrues on the outstanding principal. Monthly/Quarterly/etc. only count once a whole period has passed; Daily/Weekly count every day/week." tooltipPosition="top"></i>
                  </label>
                  <select formControlName="compoundingFreq">
                    <option value="DAILY">Daily</option>
                    <option value="WEEKLY">Weekly</option>
                    <option value="MONTHLY">Monthly</option>
                    <option value="QUARTERLY">Quarterly</option>
                    <option value="HALF_YEARLY">Half-Yearly</option>
                    <option value="YEARLY">Yearly</option>
                  </select>
                </div>

                <!-- When a period actually completes — shared by deposits
                     and loans, one column beside whichever frequency field
                     applies above. See accrual-period.util.ts on the backend
                     for the full rationale. Same visibility rule as the
                     deposit payout/compounding row above: only meaningful
                     once there's an actual rate (or it's a loan, which
                     always has one). -->
                <div class="form-group" *ngIf="isLoanType || form.get('interestRate')?.value">
                  <label class="inline-flex items-center gap-1.5">
                    Interest Posting Timing
                    <i class="pi pi-info-circle text-slate-400 text-[11px] cursor-help"
                       pTooltip="Full Period: a period completes exactly N hours/days after the account's own open/disbursement time. Calendar Boundary: a period completes at the next midnight/month-start — an account opened late in the day still gets credit for that day." tooltipPosition="top"></i>
                  </label>
                  <select formControlName="accrualTimingMode">
                    <option value="ROLLING_24H">Full Period (Rolling)</option>
                    <option value="CALENDAR_BOUNDARY">Calendar Boundary</option>
                  </select>
                </div>
              </div>

              <!-- Tenure (FD / Loan) — unit switches to Days for a DAILY-
                   accrual loan product (daily-collection microfinance style);
                   deposits always stay in months regardless of compounding
                   frequency (a daily-compounding FD is still multi-month). -->
              <div class="grid grid-cols-3 gap-3" *ngIf="isDepositWithTenure || isLoanType">
                <div class="form-group">
                  <label>Min Tenure ({{ tenureUnitLabelValue }}) <span class="text-slate-400 text-[10px] ml-1">(Opt)</span></label>
                  <input type="number" formControlName="minTenureMonths" min="1" [placeholder]="isDailyLoanTenure ? 'e.g. 30' : 'e.g. 6'" />
                </div>
                <div class="form-group">
                  <label>Max Tenure ({{ tenureUnitLabelValue }}) <span class="text-slate-400 text-[10px] ml-1">(Opt)</span></label>
                  <input type="number" formControlName="maxTenureMonths" min="1" [placeholder]="isDailyLoanTenure ? 'e.g. 180' : 'e.g. 360'" />
                </div>
                <div class="form-group">
                  <label>Default Tenure ({{ tenureUnitLabelValue }})</label>
                  <input type="number" formControlName="defaultTenureMonths" min="1" [placeholder]="isDailyLoanTenure ? 'e.g. 90' : 'e.g. 24'" />
                </div>
              </div>

              <!-- Renewal (FD/RD only) — whether a matured deposit under this
                   product gets renewed automatically by the scheduled job, or
                   sits matured awaiting a branch staff member's manual
                   renewal. Manual renewal is always available either way. -->
              <div *ngIf="isDepositWithTenure" class="bg-blue-50/50 dark:bg-blue-900/10 rounded-2xl p-4 border border-blue-100 dark:border-blue-900/40 space-y-3">
                <p class="text-[11px] font-bold text-blue-500 uppercase tracking-widest flex items-center gap-2">
                  <i class="pi pi-refresh text-[10px]"></i> Renewal
                </p>
                <label class="flex items-center gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-700 cursor-pointer select-none hover:border-primary-300 transition-colors">
                  <input type="checkbox" [checked]="form.get('autoRenewalEnabled')?.value"
                         (change)="form.get('autoRenewalEnabled')?.setValue($any($event.target).checked)"
                         class="w-4 h-4 rounded accent-primary-600" />
                  <div>
                    <p class="text-sm font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5">
                      Auto-renew on maturity
                      <i class="pi pi-info-circle text-slate-400 text-[11px] cursor-help"
                         pTooltip="When ON, the scheduled deposit-renewal job automatically renews matured accounts under this product. When OFF, matured accounts wait for a branch staff member to renew manually." tooltipPosition="top"></i>
                    </p>
                    <p class="text-[11px] text-slate-400">Handled by the dedicated renewal job — manual renewal is always available either way</p>
                  </div>
                </label>
                <div class="form-group" *ngIf="form.get('autoRenewalEnabled')?.value">
                  <label class="inline-flex items-center gap-1.5">
                    Auto-Renewal Rate Increase (%)
                    <i class="pi pi-info-circle text-slate-400 text-[11px] cursor-help"
                       pTooltip="Added on top of an account's existing rate when the job auto-renews it. 0 keeps the same rate — this is the branch/bank's call." tooltipPosition="top"></i>
                  </label>
                  <input type="number" formControlName="autoRenewalRateAdjustmentPercent" min="0" max="10" step="0.25" placeholder="0 = keep same rate" />
                </div>
              </div>

              <!-- Loan-specific fields -->
              <div *ngIf="isLoanType" class="bg-red-50/50 dark:bg-red-900/10 rounded-2xl p-4 border border-red-100 dark:border-red-900/40 space-y-3">
                <p class="text-[11px] font-bold text-red-500 uppercase tracking-widest flex items-center gap-2">
                  <i class="pi pi-credit-card text-[10px]"></i> Loan Parameters
                </p>
                <div class="grid grid-cols-2 gap-3">
                  <div class="form-group">
                    <label>Min Loan Amount (₹)</label>
                    <div class="relative">
                      <span class="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm font-semibold z-10 pointer-events-none">₹</span>
                      <input type="number" formControlName="minLoanAmount" min="0" style="padding-left:1.8rem!important" placeholder="e.g. 50000" />
                    </div>
                  </div>
                  <div class="form-group">
                    <label>Max Loan Amount (₹)</label>
                    <div class="relative">
                      <span class="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm font-semibold z-10 pointer-events-none">₹</span>
                      <input type="number" formControlName="maxLoanAmount" min="0" style="padding-left:1.8rem!important" placeholder="e.g. 5000000" />
                    </div>
                  </div>
                  <div class="form-group">
                    <label>Foreclosure Charge (%)</label>
                    <input type="number" formControlName="foreclosureChargePercent" min="0" max="10" step="0.01" placeholder="e.g. 2.0" />
                  </div>
                  <div class="form-group">
                    <label>Penal Interest Rate (extra % p.a.)</label>
                    <input type="number" formControlName="penalInterestRate" min="0" max="30" step="0.01" placeholder="e.g. 2.0" />
                    <small class="text-slate-400 text-[10px]">Added on top of the base rate once a loan passes its due date with principal still outstanding.</small>
                  </div>
                </div>

                <div class="grid grid-cols-2 gap-3 pt-1">
                  <div class="form-group">
                    <label>Processing Fee <span class="text-slate-400 text-[10px] ml-1">(Opt)</span></label>
                    <div class="flex w-full gap-2">
                      <select formControlName="processingFeeType" class="w-28 shrink-0">
                        <option value="">None</option>
                        <option value="FLAT">Flat (₹)</option>
                        <option value="PERCENTAGE">Percent (%)</option>
                      </select>
                      <input type="number" formControlName="processingFeeValue" placeholder="0" class="flex-1 font-mono" />
                    </div>
                  </div>
                  <div class="form-group">
                    <label>Share Account Credit <span class="text-slate-400 text-[10px] ml-1">(Opt)</span></label>
                    <div class="flex w-full gap-2">
                      <select formControlName="shareCreditType" class="w-28 shrink-0">
                        <option value="">None</option>
                        <option value="FLAT">Flat (₹)</option>
                        <option value="PERCENTAGE">Percent (%)</option>
                      </select>
                      <input type="number" formControlName="shareCreditValue" placeholder="0" class="flex-1 font-mono" />
                    </div>
                    <small class="text-slate-400 text-[10px]">Credited to the customer's Share Account at disbursement — requires an active Share Account.</small>
                  </div>
                </div>
              </div>

            </ng-container>

            <!-- ── STEP 3: Limits & Eligibility ───────────────────────── -->
            <ng-container *ngIf="currentStep === 2">

              <!-- Transaction Limits -->
              <div class="bg-slate-50 dark:bg-slate-800/40 rounded-2xl p-4 border border-slate-200 dark:border-slate-700 space-y-3">
                <p class="text-[11px] font-bold text-slate-400 uppercase tracking-widest">Transaction Limits</p>
                <div class="grid grid-cols-3 gap-3">
                  <div class="form-group">
                    <label>Daily Withdrawal (₹)</label>
                    <input type="number" formControlName="dailyWithdrawalLimit" min="0" />
                  </div>
                  <div class="form-group">
                    <label>ATM Daily Limit (₹)</label>
                    <input type="number" formControlName="atmDailyLimit" min="0" />
                  </div>
                  <div class="form-group">
                    <label>Online Txn Limit (₹)</label>
                    <input type="number" formControlName="onlineTxnDailyLimit" min="0" />
                  </div>
                </div>
                <div class="form-group" *ngIf="isLoanType">
                  <label>Overdraft / Sanction Limit (₹) <span class="text-slate-400 text-[10px] ml-1">(OD/CC)</span></label>
                  <div class="relative">
                    <span class="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm font-semibold z-10 pointer-events-none">₹</span>
                    <input type="number" formControlName="overdraftLimit" min="0" style="padding-left:1.8rem!important" />
                  </div>
                </div>
              </div>

              <!-- Eligibility -->
              <div class="space-y-3">
                <p class="text-[11px] font-bold text-slate-400 uppercase tracking-widest">Eligibility Restrictions</p>
                <div class="grid grid-cols-2 gap-3">
                  <label class="flex items-center gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-700 cursor-pointer select-none hover:border-primary-300 transition-colors">
                    <input type="checkbox" [checked]="form.get('seniorCitizenOnly')?.value"
                           (change)="form.get('seniorCitizenOnly')?.setValue($any($event.target).checked)"
                           class="w-4 h-4 rounded accent-primary-600" />
                    <div>
                      <p class="text-sm font-semibold text-slate-800 dark:text-slate-200">Senior Citizens Only</p>
                      <p class="text-[11px] text-slate-400">Age 60+ accounts only</p>
                    </div>
                  </label>
                  <label class="flex items-center gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-700 cursor-pointer select-none hover:border-primary-300 transition-colors">
                    <input type="checkbox" [checked]="form.get('nriOnly')?.value"
                           (change)="form.get('nriOnly')?.setValue($any($event.target).checked)"
                           class="w-4 h-4 rounded accent-primary-600" />
                    <div>
                      <p class="text-sm font-semibold text-slate-800 dark:text-slate-200">NRI Only</p>
                      <p class="text-[11px] text-slate-400">Non-Resident Indians only</p>
                    </div>
                  </label>
                </div>
              </div>

              <!-- Features -->
              <div class="space-y-3">
                <p class="text-[11px] font-bold text-slate-400 uppercase tracking-widest">Product Features</p>
                <div class="grid grid-cols-2 gap-2">
                  <label *ngFor="let feat of featuresList"
                         class="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 cursor-pointer select-none hover:border-primary-300 transition-colors">
                    <input type="checkbox"
                           [checked]="getFeature(feat.key)"
                           (change)="setFeature(feat.key, $any($event.target).checked)"
                           class="w-3.5 h-3.5 rounded accent-primary-600 shrink-0" />
                    <span class="text-xs font-medium text-slate-700 dark:text-slate-300">{{ feat.label }}</span>
                  </label>
                </div>
              </div>

            </ng-container>

            <!-- ── STEP 4: Review ──────────────────────────────────────── -->
            <ng-container *ngIf="currentStep === 3">

              <div class="flex items-center gap-2 bg-primary-50 dark:bg-primary-900/20 border border-primary-200 dark:border-primary-800/40 rounded-xl px-4 py-2.5 text-sm text-primary-700 dark:text-primary-300">
                <i class="pi pi-info-circle text-xs shrink-0"></i>
                Review everything below before {{ editing ? 'saving changes' : 'creating this product' }}. Use "Edit" on any section to go back and change it.
              </div>

              <!-- Product Identity -->
              <div class="bg-slate-50 dark:bg-slate-800/40 rounded-2xl p-4 border border-slate-200 dark:border-slate-700 space-y-3">
                <div class="flex items-center justify-between">
                  <p class="text-[11px] font-bold text-slate-400 uppercase tracking-widest">Product Identity</p>
                  <button type="button" (click)="goToStep(0)" class="text-xs font-bold text-primary-600 hover:text-primary-700 flex items-center gap-1">
                    <i class="pi pi-pencil text-[10px]"></i> Edit
                  </button>
                </div>
                <div class="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
                  <div>
                    <p class="text-[10px] text-slate-400 uppercase tracking-widest">Account Type</p>
                    <p class="font-semibold text-slate-800 dark:text-slate-200">{{ (form.get('accountType')?.value || '—').replace(/_/g, ' ') | titlecase }}</p>
                  </div>
                  <div *ngIf="form.get('accountSubtype')?.value">
                    <p class="text-[10px] text-slate-400 uppercase tracking-widest">Sub-type</p>
                    <p class="font-semibold text-slate-800 dark:text-slate-200">{{ (form.get('accountSubtype')?.value || '').replace(/_/g, ' ') | titlecase }}</p>
                  </div>
                  <div>
                    <p class="text-[10px] text-slate-400 uppercase tracking-widest">Product Name</p>
                    <p class="font-semibold text-slate-800 dark:text-slate-200">{{ form.get('productName')?.value || '—' }}</p>
                  </div>
                  <div>
                    <p class="text-[10px] text-slate-400 uppercase tracking-widest">Currency</p>
                    <p class="font-semibold text-slate-800 dark:text-slate-200 font-mono">{{ form.get('currency')?.value || '—' }}</p>
                  </div>
                  <div>
                    <p class="text-[10px] text-slate-400 uppercase tracking-widest">System Product Code</p>
                    <p class="font-mono font-bold text-primary-600 dark:text-primary-400">{{ editing ? editing.productCode : previewProductCode() }}</p>
                  </div>
                  <div *ngIf="isGlobalMode">
                    <p class="text-[10px] text-slate-400 uppercase tracking-widest">Bank Scope</p>
                    <p class="font-semibold text-slate-800 dark:text-slate-200">{{ resolvedBank ? resolvedBank.name : 'Platform-level (no bank)' }}</p>
                  </div>
                  <div class="col-span-2" *ngIf="form.get('description')?.value">
                    <p class="text-[10px] text-slate-400 uppercase tracking-widest">Description</p>
                    <p class="text-slate-600 dark:text-slate-300">{{ form.get('description')?.value }}</p>
                  </div>
                </div>
              </div>

              <!-- Financial Config -->
              <div class="bg-emerald-50/50 dark:bg-emerald-900/10 rounded-2xl p-4 border border-emerald-100 dark:border-emerald-900/40 space-y-3">
                <div class="flex items-center justify-between">
                  <p class="text-[11px] font-bold text-emerald-600 uppercase tracking-widest">Financial Config</p>
                  <button type="button" (click)="goToStep(1)" class="text-xs font-bold text-primary-600 hover:text-primary-700 flex items-center gap-1">
                    <i class="pi pi-pencil text-[10px]"></i> Edit
                  </button>
                </div>
                <div class="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
                  <div>
                    <p class="text-[10px] text-slate-400 uppercase tracking-widest">Annual Rate</p>
                    <p class="font-semibold text-slate-800 dark:text-slate-200">{{ form.get('interestRate')?.value || 0 }}% p.a. ({{ form.get('interestRateType')?.value === 'FLOATING' ? 'Floating' : 'Fixed' }})</p>
                  </div>
                  <div>
                    <p class="text-[10px] text-slate-400 uppercase tracking-widest">{{ isLoanType ? 'Interest Accrual Frequency' : 'Compounding Frequency' }}</p>
                    <p class="font-semibold text-slate-800 dark:text-slate-200">{{ form.get('compoundingFreq')?.value | titlecase }}</p>
                  </div>
                  <ng-container *ngIf="!isLoanType">
                    <div>
                      <p class="text-[10px] text-slate-400 uppercase tracking-widest">Payout Frequency</p>
                      <p class="font-semibold text-slate-800 dark:text-slate-200">{{ (form.get('interestPayoutFreq')?.value || '').replace(/_/g, ' ') | titlecase }}</p>
                    </div>
                    <div>
                      <p class="text-[10px] text-slate-400 uppercase tracking-widest">Min Opening / Min Balance</p>
                      <p class="font-semibold text-slate-800 dark:text-slate-200">&#8377;{{ form.get('minimumOpeningAmount')?.value || 0 | number:'1.0-0' }} / &#8377;{{ form.get('minimumBalance')?.value || 0 | number:'1.0-0' }}</p>
                    </div>
                  </ng-container>
                  <ng-container *ngIf="isLoanType">
                    <div>
                      <p class="text-[10px] text-slate-400 uppercase tracking-widest">Loan Amount Range</p>
                      <p class="font-semibold text-slate-800 dark:text-slate-200">&#8377;{{ form.get('minLoanAmount')?.value || 0 | number:'1.0-0' }} – &#8377;{{ form.get('maxLoanAmount')?.value || 0 | number:'1.0-0' }}</p>
                    </div>
                    <div>
                      <p class="text-[10px] text-slate-400 uppercase tracking-widest">Processing Fee</p>
                      <p class="font-semibold text-slate-800 dark:text-slate-200">
                        {{ form.get('processingFeeType')?.value ? (form.get('processingFeeType')?.value === 'FLAT' ? '₹' + form.get('processingFeeValue')?.value : form.get('processingFeeValue')?.value + '%') : 'None' }}
                      </p>
                    </div>
                    <div>
                      <p class="text-[10px] text-slate-400 uppercase tracking-widest">Share Account Credit</p>
                      <p class="font-semibold text-slate-800 dark:text-slate-200">
                        {{ form.get('shareCreditType')?.value ? (form.get('shareCreditType')?.value === 'FLAT' ? '₹' + form.get('shareCreditValue')?.value : form.get('shareCreditValue')?.value + '%') : 'None' }}
                      </p>
                    </div>
                    <div>
                      <p class="text-[10px] text-slate-400 uppercase tracking-widest">Penal / Foreclosure</p>
                      <p class="font-semibold text-slate-800 dark:text-slate-200">+{{ form.get('penalInterestRate')?.value || 0 }}% / {{ form.get('foreclosureChargePercent')?.value || 0 }}%</p>
                    </div>
                  </ng-container>
                  <div *ngIf="isDepositWithTenure || isLoanType">
                    <p class="text-[10px] text-slate-400 uppercase tracking-widest">Tenure ({{ tenureUnitLabelValue }})</p>
                    <p class="font-semibold text-slate-800 dark:text-slate-200">
                      {{ form.get('minTenureMonths')?.value || '—' }} – {{ form.get('maxTenureMonths')?.value || '—' }} (default {{ form.get('defaultTenureMonths')?.value || '—' }})
                    </p>
                  </div>
                </div>
              </div>

              <!-- Limits & Eligibility -->
              <div class="bg-slate-50 dark:bg-slate-800/40 rounded-2xl p-4 border border-slate-200 dark:border-slate-700 space-y-3">
                <div class="flex items-center justify-between">
                  <p class="text-[11px] font-bold text-slate-400 uppercase tracking-widest">Limits &amp; Eligibility</p>
                  <button type="button" (click)="goToStep(2)" class="text-xs font-bold text-primary-600 hover:text-primary-700 flex items-center gap-1">
                    <i class="pi pi-pencil text-[10px]"></i> Edit
                  </button>
                </div>
                <div class="grid grid-cols-3 gap-x-4 gap-y-2.5 text-sm">
                  <div>
                    <p class="text-[10px] text-slate-400 uppercase tracking-widest">Daily Withdrawal</p>
                    <p class="font-semibold text-slate-800 dark:text-slate-200">&#8377;{{ form.get('dailyWithdrawalLimit')?.value || 0 | number:'1.0-0' }}</p>
                  </div>
                  <div>
                    <p class="text-[10px] text-slate-400 uppercase tracking-widest">ATM Daily Limit</p>
                    <p class="font-semibold text-slate-800 dark:text-slate-200">&#8377;{{ form.get('atmDailyLimit')?.value || 0 | number:'1.0-0' }}</p>
                  </div>
                  <div>
                    <p class="text-[10px] text-slate-400 uppercase tracking-widest">Online Txn Limit</p>
                    <p class="font-semibold text-slate-800 dark:text-slate-200">&#8377;{{ form.get('onlineTxnDailyLimit')?.value || 0 | number:'1.0-0' }}</p>
                  </div>
                </div>
                <div class="flex flex-wrap gap-2 pt-1">
                  <span *ngIf="form.get('seniorCitizenOnly')?.value" class="badge badge-blue text-[10px]">Senior Citizens Only</span>
                  <span *ngIf="form.get('nriOnly')?.value" class="badge badge-blue text-[10px]">NRI Only</span>
                  <span *ngFor="let feat of featuresList" [class.hidden]="!getFeature(feat.key)" class="badge badge-green text-[10px]">{{ feat.label }}</span>
                  <span *ngIf="!form.get('seniorCitizenOnly')?.value && !form.get('nriOnly')?.value && !hasAnyFeature()" class="text-xs text-slate-400">No restrictions or extra features selected.</span>
                </div>
              </div>

            </ng-container>

          </form>
        </div>

        <!-- Dialog Footer -->
        <div class="px-6 py-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between shrink-0 bg-slate-50/50 dark:bg-slate-800/30">
          <button type="button" (click)="prevStep()" [disabled]="currentStep === 0"
                  class="btn-secondary px-4 py-2 text-sm gap-1.5 disabled:opacity-40">
            <i class="pi pi-chevron-left text-xs"></i> Back
          </button>

          <!-- Progress dots -->
          <div class="flex items-center gap-1.5">
            <div *ngFor="let s of steps; let i = index"
                 class="rounded-full h-1.5 transition-all duration-300"
                 [class.w-5]="currentStep === i" [class.w-1.5]="currentStep !== i"
                 [class.bg-primary-600]="currentStep === i"
                 [class.bg-slate-300]="currentStep !== i"
                 [class.dark:bg-slate-600]="currentStep !== i"></div>
          </div>

          <div class="flex items-center gap-2">
            <button *ngIf="currentStep < steps.length - 1" type="button" (click)="nextStep()"
                    class="btn-primary px-5 py-2 text-sm gap-1.5">
              {{ currentStep === steps.length - 2 ? 'Review' : 'Next' }} <i class="pi pi-chevron-right text-xs"></i>
            </button>
            <button *ngIf="currentStep === steps.length - 1" type="button" (click)="save()"
                    [disabled]="saving()" class="btn-primary px-5 py-2 text-sm gap-2">
              <i *ngIf="saving()" class="pi pi-spin pi-spinner text-xs"></i>
              <i *ngIf="!saving()" class="pi pi-check text-xs"></i>
              {{ saving() ? 'Saving...' : (editing ? 'Save Changes' : 'Create Product') }}
            </button>
          </div>
        </div>
        </div><!-- end main wizard pane -->

        <!-- ── SIMULATION PANEL — collapsed to zero width until "Simulate" is
             clicked (no dead placeholder space), then animates open to share
             the dialog with the wizard pane. The outer shell always stays in
             the DOM so the width/opacity change can transition; only the
             content inside is conditionally rendered. ──────────────── -->
        <div class="flex flex-col h-full"
             [class.overflow-hidden]="!showSimPanel"
             [style.flex]="showSimPanel ? '1 1 0%' : '0 0 0%'"
             [style.min-width.px]="showSimPanel ? 480 : 0"
             [style.opacity]="showSimPanel ? 1 : 0"
             [style.border-left]="showSimPanel ? '1px solid #e2e8f0' : '1px solid transparent'"
             style="background:#f8fafc; min-height:0;
                    transition: flex-grow .35s cubic-bezier(.4,0,.2,1), min-width .35s cubic-bezier(.4,0,.2,1), opacity .25s ease .08s, border-left-color .2s ease;">

          <!-- ── FULL SIMULATOR when visible ── -->
          <ng-container *ngIf="showSimPanel">

            <!-- Header -->
            <div class="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shrink-0">
              <div class="flex items-center gap-3">
                <div class="w-10 h-10 rounded-2xl bg-violet-100 dark:bg-violet-900/40 flex items-center justify-center">
                  <i class="pi pi-calculator text-violet-600 dark:text-violet-400 text-lg"></i>
                </div>
                <div>
                  <p class="font-bold text-slate-900 dark:text-white text-base">Financial Simulator</p>
                  <p class="text-xs text-slate-400">Updates live as you change values in the form</p>
                </div>
              </div>
              <button type="button" (click)="toggleSimPanel()"
                      class="flex items-center gap-2 text-sm font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-white px-4 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors border border-slate-200 dark:border-slate-600">
                <i class="pi pi-times text-xs"></i> Close
              </button>
            </div>

            <!-- Config badges -->
            <div class="flex flex-wrap gap-2 px-6 py-3 border-b border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0">
              <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-violet-100 text-violet-700">
                <i class="pi pi-percentage text-[10px]"></i>{{ form.get('interestRate')?.value || '0' }}% p.a.
              </span>
              <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold"
                    [class.bg-amber-100]="form.get('interestRateType')?.value === 'FLOATING'"
                    [class.text-amber-700]="form.get('interestRateType')?.value === 'FLOATING'"
                    [class.bg-blue-100]="form.get('interestRateType')?.value !== 'FLOATING'"
                    [class.text-blue-700]="form.get('interestRateType')?.value !== 'FLOATING'">
                {{ form.get('interestRateType')?.value === 'FLOATING' ? 'Floating Rate' : 'Fixed Rate' }}
              </span>
              <span *ngIf="!isLoanType" class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-700">
                Compound: {{ form.get('compoundingFreq')?.value }}
              </span>
              <span *ngIf="!isLoanType" class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-600">
                Payout: {{ form.get('interestPayoutFreq')?.value }}
              </span>
              <span *ngIf="(form.get('seniorCitizenExtraRate')?.value || 0) > 0" class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-teal-100 text-teal-700">
                +{{ form.get('seniorCitizenExtraRate')?.value }}% Senior
              </span>
              <span *ngIf="isLoanType && form.get('compoundingFreq')?.value" class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-indigo-100 text-indigo-700">
                Accrues: {{ form.get('compoundingFreq')?.value }}
              </span>
              <span *ngIf="isLoanType && form.get('processingFeeType')?.value" class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-700">
                {{ form.get('processingFeeType')?.value === 'FLAT' ? '₹' + form.get('processingFeeValue')?.value : form.get('processingFeeValue')?.value + '%' }} Processing Fee
              </span>
              <span *ngIf="isLoanType && form.get('shareCreditType')?.value" class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-700">
                {{ form.get('shareCreditType')?.value === 'FLAT' ? '₹' + form.get('shareCreditValue')?.value : form.get('shareCreditValue')?.value + '%' }} Share Credit
              </span>
              <span *ngIf="isLoanType && (form.get('penalInterestRate')?.value || 0) > 0" class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-red-100 text-red-700">
                +{{ form.get('penalInterestRate')?.value }}% Penal
              </span>
            </div>

            <!-- Scrollable body -->
            <!-- block flow + space-y, NOT display:flex/gap — flex children get
                 flex-shrink:1 by default, which SQUISHES cards below their
                 natural height to fit the container instead of letting the
                 container legitimately overflow and scroll. Block children
                 keep their real height, so overflow-y-auto above actually
                 triggers a scrollbar instead of silently clipping content. -->
            <div class="overflow-y-auto flex-1 modal-scrollbar space-y-5" style="padding:24px; min-height:0;">

              <!-- Sim inputs -->
              <div class="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 p-5">
                <p class="text-xs font-black text-slate-400 uppercase tracking-widest mb-4">Simulation Inputs</p>
                <div class="grid gap-5" [class.grid-cols-2]="!isLoanType" [class.grid-cols-3]="isLoanType">
                  <div class="form-group !mb-0">
                    <label>{{ isLoanType ? 'Loan Amount' : 'Principal Amount' }} (&#8377;)</label>
                    <div class="relative">
                      <span class="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-sm pointer-events-none z-10">&#8377;</span>
                      <input type="number" [(ngModel)]="simAmount" (ngModelChange)="computeSimulation()"
                             [ngModelOptions]="{ standalone: true }" style="padding-left:1.8rem!important"
                             [placeholder]="isLoanType ? '500000' : '100000'" min="1" />
                    </div>
                    <p *ngIf="isLoanType && (form.get('minLoanAmount')?.value || form.get('maxLoanAmount')?.value)" class="text-xs text-slate-400 mt-1">
                      Range: &#8377;{{ (form.get('minLoanAmount')?.value || 0) | number:'1.0-0' }} &#8211; &#8377;{{ (form.get('maxLoanAmount')?.value || 0) | number:'1.0-0' }}
                    </p>
                  </div>
                  <div class="form-group !mb-0">
                    <label>Tenure ({{ tenureUnitLabelValue }})</label>
                    <input type="number" [(ngModel)]="simTenure" (ngModelChange)="computeSimulation()"
                           [ngModelOptions]="{ standalone: true }" placeholder="12" min="1" />
                    <p *ngIf="simResults?.minTenure || simResults?.maxTenure" class="text-xs text-slate-400 mt-1">
                      <ng-container *ngIf="simResults.minTenure">Min: {{ simResults.minTenure }}{{ isDailyLoanTenure ? 'd' : 'm' }}</ng-container>
                      <ng-container *ngIf="simResults.minTenure && simResults.maxTenure"> &middot; </ng-container>
                      <ng-container *ngIf="simResults.maxTenure">Max: {{ simResults.maxTenure }}{{ isDailyLoanTenure ? 'd' : 'm' }}</ng-container>
                    </p>
                  </div>
                  <!-- Loan-only: "if paid off in N days, what's owed" — a real
                       simulation input on equal footing with Amount/Tenure,
                       not a secondary control tucked inside the results card. -->
                  <div class="form-group !mb-0" *ngIf="isLoanType">
                    <label class="inline-flex items-center gap-1.5">
                      Days Until Closure
                      <i class="pi pi-info-circle text-slate-400 text-[11px] cursor-help"
                         pTooltip="Enter any number of days to see exactly how much principal, interest and total the customer would owe to close the loan that many days from now." tooltipPosition="top"></i>
                    </label>
                    <input type="number" [(ngModel)]="simClosureDays" (ngModelChange)="computeSimulation()"
                           [ngModelOptions]="{ standalone: true }" placeholder="30" min="1" />
                  </div>
                </div>
              </div>

              <!-- No rate prompt -->
              <div *ngIf="!form.get('interestRate')?.value" class="bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-slate-300 p-10 text-center">
                <i class="pi pi-percentage text-5xl text-slate-200 block mb-4"></i>
                <p class="text-base font-semibold text-slate-500">Enter Annual Interest Rate in the form</p>
                <p class="text-sm text-slate-400 mt-1">Results appear instantly as you type</p>
              </div>

              <!-- ======================== DEPOSIT ======================== -->
              <ng-container *ngIf="!isLoanType && form.get('interestRate')?.value && simResults">

                <!-- Floating warning -->
                <div *ngIf="simResults.rateType === 'FLOATING'" class="flex items-center gap-3 bg-amber-50 border border-amber-200 rounded-2xl px-5 py-4 text-sm text-amber-700">
                  <i class="pi pi-exclamation-triangle text-amber-500 text-lg shrink-0"></i>
                  <span><strong>Floating Rate Product</strong> — figures are indicative. Returns vary with MCLR/Repo changes.</span>
                </div>

                <!-- Hero -->
                <div class="rounded-2xl overflow-hidden shadow-sm">
                  <div class="bg-gradient-to-r from-emerald-600 to-teal-600 p-6">
                    <p class="text-emerald-100 text-xs font-bold uppercase tracking-widest">{{ simResults.payFreq === 'AT_MATURITY' ? 'Cumulative Maturity Amount' : 'Total Amount Received' }}</p>
                    <p class="text-5xl font-black text-white mt-2">&#8377;{{ simResults.maturityAmount | number:'1.0-0' }}</p>
                    <p class="text-emerald-100 mt-2">Principal &#8377;{{ simAmount | number:'1.0-0' }} + Interest &#8377;{{ simResults.compoundInterest | number:'1.0-0' }}</p>
                  </div>
                  <div class="grid grid-cols-4 divide-x divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900 border border-t-0 border-slate-200 dark:border-slate-700 rounded-b-2xl">
                    <div class="p-4 text-center">
                      <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Compound Interest</p>
                      <p class="text-lg font-black text-emerald-600 mt-1">&#8377;{{ simResults.compoundInterest | number:'1.0-0' }}</p>
                      <p class="text-[10px] text-slate-400 mt-0.5">{{ simResults.compFreq }}</p>
                    </div>
                    <div class="p-4 text-center">
                      <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Simple Interest</p>
                      <p class="text-lg font-black text-blue-600 mt-1">&#8377;{{ simResults.simpleInterest | number:'1.0-0' }}</p>
                      <p class="text-[10px] text-slate-400 mt-0.5">flat {{ form.get('interestRate')?.value }}%</p>
                    </div>
                    <div class="p-4 text-center">
                      <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Eff. Annual Rate</p>
                      <p class="text-lg font-black text-violet-600 mt-1">{{ simResults.effectiveRate | number:'1.3-3' }}%</p>
                      <p class="text-[10px] text-slate-400 mt-0.5">vs {{ form.get('interestRate')?.value }}% nominal</p>
                    </div>
                    <div class="p-4 text-center">
                      <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Compounding Bonus</p>
                      <p class="text-lg font-black text-teal-600 mt-1">+&#8377;{{ (simResults.compoundInterest - simResults.simpleInterest) | number:'1.0-0' }}</p>
                      <p class="text-[10px] text-slate-400 mt-0.5">extra earned</p>
                    </div>
                  </div>
                </div>

                <!-- Compound vs Simple bar chart -->
                <div class="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 p-5">
                  <p class="text-xs font-black text-slate-400 uppercase tracking-widest mb-5">Compounding vs Simple Interest</p>
                  <div class="space-y-4">
                    <div>
                      <div class="flex justify-between text-sm mb-2">
                        <span class="font-semibold text-slate-700 flex items-center gap-2"><span class="w-3 h-3 rounded-sm bg-emerald-500 inline-block"></span>With {{ simResults.compFreq }} Compounding</span>
                        <span class="font-black text-emerald-700">&#8377;{{ simResults.compoundInterest | number:'1.0-0' }}</span>
                      </div>
                      <div class="h-8 bg-slate-100 dark:bg-slate-700 rounded-xl overflow-hidden">
                        <div class="h-full bg-gradient-to-r from-emerald-400 to-teal-500 rounded-xl flex items-center justify-end px-3" style="width:100%">
                          <span class="text-xs font-bold text-white">&#8377;{{ simResults.compoundInterest | number:'1.0-0' }}</span>
                        </div>
                      </div>
                    </div>
                    <div>
                      <div class="flex justify-between text-sm mb-2">
                        <span class="font-semibold text-slate-700 flex items-center gap-2"><span class="w-3 h-3 rounded-sm bg-blue-400 inline-block"></span>Without Compounding (Flat Rate)</span>
                        <span class="font-black text-blue-700">&#8377;{{ simResults.simpleInterest | number:'1.0-0' }}</span>
                      </div>
                      <div class="h-8 bg-slate-100 dark:bg-slate-700 rounded-xl overflow-hidden">
                        <div class="h-full bg-gradient-to-r from-blue-300 to-blue-500 rounded-xl flex items-center justify-end px-3 transition-all duration-700"
                             [style.width]="((simResults.simpleInterest / simResults.compoundInterest) * 100) + '%'">
                          <span class="text-xs font-bold text-white">&#8377;{{ simResults.simpleInterest | number:'1.0-0' }}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                  <div class="mt-4 bg-emerald-50 dark:bg-emerald-900/20 rounded-xl px-4 py-3 text-sm text-emerald-700 text-center">
                    <strong>{{ simResults.compFreq }} compounding</strong> earns <strong>&#8377;{{ (simResults.compoundInterest - simResults.simpleInterest) | number:'1.0-0' }} more</strong> than simple interest over {{ simResults.N }} months
                  </div>
                </div>

                <!-- Payout schedule -->
                <div class="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                  <div class="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                    <div>
                      <p class="text-xs font-black text-slate-500 uppercase tracking-widest">Interest Payout Schedule</p>
                      <p class="text-xs text-slate-400 mt-1">{{ simResults.payFreq === 'AT_MATURITY' ? 'Cumulative — interest compounds internally, paid at maturity' : 'Non-cumulative — bank credits interest to account each period' }}</p>
                    </div>
                    <span class="text-xs font-bold px-3 py-1 rounded-full"
                          [class.bg-emerald-100]="simResults.payFreq === 'AT_MATURITY'"
                          [class.text-emerald-700]="simResults.payFreq === 'AT_MATURITY'"
                          [class.bg-blue-100]="simResults.payFreq !== 'AT_MATURITY'"
                          [class.text-blue-700]="simResults.payFreq !== 'AT_MATURITY'">
                      {{ form.get('interestPayoutFreq')?.value }}
                    </span>
                  </div>
                  <div class="divide-y divide-slate-100 dark:divide-slate-800">
                    <div *ngFor="let row of simResults.payoutSchedule"
                         class="flex items-center justify-between px-5 py-4"
                         [class.bg-emerald-50]="row.highlight"
                         [class.dark:bg-emerald-900\/10]="row.highlight">
                      <span class="text-sm text-slate-600 dark:text-slate-400">{{ row.label }}</span>
                      <span class="text-lg font-black font-mono ml-4"
                            [class.text-emerald-700]="row.highlight"
                            [class.text-slate-700]="!row.highlight">
                        &#8377;{{ row.amount | number:'1.2-2' }}
                      </span>
                    </div>
                  </div>
                </div>

                <!-- Senior citizen -->
                <div *ngIf="simResults.seniorExtra > 0" class="bg-teal-50 dark:bg-teal-900/20 rounded-2xl border border-teal-200 overflow-hidden">
                  <div class="px-5 py-3 bg-teal-100/60 border-b border-teal-200">
                    <p class="text-xs font-black text-teal-700 uppercase tracking-widest">Senior Citizen Special Rate (+{{ simResults.seniorExtra }}% extra)</p>
                  </div>
                  <div class="grid grid-cols-3 divide-x divide-teal-100">
                    <div class="p-5 text-center">
                      <p class="text-xs text-teal-600 font-semibold mb-1">Regular Rate</p>
                      <p class="text-2xl font-black text-slate-700">{{ form.get('interestRate')?.value }}%</p>
                      <p class="text-sm text-slate-500 mt-1">&#8377;{{ simResults.maturityAmount | number:'1.0-0' }}</p>
                    </div>
                    <div class="p-5 text-center bg-teal-50">
                      <p class="text-xs text-teal-600 font-semibold mb-1">Senior Rate</p>
                      <p class="text-2xl font-black text-teal-700">{{ (+(form.get('interestRate')?.value || 0) + simResults.seniorExtra).toFixed(2) }}%</p>
                      <p class="text-sm font-bold text-teal-600 mt-1">&#8377;{{ simResults.seniorMaturity | number:'1.0-0' }}</p>
                    </div>
                    <div class="p-5 text-center">
                      <p class="text-xs text-teal-600 font-semibold mb-1">Extra Earned</p>
                      <p class="text-2xl font-black text-emerald-600">+&#8377;{{ simResults.seniorExtra2 | number:'1.0-0' }}</p>
                      <p class="text-xs text-slate-500 mt-1">senior benefit</p>
                    </div>
                  </div>
                </div>

                <!-- Year-by-year growth chart -->
                <div class="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 p-5">
                  <div class="flex items-center justify-between mb-5">
                    <p class="text-xs font-black text-slate-400 uppercase tracking-widest">Year-by-Year Growth ({{ simResults.compFreq }} Compounding)</p>
                    <span class="text-xs text-slate-400">Max: &#8377;{{ simResults.maturityAmount | number:'1.0-0' }}</span>
                  </div>
                  <div class="space-y-3">
                    <ng-container *ngFor="let row of simResults.yearGrowth">
                      <div class="flex items-center gap-3">
                        <span class="text-xs font-bold text-slate-500 w-10 shrink-0 text-right">Yr {{ row.year }}</span>
                        <div class="flex-1 relative h-8 bg-slate-100 dark:bg-slate-700 rounded-lg overflow-hidden">
                          <div class="absolute inset-y-0 left-0 bg-blue-200 rounded-lg" [style.width]="((simAmount / simResults.maturityAmount) * 100) + '%'"></div>
                          <div class="absolute inset-y-0 left-0 bg-gradient-to-r from-blue-400 to-emerald-500 rounded-lg transition-all duration-700"
                               [style.width]="((row.amount / simResults.maturityAmount) * 100) + '%'"></div>
                          <div class="absolute inset-0 flex items-center px-3">
                            <span class="text-xs font-bold text-white drop-shadow">&#8377;{{ row.amount | number:'1.0-0' }}</span>
                            <span *ngIf="simResults.seniorExtra > 0 && row.seniorAmount" class="ml-auto text-[11px] font-bold text-teal-100">&#8377;{{ row.seniorAmount | number:'1.0-0' }}</span>
                          </div>
                        </div>
                        <span class="text-xs font-bold text-emerald-600 w-20 shrink-0 text-right">+&#8377;{{ row.interest | number:'1.0-0' }}</span>
                      </div>
                    </ng-container>
                  </div>
                  <div class="flex items-center gap-5 mt-4 text-xs">
                    <span class="flex items-center gap-2"><span class="w-3 h-3 rounded-sm bg-blue-200 inline-block"></span>Principal</span>
                    <span class="flex items-center gap-2"><span class="w-3 h-3 rounded-sm bg-emerald-400 inline-block"></span>Interest accrued</span>
                    <span *ngIf="simResults.seniorExtra > 0" class="flex items-center gap-2 text-teal-600">Senior value</span>
                  </div>
                </div>

              </ng-container>

              <!-- ======================== LOAN ======================== -->
              <ng-container *ngIf="isLoanType && form.get('interestRate')?.value && simResults">

                <!-- Early-closure scenario — the primary question a maker/
                     customer actually asks: "if I pay it all off in N days,
                     what do I owe?" Flexible accrual, no fixed EMI — matches
                     the real disbursement/repayment engine exactly. -->
                <div class="rounded-2xl overflow-hidden shadow-sm">
                  <div class="bg-gradient-to-r from-red-600 to-rose-600 p-6">
                    <div class="text-center">
                      <p class="text-red-100 text-xs font-bold uppercase tracking-widest">Total Payable to Close ({{ simClosureDays }} {{ simClosureDays === 1 ? 'day' : 'days' }} from now)</p>
                      <p class="text-4xl font-black text-white mt-2 break-all leading-none">&#8377;{{ simResults.totalPayableToClose | number:'1.2-2' }}</p>
                      <p class="text-red-100 mt-3 text-sm">Accrues {{ simResults.compFreq | titlecase }} on &#8377;{{ simAmount | number:'1.0-0' }} at {{ form.get('interestRate')?.value }}% p.a.</p>
                    </div>
                    <p *ngIf="simResults.isOverdue" class="text-amber-200 text-xs mt-3 flex items-center justify-center gap-1.5">
                      <i class="pi pi-exclamation-triangle text-[10px]"></i> Past the {{ simResults.N }}-{{ isDailyLoanTenure ? 'day' : 'month' }} sanctioned tenure ({{ simResults.dueDateDays }} days) — penalty rate applies for the overdue portion.
                    </p>
                  </div>
                  <div class="grid grid-cols-3 divide-x divide-slate-100 bg-white dark:bg-slate-900 border border-t-0 border-slate-200 rounded-b-2xl">
                    <div class="p-4 text-center">
                      <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Principal</p>
                      <p class="text-xl font-black text-blue-600 mt-1">&#8377;{{ simAmount | number:'1.0-0' }}</p>
                    </div>
                    <div class="p-4 text-center">
                      <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Interest ({{ simClosureDays }}d)</p>
                      <p class="text-xl font-black text-red-600 mt-1">&#8377;{{ simResults.closureInterest | number:'1.2-2' }}</p>
                    </div>
                    <div class="p-4 text-center">
                      <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Foreclosure Charge</p>
                      <p class="text-xl font-black text-amber-600 mt-1">&#8377;{{ simResults.forecloseFee | number:'1.0-0' }}</p>
                    </div>
                  </div>
                </div>

                <!-- Charges at disbursement -->
                <div *ngIf="simResults.processingFee > 0 || simResults.shareCredit > 0"
                     class="bg-amber-50 rounded-2xl border border-amber-200 overflow-hidden">
                  <div class="px-5 py-3 bg-amber-100/60 border-b border-amber-200">
                    <p class="text-xs font-black text-amber-700 uppercase tracking-widest">Charges at Disbursement</p>
                  </div>
                  <div class="p-5 space-y-4">
                    <div *ngIf="simResults.processingFee > 0" class="flex items-center justify-between">
                      <div>
                        <p class="font-semibold text-amber-800">Processing Fee</p>
                        <p class="text-xs text-amber-600 mt-0.5">Deducted from the payout, not added to the debt</p>
                      </div>
                      <p class="text-lg font-black text-amber-700">&#8377;{{ simResults.processingFee | number:'1.0-0' }}</p>
                    </div>
                    <div *ngIf="simResults.shareCredit > 0" class="flex items-center justify-between border-t border-amber-200 pt-4">
                      <div>
                        <p class="font-semibold text-amber-800">Share Account Credit</p>
                        <p class="text-xs text-amber-600 mt-0.5">Credited to the customer's Share Account</p>
                      </div>
                      <p class="text-lg font-black text-amber-700">&#8377;{{ simResults.shareCredit | number:'1.0-0' }}</p>
                    </div>
                    <div class="flex items-center justify-between border-t border-amber-300 pt-4">
                      <p class="font-bold text-amber-900">Net to Wallet</p>
                      <p class="text-xl font-black text-amber-900">&#8377;{{ simResults.netToWallet | number:'1.0-0' }}</p>
                    </div>
                  </div>
                </div>

                <!-- Penal -->
                <div *ngIf="simResults.penalRate > 0" class="flex items-start gap-4 bg-red-50 border border-red-200 rounded-2xl p-5">
                  <i class="pi pi-exclamation-circle text-red-500 text-2xl shrink-0 mt-0.5"></i>
                  <div>
                    <p class="font-bold text-red-700">Penal Interest: +{{ simResults.penalRate }}% p.a. once overdue</p>
                    <p class="text-sm text-red-600 mt-1">Added on top of the base rate for every accrual period once the sanctioned tenure ({{ simResults.N }} {{ isDailyLoanTenure ? 'days' : 'months' }}) has passed with principal still outstanding.</p>
                  </div>
                </div>

                <!-- Accrual-over-time table — replaces the old fixed-EMI
                     amortization schedule, which doesn't apply here: there is
                     no fixed installment, interest simply accrues on the
                     outstanding principal at the configured frequency. -->
                <div class="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 overflow-hidden">
                  <div class="px-5 py-4 bg-slate-50 border-b border-slate-200">
                    <p class="text-xs font-black text-slate-500 uppercase tracking-widest">If Left Unpaid — Interest Accrual Over Time</p>
                  </div>
                  <table class="w-full">
                    <thead>
                      <tr class="border-b border-slate-100 bg-slate-50/50">
                        <th class="text-left px-5 py-3 text-xs font-bold text-slate-500">Days Elapsed</th>
                        <th class="text-right px-5 py-3 text-xs font-bold text-red-500">Interest Accrued</th>
                        <th *ngIf="simResults.penalRate > 0" class="text-right px-5 py-3 text-xs font-bold text-amber-600">Penalty Applied</th>
                        <th class="text-right px-5 py-3 text-xs font-bold text-slate-400">Total Payable</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr *ngFor="let row of simResults.accrualOverTime" class="border-b border-slate-50 hover:bg-slate-50 transition-colors" [class.bg-red-50]="row.penalty > 0">
                        <td class="px-5 py-3 text-sm font-semibold text-slate-700">
                          {{ row.days }} days
                          <!-- Past the sanctioned tenure but no penalty PERIOD has fully
                               elapsed yet (period-based accrual, not a calendar cutoff) —
                               distinct from an actual penalty already being charged. -->
                          <span *ngIf="row.pastDue && row.penalty === 0" class="text-[10px] font-bold text-slate-400 ml-1">(past due)</span>
                          <span *ngIf="row.penalty > 0" class="text-[10px] font-bold text-red-500 ml-1">(overdue — penalty applied)</span>
                        </td>
                        <td class="px-5 py-3 text-right font-mono font-bold text-red-500">&#8377;{{ row.interest | number:'1.2-2' }}</td>
                        <td *ngIf="simResults.penalRate > 0" class="px-5 py-3 text-right font-mono"
                            [class.font-bold]="row.penalty > 0" [class.text-amber-600]="row.penalty > 0" [class.text-slate-300]="row.penalty === 0">
                          &#8377;{{ row.penalty | number:'1.2-2' }}
                        </td>
                        <td class="px-5 py-3 text-right font-mono text-slate-600">&#8377;{{ row.total | number:'1.2-2' }}</td>
                      </tr>
                    </tbody>
                  </table>
                  <div class="px-5 py-3 bg-slate-50 border-t border-slate-100 text-xs text-slate-400">
                    {{ simResults.compFreq | titlecase }} accrual: interest only counts once a whole {{ (simResults.periodDays === 1 ? 'day' : simResults.periodDays === 7 ? 'week' : simResults.periodDays + '-day period') }} has elapsed — no proration.
                  </div>
                </div>

              </ng-container>

            </div><!-- end scrollable body -->
          </ng-container><!-- end showSimPanel -->
        </div><!-- end simulation panel -->

      </div><!-- end outer dual-pane wrapper -->
    </p-dialog>
  `,
})
export class BankAccountProductsComponent implements OnInit, OnDestroy, OnChanges {
  // When bound (Bank Detail "Account Products" tab) → strictly bank-scoped.
  // When omitted (global "Manage Bank Products" page) → global mode: lists/creates
  // across banks + platform templates, and the dialog exposes a Bank-scope picker.
  @Input() bankId?: string | null;

  get isGlobalMode(): boolean { return !this.bankId; }
  /**
   * Bank is only ever freely searchable for a platform user (no bankId of
   * their own) creating a brand-new product — that's the one case where
   * "leave empty for platform-level" is a real choice. Editing locks it
   * (immutable once a product exists), and a bank-scoped user (Bank Admin
   * etc.) never gets a choice at all: the backend forces their own bank
   * regardless of what's submitted, so showing an open search field there
   * would just be misleading — it's auto-filled and locked instead.
   */
  get bankFieldLocked(): boolean { return !!this.editing || !!this.currentUserBankId; }

  private http = inject(HttpClient);
  private fb   = inject(FormBuilder);
  private cdr  = inject(ChangeDetectorRef);
  private msg  = inject(MessageService);
  private translate = inject(TranslateService);
  private authService = inject(AuthService);
  private currenciesService = inject(CurrenciesService);
  private destroy$ = new Subject<void>();

  /** The logged-in user's own bank — null for a platform user (Super Admin). */
  currentUserBankId: string | null = null;

  loading  = signal(true);
  saving   = signal(false);
  products = signal<any[]>([]);
  /** Last save failure, shown as a persistent banner in the dialog itself (not just a toast). */
  saveError: string | null = null;

  showDialog   = false;
  editing: any = null;
  currentStep  = 0;
  activeCategory = 'ALL';
  activeStatusFilter = '';
  readonly statusFilters = [{ label: 'All', value: '' }, { label: 'Active', value: 'true' }, { label: 'Inactive', value: 'false' }];
  /** Global-mode-only list filter — distinct from resolvedBank/bankQuery below,
   * which scope the create/edit dialog's own bank picker, not this list. */
  listBankFilter: string | null = null;
  onListBankFilterChange(bankId: string | null) { this.listBankFilter = bankId; }

  hasActiveFilters(): boolean {
    return this.activeCategory !== 'ALL' || !!this.activeStatusFilter || !!this.listBankFilter;
  }

  clearFilters() {
    this.activeCategory = 'ALL';
    this.activeStatusFilter = '';
    this.listBankFilter = null;
  }

  // ── Bank scope picker (global mode only) ────────────────────────────────
  resolvedBank: any = null;   // { id, name, ifscPrefix } | null = platform-level
  bankQuery             = '';
  bankSuggestions: any[] = [];
  showBankDropdown      = false;
  isSearchingBank       = false;
  private bankSearch$   = new Subject<string>();

  // ── Simulation panel ───────────────────────────────────────────────────
  showSimPanel   = false;
  simAmount      = 100000;
  simTenure      = 12;
  simClosureDays = 30;
  simResults: any = null;

  // ── Custom subtype ─────────────────────────────────────────────────────
  showCustomSubtypeInput = false;
  customSubtypeInput     = '';

  // ── Custom account type per group ──────────────────────────────────────
  showCustomTypeInput: Record<string, boolean> = { DEPOSIT: false, LOAN: false };
  customTypeInput: Record<string, string>      = { DEPOSIT: '', LOAN: '' };
  // Which category has a custom type active (null = none, 'DEPOSIT' or 'LOAN')
  customTypeActive: string | null = null;
  // The slug entered for the active custom type (used as product code prefix)
  customTypeSlug = '';

  // ── Currencies from API ─────────────────────────────────────────────────
  currencies: any[] = [];
  currencySearch = '';
  showCurrencyDropdown = false;

  readonly steps = ['Product Identity', 'Financial Config', 'Limits & Eligibility', 'Review'];

  @ViewChild('wizardBody') wizardBodyRef?: ElementRef<HTMLDivElement>;

  readonly typeGroups = [
    { label: '💰 Deposit Products', types: ACCOUNT_TYPES.filter(t => t.category === 'DEPOSIT') },
    { label: '🏦 Loan Products',    types: ACCOUNT_TYPES.filter(t => t.category === 'LOAN') },
  ];

  readonly featuresList = [
    { key: 'debitCard',        label: 'Debit Card' },
    { key: 'chequebook',       label: 'Cheque Book' },
    { key: 'sweepFacility',    label: 'Sweep Facility' },
    { key: 'tdsApplicable',    label: 'TDS Applicable' },
    { key: 'form15gAllowed',   label: 'Form 15G/H Allowed' },
    { key: 'netBanking',       label: 'Net Banking' },
    { key: 'upiEnabled',       label: 'UPI Enabled' },
    { key: 'taxBenefit80C',    label: 'Tax Benefit (80C)' },
    { key: 'dematLinked',      label: 'Demat Linked' },
  ];

  form = this.fb.group({
    accountType:    ['SAVINGS', Validators.required],
    accountSubtype: [''],
    productName:    ['', [Validators.required, Validators.maxLength(100)]],
    description:    [''],
    currency:       ['INR', Validators.required],
    // Balance
    minimumOpeningAmount: [0],
    minimumBalance:       [0],
    maximumBalance:       [null],
    penaltyChargeType:    ['NONE'],
    penaltyChargeValue:   [0],
    // Interest
    interestRate:         [null],
    interestRateType:     ['FIXED'],
    interestPayoutFreq:   ['QUARTERLY'],
    compoundingFreq:      ['QUARTERLY'],
    accrualTimingMode:    ['ROLLING_24H'],
    seniorCitizenExtraRate: [null],
    // Tenure
    minTenureMonths:     [null],
    maxTenureMonths:     [null],
    defaultTenureMonths: [null],
    // Renewal (FD/RD)
    autoRenewalEnabled:               [false],
    autoRenewalRateAdjustmentPercent: [0],
    // Loan
    minLoanAmount:           [null],
    maxLoanAmount:           [null],
    foreclosureChargePercent:[null],
    penalInterestRate:       [null],
    processingFeeType:       [''],
    processingFeeValue:      [null],
    shareCreditType:         [''],
    shareCreditValue:        [null],
    // Limits
    dailyWithdrawalLimit:  [25000],
    atmDailyLimit:         [10000],
    onlineTxnDailyLimit:   [200000],
    overdraftLimit:        [null],
    // Eligibility
    seniorCitizenOnly: [false],
    nriOnly:           [false],
  });

  // Track features separately (not in FormGroup — stored as JSON)
  features: Record<string, any> = {};

  ngOnInit() {
    this.currentUserBankId = this.authService.getUserProfile()?.bankId ?? null;
    this.load();
    this.loadCurrencies();
    // Reactive simulation — recompute when form financial fields change
    this.form.valueChanges.pipe(
      debounceTime(200), takeUntil(this.destroy$)
    ).subscribe(() => { if (this.showSimPanel) this.computeSimulation(); });
    this.bankSearch$.pipe(debounceTime(300), distinctUntilChanged(), takeUntil(this.destroy$))
      .subscribe(q => this._searchBanks(q));
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }
  ngOnChanges(c: SimpleChanges) { if (c['bankId'] && !c['bankId'].firstChange) this.load(); }

  // ── Bank search (global mode) ───────────────────────────────────────────
  onBankQueryChange(q: string) {
    this.bankQuery = q;
    if (this.resolvedBank) this.resolvedBank = null;
    if (!q || q.length < 2) { this.bankSuggestions = []; this.showBankDropdown = false; this.cdr.detectChanges(); return; }
    this.bankSearch$.next(q);
  }

  private _searchBanks(q: string) {
    this.isSearchingBank  = true;
    this.showBankDropdown = true;
    this.http.get<any>(`/banks?search=${encodeURIComponent(q)}&limit=8&offset=0`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isSearchingBank = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (r) => { this.bankSuggestions = r.data || r || []; this.cdr.detectChanges(); } });
  }

  selectBank(bank: any) {
    this.resolvedBank     = bank;
    this.bankQuery        = bank.name;
    this.bankSuggestions  = [];
    this.showBankDropdown = false;
  }

  clearBank() {
    this.resolvedBank = null;
    this.bankQuery    = '';
  }

  onBankBlur() {
    setTimeout(() => { this.showBankDropdown = false; this.cdr.detectChanges(); }, 200);
  }

  /** Bank-scoped users never get a choice — silently resolve + lock their own bank. */
  private _prefillOwnBank() {
    this.http.get<any>(`/banks/${this.currentUserBankId}`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({ next: (r) => { this.resolvedBank = r.data ?? r; this.bankQuery = this.resolvedBank?.name ?? ''; this.cdr.detectChanges(); } });
  }

  load() {
    this.loading.set(true);
    const url = this.isGlobalMode ? `/account-products` : `/banks/${this.bankId}/account-products`;
    this.http.get<any>(url)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading.set(false); this.cdr.detectChanges(); }))
      .subscribe({ next: (r) => { this.products.set(r.data ?? r ?? []); this.cdr.detectChanges(); } });
  }

  loadCurrencies() {
    // Shared, cached service (CurrenciesService) — currencies rarely change,
    // and this platform bills tenants per API call, so every component that
    // needs this list reuses one cached fetch instead of each making its own.
    this.currenciesService.getAll(true)
      .pipe(takeUntil(this.destroy$))
      .subscribe({ next: (res) => { this.currencies = res ?? []; this.cdr.detectChanges(); } });
  }

  filteredCurrencies(): any[] {
    const q = this.currencySearch.toLowerCase();
    return this.currencies.filter(c =>
      !q || c.code.toLowerCase().includes(q) || c.name.toLowerCase().includes(q)
    ).slice(0, 20);
  }

  selectCurrency(c: any) {
    this.form.get('currency')?.setValue(c.code);
    this.currencySearch = '';
    this.showCurrencyDropdown = false;
    this.cdr.detectChanges();
  }

  onCurrencyBlur() {
    setTimeout(() => { this.showCurrencyDropdown = false; this.cdr.detectChanges(); }, 200);
  }

  get availableSubtypes(): string[] {
    const type = this.form.get('accountType')?.value;
    return type ? (SUBTYPE_MAP[type] ?? []) : [];
  }

  get isLoanType(): boolean {
    return LOAN_TYPES.includes(this.form.get('accountType')?.value ?? '');
  }
  get isDepositWithTenure(): boolean {
    return DEPOSIT_WITH_TENURE.includes(this.form.get('accountType')?.value ?? '');
  }

  // A DAILY-accrual LOAN (microfinance/daily-collection style) is naturally
  // measured in days, not months — see isDailyLoanFrequency() for why this
  // deliberately excludes deposits (a daily-compounding FD is still a
  // multi-month product).
  get isDailyLoanTenure(): boolean {
    return this.isLoanType && isDailyLoanFrequency(this.form.get('compoundingFreq')?.value);
  }
  get tenureUnitLabelValue(): 'Days' | 'Months' {
    return this.isDailyLoanTenure ? 'Days' : 'Months';
  }

  selectType(value: string) {
    this.customTypeActive = null; this.customTypeSlug = '';
    this.form.patchValue({ accountType: value, accountSubtype: '' });
  }

  previewProductCode(): string {
    if (this.customTypeActive) {
      // Custom type: prefix = slug they typed, suffix = subtype (if selected)
      const prefix = this.customTypeSlug || 'CUSTOM';
      const sub    = this.form.get('accountSubtype')?.value || '';
      return sub ? `${prefix}_${sub.toUpperCase()}` : prefix;
    }
    // Predefined type: prefix = accountType enum, suffix = subtype
    const type = this.form.get('accountType')?.value || '';
    const sub  = this.form.get('accountSubtype')?.value || '';
    return sub ? `${type}_${sub.toUpperCase()}` : type || 'SELECT_TYPE';
  }

  getCategoryCount(cat: string): number {
    if (cat === 'ALL') return this.products().length;
    return this.products().filter((p: any) => p.productCategory === cat).length;
  }

  filteredProducts(): any[] {
    let list = this.products();
    if (this.activeCategory !== 'ALL') list = list.filter((p: any) => p.productCategory === this.activeCategory);
    if (this.listBankFilter) list = list.filter((p: any) => p.bankId === this.listBankFilter);
    if (this.activeStatusFilter) list = list.filter((p: any) => String(p.isActive) === this.activeStatusFilter);
    return list;
  }

  getTypeLabel(type: string): string {
    return ACCOUNT_TYPES.find(t => t.value === type)?.label ?? type;
  }

  getTypeIcon(type: string): string {
    const m: Record<string, string> = {
      SAVINGS: 'pi-wallet', SAVINGS_BASIC: 'pi-wallet', CURRENT: 'pi-building',
      FIXED_DEPOSIT: 'pi-lock', RECURRING_DEPOSIT: 'pi-calendar',
      NRE_SAVINGS: 'pi-globe', NRO_SAVINGS: 'pi-globe', SHARE: 'pi-percentage',
      HOME_LOAN: 'pi-home', PERSONAL_LOAN: 'pi-user', AUTO_LOAN: 'pi-car',
      GOLD_LOAN: 'pi-star', EDUCATION_LOAN: 'pi-book',
      CASH_CREDIT: 'pi-credit-card', OVERDRAFT: 'pi-arrows-h',
    };
    return m[type] ?? 'pi-wallet';
  }

  getFeature(key: string): boolean { return !!this.features[key]; }
  setFeature(key: string, val: boolean) { this.features = { ...this.features, [key]: val }; }

  toggleSimPanel() {
    this.showSimPanel = !this.showSimPanel;
    if (this.showSimPanel) {
      this.seedSimInputs();
      this.computeSimulation();
    }
    this.cdr.detectChanges();
  }

  // Wizard
  nextStep() {
    if (this.currentStep === 0) {
      this.form.get('productName')?.markAsTouched();
      this.form.get('currency')?.markAsTouched();
      if (!this.form.get('accountType')?.value || !this.form.get('productName')?.value || !this.form.get('currency')?.value) {
        this.cdr.detectChanges(); return;
      }
    }
    if (this.currentStep < this.steps.length - 1) {
      this.currentStep++;
      this.scrollWizardBodyToTop();
      this.cdr.detectChanges();
    }
  }
  prevStep() {
    if (this.currentStep > 0) {
      this.currentStep--;
      this.scrollWizardBodyToTop();
      this.cdr.detectChanges();
    }
  }
  /** Review step's per-section "Edit" links — jump straight to that step. */
  goToStep(step: number) {
    this.currentStep = step;
    this.scrollWizardBodyToTop();
    this.cdr.detectChanges();
  }
  private scrollWizardBodyToTop() {
    // Runs after the *ngIf swap so the new step's content is already in the
    // DOM — otherwise scrollTop would apply to the outgoing step's content.
    setTimeout(() => this.wizardBodyRef?.nativeElement.scrollTo({ top: 0 }));
  }
  hasAnyFeature(): boolean {
    return this.featuresList.some(f => this.getFeature(f.key));
  }

  openCreateDialog() {
    this.editing    = null;
    this.currentStep = 0;
    this.features   = {};
    this.showSimPanel = false;
    this.simResults   = null;
    this.simAmount    = 100000;
    this.simTenure    = 12;
    this.simClosureDays = 30;
    this.showCustomSubtypeInput = false;
    this.customSubtypeInput = '';
    this.showCustomTypeInput = { DEPOSIT: false, LOAN: false };
    this.customTypeInput     = { DEPOSIT: '', LOAN: '' };
    this.customTypeActive = null; this.customTypeSlug = '';
    this.resolvedBank = null; this.bankQuery = '';
    if (this.isGlobalMode && this.currentUserBankId) this._prefillOwnBank();
    // FormGroup.reset(partial) nulls out every control NOT listed here — it does
    // NOT fall back to the control's original fb.group() initial value (a classic
    // Angular gotcha: FormControl.reset() defaults its argument to null, and JS
    // substitutes that default whenever reset(undefined) is called for an omitted
    // key). Every non-nullable-with-a-default column must be listed explicitly or
    // it gets submitted as literal null and the DB rejects the insert outright.
    this.form.reset({
      accountType: 'SAVINGS', currency: 'INR', interestRateType: 'FIXED',
      interestPayoutFreq: 'QUARTERLY', compoundingFreq: 'QUARTERLY',
      accrualTimingMode: 'ROLLING_24H',
      autoRenewalEnabled: false, autoRenewalRateAdjustmentPercent: 0,
      minimumOpeningAmount: 0, minimumBalance: 0,
      penaltyChargeType: 'NONE', penaltyChargeValue: 0,
      dailyWithdrawalLimit: 25000, atmDailyLimit: 10000, onlineTxnDailyLimit: 200000,
      seniorCitizenOnly: false, nriOnly: false,
      processingFeeType: '', processingFeeValue: null,
      shareCreditType: '', shareCreditValue: null,
    });
    this.saveError = null;
    this.showDialog = true;
  }

  /** Row/chevron destination — bank-scoped tab keeps its bankId-prefixed route; the
   * global "Bank Products" page navigates to the flat `/account-products/:id` route. */
  productLink(p: any): any[] {
    return this.isGlobalMode ? ['/account-products', p.id] : ['/banks', this.bankId, 'account-products', p.id];
  }

  save() {
    if (this.form.get('accountType')?.invalid || this.form.get('productName')?.invalid || this.form.get('currency')?.invalid) {
      this.form.markAllAsTouched(); this.cdr.detectChanges(); scrollToFirstInvalidField(document.body); return;
    }
    this.saving.set(true);
    this.saveError = null;
    const val: any = { ...this.form.getRawValue(), features: this.features };
    // Empty-string sentinels from the "None" option in the FLAT/PERCENTAGE
    // selects must become null, not '' — @IsIn(['FLAT','PERCENTAGE']) would
    // otherwise reject an empty string as an invalid enum value.
    if (!val.processingFeeType) { val.processingFeeType = null; val.processingFeeValue = null; }
    if (!val.shareCreditType) { val.shareCreditType = null; val.shareCreditValue = null; }
    // No Annual Rate configured on a deposit product = it earns no interest
    // (computeDepositAccrual short-circuits on rate<=0 regardless of these) —
    // don't persist a confident-looking Payout/Compounding default alongside
    // a blank rate, since neither performs any role without one.
    if (!this.isLoanType && !val.interestRate) { val.interestPayoutFreq = null; val.compoundingFreq = null; }
    if (this.isGlobalMode && !this.editing) val.bankId = this.resolvedBank?.id ?? null;
    const base = this.isGlobalMode ? `/account-products` : `/banks/${this.bankId}/account-products`;

    const req = this.editing
      ? this.http.patch(`${base}/${this.editing.id}`, val)
      : this.http.post(base, val);

    req.pipe(takeUntil(this.destroy$), finalize(() => { this.saving.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: (r: any) => {
          const product = r.data ?? r;
          this.msg.add({ severity: 'success', summary: this.translate.instant(this.editing ? 'BANK_ACCOUNT_PRODUCTS.TOASTS.UPDATED_TITLE' : 'BANK_ACCOUNT_PRODUCTS.TOASTS.CREATED_TITLE'),
            detail: this.editing
              ? this.translate.instant('BANK_ACCOUNT_PRODUCTS.TOASTS.UPDATED', { name: product.productName })
              : this.translate.instant('BANK_ACCOUNT_PRODUCTS.TOASTS.CREATED', { name: product.productName, code: product.productCode }) });
          this.showDialog = false;
          this.load();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message.join(' ') : err.error?.message;
          const errorText: string = m || this.translate.instant('BANK_ACCOUNT_PRODUCTS.TOASTS.SAVE_FAILED');
          this.saveError = errorText;
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: errorText });
        },
      });
  }

  // ── Custom subtype ────────────────────────────────────────────────────

  selectCustomSubtype() {
    const val = this.customSubtypeInput.trim().toUpperCase().replace(/\s+/g, '_');
    if (val) {
      this.form.get('accountSubtype')?.setValue(val);
    }
    this.showCustomSubtypeInput = false;
    this.customSubtypeInput = '';
    this.cdr.detectChanges();
  }

  clearCustomType() {
    this.customTypeActive = null; this.customTypeSlug = '';
    this.form.patchValue({ accountSubtype: '' });
    this.cdr.detectChanges();
  }

  /** Select a custom product type label — stored as accountSubtype, no base type card highlighted */
  selectCustomType(category: string) {
    const raw = this.customTypeInput[category]?.trim();
    if (!raw) { this.showCustomTypeInput[category] = false; return; }

    const slug = raw.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '');

    // Close any other group's custom input
    this.showCustomTypeInput = { DEPOSIT: false, LOAN: false };

    // Mark this category as active, store the slug as the product code prefix
    this.customTypeActive = category;
    this.customTypeSlug   = slug;

    // Set nearest valid base type for API enum + clear subtype ready for new selection
    const defaultBase = category === 'LOAN' ? 'PERSONAL_LOAN' : 'SAVINGS';
    this.form.patchValue({ accountType: defaultBase, accountSubtype: '' });

    this.customTypeInput[category] = '';
    this.cdr.detectChanges();
  }

  // ── Financial Simulation ──────────────────────────────────────────────

  /** Seed simulation inputs from the form's current financial values */
  seedSimInputs() {
    const isLoan = this.isLoanType;
    if (isLoan) {
      const minL = parseFloat(String(this.form.get('minLoanAmount')?.value ?? '')) || 0;
      const maxL = parseFloat(String(this.form.get('maxLoanAmount')?.value ?? '')) || 0;
      // Use midpoint of min/max range, fallback to 500000
      this.simAmount = minL && maxL ? Math.round((minL + maxL) / 2) : (minL || maxL || 500000);
    } else {
      const minOp = parseFloat(String(this.form.get('minimumOpeningAmount')?.value ?? '')) || 0;
      this.simAmount = minOp >= 1000 ? minOp : 100000;
    }
    const defTenure = parseInt(String(this.form.get('defaultTenureMonths')?.value ?? '')) || 0;
    const minTenure = parseInt(String(this.form.get('minTenureMonths')?.value ?? '')) || 0;
    const maxTenure = parseInt(String(this.form.get('maxTenureMonths')?.value ?? '')) || 0;
    if (defTenure > 0) {
      this.simTenure = defTenure;
    } else if (minTenure > 0 && maxTenure > 0) {
      this.simTenure = Math.round((minTenure + maxTenure) / 2);
    } else if (maxTenure > 0) {
      this.simTenure = maxTenure;
    } else if (minTenure > 0) {
      this.simTenure = minTenure;
    } else {
      this.simTenure = 12;
    }
  }

  computeSimulation() {
    const r         = parseFloat(String(this.form.get('interestRate')?.value ?? '')) || 0;
    const rateType  = this.form.get('interestRateType')?.value || 'FIXED';
    const compFreq  = this.form.get('compoundingFreq')?.value  || 'QUARTERLY';
    const payFreq   = this.form.get('interestPayoutFreq')?.value || 'AT_MATURITY';
    const seniorExtra = parseFloat(String(this.form.get('seniorCitizenExtraRate')?.value ?? '')) || 0;
    const procFeePct  = parseFloat(String(this.form.get('processingFeePercent')?.value ?? '')) || 0;
    const foreclosePct = parseFloat(String(this.form.get('foreclosureChargePercent')?.value ?? '')) || 0;
    const penalRate   = parseFloat(String(this.form.get('penalInterestRate')?.value ?? '')) || 0;
    const minTenure   = parseInt(String(this.form.get('minTenureMonths')?.value ?? '')) || 0;
    const maxTenure   = parseInt(String(this.form.get('maxTenureMonths')?.value ?? '')) || 0;

    const P = this.simAmount || 0;
    let   N = this.simTenure || 12;

    // Clamp tenure to product's min/max
    if (minTenure > 0 && N < minTenure) N = minTenure;
    if (maxTenure > 0 && N > maxTenure) N = maxTenure;

    if (!r || !P) { this.simResults = null; this.cdr.detectChanges(); return; }

    const compPerYear: Record<string, number> = {
      DAILY: 365, MONTHLY: 12, QUARTERLY: 4, HALF_YEARLY: 2, YEARLY: 1
    };
    const payPerYear: Record<string, number> = {
      MONTHLY: 12, QUARTERLY: 4, HALF_YEARLY: 2, YEARLY: 1, AT_MATURITY: 0
    };

    const n = compPerYear[compFreq] ?? 4;
    const t = N / 12;
    const pp = payPerYear[payFreq] ?? 0;

    // ── LOAN products ────────────────────────────────────────────────────
    // Mirrors the REAL system exactly (api/src/modules/loans/loan-interest.util.ts
    // computeAccrual()) — flexible accrual on outstanding principal, no fixed
    // EMI schedule. "Interest Accrual Frequency" reuses the compoundingFreq
    // control for loan products; DAILY/WEEKLY count every elapsed day/week,
    // MONTHLY+ only count once a whole period has passed (no proration).
    if (this.isLoanType) {
      const PERIOD_DAYS: Record<string, number> = { DAILY: 1, WEEKLY: 7, MONTHLY: 30, QUARTERLY: 90, HALF_YEARLY: 182, YEARLY: 365 };
      const periodDays = PERIOD_DAYS[compFreq] ?? 30;

      const procFeeType  = this.form.get('processingFeeType')?.value || null;
      const procFeeValue = parseFloat(String(this.form.get('processingFeeValue')?.value ?? '')) || 0;
      const shareType    = this.form.get('shareCreditType')?.value || null;
      const shareValue   = parseFloat(String(this.form.get('shareCreditValue')?.value ?? '')) || 0;
      const computeCharge = (type: string | null, value: number) => (!type || !value) ? 0 : (type === 'FLAT' ? value : P * value / 100);
      const processingFee = computeCharge(procFeeType, procFeeValue);
      const shareCredit   = computeCharge(shareType, shareValue);
      const netToWallet   = P - processingFee - shareCredit;

      // The sanctioned tenure end, in days — same "due date" concept as the
      // real system (disbursedAt + tenureMonths). Periods after this point
      // cost base + penalty rate, same split-at-boundary logic as the backend.
      // N is already a day-count for a DAILY-accrual product (see
      // isDailyLoanTenure) — only converts via the ×30 approximation
      // otherwise, mirroring maker-checker.service.ts's disburseRequest().
      const dueDateDays = this.isDailyLoanTenure ? N : N * 30;

      // Returns total interest AND the penalty-only slice of it — i.e. just
      // the extra amount attributable to penalRate itself during overdue
      // periods, not the base-rate interest that would've accrued anyway.
      const accrueTo = (days: number): { total: number; penalty: number } => {
        const elapsedPeriods = Math.floor(days / periodDays);
        if (elapsedPeriods === 0) return { total: 0, penalty: 0 };
        const periodsBeforeDue = Math.floor(Math.min(days, dueDateDays) / periodDays);
        const periodsAtBase = Math.min(elapsedPeriods, Math.max(0, periodsBeforeDue));
        const periodsAtPenalty = elapsedPeriods - periodsAtBase;
        const base = periodsAtBase * P * (r / 100) * (periodDays / 365);
        const penaltyOnly = periodsAtPenalty * P * (penalRate / 100) * (periodDays / 365);
        const overduePortionAtBaseRate = periodsAtPenalty * P * (r / 100) * (periodDays / 365);
        return { total: base + overduePortionAtBaseRate + penaltyOnly, penalty: penaltyOnly };
      };

      // Primary scenario the user asked for — "ready to pay in N days".
      const closureDays = this.simClosureDays || 30;
      const closureAccrual = accrueTo(closureDays);
      const closureInterest = closureAccrual.total;
      const closurePenalty = closureAccrual.penalty;
      const forecloseFee = foreclosePct > 0 ? (P * foreclosePct / 100) : 0;
      const totalPayableToClose = P + closureInterest + forecloseFee;
      const isOverdue = closureDays > dueDateDays;

      // Illustrative accrual-over-time table — replaces the old fixed-EMI
      // amortization table, which doesn't apply to this flexible model.
      const milestoneDays = [7, 30, 90, 180, 365, dueDateDays].filter((d, i, arr) => d > 0 && arr.indexOf(d) === i).sort((a, b) => a - b);
      const accrualOverTime = milestoneDays.map(days => {
        const a = accrueTo(days);
        return { days, interest: a.total, penalty: a.penalty, total: P + a.total, pastDue: days > dueDateDays };
      });

      this.simResults = {
        // core
        processingFee, shareCredit, netToWallet,
        closureDays, closureInterest, closurePenalty, forecloseFee, totalPayableToClose, isOverdue,
        accrualOverTime, periodDays, compFreq,
        // penal
        penalRate,
        // meta
        rateType, procFeePct: procFeeType === 'PERCENTAGE' ? procFeeValue : 0, foreclosePct, N, minTenure, maxTenure, dueDateDays,
      };

    // ── DEPOSIT products ─────────────────────────────────────────────────
    } else {
      // Compound maturity
      const maturityAmount  = P * Math.pow(1 + (r / 100) / n, n * t);
      const compoundInterest = maturityAmount - P;
      const simpleInterest   = P * r / 100 * t;
      const effectiveRate    = (Math.pow(1 + (r / 100) / n, n) - 1) * 100;
      const growthPercent    = Math.round((compoundInterest / P) * 100 * 10) / 10;

      // Payout schedule based on interestPayoutFreq
      // For non-cumulative (payout ≠ AT_MATURITY): simple interest per period
      const payoutSchedule: any[] = [];
      if (pp > 0) {
        // Non-cumulative: bank pays out simple interest every period
        const periodsInTenure = t * pp;
        const perPeriod = P * (r / 100) / pp;
        const totalPaidOut = perPeriod * periodsInTenure;
        const periodLabel: Record<string, string> = {
          MONTHLY: 'Per Month', QUARTERLY: 'Per Quarter',
          HALF_YEARLY: 'Per 6 Months', YEARLY: 'Per Year'
        };
        payoutSchedule.push({ label: periodLabel[payFreq] || 'Per Period', amount: perPeriod, highlight: true });
        payoutSchedule.push({ label: `Total over ${N} months (${periodsInTenure.toFixed(0)} payouts)`, amount: totalPaidOut, highlight: false });
        payoutSchedule.push({ label: 'Principal returned at maturity', amount: P, highlight: false });
        payoutSchedule.push({ label: 'Net total received', amount: P + totalPaidOut, highlight: true });
      } else {
        // Cumulative / AT_MATURITY — compound growth
        payoutSchedule.push({ label: 'Interest accrued at maturity', amount: compoundInterest, highlight: false });
        payoutSchedule.push({ label: 'Maturity amount (Principal + Interest)', amount: maturityAmount, highlight: true });
      }

      // Senior citizen scenario
      let seniorMaturity = 0, seniorInterest = 0, seniorExtra2 = 0;
      if (seniorExtra > 0) {
        const sRate = r + seniorExtra;
        seniorMaturity  = P * Math.pow(1 + (sRate / 100) / n, n * t);
        seniorInterest  = seniorMaturity - P;
        seniorExtra2    = seniorInterest - compoundInterest;
      }

      // Year-by-year growth table
      const yearGrowth: any[] = [];
      for (let y = 1; y <= Math.ceil(t); y++) {
        const yt = Math.min(y, t);
        const amt = P * Math.pow(1 + (r / 100) / n, n * yt);
        const sAmt = seniorExtra > 0 ? P * Math.pow(1 + ((r + seniorExtra) / 100) / n, n * yt) : null;
        yearGrowth.push({ year: y, amount: Math.round(amt), interest: Math.round(amt - P), seniorAmount: sAmt ? Math.round(sAmt) : null });
      }

      this.simResults = {
        // core
        maturityAmount, compoundInterest, simpleInterest, effectiveRate, growthPercent,
        // payout
        payFreq, payoutSchedule,
        // senior
        seniorExtra, seniorMaturity, seniorInterest, seniorExtra2,
        // year growth
        yearGrowth,
        // meta
        compFreq, n, rateType,
        N, minTenure, maxTenure,
      };
    }

    this.cdr.detectChanges();
  }

  isInvalid(f: string) { const c = this.form.get(f); return !!(c?.invalid && (c.dirty || c.touched)); }

  errorMsg(f: string, label: string) { return getFieldErrorMessage(this.form.get(f), label, this.translate); }
}