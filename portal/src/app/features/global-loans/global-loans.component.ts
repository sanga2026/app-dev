import {
  Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, ActivatedRoute } from '@angular/router';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { MessageService } from 'primeng/api';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { AuthService } from '../auth/auth.service';
import { GlobalSettingsService } from '../../core/services/global-settings.service';
import { readListFilters, writeListFilters } from '../../core/utils/list-filter-sync.util';
import { HasPermissionDirective } from '../../shared/directives/has-permission.directive';
import { InfiniteScrollDirective } from '../../shared/directives/infinite-scroll.directive';
import { LoadingSkeletonComponent } from '../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { BankFilterComponent } from '../../shared/components/ui/bank-filter/bank-filter.component';
import { BranchFilterComponent } from '../../shared/components/ui/branch-filter/branch-filter.component';
import { formatEnumLabel } from '../../shared/utils/format.util';
import { AttachmentPickerComponent } from '../../shared/components/attachment-picker/attachment-picker.component';
import { UploadedAttachment, resolveAttachmentUrl } from '../../shared/models/attachment.model';
import { RecordCountComponent } from '../../shared/components/ui/record-count/record-count.component';

/**
 * "Manage Loans" — backs the "Manage Loans" sidebar item for platform (Super
 * Admin, every bank, read-only, filterable to one) and bank (Bank Admin,
 * their own bank across every branch) viewers. Platform stays strictly
 * read-only (matches its READ_ONLY `loans` permission — oversees, doesn't
 * originate lending); Bank Admin additionally gets a "New Loan Application"
 * button here so lending doesn't require drilling into a specific customer's
 * profile first. Approving/rejecting stays a branch/maker-checker workflow
 * (My Tasks); disbursement and the resulting loan account's transactions
 * live on the loan detail page this list now links to.
 */
@Component({
  selector: 'app-global-loans',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, HasPermissionDirective, InfiniteScrollDirective, LoadingSkeletonComponent, BankFilterComponent, BranchFilterComponent, AttachmentPickerComponent, RecordCountComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
<div class="max-w-[1400px] mx-auto space-y-5 animate-fade-in-up">

  <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
    <div>
      <h1 class="text-xl font-bold text-slate-900 dark:text-white">{{ 'GLOBAL_LOANS.TITLE' | translate }}</h1>
      <p class="text-sm text-slate-400 mt-0.5">
        {{ (isPlatformViewer ? 'GLOBAL_LOANS.SUBTITLE_PLATFORM' : (isBranchScoped ? 'GLOBAL_LOANS.SUBTITLE_BRANCH' : 'GLOBAL_LOANS.SUBTITLE_BANK')) | translate }}
      </p>
    </div>
    <ng-container *appHasPermission="['loans', 'create']">
      <button type="button" (click)="openCreateModal()" class="btn-primary px-4 py-2.5 text-sm gap-2 shrink-0">
        <i class="pi pi-plus text-xs"></i> {{ 'GLOBAL_LOANS.NEW_APPLICATION_BTN' | translate }}
      </button>
    </ng-container>
  </div>

  <div class="card p-4 space-y-3">
    <!-- Row 1: search + entity-scoping dropdowns (bank/branch/loan type) —
         everything that narrows WHICH records you're looking at. -->
    <div class="flex flex-col sm:flex-row gap-3 items-center">
      <div class="relative flex-1">
        <i class="pi pi-search absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm pointer-events-none z-10"></i>
        <input type="text" (input)="onSearch($event)" [value]="state.searchQuery"
               [placeholder]="'GLOBAL_LOANS.SEARCH_PLACEHOLDER' | translate"
               style="padding-left: 2.5rem !important"
               class="w-full pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700
                      bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm
                      outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 transition-all" />
      </div>
      <app-bank-filter *ngIf="isPlatformViewer" [selectedBankId]="selectedBankId"
                        (selectedBankIdChange)="onBankFilterChange($event)"
                        [placeholder]="'GLOBAL_LOANS.ALL_BANKS' | translate"></app-bank-filter>
      <!-- Hidden for a branch-scoped viewer — they're always their own
           branch, nothing to pick. -->
      <app-branch-filter *ngIf="!isBranchScoped" [bankId]="branchFilterBankId()" [selectedBranchId]="selectedBranchId"
                          (selectedBranchIdChange)="onBranchFilterChange($event)"
                          placeholder="All Branches"></app-branch-filter>
      <!-- Loan type — this bank's own CONFIGURED loan products, not a
           hardcoded enum: two banks can offer a completely different lending
           line-up. Only available once a bank is in scope (a platform viewer
           with no bank picked has no single product catalog to enumerate). -->
      <select *ngIf="loanTypeOptions.length > 0" [ngModel]="loanTypeFilter" (ngModelChange)="onLoanTypeFilterChange($event)"
              class="text-sm px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 outline-none focus:border-primary-500">
        <option value="">All Loan Types</option>
        <option *ngFor="let t of loanTypeOptions" [value]="t">{{ formatEnumLabel(t) }}</option>
      </select>
      <button *ngIf="hasActiveFilters()" type="button" (click)="clearFilters()"
              class="flex items-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold text-slate-500 dark:text-slate-400
                     hover:text-primary-600 dark:hover:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/20 transition-all shrink-0">
        <i class="pi pi-filter-slash text-xs"></i> {{ 'COMMON.ACTIONS.CLEAR_FILTERS' | translate }}
      </button>
    </div>

    <!-- Row 2: status pills — its own row, below the search/dropdown row,
         so neither crowds the other. -->
    <div class="flex gap-1 flex-wrap">
      <button *ngFor="let s of statusFilters" type="button" (click)="setStatusFilter(s.value)"
              class="px-3 py-2 rounded-xl text-xs font-semibold transition-all"
              [class.bg-primary-600]="activeStatus === s.value" [class.text-white]="activeStatus === s.value"
              [class.bg-slate-100]="activeStatus !== s.value" [class.dark:bg-slate-800]="activeStatus !== s.value"
              [class.text-slate-500]="activeStatus !== s.value">
        {{ s.label | translate }}
      </button>
    </div>
  </div>

  <app-loading-skeleton *ngIf="state.isLoading && state.data.length === 0" [lines]="6"></app-loading-skeleton>

  <div *ngIf="!state.isLoading && state.data.length === 0" class="card p-12 text-center">
    <i class="pi pi-file text-3xl text-slate-300 block mb-3"></i>
    <p class="font-bold text-slate-500">{{ 'GLOBAL_LOANS.EMPTY' | translate }}</p>
  </div>

  <div *ngIf="state.data.length > 0" class="card overflow-hidden">
    <div class="flex items-center justify-end px-5 py-2 border-b border-slate-100 dark:border-slate-800">
      <app-record-count [loaded]="state.data.length" [total]="state.total"></app-record-count>
    </div>
    <table class="w-full data-table">
      <thead>
        <tr>
          <th>{{ 'GLOBAL_LOANS.TABLE.LOAN_NO' | translate }}</th>
          <th>{{ 'GLOBAL_LOANS.TABLE.CUSTOMER' | translate }}</th>
          <th>{{ 'GLOBAL_LOANS.TABLE.LOAN_TYPE' | translate }}</th>
          <th *ngIf="isPlatformViewer">{{ 'GLOBAL_LOANS.TABLE.BANK' | translate }}</th>
          <th>{{ 'GLOBAL_LOANS.TABLE.BRANCH' | translate }}</th>
          <th class="text-right">{{ 'GLOBAL_LOANS.TABLE.AMOUNT' | translate }}</th>
          <th>{{ 'GLOBAL_LOANS.TABLE.TENURE' | translate }}</th>
          <th>{{ 'GLOBAL_LOANS.TABLE.STATUS' | translate }}</th>
          <th>{{ 'GLOBAL_LOANS.TABLE.APPLIED' | translate }}</th>
        </tr>
      </thead>
      <tbody>
        <tr *ngFor="let loan of state.data" (click)="navigate(loan)"
            class="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer">
          <td><span class="font-mono text-xs font-bold text-primary-600 dark:text-primary-400 bg-primary-50 dark:bg-primary-900/30 px-2 py-0.5 rounded-lg">{{ loan.loanNumber || '—' }}</span></td>
          <td>
            <p class="text-sm font-semibold text-slate-700 dark:text-slate-300">
              {{ loan.customer ? (loan.customer.firstName + ' ' + loan.customer.lastName) : ('MY_TASKS.UNKNOWN_CUSTOMER' | translate) }}
            </p>
            <p class="text-[10px] text-slate-400 font-mono">{{ loan.customer?.customerNumber }}</p>
          </td>
          <td><span class="badge badge-blue text-[10px]">{{ loanTypeLabel(loan) }}</span></td>
          <td *ngIf="isPlatformViewer"><span class="text-xs font-semibold text-slate-700 dark:text-slate-300">{{ loan.bank?.name || '—' }}</span></td>
          <td><span class="text-xs text-slate-500">{{ loan.branch?.name || '—' }}</span></td>
          <td class="text-right">
            <p class="font-mono text-sm font-bold text-slate-900 dark:text-white">₹{{ loan.loanAmount | number:'1.2-2' }}</p>
            <p *ngIf="loan.emiAmount" class="text-[10px] text-slate-400">EMI ₹{{ loan.emiAmount | number:'1.2-2' }}</p>
          </td>
          <td class="text-xs text-slate-500">{{ loan.tenureMonths ? ('MY_TASKS.TENURE_MONTHS' | translate: { count: loan.tenureMonths }) : '—' }}</td>
          <td>
            <span class="badge" [class.badge-amber]="loan.status === 'PENDING'"
                  [class.badge-green]="loan.status === 'APPROVED' || loan.status === 'DISBURSED'"
                  [class.badge-red]="loan.status === 'REJECTED'">
              {{ 'DASHBOARD.LOAN_STATUS.' + loan.status | translate }}
            </span>
          </td>
          <td class="text-xs text-slate-500">{{ loan.createdAt | date:'dd MMM yyyy' }}</td>
        </tr>
      </tbody>
    </table>
    <div *ngIf="state.hasMore" appInfiniteScroll [scrollDisabled]="state.isLoading" (scrolled)="fetch(true)"
         class="flex justify-center items-center gap-2 px-5 py-4 border-t border-slate-100 dark:border-slate-800 min-h-[52px]">
      <ng-container *ngIf="state.isLoading">
        <i class="pi pi-spin pi-spinner text-slate-400 text-sm"></i>
        <span class="text-xs text-slate-400">{{ 'COMMON.MISC.LOADING' | translate }}</span>
      </ng-container>
    </div>
  </div>

</div>

<!-- ── NEW LOAN APPLICATION MODAL ─────────────────────────────────────── -->
<div *ngIf="showCreateModal" class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
     (click)="closeCreateModal()">
  <div class="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 w-full max-w-lg max-h-[90vh] overflow-y-auto"
       (click)="$event.stopPropagation()">
    <div class="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
      <h3 class="text-base font-bold text-slate-900 dark:text-white">{{ 'GLOBAL_LOANS.NEW_APPLICATION_BTN' | translate }}</h3>
      <button type="button" (click)="closeCreateModal()" class="text-slate-400 hover:text-slate-700"><i class="pi pi-times text-sm"></i></button>
    </div>

    <div class="p-6 space-y-4">
      <div *ngIf="createError" class="flex items-start gap-2.5 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-900/20 px-4 py-3">
        <i class="pi pi-exclamation-circle text-red-500 text-sm mt-0.5 shrink-0"></i>
        <p class="text-sm text-red-700 dark:text-red-300 flex-1">{{ createError }}</p>
      </div>

      <!-- Step 1: pick a customer -->
      <div class="form-group" *ngIf="!selectedCustomer">
        <label>{{ 'GLOBAL_LOANS.MODAL.CUSTOMER_LABEL' | translate }} <span class="text-red-500">*</span></label>
        <div class="input-icon-wrap">
          <i class="pi pi-search"></i>
          <input type="text" [(ngModel)]="customerQuery" (ngModelChange)="onCustomerSearch($event)"
                 [placeholder]="'GLOBAL_LOANS.MODAL.CUSTOMER_SEARCH_PLACEHOLDER' | translate" autofocus />
        </div>
        <div *ngIf="searchingCustomers" class="text-xs text-slate-400 mt-1.5 flex items-center gap-1.5">
          <i class="pi pi-spin pi-spinner text-[10px]"></i> {{ 'GLOBAL_LOANS.MODAL.SEARCHING' | translate }}
        </div>
        <div *ngIf="customerResults.length > 0" class="mt-2 space-y-1.5 max-h-56 overflow-y-auto">
          <button *ngFor="let c of customerResults" type="button" (click)="selectCustomer(c)"
                  class="w-full flex items-center gap-3 px-3 py-2 rounded-xl border-2 border-slate-200 dark:border-slate-700 text-left hover:border-primary-300 hover:bg-primary-50 dark:hover:bg-primary-900/10 transition-all">
            <div class="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-white font-bold text-xs shrink-0 uppercase">
              {{ c.firstName?.charAt(0) }}{{ c.lastName?.charAt(0) }}
            </div>
            <div class="min-w-0">
              <p class="text-sm font-bold text-slate-900 dark:text-white truncate">{{ c.firstName }} {{ c.lastName }}</p>
              <p class="text-[10px] text-slate-400 font-mono">{{ c.customerNumber }} &middot; {{ c.branch?.name }}</p>
            </div>
          </button>
        </div>
      </div>

      <!-- Step 2: loan details, once a customer is chosen -->
      <ng-container *ngIf="selectedCustomer">
        <div class="flex items-center gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40">
          <div class="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-white font-bold text-sm shrink-0 uppercase">
            {{ selectedCustomer.firstName?.charAt(0) }}{{ selectedCustomer.lastName?.charAt(0) }}
          </div>
          <div class="flex-1 min-w-0">
            <p class="text-sm font-bold text-slate-900 dark:text-white">{{ selectedCustomer.firstName }} {{ selectedCustomer.lastName }}</p>
            <p class="text-[10px] text-slate-400 font-mono">{{ selectedCustomer.customerNumber }} &middot; {{ selectedCustomer.branch?.name }}</p>
          </div>
          <button type="button" (click)="clearCustomer()" class="text-xs font-bold text-primary-600 hover:text-primary-700">{{ 'GLOBAL_LOANS.MODAL.CHANGE_BTN' | translate }}</button>
        </div>

        <div class="form-group">
          <label>{{ 'LOAN_APPLICATION.PRODUCT' | translate }} <span class="text-red-500">*</span></label>

          <div *ngIf="loanProducts.length === 0" class="text-center py-6 text-slate-400 text-sm">
            <i class="pi pi-file text-2xl mb-2 block"></i>
            {{ 'LOAN_APPLICATION.NO_PRODUCTS' | translate }}
          </div>

          <div *ngIf="loanProducts.length > 0" class="grid grid-cols-1 gap-2 max-h-52 overflow-y-auto modal-scrollbar pr-1">
            <button *ngFor="let p of loanProducts" type="button"
                    (click)="onProductChange(p.id)"
                    class="flex items-center gap-3 p-3 rounded-xl border-2 text-left transition-all"
                    [class.border-primary-500]="productId === p.id"
                    [class.bg-primary-50]="productId === p.id"
                    [class.dark:bg-primary-900\/20]="productId === p.id"
                    [class.border-slate-200]="productId !== p.id"
                    [class.dark:border-slate-700]="productId !== p.id"
                    [class.hover:border-primary-300]="productId !== p.id">
              <div class="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 bg-red-50 dark:bg-red-900/30 text-red-600 dark:text-red-400">
                <i class="pi pi-file text-sm"></i>
              </div>
              <div class="flex-1 min-w-0">
                <p class="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">{{ p.productName }}</p>
                <div class="flex items-center gap-2 mt-0.5 flex-wrap">
                  <span class="font-mono text-[10px] text-primary-600 bg-primary-50 dark:bg-primary-900/30 px-1.5 py-0.5 rounded">{{ 'DROPDOWN_VALUES.LOAN_TYPES.' + p.productCode | translate }}</span>
                  <span class="text-[10px] text-slate-400">{{ p.interestRate }}% p.a.</span>
                  <span class="text-[10px] text-slate-400">{{ formatAmountRange(p.minLoanAmount, p.maxLoanAmount) }}</span>
                </div>
              </div>
              <i *ngIf="productId === p.id" class="pi pi-check-circle text-primary-500 text-lg shrink-0"></i>
            </button>
          </div>
        </div>

        <div *ngIf="selectedLoanProduct"
             class="rounded-2xl border border-primary-200 dark:border-primary-800/50 bg-primary-50/60 dark:bg-primary-900/10 p-4 animate-fade-in-up">
          <p class="text-[10px] font-bold text-primary-600 uppercase tracking-widest mb-3 flex items-center gap-2">
            <i class="pi pi-info-circle text-[10px]"></i> {{ 'LOAN_APPLICATION.PRODUCT_CONFIG_BANNER' | translate: { code: selectedLoanProduct.productName } }}
          </p>
          <div class="grid grid-cols-3 gap-3 text-xs">
            <div>
              <p class="text-slate-400 font-medium">{{ 'LOAN_APPLICATION.INTEREST_RATE' | translate }}</p>
              <p class="font-bold text-slate-800 dark:text-slate-200">{{ selectedLoanProduct.interestRate }}% p.a.</p>
            </div>
            <div>
              <p class="text-slate-400 font-medium">{{ 'LOAN_APPLICATION.AMOUNT_RANGE' | translate }}</p>
              <p class="font-bold text-slate-800 dark:text-slate-200">{{ formatAmountRange(selectedLoanProduct.minLoanAmount, selectedLoanProduct.maxLoanAmount) }}</p>
            </div>
            <div>
              <p class="text-slate-400 font-medium">{{ 'LOAN_APPLICATION.TERM_RANGE' | translate }}</p>
              <p class="font-bold text-slate-800 dark:text-slate-200">{{ formatTenureRange(selectedLoanProduct.minTenureMonths, selectedLoanProduct.maxTenureMonths) }}</p>
            </div>
          </div>
        </div>

        <div class="grid grid-cols-2 gap-3">
          <div class="form-group">
            <label>{{ 'LOAN_APPLICATION.REQUESTED_AMOUNT' | translate }} <span class="text-red-500">*</span></label>
            <input type="number" [(ngModel)]="requestedAmount" placeholder="0.00" />
            <p *ngIf="loanAmountRangeError" class="text-xs text-red-500 mt-1">{{ loanAmountRangeError }}</p>
          </div>
          <div class="form-group">
            <label>{{ 'LOAN_APPLICATION.TERM_MONTHS' | translate }} <span class="text-red-500">*</span></label>
            <input type="number" [(ngModel)]="termInMonths" />
            <p *ngIf="loanTermRangeError" class="text-xs text-red-500 mt-1">{{ loanTermRangeError }}</p>
          </div>
        </div>

        <div class="form-group">
          <label>{{ 'LOAN_APPLICATION.NOTES' | translate }} <span class="text-slate-400 font-normal text-[10px] ml-1">{{ 'COMMON.FORM.OPTIONAL' | translate }}</span></label>
          <textarea [(ngModel)]="notes" rows="2" [placeholder]="'LOAN_APPLICATION.NOTES_PLACEHOLDER' | translate"></textarea>
        </div>

        <div class="form-group">
          <label>{{ 'LOAN_APPLICATION.DOCUMENTS' | translate }} <span class="text-slate-400 font-normal text-[10px] ml-1">{{ 'COMMON.FORM.OPTIONAL' | translate }}</span></label>
          <app-attachment-picker context="loans" [attachments]="documents" (attachmentsChange)="documents = $event"
                                  placeholder="{{ 'LOAN_APPLICATION.DOCUMENTS_PLACEHOLDER' | translate }}"></app-attachment-picker>
        </div>

        <div class="flex items-start gap-2.5 rounded-xl border border-blue-100 dark:border-blue-900/40 bg-blue-50 dark:bg-blue-900/20 px-4 py-3">
          <i class="pi pi-info-circle text-blue-600 dark:text-blue-400 mt-0.5 shrink-0 text-sm"></i>
          <p class="text-xs text-blue-700 dark:text-blue-300 leading-relaxed">
            {{ 'GLOBAL_LOANS.MODAL.INFO_BANNER' | translate }}
          </p>
        </div>
      </ng-container>
    </div>

    <div *ngIf="selectedCustomer" class="px-6 py-4 border-t border-slate-100 dark:border-slate-800 flex justify-end gap-3">
      <button type="button" (click)="closeCreateModal()" class="btn-secondary px-4 py-2 text-sm">{{ 'COMMON.CANCEL' | translate }}</button>
      <button type="button" (click)="submitLoan()" [disabled]="isSubmitting || !canSubmit()" class="btn-primary px-5 py-2 text-sm gap-2">
        <i *ngIf="isSubmitting" class="pi pi-spin pi-spinner text-xs"></i>
        {{ (isSubmitting ? 'LOAN_APPLICATION.SUBMITTING' : 'LOAN_APPLICATION.SUBMIT_BTN') | translate }}
      </button>
    </div>
  </div>
</div>
  `,
})
export class GlobalLoansComponent implements OnInit, OnDestroy {
  private authService = inject(AuthService);
  private http = inject(HttpClient);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private msg = inject(MessageService);
  private translate = inject(TranslateService);
  private globalSettings = inject(GlobalSettingsService);
  readonly cdr = inject(ChangeDetectorRef);
  private destroy$ = new Subject<void>();
  private searchSubject = new Subject<string>();
  private customerSearch$ = new Subject<string>();

  readonly formatEnumLabel = formatEnumLabel;
  isPlatformViewer = false;
  isBranchScoped = false;
  myBankId: string | null = null;
  myBranchId: string | null = null;
  selectedBankId: string | null = null;
  selectedBranchId: string | null = null;
  activeStatus = '';
  loanTypeFilter = '';
  loanTypeOptions: string[] = [];

  branchFilterBankId(): string | null {
    return this.isPlatformViewer ? this.selectedBankId : this.myBankId;
  }

  readonly statusFilters = [
    { label: 'GLOBAL_LOANS.STATUS_ALL', value: '' },
    { label: 'DASHBOARD.LOAN_STATUS.PENDING', value: 'PENDING' },
    { label: 'DASHBOARD.LOAN_STATUS.APPROVED', value: 'APPROVED' },
    { label: 'DASHBOARD.LOAN_STATUS.DISBURSED', value: 'DISBURSED' },
    { label: 'DASHBOARD.LOAN_STATUS.REJECTED', value: 'REJECTED' },
  ];

  state = { data: [] as any[], limit: this.globalSettings.getDefaultPageSize(), offset: 0, hasMore: true, isLoading: false, searchQuery: '', total: 0 };

  // Create-modal state
  showCreateModal = false;
  isSubmitting = false;
  createError: string | null = null;
  customerQuery = '';
  customerResults: any[] = [];
  searchingCustomers = false;
  selectedCustomer: any = null;
  loanProducts: any[] = [];
  loanType = '';
  productId: string | null = null;
  selectedLoanProduct: any = null;
  requestedAmount: number | null = null;
  interestRate: number | null = null;
  termInMonths: number | null = null;
  notes = '';
  documents: UploadedAttachment[] = [];

  ngOnInit() {
    const profile = this.authService.getUserProfile();
    this.isPlatformViewer = !profile?.bankId;
    this.myBankId = profile?.bankId ?? null;
    this.isBranchScoped = !!profile?.branchId;
    this.myBranchId = profile?.branchId ?? null;
    if (this.isBranchScoped) this.selectedBranchId = this.myBranchId;

    // Restore filters from the URL — survives a detail-page-and-back trip
    // (BackButtonComponent's Location.back() lands on this exact URL) and a
    // hard refresh (they're literally part of the current URL already).
    const qp = readListFilters(this.route);
    if (qp['search']) this.state.searchQuery = qp['search'];
    if (qp['status']) this.activeStatus = qp['status'];
    if (qp['bankId']) this.selectedBankId = qp['bankId'];
    // A branch-scoped viewer is ALWAYS their own branch — never overridable
    // by a stray/spoofed ?branchId= query param (the backend force-scopes
    // this too via the branch-nested endpoint's URL path, but keeping the
    // frontend state consistent avoids a confusing "picked a different
    // branch that silently still shows my own data" moment).
    if (qp['branchId'] && !this.isBranchScoped) this.selectedBranchId = qp['branchId'];
    if (qp['loanType']) this.loanTypeFilter = qp['loanType'];

    this.searchSubject.pipe(takeUntil(this.destroy$), debounceTime(400), distinctUntilChanged()).subscribe((q) => {
      this.state.searchQuery = q;
      this.persistFilters();
      this.fetch(false);
    });

    this.customerSearch$.pipe(
      takeUntil(this.destroy$), debounceTime(300), distinctUntilChanged(),
    ).subscribe((q) => this.searchCustomers(q));

    this.loadLoanTypeOptions();
    this.fetch(false);
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  private persistFilters() {
    writeListFilters(this.router, this.route, {
      search: this.state.searchQuery,
      status: this.activeStatus,
      bankId: this.selectedBankId,
      branchId: this.selectedBranchId,
      loanType: this.loanTypeFilter,
    });
  }

  setStatusFilter(status: string) {
    this.activeStatus = status;
    this.persistFilters();
    this.fetch(false);
  }

  /** This bank's own configured loan products (same idea as
   * global-accounting.component.ts's loadAccountTypeOptions()) — only
   * available once a bank is in scope, since there's no cross-bank loan
   * products endpoint to enumerate a platform-wide catalog from. */
  private loadLoanTypeOptions() {
    const bankId = this.isPlatformViewer ? this.selectedBankId : this.myBankId;
    if (!bankId) { this.loanTypeOptions = []; this.cdr.detectChanges(); return; }
    this.http.get<any>(`/banks/${bankId}/products?limit=100&offset=0`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => {
          const products: any[] = r.data ?? r ?? [];
          // productCode is captured from the same loan-type dropdown value
          // (e.g. 'PERSONAL_LOAN') that LoanApplicationEntity.loanType stores —
          // see BankProductEntity.productCode's own comment.
          this.loanTypeOptions = [...new Set(products.map((p: any) => p.productCode).filter(Boolean))].sort();
          this.cdr.detectChanges();
        },
        error: () => { this.loanTypeOptions = []; this.cdr.detectChanges(); },
      });
  }

  onLoanTypeFilterChange(v: string) {
    this.loanTypeFilter = v;
    this.persistFilters();
    this.fetch(false);
  }

  onSearch(event: Event) { this.searchSubject.next((event.target as HTMLInputElement).value); }
  onBankFilterChange(bankId: string | null) {
    this.selectedBankId = bankId;
    this.selectedBranchId = null;
    this.loanTypeFilter = '';
    this.persistFilters();
    this.loadLoanTypeOptions();
    this.fetch(false);
  }
  onBranchFilterChange(branchId: string | null) { this.selectedBranchId = branchId; this.persistFilters(); this.fetch(false); }

  hasActiveFilters(): boolean {
    return !!this.state.searchQuery || !!this.activeStatus || !!this.loanTypeFilter
      || !!this.selectedBankId
      || (!this.isBranchScoped && !!this.selectedBranchId);
  }

  clearFilters() {
    this.state.searchQuery = '';
    this.activeStatus = '';
    this.loanTypeFilter = '';
    this.selectedBankId = null;
    // A branch-scoped viewer's branch filter is fixed to their own branch —
    // never actually clearable, matches onBankFilterChange's own scoping.
    if (!this.isBranchScoped) this.selectedBranchId = null;
    this.persistFilters();
    this.loadLoanTypeOptions();
    this.fetch(false);
  }

  fetch(isLoadMore: boolean) {
    if (this.state.isLoading || (isLoadMore && !this.state.hasMore)) return;

    if (!isLoadMore) {
      this.state.offset = 0;
      this.state.data = [];
      this.state.hasMore = true;
    }

    this.state.isLoading = true;
    this.cdr.markForCheck();

    let params = new HttpParams().set('limit', this.state.limit.toString()).set('offset', this.state.offset.toString());
    if (this.state.searchQuery) params = params.set('search', this.state.searchQuery);
    if (this.activeStatus) params = params.set('status', this.activeStatus);
    if (this.loanTypeFilter) params = params.set('loanType', this.loanTypeFilter);

    // A branch-scoped viewer hits the branch-nested endpoint (bankId/
    // branchId come from the URL path there, not query params — see
    // BranchLoansController on the backend) instead of the bank-wide
    // /loans, which assertBankOrPlatformStaff() refuses them on outright.
    let url = '/loans';
    if (this.isBranchScoped && this.myBankId && this.myBranchId) {
      url = `/banks/${this.myBankId}/branches/${this.myBranchId}/loans`;
    } else {
      if (this.selectedBankId) params = params.set('bankId', this.selectedBankId);
      if (this.selectedBranchId) params = params.set('branchId', this.selectedBranchId);
    }

    this.http.get<any>(url, { params })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.state.isLoading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          const data = r.data ?? r ?? [];
          this.state.data = [...this.state.data, ...data];
          this.state.offset += data.length;
          this.state.total = r.total ?? this.state.data.length;
          this.state.hasMore = data.length === this.state.limit && this.state.offset < (r.total ?? 0);
          this.cdr.detectChanges();
        },
        error: () => this.cdr.detectChanges(),
      });
  }

  navigate(loan: any) {
    // /loans/:id is shared between the bank-wide /loans list and this same
    // component rendered branch-scoped at /branch/loans (see app.routes.ts) —
    // `from` tells the sidebar which of the two nav items to keep highlighted
    // once we're on the detail page, since neither route is a literal prefix
    // of the other (see LayoutComponent.isItemActive()).
    this.router.navigate(['/loans', loan.id], { queryParams: { from: this.isBranchScoped ? 'branch-loans' : 'loans' } });
  }

  loanTypeLabel(loan: any): string {
    return loan.product?.productName || formatEnumLabel(loan.loanType);
  }

  // ── Create modal ────────────────────────────────────────────────────────

  openCreateModal() {
    this.resetCreateForm();
    this.showCreateModal = true;
    this.cdr.markForCheck();
  }

  closeCreateModal() {
    this.showCreateModal = false;
    this.resetCreateForm();
    this.cdr.markForCheck();
  }

  private resetCreateForm() {
    this.createError = null;
    this.customerQuery = '';
    this.customerResults = [];
    this.selectedCustomer = null;
    this.loanProducts = [];
    this.loanType = '';
    this.productId = null;
    this.selectedLoanProduct = null;
    this.requestedAmount = null;
    this.interestRate = null;
    this.termInMonths = null;
    this.notes = '';
    this.documents = [];
  }

  onCustomerSearch(q: string) { this.customerSearch$.next(q); }

  private searchCustomers(q: string) {
    if (!q || q.trim().length < 2) {
      this.customerResults = [];
      this.cdr.markForCheck();
      return;
    }
    this.searchingCustomers = true;
    let params = new HttpParams().set('search', q.trim()).set('limit', '8').set('offset', '0');
    // Same branch-nested swap as fetch() above — the flat /customers list
    // is bank-wide-staff-only (assertBankOrPlatformStaff), so a
    // branch-scoped viewer originating a loan here needs the branch-nested
    // endpoint instead, same one /branch/customers itself already uses.
    let url = '/customers';
    if (this.isBranchScoped && this.myBankId && this.myBranchId) {
      url = `/banks/${this.myBankId}/branches/${this.myBranchId}/customers`;
    } else if (this.selectedBankId) {
      params = params.set('bankId', this.selectedBankId);
    }
    this.http.get<any>(url, { params })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.searchingCustomers = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (r) => { this.customerResults = r.data ?? r ?? []; this.cdr.markForCheck(); },
        error: () => { this.customerResults = []; },
      });
  }

  selectCustomer(c: any) {
    this.selectedCustomer = c;
    this.customerResults = [];
    this.loadLoanProducts(c.bankId);
    this.cdr.markForCheck();
  }

  clearCustomer() {
    this.selectedCustomer = null;
    this.customerQuery = '';
    this.loanProducts = [];
    this.cdr.markForCheck();
  }

  private loadLoanProducts(bankId: string) {
    this.http.get<any>(`/banks/${bankId}/products?limit=100&offset=0`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => {
          this.loanProducts = (r.data ?? r ?? []).filter((p: any) => p.isActive);
          this.cdr.markForCheck();
        },
        error: () => { this.loanProducts = []; },
      });
  }

  onProductChange(productId: string) {
    const product = this.loanProducts.find((p) => p.id === productId);
    this.selectedLoanProduct = product ?? null;
    if (product) {
      this.productId = product.id;
      this.interestRate = product.interestRate;
      this.loanType = product.productCode;
      this.cdr.markForCheck();
    }
  }

  get loanAmountRangeError(): string | null {
    const p = this.selectedLoanProduct;
    if (!p || this.requestedAmount == null) return null;
    if (p.minLoanAmount != null && this.requestedAmount < Number(p.minLoanAmount)) return `Minimum ₹${p.minLoanAmount} for this product.`;
    if (p.maxLoanAmount != null && this.requestedAmount > Number(p.maxLoanAmount)) return `Maximum ₹${p.maxLoanAmount} for this product.`;
    return null;
  }

  get loanTermRangeError(): string | null {
    const p = this.selectedLoanProduct;
    if (!p || this.termInMonths == null) return null;
    // Both bounds are optional on a product — a null bound means "no limit
    // configured", never a limit of zero. Without the != null guard,
    // Number(null) coerces to 0 and every term would incorrectly fail the
    // ">" check for a product with no configured maximum.
    if (p.minTenureMonths != null && this.termInMonths < Number(p.minTenureMonths)) return `Minimum ${p.minTenureMonths} months for this product.`;
    if (p.maxTenureMonths != null && this.termInMonths > Number(p.maxTenureMonths)) return `Maximum ${p.maxTenureMonths} months for this product.`;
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

  /** Same fallback handling as formatAmountRange(), for tenure bounds. */
  formatTenureRange(min: number | null | undefined, max: number | null | undefined): string {
    const unit = this.translate.instant('BANK_DETAIL.PRODUCTS.METRICS.MONTHS');
    if (min != null && max != null) return `${min}–${max} ${unit}`;
    if (min != null) return `${min}+ ${unit}`;
    if (max != null) return `Up to ${max} ${unit}`;
    return 'Flexible';
  }

  canSubmit(): boolean {
    // Just a structural "must be positive" floor — the REAL minimum (which
    // varies per product, and may not exist at all) is enforced separately
    // via loanAmountRangeError/loanTermRangeError below. A hardcoded >= 1000
    // / >= 6 here used to silently override a product's own (possibly
    // lower, or unconfigured) bounds.
    return !!(this.selectedCustomer && this.productId && this.loanType && this.requestedAmount && this.requestedAmount >= 1
      && this.interestRate && this.interestRate > 0 && this.termInMonths && this.termInMonths >= 1
      && !this.loanAmountRangeError && !this.loanTermRangeError);
  }

  submitLoan() {
    if (!this.canSubmit() || !this.selectedCustomer) return;
    this.isSubmitting = true;
    this.createError = null;

    const payload: any = {
      customerId: this.selectedCustomer.id,
      bankId: this.selectedCustomer.bankId,
      branchId: this.selectedCustomer.branchId,
      loanType: this.loanType,
      requestedAmount: this.requestedAmount,
      interestRate: this.interestRate,
      termInMonths: this.termInMonths,
      notes: this.notes?.trim() || undefined,
      productId: this.productId,
      documents: this.documents,
    };

    this.http.post<any>('/loans/onboarding/initiate', payload)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isSubmitting = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res: any) => {
          this.msg.add({
            severity: 'success',
            summary: this.translate.instant(res.status === 'APPROVED' ? 'LOAN_APPLICATION.TOASTS.AUTO_APPROVED' : 'LOAN_APPLICATION.TOASTS.APPLICATION_SUBMITTED'),
            detail: res.message,
          });
          this.closeCreateModal();
          this.fetch(false);
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.createError = m || this.translate.instant('LOAN_APPLICATION.TOASTS.SUBMIT_FAILED');
          this.cdr.detectChanges();
        },
      });
  }
}
