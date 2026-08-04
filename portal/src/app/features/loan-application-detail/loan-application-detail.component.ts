import {
  Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime } from 'rxjs/operators';
import { MessageService } from 'primeng/api';
import { TooltipModule } from 'primeng/tooltip';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { AuthService } from '../auth/auth.service';
import { RealtimeService } from '../../core/services/realtime.service';
import { HasPermissionDirective } from '../../shared/directives/has-permission.directive';
import { LoadingSkeletonComponent } from '../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { BackButtonComponent } from '../../shared/components/ui/back-button/back-button.component';
import { LoanDisburseModalComponent } from '../../shared/components/modals/loan-disburse-modal/loan-disburse-modal.component';
import { formatEnumLabel, isDailyLoanFrequency } from '../../shared/utils/format.util';
import { resolveAttachmentUrl } from '../../shared/models/attachment.model';

/**
 * A single loan application's WORKFLOW, end to end: Applied -> Approved/
 * Rejected -> Disbursed, who did what and when. Deliberately does NOT show
 * balance/transactions/repayment — once disbursed, that's all on the
 * resulting account's own detail page (linked from here), the one
 * canonical place for a loan's ledger, same as any deposit account. This is
 * the "what happens next" screen the list at /loans links into — approving,
 * rejecting and disbursing all happen right here rather than needing to
 * bounce out to My Tasks.
 */
@Component({
  selector: 'app-loan-application-detail',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, TranslateModule, TooltipModule, HasPermissionDirective, LoadingSkeletonComponent, BackButtonComponent, LoanDisburseModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
<div class="max-w-[1600px] mx-auto space-y-5 animate-fade-in-up">

  <app-back-button [fallback]="['/loans']"></app-back-button>

  <app-loading-skeleton *ngIf="loading" [lines]="8"></app-loading-skeleton>

  <div *ngIf="!loading && !loan" class="card p-12 text-center">
    <i class="pi pi-exclamation-circle text-3xl text-slate-300 block mb-3"></i>
    <p class="font-bold text-slate-500">{{ 'LOAN_APP_DETAIL.NOT_FOUND' | translate }}</p>
  </div>

  <ng-container *ngIf="!loading && loan">

    <!-- Header -->
    <div class="card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div class="flex items-center gap-4">
        <div class="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-white shrink-0">
          <i class="pi pi-file text-lg"></i>
        </div>
        <div>
          <div class="flex items-center gap-2 flex-wrap">
            <h1 class="text-xl font-bold text-slate-900 dark:text-white font-mono">{{ loan.loanNumber || '—' }}</h1>
            <span class="badge" [class.badge-amber]="loan.status === 'PENDING'"
                  [class.badge-green]="loan.status === 'APPROVED' || loan.status === 'DISBURSED'"
                  [class.badge-gray]="loan.status === 'CLOSED'"
                  [class.badge-red]="loan.status === 'REJECTED'">
              {{ 'DASHBOARD.LOAN_STATUS.' + loan.status | translate }}
            </span>
            <span class="badge badge-blue text-[10px]">{{ loanTypeLabel() }}</span>
            <span *ngIf="isOverdue()" class="badge badge-red text-[10px]">
              <i class="pi pi-exclamation-triangle text-[9px]"></i> {{ 'LOAN_APP_DETAIL.OVERDUE' | translate }}
            </span>
          </div>
          <p class="text-sm text-slate-500 mt-0.5">
            <a [routerLink]="customerLink" [queryParams]="customerLinkQueryParams" class="font-semibold text-primary-600 hover:underline">
              {{ loan.customer?.firstName }} {{ loan.customer?.lastName }}
            </a>
            <span class="text-slate-400"> &middot; {{ loan.customer?.customerNumber }} &middot; {{ loan.bank?.name }} &middot; {{ loan.branch?.name }}</span>
          </p>
        </div>
      </div>
      <div class="text-right shrink-0">
        <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{{ 'LOAN_APP_DETAIL.REQUESTED_AMOUNT' | translate }}</p>
        <p class="text-xl font-black text-slate-900 dark:text-white">₹{{ loan.loanAmount | number:'1.2-2' }}</p>
      </div>
    </div>

    <!-- Loan Against Deposit — which FD/RD secures this loan -->
    <div *ngIf="loan.linkedDeposit" class="card p-5 flex items-center gap-3">
      <i class="pi pi-lock text-amber-500"></i>
      <p class="text-sm text-slate-600 dark:text-slate-400">
        Secured against deposit <span class="font-mono font-bold text-slate-900 dark:text-white">{{ loan.linkedDeposit.accountNumber }}</span>
        (balance ₹{{ loan.linkedDeposit.currentBalance | number:'1.2-2' }}, lien ₹{{ loan.linkedDeposit.lienAmount | number:'1.2-2' }})
      </p>
    </div>

    <!-- Workflow stepper -->
    <div class="card p-5">
      <div class="flex items-center">
        <ng-container *ngFor="let step of steps; let i = index; let last = last">
          <div class="flex flex-col items-center gap-1.5" [class.opacity-40]="!stepReached(step.key)">
            <div class="w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold"
                 [class.bg-emerald-500]="stepReached(step.key) && step.key !== 'REJECTED'"
                 [class.bg-red-500]="step.key === 'REJECTED' && loan.status === 'REJECTED'"
                 [class.text-white]="stepReached(step.key)"
                 [class.bg-slate-100]="!stepReached(step.key)" [class.dark:bg-slate-800]="!stepReached(step.key)"
                 [class.text-slate-400]="!stepReached(step.key)">
              <i class="pi" [class]="step.icon"></i>
            </div>
            <span class="text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">{{ 'LOAN_APP_DETAIL.STEPS.' + step.key | translate }}</span>
          </div>
          <div *ngIf="!last" class="flex-1 h-0.5 mx-2 rounded-full" [class.bg-emerald-500]="stepReached(steps[i+1].key)" [class.bg-slate-100]="!stepReached(steps[i+1].key)" [class.dark:bg-slate-800]="!stepReached(steps[i+1].key)"></div>
        </ng-container>
      </div>
      <p class="text-sm text-slate-500 dark:text-slate-400 mt-4">{{ nextStepMessage() }}</p>
    </div>

    <!-- This page is purely the APPLICATION workflow (Applied -> Approved/
         Rejected -> Disbursed, who did what) — balance, transactions and
         repayment all live on the resulting account's own detail page
         (linked below once disbursed), the one canonical place for a loan's
         ledger, same as any deposit account. -->
    <ng-container>

      <div *ngIf="actionError" class="flex items-start gap-2.5 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-900/20 px-4 py-3">
        <i class="pi pi-exclamation-circle text-red-500 text-sm mt-0.5 shrink-0"></i>
        <p class="text-sm text-red-700 dark:text-red-300 flex-1">{{ actionError }}</p>
      </div>

      <div class="card p-5">
        <p class="text-xs font-bold text-slate-400 uppercase tracking-widest mb-4">{{ 'LOAN_APP_DETAIL.LOAN_DETAILS' | translate }}</p>
        <div class="grid grid-cols-2 md:grid-cols-4 gap-5">
          <div>
            <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">{{ 'MY_TASKS.INTEREST_RATE_LABEL' | translate }}</p>
            <p class="text-sm font-semibold text-slate-800 dark:text-slate-200">{{ loan.interestRate ? (loan.interestRate + '% p.a.') : '—' }}</p>
          </div>
          <div *ngIf="loan.product?.interestAccrualFrequency">
            <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Accrual Frequency</p>
            <p class="text-sm font-semibold text-slate-800 dark:text-slate-200">{{ formatEnumLabel(loan.product.interestAccrualFrequency) }}</p>
          </div>
          <div *ngIf="loan.product?.accrualTimingMode">
            <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1 inline-flex items-center gap-1">
              Interest Posting Timing
              <i class="pi pi-info-circle text-slate-400 text-[10px] cursor-help"
                 pTooltip="Full Period: a period completes exactly N hours/days after disbursement. Calendar Boundary: a period completes at the next midnight/month-start." tooltipPosition="top"></i>
            </p>
            <p class="text-sm font-semibold text-slate-800 dark:text-slate-200">{{ loan.product.accrualTimingMode === 'CALENDAR_BOUNDARY' ? 'Calendar Boundary' : 'Full Period (Rolling)' }}</p>
          </div>
          <div>
            <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">{{ 'MY_TASKS.TENURE_LABEL' | translate }}</p>
            <p class="text-sm font-semibold text-slate-800 dark:text-slate-200">{{ loan.tenureMonths ? ((isDailyLoanTenure ? 'MY_TASKS.TENURE_DAYS' : 'MY_TASKS.TENURE_MONTHS') | translate: { count: loan.tenureMonths }) : '—' }}</p>
          </div>
          <div>
            <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">{{ 'LOAN_APP_DETAIL.EMI' | translate }}</p>
            <p class="text-sm font-semibold text-slate-800 dark:text-slate-200">{{ loan.emiAmount ? ('₹' + (loan.emiAmount | number:'1.2-2')) : '—' }}</p>
          </div>
          <div>
            <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">{{ 'LOAN_APP_DETAIL.APPLIED_ON' | translate }}</p>
            <p class="text-sm font-semibold text-slate-800 dark:text-slate-200">{{ loan.createdAt | date:'dd MMM yyyy, h:mm a' }}</p>
          </div>

          <div class="md:col-span-4 border-t border-slate-100 dark:border-slate-800"></div>

          <div>
            <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">{{ 'LOAN_APP_DETAIL.APPLIED_BY_MAKER' | translate }}</p>
            <p class="text-sm font-semibold text-slate-800 dark:text-slate-200">
              {{ loan.maker ? (loan.maker.firstName + ' ' + loan.maker.lastName) : '—' }}
              <span *ngIf="loan.isFromDirectReport" class="ml-1.5 text-[10px] font-bold text-indigo-500 dark:text-indigo-400">
                <i class="pi pi-user text-[9px]"></i> {{ 'MY_TASKS.YOUR_REPORT' | translate }}
              </span>
            </p>
            <p *ngIf="loan.makerReportsTo" class="text-[11px] text-slate-400 mt-0.5">
              {{ 'LOAN_APP_DETAIL.REPORTS_TO' | translate }} {{ loan.makerReportsTo.firstName }} {{ loan.makerReportsTo.lastName }}
            </p>
          </div>
          <div>
            <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">{{ (loan.status === 'REJECTED' ? 'LOAN_APP_DETAIL.REJECTED_BY' : 'LOAN_APP_DETAIL.APPROVED_BY_CHECKER') | translate }}</p>
            <p class="text-sm font-semibold text-slate-800 dark:text-slate-200">{{ loan.checker ? (loan.checker.firstName + ' ' + loan.checker.lastName) : '—' }}</p>
          </div>
          <div *ngIf="loan.status === 'DISBURSED'">
            <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">{{ 'LOAN_APP_DETAIL.DISBURSED_AMOUNT' | translate }}</p>
            <p class="text-sm font-semibold text-emerald-600">₹{{ loan.disbursedAmount | number:'1.2-2' }}</p>
          </div>
          <div *ngIf="loan.status === 'DISBURSED'">
            <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">{{ 'LOAN_APP_DETAIL.DISBURSED_ON' | translate }}</p>
            <p class="text-sm font-semibold text-slate-800 dark:text-slate-200">{{ loan.disbursedAt | date:'dd MMM yyyy, h:mm a' }}</p>
          </div>
          <div *ngIf="loan.status === 'DISBURSED'">
            <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">{{ 'LOAN_APP_DETAIL.DISBURSED_BY' | translate }}</p>
            <p class="text-sm font-semibold text-slate-800 dark:text-slate-200">{{ loan.disburser ? (loan.disburser.firstName + ' ' + loan.disburser.lastName) : '—' }}</p>
          </div>

          <div class="md:col-span-4" *ngIf="loan.notes">
            <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">{{ 'LOAN_APPLICATION.NOTES' | translate }}</p>
            <p class="text-sm text-slate-600 dark:text-slate-400">{{ loan.notes }}</p>
          </div>
          <div class="md:col-span-4" *ngIf="loan.status === 'REJECTED' && loan.rejectionReason">
            <p class="text-[10px] font-bold text-red-400 uppercase tracking-widest mb-1">{{ 'LOAN_APP_DETAIL.REJECTION_REASON' | translate }}</p>
            <p class="text-sm text-red-600 dark:text-red-400">{{ loan.rejectionReason }}</p>
          </div>
        </div>
      </div>

      <!-- Links out to the real account page for balance/transactions/
           repayment — the one canonical place for a loan's ledger, instead
           of duplicating it here. -->
      <div class="card p-5 flex items-center justify-between gap-4" *ngIf="loan.status === 'DISBURSED' && loan.loanAccountId">
        <div class="flex items-center gap-3">
          <div class="w-10 h-10 rounded-xl bg-gradient-to-br from-primary-500 to-indigo-600 flex items-center justify-center text-white shrink-0">
            <i class="pi pi-wallet text-base"></i>
          </div>
          <div>
            <p class="text-sm font-bold text-slate-900 dark:text-white">{{ 'LOAN_APP_DETAIL.LOAN_ACCOUNT' | translate }}</p>
            <p class="text-xs text-slate-400">Balance, transactions and repayment live on the account page</p>
          </div>
        </div>
        <a [routerLink]="accountLink" [queryParams]="accountLinkQueryParams" class="btn-primary px-4 py-2 text-sm gap-2 shrink-0">
          <i class="pi pi-arrow-right text-xs"></i> View Loan Account
        </a>
      </div>

      <!-- Supporting documents — reviewable by whoever approves/rejects/disburses -->
      <div class="card p-5" *ngIf="loan.documents?.length">
        <p class="text-xs font-bold text-slate-400 uppercase tracking-widest mb-3">{{ 'LOAN_APPLICATION.DOCUMENTS' | translate }}</p>
        <div class="flex flex-wrap gap-2">
          <a *ngFor="let doc of loan.documents" [href]="resolveAttachmentUrl(doc.url)" target="_blank" rel="noopener"
             class="flex items-center gap-2 pl-2 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs">
            <img *ngIf="doc.mimeType.startsWith('image/')" [src]="resolveAttachmentUrl(doc.url)" class="w-6 h-6 rounded object-cover" />
            <i *ngIf="!doc.mimeType.startsWith('image/')" class="pi pi-file-pdf text-red-400"></i>
            <span class="text-slate-700 dark:text-slate-300">{{ doc.filename }}</span>
          </a>
        </div>
      </div>

      <!-- Pending: who can act -->
      <div *ngIf="loan.status === 'PENDING'" class="card p-5">
        <p class="text-xs font-bold text-slate-400 uppercase tracking-widest mb-3">{{ 'LOAN_APP_DETAIL.AWAITING_APPROVAL_FROM' | translate }}</p>
        <div *ngIf="loan.pendingApprovers?.length; else bankAdminEscalation" class="flex flex-wrap gap-2">
          <span *ngFor="let a of loan.pendingApprovers" class="badge badge-blue text-xs">
            {{ a.name }} <span class="opacity-70">({{ 'LOAN_APP_DETAIL.UP_TO' | translate }} ₹{{ a.maxApprovalAmount | number:'1.0-0' }})</span>
          </span>
        </div>
        <ng-template #bankAdminEscalation>
          <p class="text-sm text-slate-500">{{ 'LOAN_APP_DETAIL.ESCALATION_NOTE' | translate: { bank: loan.bank?.name } }}</p>
        </ng-template>
      </div>

      <!-- Actions -->
      <div class="card p-5 flex flex-col sm:flex-row gap-3" *ngIf="loan.status === 'PENDING' || loan.status === 'APPROVED'">

        <ng-container *ngIf="loan.status === 'PENDING'">
          <ng-container *appHasPermission="['loans', 'approve']">
            <button type="button" (click)="approve()" [disabled]="isActing" class="btn-primary px-5 py-2.5 text-sm gap-2">
              <i class="pi pi-check text-xs"></i> {{ 'LOAN_APP_DETAIL.APPROVE_LOAN' | translate }}
            </button>
          </ng-container>
          <ng-container *appHasPermission="['loans', 'reject']">
            <button type="button" (click)="openRejectModal()" [disabled]="isActing" class="btn-secondary px-5 py-2.5 text-sm gap-2">
              <i class="pi pi-times text-xs"></i> {{ 'MY_TASKS.REJECT_BTN' | translate }}
            </button>
          </ng-container>
        </ng-container>

        <ng-container *ngIf="loan.status === 'APPROVED'">
          <ng-container *appHasPermission="['loans', 'disburse']">
            <button type="button" (click)="showDisburseModal = true" [disabled]="isActing" class="btn-primary px-5 py-2.5 text-sm gap-2">
              <i class="pi pi-wallet text-xs"></i> {{ 'LOAN_APP_DETAIL.DISBURSE_LOAN' | translate }}
            </button>
          </ng-container>
        </ng-container>
      </div>

    </ng-container>

  </ng-container>
</div>

<!-- Reject reason modal -->
<div *ngIf="showRejectModal" class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm" (click)="closeRejectModal()">
  <div class="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 w-full max-w-md p-6" (click)="$event.stopPropagation()">
    <h3 class="text-lg font-bold text-slate-900 dark:text-white mb-1">{{ 'MY_TASKS.REJECT_MODAL.TITLE_LOAN' | translate }}</h3>
    <p class="text-sm text-slate-500 dark:text-slate-400 mb-4">{{ 'LOAN_APP_DETAIL.REJECT_MODAL_SUBTITLE' | translate }}</p>
    <div *ngIf="rejectError" class="flex items-start gap-2.5 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-900/20 px-4 py-3 mb-4">
      <i class="pi pi-exclamation-triangle text-red-500 text-sm mt-0.5 shrink-0"></i>
      <p class="text-sm text-red-700 dark:text-red-300 flex-1">{{ rejectError }}</p>
      <button type="button" (click)="rejectError = ''" class="text-red-400 hover:text-red-600 shrink-0">
        <i class="pi pi-times text-xs"></i>
      </button>
    </div>
    <textarea [(ngModel)]="rejectReason" rows="3" [placeholder]="'MY_TASKS.REJECT_MODAL.PLACEHOLDER' | translate"
              class="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60
                     text-sm px-3 py-2.5 outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20
                     text-slate-800 dark:text-slate-100"></textarea>
    <div class="flex gap-3 mt-5">
      <button type="button" (click)="closeRejectModal()" [disabled]="isActing" class="btn-secondary flex-1 py-2.5">{{ 'COMMON.CANCEL' | translate }}</button>
      <button type="button" (click)="confirmReject()" [disabled]="isActing" class="btn-danger flex-1 py-2.5 gap-2">
        <i *ngIf="isActing" class="pi pi-spin pi-spinner text-xs"></i> {{ 'MY_TASKS.REJECT_MODAL.CONFIRM_BTN' | translate }}
      </button>
    </div>
  </div>
</div>

<!-- Disburse modal -->
<app-loan-disburse-modal
  [loanApplicationId]="loanId"
  [(visible)]="showDisburseModal"
  (disbursed)="onLoanDisbursed($event)">
</app-loan-disburse-modal>
  `,
})
export class LoanApplicationDetailComponent implements OnInit, OnDestroy {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private http = inject(HttpClient);
  private authService = inject(AuthService);
  private realtimeService = inject(RealtimeService);
  private msg = inject(MessageService);
  private translate = inject(TranslateService);
  readonly cdr = inject(ChangeDetectorRef);
  readonly formatEnumLabel = formatEnumLabel;
  readonly resolveAttachmentUrl = resolveAttachmentUrl;
  private destroy$ = new Subject<void>();

  loanId = '';
  loan: any = null;

  // A DAILY-accrual product is a short-cycle/daily-collection loan — its
  // tenure is entered and means DAYS, not months (see isDailyLoanFrequency()).
  get isDailyLoanTenure(): boolean {
    return isDailyLoanFrequency(this.loan?.product?.interestAccrualFrequency);
  }
  loading = true;

  isActing = false;
  actionError: string | null = null;

  showRejectModal = false;
  rejectReason = '';
  rejectError = '';

  showDisburseModal = false;

  readonly steps: { key: string; label: string; icon: string }[] = [
    { key: 'PENDING', label: 'Applied', icon: 'pi-file' },
    { key: 'APPROVED', label: 'Approved', icon: 'pi-check' },
    { key: 'DISBURSED', label: 'Disbursed', icon: 'pi-wallet' },
    { key: 'CLOSED', label: 'Closed', icon: 'pi-lock' },
  ];

  // Same branch-scoped-vs-admin route split as accountLink below — without
  // this, a branch-scoped viewer hitting "View Customer Profile" landed on
  // the admin-only /banks/... route, which notBranchScopedGuard rejects
  // outright (redirected to /unauthorized), a real functional break, not
  // just a sidebar-highlight cosmetic issue.
  get customerLink(): string[] {
    const isBranchScoped = !!this.authService.getUserProfile()?.branchId;
    return isBranchScoped
      ? ['/branch/customers', this.loan.customerId]
      : ['/banks', this.loan.bankId, 'branches', this.loan.branchId, 'customers', this.loan.customerId];
  }

  // Where the "View Loan Account" link goes — branch-scoped viewers use the
  // shorter self-service route, everyone else the bank/branch-qualified one
  // (same split accountDetail's own back-link and customer-accounts'
  // openLoanDetail() already use).
  get accountLink(): string[] {
    const isBranchScoped = !!this.authService.getUserProfile()?.branchId;
    return isBranchScoped
      ? ['/branch/accounts', this.loan.loanAccountId]
      : ['/banks', this.loan.bankId, 'branches', this.loan.branchId, 'accounts', this.loan.loanAccountId];
  }

  // Same reasoning as customerLinkQueryParams — without this, landing on the
  // account page resets the sidebar to "Accounts" instead of keeping whatever
  // section (My Tasks, Manage Loans) the reader actually started from.
  get accountLinkQueryParams(): { from: string } {
    if (this.incomingFrom) return { from: this.incomingFrom };
    const isBranchScoped = !!this.authService.getUserProfile()?.branchId;
    return { from: isBranchScoped ? 'branch-loans' : 'loans' };
  }

  // For the admin (non-branch-scoped) case, customerLink above lands on the
  // /banks/... route — without this, the sidebar would jump to "Banks" on
  // click. Carries forward whatever `from` this loan detail page itself was
  // reached with (My Tasks, a Customer's own Loan Facilities tab, etc.) so a
  // multi-hop drill-down keeps showing the section the reader actually
  // started from, rather than resetting at every hop; falls back to Manage
  // Loans (branch- or bank-wide, matching this viewer's own scope) only when
  // reached with no `from` at all.
  get customerLinkQueryParams(): { from: string } {
    if (this.incomingFrom) return { from: this.incomingFrom };
    const isBranchScoped = !!this.authService.getUserProfile()?.branchId;
    return { from: isBranchScoped ? 'branch-loans' : 'loans' };
  }

  private incomingFrom: string | null = null;
  private cameFromMyTasks = false;

  loanTypeLabel(): string {
    return this.loan?.product?.productName || formatEnumLabel(this.loan?.loanType);
  }

  isOverdue(): boolean {
    if (!this.loan || this.loan.status !== 'DISBURSED' || !this.loan.dueDate) return false;
    if (!(Number(this.loan.principalOutstanding) > 0)) return false;
    return new Date(this.loan.dueDate).getTime() < Date.now();
  }

  ngOnInit() {
    this.loanId = this.route.snapshot.params['loanId'];
    this.incomingFrom = this.route.snapshot.queryParams['from'] ?? null;
    this.cameFromMyTasks = this.incomingFrom === 'my-tasks';

    this.load();

    this.realtimeService.onResource(['loans', 'accounting', 'transactions'])
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe(() => this.load());
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  private load() {
    this.loading = true;
    this.http.get<any>(`/maker-checker/${this.loanId}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => { this.loan = r.data ?? r; this.cdr.detectChanges(); },
        error: () => { this.loan = null; this.cdr.detectChanges(); },
      });
  }

  stepReached(stepKey: string): boolean {
    const order = ['PENDING', 'APPROVED', 'DISBURSED', 'CLOSED'];
    if (this.loan.status === 'REJECTED') return stepKey === 'PENDING';
    return order.indexOf(stepKey) <= order.indexOf(this.loan.status);
  }

  nextStepMessage(): string {
    switch (this.loan.status) {
      case 'PENDING': {
        const approver = this.loan.pendingApprovers?.[0];
        return approver
          ? this.translate.instant('LOAN_APP_DETAIL.NEXT_STEP.PENDING_WITH', { name: approver.name })
          : this.translate.instant('LOAN_APP_DETAIL.NEXT_STEP.PENDING_ESCALATED', { bank: this.loan.bank?.name });
      }
      case 'APPROVED': return this.translate.instant('LOAN_APP_DETAIL.NEXT_STEP.APPROVED');
      case 'DISBURSED': return this.translate.instant('LOAN_APP_DETAIL.NEXT_STEP.DISBURSED');
      case 'REJECTED': return this.translate.instant('LOAN_APP_DETAIL.NEXT_STEP.REJECTED');
      case 'CLOSED': return this.translate.instant('LOAN_APP_DETAIL.NEXT_STEP.CLOSED');
      default: return '';
    }
  }

  approve() {
    if (this.isActing) return;
    this.isActing = true;
    this.actionError = null;
    this.http.patch(`/maker-checker/approve/${this.loanId}`, {})
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isActing = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => { this.msg.add({ severity: 'success', summary: this.translate.instant('MY_TASKS.TOASTS.APPROVED'), detail: this.translate.instant('LOAN_APP_DETAIL.TOASTS.APPROVE_SUCCESS') }); this.load(); },
        error: (err) => { this.actionError = err.error?.message || this.translate.instant('LOAN_APP_DETAIL.TOASTS.APPROVE_FAILED'); this.cdr.detectChanges(); },
      });
  }

  openRejectModal() { this.rejectReason = ''; this.rejectError = ''; this.showRejectModal = true; }
  closeRejectModal() { if (!this.isActing) this.showRejectModal = false; }
  confirmReject() {
    const reason = this.rejectReason.trim();
    if (reason.length < 5) { this.rejectError = this.translate.instant('MY_TASKS.REJECT_MODAL.MIN_LENGTH_ERROR'); this.cdr.detectChanges(); return; }
    this.isActing = true;
    this.http.patch(`/maker-checker/reject/${this.loanId}`, { reason })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isActing = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => { this.msg.add({ severity: 'success', summary: this.translate.instant('MY_TASKS.TOASTS.REJECTED'), detail: this.translate.instant('LOAN_APP_DETAIL.TOASTS.REJECT_SUCCESS') }); this.showRejectModal = false; this.load(); },
        error: (err) => { this.rejectError = err.error?.message || this.translate.instant('LOAN_APP_DETAIL.TOASTS.REJECT_FAILED'); this.cdr.detectChanges(); },
      });
  }

  onLoanDisbursed(res: any) {
    this.msg.add({ severity: 'success', summary: this.translate.instant('LOAN_APP_DETAIL.TOASTS.DISBURSED'), detail: this.translate.instant('LOAN_APP_DETAIL.TOASTS.DISBURSE_SUCCESS', { account: res.loanAccountNumber }) });
    this.load();
  }
}
