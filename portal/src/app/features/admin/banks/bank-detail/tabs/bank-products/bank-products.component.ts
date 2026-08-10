import { Component, OnInit, OnDestroy, Input, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Router, ActivatedRoute } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { readListFilters, writeListFilters } from '../../../../../../core/utils/list-filter-sync.util';

import { ButtonComponent } from '../../../../../../shared/components/ui/button/button.component';
import { TableModule } from 'primeng/table';
import { HasPermissionDirective } from '../../../../../../shared/directives/has-permission.directive';
import { InfiniteScrollDirective } from '../../../../../../shared/directives/infinite-scroll.directive';
import { BankProductOnboardModalComponent } from '../../../../../../shared/components/modals/bank-product-onboard-modal/bank-product-onboard-modal.component';
import { ConfirmModalComponent } from '../../../../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { GlobalSettingsService } from '../../../../../../core/services/global-settings.service';
import { RecordCountComponent } from '../../../../../../shared/components/ui/record-count/record-count.component';
import { SearchSelectComponent, SearchSelectOption } from '../../../../../../shared/components/ui/search-select/search-select.component';

@Component({
  selector: 'app-bank-products',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    TranslateModule,
    TableModule,
    ButtonComponent,
    BankProductOnboardModalComponent,
    ConfirmModalComponent,
    HasPermissionDirective,
    InfiniteScrollDirective,
    RecordCountComponent,
    SearchSelectComponent,
  ],
  templateUrl: './bank-products.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class BankProductsComponent implements OnInit, OnDestroy {
  @Input() bankId!: string;
  @Input() currentLayout: string = 'standard';

  private http = inject(HttpClient);
  private messageService = inject(MessageService);
  private cdr = inject(ChangeDetectorRef);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private translate = inject(TranslateService);
  private globalSettings = inject(GlobalSettingsService);

  private destroy$ = new Subject<void>();
  private searchSubject = new Subject<string>();

  public productState = { data: [] as any[], limit: this.globalSettings.getDefaultPageSize(), offset: 0, hasMore: true, isLoading: false, searchQuery: '', total: 0 };

  public showCreateModal = false;

  public statusFilter = '';
  public readonly statusFilters = [{ label: 'COMMON.FILTERS.ALL', value: '' }, { label: 'COMMON.ACTIVE', value: 'true' }, { label: 'COMMON.INACTIVE', value: 'false' }];

  get statusSelectOptions(): SearchSelectOption[] {
    return this.statusFilters.map((f) => ({ value: f.value, label: this.translate.instant(f.label) }));
  }

  ngOnInit() {
    // Restore filters from the URL — survives a detail-page-and-back trip
    // (BackButtonComponent's Location.back() lands on this exact URL) and a
    // hard refresh (they're literally part of the current URL already).
    const qp = readListFilters(this.route);
    if (qp['search']) this.productState.searchQuery = qp['search'];
    if (qp['status']) this.statusFilter = qp['status'];

    this.setupSearchDebouncer();
    this.fetchPaginatedProducts();
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  private setupSearchDebouncer() {
    this.searchSubject.pipe(
      takeUntil(this.destroy$),
      debounceTime(500),
      distinctUntilChanged()
    ).subscribe((query) => {
      this.productState.searchQuery = query;
      this.persistFilters();
      this.fetchPaginatedProducts(false);
    });
  }

  private persistFilters() {
    writeListFilters(this.router, this.route, { search: this.productState.searchQuery, status: this.statusFilter });
  }

  public onSearch(event: Event) {
    this.searchSubject.next((event.target as HTMLInputElement).value);
  }

  public setStatusFilter(v: string) {
    this.statusFilter = v;
    this.persistFilters();
    this.fetchPaginatedProducts(false);
  }

  public hasActiveFilters(): boolean {
    return !!this.productState.searchQuery || !!this.statusFilter;
  }

  public clearFilters() {
    this.productState.searchQuery = '';
    this.statusFilter = '';
    this.persistFilters();
    this.fetchPaginatedProducts(false);
  }

  public fetchPaginatedProducts(isLoadMore: boolean = false) {
    if (this.productState.isLoading || (isLoadMore && !this.productState.hasMore)) return;

    if (!isLoadMore) {
      this.productState.offset = 0;
      this.productState.data = [];
      this.productState.hasMore = true;
    }

    this.productState.isLoading = true;
    this.cdr.markForCheck();

    let params = new HttpParams()
      .set('limit', this.productState.limit.toString())
      .set('offset', this.productState.offset.toString());

    if (this.productState.searchQuery) {
      params = params.set('search', this.productState.searchQuery);
    }
    if (this.statusFilter) {
      params = params.set('isActive', this.statusFilter);
    }

    this.http.get<any>(`/banks/${this.bankId}/products`, { params })
      .pipe(
        takeUntil(this.destroy$),
        finalize(() => {
          this.productState.isLoading = false;
          this.cdr.detectChanges();
        })
      )
      .subscribe({
        next: (res) => {
          const newData = res.data || [];
          this.productState.data = [...this.productState.data, ...newData];
          this.productState.offset += this.productState.limit;
          this.productState.hasMore = newData.length === this.productState.limit;
          this.productState.total = res.total ?? this.productState.data.length;
        },
        error: (err) => {
          this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('BANK_DETAIL.TOASTS.LOANS_LOAD_FAILED') });
        }
      });
  }

  // 🚀 FIXED: Opens the modal and forces UI update to ensure it renders over the layout
  public openCreateModal() {
    this.showCreateModal = true;
    this.cdr.detectChanges();
  }

  // 🚀 FIXED: Added the missing handler! When the child modal creates a product, it sends the data here to update the table.
  public handleProductCreated(newProduct: any) {
    this.showCreateModal = false; // Close the modal
    this.productState.data.unshift(newProduct); // Push the new product to the top of the table
    this.messageService.add({ severity: 'success', summary: this.translate.instant('COMMON.CREATED'), detail: this.translate.instant('BANK_DETAIL.TOASTS.PRODUCT_CREATED') });
    this.cdr.detectChanges(); // Force table to redraw
  }

  public pendingStatusToggle: any = null;
  public showStatusConfirm = false;
  public isTogglingStatus = false;

  public toggleStatus(product: any, event: Event) {
    event.stopPropagation();
    if (product.isUpdating) return;
    this.pendingStatusToggle = product;
    this.showStatusConfirm = true;
  }

  public cancelStatusToggle() {
    this.showStatusConfirm = false;
    this.pendingStatusToggle = null;
  }

  public confirmStatusToggle() {
    const product = this.pendingStatusToggle;
    if (!product) return;
    const newStatus = !product.isActive;
    product.isUpdating = true;
    this.isTogglingStatus = true;
    this.cdr.detectChanges();

    this.http.patch(`/banks/${this.bankId}/products/${product.id}/status`, { isActive: newStatus })
      .pipe(
        takeUntil(this.destroy$),
        finalize(() => {
          product.isUpdating = false;
          this.isTogglingStatus = false;
          this.showStatusConfirm = false;
          this.pendingStatusToggle = null;
          this.cdr.detectChanges();
        })
      )
      .subscribe({
        next: (res: any) => {
          product.isActive = newStatus;
          this.messageService.add({ severity: 'success', summary: this.translate.instant('COMMON.UPDATED'), detail: res.message || this.translate.instant('BANK_DETAIL.TOASTS.STATUS_UPDATED') });
        },
        error: (err) => {
          this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('BANK_DETAIL.TOASTS.STATUS_UPDATE_FAILED') });
        }
      });
  }

  public navigateToProduct(productId: string) {
    this.router.navigate(['/banks', this.bankId, 'loans', productId]);
  }
}
