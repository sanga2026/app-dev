import {
  Component, Input, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy,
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
import { RealtimeService } from '../../core/services/realtime.service';
import { GlobalSettingsService } from '../../core/services/global-settings.service';
import { readListFilters, writeListFilters } from '../../core/utils/list-filter-sync.util';
import { HasPermissionDirective } from '../../shared/directives/has-permission.directive';
import { InfiniteScrollDirective } from '../../shared/directives/infinite-scroll.directive';
import { LoadingSkeletonComponent } from '../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { BankFilterComponent } from '../../shared/components/ui/bank-filter/bank-filter.component';
import { BranchFilterComponent } from '../../shared/components/ui/branch-filter/branch-filter.component';
import { accountTypeLabel } from '../../shared/constants/account-type-options.constant';
import { AttachmentPickerComponent } from '../../shared/components/attachment-picker/attachment-picker.component';
import { UploadedAttachment, resolveAttachmentUrl } from '../../shared/models/attachment.model';
import { RecordCountComponent } from '../../shared/components/ui/record-count/record-count.component';
import { SearchSelectComponent, SearchSelectOption } from '../../shared/components/ui/search-select/search-select.component';
import { ButtonComponent } from '../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../shared/components/ui/modal-shell/modal-shell.component';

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
  imports: [CommonModule, FormsModule, TranslateModule, HasPermissionDirective, InfiniteScrollDirective, LoadingSkeletonComponent, BankFilterComponent, BranchFilterComponent, AttachmentPickerComponent, RecordCountComponent, SearchSelectComponent, ButtonComponent, ModalShellComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './global-loans.component.html',
})
export class GlobalLoansComponent implements OnInit, OnDestroy {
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
    { label: 'DASHBOARD.LOAN_STATUS.REJECTED', value: 'REJECTED' },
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

    this.realtimeService.onResource('loans')
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe((event) => {
        if (this.isBranchScoped) {
          if (!event.branchId || event.branchId === this.myBranchId) this.fetch(false);
        } else if (!event.bankId || event.bankId === this.selectedBankId || !this.selectedBankId) {
          this.fetch(false);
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
    return loan.product?.productName || this.accountTypeLabel(loan.loanType);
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
