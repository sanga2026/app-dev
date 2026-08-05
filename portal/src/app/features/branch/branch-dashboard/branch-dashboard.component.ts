import {
  Component, OnInit, OnDestroy, inject, signal, ChangeDetectorRef, ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink, Router } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime } from 'rxjs/operators';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { TooltipModule } from 'primeng/tooltip';
import { AuthService } from '../../auth/auth.service';
import { RealtimeService } from '../../../core/services/realtime.service';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { CustomerSearchModalComponent } from '../quick-actions/customer-search-modal.component';
import { QuickTransactionModalComponent, TxnType } from '../quick-actions/quick-transaction-modal.component';
import { CustomerOnboardModalComponent } from '../../../shared/components/modals/customer-onboard-modal/customer-onboard-modal.component';
import { CustomerAccountsComponent } from '../../admin/banks/branch-detail/customer-detail/tabs/customer-accounts/customer-accounts.component';
import { TxnFlowChartComponent } from '../../../shared/components/charts/txn-flow-chart/txn-flow-chart.component';
import { DonutChartComponent } from '../../../shared/components/charts/donut-chart/donut-chart.component';
import { TrendAreaChartComponent } from '../../../shared/components/charts/trend-area-chart/trend-area-chart.component';
import { ChartExpandModalComponent, ExpandableChartKind } from '../../../shared/components/charts/chart-expand-modal/chart-expand-modal.component';

@Component({
  selector: 'app-branch-dashboard',
  standalone: true,
  imports: [
    CommonModule, FormsModule, RouterLink, TranslateModule, TooltipModule, HasPermissionDirective,
    CustomerSearchModalComponent, QuickTransactionModalComponent,
    CustomerOnboardModalComponent, TxnFlowChartComponent, DonutChartComponent, TrendAreaChartComponent,
    ChartExpandModalComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
<div class="max-w-[1600px] mx-auto space-y-6 animate-fade-in-up">

  <!-- ── Hero greeting with gradient — same treatment as /dashboard's branch
       hero, brought here so every dashboard-style page in the app shares one
       visual identity. Stat pills are clickable (route straight to the page
       that number belongs to) instead of the old separate stat-card grid,
       which just duplicated the same four numbers a second time. ── -->
  <div class="relative overflow-hidden rounded-3xl p-7 shadow-xl"
       [style.background]="heroBg()">
    <div class="absolute inset-0 overflow-hidden pointer-events-none">
      <div class="absolute -top-20 -right-20 w-64 h-64 bg-white/10 rounded-full blur-3xl"></div>
      <div class="absolute -bottom-16 -left-16 w-48 h-48 bg-white/8 rounded-full blur-2xl"></div>
      <div class="absolute bottom-8 right-1/4 w-1.5 h-1.5 bg-white/20 rounded-full animate-ping" style="animation-duration:4s;animation-delay:1s"></div>
    </div>
    <!-- Real "Live" indicator (was a purely decorative, unclickable ping dot) —
         hover to see what it means. This branch dashboard genuinely is live:
         RealtimeService pushes customer/loan/account/transaction events
         straight into loadStats()/loadCharts(). Pinned to the banner's own
         top-right corner so it never collides with the stat pills. -->
    <div class="absolute top-3 right-4 flex items-center gap-1.5 pointer-events-auto cursor-help z-20"
         pTooltip="Live — this dashboard updates automatically as new activity happens at this branch, no manual refresh needed" tooltipPosition="left">
      <span class="relative flex h-2 w-2">
        <span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-white/60"></span>
        <span class="relative inline-flex rounded-full h-2 w-2 bg-white/90"></span>
      </span>
      <span class="text-white/70 text-[9px] font-black uppercase tracking-widest">Live</span>
    </div>
    <div class="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
      <div>
        <p class="text-white/70 text-sm font-semibold tracking-wide mb-1">
          {{ greeting() }} · {{ today | date:'EEEE, d MMM' }}
        </p>
        <h1 class="text-3xl font-extrabold text-white tracking-tight">
          {{ userName || 'Welcome' }} <span class="wave-emoji">👋</span>
        </h1>
        <p class="text-white/60 mt-2 text-sm">
          <span *ngIf="pendingCount > 0" class="text-amber-200 font-bold">
            {{ pendingCount }} pending approval{{ pendingCount !== 1 ? 's' : '' }} ·
          </span>
          {{ 'BRANCH_DASHBOARD.SUBTITLE' | translate }}
        </p>
      </div>
      <!-- Live stat chips — each navigates to the page that number belongs to -->
      <div class="flex items-center gap-3 flex-wrap justify-end">
        <a *ngFor="let stat of heroStats()" [routerLink]="stat.route"
           class="px-4 py-2.5 bg-white/15 hover:bg-white/25 rounded-2xl border border-white/20 backdrop-blur-sm text-center shrink-0 transition-all group no-underline relative">
          <span *ngIf="stat.urgent && stat.value > 0"
                class="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-amber-400 text-amber-900 text-[9px] font-black flex items-center justify-center animate-pulse">!</span>
          <p class="text-white/60 text-[10px] font-bold uppercase tracking-widest">{{ stat.label }}</p>
          <p class="text-white font-black text-xl leading-none mt-0.5 group-hover:underline">{{ stat.value }}</p>
        </a>
      </div>
    </div>
  </div>

  <!-- ── Quick Actions — operational tasks ── -->
  <div>
    <p class="text-xs font-black text-slate-400 uppercase tracking-widest mb-4">{{ 'BRANCH_DASHBOARD.QUICK_ACTIONS_TITLE' | translate }}</p>
    <div class="grid grid-cols-3 md:grid-cols-6 gap-3">

      <ng-container *appHasPermission="['customers', 'create']">
        <button type="button" (click)="showNewCustomer = true"
                class="group card p-4 flex flex-col items-center gap-2.5 hover:shadow-lg hover:-translate-y-1.5 transition-all duration-300 cursor-pointer text-center border-0 bg-gradient-to-b from-primary-50 to-primary-100/50 dark:from-primary-900/20 dark:to-primary-900/10 hover:from-primary-100 hover:to-primary-50 animate-fade-in-up"
                style="animation-delay:0ms">
          <div class="w-12 h-12 rounded-2xl bg-primary-500 shadow-lg shadow-primary-500/30 flex items-center justify-center transition-all group-hover:scale-110 group-hover:shadow-primary-500/50">
            <i class="pi pi-user-plus text-white text-xl"></i>
          </div>
          <div>
            <p class="text-xs font-black text-slate-800 dark:text-slate-200">{{ 'BRANCH_DASHBOARD.ACTIONS.NEW_CUSTOMER' | translate }}</p>
            <p class="text-[10px] text-slate-400 mt-0.5">{{ 'BRANCH_DASHBOARD.ACTIONS.NEW_CUSTOMER_SUB' | translate }}</p>
          </div>
        </button>
      </ng-container>

      <ng-container *appHasPermission="['accounting', 'create']">
        <button type="button" (click)="openAccountSearch()"
                class="group card p-4 flex flex-col items-center gap-2.5 hover:shadow-lg hover:-translate-y-1.5 transition-all duration-300 cursor-pointer text-center border-0 bg-gradient-to-b from-violet-50 to-violet-100/50 dark:from-violet-900/20 dark:to-violet-900/10 hover:from-violet-100 animate-fade-in-up"
                style="animation-delay:60ms">
          <div class="w-12 h-12 rounded-2xl bg-violet-500 shadow-lg shadow-violet-500/30 flex items-center justify-center transition-all group-hover:scale-110">
            <i class="pi pi-wallet text-white text-xl"></i>
          </div>
          <div>
            <p class="text-xs font-black text-slate-800 dark:text-slate-200">{{ 'BRANCH_DASHBOARD.ACTIONS.OPEN_ACCOUNT' | translate }}</p>
            <p class="text-[10px] text-slate-400 mt-0.5">{{ 'BRANCH_DASHBOARD.ACTIONS.OPEN_ACCOUNT_SUB' | translate }}</p>
          </div>
        </button>
      </ng-container>

      <ng-container *appHasPermission="['accounting', 'create']">
        <button type="button" (click)="openTxnModal('CREDIT')"
                class="group card p-4 flex flex-col items-center gap-2.5 hover:shadow-lg hover:-translate-y-1.5 transition-all duration-300 cursor-pointer text-center border-0 bg-gradient-to-b from-emerald-50 to-emerald-100/50 dark:from-emerald-900/20 dark:to-emerald-900/10 hover:from-emerald-100 animate-fade-in-up"
                style="animation-delay:120ms">
          <div class="w-12 h-12 rounded-2xl bg-emerald-500 shadow-lg shadow-emerald-500/30 flex items-center justify-center transition-all group-hover:scale-110">
            <i class="pi pi-arrow-up text-white text-xl"></i>
          </div>
          <div>
            <p class="text-xs font-black text-slate-800 dark:text-slate-200">{{ 'BRANCH_DASHBOARD.ACTIONS.CREDIT' | translate }}</p>
            <p class="text-[10px] text-slate-400 mt-0.5">{{ 'BRANCH_DASHBOARD.ACTIONS.CREDIT_SUB' | translate }}</p>
          </div>
        </button>
      </ng-container>

      <ng-container *appHasPermission="['accounting', 'create']">
        <button type="button" (click)="openTxnModal('DEBIT')"
                class="group card p-4 flex flex-col items-center gap-2.5 hover:shadow-lg hover:-translate-y-1.5 transition-all duration-300 cursor-pointer text-center border-0 bg-gradient-to-b from-red-50 to-red-100/50 dark:from-red-900/20 dark:to-red-900/10 hover:from-red-100 animate-fade-in-up"
                style="animation-delay:180ms">
          <div class="w-12 h-12 rounded-2xl bg-red-500 shadow-lg shadow-red-500/30 flex items-center justify-center transition-all group-hover:scale-110">
            <i class="pi pi-arrow-down text-white text-xl"></i>
          </div>
          <div>
            <p class="text-xs font-black text-slate-800 dark:text-slate-200">{{ 'BRANCH_DASHBOARD.ACTIONS.DEBIT' | translate }}</p>
            <p class="text-[10px] text-slate-400 mt-0.5">{{ 'BRANCH_DASHBOARD.ACTIONS.DEBIT_SUB' | translate }}</p>
          </div>
        </button>
      </ng-container>

      <ng-container *appHasPermission="['customers', 'read']">
        <button type="button" (click)="showSearch = true"
                class="group card p-4 flex flex-col items-center gap-2.5 hover:shadow-lg hover:-translate-y-1.5 transition-all duration-300 cursor-pointer text-center border-0 bg-gradient-to-b from-blue-50 to-blue-100/50 dark:from-blue-900/20 dark:to-blue-900/10 hover:from-blue-100 animate-fade-in-up"
                style="animation-delay:240ms">
          <div class="w-12 h-12 rounded-2xl bg-blue-500 shadow-lg shadow-blue-500/30 flex items-center justify-center transition-all group-hover:scale-110">
            <i class="pi pi-search text-white text-xl"></i>
          </div>
          <div>
            <p class="text-xs font-black text-slate-800 dark:text-slate-200">{{ 'DASHBOARD.QUICK_ACTIONS.FIND_CUSTOMER' | translate }}</p>
            <p class="text-[10px] text-slate-400 mt-0.5">{{ 'BRANCH_DASHBOARD.ACTIONS.FIND_CUSTOMER_SUB' | translate }}</p>
          </div>
        </button>
      </ng-container>

      <ng-container *appHasPermission="['customers', 'read']">
        <a [routerLink]="['/branch', 'customers']"
           class="group card p-4 flex flex-col items-center gap-2.5 hover:shadow-lg hover:-translate-y-1.5 transition-all duration-300 cursor-pointer text-center border-0 bg-gradient-to-b from-amber-50 to-amber-100/50 dark:from-amber-900/20 dark:to-amber-900/10 hover:from-amber-100 animate-fade-in-up no-underline"
           style="animation-delay:300ms">
          <div class="w-12 h-12 rounded-2xl bg-amber-500 shadow-lg shadow-amber-500/30 flex items-center justify-center transition-all group-hover:scale-110">
            <i class="pi pi-users text-white text-xl"></i>
          </div>
          <div>
            <p class="text-xs font-black text-slate-800 dark:text-slate-200">{{ 'BRANCH_DASHBOARD.ACTIONS.ALL_CUSTOMERS' | translate }}</p>
            <p class="text-[10px] text-slate-400 mt-0.5">{{ 'BRANCH_DASHBOARD.ACTIONS.ALL_CUSTOMERS_SUB' | translate }}</p>
          </div>
        </a>
      </ng-container>

    </div>
  </div>

  <!-- ── Branch Financial Analytics — decision-makers only (Branch Manager /
       anyone with loan or KYC approval authority); a pure data-entry Staff
       member gets the lighter Quick-Actions-only view above instead. ── -->
  <div *ngIf="isBranchDecisionMaker" class="space-y-4 animate-fade-in-up">
    <div class="flex items-center justify-between flex-wrap gap-3">
      <div>
        <p class="text-xs font-black text-slate-400 uppercase tracking-widest">{{ 'BRANCH_DASHBOARD.ANALYTICS_TITLE' | translate }}</p>
        <p class="text-[11px] text-slate-400 mt-0.5">{{ 'BRANCH_DASHBOARD.ANALYTICS_SUB' | translate }}</p>
      </div>
      <div class="flex items-center gap-1.5 flex-wrap">
        <button *ngFor="let p of PERIODS" type="button" (click)="setPeriod(p)"
                class="px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all duration-200"
                [class.bg-primary-600]="period() === p && !showCustomRange()" [class.text-white]="period() === p && !showCustomRange()"
                [class.bg-slate-100]="!(period() === p && !showCustomRange())" [class.dark:bg-slate-800]="!(period() === p && !showCustomRange())"
                [class.text-slate-500]="!(period() === p && !showCustomRange())">
          {{ p }}
        </button>
        <button type="button" (click)="toggleCustomRange()"
                class="px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all duration-200 flex items-center gap-1"
                [class.bg-primary-600]="showCustomRange()" [class.text-white]="showCustomRange()"
                [class.bg-slate-100]="!showCustomRange()" [class.dark:bg-slate-800]="!showCustomRange()" [class.text-slate-500]="!showCustomRange()">
          <i class="pi pi-calendar text-[10px]"></i> Custom
        </button>
        <span *ngIf="chartLoading()" class="w-3 h-3 rounded-full border-2 border-primary-400 border-t-transparent animate-spin"></span>
      </div>
    </div>

    <div *ngIf="showCustomRange()" class="flex items-center gap-2 animate-fade-in-up">
      <input type="date" [(ngModel)]="customFrom" [max]="today | date:'yyyy-MM-dd'"
             class="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 outline-none focus:ring-2 focus:ring-primary-500/30" />
      <span class="text-[10px] text-slate-400 font-bold">to</span>
      <input type="date" [(ngModel)]="customTo" [max]="today | date:'yyyy-MM-dd'"
             class="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 outline-none focus:ring-2 focus:ring-primary-500/30" />
      <button type="button" (click)="applyCustomRange()" [disabled]="!customFrom || !customTo"
              class="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-primary-600 text-white disabled:opacity-40 disabled:cursor-not-allowed hover:bg-primary-700 transition-colors">
        Apply
      </button>
    </div>

    <!-- Balance / cash-flow summary -->
    <div *ngIf="balanceSummary() as b" class="grid grid-cols-2 md:grid-cols-5 gap-3">
      <div class="card p-4 flex flex-col gap-1">
        <p class="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1">Opening Balance
          <i class="pi pi-info-circle text-slate-400 text-[10px] cursor-help" [pTooltip]="'TOOLTIPS.DASHBOARD_OPENING_BALANCE' | translate" tooltipPosition="top"></i>
        </p>
        <p class="text-lg font-black text-slate-900 dark:text-white leading-none">{{ formatCurrency(b.openingBalance) }}</p>
      </div>
      <div class="card p-4 flex flex-col gap-1">
        <p class="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1">Closing Balance
          <i class="pi pi-info-circle text-slate-400 text-[10px] cursor-help" [pTooltip]="'TOOLTIPS.DASHBOARD_CLOSING_BALANCE' | translate" tooltipPosition="top"></i>
        </p>
        <p class="text-lg font-black text-slate-900 dark:text-white leading-none">{{ formatCurrency(b.closingBalance) }}</p>
      </div>
      <div class="card p-4 flex flex-col gap-1">
        <p class="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1">Total Deposits
          <i class="pi pi-info-circle text-slate-400 text-[10px] cursor-help" [pTooltip]="'TOOLTIPS.DASHBOARD_TOTAL_DEPOSITS' | translate" tooltipPosition="top"></i>
        </p>
        <p class="text-lg font-black text-emerald-600 dark:text-emerald-400 leading-none">{{ formatCurrency(b.creditInPeriod) }}</p>
      </div>
      <div class="card p-4 flex flex-col gap-1">
        <p class="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1">Total Withdrawals
          <i class="pi pi-info-circle text-slate-400 text-[10px] cursor-help" [pTooltip]="'TOOLTIPS.DASHBOARD_TOTAL_WITHDRAWALS' | translate" tooltipPosition="top"></i>
        </p>
        <p class="text-lg font-black text-red-500 dark:text-red-400 leading-none">{{ formatCurrency(b.debitInPeriod) }}</p>
      </div>
      <div class="card p-4 flex flex-col gap-1 border-2"
           [class.border-emerald-200]="b.netChange >= 0" [class.dark:border-emerald-900\/40]="b.netChange >= 0"
           [class.border-red-200]="b.netChange < 0" [class.dark:border-red-900\/40]="b.netChange < 0">
        <p class="text-[10px] font-black uppercase tracking-widest flex items-center gap-1" [class.text-emerald-500]="b.netChange >= 0" [class.text-red-500]="b.netChange < 0">Net Flow
          <i class="pi pi-info-circle text-[10px] cursor-help" [pTooltip]="'TOOLTIPS.DASHBOARD_NET_FLOW' | translate" tooltipPosition="top"></i>
        </p>
        <p class="text-lg font-black leading-none" [class.text-emerald-600]="b.netChange >= 0" [class.dark:text-emerald-400]="b.netChange >= 0" [class.text-red-600]="b.netChange < 0" [class.dark:text-red-400]="b.netChange < 0">
          {{ b.netChange >= 0 ? '+' : '' }}{{ formatCurrency(b.netChange) }}
        </p>
      </div>
    </div>

  <!-- ── Row 1: Customer Growth + Loans Disbursed — same sequence as
       bank/platform level (dashboard.component.ts's chartsRow1), so a
       manager comparing screens across levels sees charts in the same
       order everywhere. ── -->
  <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
    <div class="card p-5 animate-fade-in-up">
      <div class="flex items-center gap-2 mb-2">
        <div class="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-900/30 flex items-center justify-center">
          <i class="pi pi-chart-line text-emerald-600 dark:text-emerald-400 text-sm"></i>
        </div>
        <div>
          <p class="text-sm font-bold text-slate-900 dark:text-white">Customer Growth</p>
          <p class="text-[11px] text-slate-400">New onboarding · {{ period() }}</p>
        </div>
        <button type="button" (click)="expandChart('customerGrowth', 'Customer Growth')" title="View larger, choose your own period"
                class="ml-auto w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-primary-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0">
          <i class="pi pi-window-maximize text-xs"></i>
        </button>
      </div>
      <app-trend-area-chart [points]="chartData()?.customerGrowth ?? []" color="#10b981"
                            seriesName="New Customers" [loading]="chartLoading()" [height]="220"></app-trend-area-chart>
    </div>

    <div class="card p-5 animate-fade-in-up">
      <div class="flex items-center justify-between mb-5">
        <div class="flex items-center gap-2">
          <div class="w-8 h-8 rounded-xl bg-blue-50 dark:bg-blue-900/30 flex items-center justify-center">
            <i class="pi pi-money-bill text-blue-600 dark:text-blue-400 text-sm"></i>
          </div>
          <div>
            <p class="text-sm font-bold text-slate-900 dark:text-white">Loans Disbursed</p>
            <p class="text-[11px] text-slate-400">Amount disbursed · {{ period() }}</p>
          </div>
        </div>
        <div class="flex items-center gap-2">
          <a *ngIf="authService.hasPermission('loans','read')" routerLink="/my-tasks"
             class="text-xs font-semibold text-primary-600 hover:underline">View all →</a>
          <button type="button" (click)="expandChart('loanDisbursed', 'Loans Disbursed')" title="View larger, choose your own period"
                  class="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-primary-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0">
            <i class="pi pi-window-maximize text-xs"></i>
          </button>
        </div>
      </div>
      <ng-container *ngIf="loanDisbursedData().length > 0; else noLoanDisbData">
        <div class="space-y-2.5">
          <div *ngFor="let item of loanDisbursedData(); let i = index"
               class="animate-fade-in-up" [style.animation-delay]="(i*50)+'ms'">
            <div class="flex items-center justify-between text-xs mb-1">
              <span class="font-semibold text-slate-600 dark:text-slate-400 truncate max-w-[100px]">{{ item.label }}</span>
              <div class="flex items-center gap-2 shrink-0">
                <span class="font-black text-blue-600 dark:text-blue-400">{{ formatCurrency(item.amount) }}</span>
                <span class="text-slate-400 text-[10px]">{{ item.count }} loans</span>
              </div>
            </div>
            <div class="h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
              <div class="h-full rounded-full bg-blue-400 transition-all duration-700 ease-out" [style.width]="item.barPct + '%'"></div>
            </div>
          </div>
        </div>
      </ng-container>
      <ng-template #noLoanDisbData>
        <div class="flex flex-col items-center justify-center h-24 text-center">
          <i class="pi pi-money-bill text-2xl text-slate-200 dark:text-slate-700 mb-2"></i>
          <p class="text-xs text-slate-400">No disbursements in this period</p>
        </div>
      </ng-template>
    </div>
  </div>

  <!-- ── Row 2: Deposits vs Withdrawals + Loan Pipeline — matches
       chartsRow2's first pair at bank/platform level. ── -->
  <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
    <div class="card p-5">
      <div class="flex items-center gap-2 mb-2">
        <div class="w-8 h-8 rounded-xl bg-primary-50 dark:bg-primary-900/30 flex items-center justify-center">
          <i class="pi pi-chart-line text-primary-600 dark:text-primary-400 text-sm"></i>
        </div>
        <div>
          <p class="text-sm font-bold text-slate-900 dark:text-white">Deposits vs Withdrawals</p>
          <p class="text-[11px] text-slate-400">Click a point to see that day's transactions</p>
        </div>
        <button type="button" (click)="expandChart('txnVolume', 'Deposits vs Withdrawals')" title="View larger, choose your own period"
                class="ml-auto w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-primary-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0">
          <i class="pi pi-window-maximize text-xs"></i>
        </button>
      </div>
      <app-txn-flow-chart [points]="chartData()?.txnVolume ?? []" [bucket]="chartData()?.period?.bucket ?? 'day'"
                           [loading]="chartLoading()" [height]="280"
                           (pointClick)="onChartPointClick($event)"></app-txn-flow-chart>
    </div>

    <div class="card p-5 animate-fade-in-up">
      <div class="flex items-center justify-between mb-5">
        <div class="flex items-center gap-2">
          <div class="w-8 h-8 rounded-xl bg-primary-50 dark:bg-primary-900/30 flex items-center justify-center">
            <i class="pi pi-chart-bar text-primary-600 dark:text-primary-400 text-sm"></i>
          </div>
          <div>
            <p class="text-sm font-bold text-slate-900 dark:text-white">Loan Pipeline</p>
            <p class="text-[11px] text-slate-400">Status breakdown · {{ period() }} · click a slice to filter</p>
          </div>
        </div>
        <div class="flex items-center gap-2">
          <a *ngIf="authService.hasPermission('loans','read')" routerLink="/my-tasks"
             class="text-xs font-semibold text-primary-600 hover:underline">View →</a>
          <button type="button" (click)="expandChart('loanPipeline', 'Loan Pipeline')" title="View larger, choose your own period"
                  class="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-primary-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0">
            <i class="pi pi-window-maximize text-xs"></i>
          </button>
        </div>
      </div>
      <app-donut-chart [slices]="loanChartData()" centerLabel="Loans" emptyLabel="No loan applications in this period"
                        [loading]="chartLoading()" [height]="230" (sliceClick)="onLoanSliceClick()"></app-donut-chart>
    </div>
  </div>

  <!-- ── Row 3: Support Tickets + Account Mix + KYC Status — matches
       chartsRow2's second group at bank/platform level (which continues
       with Bank/Branch Activity as a 4th slot; that widget doesn't apply
       once you're already down at a single branch, so this row is 3-wide
       instead of 4 — see [[project_dashboard_ux_polish_round3]]). ── -->
  <div class="grid grid-cols-1 lg:grid-cols-3 gap-5">
    <div class="card p-5 animate-fade-in-up">
      <div class="flex items-center justify-between mb-5">
        <div class="flex items-center gap-2">
          <div class="w-8 h-8 rounded-xl bg-amber-50 dark:bg-amber-900/30 flex items-center justify-center">
            <i class="pi pi-ticket text-amber-600 dark:text-amber-400 text-sm"></i>
          </div>
          <div>
            <p class="text-sm font-bold text-slate-900 dark:text-white">Support Tickets</p>
            <p class="text-[11px] text-slate-400">Status · {{ period() }}</p>
          </div>
        </div>
        <div class="flex items-center gap-2">
          <a *ngIf="authService.hasPermission('tickets','read')" routerLink="/tickets"
             class="text-xs font-semibold text-primary-600 hover:underline">View →</a>
          <button type="button" (click)="expandChart('ticketBreakdown', 'Support Tickets')" title="View larger, choose your own period"
                  class="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-primary-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0">
            <i class="pi pi-window-maximize text-xs"></i>
          </button>
        </div>
      </div>
      <app-donut-chart [slices]="ticketChartData()" centerLabel="Tickets" emptyLabel="No tickets in this period"
                        [loading]="chartLoading()" [height]="210" (sliceClick)="onTicketSliceClick($event)"></app-donut-chart>
    </div>

    <div class="card p-5 animate-fade-in-up">
      <div class="flex items-center gap-2 mb-2">
        <div class="w-8 h-8 rounded-xl bg-blue-50 dark:bg-blue-900/30 flex items-center justify-center">
          <i class="pi pi-wallet text-blue-600 dark:text-blue-400 text-sm"></i>
        </div>
        <div>
          <p class="text-sm font-bold text-slate-900 dark:text-white">Account Mix</p>
          <p class="text-[11px] text-slate-400">By product type</p>
        </div>
      </div>
      <app-donut-chart [slices]="accountTypeChartData()" [loading]="loadingStats()" centerLabel="Accounts"
                        emptyLabel="No accounts opened yet" [height]="220"></app-donut-chart>
    </div>

    <div class="card p-5 animate-fade-in-up">
      <div class="flex items-center gap-2 mb-5">
        <div class="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-900/30 flex items-center justify-center">
          <i class="pi pi-verified text-emerald-600 dark:text-emerald-400 text-sm"></i>
        </div>
        <div>
          <p class="text-sm font-bold text-slate-900 dark:text-white">{{ 'BRANCH_DASHBOARD.KYC_OVERVIEW' | translate }}</p>
          <p class="text-[11px] text-slate-400">{{ 'BRANCH_DASHBOARD.KYC_OVERVIEW_SUB' | translate }}</p>
        </div>
      </div>
      <app-donut-chart [slices]="kycItems()" [loading]="loadingStats()" centerLabel="Total"
                        [emptyLabel]="'BRANCH_DASHBOARD.NO_KYC_DATA' | translate" [height]="210"></app-donut-chart>
    </div>
  </div>

  </div>
  <!-- ^ closes *ngIf="isBranchDecisionMaker" opened above — this was
       previously (and incorrectly) closed right after the balance-summary
       KPI row, which left every chart row below completely ungated: a pure
       data-entry Staff member saw the full analytics section (empty-state
       charts) instead of the intended lighter Quick-Actions-only view. -->

  <!-- ── Recent Customers — branch-exclusive (no bank/platform-level
       equivalent), so it sits after the shared chart sequence rather than
       breaking it up. ── -->
  <div *ngIf="authService.hasPermission('customers','read')" class="card overflow-hidden animate-fade-in-up">
    <div class="card-header">
      <div class="flex items-center gap-2">
        <div class="w-8 h-8 rounded-xl bg-violet-50 dark:bg-violet-900/30 flex items-center justify-center">
          <i class="pi pi-id-card text-violet-600 dark:text-violet-400 text-sm"></i>
        </div>
        <div>
          <p class="text-sm font-bold text-slate-900 dark:text-white">{{ 'BRANCH_DASHBOARD.RECENT_CUSTOMERS' | translate }}</p>
          <p class="text-[11px] text-slate-400">{{ 'BRANCH_DASHBOARD.LATEST_ONBOARDED' | translate }}</p>
        </div>
      </div>
      <a [routerLink]="['/branch','customers']" class="text-xs font-semibold text-primary-600 hover:underline">{{ 'BRANCH_DASHBOARD.VIEW_ALL' | translate }} →</a>
    </div>
    <div *ngIf="loadingStats()" class="p-4 space-y-3">
      <div *ngFor="let _ of [1,2,3]" class="h-11 bg-slate-50 dark:bg-slate-800 rounded-xl animate-pulse"></div>
    </div>
    <div *ngIf="!loadingStats() && recentCustomers.length === 0" class="p-8 text-center text-slate-400">
      <i class="pi pi-users text-2xl mb-2 block text-slate-300"></i>
      <p class="text-sm">{{ 'BRANCH_DASHBOARD.NO_CUSTOMERS_YET' | translate }}</p>
    </div>
    <div class="divide-y divide-slate-100 dark:divide-slate-800">
      <div *ngFor="let c of recentCustomers"
           (click)="navigateCustomer(c)"
           class="flex items-center gap-3 px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer transition-colors group">
        <div class="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-white font-bold text-sm shrink-0 uppercase">
          {{ c.firstName?.charAt(0) }}{{ c.lastName?.charAt(0) }}
        </div>
        <div class="flex-1 min-w-0">
          <p class="text-sm font-bold text-slate-900 dark:text-white truncate">{{ c.firstName }} {{ c.lastName }}</p>
          <p class="text-[10px] font-mono text-slate-400">{{ c.customerNumber }}</p>
        </div>
        <i class="pi pi-chevron-right text-xs text-slate-300 group-hover:text-primary-500 transition-colors shrink-0"></i>
      </div>
    </div>
  </div>

  <!-- ── Pending approvals alert ── -->
  <div *ngIf="!loadingStats() && pendingCount > 0"
       class="flex items-start gap-4 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/40 rounded-2xl p-5 animate-fade-in-up">
    <div class="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-900/30 flex items-center justify-center shrink-0">
      <i class="pi pi-exclamation-triangle text-amber-600 dark:text-amber-400 text-lg"></i>
    </div>
    <div class="flex-1">
      <p class="font-bold text-amber-900 dark:text-amber-300">
        {{ 'BRANCH_DASHBOARD.PENDING_APPROVALS_ALERT' | translate: { count: pendingCount } }}
      </p>
      <p class="text-sm text-amber-700 dark:text-amber-400 mt-0.5">
        {{ 'BRANCH_DASHBOARD.PENDING_APPROVALS_DESC' | translate }}
      </p>
    </div>
    <button type="button" class="btn-secondary px-4 py-2 text-sm shrink-0 border-amber-300 text-amber-700 dark:border-amber-700 dark:text-amber-400">
      {{ 'BRANCH_DASHBOARD.REVIEW_BTN' | translate }}
    </button>
  </div>

</div>

<!-- Modals -->
<app-chart-expand-modal [visible]="expandedChart() !== null" [kind]="expandedChart()" [title]="expandedChartTitle"
                         [initialPeriod]="period()" [branchScoped]="true"
                         (visibleChange)="onExpandModalVisibleChange($event)"></app-chart-expand-modal>

<app-customer-search-modal
  [(visible)]="showSearch"
  [bankId]="bankId" [branchId]="branchId">
</app-customer-search-modal>

<app-quick-transaction-modal
  [(visible)]="showTxnModal"
  [txnType]="activeTxnType"
  [bankId]="bankId" [branchId]="branchId"
  (transactionPosted)="onTxnPosted()">
</app-quick-transaction-modal>

<ng-container *appHasPermission="['customers', 'create']">
  <app-customer-onboard-modal
    [(visible)]="showNewCustomer"
    [bankId]="bankId" [branchId]="branchId"
    (onCustomerCreated)="onCustomerCreated()">
  </app-customer-onboard-modal>
</ng-container>
  `,
})
export class BranchDashboardComponent implements OnInit, OnDestroy {
  readonly authService = inject(AuthService);
  private http         = inject(HttpClient);
  private realtimeService = inject(RealtimeService);
  readonly cdr         = inject(ChangeDetectorRef);
  readonly router      = inject(Router);
  private translate    = inject(TranslateService);
  private destroy$     = new Subject<void>();

  bankId   = '';
  branchId = '';
  userName = '';
  today    = new Date();

  loadingStats    = signal(true);
  loadingActivity = signal(false);

  dashData: any        = null;
  recentCustomers: any[] = [];
  recentActivity: any[]  = [];
  pendingCount = 0;

  showSearch      = false;
  showTxnModal    = false;
  activeTxnType: TxnType = 'CREDIT';
  showNewCustomer = false;

  /** Same gating as the platform/bank dashboard: a branch user who can act
   * on approvals gets the full financial-analytics view; a pure data-entry
   * Staff member gets the lighter Quick-Actions-only view instead. */
  get isBranchDecisionMaker(): boolean {
    return this.authService.hasPermission('loans', 'approve') || this.authService.hasPermission('customers', 'approve');
  }

  readonly PERIODS = ['1D','1W','1M','3M','6M','1Y'];
  period          = signal<string>('1M');
  chartData       = signal<any>(null);
  chartLoading    = signal(false);
  showCustomRange = signal(false);
  activeFrom: string | null = null;
  activeTo: string | null = null;
  customFrom = '';
  customTo   = '';

  ngOnInit() {
    const p = this.authService.getUserProfile();
    this.bankId   = p?.bankId   || '';
    this.branchId = p?.branchId || '';
    this.userName = p?.firstName || '';
    if (!this.bankId || !this.branchId) return;
    this.loadStats();
    this.loadRecentCustomers();
    if (this.isBranchDecisionMaker) this.loadCharts();

    // Live: pending-approval count, KPI stats, the recent-customers list, and
    // every analytics chart all stay current without a manual refresh.
    this.realtimeService.onResource(['customers', 'loans', 'accounts', 'transactions'])
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe((event) => {
        if (event.branchId && event.branchId !== this.branchId) return;
        this.loadStats();
        if (event.resource === 'customers') this.loadRecentCustomers();
        if (this.isBranchDecisionMaker) this.loadCharts();
      });
  }

  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  loadCharts() {
    this.chartLoading.set(true);
    const params = (this.activeFrom && this.activeTo)
      ? `from=${this.activeFrom}&to=${this.activeTo}`
      : `period=${this.period()}`;
    this.http.get<any>(`/dashboard/charts?${params}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.chartLoading.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: (d) => { this.chartData.set(d); this.cdr.detectChanges(); },
        error: () => { this.chartLoading.set(false); this.cdr.detectChanges(); },
      });
  }

  setPeriod(p: string) {
    this.period.set(p);
    this.showCustomRange.set(false);
    this.activeFrom = null;
    this.activeTo = null;
    this.loadCharts();
  }

  toggleCustomRange() { this.showCustomRange.set(!this.showCustomRange()); }

  applyCustomRange() {
    if (!this.customFrom || !this.customTo) return;
    this.activeFrom = this.customFrom;
    this.activeTo = this.customTo;
    this.loadCharts();
  }

  // ── "View in modal" — independent period selector, never touches this
  // page's own period/customFrom/customTo (see ChartExpandModalComponent). ──
  expandedChart = signal<ExpandableChartKind | null>(null);
  expandedChartTitle = '';

  expandChart(kind: ExpandableChartKind, title: string) {
    this.expandedChartTitle = title;
    this.expandedChart.set(kind);
  }

  onExpandModalVisibleChange(visible: boolean) {
    if (!visible) this.expandedChart.set(null);
  }

  balanceSummary(): any {
    return this.chartData()?.balanceSummary || null;
  }

  /** A chart point click resolves to the calendar-day range that bucket
   * covers — jump straight to this branch's (already date-filterable)
   * transactions table. */
  onChartPointClick(range: { dateFrom: string; dateTo: string }) {
    this.router.navigate(['/branch/transactions'], { queryParams: range });
  }

  formatCurrency(v: number | null | undefined): string {
    const n = Number(v ?? 0);
    return '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 0 });
  }

  loadStats() {
    this.loadingStats.set(true);
    this.http.get<any>('/dashboard/stats')
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loadingStats.set(false); this.cdr.detectChanges(); }))
      .subscribe({ next: (d) => { this.dashData = d; this.pendingCount = d.pendingApprovals ?? 0; this.cdr.detectChanges(); } });
  }

  loadRecentCustomers() {
    this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}/customers?limit=10`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({ next: (r) => { this.recentCustomers = r.data ?? r ?? []; this.cdr.detectChanges(); } });
  }

  /** Clickable stat pills shown inside the hero banner — Pending Approvals
   * and Loans both route to My Tasks, the one place a branch user actually
   * acts on either (Staff can view/read there even without approve rights). */
  heroStats(): any[] {
    const d = this.dashData;
    const t = (key: string) => this.translate.instant(key);
    return [
      { label: t('BRANCH_DASHBOARD.STATS.TOTAL_CUSTOMERS'),   value: d?.totalCustomers    ?? '—', route: ['/branch', 'customers'] },
      { label: t('BRANCH_DASHBOARD.STATS.ACTIVE_ACCOUNTS'),   value: d?.totalAccounts     ?? '—', route: ['/branch', 'accounts']  },
      { label: t('BRANCH_DASHBOARD.STATS.PENDING_APPROVALS'), value: d?.pendingApprovals  ?? '—', route: ['/my-tasks'], urgent: (d?.pendingApprovals ?? 0) > 0 },
      { label: t('BRANCH_DASHBOARD.STATS.LOANS'),             value: d?.totalLoans        ?? '—', route: ['/my-tasks'] },
    ];
  }

  greeting(): string {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 17) return 'Good afternoon';
    return 'Good evening';
  }

  /** Dynamic gradient based on time of day — mirrors dashboard.component.ts's
   * heroBg() so every dashboard-style page shares the same visual identity. */
  heroBg(): string {
    const h = new Date().getHours();
    if (h < 6)  return 'linear-gradient(135deg, #1e1b4b 0%, #312e81 50%, #1e40af 100%)';
    if (h < 12) return 'linear-gradient(135deg, #1d4ed8 0%, #4f46e5 50%, #7c3aed 100%)';
    if (h < 17) return 'linear-gradient(135deg, #4338ca 0%, #6d28d9 50%, #7c3aed 100%)';
    return 'linear-gradient(135deg, #1e3a5f 0%, #312e81 50%, #4c1d95 100%)';
  }

  accountTypeChartData(): any[] {
    const raw: {type:string, count:number}[] = this.dashData?.accountTypeBreakdown || [];
    if (!raw.length) return [];
    const hexes = ['#60a5fa','#a78bfa','#34d399','#fbbf24','#fb7185','#22d3ee'];
    return raw.map((r, i) => ({ label: r.type?.replace(/_/g,' ') || 'Unknown', count: r.count, hex: hexes[i % hexes.length] }));
  }

  kycItems(): any[] {
    const kyc = this.dashData?.kycBreakdown;
    if (!kyc) return [];
    const total = Object.values(kyc).reduce((a:any,b:any)=>a+b,0) as number;
    const t = (key: string) => this.translate.instant(key);
    const cfg: Record<string,any> = {
      VERIFIED:    { label: t('COMMON.KYC_STATUS.VERIFIED'), hex:'#10b981' },
      PENDING:     { label: t('COMMON.KYC_STATUS.PENDING'),  hex:'#fbbf24' },
      REJECTED:    { label: t('COMMON.KYC_STATUS.REJECTED'), hex:'#ef4444' },
      NOT_STARTED: { label: t('BRANCH_DASHBOARD.KYC_NOT_STARTED'), hex:'#cbd5e1' },
    };
    return Object.entries(kyc)
      .map(([s,c]:any) => ({ ...(cfg[s]||{label:s,hex:'#94a3b8'}), count:c, pct:total?(c/total)*100:0 }))
      .filter(i=>i.count>0);
  }

  // ── Loans Disbursed bar chart ─────────────────────────────────────
  loanDisbursedData(): { label: string; count: number; amount: number; barPct: number }[] {
    const raw: { label: string; count: number; amount: number }[] = this.chartData()?.loanDisbursed || [];
    if (!raw.length) return [];
    const maxAmt = Math.max(...raw.map(r => r.amount), 1);
    return raw.map(r => ({ ...r, barPct: Math.round((r.amount / maxAmt) * 100) }));
  }

  /** Loan Pipeline — status breakdown for loans created in the SELECTED
   * period, same as bank/platform level. */
  loanChartData(): any[] {
    const loans = this.chartData()?.loanPipeline;
    if (!loans || !Object.keys(loans).length) return [];
    const total = Object.values(loans).reduce((a: any, b: any) => a + b, 0) as number;
    if (!total) return [];
    const cfg: Record<string, any> = {
      PENDING:   { label:'Pending',  hex:'#fbbf24' },
      APPROVED:  { label:'Approved', hex:'#34d399' },
      REJECTED:  { label:'Rejected', hex:'#f87171' },
      DISBURSED: { label:'Disbursed',hex:'#60a5fa' },
      CLOSED:    { label:'Closed',   hex:'#cbd5e1' },
    };
    return Object.entries(loans)
      .map(([s, c]: any) => ({ key:s, label:cfg[s]?.label||s, count:c, hex:cfg[s]?.hex||'#94a3b8', pct:Math.round((c/total)*100) }))
      .filter(i => i.count > 0).sort((a,b) => b.count - a.count);
  }

  /** /loans is blocked for branch-scoped users (notBranchScopedGuard), so —
   * unlike the platform/bank level version — a slice click here can only
   * jump to the one loan queue branch staff actually have: My Tasks. */
  onLoanSliceClick() {
    this.router.navigate(['/my-tasks']);
  }

  ticketChartData(): any[] {
    const tickets = this.chartData()?.ticketBreakdown;
    if (!tickets || !Object.keys(tickets).length) return [];
    const total = Object.values(tickets).reduce((a: any, b: any) => a + b, 0) as number;
    if (!total) return [];
    const cfg: Record<string, any> = {
      OPEN:                 { label:'Open',           hex:'#60a5fa' },
      IN_PROGRESS:          { label:'In Progress',     hex:'#fbbf24' },
      WAITING_ON_REPORTER:  { label:'Awaiting Reply',  hex:'#fb923c' },
      RESOLVED:             { label:'Resolved',        hex:'#34d399' },
      CLOSED:               { label:'Closed',          hex:'#cbd5e1' },
    };
    return Object.entries(tickets)
      .map(([s, c]: any) => ({ key:s, label:cfg[s]?.label||s, count:c, hex:cfg[s]?.hex||'#94a3b8', pct:Math.round((c/total)*100) }))
      .filter(i => i.count > 0).sort((a,b) => b.count - a.count);
  }

  onTicketSliceClick(slice: { key?: string }) {
    if (!slice.key) return;
    this.router.navigate(['/tickets'], { queryParams: { status: slice.key } });
  }

  navigateCustomer(c: any) {
    this.router.navigate(['/branch','customers',c.id]);
  }

  openTxnModal(type: TxnType) { this.activeTxnType = type; this.showTxnModal = true; }
  openAccountSearch() { this.showSearch = true; }
  onTxnPosted() { this.loadStats(); }
  onCustomerCreated() { this.loadStats(); this.loadRecentCustomers(); }
}
