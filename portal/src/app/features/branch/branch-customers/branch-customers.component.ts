import {
  Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, ActivatedRoute } from '@angular/router';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime } from 'rxjs/operators';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { AuthService } from '../../auth/auth.service';
import { RealtimeService } from '../../../core/services/realtime.service';
import { GlobalSettingsService } from '../../../core/services/global-settings.service';
import { readListFilters, writeListFilters } from '../../../core/utils/list-filter-sync.util';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { InfiniteScrollDirective } from '../../../shared/directives/infinite-scroll.directive';
import { LoadingSkeletonComponent } from '../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { CustomerOnboardModalComponent } from '../../../shared/components/modals/customer-onboard-modal/customer-onboard-modal.component';
import { RecordCountComponent } from '../../../shared/components/ui/record-count/record-count.component';
import { ReferenceListService, DropdownOption } from '../../../core/services/reference-list.service';
import { SearchSelectComponent, SearchSelectOption } from '../../../shared/components/ui/search-select/search-select.component';
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';
import { LocalizedNamePipe } from '../../../shared/pipes/localized-name.pipe';
import { DROPDOWN_OPTIONS } from '../../../shared/constants/dropdown-options.constant';
import { CustomerCountCardsComponent, CustomerCardFilter, CustomerCounts } from '../../../shared/components/customers/customer-count-cards/customer-count-cards.component';

@Component({
  selector: 'app-branch-customers',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, HasPermissionDirective, InfiniteScrollDirective, LoadingSkeletonComponent, CustomerOnboardModalComponent, RecordCountComponent, SearchSelectComponent, ButtonComponent, LocalizedNamePipe, CustomerCountCardsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './branch-customers.component.html',
})
export class BranchCustomersComponent implements OnInit, OnDestroy {
  /** A stored title code ('Mr.') shown in the reader's language. */
  public titleLabel(code: string | null | undefined): string {
    if (!code) return '';
    const opt = DROPDOWN_OPTIONS.TITLES.find((t) => t.value === code);
    return (opt ? this.translate.instant(opt.label) : code) + ' ';
  }

  private authService = inject(AuthService);
  private realtimeService = inject(RealtimeService);
  private http        = inject(HttpClient);
  private globalSettings = inject(GlobalSettingsService);
  private referenceListSvc = inject(ReferenceListService);
  private translate   = inject(TranslateService);
  readonly cdr        = inject(ChangeDetectorRef);
  readonly router     = inject(Router);
  private route       = inject(ActivatedRoute);
  private destroy$    = new Subject<void>();
  private searchTimer: any;

  categoryOptions: DropdownOption[] = [];
  categoryLabel(cat: string | null | undefined): string {
    return this.categoryOptions.find(c => c.value === (cat || 'PUBLIC'))?.label ?? (cat || 'PUBLIC');
  }

  bankId   = '';
  branchId = '';

  customers: any[] = [];
  isLoading  = false;
  hasMore     = false;
  offset      = 0;
  total       = 0;
  readonly limit = this.globalSettings.getDefaultPageSize();
  searchQuery = '';

  kycStatus = '';
  readonly kycStatusFilters = [
    { label: 'COMMON.FILTERS.ALL_KYC_STATUS', value: '' }, { label: 'DROPDOWN_VALUES.KYC.VERIFIED', value: 'VERIFIED' }, { label: 'DROPDOWN_VALUES.KYC.PENDING', value: 'PENDING' },
    { label: 'DROPDOWN_VALUES.KYC.REJECTED', value: 'REJECTED' }, { label: 'DROPDOWN_VALUES.KYC.EXPIRED', value: 'EXPIRED' },
  ];

  get kycStatusSelectOptions(): SearchSelectOption[] {
    return this.kycStatusFilters.map((f) => ({ value: f.value, label: this.translate.instant(f.label) }));
  }

  // Customer active/inactive — a separate axis from KYC status (a customer
  // can be KYC-verified but later deactivated, or KYC-pending and still active).
  statusFilter = '';
  readonly statusFilters = [
    { label: 'COMMON.FILTERS.ALL_STATUS', value: '' }, { label: 'COMMON.ACTIVE', value: 'true' }, { label: 'COMMON.INACTIVE', value: 'false' },
  ];

  get statusSelectOptions(): SearchSelectOption[] {
    return this.statusFilters.map((f) => ({ value: f.value, label: this.translate.instant(f.label) }));
  }

  showCreateModal = false;

  /** Card counts for this branch; "Blocked" = blacklisted or locked. */
  counts: CustomerCounts | null = null;
  flag = '';

  private fetchCounts() {
    if (!this.bankId || !this.branchId) return;
    this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}/customers/counts`).pipe(takeUntil(this.destroy$))
      .subscribe({ next: (r) => { this.counts = r?.data ?? null; this.cdr.detectChanges(); }, error: () => { this.counts = null; } });
  }

  get cardState() { return { status: this.statusFilter, kyc: this.kycStatus, flag: this.flag, search: this.searchQuery }; }

  applyCard(f: CustomerCardFilter) {
    this.searchQuery = '';
    this.statusFilter = f.status;
    this.kycStatus = f.kyc;
    this.flag = f.flag;
    this.persistFilters();
    this.fetch();
  }

  ngOnInit() {
    const p = this.authService.getUserProfile();
    this.bankId   = p?.bankId   || '';
    this.branchId = p?.branchId || '';

    // Restore filters from the URL — survives a detail-page-and-back trip
    // (BackButtonComponent's Location.back() lands on this exact URL) and a
    // hard refresh (they're literally part of the current URL already).
    const qp = readListFilters(this.route);
    if (qp['search']) this.searchQuery = qp['search'];
    if (qp['kycStatus']) this.kycStatus = qp['kycStatus'];
    if (qp['status']) this.statusFilter = qp['status'];
    if (qp['flag']) this.flag = qp['flag'];

    this.fetch();
    this.fetchCounts();
    this.referenceListSvc.options('CUSTOMER_CATEGORY').pipe(takeUntil(this.destroy$)).subscribe((opts) => { this.categoryOptions = opts; this.cdr.detectChanges(); });

    // Live: a customer created/updated anywhere in this branch refreshes the list.
    this.realtimeService.onResource('customers')
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe((event) => {
        if (!event.branchId || event.branchId === this.branchId) { this.fetch(); this.fetchCounts(); }
      });
  }

  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); clearTimeout(this.searchTimer); }

  private persistFilters() {
    writeListFilters(this.router, this.route, { search: this.searchQuery, kycStatus: this.kycStatus, status: this.statusFilter, flag: this.flag });
  }

  setKycStatusFilter(v: string) {
    this.kycStatus = v;
    this.persistFilters();
    this.fetch();
  }

  setStatusFilter(v: string) {
    this.statusFilter = v;
    this.persistFilters();
    this.fetch();
  }

  hasActiveFilters(): boolean {
    return !!this.searchQuery || !!this.kycStatus || !!this.statusFilter || !!this.flag;
  }

  clearFilters() {
    this.searchQuery = '';
    this.kycStatus = '';
    this.statusFilter = '';
    this.flag = '';
    this.persistFilters();
    this.fetch();
  }

  fetch(loadMore = false) {
    if (!loadMore) { this.offset = 0; this.customers = []; }
    this.isLoading = true;
    this.cdr.detectChanges();

    let params = new HttpParams()
      .set('limit', this.limit)
      .set('offset', this.offset)
      .set('search', this.searchQuery);
    if (this.kycStatus) params = params.set('kycStatus', this.kycStatus);
    if (this.statusFilter) params = params.set('isActive', this.statusFilter);
    if (this.flag) params = params.set('flag', this.flag);

    this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}/customers`, { params })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoading = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (r) => {
        const data = r.data ?? r ?? [];
        this.customers = loadMore ? [...this.customers, ...data] : data;
        this.offset += data.length;
        this.hasMore = r.meta ? r.meta.hasMore : data.length === this.limit;
        this.total = r.meta ? r.meta.total : this.customers.length;
        this.cdr.detectChanges();
      }});
  }

  onSearch(q: string) {
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => { this.persistFilters(); this.fetch(); }, 350);
  }

  loadMore() { this.fetch(true); }

  navigate(c: any) {
    this.router.navigate(['/branch', 'customers', c.id], {
      queryParams: { bankId: this.bankId, branchId: this.branchId }
    });
  }

  handleCreated(c: any) { this.customers.unshift(c); this.fetchCounts(); this.cdr.detectChanges(); }
}
