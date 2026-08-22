import { Component, OnInit, OnDestroy, inject, signal, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { scrollToFirstInvalidField } from '../../../core/utils/form-scroll.util';
import { CommonModule, TitleCasePipe } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';
import { MessageService } from 'primeng/api';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { LoadingSkeletonComponent } from '../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { ConfirmModalComponent } from '../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { MasterDataService } from '../../../shared/services/master-data.service';
import { getFieldErrorMessage } from '../../../shared/utils/validation.util';
import { RecordCountComponent } from '../../../shared/components/ui/record-count/record-count.component';
import { InfiniteScrollDirective } from '../../../shared/directives/infinite-scroll.directive';
import { GlobalSettingsService } from '../../../core/services/global-settings.service';
import { SearchSelectComponent, SearchSelectOption } from '../../../shared/components/ui/search-select/search-select.component';
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../../shared/components/ui/modal-shell/modal-shell.component';

const CATEGORIES = ['IDENTITY', 'ADDRESS', 'BUSINESS', 'INCOME'];

@Component({
  selector: 'app-master-data',
  standalone: true,
  imports: [
    CommonModule, FormsModule, ReactiveFormsModule, TitleCasePipe, TranslateModule,
    HasPermissionDirective, LoadingSkeletonComponent, ConfirmModalComponent, RecordCountComponent,
    InfiniteScrollDirective, SearchSelectComponent, ButtonComponent, ModalShellComponent,
  ],
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './master-data.component.html',
})
export class MasterDataComponent implements OnInit, OnDestroy {
  private http    = inject(HttpClient);
  private fb      = inject(FormBuilder);
  private msg     = inject(MessageService);
  private translate = inject(TranslateService);
  private masterDataSvc = inject(MasterDataService);
  private globalSettings = inject(GlobalSettingsService);
  readonly cdr    = inject(ChangeDetectorRef);
  private destroy$ = new Subject<void>();

  loading  = signal(true);
  saving   = signal(false);
  deleting = signal(false);

  allDocs  = signal<any[]>([]);
  filtered = signal<any[]>([]);

  readonly pageSize = this.globalSettings.getDefaultPageSize();
  visibleCount = this.pageSize;
  get hasMoreVisible(): boolean { return this.visibleCount < this.filtered().length; }
  loadMoreVisible() {
    this.visibleCount = Math.min(this.visibleCount + this.pageSize, this.filtered().length);
    this.cdr.markForCheck();
  }

  showDialog      = false;
  showDeleteModal = false;
  editing: any    = null;
  deletingItem: any = null;

  searchQuery   = '';
  activeCat     = '';
  activeStatus  = 'ALL';

  readonly categories = CATEGORIES;
  readonly statusFilters = [
    { label: 'COMMON.FILTERS.ALL', value: 'ALL' },
    { label: 'COMMON.ACTIVE', value: 'active' },
    { label: 'COMMON.INACTIVE', value: 'inactive' },
  ];

  get statusSelectOptions(): SearchSelectOption[] {
    return this.statusFilters.map((f) => ({ value: f.value, label: this.translate.instant(f.label) }));
  }

  private titleCase(s: string): string { return s.charAt(0) + s.slice(1).toLowerCase(); }

  get categorySelectOptions(): SearchSelectOption[] {
    return [
      { value: '', label: this.translate.instant('MASTER_DATA_PAGE.CATEGORY_ALL') },
      ...this.categories.map((c) => ({ value: c, label: this.titleCase(c) })),
    ];
  }

  get formCategoryOptions(): SearchSelectOption[] {
    return [
      { value: '', label: this.translate.instant('COMMON.MISC.SELECT') },
      ...this.categories.map((c) => ({ value: c, label: this.titleCase(c) })),
    ];
  }

  form = this.fb.group({
    id:              ['', [Validators.required, Validators.pattern(/^[A-Z_]+$/)]],
    name:            ['', Validators.required],
    category:        ['IDENTITY', Validators.required],
    validationRegex: ['', Validators.required],
    placeholder:     [''],
    country:         ['INDIA'],
    isMandatory:     [false],
    isActive:        [true],
  });

  ngOnInit() { this.load(); }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  load() {
    this.loading.set(true);
    // Shared, cached service (MasterDataService) — document types rarely
    // change, and this platform bills tenants per API call, so this reuses
    // the same cache every other document-type dropdown in the app already
    // shares. This page's own create/update/toggle/delete handlers below
    // already call clearDocumentTypesCache() on every write, so a re-visit
    // after editing here always re-fetches fresh.
    this.masterDataSvc.getDocumentTypes(false)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: (res) => { this.allDocs.set(res ?? []); this.applyFilter(); },
      });
  }

  hasActiveFilters(): boolean {
    return !!this.searchQuery || !!this.activeCat || this.activeStatus !== 'ALL';
  }

  clearFilters() {
    this.searchQuery = '';
    this.activeCat = '';
    this.activeStatus = 'ALL';
    this.applyFilter();
  }

  applyFilter() {
    let list = this.allDocs();
    if (this.activeCat) list = list.filter(d => d.category === this.activeCat);
    if (this.activeStatus === 'active')   list = list.filter(d => d.isActive);
    if (this.activeStatus === 'inactive') list = list.filter(d => !d.isActive);
    if (this.searchQuery.trim()) {
      const q = this.searchQuery.toLowerCase();
      list = list.filter(d => d.id?.toLowerCase().includes(q) || d.name?.toLowerCase().includes(q));
    }
    this.filtered.set(list);
    this.visibleCount = this.pageSize;
    this.cdr.detectChanges();
  }

  openDialog(doc?: any) {
    this.editing = doc ?? null;
    this.form.reset({ category: 'IDENTITY', country: 'INDIA', isMandatory: false, isActive: true });
    if (doc) { this.form.patchValue(doc); this.form.get('id')?.disable(); }
    else { this.form.get('id')?.enable(); }
    this.showDialog = true;
    this.cdr.detectChanges();
  }

  save() {
    if (this.form.invalid) { this.form.markAllAsTouched(); this.cdr.detectChanges(); scrollToFirstInvalidField(document.body); return; }
    this.saving.set(true);
    const val = this.form.getRawValue();
    const req = this.editing
      ? this.http.patch(`/master-data/document-types/${this.editing.id}`, val)
      : this.http.post('/master-data/document-types', { ...val, id: val.id?.toUpperCase() });

    req.pipe(takeUntil(this.destroy$), finalize(() => { this.saving.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.msg.add({ severity: 'success', summary: this.translate.instant('MASTER_DATA_MODULE.TOASTS.SAVED_TITLE'), detail: this.translate.instant('MASTER_DATA_MODULE.TOASTS.SAVED') });
          this.showDialog = false;
          this.masterDataSvc.clearDocumentTypesCache();
          this.load();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: m ?? this.translate.instant('MASTER_DATA_MODULE.TOASTS.SAVE_FAILED') });
        },
      });
  }

  pendingStatusToggle: any = null;
  showStatusConfirm = false;
  isTogglingStatus = false;

  toggleStatus(doc: any) {
    this.pendingStatusToggle = doc;
    this.showStatusConfirm = true;
  }

  cancelStatusToggle() {
    this.showStatusConfirm = false;
    this.pendingStatusToggle = null;
  }

  confirmStatusToggle() {
    const doc = this.pendingStatusToggle;
    if (!doc) return;
    doc.isUpdating = true;
    this.isTogglingStatus = true;
    this.cdr.detectChanges();
    this.http.patch(`/master-data/document-types/${doc.id}/status`, { isActive: !doc.isActive })
      .pipe(takeUntil(this.destroy$), finalize(() => {
        doc.isUpdating = false;
        this.isTogglingStatus = false;
        this.showStatusConfirm = false;
        this.pendingStatusToggle = null;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: () => {
          doc.isActive = !doc.isActive;
          this.msg.add({ severity: 'success', summary: this.translate.instant('MASTER_DATA_MODULE.TOASTS.UPDATED_TITLE'), detail: `${doc.id} ${this.translate.instant(doc.isActive ? 'MASTER_DATA_MODULE.TOASTS.ACTIVATED' : 'MASTER_DATA_MODULE.TOASTS.DEACTIVATED')}.` });
          this.applyFilter();
          this.masterDataSvc.clearDocumentTypesCache();
        },
        error: (err) => this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err.error?.message || this.translate.instant('COMMON.TOASTS.OPERATION_FAILED') }),
      });
  }

  confirmDelete(doc: any) {
    this.deletingItem = doc;
    this.showDeleteModal = true;
    this.cdr.detectChanges();
  }

  executeDelete() {
    if (!this.deletingItem) return;
    this.deleting.set(true);
    this.http.delete(`/master-data/document-types/${this.deletingItem.id}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.deleting.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.msg.add({ severity: 'success', summary: this.translate.instant('MASTER_DATA_MODULE.TOASTS.DELETED_TITLE'), detail: `${this.deletingItem.id} ${this.translate.instant('MASTER_DATA_MODULE.TOASTS.DELETED')}` });
          this.showDeleteModal = false;
          this.deletingItem = null;
          this.masterDataSvc.clearDocumentTypesCache();
          this.load();
        },
        error: (err) => this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err.error?.message || this.translate.instant('COMMON.TOASTS.OPERATION_FAILED') }),
      });
  }

  isInvalid(f: string) { const c = this.form.get(f); return !!(c?.invalid && (c.dirty || c.touched)); }

  errorMsg(f: string, label: string) { return getFieldErrorMessage(this.form.get(f), label, this.translate); }
}
