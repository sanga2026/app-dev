import {
  Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Subject, forkJoin, of } from 'rxjs';
import { takeUntil, finalize, debounceTime, distinctUntilChanged, catchError } from 'rxjs/operators';
import { MessageService } from 'primeng/api';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { AuthService } from '../auth/auth.service';
import { RealtimeService } from '../../core/services/realtime.service';
import { HasPermissionDirective } from '../../shared/directives/has-permission.directive';
import { InfiniteScrollDirective } from '../../shared/directives/infinite-scroll.directive';
import { LoadingSkeletonComponent } from '../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { MyTasksStateService } from './my-tasks-state.service';
import { formatEnumLabel } from '../../shared/utils/format.util';
import { LoanDisburseModalComponent } from '../../shared/components/modals/loan-disburse-modal/loan-disburse-modal.component';
import { RecordCountComponent } from '../../shared/components/ui/record-count/record-count.component';

type TaskType = 'LOAN' | 'CUSTOMER';
type UnifiedTab = 'PENDING' | 'DONE' | 'REJECTED';

// Each task type has its own status vocabulary — map the one unified tab the
// user sees onto whatever that source actually calls it.
const LOAN_STATUS: Record<UnifiedTab, string> = { PENDING: 'PENDING', DONE: 'APPROVED', REJECTED: 'REJECTED' };
const KYC_STATUS: Record<UnifiedTab, string> = { PENDING: 'PENDING', DONE: 'VERIFIED', REJECTED: 'REJECTED' };

interface FeedState { offset: number; hasMore: boolean; }

/**
 * One unified inbox for everything awaiting the user's review — loan
 * approvals and customer KYC together, Outlook/Gmail-style: a compact
 * subject-line list on the left (the subject itself says what kind of task
 * it is), a reading pane on the right that fills in on click, a single
 * search box, and infinite scroll. Two independently-paginated backend
 * sources (loans, KYC) are merged and re-sorted client-side into one feed —
 * each "page" pulls the next slice from whichever source(s) still have more.
 */
@Component({
  selector: 'app-my-tasks',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, HasPermissionDirective, InfiniteScrollDirective, LoadingSkeletonComponent, LoanDisburseModalComponent, RecordCountComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
<div class="max-w-[1400px] mx-auto space-y-4 animate-fade-in-up">

  <!-- The sidebar nav item already reads "My Tasks" — a second, bigger
       repeat of the same label right above the toolbar was pure wasted
       vertical space, so the toolbar itself is now the top of the page. -->
  <div class="card p-4 flex flex-col sm:flex-row gap-3 items-center">
    <div class="flex gap-1 shrink-0">
      <button type="button" (click)="setTab('PENDING')"
              class="px-4 py-2 rounded-xl text-sm font-bold transition-all flex items-center gap-2"
              [class.bg-primary-600]="activeTab === 'PENDING'" [class.text-white]="activeTab === 'PENDING'"
              [class.text-slate-500]="activeTab !== 'PENDING'">
        <i class="pi pi-clock text-xs"></i> {{ 'MY_TASKS.TABS.PENDING' | translate }}
      </button>
      <button type="button" (click)="setTab('DONE')"
              class="px-4 py-2 rounded-xl text-sm font-bold transition-all flex items-center gap-2"
              [class.bg-primary-600]="activeTab === 'DONE'" [class.text-white]="activeTab === 'DONE'"
              [class.text-slate-500]="activeTab !== 'DONE'">
        <i class="pi pi-check-circle text-xs"></i> {{ 'MY_TASKS.TABS.DONE' | translate }}
      </button>
      <button type="button" (click)="setTab('REJECTED')"
              class="px-4 py-2 rounded-xl text-sm font-bold transition-all flex items-center gap-2"
              [class.bg-primary-600]="activeTab === 'REJECTED'" [class.text-white]="activeTab === 'REJECTED'"
              [class.text-slate-500]="activeTab !== 'REJECTED'">
        <i class="pi pi-times-circle text-xs"></i> {{ 'MY_TASKS.TABS.REJECTED' | translate }}
      </button>
    </div>
    <div class="relative flex-1 w-full">
      <i class="pi pi-search absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm pointer-events-none z-10"></i>
      <input type="text" [(ngModel)]="searchInput" (ngModelChange)="onSearch($event)"
             [placeholder]="'MY_TASKS.SEARCH_PLACEHOLDER' | translate"
             style="padding-left: 2.5rem !important"
             class="w-full pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700
                    bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm
                    outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 transition-all" />
    </div>
    <button *ngIf="hasActiveFilters()" type="button" (click)="clearFilters()"
            class="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-500 dark:text-slate-400
                   hover:text-primary-600 dark:hover:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/20 transition-all shrink-0">
      <i class="pi pi-filter-slash text-xs"></i> {{ 'COMMON.ACTIONS.CLEAR_FILTERS' | translate }}
    </button>
  </div>

  <!-- Loading -->
  <div *ngIf="isLoading && merged.length === 0">
    <app-loading-skeleton [lines]="6"></app-loading-skeleton>
  </div>

  <!-- Empty state -->
  <div *ngIf="!isLoading && merged.length === 0" class="card p-12 text-center">
    <div class="w-16 h-16 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center mx-auto mb-4">
      <i class="pi pi-inbox text-2xl text-slate-400"></i>
    </div>
    <p class="font-bold text-slate-700 dark:text-slate-300">{{ 'MY_TASKS.EMPTY_TITLE' | translate }}</p>
    <p class="text-sm text-slate-400 mt-1">{{ searchQuery ? 'Try a different search term' : emptyStateMessage() }}</p>
  </div>

  <!-- ── INBOX: subject list (left) + reading pane (right) ─────────────── -->
  <div *ngIf="merged.length > 0" class="flex flex-col lg:flex-row gap-4 items-start">

    <!-- Subject list -->
    <div class="w-full lg:w-[380px] shrink-0 card overflow-hidden">
      <div class="flex items-center justify-end px-4 py-2 border-b border-slate-100 dark:border-slate-800">
        <app-record-count [loaded]="merged.length" [total]="combinedTotal"></app-record-count>
      </div>
      <div class="divide-y divide-slate-100 dark:divide-slate-800 max-h-[65vh] overflow-y-auto">
        <button *ngFor="let item of merged" type="button" (click)="selectItem(item)"
                class="w-full text-left p-4 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50"
                [class.bg-primary-50]="selected === item" [class.dark:bg-primary-900\/10]="selected === item"
                [class.border-l-4]="selected === item" [class.border-primary-500]="selected === item">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-1.5 min-w-0">
              <span class="badge text-[9px] shrink-0" [class.badge-blue]="item.taskType === 'LOAN'" [class.badge-purple]="item.taskType === 'CUSTOMER'">
                {{ item.taskType === 'LOAN' ? 'Loan' : 'KYC' }}
              </span>
              <p class="text-sm font-bold text-slate-900 dark:text-white truncate">{{ subjectFor(item) }}</p>
            </div>
            <span class="badge text-[9px] shrink-0" [class.badge-amber]="statusOf(item) === 'PENDING'"
                  [class.badge-green]="statusOf(item) === 'APPROVED' || statusOf(item) === 'VERIFIED'"
                  [class.badge-red]="statusOf(item) === 'REJECTED'">
              {{ statusOf(item) }}
            </span>
          </div>
          <p class="text-xs text-slate-400 truncate mt-1">{{ snippetFor(item) }}</p>
          <div class="flex items-center gap-2 mt-1.5">
            <p class="text-[10px] text-slate-400">{{ item.createdAt | date:'d MMM, h:mm a' }}</p>
            <span *ngIf="item.isFromDirectReport" class="text-[9px] font-bold text-indigo-500 dark:text-indigo-400 flex items-center gap-1">
              <i class="pi pi-user text-[8px]"></i> {{ 'MY_TASKS.YOUR_REPORT' | translate }}
            </span>
          </div>
        </button>
      </div>
      <div *ngIf="hasMore" appInfiniteScroll [scrollDisabled]="isLoading" (scrolled)="fetchTasks(true)"
           class="flex justify-center items-center gap-2 px-5 py-3 border-t border-slate-100 dark:border-slate-800 min-h-[44px]">
        <ng-container *ngIf="isLoading">
          <i class="pi pi-spin pi-spinner text-slate-400 text-sm"></i>
          <span class="text-xs text-slate-400">{{ 'COMMON.MISC.LOADING' | translate }}</span>
        </ng-container>
      </div>
    </div>

    <!-- Reading pane — styled like an email message (Outlook/Gmail), not a
         data grid: a subject/sender header, then a personal narrative
         ("Dear <you>, ...") that reads like a message instead of a wall of
         labelled stat boxes, with the same key figures folded into that
         sentence or a slim facts strip right under it. -->
    <div class="flex-1 min-w-0 w-full card overflow-hidden" *ngIf="selected as item; else emptyPane">

      <!-- Message header -->
      <div class="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-3">
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-11 h-11 rounded-full bg-gradient-to-br from-indigo-500 to-violet-600
                      text-white text-sm font-black flex items-center justify-center shrink-0 uppercase">
            {{ avatarInitials(item) }}
          </div>
          <div class="min-w-0">
            <h2 class="text-base font-bold text-slate-900 dark:text-white truncate">{{ subjectFor(item) }}</h2>
            <p class="text-xs text-slate-400 mt-0.5 truncate">
              {{ 'MY_TASKS.MESSAGE.SENDER' | translate }} &middot; {{ item.createdAt | date:'dd MMM yyyy, h:mm a' }}
              <span *ngIf="item.isFromDirectReport" class="ml-1.5 font-bold text-indigo-500 dark:text-indigo-400">
                <i class="pi pi-user text-[9px]"></i> {{ 'MY_TASKS.YOUR_REPORT' | translate }}
              </span>
            </p>
          </div>
        </div>
        <span class="badge shrink-0" [class.badge-amber]="statusOf(item) === 'PENDING'"
              [class.badge-green]="statusOf(item) === 'APPROVED' || statusOf(item) === 'VERIFIED' || statusOf(item) === 'DISBURSED'"
              [class.badge-red]="statusOf(item) === 'REJECTED'">
          {{ statusOf(item) }}
        </span>
      </div>

      <!-- Message body -->
      <div class="px-6 py-5">
        <p class="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
          {{ 'MY_TASKS.MESSAGE.GREETING' | translate: { name: viewerName } }}
        </p>
        <p class="text-sm text-slate-700 dark:text-slate-300 leading-relaxed mt-3">
          {{ messageBody(item) }}
        </p>

        <!-- Key facts, kept slim rather than a boxed grid -->
        <div class="flex flex-wrap gap-x-6 gap-y-2 mt-4 px-4 py-3 rounded-xl bg-slate-50 dark:bg-slate-800/50">
          <ng-container *ngIf="item.taskType === 'LOAN'">
            <div>
              <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{{ 'MY_TASKS.AMOUNT_LABEL' | translate }}</p>
              <p class="text-sm font-bold text-slate-800 dark:text-slate-200">₹{{ item.loanAmount | number:'1.2-2' }}</p>
            </div>
            <div>
              <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{{ 'MY_TASKS.APPLIED_LABEL' | translate }}</p>
              <p class="text-sm font-semibold text-slate-800 dark:text-slate-200">{{ item.createdAt | date:'dd MMM yyyy' }}</p>
            </div>
            <div *ngIf="item.interestRate">
              <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{{ 'MY_TASKS.INTEREST_RATE_LABEL' | translate }}</p>
              <p class="text-sm font-semibold text-slate-800 dark:text-slate-200">{{ item.interestRate }}% p.a.</p>
            </div>
            <div *ngIf="item.tenureMonths">
              <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{{ 'MY_TASKS.TENURE_LABEL' | translate }}</p>
              <p class="text-sm font-semibold text-slate-800 dark:text-slate-200">{{ 'MY_TASKS.TENURE_MONTHS' | translate: { count: item.tenureMonths } }}</p>
            </div>
          </ng-container>
          <ng-container *ngIf="item.taskType === 'CUSTOMER'">
            <div>
              <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{{ 'MY_TASKS.ONBOARDED_LABEL' | translate }}</p>
              <p class="text-sm font-semibold text-slate-800 dark:text-slate-200">{{ item.createdAt | date:'dd MMM yyyy' }}</p>
            </div>
            <div *ngIf="item.governmentIdType">
              <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{{ 'MY_TASKS.DOCUMENT_LABEL' | translate }}</p>
              <p class="text-sm font-semibold text-slate-800 dark:text-slate-200">{{ item.governmentIdType }}: {{ item.governmentId }}</p>
            </div>
            <div>
              <p class="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{{ 'MY_TASKS.PHONE_LABEL' | translate }}</p>
              <p class="text-sm font-semibold text-slate-800 dark:text-slate-200 font-mono">{{ item.phoneNumber }}</p>
            </div>
          </ng-container>
        </div>

        <p *ngIf="item.taskType === 'LOAN' && item.notes" class="text-sm text-slate-600 dark:text-slate-400 mt-4 italic">
          &ldquo;{{ item.notes }}&rdquo;
        </p>
        <p *ngIf="item.taskType === 'LOAN' && item.status === 'REJECTED' && item.rejectionReason"
           class="text-sm text-red-500 mt-4">
          {{ 'MY_TASKS.REASON_LABEL' | translate }} {{ item.rejectionReason }}
        </p>
        <p *ngIf="item.taskType === 'CUSTOMER' && item.kycStatus === 'REJECTED' && item.kycRejectionReason"
           class="text-sm text-red-500 mt-4">
          {{ 'MY_TASKS.REASON_LABEL' | translate }} {{ item.kycRejectionReason }}
        </p>

        <!-- Links -->
        <div class="flex flex-wrap gap-3 mt-5 pt-4 border-t border-slate-100 dark:border-slate-800">
          <a *ngIf="item.taskType === 'LOAN'" (click)="goToCustomer(item)" class="inline-flex items-center gap-1.5 text-sm font-bold text-primary-600 hover:underline cursor-pointer">
            <i class="pi pi-id-card text-xs"></i> {{ 'MY_TASKS.VIEW_PROFILE_LINK' | translate }}
          </a>
          <a *ngIf="item.taskType === 'LOAN'" (click)="goToLoan(item)" class="inline-flex items-center gap-1.5 text-sm font-bold text-primary-600 hover:underline cursor-pointer">
            <i class="pi pi-file text-xs"></i> {{ 'MY_TASKS.OPEN_LOAN_LINK' | translate }}
          </a>
          <a *ngIf="item.taskType === 'CUSTOMER'" (click)="goToCustomerRecord(item)" class="inline-flex items-center gap-1.5 text-sm font-bold text-primary-600 hover:underline cursor-pointer">
            <i class="pi pi-id-card text-xs"></i> {{ 'MY_TASKS.VIEW_PROFILE_LINK' | translate }}
          </a>
        </div>

        <!-- Actions -->
        <div *ngIf="item.taskType === 'LOAN' && item.status === 'PENDING'" class="flex items-center gap-2 mt-4">
          <ng-container *appHasPermission="['loans', 'reject']">
            <button type="button" (click)="openRejectModal(item)" [disabled]="isActing" class="btn-secondary px-3 py-2 text-xs gap-1.5">
              <i class="pi pi-times text-[10px]"></i> {{ 'MY_TASKS.REJECT_BTN' | translate }}
            </button>
          </ng-container>
          <ng-container *appHasPermission="['loans', 'approve']">
            <button type="button" (click)="approve(item)" [disabled]="isActing" class="btn-primary px-3 py-2 text-xs gap-1.5">
              <i class="pi pi-check text-[10px]"></i> {{ 'MY_TASKS.APPROVE_BTN' | translate }}
            </button>
          </ng-container>
          <!-- Only for an approver who ALSO holds disburse rights — combines
               both maker-checker steps into the one modal so they don't have
               to leave the inbox and separately track the loan down once approved. -->
          <ng-container *appHasPermission="['loans', 'approve']">
            <ng-container *appHasPermission="['loans', 'disburse']">
              <button type="button" (click)="openApproveAndDisburse(item)" [disabled]="isActing" class="btn-primary px-3 py-2 text-xs gap-1.5 !bg-emerald-600 hover:!bg-emerald-700">
                <i class="pi pi-wallet text-[10px]"></i> {{ 'LOAN_APP_DETAIL.APPROVE_AND_DISBURSE_LOAN' | translate }}
              </button>
            </ng-container>
          </ng-container>
        </div>
        <!-- Approved but not yet disbursed (DONE tab) — a separate
             disburse-only action for whoever ends up paying it out, which
             may not be the same person who approved it. -->
        <div *ngIf="item.taskType === 'LOAN' && item.status === 'APPROVED'" class="flex items-center gap-2 mt-4">
          <ng-container *appHasPermission="['loans', 'disburse']">
            <button type="button" (click)="openDisburseOnly(item)" [disabled]="isActing" class="btn-primary px-3 py-2 text-xs gap-1.5">
              <i class="pi pi-wallet text-[10px]"></i> {{ 'LOAN_APP_DETAIL.DISBURSE_LOAN' | translate }}
            </button>
          </ng-container>
        </div>
        <div *ngIf="item.taskType === 'CUSTOMER' && item.kycStatus === 'PENDING'" class="flex items-center gap-2 mt-4">
          <ng-container *appHasPermission="['customers', 'reject']">
            <button type="button" (click)="openRejectModal(item)" [disabled]="isActing" class="btn-secondary px-3 py-2 text-xs gap-1.5">
              <i class="pi pi-times text-[10px]"></i> {{ 'MY_TASKS.REJECT_BTN' | translate }}
            </button>
          </ng-container>
          <ng-container *appHasPermission="['customers', 'approve']">
            <button type="button" (click)="approve(item)" [disabled]="isActing" class="btn-primary px-3 py-2 text-xs gap-1.5">
              <i class="pi pi-check text-[10px]"></i> {{ 'MY_TASKS.VERIFY_KYC_BTN' | translate }}
            </button>
          </ng-container>
        </div>
      </div>
    </div>

    <app-loan-disburse-modal
      *ngIf="disburseLoanId"
      [loanApplicationId]="disburseLoanId"
      [alsoApprove]="disburseAlsoApprove"
      [(visible)]="showDisburseModal"
      (disbursed)="onLoanDisbursed($event)">
    </app-loan-disburse-modal>

    <ng-template #emptyPane>
      <div class="flex-1 min-w-0 w-full card p-16 text-center">
        <i class="pi pi-inbox text-4xl text-slate-300 block mb-3"></i>
        <p class="font-bold text-slate-500">Select a task from the list</p>
        <p class="text-sm text-slate-400 mt-1">Its full details will open here.</p>
      </div>
    </ng-template>
  </div>

</div>

<!-- Reject reason modal -->
<div *ngIf="rejectTarget" class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
     (click)="closeRejectModal()">
  <div class="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 w-full max-w-md p-6"
       (click)="$event.stopPropagation()">
    <h3 class="text-lg font-bold text-slate-900 dark:text-white mb-1">
      {{ (rejectTarget.taskType === 'LOAN' ? 'MY_TASKS.REJECT_MODAL.TITLE_LOAN' : 'MY_TASKS.REJECT_MODAL.TITLE_CUSTOMER') | translate }}
    </h3>
    <p class="text-sm text-slate-500 dark:text-slate-400 mb-4">
      {{ 'MY_TASKS.REJECT_MODAL.FOR_LABEL' | translate }} <span class="font-semibold">{{ rejectTargetName() }}</span> &mdash; {{ 'MY_TASKS.REJECT_MODAL.MANDATORY_NOTE' | translate }}
    </p>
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
      <button type="button" (click)="closeRejectModal()" [disabled]="isActing" class="btn-secondary flex-1 py-2.5">
        {{ 'MY_TASKS.REJECT_MODAL.CANCEL_BTN' | translate }}
      </button>
      <button type="button" (click)="confirmReject()" [disabled]="isActing" class="btn-danger flex-1 py-2.5 gap-2">
        <i *ngIf="isActing" class="pi pi-spin pi-spinner text-xs"></i>
        {{ 'MY_TASKS.REJECT_MODAL.CONFIRM_BTN' | translate }}
      </button>
    </div>
  </div>
</div>

`,
})
export class MyTasksComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  private messageService = inject(MessageService);
  private authService = inject(AuthService);
  private realtimeService = inject(RealtimeService);
  private translate = inject(TranslateService);
  private router = inject(Router);
  private viewState = inject(MyTasksStateService);
  private destroy$ = new Subject<void>();
  private searchSubject = new Subject<string>();

  public canSeeLoans = false;
  public canSeeKyc = false;
  public viewerIsBranchScoped = false;

  public activeTab: UnifiedTab = 'PENDING';
  public searchInput = '';
  public searchQuery = '';

  public readonly pageSize = 10;
  private loanFeed: FeedState = { offset: 0, hasMore: true };
  private kycFeed: FeedState = { offset: 0, hasMore: true };
  public merged: any[] = [];
  public isLoading = false;
  public get hasMore(): boolean { return this.loanFeed.hasMore || this.kycFeed.hasMore; }

  // Two independently-paginated sources merged into one feed — the combined
  // total is just the sum of each source's own server-reported total (not
  // fetched again here, just remembered from each page's meta.total).
  private loanTotal = 0;
  private kycTotal = 0;
  public get combinedTotal(): number { return this.loanTotal + this.kycTotal; }

  public isActing = false;
  public selected: any = null;

  public showDisburseModal = false;
  public disburseLoanId: string | null = null;
  public disburseAlsoApprove = false;

  public rejectTarget: any = null;
  public rejectReason = '';
  public rejectError = '';

  // Opened inline, on top of this same page, instead of navigating away —
  // First name of whoever is reading this inbox — for the "Dear <name>,"
  // greeting in the message body below.
  public viewerName = '';

  ngOnInit() {
    this.canSeeLoans = this.authService.hasPermission('loans', 'read');
    this.canSeeKyc = this.authService.hasPermission('customers', 'read');
    this.viewerIsBranchScoped = !!this.authService.getUserProfile()?.branchId;
    const viewerProfile = this.authService.getUserProfile();
    this.viewerName = viewerProfile?.firstName || viewerProfile?.fullName || this.translate.instant('MY_TASKS.MESSAGE.FALLBACK_NAME');

    // Restore whatever the user had open before navigating away (e.g. to a
    // customer or loan's detail page) — otherwise this component gets
    // recreated from scratch on the way back and resets to defaults.
    this.activeTab = (this.viewState.activeTab as UnifiedTab) ?? 'PENDING';
    this.searchQuery = this.viewState.searchQuery ?? '';
    this.searchInput = this.searchQuery;

    this.searchSubject.pipe(takeUntil(this.destroy$), debounceTime(400), distinctUntilChanged()).subscribe((q) => {
      this.searchQuery = q;
      this.viewState.searchQuery = q;
      this.fetchTasks(false);
    });

    this.fetchTasks(false);

    // Live: re-fetch whenever a loan or customer/KYC mutation lands anywhere
    // in the app, so a new pending item (or someone else acting on one)
    // shows up here without a manual refresh. Debounced so a burst of
    // several events (e.g. a bulk import) collapses into one re-fetch
    // instead of firing the full list query once per event.
    this.realtimeService.onResource(['loans', 'customers'])
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe(() => this.fetchTasks(false));
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  public setTab(tab: UnifiedTab) {
    if (this.activeTab === tab) return;
    this.activeTab = tab;
    this.viewState.activeTab = tab;
    this.selected = null;
    this.viewState.selectedId = null;
    this.fetchTasks(false);
  }

  public onSearch(q: string) { this.searchSubject.next(q); }

  public hasActiveFilters(): boolean {
    return !!this.searchQuery;
  }

  public clearFilters() {
    this.searchInput = '';
    this.searchQuery = '';
    this.viewState.searchQuery = '';
    this.fetchTasks(false);
  }

  // ── Subject-list rendering helpers ──────────────────────────────────────

  public subjectFor(item: any): string {
    if (item.taskType === 'LOAN') {
      const name = item.customer ? `${item.customer.firstName} ${item.customer.lastName}` : this.translate.instant('MY_TASKS.UNKNOWN_CUSTOMER');
      return `${name} · ${this.loanTypeLabel(item)}`;
    }
    return `${item.firstName} ${item.lastName}`;
  }

  // Prefer the configured loan product's human name (e.g. "SBI MaxGain Home
  // Loan") over the raw category code the loan was created from — a
  // fallback formats the code itself ("HOME_LOAN" -> "Home Loan") for the
  // rare loan with no linked product.
  public loanTypeLabel(item: any): string {
    return item.product?.productName || formatEnumLabel(item.loanType);
  }

  public snippetFor(item: any): string {
    if (item.taskType === 'LOAN') {
      return `₹${Number(item.loanAmount).toLocaleString('en-IN')} requested${item.notes ? ' — ' + item.notes : ''}`;
    }
    return `CIF ${item.customerNumber} · ${item.phoneNumber || ''}`;
  }

  public statusOf(item: any): string {
    return item.taskType === 'LOAN' ? item.status : item.kycStatus;
  }

  public avatarInitials(item: any): string {
    const first = item.taskType === 'LOAN' ? item.customer?.firstName : item.firstName;
    const last = item.taskType === 'LOAN' ? item.customer?.lastName : item.lastName;
    return `${first?.charAt(0) ?? ''}${last?.charAt(0) ?? ''}`;
  }

  private customerNameOf(item: any): string {
    if (item.taskType === 'LOAN') {
      return item.customer ? `${item.customer.firstName} ${item.customer.lastName}` : this.translate.instant('MY_TASKS.UNKNOWN_CUSTOMER');
    }
    return `${item.firstName} ${item.lastName}`;
  }

  // The narrative sentence in the reading pane — reads like an actual
  // message rather than a caption over a stat grid, and (like every other
  // label in this component) goes through the translate pipe rather than
  // being hardcoded English, so it renders correctly in every locale.
  public messageBody(item: any): string {
    const customer = this.customerNameOf(item);
    if (item.taskType === 'LOAN') {
      const amount = Number(item.loanAmount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      if (item.status === 'PENDING') return this.translate.instant('MY_TASKS.MESSAGE.LOAN_PENDING', { customer, amount });
      if (item.status === 'REJECTED') return this.translate.instant('MY_TASKS.MESSAGE.LOAN_REJECTED', { customer, amount });
      return this.translate.instant('MY_TASKS.MESSAGE.LOAN_DONE', { customer, amount, status: this.translate.instant(`MY_TASKS.TABS.${item.status}`) });
    }
    if (item.kycStatus === 'PENDING') return this.translate.instant('MY_TASKS.MESSAGE.KYC_PENDING', { customer });
    if (item.kycStatus === 'REJECTED') return this.translate.instant('MY_TASKS.MESSAGE.KYC_REJECTED', { customer });
    return this.translate.instant('MY_TASKS.MESSAGE.KYC_DONE', { customer });
  }

  public selectItem(item: any) {
    this.selected = item;
    this.viewState.selectedId = item?.id ?? null;
    this.viewState.selectedTaskType = item?.taskType ?? null;
    this.cdr.markForCheck();
  }

  // ── Navigation links out of the reading pane ────────────────────────────

  // Real navigation to the same detail pages every other list in the app
  // uses (not a modal) — MyTasksStateService remembers which item was open
  // so it's re-selected when we land back here, and app-back-button's
  // Location.back() naturally returns to this exact page. The `from:
  // 'my-tasks'` query param lets the sidebar keep "My Tasks" highlighted
  // instead of switching to whatever section the detail route lives under.
  public goToCustomer(item: any) {
    const c = item.customer;
    if (!c) return;
    this.navigateToCustomer(c.id, c.bankId, c.branchId);
  }
  public goToCustomerRecord(item: any) {
    this.navigateToCustomer(item.id, item.bankId, item.branchId);
  }
  private navigateToCustomer(customerId: string, bankId?: string, branchId?: string) {
    const commands = this.viewerIsBranchScoped
      ? ['/branch', 'customers', customerId]
      : ['/banks', bankId, 'branches', branchId, 'customers', customerId];
    this.router.navigate(commands, { queryParams: { from: 'my-tasks' } });
  }
  public goToLoan(item: any) {
    this.router.navigate(['/loans', item.id], { queryParams: { from: 'my-tasks' } });
  }

  public emptyStateMessage(): string {
    if (this.activeTab === 'PENDING') return 'Nothing awaiting your review right now.';
    const status = this.translate.instant(`MY_TASKS.TABS.${this.activeTab}`).toLowerCase();
    return `No ${status} items to show.`;
  }

  // ── Merged fetch: pull the next slice from whichever source(s) still have more ──

  public fetchTasks(isLoadMore: boolean) {
    if (this.isLoading || (isLoadMore && !this.hasMore)) return;

    if (!isLoadMore) {
      this.loanFeed = { offset: 0, hasMore: this.canSeeLoans };
      this.kycFeed = { offset: 0, hasMore: this.canSeeKyc };
      this.merged = [];
    }

    this.isLoading = true;
    this.cdr.markForCheck();

    const fetchLoans = this.canSeeLoans && this.loanFeed.hasMore
      ? this.http.get<any>('/maker-checker/my-tasks', {
          params: new HttpParams()
            .set('status', LOAN_STATUS[this.activeTab])
            .set('limit', this.pageSize.toString())
            .set('offset', this.loanFeed.offset.toString())
            .set('search', this.searchQuery || ''),
        }).pipe(catchError(() => of({ data: [], meta: { hasMore: false } })))
      : of(null);

    const fetchKyc = this.canSeeKyc && this.kycFeed.hasMore
      ? this.http.get<any>('/customers/my-kyc-tasks', {
          params: new HttpParams()
            .set('status', KYC_STATUS[this.activeTab])
            .set('limit', this.pageSize.toString())
            .set('offset', this.kycFeed.offset.toString())
            .set('search', this.searchQuery || ''),
        }).pipe(catchError(() => of({ data: [], meta: { hasMore: false } })))
      : of(null);

    forkJoin([fetchLoans, fetchKyc])
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoading = false; this.cdr.markForCheck(); }))
      .subscribe(([loanRes, kycRes]: [any, any]) => {
        const newItems: any[] = [];

        if (loanRes) {
          const loans = (loanRes.data ?? []).map((l: any) => ({ ...l, taskType: 'LOAN' as TaskType }));
          newItems.push(...loans);
          this.loanFeed.offset += loans.length;
          this.loanFeed.hasMore = loanRes.meta ? loanRes.meta.hasMore : loans.length === this.pageSize;
          this.loanTotal = loanRes.meta ? loanRes.meta.total : this.loanFeed.offset;
        }
        if (kycRes) {
          const kyc = (kycRes.data ?? []).map((c: any) => ({ ...c, taskType: 'CUSTOMER' as TaskType }));
          newItems.push(...kyc);
          this.kycFeed.offset += kyc.length;
          this.kycFeed.hasMore = kycRes.meta ? kycRes.meta.hasMore : kyc.length === this.pageSize;
          this.kycTotal = kycRes.meta ? kycRes.meta.total : this.kycFeed.offset;
        }

        newItems.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        this.merged = isLoadMore ? [...this.merged, ...newItems] : newItems;

        if (!isLoadMore) {
          // Restoring after a full re-fetch (tab switch, search, or a
          // realtime refresh triggered by someone else's action elsewhere):
          // re-select whatever was open before, rather than always
          // resetting to the first item.
          const restored = this.viewState.selectedId
            ? this.merged.find((d) => d.id === this.viewState.selectedId && d.taskType === this.viewState.selectedTaskType)
            : null;
          if (restored) {
            this.selected = restored;
          } else if (!this.selected && this.merged.length > 0) {
            this.selected = this.merged[0];
            this.viewState.selectedId = this.selected.id;
            this.viewState.selectedTaskType = this.selected.taskType;
          }
        }
        this.cdr.markForCheck();
      });
  }

  public approve(item: any) {
    if (this.isActing) return;
    this.isActing = true;
    const url = item.taskType === 'LOAN'
      ? `/maker-checker/approve/${item.id}`
      : `/banks/${item.bankId}/branches/${item.branchId}/customers/${item.id}/verify-kyc`;
    this.http.patch(url, {})
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isActing = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res: any) => {
          this.messageService.add({
            severity: 'success',
            summary: this.translate.instant(item.taskType === 'LOAN' ? 'MY_TASKS.TOASTS.APPROVED' : 'MY_TASKS.TOASTS.KYC_VERIFIED'),
            detail: res.message || this.translate.instant('MY_TASKS.TOASTS.DONE'),
          });
          this.selected = null;
          this.viewState.selectedId = null;
          this.fetchTasks(false);
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err.error?.message || this.translate.instant('MY_TASKS.TOASTS.ACTION_FAILED') }),
      });
  }

  /** Loan already APPROVED, just needs the payout. */
  public openDisburseOnly(item: any) {
    this.disburseLoanId = item.id;
    this.disburseAlsoApprove = false;
    this.showDisburseModal = true;
  }

  /** Loan still PENDING — the modal approves it first, then disburses in
   * the same confirm click (see LoanDisburseModalComponent.submit()). */
  public openApproveAndDisburse(item: any) {
    this.disburseLoanId = item.id;
    this.disburseAlsoApprove = true;
    this.showDisburseModal = true;
  }

  /** Fires once the modal's approve(-if-needed)+disburse round trip
   * actually completes — both status transitions have already happened
   * server-side by this point, so a plain refetch reflects both live. */
  public onLoanDisbursed(res: any) {
    this.messageService.add({
      severity: 'success',
      summary: this.translate.instant('LOAN_APP_DETAIL.TOASTS.DISBURSED'),
      detail: this.translate.instant('LOAN_APP_DETAIL.TOASTS.DISBURSE_SUCCESS', { account: res?.loanAccountNumber ?? '' }),
    });
    this.selected = null;
    this.viewState.selectedId = null;
    this.fetchTasks(false);
  }

  public openRejectModal(item: any) {
    this.rejectTarget = item;
    this.rejectReason = '';
    this.rejectError = '';
  }

  public closeRejectModal() {
    if (!this.isActing) this.rejectTarget = null;
  }

  public rejectTargetName(): string {
    if (!this.rejectTarget) return '';
    if (this.rejectTarget.taskType === 'LOAN') {
      return this.rejectTarget.customer
        ? `${this.rejectTarget.customer.firstName} ${this.rejectTarget.customer.lastName}`
        : this.translate.instant('MY_TASKS.REJECT_MODAL.THIS_CUSTOMER');
    }
    return `${this.rejectTarget.firstName} ${this.rejectTarget.lastName}`;
  }

  public confirmReject() {
    const reason = this.rejectReason.trim();
    if (reason.length < 5) {
      this.rejectError = this.translate.instant('MY_TASKS.REJECT_MODAL.MIN_LENGTH_ERROR');
      this.cdr.markForCheck();
      return;
    }
    this.isActing = true;
    const url = this.rejectTarget.taskType === 'LOAN'
      ? `/maker-checker/reject/${this.rejectTarget.id}`
      : `/banks/${this.rejectTarget.bankId}/branches/${this.rejectTarget.branchId}/customers/${this.rejectTarget.id}/reject-kyc`;
    this.http.patch(url, { reason })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isActing = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res: any) => {
          this.messageService.add({
            severity: 'success',
            summary: this.translate.instant('MY_TASKS.TOASTS.REJECTED'),
            detail: res.message || this.translate.instant('MY_TASKS.TOASTS.DONE'),
          });
          this.rejectTarget = null;
          this.selected = null;
          this.viewState.selectedId = null;
          this.fetchTasks(false);
        },
        error: (err) => {
          this.rejectError = err.error?.message || this.translate.instant('MY_TASKS.REJECT_MODAL.REJECTION_FAILED');
          this.cdr.markForCheck();
        },
      });
  }
}
