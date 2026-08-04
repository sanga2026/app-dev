import { Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime } from 'rxjs/operators';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { AuthService } from '../../auth/auth.service';
import { readListFilters, writeListFilters } from '../../../core/utils/list-filter-sync.util';
import { RealtimeService } from '../../../core/services/realtime.service';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { InfiniteScrollDirective } from '../../../shared/directives/infinite-scroll.directive';
import { RecordCountComponent } from '../../../shared/components/ui/record-count/record-count.component';
import { LoadingSkeletonComponent } from '../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { QuickTransactionModalComponent, TxnType } from '../quick-actions/quick-transaction-modal.component';
import { BackButtonComponent } from '../../../shared/components/ui/back-button/back-button.component';
import { LoanSettleModalComponent } from '../../../shared/components/modals/loan-settle-modal/loan-settle-modal.component';
import { LoanRepaymentModalComponent } from '../../../shared/components/modals/loan-repayment-modal/loan-repayment-modal.component';
import { InterestApplyModalComponent } from '../../../shared/components/modals/interest-apply-modal/interest-apply-modal.component';
import { timeUntil } from '../../../shared/utils/format.util';
import { ReportDownloadMenuComponent } from '../../../shared/components/ui/report-download-menu/report-download-menu.component';

const ACCOUNT_STATUSES = [
  { value: 'ACTIVE',           label: 'Active' },
  { value: 'DORMANT',          label: 'Dormant' },
  { value: 'INOPERATIVE',      label: 'Inoperative' },
  { value: 'FROZEN',           label: 'Frozen' },
  { value: 'BLOCKED',          label: 'Blocked' },
  { value: 'CLOSED',           label: 'Closed' },
  { value: 'NPA',              label: 'NPA' },
  { value: 'UNDER_LITIGATION', label: 'Under Litigation' },
];

// Valid, translatable status-change reason codes — stored verbatim in
// account.statusReasonCode. "OTHER" is a UI-only sentinel: picking it swaps
// in a free-text field so an edge case not covered here still has a home,
// without letting every reason devolve into untyped free text.
const STATUS_REASON_CODES = [
  'CUSTOMER_REQUEST', 'COURT_ORDER', 'AML_FLAG', 'KYC_NON_COMPLIANCE',
  'DORMANCY', 'FRAUD_SUSPECTED', 'DECEASED', 'REGULATORY_HOLD',
  'DUPLICATE_ACCOUNT', 'BRANCH_CLOSURE', 'REACTIVATION',
];

// Mirrors the backend's PASSBOOK_ELIGIBLE_ACCOUNT_TYPES (report.util.ts) —
// a passbook only exists for a running deposit/current-type account in real
// banking, never a Fixed Deposit or a loan (those get a Statement instead).
// UI-only gating for menu tidiness; the backend enforces the real guard.
const PASSBOOK_ELIGIBLE_ACCOUNT_TYPES = [
  'SAVINGS', 'SAVINGS_BASIC', 'NRE_SAVINGS', 'NRO_SAVINGS', 'CURRENT', 'RECURRING_DEPOSIT', 'CASH_CREDIT', 'OVERDRAFT',
];

@Component({
  selector: 'app-account-detail',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, HasPermissionDirective, InfiniteScrollDirective, LoadingSkeletonComponent, QuickTransactionModalComponent, BackButtonComponent, LoanSettleModalComponent, LoanRepaymentModalComponent, InterestApplyModalComponent, RecordCountComponent, ReportDownloadMenuComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
<div class="max-w-[1600px] mx-auto space-y-5 animate-fade-in-up">

  <app-back-button [fallback]="backLink" [fallbackQueryParams]="backQueryParams"></app-back-button>

  <app-loading-skeleton *ngIf="loading" [lines]="6"></app-loading-skeleton>

  <div *ngIf="!loading && !account" class="card p-12 text-center">
    <i class="pi pi-exclamation-circle text-3xl text-slate-300 block mb-3"></i>
    <p class="font-bold text-slate-500">Account not found</p>
  </div>

  <ng-container *ngIf="!loading && account">

    <!-- Header -->
    <div class="card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div class="flex items-center gap-4">
        <div class="w-12 h-12 rounded-2xl bg-gradient-to-br from-primary-500 to-indigo-600 flex items-center justify-center text-white shrink-0">
          <i class="pi pi-wallet text-lg"></i>
        </div>
        <div>
          <p class="text-lg font-black font-mono text-slate-900 dark:text-white">{{ account.accountNumber }}</p>
          <p class="text-sm text-slate-400">
            {{ account.customer?.firstName }} {{ account.customer?.lastName }}
            <span class="font-mono">· {{ account.customer?.customerNumber }}</span>
          </p>
        </div>
      </div>
      <div class="flex items-center gap-3">
        <div class="text-right">
          <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{{ account.loanApplicationId ? 'Outstanding Loan Amount' : 'Available Balance' }}</p>
          <p class="text-2xl font-black text-slate-900 dark:text-white">₹{{ (account.loanApplicationId ? account.totalOutstanding : account.availableBalance) | number:'1.2-2' }}</p>
        </div>
        <span class="badge" [class.badge-green]="account.status === 'ACTIVE'" [class.badge-red]="account.status !== 'ACTIVE'">
          {{ account.status }}
        </span>
      </div>
    </div>

    <!-- Loan accounts only — "if paid off in N days, what's owed?" so staff
         reaching this account via the branch's Accounts list (not just
         Manage Loans) can quote and collect an exact closure figure. -->
    <div *ngIf="account.loanApplicationId" class="card p-5">
      <p class="text-xs font-bold text-slate-400 uppercase tracking-widest mb-3">Preview: Pay Off Today</p>
      <div *ngIf="closurePreviewLoading" class="text-sm text-slate-400">Calculating…</div>
      <div *ngIf="!closurePreviewLoading && closurePreview" class="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div>
          <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Principal</p>
          <p class="text-base font-black text-slate-900 dark:text-white">₹{{ closurePreview.principalOutstanding | number:'1.2-2' }}</p>
        </div>
        <div>
          <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Interest</p>
          <p class="text-base font-black text-amber-600 dark:text-amber-400">₹{{ closurePreview.interestOutstanding | number:'1.2-2' }}</p>
        </div>
        <div *ngIf="closurePreview.foreclosureCharge > 0">
          <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Foreclosure Charge</p>
          <p class="text-base font-black text-red-600 dark:text-red-400">₹{{ closurePreview.foreclosureCharge | number:'1.2-2' }}</p>
        </div>
        <div>
          <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Total Payable to Close</p>
          <p class="text-lg font-black text-slate-900 dark:text-white">₹{{ closurePreview.totalPayableToClose | number:'1.2-2' }}</p>
        </div>
      </div>
      <p *ngIf="!closurePreviewLoading && closurePreview?.isOverdue" class="text-[11px] text-red-500 mt-2 flex items-center gap-1.5">
        <i class="pi pi-exclamation-triangle text-[10px]"></i> Past the due date — includes penalty interest.
      </p>
      <p *ngIf="!closurePreviewLoading && closurePreview?.interestOutstanding === 0 && timeUntil(closurePreview?.nextAccrualAt)"
         class="text-[11px] text-slate-400 mt-2 flex items-center gap-1.5">
        <i class="pi pi-clock text-[10px]"></i> No interest due yet — next accrual {{ timeUntil(closurePreview?.nextAccrualAt) }}.
      </p>
    </div>

    <!-- Deposit accounts only — mirrors the loan preview card above, same
         position/prominence. Only rendered when accruedInterest is actually
         present on the response, which the backend only ever attaches for
         genuinely interest-bearing types (SAVINGS/SAVINGS_BASIC/NRE/NRO/
         FIXED_DEPOSIT/RECURRING_DEPOSIT) — a Share/Current account never
         earns interest in real banking either, so correctly shows nothing
         here rather than a misleading ₹0. -->
    <div *ngIf="!account.loanApplicationId && account.accruedInterest != null" class="card p-5">
      <p class="text-xs font-bold text-slate-400 uppercase tracking-widest mb-3">Interest Overview</p>
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div>
          <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Interest Rate</p>
          <p class="text-base font-black text-slate-900 dark:text-white">{{ account.interestRate ? (account.interestRate + '% p.a.') : '—' }}</p>
        </div>
        <div>
          <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Accrued Interest (Live)</p>
          <p class="text-base font-black text-emerald-600 dark:text-emerald-400">₹{{ account.accruedInterest | number:'1.2-2' }}</p>
        </div>
        <div *ngIf="account.product?.interestPayoutFreq">
          <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Payout Frequency</p>
          <p class="text-base font-black text-slate-900 dark:text-white">{{ account.product.interestPayoutFreq }}</p>
        </div>
        <div>
          <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Current Value (incl. Interest)</p>
          <p class="text-lg font-black text-slate-900 dark:text-white">₹{{ account.currentValue | number:'1.2-2' }}</p>
        </div>
      </div>
      <p class="text-[11px] text-slate-400 mt-2 flex items-center gap-1.5">
        <i class="pi pi-info-circle text-[10px]"></i> Not yet credited to the balance — use "Calculate &amp; Apply Interest" below, or wait for the scheduled job.
      </p>
      <p *ngIf="account.accruedInterest === 0 && timeUntil(account.nextAccrualAt)" class="text-[11px] text-slate-400 mt-1 flex items-center gap-1.5">
        <i class="pi pi-clock text-[10px]"></i> No interest due yet — next accrual {{ timeUntil(account.nextAccrualAt) }}.
      </p>
    </div>

    <!-- All account-level actions live in one aligned row now — Settle Loan
         used to sit inside the preview card above, disconnected from Record
         Repayment/Calculate & Apply Interest below it. -->
    <div class="flex flex-wrap items-center gap-2">
      <!-- Deposit accounts: generic Credit/Debit. A loan account never gets
           these — a payment against a loan is always a repayment (interest
           first, then principal), never a generic credit/debit, so it gets
           its own dedicated action below instead. -->
      <ng-container *appHasPermission="['accounting', 'create']">
        <div class="flex gap-2" *ngIf="!account.loanApplicationId && account.status === 'ACTIVE'">
          <button type="button" (click)="quickTxn('CREDIT')"
                  class="btn-primary px-4 py-2 text-sm gap-2 !bg-emerald-600 hover:!bg-emerald-700">
            <i class="pi pi-arrow-up text-xs"></i> Credit
          </button>
          <button type="button" (click)="quickTxn('DEBIT')"
                  class="btn-primary px-4 py-2 text-sm gap-2 !bg-red-600 hover:!bg-red-700">
            <i class="pi pi-arrow-down text-xs"></i> Debit
          </button>
        </div>
      </ng-container>
      <ng-container *appHasPermission="['loans', 'repay']">
        <div class="flex gap-2" *ngIf="account.loanApplicationId && account.status === 'ACTIVE'">
          <button type="button" (click)="showRepaymentModal = true"
                  class="btn-primary px-4 py-2 text-sm gap-2">
            <i class="pi pi-arrow-down text-xs"></i> {{ 'LOAN_APP_DETAIL.RECORD_REPAYMENT' | translate }}
          </button>
          <button type="button" (click)="showSettleModal = true"
                  class="btn-secondary px-4 py-2 text-sm gap-2 !text-red-600 !border-red-200 hover:!bg-red-50">
            <i class="pi pi-wallet text-xs"></i> Settle Loan
          </button>
        </div>
      </ng-container>

      <!-- Manual fallback for whenever no automatic schedule (platform or
           bank tier — see System Jobs) covers this account. Same permission
           tier as Credit/Debit, deliberately, so Branch Staff can use it
           regardless of schedule state — they're the ones handling these
           accounts for customers day to day.
           Gate mirrors what the scheduled job itself actually processes
           (InterestCreditingService.run()), not a blanket ACTIVE check:
           deposits are only ever auto-credited while ACTIVE, but a
           disbursed loan keeps accruing (and the job keeps crediting it)
           regardless of the wrapping account's activity-based status
           (DORMANT/INOPERATIVE etc. just mean "no recent transaction",
           not "loan closed") — so the loan case only depends on there
           being a loan behind this account, not account.status. -->
      <ng-container *appHasPermission="['accounting', 'create']">
        <button *ngIf="account.loanApplicationId ? account.status !== 'CLOSED' : account.status === 'ACTIVE'"
                type="button" (click)="showInterestApplyModal = true"
                class="btn-secondary px-4 py-2 text-sm gap-2 !text-emerald-700 !border-emerald-200 hover:!bg-emerald-50 dark:!text-emerald-400 dark:!border-emerald-800">
          <i class="pi pi-percentage text-xs"></i> Calculate &amp; Apply Interest
        </button>
      </ng-container>

      <!-- Closing/freezing an account needs Branch Manager+ authority — Staff
           can open accounts and transact, but not this (see role seed comments). -->
      <ng-container *appHasPermission="['accounting', 'update']">
        <button type="button" (click)="openStatusDialog()" *ngIf="account.status !== 'CLOSED'"
                class="btn-secondary px-4 py-2 text-sm gap-2">
          <i class="pi pi-shield text-xs"></i> Manage Status
        </button>
        <button type="button" (click)="openRenewDialog()" *ngIf="isMaturedDeposit()"
                class="btn-primary px-4 py-2 text-sm gap-2">
          <i class="pi pi-refresh text-xs"></i> Renew
        </button>
        <!-- Dedicated shortcut for the single most common status change —
             Manage Status still covers FROZEN/BLOCKED/NPA/etc, but closing a
             zero-balance deposit account doesn't need that whole generic
             form, just a direct confirmation (same real banking rule loans'
             Settle Loan follows: cannot close with money still in it). -->
        <button type="button" (click)="openCloseAccountModal()" *ngIf="!account.loanApplicationId && account.status === 'ACTIVE'"
                class="btn-secondary px-4 py-2 text-sm gap-2 !text-red-600 !border-red-200 hover:!bg-red-50">
          <i class="pi pi-lock text-xs"></i> Close Account
        </button>
      </ng-container>

      <!-- Report/print action — kept apart from the operational buttons
           above (pushed to the row's right edge) since it's the one action
           meant to be handed to the customer rather than performed on their
           account. Always visible here (not tucked inside the Transactions
           tab) since printing a passbook/statement is usually the very
           first thing a customer asks for at the counter. -->
      <app-report-download-menu class="ml-auto" [csvUrl]="txnExportUrl" [pdfUrl]="statementUrl"
                                 [passbookEligible]="isPassbookEligible()"
                                 [getParams]="buildExportParams" [filenamePrefix]="account.accountNumber"></app-report-download-menu>
    </div>

    <!-- Tabs -->
    <div class="flex gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl w-fit">
      <button type="button" (click)="setTab('OVERVIEW')"
              class="px-4 py-1.5 rounded-lg text-sm font-semibold transition-all"
              [class.bg-white]="activeTab === 'OVERVIEW'" [class.dark:bg-slate-700]="activeTab === 'OVERVIEW'"
              [class.shadow-sm]="activeTab === 'OVERVIEW'" [class.text-slate-900]="activeTab === 'OVERVIEW'"
              [class.dark:text-white]="activeTab === 'OVERVIEW'" [class.text-slate-500]="activeTab !== 'OVERVIEW'">
        Overview
      </button>
      <button type="button" (click)="setTab('TRANSACTIONS')"
              class="px-4 py-1.5 rounded-lg text-sm font-semibold transition-all"
              [class.bg-white]="activeTab === 'TRANSACTIONS'" [class.dark:bg-slate-700]="activeTab === 'TRANSACTIONS'"
              [class.shadow-sm]="activeTab === 'TRANSACTIONS'" [class.text-slate-900]="activeTab === 'TRANSACTIONS'"
              [class.dark:text-white]="activeTab === 'TRANSACTIONS'" [class.text-slate-500]="activeTab !== 'TRANSACTIONS'">
        Transactions
        <span class="ml-1 text-[10px] font-bold px-1.5 py-0.5 rounded-full"
              [class.bg-primary-100]="activeTab === 'TRANSACTIONS'" [class.text-primary-700]="activeTab === 'TRANSACTIONS'"
              [class.bg-slate-200]="activeTab !== 'TRANSACTIONS'" [class.text-slate-500]="activeTab !== 'TRANSACTIONS'">
          {{ txnTotal }}
        </span>
      </button>
    </div>

    <!-- Overview tab — grouped into labeled sections (rather than one long
         flat grid) so a specific fact is easy to scan for; each section gets
         its own icon + heading, values get semantic color (money-in-hand /
         positive figures in emerald, fees/warnings in amber, overdue/penalty
         in red) instead of every value looking identical. -->
    <div *ngIf="activeTab === 'OVERVIEW'" class="space-y-4">
      <div *ngFor="let group of overviewGroups" class="card overflow-hidden">
        <div class="px-5 py-3.5 bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-700 flex items-center gap-2">
          <i class="pi text-primary-500 text-sm" [class]="group.icon"></i>
          <p class="text-xs font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest">{{ group.title }}</p>
        </div>
        <div class="p-5 grid grid-cols-2 sm:grid-cols-3 gap-5">
          <ng-container *ngFor="let row of group.rows">
            <div *ngIf="row.value !== null && row.value !== undefined && row.value !== ''">
              <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">{{ row.label }}</p>
              <p class="text-sm font-semibold" [class.font-mono]="row.mono"
                 [class.text-emerald-600]="row.color === 'emerald'" [class.dark:text-emerald-400]="row.color === 'emerald'"
                 [class.text-amber-600]="row.color === 'amber'" [class.dark:text-amber-400]="row.color === 'amber'"
                 [class.text-red-600]="row.color === 'red'" [class.dark:text-red-400]="row.color === 'red'"
                 [class.text-slate-800]="!row.color" [class.dark:text-slate-200]="!row.color">
                {{ row.value }}
              </p>
            </div>
          </ng-container>
        </div>
      </div>
    </div>

    <!-- Transactions tab -->
    <div *ngIf="activeTab === 'TRANSACTIONS'">
      <app-loading-skeleton *ngIf="txnLoading && transactions.length === 0" [lines]="5"></app-loading-skeleton>

      <div *ngIf="!txnLoading && transactions.length === 0" class="card p-12 text-center">
        <i class="pi pi-receipt text-3xl text-slate-300 block mb-3"></i>
        <p class="font-bold text-slate-500">No transactions yet</p>
      </div>

      <div *ngIf="transactions.length > 0" class="card overflow-hidden">
        <div class="flex items-center justify-end px-5 py-2 border-b border-slate-100 dark:border-slate-800">
          <app-record-count [loaded]="transactions.length" [total]="txnTotal"></app-record-count>
        </div>
        <table class="w-full data-table">
          <thead>
            <tr>
              <th>Transaction ID</th>
              <th>Date &amp; Time</th>
              <th>Type</th>
              <th>Channel</th>
              <th>Narration</th>
              <th class="text-right">Amount</th>
              <th class="text-right">Balance After</th>
            </tr>
          </thead>
          <tbody>
            <tr *ngFor="let t of transactions">
              <td><span class="font-mono text-xs font-bold text-primary-600 dark:text-primary-400 bg-primary-50 dark:bg-primary-900/30 px-2 py-0.5 rounded-lg">{{ t.transactionNumber || '—' }}</span></td>
              <td class="text-sm text-slate-500">{{ t.createdAt | date:'dd MMM yyyy, h:mm a' }}</td>
              <td>
                <span class="badge text-[10px]" [class.badge-green]="t.type === 'CREDIT'" [class.badge-red]="t.type === 'DEBIT'">
                  <i class="pi" [class.pi-arrow-up]="t.type === 'CREDIT'" [class.pi-arrow-down]="t.type === 'DEBIT'"></i>
                  {{ t.type }}
                </span>
              </td>
              <td class="text-xs text-slate-500">{{ t.channel || 'BRANCH' }}</td>
              <td class="text-sm text-slate-600 dark:text-slate-400">
                {{ t.note || '—' }}
                <span *ngIf="t.reference" class="block text-[10px] text-slate-400 font-mono">Ref: {{ t.reference }}</span>
              </td>
              <td class="text-right font-mono text-sm font-bold" [class.text-emerald-600]="t.type === 'CREDIT'" [class.text-red-600]="t.type === 'DEBIT'">
                {{ t.type === 'CREDIT' ? '+' : '-' }}₹{{ t.amount | number:'1.2-2' }}
              </td>
              <td class="text-right font-mono text-sm text-slate-500">₹{{ t.runningBalanceSnapshot | number:'1.2-2' }}</td>
            </tr>
          </tbody>
        </table>
        <!-- Auto-loads the next page as this sentinel scrolls into view. -->
        <div *ngIf="transactions.length < txnTotal" appInfiniteScroll [scrollDisabled]="txnLoading" (scrolled)="loadTransactions(true)"
             class="flex justify-center items-center gap-2 px-5 py-4 border-t border-slate-100 dark:border-slate-800 min-h-[52px]">
          <ng-container *ngIf="txnLoading">
            <i class="pi pi-spin pi-spinner text-slate-400 text-sm"></i>
            <span class="text-xs text-slate-400">{{ 'COMMON.MISC.LOADING' | translate }}</span>
          </ng-container>
        </div>
      </div>
    </div>

  </ng-container>
</div>

<app-quick-transaction-modal
  [(visible)]="showTxnModal"
  [txnType]="activeTxnType"
  [bankId]="bankId"
  [branchId]="branchId"
  [presetAccount]="account"
  (transactionPosted)="onTransactionPosted()">
</app-quick-transaction-modal>

<app-loan-settle-modal
  *ngIf="account?.loanApplicationId"
  [(visible)]="showSettleModal"
  [loanApplicationId]="account.loanApplicationId"
  (settled)="onLoanSettled($event)">
</app-loan-settle-modal>

<app-loan-repayment-modal
  *ngIf="account?.loanApplicationId"
  [(visible)]="showRepaymentModal"
  [loanApplicationId]="account.loanApplicationId"
  (repaid)="onLoanRepaid()">
</app-loan-repayment-modal>

<app-interest-apply-modal
  *ngIf="account"
  [(visible)]="showInterestApplyModal"
  [bankId]="bankId" [branchId]="branchId" [customerId]="account.customerId" [accountId]="accountId"
  [account]="account"
  (applied)="onInterestApplied()">
</app-interest-apply-modal>

<!-- ── STATUS DIALOG ── close/freeze/block/reactivate ─────────────────── -->
<div *ngIf="showStatusDialog" class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
     (click)="showStatusDialog = false">
  <div class="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 w-full max-w-md p-6 space-y-4"
       (click)="$event.stopPropagation()">
    <div>
      <h3 class="text-base font-bold text-slate-900 dark:text-white">{{ 'ACCOUNT_DETAIL.STATUS_MODAL.TITLE' | translate }}</h3>
      <p class="text-sm text-slate-500 mt-0.5">{{ 'ACCOUNT_DETAIL.STATUS_MODAL.ACCOUNT_LABEL' | translate }}: <span class="font-mono font-bold">{{ account?.accountNumber }}</span></p>
    </div>

    <!-- Pinned right under the title — same position as every other modal's error banner. -->
    <div *ngIf="statusError" class="flex items-start gap-2.5 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-900/20 px-4 py-3">
      <i class="pi pi-exclamation-circle text-red-500 text-sm mt-0.5 shrink-0"></i>
      <p class="text-sm text-red-700 dark:text-red-300 flex-1">{{ statusError }}</p>
      <button type="button" (click)="statusError = null" class="text-red-400 hover:text-red-600 shrink-0">
        <i class="pi pi-times text-xs"></i>
      </button>
    </div>

    <div class="form-group">
      <label>{{ 'ACCOUNT_DETAIL.STATUS_MODAL.NEW_STATUS_LABEL' | translate }} <span class="text-red-500">*</span></label>
      <select [(ngModel)]="newStatus" [ngModelOptions]="{standalone:true}">
        <option *ngFor="let s of accountStatuses" [value]="s.value">{{ s.label }}</option>
      </select>
    </div>

    <div class="form-group">
      <label>{{ 'ACCOUNT_DETAIL.STATUS_MODAL.REASON_LABEL' | translate }}
        <span class="text-slate-400 font-normal text-[10px] ml-1">{{ 'ACCOUNT_DETAIL.STATUS_MODAL.REASON_OPTIONAL' | translate }}</span>
      </label>
      <select [(ngModel)]="reasonOption" (ngModelChange)="onReasonChange($event)" [ngModelOptions]="{standalone:true}">
        <option value="">{{ 'ACCOUNT_DETAIL.STATUS_MODAL.REASON_SELECT_PLACEHOLDER' | translate }}</option>
        <option *ngFor="let code of statusReasonCodes" [value]="code">{{ 'ACCOUNT_DETAIL.STATUS_MODAL.REASONS.' + code | translate }}</option>
        <option value="OTHER">{{ 'ACCOUNT_DETAIL.STATUS_MODAL.REASON_OTHER_OPTION' | translate }}</option>
      </select>
    </div>

    <div class="form-group" *ngIf="reasonOption === 'OTHER'">
      <label>{{ 'ACCOUNT_DETAIL.STATUS_MODAL.REASON_OTHER_LABEL' | translate }}
        <span class="text-slate-400 font-normal text-[10px] ml-1">{{ 'ACCOUNT_DETAIL.STATUS_MODAL.REASON_OPTIONAL' | translate }}</span>
      </label>
      <input type="text" [(ngModel)]="statusReason" [ngModelOptions]="{standalone:true}"
             [placeholder]="'ACCOUNT_DETAIL.STATUS_MODAL.REASON_OTHER_PLACEHOLDER' | translate" maxlength="30" autofocus />
    </div>

    <div *ngIf="newStatus === 'FROZEN' || newStatus === 'BLOCKED'" class="form-group">
      <label>{{ 'ACCOUNT_DETAIL.STATUS_MODAL.AUTHORITY_LABEL' | translate }}
        <span class="text-slate-400 font-normal text-[10px] ml-1">{{ 'ACCOUNT_DETAIL.STATUS_MODAL.REASON_OPTIONAL' | translate }}</span>
      </label>
      <input type="text" [(ngModel)]="freezeRef" [ngModelOptions]="{standalone:true}"
             [placeholder]="'ACCOUNT_DETAIL.STATUS_MODAL.AUTHORITY_PLACEHOLDER' | translate" maxlength="100" />
    </div>

    <!-- Proactive guidance — the backend enforces this too, but telling the
         teller up front (before they submit) is friendlier than a bounce-back. -->
    <div *ngIf="newStatus === 'CLOSED' && account?.availableBalance > 0"
         class="flex items-start gap-2.5 rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-900/20 px-4 py-3">
      <i class="pi pi-exclamation-triangle text-amber-500 text-sm mt-0.5 shrink-0"></i>
      <p class="text-sm text-amber-700 dark:text-amber-300">
        {{ 'ACCOUNT_DETAIL.STATUS_MODAL.BALANCE_WARNING' | translate:{ balance: (account?.availableBalance | number:'1.2-2') } }}
      </p>
    </div>

    <div class="flex gap-3 pt-2">
      <button type="button" (click)="showStatusDialog = false" class="btn-secondary flex-1 py-2.5 text-sm">{{ 'ACCOUNT_DETAIL.STATUS_MODAL.CANCEL_BTN' | translate }}</button>
      <button type="button" (click)="submitStatus()" [disabled]="statusSaving"
              class="btn-primary flex-1 py-2.5 text-sm gap-2">
        <i *ngIf="statusSaving" class="pi pi-spin pi-spinner text-xs"></i>
        {{ (statusSaving ? 'ACCOUNT_DETAIL.STATUS_MODAL.SAVING_BTN' : 'ACCOUNT_DETAIL.STATUS_MODAL.UPDATE_BTN') | translate }}
      </button>
    </div>
  </div>
</div>

<!-- ── RENEW DEPOSIT DIALOG ── -->
<div *ngIf="showRenewDialog" class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
     (click)="showRenewDialog = false">
  <div class="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 w-full max-w-md p-6 space-y-4"
       (click)="$event.stopPropagation()">
    <div>
      <h3 class="text-base font-bold text-slate-900 dark:text-white">Renew Deposit</h3>
      <p class="text-sm text-slate-500 mt-0.5">
        Any accrued interest (₹{{ account?.accruedInterest ?? 0 | number:'1.2-2' }}) will be credited into the balance first, then the new term begins the day after the original maturity date ({{ account?.maturityDate | date:'mediumDate' }}) — not today, so a late renewal never costs the customer any interest.
      </p>
    </div>

    <div *ngIf="renewError" class="flex items-start gap-2.5 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-900/20 px-4 py-3">
      <i class="pi pi-exclamation-circle text-red-500 text-sm mt-0.5 shrink-0"></i>
      <p class="text-sm text-red-700 dark:text-red-300 flex-1">{{ renewError }}</p>
    </div>

    <div class="grid grid-cols-2 gap-3">
      <div class="form-group">
        <label>Increase over current rate (%)</label>
        <input type="number" [(ngModel)]="renewRateIncrease" [ngModelOptions]="{standalone:true}"
               (ngModelChange)="applyRenewRateIncrease()" min="0" max="10" placeholder="0 = keep same rate" />
      </div>
      <div class="form-group">
        <label>New Interest Rate (% p.a.) <span class="text-red-500">*</span></label>
        <input type="number" [(ngModel)]="renewInterestRate" [ngModelOptions]="{standalone:true}" min="0" max="100" />
      </div>
    </div>
    <p class="text-xs text-slate-400 -mt-2">Current rate: {{ account?.interestRate ?? 0 }}% p.a. — enter an increase above or edit the new rate directly; leaving both unchanged keeps the same rate.</p>

    <div class="form-group">
      <label>New Tenure (Months) <span class="text-red-500">*</span></label>
      <input type="number" [(ngModel)]="renewTenureMonths" [ngModelOptions]="{standalone:true}" min="1" max="600" />
    </div>

    <div class="flex gap-3 pt-2">
      <button type="button" (click)="showRenewDialog = false" class="btn-secondary flex-1 py-2.5 text-sm">Cancel</button>
      <button type="button" (click)="submitRenew()" [disabled]="renewSaving" class="btn-primary flex-1 py-2.5 text-sm gap-2">
        <i *ngIf="renewSaving" class="pi pi-spin pi-spinner text-xs"></i>
        {{ renewSaving ? 'Renewing…' : 'Confirm Renewal' }}
      </button>
    </div>
  </div>
</div>

<!-- ── CLOSE ACCOUNT CONFIRMATION ──────────────────────────────────────
     Real banking rule (enforced server-side too, in updateStatus()): a
     deposit account can only be closed once its balance is genuinely
     zero — never with money still in it. Proactively blocking the Confirm
     button here saves a guaranteed-fail round trip for the common case,
     but the API's own message is still what's shown if a race (a
     transaction posted elsewhere between opening this modal and
     confirming) makes it fail anyway. -->
<div *ngIf="showCloseAccountModal" class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
     (click)="showCloseAccountModal = false">
  <div class="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 w-full max-w-md p-6 space-y-4"
       (click)="$event.stopPropagation()">
    <div class="flex items-center gap-3">
      <div class="w-10 h-10 rounded-xl bg-gradient-to-br from-red-500 to-rose-600 flex items-center justify-center text-white shrink-0">
        <i class="pi pi-lock"></i>
      </div>
      <div>
        <h3 class="text-base font-bold text-slate-900 dark:text-white">Close Account</h3>
        <p class="text-sm text-slate-500 mt-0.5 font-mono">{{ account?.accountNumber }}</p>
      </div>
    </div>

    <div *ngIf="closeAccountError" class="flex items-start gap-2.5 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-900/20 px-4 py-3">
      <i class="pi pi-exclamation-circle text-red-500 text-sm mt-0.5 shrink-0"></i>
      <p class="text-sm text-red-700 dark:text-red-300 flex-1">{{ closeAccountError }}</p>
      <button type="button" (click)="closeAccountError = null" class="text-red-400 hover:text-red-600 shrink-0">
        <i class="pi pi-times text-xs"></i>
      </button>
    </div>

    <div *ngIf="account?.availableBalance > 0" class="flex items-start gap-2.5 rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-900/20 px-4 py-3">
      <i class="pi pi-exclamation-triangle text-amber-500 text-sm mt-0.5 shrink-0"></i>
      <p class="text-sm text-amber-700 dark:text-amber-300">
        This account still has an available balance of ₹{{ account?.availableBalance | number:'1.2-2' }}. Debit or transfer it out first — an account can only be closed at ₹0.
      </p>
    </div>
    <p *ngIf="account?.availableBalance === 0" class="text-sm text-slate-500">
      This permanently closes the account — it cannot be reopened afterwards.
    </p>

    <div class="flex gap-3 pt-2">
      <button type="button" (click)="showCloseAccountModal = false" class="btn-secondary flex-1 py-2.5 text-sm">Cancel</button>
      <button type="button" (click)="confirmCloseAccount()" [disabled]="closeAccountSaving || account?.availableBalance > 0"
              class="btn-primary flex-1 py-2.5 text-sm gap-2 !bg-red-600 hover:!bg-red-700">
        <i *ngIf="closeAccountSaving" class="pi pi-spin pi-spinner text-xs"></i>
        {{ closeAccountSaving ? 'Closing…' : 'Close Account' }}
      </button>
    </div>
  </div>
</div>
  `,
})
export class AccountDetailComponent implements OnInit, OnDestroy {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private authService = inject(AuthService);
  private http = inject(HttpClient);
  private realtimeService = inject(RealtimeService);
  private translate = inject(TranslateService);
  readonly cdr = inject(ChangeDetectorRef);
  private destroy$ = new Subject<void>();
  readonly timeUntil = timeUntil;

  /** 'ROLLING_24H' / 'CALENDAR_BOUNDARY' -> the same human labels used on
   * the account product form — see accrual-period.util.ts (backend) for
   * the full rationale of what these mean. */
  accrualTimingModeLabel(mode: string | null | undefined): string | null {
    if (mode === 'CALENDAR_BOUNDARY') return 'Calendar Boundary';
    if (mode === 'ROLLING_24H') return 'Full Period (Rolling)';
    return null;
  }

  bankId = ''; branchId = ''; accountId = '';
  /** Set only when reached from a customer's own Accounts tab — drives the Back link. */
  customerId: string | null = null;
  viewerIsBranchScoped = false;
  account: any = null;
  loading = true;
  activeTab: 'OVERVIEW' | 'TRANSACTIONS' = 'OVERVIEW';

  transactions: any[] = [];
  txnTotal = 0;
  txnOffset = 0;
  readonly txnLimit = 20;
  txnLoading = false;

  showTxnModal = false;
  activeTxnType: TxnType = 'CREDIT';

  readonly accountStatuses = ACCOUNT_STATUSES;
  readonly statusReasonCodes = STATUS_REASON_CODES;
  showStatusDialog = false;
  newStatus    = 'ACTIVE';
  /** Drives the dropdown; 'OTHER' reveals the free-text field below it. */
  reasonOption = '';
  statusReason = '';
  freezeRef    = '';
  statusSaving = false;
  statusError: string | null = null;

  showRenewDialog = false;
  renewInterestRate: number | null = null;
  renewTenureMonths: number | null = null;
  /** Optional convenience delta added on top of the account's current rate —
   * lets branch staff either keep the same rate (leave at 0) or bump it,
   * without doing the addition by hand. Purely a UI helper: submitRenew()
   * always sends the final renewInterestRate value, which staff can still
   * edit directly regardless of this field. */
  renewRateIncrease: number | null = null;
  renewSaving = false;
  renewError: string | null = null;

  showCloseAccountModal = false;
  closeAccountSaving = false;
  closeAccountError: string | null = null;

  openCloseAccountModal() {
    this.closeAccountError = null;
    this.showCloseAccountModal = true;
  }

  /** Same endpoint Manage Status uses (status: CLOSED) — the backend is the
   * real authority on the zero-balance rule; this modal's own balance check
   * is just a proactive UI shortcut, not a substitute for it. */
  confirmCloseAccount() {
    if (this.closeAccountSaving || Number(this.account?.availableBalance) > 0) return;
    this.closeAccountSaving = true;
    this.closeAccountError = null;
    this.http.patch(
      `/banks/${this.bankId}/branches/${this.branchId}/customers/${this.account.customerId}/accounts/${this.accountId}/status`,
      { status: 'CLOSED' },
    ).pipe(takeUntil(this.destroy$), finalize(() => { this.closeAccountSaving = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.showCloseAccountModal = false;
          this.load();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.closeAccountError = m || 'Could not close this account.';
          this.cdr.detectChanges();
        },
      });
  }

  onReasonChange(value: string) {
    this.statusReason = value === 'OTHER' ? '' : value;
  }

  setTab(tab: 'OVERVIEW' | 'TRANSACTIONS') {
    this.activeTab = tab;
    writeListFilters(this.router, this.route, { tab });
  }

  ngOnInit() {
    const viewerProfile = this.authService.getUserProfile();
    this.viewerIsBranchScoped = !!viewerProfile?.branchId;

    // Same layered resolution CustomerDetailComponent uses: an admin-path
    // route segment wins, then a query param (how we get here from a
    // customer's own Accounts tab), then the viewer's own bank/branch as a
    // safe default for the branch-scoped self-service route (which has
    // neither — /branch/accounts/:accountId — since a branch-scoped viewer
    // only ever has one bank/branch to begin with).
    const params = this.route.snapshot.params;
    const queryParams = this.route.snapshot.queryParams;
    this.bankId    = params['bankId']    || queryParams['bankId']    || viewerProfile?.bankId   || '';
    this.branchId  = params['branchId']  || queryParams['branchId']  || viewerProfile?.branchId || '';
    this.accountId = params['accountId'] || '';
    this.customerId = queryParams['customerId'] || null;

    // Restores whichever tab was open before navigating away (e.g. into a
    // linked loan/transaction detail page and back via Location.back()) —
    // same URL-query-param persistence pattern list pages use for filters.
    const savedTab = readListFilters(this.route)['tab'];
    if (savedTab === 'TRANSACTIONS' || savedTab === 'OVERVIEW') this.activeTab = savedTab;

    this.load();
    this.loadTransactions();

    // Live: a transaction posted elsewhere (e.g. this same account, credited
    // from the branch-wide Accounts list in another tab) refreshes both the
    // balance and the transaction list without a manual reload.
    this.realtimeService.onResource(['accounts', 'transactions'])
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe((event) => {
        if (event.entityId === this.accountId || !event.entityId) {
          this.load();
          this.loadTransactions();
        }
      });
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  load() {
    this.loading = true;
    this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}/accounts/${this.accountId}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          this.account = r.data ?? r;
          if (this.account?.loanApplicationId) this.loadClosurePreview();
          this.cdr.detectChanges();
        },
        error: () => { this.account = null; this.cdr.detectChanges(); },
      });
  }

  closurePreview: any = null;
  closurePreviewLoading = false;
  showSettleModal = false;
  showRepaymentModal = false;
  showInterestApplyModal = false;

  /** Always today's figures — the backend defaults `days` to 0 when omitted. */
  loadClosurePreview() {
    this.closurePreviewLoading = true;
    this.http.get<any>(`/maker-checker/${this.account.loanApplicationId}/closure-preview`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.closurePreviewLoading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => { this.closurePreview = r.data ?? r; },
        error: () => { this.closurePreview = null; },
      });
  }

  /** Loan settled via the modal — reload the account (status/balance/
   * closure-preview) AND the transaction list, live, no page refresh needed —
   * a settlement (full payoff, interest-only, or principal-only) always
   * posts a real repayment transaction. */
  onLoanSettled(_result: any) {
    this.load();
    this.loadTransactions();
  }

  /** Repayment recorded — reload the account (balance/principal outstanding)
   * and the transaction list so the new entry shows up immediately. */
  onLoanRepaid() {
    this.load();
    this.loadTransactions();
  }

  /** Manual interest apply — reload the account (new balance/interest
   * outstanding) and, for a deposit, the transaction list (the new CREDIT
   * entry). Loan accrual posts no transaction, same as the scheduled job. */
  onInterestApplied() {
    this.load();
    if (!this.account?.loanApplicationId) this.loadTransactions();
  }

  get txnExportUrl(): string {
    return `/banks/${this.bankId}/branches/${this.branchId}/accounts/${this.accountId}/transactions/export`;
  }
  get statementUrl(): string {
    return `/banks/${this.bankId}/branches/${this.branchId}/accounts/${this.accountId}/statement`;
  }
  buildExportParams = (): HttpParams => new HttpParams();
  isPassbookEligible(): boolean {
    return PASSBOOK_ELIGIBLE_ACCOUNT_TYPES.includes(this.account?.accountType);
  }

  loadTransactions(loadMore = false) {
    this.txnLoading = true;
    const offset = loadMore ? this.txnOffset : 0;
    const params = new HttpParams().set('limit', this.txnLimit).set('offset', offset);
    this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}/accounts/${this.accountId}/transactions`, { params })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.txnLoading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          const data = r.data ?? r ?? [];
          this.transactions = loadMore ? [...this.transactions, ...data] : data;
          this.txnTotal  = r.total ?? this.transactions.length;
          this.txnOffset = this.transactions.length;
          this.cdr.detectChanges();
        },
      });
  }

  /** Reached from a customer's own Accounts tab? Go back to THAT customer,
   *  landing directly on their Accounts tab — not the generic branch list. */
  get backLink(): string[] {
    if (this.customerId) {
      return this.viewerIsBranchScoped
        ? ['/branch/customers', this.customerId]
        : ['/banks', this.bankId, 'branches', this.branchId, 'customers', this.customerId];
    }
    return this.viewerIsBranchScoped
      ? ['/branch/accounts']
      : ['/banks', this.bankId, 'branches', this.branchId];
  }
  get backQueryParams() { return this.customerId ? { tab: 'accounts' } : {}; }

  get overviewGroups(): { title: string; icon: string; rows: { label: string; value: any; mono: boolean; color?: 'emerald' | 'amber' | 'red' }[] }[] {
    const a = this.account;
    if (!a) return [];
    const isLoan = !!a.loanApplicationId;
    const dateStr = (d: any) => d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : null;

    const groups = [
      {
        title: 'Product & Type', icon: 'pi-th-large',
        rows: [
          { label: 'Account Type', value: a.accountType, mono: false },
          { label: 'Sub-type', value: a.accountSubtype, mono: false },
          { label: 'Opened Under Product', value: a.product?.productName ?? null, mono: false },
          { label: 'Currency', value: a.currency, mono: false },
          { label: 'Interest Rate', value: a.interestRate ? a.interestRate + '% p.a.' : null, mono: false },
          { label: 'Interest Payout Frequency', value: !isLoan ? (a.product?.interestPayoutFreq ?? null) : null, mono: false },
          { label: 'Compounding Frequency', value: !isLoan ? (a.product?.compoundingFreq ?? null) : null, mono: false },
          { label: 'Interest Accrual Frequency', value: isLoan ? (a.interestAccrualFrequency ?? null) : null, mono: false },
          { label: 'Interest Posting Timing', value: this.accrualTimingModeLabel(a.accrualTimingMode), mono: false },
        ],
      },
      // A loan account's "balance" is debt, not spendable money — Current/
      // Available Balance are deposit-account concepts that don't apply.
      // Principal Outstanding (raw ledger, static until a repayment posts)
      // is the real loan number here (the live, interest-inclusive figure
      // is already shown in the header).
      isLoan ? {
        title: 'Loan Amounts', icon: 'pi-wallet',
        rows: [
          { label: 'Principal Outstanding', value: '₹' + (a.principalOutstanding ?? 0), mono: true },
          { label: 'Processing Fee Charged', value: a.processingFeeCharged ? '₹' + a.processingFeeCharged : '₹0 (none configured)', mono: true, color: a.processingFeeCharged ? 'amber' as const : undefined },
          { label: 'Share Account Credit Given', value: a.shareCreditAmount ? '₹' + a.shareCreditAmount : (a.shareCreditAmount != null ? '₹0 (none configured)' : null), mono: true, color: a.shareCreditAmount ? 'emerald' as const : undefined },
        ],
      } : {
        title: 'Balances', icon: 'pi-wallet',
        rows: [
          { label: 'Current Balance', value: '₹' + (a.currentBalance ?? 0), mono: true, color: 'emerald' as const },
          { label: 'Available Balance', value: '₹' + (a.availableBalance ?? 0), mono: true, color: 'emerald' as const },
          { label: 'Lien Amount', value: a.lienAmount ? '₹' + a.lienAmount : null, mono: true, color: a.lienAmount ? 'amber' as const : undefined },
          { label: 'Minimum Balance', value: a.minimumBalance ? '₹' + a.minimumBalance : null, mono: true },
          { label: 'Accrued Interest (live, not yet credited)', value: a.accruedInterest ? '₹' + a.accruedInterest : null, mono: true, color: a.accruedInterest ? 'emerald' as const : undefined },
          { label: 'Current Value (incl. accrued interest)', value: a.currentValue ? '₹' + a.currentValue : null, mono: true },
        ],
      },
      // Penalty only ever applies once the due date passes — shown as a
      // configured rate regardless of frequency (a Daily-accrual loan is
      // just as capable of going overdue as any other frequency).
      isLoan ? {
        title: 'Due Date & Penalty', icon: 'pi-calendar',
        rows: [
          { label: 'Due Date', value: a.dueDate ? dateStr(a.dueDate) + (a.isOverdue ? ' — OVERDUE' : '') : null, mono: false, color: a.isOverdue ? 'red' as const : undefined },
          { label: 'Penal Interest Rate (if overdue)', value: a.penalInterestRate ? '+' + a.penalInterestRate + '% p.a.' : 'None configured', mono: false, color: a.penalInterestRate ? 'red' as const : undefined },
          { label: 'Foreclosure Charge', value: a.foreclosureChargePercent ? a.foreclosureChargePercent + '% of principal' : 'None configured', mono: false },
        ],
      } : null,
      !isLoan ? {
        title: 'Maturity', icon: 'pi-calendar',
        rows: [
          { label: 'Maturity Date', value: dateStr(a.maturityDate), mono: false },
        ],
      } : null,
      !isLoan ? {
        title: 'Transaction Limits', icon: 'pi-sliders-h',
        rows: [
          { label: 'Daily Withdrawal Limit', value: a.dailyWithdrawalLimit ? '₹' + a.dailyWithdrawalLimit : null, mono: true },
          { label: 'ATM Daily Limit', value: a.atmDailyLimit ? '₹' + a.atmDailyLimit : null, mono: true },
          { label: 'Online Txn Limit', value: a.onlineTxnDailyLimit ? '₹' + a.onlineTxnDailyLimit : null, mono: true },
        ],
      } : null,
      {
        title: 'Account Identity', icon: 'pi-id-card',
        rows: [
          { label: 'IFSC Code', value: a.ifscCode, mono: true },
          { label: 'MICR Code', value: a.micrCode, mono: true },
          { label: 'Opened On', value: dateStr(a.openedAt), mono: false },
        ],
      },
      {
        title: 'Risk & Compliance', icon: 'pi-shield',
        rows: [
          { label: 'Risk Category', value: a.riskCategory, mono: false },
          { label: 'Nominee', value: a.nomineeName ? `${a.nomineeName} (${a.nomineeRelationship || 'Relationship not set'})` : 'Not registered', mono: false },
        ],
      },
      {
        title: 'Status History', icon: 'pi-history',
        rows: [
          { label: this.translate.instant('ACCOUNT_DETAIL.OVERVIEW.STATUS_REASON'), value: this.reasonLabel(a.statusReasonCode), mono: false },
          { label: this.translate.instant('ACCOUNT_DETAIL.OVERVIEW.AUTHORITY_REFERENCE'), value: a.freezeReference, mono: false },
          { label: this.translate.instant('ACCOUNT_DETAIL.OVERVIEW.CLOSED_ON'), value: dateStr(a.closedAt), mono: false },
        ],
      },
    ];

    // Drop groups where every row is empty (e.g. Status History on an
    // account that's never been touched) so no dead/blank section shows.
    return groups.filter((g): g is NonNullable<typeof g> => !!g && g.rows.some(r => r.value !== null && r.value !== undefined && r.value !== ''));
  }

  /** Known codes get their translated label; anything else (a free-text
   *  "Other" reason someone typed in) is shown exactly as stored. */
  reasonLabel(code: string | null | undefined): string | null {
    if (!code) return null;
    if (!STATUS_REASON_CODES.includes(code)) return code;
    return this.translate.instant('ACCOUNT_DETAIL.STATUS_MODAL.REASONS.' + code);
  }

  quickTxn(type: TxnType) {
    this.activeTxnType = type;
    this.showTxnModal  = true;
  }

  onTransactionPosted() {
    this.load();
    this.loadTransactions();
  }

  openStatusDialog() {
    this.newStatus    = this.account?.status ?? 'ACTIVE';
    this.reasonOption = '';
    this.statusReason = '';
    this.freezeRef    = '';
    this.statusError  = null;
    this.showStatusDialog = true;
  }

  submitStatus() {
    this.statusSaving = true;
    this.statusError  = null;
    const payload = {
      status: this.newStatus,
      statusReasonCode: this.statusReason || null,
      freezeReference:  this.freezeRef    || null,
    };
    this.http.patch(
      `/banks/${this.bankId}/branches/${this.branchId}/customers/${this.account.customerId}/accounts/${this.accountId}/status`,
      payload,
    ).pipe(takeUntil(this.destroy$), finalize(() => { this.statusSaving = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.showStatusDialog = false;
          this.load();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.statusError = m || 'Could not update status.';
          this.cdr.detectChanges();
        },
      });
  }

  isMaturedDeposit(): boolean {
    const a = this.account;
    if (!a || (a.accountType !== 'FIXED_DEPOSIT' && a.accountType !== 'RECURRING_DEPOSIT')) return false;
    if (a.status !== 'ACTIVE' || !a.maturityDate) return false;
    return new Date(a.maturityDate).getTime() <= Date.now();
  }

  openRenewDialog() {
    this.renewInterestRate = this.account?.interestRate ?? null;
    this.renewTenureMonths = this.account?.tenureMonths ?? null;
    this.renewRateIncrease = null;
    this.renewError = null;
    this.showRenewDialog = true;
  }

  /** Recomputes renewInterestRate from the account's current rate + the
   * entered delta — keeping the same rate is just leaving this at 0/blank. */
  applyRenewRateIncrease() {
    const current = Number(this.account?.interestRate ?? 0);
    const delta = Number(this.renewRateIncrease ?? 0);
    this.renewInterestRate = Number((current + delta).toFixed(4));
  }

  submitRenew() {
    this.renewSaving = true;
    this.renewError  = null;
    const payload = { newInterestRate: this.renewInterestRate, newTenureMonths: this.renewTenureMonths };
    this.http.patch(
      `/banks/${this.bankId}/branches/${this.branchId}/customers/${this.account.customerId}/accounts/${this.accountId}/renew`,
      payload,
    ).pipe(takeUntil(this.destroy$), finalize(() => { this.renewSaving = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.showRenewDialog = false;
          this.load();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.renewError = m || 'Could not renew this account.';
          this.cdr.detectChanges();
        },
      });
  }
}
