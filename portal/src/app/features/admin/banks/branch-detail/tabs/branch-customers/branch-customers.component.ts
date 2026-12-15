import { Component, OnInit, OnDestroy, Input, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Router, ActivatedRoute } from '@angular/router';
import { MessageService } from 'primeng/api';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { readListFilters, writeListFilters } from '../../../../../../core/utils/list-filter-sync.util';

// Shared UI & Modals
import { ButtonComponent } from '../../../../../../shared/components/ui/button/button.component';
import { CustomerOnboardModalComponent } from '../../../../../../shared/components/modals/customer-onboard-modal/customer-onboard-modal.component';

// PrimeNG
import { TableModule } from 'primeng/table';
import { TooltipModule } from 'primeng/tooltip';
import { ToastModule } from 'primeng/toast';
import { HasPermissionDirective } from '../../../../..//../shared/directives/has-permission.directive';
import { InfiniteScrollDirective } from '../../../../../../shared/directives/infinite-scroll.directive';
import { GlobalSettingsService } from '../../../../../../core/services/global-settings.service';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { RecordCountComponent } from '../../../../../../shared/components/ui/record-count/record-count.component';
import { ReferenceListService, DropdownOption } from '../../../../../../core/services/reference-list.service';
import { MasterDataService } from '../../../../../../shared/services/master-data.service';
import { SearchSelectComponent, SearchSelectOption } from '../../../../../../shared/components/ui/search-select/search-select.component';
import { LocalizedNamePipe } from '../../../../../../shared/pipes/localized-name.pipe';
import { DROPDOWN_OPTIONS } from '../../../../../../shared/constants/dropdown-options.constant';

interface TabState {
  data: any[]; limit: number; offset: number; hasMore: boolean; isLoading: boolean; searchQuery: string; total: number;
}

@Component({
  selector: 'app-branch-customers',
  standalone: true,
  imports: [LocalizedNamePipe, CommonModule, FormsModule, TableModule, TooltipModule, ToastModule, ButtonComponent,TranslateModule, CustomerOnboardModalComponent,HasPermissionDirective, InfiniteScrollDirective, RecordCountComponent, SearchSelectComponent
  ],
  templateUrl: './branch-customers.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class BranchCustomersComponent implements OnInit, OnDestroy {
  /** A stored title code ('Mr.') shown in the reader's language. */
  public titleLabel(code: string | null | undefined): string {
    if (!code) return '';
    const opt = DROPDOWN_OPTIONS.TITLES.find((t) => t.value === code);
    return (opt ? this.translate.instant(opt.label) : code) + ' ';
  }

  @Input() bankId!: string;
  @Input() branchId!: string;
  @Input() currentLayout: string = 'standard';

  private http = inject(HttpClient);
  private messageService = inject(MessageService);
  private cdr = inject(ChangeDetectorRef);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private translate = inject(TranslateService);
  private globalSettings = inject(GlobalSettingsService);
  private referenceListSvc = inject(ReferenceListService);
  private masterDataSvc = inject(MasterDataService);
  private destroy$ = new Subject<void>();
  private searchSubject = new Subject<string>();

  public customerState: TabState = { data: [], limit: this.globalSettings.getDefaultPageSize(), offset: 0, hasMore: true, isLoading: false, searchQuery: '', total: 0 };
  public showCreateModal = false;
  public categoryOptions: DropdownOption[] = [];
  public categoryLabel(cat: string | null | undefined): string {
    return this.categoryOptions.find(c => c.value === (cat || 'PUBLIC'))?.label ?? (cat || 'PUBLIC');
  }

  // Platform-managed (Master Data > Document Types) — fetched including
  // inactive/retired ones so an older customer's stored code still resolves
  // to a real name instead of falling back to the raw code.
  public documentTypes: any[] = [];
  public docTypeLabel(code: string | null | undefined): string {
    if (!code) return '';
    return this.documentTypes.find(d => d.id === code)?.name ?? code;
  }

  public kycStatus = '';
  public readonly kycStatusFilters = [
    { label: 'COMMON.FILTERS.ALL', value: '' }, { label: 'DROPDOWN_VALUES.KYC.VERIFIED', value: 'VERIFIED' }, { label: 'DROPDOWN_VALUES.KYC.PENDING', value: 'PENDING' },
    { label: 'DROPDOWN_VALUES.KYC.REJECTED', value: 'REJECTED' }, { label: 'DROPDOWN_VALUES.KYC.EXPIRED', value: 'EXPIRED' },
  ];

  get kycStatusSelectOptions(): SearchSelectOption[] {
    return this.kycStatusFilters.map((f) => ({ value: f.value, label: this.translate.instant(f.label) }));
  }

  ngOnInit() {
    // Restore filters from the URL — survives a detail-page-and-back trip
    // (BackButtonComponent's Location.back() lands on this exact URL) and a
    // hard refresh (they're literally part of the current URL already).
    const qp = readListFilters(this.route);
    if (qp['search']) this.customerState.searchQuery = qp['search'];
    if (qp['kycStatus']) this.kycStatus = qp['kycStatus'];

    this.setupSearchDebouncer();
    this.fetchCustomers();
    this.referenceListSvc.options('CUSTOMER_CATEGORY').pipe(takeUntil(this.destroy$)).subscribe((opts) => { this.categoryOptions = opts; this.cdr.markForCheck(); });
    this.masterDataSvc.getDocumentTypes(false).pipe(takeUntil(this.destroy$)).subscribe((docs) => { this.documentTypes = docs; this.cdr.markForCheck(); });
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  private setupSearchDebouncer() {
    this.searchSubject.pipe(takeUntil(this.destroy$), debounceTime(500), distinctUntilChanged())
      .subscribe((query) => {
        this.customerState.searchQuery = query;
        this.persistFilters();
        this.fetchCustomers(false);
      });
  }

  private persistFilters() {
    writeListFilters(this.router, this.route, { search: this.customerState.searchQuery, kycStatus: this.kycStatus });
  }

  public onSearch(event: Event) {
    this.searchSubject.next((event.target as HTMLInputElement).value);
  }

  public setKycStatusFilter(v: string) {
    this.kycStatus = v;
    this.persistFilters();
    this.fetchCustomers(false);
  }

  public hasActiveFilters(): boolean {
    return !!this.customerState.searchQuery || !!this.kycStatus;
  }

  public clearFilters() {
    this.customerState.searchQuery = '';
    this.kycStatus = '';
    this.persistFilters();
    this.fetchCustomers(false);
  }

  public fetchCustomers(isLoadMore: boolean = false) {
    if (this.customerState.isLoading) return;
    if (isLoadMore && !this.customerState.hasMore) return;

    if (!isLoadMore) {
      this.customerState.offset = 0;
      this.customerState.data = [];
      this.customerState.hasMore = true;
    }

    this.customerState.isLoading = true;
    this.cdr.markForCheck();

    let params = new HttpParams().set('limit', this.customerState.limit.toString()).set('offset', this.customerState.offset.toString());
    if (this.customerState.searchQuery) params = params.set('search', this.customerState.searchQuery);
    if (this.kycStatus) params = params.set('kycStatus', this.kycStatus);

    this.http.get<any>(`/banks/${this.bankId}/branches/${this.branchId}/customers`, { params })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.customerState.isLoading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res) => {
          const newData = res.data || [];
          this.customerState.data = [...this.customerState.data, ...newData];
          this.customerState.offset += newData.length;
          this.customerState.hasMore = res.meta ? res.meta.hasMore : newData.length === this.customerState.limit;
          this.customerState.total = res.meta ? res.meta.total : this.customerState.data.length;
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('BRANCH_DETAIL.TOASTS.CUSTOMERS_LOAD_FAILED') })
      });
  }

  public openCreateModal() {
    this.showCreateModal = true;
    this.cdr.markForCheck(); // 🚀 Forces Angular to render the dialog despite OnPush strategy
  }

  public navigateToCustomer(customerId: string) {
    // Preserves whatever section this branch-detail page itself is
    // currently highlighting ("Banks", or "Branches" if reached via the
    // Branches list drill-down) so clicking through to a customer doesn't
    // jump the sidebar to "Banks" just because that's this route's own
    // literal URL prefix. See LayoutComponent.isItemActive()'s `from`
    // handling.
    const from = this.route.snapshot.queryParams['from'] ?? '/banks';
    this.router.navigate([
      '/banks',
      this.bankId,
      'branches',
      this.branchId,
      'customers',
      customerId
    ], { queryParams: { from } });
  }
}