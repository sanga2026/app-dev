import {
  Component, OnInit, OnDestroy, inject, signal, ChangeDetectorRef,
  ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule, Router, ActivatedRoute } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime } from 'rxjs/operators';
import { TranslateModule } from '@ngx-translate/core';
import { TooltipModule } from 'primeng/tooltip';

import { AuthService } from '../auth/auth.service';
import { RealtimeService } from '../../core/services/realtime.service';
import { TxnFlowChartComponent } from '../../shared/components/charts/txn-flow-chart/txn-flow-chart.component';
import { TrendAreaChartComponent } from '../../shared/components/charts/trend-area-chart/trend-area-chart.component';
import { DonutChartComponent } from '../../shared/components/charts/donut-chart/donut-chart.component';
import { ChartExpandModalComponent, ExpandableChartKind } from '../../shared/components/charts/chart-expand-modal/chart-expand-modal.component';
import { BankFilterComponent } from '../../shared/components/ui/bank-filter/bank-filter.component';
import { BranchFilterComponent } from '../../shared/components/ui/branch-filter/branch-filter.component';
import { formatCurrencyExact } from '../../shared/utils/format.util';
import { readListFilters, writeListFilters } from '../../core/utils/list-filter-sync.util';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [
    CommonModule, FormsModule, RouterModule, DatePipe, TranslateModule, TooltipModule,
    TxnFlowChartComponent, TrendAreaChartComponent, DonutChartComponent, ChartExpandModalComponent,
    BankFilterComponent, BranchFilterComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `

<!-- Branch-scoped users are redirected to /branch/dashboard before this
     component ever loads (see branchDashboardRedirectGuard) — that page is
     the single canonical Home for them (quick actions, recent activity, KYC
     breakdown, plus the same analytics below), so this component only ever
     renders the Bank Admin / Super Admin view. -->
<div class="max-w-[1600px] mx-auto space-y-6 animate-fade-in-up">

  <!-- ── Hero greeting with gradient — same treatment as the branch dashboard's
       hero, so every dashboard-style page in the app shares one visual
       identity. Stat pills are clickable and permission-filtered, same set
       statCards() already computed (now with routes added). ── -->
  <div class="relative overflow-hidden rounded-3xl p-7 shadow-xl"
       [style.background]="heroBg()">
    <div class="absolute inset-0 overflow-hidden pointer-events-none">
      <div class="absolute -top-20 -right-20 w-64 h-64 bg-white/10 rounded-full blur-3xl"></div>
      <div class="absolute -bottom-16 -left-16 w-48 h-48 bg-white/8 rounded-full blur-2xl"></div>
      <div class="absolute bottom-8 right-1/4 w-1.5 h-1.5 bg-white/20 rounded-full animate-ping" style="animation-duration:4s;animation-delay:1s"></div>
    </div>
    <!-- What used to be a purely decorative, unclickable ping dot here is now
         a real "Live" indicator — hover to see what it means, matching the
         info-icon pattern used elsewhere on this page. This page really is
         live: RealtimeService pushes customer/loan/account/transaction
         events straight into loadStats()/loadCharts() (see ngOnInit).
         Pinned to the banner's own top-right corner (not the content row,
         which is where the stat pills live) so it never collides with them
         regardless of how many pills are showing. -->
    <div class="absolute top-3 right-4 flex items-center gap-1.5 pointer-events-auto cursor-help z-20"
         pTooltip="Live — this dashboard updates automatically as new activity happens across the platform, no manual refresh needed" tooltipPosition="left">
      <span class="relative flex h-2 w-2">
        <span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-white/60"></span>
        <span class="relative inline-flex rounded-full h-2 w-2 bg-white/90"></span>
      </span>
      <span class="text-white/70 text-[9px] font-black uppercase tracking-widest">Live</span>
    </div>
    <div class="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
      <div>
        <p class="text-white/70 text-sm font-semibold tracking-wide mb-1">
          {{ greeting() }} · {{ today | date:'EEEE, d MMM' }}
        </p>
        <h1 class="text-3xl font-extrabold text-white tracking-tight">
          {{ userName || 'Welcome' }} <span class="wave-emoji">👋</span>
        </h1>
        <p class="text-white/60 mt-2 text-sm flex items-center gap-2 flex-wrap">
          Here's what's happening {{ scopeLabel() }} today.
          <span class="badge bg-white/15 text-white border-white/20 border">
            <i class="pi pi-shield text-[10px]"></i> {{ roleLabel }}
          </span>
        </p>
      </div>
      <!-- Live stat chips — each navigates to the page that number belongs to -->
      <div *ngIf="!loading()" class="flex items-center gap-3 flex-wrap lg:justify-end">
        <a *ngFor="let card of statCards()" [routerLink]="card.route"
           class="px-4 py-2.5 bg-white/15 hover:bg-white/25 rounded-2xl border border-white/20 backdrop-blur-sm text-center shrink-0 transition-all group no-underline">
          <p class="text-white/60 text-[10px] font-bold uppercase tracking-widest">{{ card.label }}</p>
          <p class="text-white font-black text-xl leading-none mt-0.5 group-hover:underline">{{ card.value | number }}</p>
        </a>
      </div>
      <div *ngIf="loading()" class="flex items-center gap-3 flex-wrap lg:justify-end">
        <div *ngFor="let _ of [1,2,3,4]" class="w-24 h-[58px] rounded-2xl bg-white/10 animate-pulse"></div>
      </div>
    </div>
  </div>

  <!-- ── Non-branch Charts (same templates reused by branch section above) ── -->
  <ng-container *ngIf="!loading()">
    <ng-container *ngTemplateOutlet="chartsRow1"></ng-container>
    <ng-container *ngTemplateOutlet="chartsRow2"></ng-container>
  </ng-container>

  <!-- Quick Actions -->
  <div *ngIf="!loading() && quickLinks().length > 0" class="animate-fade-in-up">
    <p class="text-xs font-black text-slate-400 uppercase tracking-widest mb-3">Quick Actions</p>
    <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
      <a *ngFor="let link of quickLinks(); let i = index"
         [routerLink]="link.route"
         class="card p-4 flex flex-col items-center gap-2.5 text-center cursor-pointer
                hover:shadow-md hover:-translate-y-1 transition-all duration-300 group animate-fade-in-up"
         [style.animation-delay]="(i * 50) + 'ms'">
        <div class="w-11 h-11 rounded-2xl flex items-center justify-center transition-colors"
             [class]="link.iconBg + ' group-hover:opacity-80'">
          <i class="pi text-lg" [class]="link.icon + ' ' + link.iconColor"></i>
        </div>
        <span class="text-[11px] font-bold text-slate-600 dark:text-slate-400 leading-tight">{{ link.label }}</span>
      </a>
    </div>
  </div>

  <app-chart-expand-modal [visible]="expandedChart() !== null" [kind]="expandedChart()" [title]="expandedChartTitle"
                           [scopeParams]="drillDownParams()" [initialPeriod]="period()"
                           (visibleChange)="onExpandModalVisibleChange($event)"></app-chart-expand-modal>

</div>

<!-- ═══════════════════════════════════════════════════════════
     SHARED CHART TEMPLATES — used by both branch + non-branch
════════════════════════════════════════════════════════════ -->

<!-- Period filter bar -->
<ng-template #periodFilter>
  <div class="flex items-center gap-1.5 flex-wrap">
    <span class="text-[10px] font-black text-slate-400 uppercase tracking-widest mr-1">Period</span>
    <button *ngFor="let p of PERIODS" type="button"
            (click)="setPeriod(p)"
            class="px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all duration-200"
            [class.bg-primary-600]="period() === p && !showCustomRange()"
            [class.text-white]="period() === p && !showCustomRange()"
            [class.shadow-sm]="period() === p && !showCustomRange()"
            [class.bg-slate-100]="!(period() === p && !showCustomRange())"
            [class.dark:bg-slate-800]="!(period() === p && !showCustomRange())"
            [class.text-slate-500]="!(period() === p && !showCustomRange())"
            [class.hover:bg-slate-200]="!(period() === p && !showCustomRange())">
      {{ p }}
    </button>
    <button type="button" (click)="toggleCustomRange()"
            class="px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all duration-200 flex items-center gap-1"
            [class.bg-primary-600]="showCustomRange()" [class.text-white]="showCustomRange()" [class.shadow-sm]="showCustomRange()"
            [class.bg-slate-100]="!showCustomRange()" [class.dark:bg-slate-800]="!showCustomRange()"
            [class.text-slate-500]="!showCustomRange()" [class.hover:bg-slate-200]="!showCustomRange()">
      <i class="pi pi-calendar text-[10px]"></i> Custom
    </button>
    <span *ngIf="chartLoading()" class="ml-1 w-3 h-3 rounded-full border-2 border-primary-400 border-t-transparent animate-spin"></span>

    <div *ngIf="showCustomRange()" class="w-full flex items-center gap-2 mt-1 animate-fade-in-up">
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
  </div>
</ng-template>

<!-- Opening / Closing Balance banner -->
<ng-template #balanceBanner>
  <div *ngIf="balanceSummary() as b" class="grid grid-cols-2 md:grid-cols-5 gap-3 animate-fade-in-up">
    <div class="card p-4 flex flex-col gap-1">
      <p class="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1">Opening Balance
        <i class="pi pi-info-circle text-slate-400 text-[10px] cursor-help" [pTooltip]="'TOOLTIPS.DASHBOARD_OPENING_BALANCE' | translate" tooltipPosition="top"></i>
      </p>
      <p class="text-lg font-black text-slate-900 dark:text-white leading-none">{{ formatCurrency(b.openingBalance) }}</p>
      <p class="text-[10px] text-slate-400">Start of {{ showCustomRange() ? 'range' : period() }}</p>
    </div>
    <div class="card p-4 flex flex-col gap-1">
      <p class="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1">Closing Balance
        <i class="pi pi-info-circle text-slate-400 text-[10px] cursor-help" [pTooltip]="'TOOLTIPS.DASHBOARD_CLOSING_BALANCE' | translate" tooltipPosition="top"></i>
      </p>
      <p class="text-lg font-black text-slate-900 dark:text-white leading-none">{{ formatCurrency(b.closingBalance) }}</p>
      <p class="text-[10px] text-slate-400">Current total</p>
    </div>
    <div class="card p-4 flex flex-col gap-1">
      <p class="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1">Total Deposits
        <i class="pi pi-info-circle text-slate-400 text-[10px] cursor-help" [pTooltip]="'TOOLTIPS.DASHBOARD_TOTAL_DEPOSITS' | translate" tooltipPosition="top"></i>
      </p>
      <p class="text-lg font-black text-emerald-600 dark:text-emerald-400 leading-none">{{ formatCurrency(b.creditInPeriod) }}</p>
      <p class="text-[10px] text-slate-400">Credits in period</p>
    </div>
    <div class="card p-4 flex flex-col gap-1">
      <p class="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1">Total Withdrawals
        <i class="pi pi-info-circle text-slate-400 text-[10px] cursor-help" [pTooltip]="'TOOLTIPS.DASHBOARD_TOTAL_WITHDRAWALS' | translate" tooltipPosition="top"></i>
      </p>
      <p class="text-lg font-black text-red-500 dark:text-red-400 leading-none">{{ formatCurrency(b.debitInPeriod) }}</p>
      <p class="text-[10px] text-slate-400">Debits in period</p>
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
      <p class="text-[10px] text-slate-400">Deposits − Withdrawals</p>
    </div>
  </div>
</ng-template>

<!-- Row 1: Customer Growth Sparkline + Loans Disbursed -->
<ng-template #chartsRow1>
  <!-- Drill-down: Super Admin can look at one bank (then one branch within
       it); Bank Admin can look at one branch of their own bank. Omitted
       entirely selects the aggregate (platform-wide / bank-wide) view. -->
  <div *ngIf="canDrillDown()" class="flex items-center justify-between flex-wrap gap-3">
    <div class="flex items-center gap-2 flex-wrap">
      <span class="text-[10px] font-black text-slate-400 uppercase tracking-widest mr-1">Viewing</span>
      <app-bank-filter *ngIf="isPlatformScoped()" [selectedBankId]="selectedBankId"
                        (selectedBankIdChange)="onBankFilterChange($event)"
                        placeholder="Platform (all banks)"></app-bank-filter>
      <app-branch-filter [bankId]="branchFilterBankId()" [selectedBranchId]="selectedBranchId"
                          (selectedBranchIdChange)="onBranchFilterChange($event)"
                          [placeholder]="isPlatformScoped() ? 'All branches' : 'Whole bank (all branches)'"></app-branch-filter>
      <button *ngIf="selectedBankId || selectedBranchId" type="button" (click)="clearDrillDown()"
              class="text-[11px] font-bold text-primary-600 hover:underline">Reset</button>
    </div>
  </div>

  <!-- Period filter -->
  <div class="flex items-center justify-between flex-wrap gap-3">
    <p class="text-xs font-black text-slate-400 uppercase tracking-widest">Analytics</p>
    <ng-container *ngTemplateOutlet="periodFilter"></ng-container>
  </div>

  <!-- Balance banner -->
  <ng-container *ngTemplateOutlet="balanceBanner"></ng-container>

  <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">

    <!-- Customer Growth Sparkline -->
    <div class="card p-5 animate-fade-in-up">
      <div class="flex items-center justify-between mb-4">
        <div class="flex items-center gap-2">
          <div class="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-900/30 flex items-center justify-center">
            <i class="pi pi-chart-line text-emerald-600 dark:text-emerald-400 text-sm"></i>
          </div>
          <div>
            <p class="text-sm font-bold text-slate-900 dark:text-white">Customer Growth</p>
            <p class="text-[11px] text-slate-400">New onboarding · {{ period() }}</p>
          </div>
        </div>
        <div class="flex items-center gap-2">
          <div *ngIf="(chartData()?.customerGrowth?.length ?? 0) >= 2" class="text-right">
            <p class="text-xs font-bold"
               [class.text-emerald-500]="sparklineTrend() >= 0"
               [class.text-red-500]="sparklineTrend() < 0">
              {{ sparklineTrend() >= 0 ? '↑' : '↓' }} {{ sparklineTrend() | number:'1.0-0' }}%
            </p>
            <p class="text-[10px] text-slate-400">vs prev bucket</p>
          </div>
          <button type="button" (click)="expandChart('customerGrowth', 'Customer Growth')" title="View larger, choose your own period"
                  class="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-primary-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0">
            <i class="pi pi-window-maximize text-xs"></i>
          </button>
        </div>
      </div>
      <app-trend-area-chart [points]="chartData()?.customerGrowth ?? []" color="#10b981"
                            seriesName="New Customers" [loading]="chartLoading()" [height]="150"></app-trend-area-chart>
    </div>

    <!-- Loans Disbursed Bar Chart -->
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
</ng-template>

<!-- Row 2: Transaction Volume + Loan Pipeline + KYC + Account Mix + Activity -->
<ng-template #chartsRow2>
  <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">

    <!-- Deposits vs Withdrawals — interactive stock-style dual line -->
    <div class="card p-5 animate-fade-in-up">
      <div class="flex items-center justify-between mb-2">
        <div class="flex items-center gap-2">
          <div class="w-8 h-8 rounded-xl bg-violet-50 dark:bg-violet-900/30 flex items-center justify-center">
            <i class="pi pi-arrows-h text-violet-600 dark:text-violet-400 text-sm"></i>
          </div>
          <div>
            <p class="text-sm font-bold text-slate-900 dark:text-white">Deposits vs Withdrawals</p>
            <p class="text-[11px] text-slate-400">Click a point to see that day's transactions</p>
          </div>
        </div>
        <button type="button" (click)="expandChart('txnVolume', 'Deposits vs Withdrawals')" title="View larger, choose your own period"
                class="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-primary-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0">
          <i class="pi pi-window-maximize text-xs"></i>
        </button>
      </div>
      <app-txn-flow-chart [points]="chartData()?.txnVolume ?? []" [bucket]="chartData()?.period?.bucket ?? 'day'"
                           [loading]="chartLoading()" [height]="300"
                           (pointClick)="onChartPointClick($event)"></app-txn-flow-chart>
    </div>

    <!-- Loan Pipeline status breakdown -->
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
                        [loading]="chartLoading()" [height]="230" (sliceClick)="onLoanSliceClick($event)"></app-donut-chart>
    </div>

  </div>

  <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">

    <!-- Support Tickets -->
    <div class="card p-5 animate-fade-in-up">
      <div class="flex items-center justify-between mb-2">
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

    <!-- Account Mix -->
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
      <app-donut-chart [slices]="accountTypeChartData()" centerLabel="Accounts" emptyLabel="No accounts opened yet"
                        [height]="210" (sliceClick)="onAccountTypeSliceClick($event)"></app-donut-chart>
    </div>

    <!-- KYC Health -->
    <div class="card p-5 animate-fade-in-up">
      <div class="flex items-center gap-2 mb-2">
        <div class="w-8 h-8 rounded-xl bg-violet-50 dark:bg-violet-900/30 flex items-center justify-center">
          <i class="pi pi-id-card text-violet-600 dark:text-violet-400 text-sm"></i>
        </div>
        <div>
          <p class="text-sm font-bold text-slate-900 dark:text-white">KYC Health</p>
          <p class="text-[11px] text-slate-400">Verification status · click a slice to filter</p>
        </div>
      </div>
      <app-donut-chart [slices]="kycChartData()" centerLabel="Total" emptyLabel="No KYC data yet"
                        [height]="210" (sliceClick)="onKycSliceClick($event)"></app-donut-chart>
    </div>

    <!-- Bank / Branch Activity — a breakdown ACROSS sub-units, so it only
         makes sense above the finest drill level (SUPER_ADMIN: across banks,
         BANK_ADMIN: across that bank's branches). At BRANCH scope you're
         already looking at one branch — there's nothing further to break
         down, and getBranchStats() correctly doesn't return this field, so
         hide the card rather than show a misleading "no data" empty state. -->
    <div *ngIf="data()?.scope !== 'BRANCH'" class="card p-5 animate-fade-in-up">
      <div class="flex items-center justify-between mb-5">
        <div class="flex items-center gap-2">
          <div class="w-8 h-8 rounded-xl" [class]="data()?.scope==='SUPER_ADMIN'?'bg-blue-50 dark:bg-blue-900/30':'bg-indigo-50 dark:bg-indigo-900/30'" style="display:flex;align-items:center;justify-content:center">
            <i class="pi text-sm" [class]="data()?.scope==='SUPER_ADMIN'?'pi-building-columns text-blue-600':'pi-sitemap text-indigo-600'"></i>
          </div>
          <div>
            <p class="text-sm font-bold text-slate-900 dark:text-white">{{ data()?.scope==='SUPER_ADMIN'?'Bank Activity':'Branch Activity' }}</p>
            <p class="text-[11px] text-slate-400">Customer distribution</p>
          </div>
        </div>
        <a *ngIf="data()?.scope==='SUPER_ADMIN' && authService.hasPermission('banks','read')" routerLink="/banks" class="text-xs font-semibold text-primary-600 hover:underline">→</a>
      </div>
      <ng-container *ngIf="breakdownRows().length > 0; else noBreakdownData">
        <div class="space-y-2.5">
          <div *ngFor="let row of breakdownRows(); let i = index" (click)="navigateBreakdown(row)"
               class="flex items-center gap-3 cursor-pointer group p-1.5 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors animate-fade-in-up" [style.animation-delay]="(i*40)+'ms'">
            <div class="w-7 h-7 rounded-lg flex items-center justify-center text-white font-bold text-xs shrink-0" [style.background]="getRowColor(i)">{{ row.name?.charAt(0) }}</div>
            <div class="flex-1 min-w-0">
              <div class="flex items-center justify-between text-xs mb-1">
                <span class="font-semibold text-slate-700 dark:text-slate-300 truncate">{{ row.name }}</span>
                <span class="font-black text-slate-800 dark:text-slate-200 shrink-0 ml-1">{{ row.customers }}</span>
              </div>
              <div class="h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                <div class="h-full rounded-full transition-all duration-700 ease-out" [style.background]="getRowColor(i)" [style.width]="getBreakdownPct(row,i)+'%'"></div>
              </div>
            </div>
            <i class="pi pi-chevron-right text-[9px] text-slate-300 group-hover:text-slate-500 transition-colors shrink-0"></i>
          </div>
        </div>
      </ng-container>
      <ng-template #noBreakdownData>
        <div class="flex flex-col items-center justify-center h-24 text-center">
          <i class="pi pi-building-columns text-2xl text-slate-200 dark:text-slate-700 mb-2"></i>
          <p class="text-xs text-slate-400">{{ data()?.scope==='SUPER_ADMIN'?'No banks yet':'No branch data' }}</p>
        </div>
      </ng-template>
    </div>

  </div>
</ng-template>

  `,
})
export class DashboardComponent implements OnInit, OnDestroy {
  readonly authService = inject(AuthService);
  private realtimeService = inject(RealtimeService);
  private http         = inject(HttpClient);
  readonly router      = inject(Router);
  private route        = inject(ActivatedRoute);
  readonly cdr         = inject(ChangeDetectorRef);
  private destroy$     = new Subject<void>();

  loading        = signal(true);
  chartLoading   = signal(false);
  data           = signal<any>(null);
  chartData      = signal<any>(null);
  period         = signal<string>('1M');
  showCustomRange = signal(false);
  activeFrom: string | null = null;
  activeTo: string | null = null;
  customFrom = '';
  customTo   = '';

  // Drill-down: Super Admin picks a bank (then optionally a branch within
  // it); Bank Admin picks a branch of their own bank. Both persisted to the
  // URL alongside period/range so they survive a refresh or a back-navigation,
  // same as every list page's filters (see list-filter-sync.util.ts).
  selectedBankId: string | null = null;
  selectedBranchId: string | null = null;

  readonly PERIODS = ['1D','1W','1M','3M','6M','1Y','2Y','3Y'];

  userName      = '';
  roleLabel     = '';
  today         = new Date();

  /** Platform scope (hierarchyLevel L1 — Super Admin today, but any future
   * platform-level custom role too) rather than a hardcoded role-name check;
   * mirrors the backend's TenantScope.getScopeLevel()===PLATFORM. */
  isPlatformScoped(): boolean {
    return this.authService.getUserProfile()?.hierarchyLevel === 'L1';
  }

  branchFilterBankId(): string | null {
    return this.isPlatformScoped() ? this.selectedBankId : (this.authService.getUserProfile()?.bankId ?? null);
  }

  /** Whether this VIEWER is allowed to drill down at all — a role attribute,
   * not the scope of whatever's currently loaded. Using `data()?.scope` here
   * was a bug: a Bank Admin's own scope becomes 'BRANCH' the moment they
   * pick a branch, which made the whole filter bar (Reset included) vanish
   * and left them stuck with no way back to the whole-bank view. This
   * component only ever loads for Super Admin or Bank Admin (branch-scoped
   * users are redirected to /branch/dashboard before this route's guard
   * even runs — see branchDashboardRedirectGuard) — hierarchyLevel is set
   * for every staff tier and null for CUSTOMER, so this also can't
   * accidentally show for a CUSTOMER-scoped response. */
  canDrillDown(): boolean {
    return this.isPlatformScoped() || this.authService.getUserProfile()?.hierarchyLevel != null;
  }

  ngOnInit() {
    const user = this.authService.getUserProfile();
    if (user) {
      this.userName  = user.firstName ?? '';
      this.roleLabel = user.roleType  ?? '';
    }

    // Restore filters from the URL — survives a hard refresh and a
    // detail-page-and-back trip, same as every list page in the app.
    const qp = readListFilters(this.route);
    if (qp['period']) this.period.set(qp['period']);
    if (qp['from'] && qp['to']) {
      this.activeFrom = qp['from']; this.activeTo = qp['to'];
      this.customFrom = qp['from']; this.customTo = qp['to'];
      this.showCustomRange.set(true);
    }
    if (qp['bankId'])   this.selectedBankId = qp['bankId'];
    if (qp['branchId']) this.selectedBranchId = qp['branchId'];

    this.loadStats();
    this.loadCharts();

    // Live: pending-approval counts, KPI chips, and every analytics chart
    // stay current without a manual refresh. Debounced so a burst of events
    // (several transactions posted back-to-back, a bulk import, etc.)
    // collapses into one reload instead of one per event.
    this.realtimeService.onResource(['customers', 'loans', 'accounts', 'transactions'])
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe(() => { this.loadStats(); this.loadCharts(); });
  }

  private persistFilters() {
    writeListFilters(this.router, this.route, {
      period: this.showCustomRange() ? null : this.period(),
      from: this.activeFrom,
      to: this.activeTo,
      bankId: this.selectedBankId,
      branchId: this.selectedBranchId,
    });
  }

  onBankFilterChange(bankId: string | null) {
    this.selectedBankId = bankId;
    this.selectedBranchId = null; // a branch pick only ever applies to the currently-selected bank
    this.persistFilters();
    this.loadStats();
    this.loadCharts();
  }

  onBranchFilterChange(branchId: string | null) {
    this.selectedBranchId = branchId;
    this.persistFilters();
    this.loadStats();
    this.loadCharts();
  }

  clearDrillDown() {
    this.selectedBankId = null;
    this.selectedBranchId = null;
    this.persistFilters();
    this.loadStats();
    this.loadCharts();
  }

  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  greeting(): string {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 17) return 'Good afternoon';
    return 'Good evening';
  }

  /** Dynamic gradient based on time of day */
  heroBg(): string {
    const h = new Date().getHours();
    if (h < 6)  return 'linear-gradient(135deg, #1e1b4b 0%, #312e81 50%, #1e40af 100%)'; // night
    if (h < 12) return 'linear-gradient(135deg, #1d4ed8 0%, #4f46e5 50%, #7c3aed 100%)'; // morning
    if (h < 17) return 'linear-gradient(135deg, #4338ca 0%, #6d28d9 50%, #7c3aed 100%)'; // afternoon
    return 'linear-gradient(135deg, #1e3a5f 0%, #312e81 50%, #4c1d95 100%)'; // evening
  }

  scopeLabel(): string {
    const s = this.data()?.scope;
    if (s === 'SUPER_ADMIN') return 'across the platform';
    if (s === 'BRANCH') return 'for this branch';
    return 'across your bank';
  }

  /** The current drill-down selection as router queryParams — merge this
   * into any "view the underlying records" navigation (a chart click-through
   * to /loans, /tickets, /accounting, /customers) so the list you land on is
   * scoped to the same bank/branch you were just looking at, not silently
   * reset to your own default (all-banks for Super Admin, whole-bank for
   * Bank Admin). */
  private drillDownQueryParams(): Record<string, string> {
    const qp: Record<string, string> = {};
    if (this.selectedBankId) qp['bankId'] = this.selectedBankId;
    if (this.selectedBranchId) qp['branchId'] = this.selectedBranchId;
    return qp;
  }

  /** Appends the current drill-down selection, if any, to a query string. */
  drillDownParams(): string {
    let p = '';
    if (this.selectedBankId) p += `&bankId=${this.selectedBankId}`;
    if (this.selectedBranchId) p += `&branchId=${this.selectedBranchId}`;
    return p;
  }

  loadStats() {
    this.loading.set(true);
    this.http.get<any>(`/dashboard/stats?${this.drillDownParams().slice(1)}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: (d) => { this.data.set(d); this.cdr.detectChanges(); },
        error: () => { this.loading.set(false); this.cdr.detectChanges(); },
      });
  }

  loadCharts() {
    this.chartLoading.set(true);
    const params = (this.activeFrom && this.activeTo)
      ? `from=${this.activeFrom}&to=${this.activeTo}`
      : `period=${this.period()}`;
    this.http.get<any>(`/dashboard/charts?${params}${this.drillDownParams()}`)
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
    this.persistFilters();
    this.loadCharts();
  }

  toggleCustomRange() {
    this.showCustomRange.set(!this.showCustomRange());
  }

  applyCustomRange() {
    if (!this.customFrom || !this.customTo) return;
    this.activeFrom = this.customFrom;
    this.activeTo = this.customTo;
    this.persistFilters();
    this.loadCharts();
  }

  // ── "View in modal" — a chart opened this way gets its own independent
  // period selector; it never reads or writes this page's own period/
  // customFrom/customTo/URL state (see ChartExpandModalComponent). ──────
  expandedChart = signal<ExpandableChartKind | null>(null);
  expandedChartTitle = '';

  expandChart(kind: ExpandableChartKind, title: string) {
    this.expandedChartTitle = title;
    this.expandedChart.set(kind);
  }

  onExpandModalVisibleChange(visible: boolean) {
    if (!visible) this.expandedChart.set(null);
  }

  // ── Stat cards for the hero banner ──────────────────────────────────
  statCards(): any[] {
    const d = this.data();
    if (!d) return [];
    const cards: any[] = [];
    const can = (r: string) => this.authService.hasPermission(r, 'read');
    if (d.scope === 'SUPER_ADMIN') {
      if (can('banks'))     cards.push({ label:'Tenants',  value:d.totalBanks,       icon:'pi-building-columns', iconBg:'bg-blue-50 dark:bg-blue-900/20',     iconColor:'text-blue-600 dark:text-blue-400',    route:'/banks',     permResource:'banks'     });
      if (can('branches'))  cards.push({ label:'Branches', value:d.totalBranches,    icon:'pi-sitemap',      iconBg:'bg-indigo-50 dark:bg-indigo-900/20', iconColor:'text-indigo-600 dark:text-indigo-400', route:'/banks',     permResource:'branches'  });
      if (can('customers')) cards.push({ label:'Customers',value:d.totalCustomers,   icon:'pi-id-card',      iconBg:'bg-violet-50 dark:bg-violet-900/20', iconColor:'text-violet-600 dark:text-violet-400', route:'/customers', permResource:'customers' });
      if (can('users'))     cards.push({ label:'Users',    value:d.totalActiveUsers, icon:'pi-users',        iconBg:'bg-emerald-50 dark:bg-emerald-900/20',iconColor:'text-emerald-600 dark:text-emerald-400',route:'/users',     permResource:'users'     });
    } else if (d.scope === 'BANK_ADMIN') {
      if (can('branches'))  cards.push({ label:'Branches',  value:d.totalBranches, icon:'pi-sitemap', iconBg:'bg-blue-50 dark:bg-blue-900/20',     iconColor:'text-blue-600',    route:'/branches',     permResource:'branches'  });
      if (can('customers')) cards.push({ label:'Customers', value:d.totalCustomers,icon:'pi-id-card', iconBg:'bg-violet-50 dark:bg-violet-900/20',  iconColor:'text-violet-600',  route:'/customers',    permResource:'customers' });
      if (can('accounting'))cards.push({ label:'Accounts',  value:d.totalAccounts, icon:'pi-wallet',  iconBg:'bg-emerald-50 dark:bg-emerald-900/20',iconColor:'text-emerald-600', route:'/accounting',   permResource:'accounting' });
      if (can('users'))     cards.push({ label:'Staff',     value:d.totalStaff,    icon:'pi-users',   iconBg:'bg-amber-50 dark:bg-amber-900/20',    iconColor:'text-amber-600',   route:'/manage-users', permResource:'users'     });
    } else if (d.scope === 'BRANCH') {
      // Reached only via a Super Admin / Bank Admin drill-down into a
      // specific branch — no route links (the target lists aren't
      // branch-filterable from here), just the branch's own headline figures.
      // getBranchStats() doesn't return a staff count, so no Staff card here.
      if (can('customers')) cards.push({ label:'Customers', value:d.totalCustomers,icon:'pi-id-card', iconBg:'bg-violet-50 dark:bg-violet-900/20',  iconColor:'text-violet-600',  permResource:'customers' });
      if (can('accounting'))cards.push({ label:'Accounts',  value:d.totalAccounts, icon:'pi-wallet',  iconBg:'bg-emerald-50 dark:bg-emerald-900/20',iconColor:'text-emerald-600', permResource:'accounting' });
      if (can('loans'))     cards.push({ label:'Loans',     value:d.totalLoans,    icon:'pi-money-bill',iconBg:'bg-blue-50 dark:bg-blue-900/20',    iconColor:'text-blue-600',    permResource:'loans'     });
    }
    return cards;
  }

  /** Loan Pipeline — status breakdown for loans created in the SELECTED
   * period (from chartData(), not the all-time data() stats), so this chart
   * actually reacts to the period/custom-range filter like the rest of the
   * charts on this page. */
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

  /** Loan Pipeline slice clicked — jump to the loans list pre-filtered to
   * that status. /loans is blocked for branch-scoped users, but this
   * component never loads for them (see branchDashboardRedirectGuard). */
  onLoanSliceClick(slice: { key?: string }) {
    if (!slice.key) return;
    this.router.navigate(['/loans'], { queryParams: { status: slice.key, ...this.drillDownQueryParams() } });
  }

  /** Support Tickets — status breakdown for tickets raised in the selected
   * period. Reuses the same donut chart + click-through pattern as Loan
   * Pipeline. */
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
    // tickets-list only supports a bank filter, not a branch one.
    const qp: Record<string, string> = { status: slice.key };
    if (this.selectedBankId) qp['bankId'] = this.selectedBankId;
    this.router.navigate(['/tickets'], { queryParams: qp });
  }

  sparklineTrend(): number {
    const raw: {label:string, count:number}[] = this.chartData()?.customerGrowth || this.data()?.monthlyGrowth?.map((r: any) => ({ label: r.month, count: r.count })) || [];
    if (raw.length < 2) return 0;
    const prev = raw[raw.length - 2].count, curr = raw[raw.length - 1].count;
    if (!prev) return curr > 0 ? 100 : 0;
    return Math.round(((curr - prev) / prev) * 100);
  }

  // ── Loans Disbursed bar chart ─────────────────────────────────────
  loanDisbursedData(): { label: string; count: number; amount: number; barPct: number }[] {
    const raw: {label:string, count:number, amount:number}[] = this.chartData()?.loanDisbursed || [];
    if (!raw.length) return [];
    const maxAmt = Math.max(...raw.map(r => r.amount), 1);
    return raw.map(r => ({ ...r, barPct: Math.round((r.amount / maxAmt) * 100) }));
  }

  /** A chart point click resolves to the calendar-day range that bucket
   * covers — jump straight to the (already date-filterable) transactions
   * table. No bankId/branchId needed here: /accounting resolves its own
   * scope server-side from the caller's identity (Super Admin sees every
   * bank, Bank Admin is auto-scoped to their own). */
  onChartPointClick(range: { dateFrom: string; dateTo: string }) {
    this.router.navigate(['/accounting'], { queryParams: { tab: 'TRANSACTIONS', ...range } });
  }

  // ── Opening / Closing balance ────────────────────────────────────
  balanceSummary(): { openingBalance: number; closingBalance: number; creditInPeriod: number; debitInPeriod: number; netChange: number } | null {
    return this.chartData()?.balanceSummary || null;
  }

  readonly formatCurrency = formatCurrencyExact;

  // ── Account Type Distribution ───────────────────────────────────────
  accountTypeChartData(): any[] {
    const raw: {type:string, count:number}[] = this.data()?.accountTypeBreakdown || [];
    if (!raw.length) return [];
    const hexes = ['#60a5fa','#a78bfa','#34d399','#fbbf24','#fb7185','#22d3ee'];
    return raw.map((r, i) => ({ key: r.type, label: r.type?.replace(/_/g,' ') || 'Unknown', count: r.count, hex: hexes[i % hexes.length] }));
  }

  onAccountTypeSliceClick(slice: { key?: string }) {
    if (!slice.key) return;
    this.router.navigate(['/accounting'], { queryParams: { tab: 'ACCOUNTS', accountType: slice.key } });
  }

  getBreakdownPct(row: any, _i: number): number {
    const rows = this.breakdownRows();
    if (!rows.length) return 0;
    const max = Math.max(...rows.map((r: any) => r.customers || 0));
    return max ? Math.round((row.customers / max) * 100) : 0;
  }

  kycChartData(): any[] {
    const kyc = this.data()?.kycBreakdown;
    if (!kyc || !Object.keys(kyc).length) return [];
    const cfg: Record<string, any> = {
      VERIFIED:    { label:'Verified',    dot:'bg-emerald-500', hex:'#10b981' },
      PENDING:     { label:'Pending',     dot:'bg-amber-400',   hex:'#f59e0b' },
      REJECTED:    { label:'Rejected',    dot:'bg-red-500',     hex:'#ef4444' },
      NOT_STARTED: { label:'Not Started', dot:'bg-slate-300',   hex:'#cbd5e1' },
    };
    const total = Object.values(kyc).reduce((a:any,b:any)=>a+b,0) as number;
    return Object.entries(kyc)
      .map(([s,c]:any) => ({ key:s, ...(cfg[s]||{label:s,dot:'bg-slate-400',hex:'#94a3b8'}), count:c, pct:total?(c/total)*100:0 }))
      .filter(i => i.count > 0);
  }

  onKycSliceClick(slice: { key?: string }) {
    if (!slice.key) return;
    this.router.navigate(['/customers'], { queryParams: { kycStatus: slice.key } });
  }

  breakdownRows(): any[] { const d=this.data(); if(!d)return[]; return d.bankBreakdown||d.branchBreakdown||[]; }
  getRowColor(i: number): string { return ['#3b82f6','#8b5cf6','#10b981','#f59e0b','#ef4444','#06b6d4'][i%6]; }

  navigateBreakdown(row: any) {
    const d = this.data();
    if (!d) return;
    if (d.scope === 'SUPER_ADMIN') this.router.navigate(['/banks', row.id]);
    else this.router.navigate(['/banks', this.authService.getUserProfile()?.bankId, 'branches', row.id]);
  }

  quickLinks(): any[] {
    const defs = [
      { resource:'banks',       label:'Banks',       icon:'pi-building-columns', route:'/banks',       iconBg:'bg-blue-50 dark:bg-blue-900/20',     iconColor:'text-blue-600'   },
      { resource:'customers',   label:'Customers',   icon:'pi-id-card',          route:'/customers',   iconBg:'bg-violet-50 dark:bg-violet-900/20',  iconColor:'text-violet-600' },
      { resource:'roles',       label:'Roles',       icon:'pi-shield',           route:'/roles',       iconBg:'bg-indigo-50 dark:bg-indigo-900/20',  iconColor:'text-indigo-600' },
      { resource:'geography',   label:'Geography',   icon:'pi-map',              route:'/geography',   iconBg:'bg-teal-50 dark:bg-teal-900/20',      iconColor:'text-teal-600'   },
      { resource:'currencies',  label:'Currencies',  icon:'pi-dollar',           route:'/currencies',  iconBg:'bg-emerald-50 dark:bg-emerald-900/20', iconColor:'text-emerald-600' },
      { resource:'master-data', label:'Master Data', icon:'pi-server',           route:'/master-data', iconBg:'bg-amber-50 dark:bg-amber-900/20',    iconColor:'text-amber-600'  },
    ];
    return defs.filter(d => this.authService.hasPermission(d.resource, 'read'));
  }
}
