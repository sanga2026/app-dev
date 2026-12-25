import { CustomFieldsInputsComponent } from '../../shared/components/custom-fields/custom-fields-inputs/custom-fields-inputs.component';
import { activeDefs, buildCustomFieldsGroup, customFieldsPayload } from '../../shared/components/custom-fields/custom-fields.util';
import { CustomFieldsService } from '../../shared/services/custom-fields.service';
import { CustomFieldDefinition } from '../../shared/models/custom-field.model';
import {
  Component, Input, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormArray, FormBuilder, FormGroup } from '@angular/forms';
import { Router, ActivatedRoute, RouterModule } from '@angular/router';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { MessageService } from 'primeng/api';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { AuthService } from '../auth/auth.service';
import { RealtimeService } from '../../core/services/realtime.service';
import { GlobalSettingsService } from '../../core/services/global-settings.service';
import { readListFilters, writeListFilters } from '../../core/utils/list-filter-sync.util';
import { getLoanTenureUnit, LoanTenureUnit } from '../../shared/utils/format.util';
import { HasPermissionDirective } from '../../shared/directives/has-permission.directive';
import { InfiniteScrollDirective } from '../../shared/directives/infinite-scroll.directive';
import { LoadingSkeletonComponent } from '../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { BankFilterComponent } from '../../shared/components/ui/bank-filter/bank-filter.component';
import { BranchFilterComponent } from '../../shared/components/ui/branch-filter/branch-filter.component';
import { accountTypeLabel } from '../../shared/constants/account-type-options.constant';
import { AttachmentPickerComponent } from '../../shared/components/attachment-picker/attachment-picker.component';
import { UploadedAttachment } from '../../shared/models/attachment.model';
import { RecordCountComponent } from '../../shared/components/ui/record-count/record-count.component';
import { SearchSelectComponent, SearchSelectOption } from '../../shared/components/ui/search-select/search-select.component';
import { TenureOrDateInputComponent } from '../../shared/components/ui/tenure-or-date-input/tenure-or-date-input.component';
import { ButtonComponent } from '../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../shared/components/ui/modal-shell/modal-shell.component';
import { LoanGuarantorsInputComponent, mapGuarantorRowsForSubmit } from '../../shared/components/ui/loan-guarantors-input/loan-guarantors-input.component';
import { TransliterationService } from '../../core/services/transliteration.service';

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
  imports: [
    CustomFieldsInputsComponent,CommonModule, FormsModule, ReactiveFormsModule, TranslateModule, RouterModule, HasPermissionDirective, InfiniteScrollDirective, LoadingSkeletonComponent, BankFilterComponent, BranchFilterComponent, AttachmentPickerComponent, RecordCountComponent, SearchSelectComponent, TenureOrDateInputComponent, ButtonComponent, ModalShellComponent, LoanGuarantorsInputComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './global-loans.component.html',
})
export class GlobalLoansComponent implements OnInit, OnDestroy {
  /** Supplies the script form of a nominee/guarantor name on submit. */
  private readonly translit = inject(TransliterationService);

  // Set when embedded as Branch Detail's "Loans" tab (see
  // BranchDetailComponent) instead of routed at /loans — pins the view to
  // one specific branch and hides the bank/branch pickers, reusing the same
  // isPlatformViewer/isBranchScoped flags a real branch-scoped VIEWER
  // already drives those off of.
  @Input() lockedBankId: string | null = null;
  @Input() lockedBranchId: string | null = null;

  /** True when embedded as a tab (see doc comment above) rather than routed
   * as its own page — drives the heading tier: a real standalone page keeps
   * .page-title, but embedded as a tab this is a section within someone
   * else's detail page and must read at .section-title like every other
   * tab heading in the app. */
  get isEmbedded(): boolean {
    return !!(this.lockedBankId || this.lockedBranchId);
  }

  private authService = inject(AuthService);
  private http = inject(HttpClient);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private msg = inject(MessageService);
  private translate = inject(TranslateService);
  private realtimeService = inject(RealtimeService);
  private globalSettings = inject(GlobalSettingsService);
  readonly cdr = inject(ChangeDetectorRef);
  private fb = inject(FormBuilder);
  private customFieldsSvc = inject(CustomFieldsService);
  private destroy$ = new Subject<void>();
  private searchSubject = new Subject<string>();
  private customerSearch$ = new Subject<string>();

  accountTypeLabel(value: string | null | undefined): string { return accountTypeLabel(value, this.translate); }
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
    { label: 'DASHBOARD.LOAN_STATUS.CLOSED', value: 'CLOSED' },
    { label: 'DASHBOARD.LOAN_STATUS.REJECTED', value: 'REJECTED' },
    // A branch taking its own application back, which is NOT a rejection —
    // see MakerCheckerService.withdrawRequest(). Its own filter because
    // "what did we withdraw and why" is a question a manager actually asks.
    { label: 'DASHBOARD.LOAN_STATUS.WITHDRAWN', value: 'WITHDRAWN' },
  ];

  // app-search-select renders opt.label verbatim (no translate pipe inside
  // the component), so these pre-resolve the i18n keys above the same way
  // BankFilterComponent's own option lists already do.
  get statusSelectOptions(): SearchSelectOption[] {
    return this.statusFilters.map((f) => ({ value: f.value, label: this.translate.instant(f.label) }));
  }

  get loanTypeSelectOptions(): SearchSelectOption[] {
    return [
      { value: '', label: this.translate.instant('GLOBAL_LOANS.ALL_LOAN_TYPES') },
      ...this.loanTypeOptions.map((t) => ({ value: t, label: this.accountTypeLabel(t) })),
    ];
  }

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
  // Staff pick the repayment DUE DATE directly (dueDate, below) rather than
  // counting out days/weeks/months by hand — same UX as the Apply-for-Loan
  // modal reached from a customer's own profile (customer-accounts.component.ts,
  // see syncTermFromDueDate()'s own doc comment there for the full design).
  // termInMonths is kept as the real field (still what's validated against
  // the product's min/maxTenureMonths and sent to the backend, unchanged)
  // but is now DERIVED from dueDate via onDueDateChange(), never typed directly.
  termInMonths: number | null = null;
  dueDate: string | null = null;
  notes = '';
  documents: UploadedAttachment[] = [];
  /** Surety/guarantors — mandatory unless the selected product is Loan
   * Against Deposit (see isLoanAgainstDeposit), same rule as
   * customer-accounts.component.ts's identical loanGuarantorsArray. */
  loanGuarantors: FormArray = this.fb.array([]);

  get isLoanAgainstDeposit(): boolean {
    return this.selectedLoanProduct?.accountType === 'LOAN_AGAINST_DEPOSIT';
  }

  /** Today+1 in the yyyy-MM-dd shape a native `<input type="date">` needs. */
  get minDueDateIso(): string {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.toISOString().slice(0, 10);
  }

  get loanTenureUnit(): LoanTenureUnit {
    return getLoanTenureUnit(this.selectedLoanProduct?.compoundingFreq);
  }

  /** Same conversion as customer-accounts.component.ts's termFromDueDate() —
   * see that method's doc comment for why MONTHS rounds to the nearest
   * whole calendar month. */
  private termFromDueDate(dueDateStr: string): number | null {
    const target = new Date(dueDateStr + 'T00:00:00');
    if (isNaN(target.getTime())) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const diffDays = Math.round((target.getTime() - today.getTime()) / 86400000);
    if (diffDays <= 0) return null;
    if (this.loanTenureUnit === 'DAYS') return diffDays;
    if (this.loanTenureUnit === 'WEEKS') return Math.max(1, Math.round(diffDays / 7));
    let months = (target.getFullYear() - today.getFullYear()) * 12 + (target.getMonth() - today.getMonth());
    const dayDiff = target.getDate() - today.getDate();
    if (dayDiff > 15) months += 1;
    else if (dayDiff < -15) months -= 1;
    return Math.max(months, 1);
  }

  /** Bound to the due-date input's (ngModelChange) — also re-run from
   * onProductChange() since the unit depends on whichever product is
   * selected. */
  onDueDateChange(dueDateStr: string | null) {
    this.dueDate = dueDateStr;
    this.termInMonths = dueDateStr ? this.termFromDueDate(dueDateStr) : null;
    this.cdr.markForCheck();
  }

  /** Staff-facing "≈ N days/weeks/months" caption under the due-date field —
   * see customer-accounts.component.ts's identical approxTermLabel for why
   * this mirrors termInMonths back rather than being a second source of truth. */
  get approxTermLabel(): string | null {
    if (!this.termInMonths) return null;
    const unit = this.translate.instant(
      this.loanTenureUnit === 'DAYS' ? 'LOAN_APPLICATION.UNIT_DAYS'
        : this.loanTenureUnit === 'WEEKS' ? 'LOAN_APPLICATION.UNIT_WEEKS'
        : 'LOAN_APPLICATION.UNIT_MONTHS',
    );
    return this.translate.instant('LOAN_APPLICATION.APPROX_TERM_LABEL', { term: this.termInMonths, unit });
  }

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

    // Embedded-in-Branch-Detail override — takes final precedence over
    // whatever the profile/query-params resolved above.
    if (this.lockedBankId) {
      this.isPlatformViewer = false;
      this.isBranchScoped = true;
      this.myBankId = this.lockedBankId;
      this.selectedBankId = this.lockedBankId;
      this.selectedBranchId = this.lockedBranchId;
    }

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
    this.loadStats();

    this.realtimeService.onResource('loans')
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe((event) => {
        if (this.isBranchScoped) {
          if (!event.branchId || event.branchId === this.myBranchId) { this.fetch(false); this.loadStats(); }
        } else if (!event.bankId || event.bankId === this.selectedBankId || !this.selectedBankId) {
          this.fetch(false); this.loadStats();
        }
      });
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
    // account-products (AccountProductEntity), not the legacy bank-products
    // catalog — LoanApplicationEntity.loanType is always set server-side from
    // product.accountType (loan-onboarding.controller.ts), never from a
    // BankProductEntity.productCode, which can carry a subtype suffix (e.g.
    // "PERSONAL_LOAN_2") that would never match a real loanType value.
    this.http.get<any>(`/banks/${bankId}/account-products?activeOnly=true`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => {
          const products: any[] = (r.data ?? r ?? []).filter((p: any) => p.productCategory === 'LOAN');
          this.loanTypeOptions = [...new Set(products.map((p: any) => p.accountType).filter(Boolean))].sort();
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
    this.loadStats();
  }
  onBranchFilterChange(branchId: string | null) { this.selectedBranchId = branchId; this.persistFilters(); this.fetch(false); this.loadStats(); }

  /**
   * Tiles above the list: how many loans sit in each stage, and what is
   * still owed on the paid-out ones. Counts follow the bank/branch picked,
   * not the status filter, so every tile keeps its number while you click
   * between them. One call; refreshed on live loan changes.
   */
  statTiles: { status: string; label: string; icon: string; tone: string; count: number; amount: number | null }[] = [];
  statsTotal = 0;
  private statsSeq = 0;
  loadStats() {
    if (this.isPlatformViewer && !this.selectedBankId) { this.statTiles = []; this.cdr.markForCheck(); return; }
    let params = new HttpParams();
    if (!this.isBranchScoped) {
      if (this.selectedBankId) params = params.set('bankId', this.selectedBankId);
      if (this.selectedBranchId) params = params.set('branchId', this.selectedBranchId);
    }
    const seq = ++this.statsSeq;
    this.http.get<any>('/loans/onboarding/stats', { params })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => {
          if (seq !== this.statsSeq) return;
          const rows: any[] = (r?.data ?? r)?.vaultSummary ?? [];
          const by = (st: string) => rows.find((x) => x.status === st) ?? { count: 0, totalPortfolio: 0, outstanding: 0 };
          const tile = (status: string, icon: string, tone: string, money: 'asked' | 'owed') => {
            const row = by(status);
            return { status, label: 'DASHBOARD.LOAN_STATUS.' + status, icon, tone, count: row.count,
                     amount: money === 'owed' ? row.outstanding : row.totalPortfolio };
          };
          this.statTiles = [
            tile('PENDING', 'pi-hourglass', 'amber', 'asked'),
            tile('APPROVED', 'pi-check-circle', 'blue', 'asked'),
            tile('DISBURSED', 'pi-wallet', 'emerald', 'owed'),
            tile('CLOSED', 'pi-lock', 'slate', 'asked'),
            tile('REJECTED', 'pi-times-circle', 'rose', 'asked'),
          ];
          this.statsTotal = rows.reduce((a, x) => a + (x.count || 0), 0);
          this.cdr.markForCheck();
        },
        error: () => { if (seq === this.statsSeq) { this.statTiles = []; this.cdr.markForCheck(); } },
      });
  }

  /** A tile filters the list to its stage; clicking the chosen one again shows all. */
  pickStatTile(status: string) { this.setStatusFilter(this.activeStatus === status ? '' : status); }
  trackTile = (_: number, t: { status: string }) => t.status;
  readonly toneClass: Record<string, string> = {
    amber: 'bg-amber-50 text-amber-600 dark:bg-amber-900/30 dark:text-amber-300',
    blue: 'bg-primary-50 text-primary-600 dark:bg-primary-900/30 dark:text-primary-300',
    emerald: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-300',
    slate: 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-300',
    rose: 'bg-rose-50 text-rose-600 dark:bg-rose-900/30 dark:text-rose-300',
  };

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
    return loan.product?.productName || this.accountTypeLabel(loan.loanType);
  }

  /** A DAILY/WEEKLY-accrual loan's tenure is entered and stored in that same
   * unit, not months — same reasoning as loan-application-detail's own
   * loanTenureUnit getter (see getLoanTenureUnit()'s doc comment). This list
   * has one row per loan rather than one loan in scope, so it's a per-row
   * function instead of a single getter. `interestAccrualFrequency` is the
   * loan's own locked frequency once disbursed; a still-pending/approved row
   * has nothing locked yet, so falls back to the live product's frequency. */
  tenureLabelKey(loan: any): string {
    const unit = getLoanTenureUnit(loan.interestAccrualFrequency ?? loan.product?.interestAccrualFrequency);
    return unit === 'DAYS' ? 'MY_TASKS.TENURE_DAYS' : unit === 'WEEKS' ? 'MY_TASKS.TENURE_WEEKS' : 'MY_TASKS.TENURE_MONTHS';
  }

  /** Same branch-scoped-vs-admin route split navigate() itself uses above. */
  customerLink(loan: any): any[] {
    return this.isBranchScoped
      ? ['/branch/customers', loan.customerId]
      : ['/banks', loan.bankId, 'branches', loan.branchId, 'customers', loan.customerId];
  }

  branchLink(loan: any): any[] | null {
    if (this.isBranchScoped || !loan.bankId || !loan.branchId) return null;
    return ['/banks', loan.bankId, 'branches', loan.branchId];
  }

  bankLink(loan: any): any[] | null {
    if (!this.isPlatformViewer || !loan.bankId) return null;
    return ['/banks', loan.bankId];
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
    this.dueDate = null;
    this.notes = '';
    this.documents = [];
    this.loanGuarantors.clear();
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

  // The customer's bank's own custom fields for loans.
  loanCustomDefs: CustomFieldDefinition[] = [];
  loanCustomGroup: FormGroup | null = null;
  private loadLoanCustomFields(bankId: string | null) {
    this.loanCustomDefs = []; this.loanCustomGroup = null;
    if (!bankId) return;
    this.customFieldsSvc.getAll('LOAN').pipe(takeUntil(this.destroy$)).subscribe({
      next: (defs) => {
        this.loanCustomDefs = activeDefs((defs ?? []).filter((d) => d.bankId === null || d.bankId === bankId));
        this.loanCustomGroup = this.loanCustomDefs.length ? buildCustomFieldsGroup(this.fb, this.loanCustomDefs) : null;
        this.cdr.detectChanges();
      },
    });
  }

  selectCustomer(c: any) {
    this.selectedCustomer = c;
    this.loadLoanCustomFields(c?.bankId ?? null);
    this.customerResults = [];
    // Guarantor names follow the customer's branch's data entry setting.
    this.translit.useBranch(c.branchId ?? null);
    this.loadLoanProducts(c.bankId);
    this.cdr.markForCheck();
  }

  clearCustomer() {
    this.selectedCustomer = null;
    this.customerQuery = '';
    this.loanProducts = [];
    this.cdr.markForCheck();
  }

  // account-products (AccountProductEntity) — /loans/onboarding/initiate
  // only ever validates productId against THIS catalog (loan-onboarding.
  // controller.ts's accountProductRepo.findOne()), so submitting an id from
  // the old bank-products catalog always 400s with "Selected loan product
  // was not found for this bank." regardless of anything else on the form.
  // Matches customer-accounts.component.ts's own loadLoanProducts() exactly.
  private loadLoanProducts(bankId: string) {
    this.http.get<any>(`/banks/${bankId}/account-products?activeOnly=true`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => {
          this.loanProducts = (r.data ?? r ?? []).filter((p: any) => p.isActive && p.productCategory === 'LOAN');
          this.cdr.markForCheck();
        },
        error: () => { this.loanProducts = []; },
      });
  }

  /** Loan Product as a search-with-suggestions field — see customer-accounts.
   * component.ts's identical loanProductOptions getter for why (replaces a
   * scrolling card list that had its own nested scroll region). */
  get loanProductOptions(): SearchSelectOption[] {
    return this.loanProducts.map((p) => ({
      value: p.id,
      label: p.productName,
      sublabel: `${this.translate.instant('DROPDOWN_VALUES.LOAN_TYPES.' + p.accountType)} · ${p.interestRate}% p.a. · ${this.formatAmountRange(p.minLoanAmount, p.maxLoanAmount)}`,
    }));
  }

  onProductChange(productId: string) {
    const product = this.loanProducts.find((p) => p.id === productId);
    this.selectedLoanProduct = product ?? null;
    if (product) {
      this.productId = product.id;
      this.interestRate = product.interestRate;
      // accountType (PERSONAL_LOAN/HOME_LOAN/etc.), not productCode — the
      // backend itself derives loanType this same way (see
      // loan-onboarding.controller.ts), and productCode can carry a subtype
      // suffix (e.g. "PERSONAL_LOAN_2") that would never match a real
      // AccountType/translate-key value.
      this.loanType = product.accountType;
      // The tenure unit (days/weeks/months) depends on THIS product's own
      // accrual frequency — re-derive termInMonths from whatever due date is
      // already picked, in the new unit, rather than leaving a stale value.
      if (this.dueDate) this.onDueDateChange(this.dueDate);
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
    // Unit-aware (days/weeks/months) — this used to hardcode "months" even
    // for a DAILY/WEEKLY-accrual product, misdescribing the actual bound.
    const unit = this.loanTenureUnit === 'DAYS' ? 'days' : this.loanTenureUnit === 'WEEKS' ? 'weeks' : 'months';
    if (p.minTenureMonths != null && this.termInMonths < Number(p.minTenureMonths)) return `Minimum ${p.minTenureMonths} ${unit} for this product.`;
    if (p.maxTenureMonths != null && this.termInMonths > Number(p.maxTenureMonths)) return `Maximum ${p.maxTenureMonths} ${unit} for this product.`;
    return null;
  }

  /** "₹min – ₹max", or a sensible fallback when either bound is unconfigured
   * (a product can legitimately have no min/max amount set). */
  formatAmountRange(min: number | null | undefined, max: number | null | undefined): string {
    const fmt = (n: number) => '₹' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 });
    if (min != null && max != null) return `${fmt(min)} – ${fmt(max)}`;
    if (min != null) return `${fmt(min)}+`;
    if (max != null) return this.translate.instant('COMMON.LIMITS.UP_TO', { max: fmt(max) });
    return this.translate.instant('COMMON.LIMITS.NONE');
  }

  /** Same fallback handling as formatAmountRange(), for tenure bounds.
   * Unit-aware (days/weeks/months) — this used to hardcode "months" even for
   * a DAILY/WEEKLY-accrual product, same pre-existing gap as loanTermRangeError. */
  formatTenureRange(min: number | null | undefined, max: number | null | undefined): string {
    const unit = this.translate.instant(
      this.loanTenureUnit === 'DAYS' ? 'BANK_DETAIL.PRODUCTS.METRICS.DAYS'
        : this.loanTenureUnit === 'WEEKS' ? 'BANK_DETAIL.PRODUCTS.METRICS.WEEKS'
        : 'BANK_DETAIL.PRODUCTS.METRICS.MONTHS',
    );
    if (min != null && max != null) return `${min}–${max} ${unit}`;
    if (min != null) return `${min}+ ${unit}`;
    if (max != null) return `Up to ${max} ${unit}`;
    return 'Flexible';
  }

  /** Mirrors LoanOnboardingController.validateGuarantors() — mandatory
   * unless Loan Against Deposit, and the sum must equal requestedAmount.
   * Only a client-side pre-check; the backend re-validates authoritatively. */
  get guarantorsValid(): boolean {
    if (this.isLoanAgainstDeposit) return true;
    if (this.loanGuarantors.length === 0 || this.loanGuarantors.invalid) return false;
    const total = this.loanGuarantors.controls.reduce((sum, c) => sum + (Number(c.get('guaranteedAmount')?.value) || 0), 0);
    return Math.abs(total - Number(this.requestedAmount ?? 0)) <= 0.01;
  }

  canSubmit(): boolean {
    // Just a structural "must be positive" floor — the REAL minimum (which
    // varies per product, and may not exist at all) is enforced separately
    // via loanAmountRangeError/loanTermRangeError below. A hardcoded >= 1000
    // / >= 6 here used to silently override a product's own (possibly
    // lower, or unconfigured) bounds.
    return !!(this.selectedCustomer && this.productId && this.loanType && this.requestedAmount && this.requestedAmount >= 1
      && this.interestRate && this.interestRate > 0 && this.termInMonths && this.termInMonths >= 1
      && !this.loanAmountRangeError && !this.loanTermRangeError && this.guarantorsValid);
  }

  submitLoan() {
    if (!this.canSubmit() || !this.selectedCustomer) return;
    if (this.loanCustomGroup?.invalid) {
      this.loanCustomGroup.markAllAsTouched();
      this.createError = this.translate.instant('CUSTOM_FIELD_INPUTS.FIX_ERRORS');
      this.cdr.detectChanges();
      return;
    }
    this.isSubmitting = true;
    this.createError = null;

    const loanCustom = this.loanCustomGroup ? customFieldsPayload(this.loanCustomDefs, this.loanCustomGroup.getRawValue()) : {};
    const payload: any = {
      ...(Object.keys(loanCustom).length ? { customFields: loanCustom } : {}),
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
      guarantors: this.loanGuarantors.length ? mapGuarantorRowsForSubmit(this.loanGuarantors.getRawValue(), this.translit) : undefined,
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
