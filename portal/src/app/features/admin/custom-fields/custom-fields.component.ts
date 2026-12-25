import { Component, OnInit, OnDestroy, inject, signal, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { scrollToFirstInvalidField } from '../../../core/utils/form-scroll.util';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, FormArray, Validators } from '@angular/forms';
import { Subject } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';
import { MessageService } from 'primeng/api';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { InputSwitchModule } from 'primeng/inputswitch';
import { DropdownModule } from 'primeng/dropdown';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { LoadingSkeletonComponent } from '../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { getFieldErrorMessage } from '../../../shared/utils/validation.util';
import { ConfirmModalComponent } from '../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { CustomFieldsService } from '../../../shared/services/custom-fields.service';
import { CustomFieldDefinition, CustomFieldDataType, CustomFieldEntityType, CUSTOM_FIELD_DATA_TYPES, CUSTOM_FIELD_ENTITY_TYPES } from '../../../shared/models/custom-field.model';
import { RecordCountComponent } from '../../../shared/components/ui/record-count/record-count.component';
import { InfiniteScrollDirective } from '../../../shared/directives/infinite-scroll.directive';
import { GlobalSettingsService } from '../../../core/services/global-settings.service';
import { SearchSelectComponent, SearchSelectOption } from '../../../shared/components/ui/search-select/search-select.component';
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../../shared/components/ui/modal-shell/modal-shell.component';
import { AuthService } from '../../auth/auth.service';

@Component({
  selector: 'app-custom-fields',
  standalone: true,
  imports: [
    CommonModule, FormsModule, ReactiveFormsModule, TranslateModule,
    InputSwitchModule, DropdownModule,
    HasPermissionDirective, LoadingSkeletonComponent, ConfirmModalComponent, RecordCountComponent,
    InfiniteScrollDirective, SearchSelectComponent, ButtonComponent, ModalShellComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './custom-fields.component.html',
})
export class CustomFieldsComponent implements OnInit, OnDestroy {
  private svc   = inject(CustomFieldsService);
  private fb    = inject(FormBuilder);
  private msg   = inject(MessageService);
  private translate = inject(TranslateService);
  private globalSettings = inject(GlobalSettingsService);
  readonly cdr  = inject(ChangeDetectorRef);
  /** Platform staff look after the standard (all-bank) fields; a bank only changes its own. */
  readonly viewerIsPlatform = !inject(AuthService).getUserProfile()?.bankId;
  private destroy$ = new Subject<void>();

  readonly pageSize = this.globalSettings.getDefaultPageSize();
  visibleCount = this.pageSize;
  get hasMoreVisible(): boolean { return this.visibleCount < this.filteredItems().length; }
  loadMoreVisible() {
    this.visibleCount = Math.min(this.visibleCount + this.pageSize, this.filteredItems().length);
    this.cdr.markForCheck();
  }

  items    = signal<CustomFieldDefinition[]>([]);
  loading  = signal(true);
  saving   = signal(false);
  deleting = signal(false);

  showDialog      = false;
  showDeleteModal = false;
  editing: CustomFieldDefinition | null = null;
  deletingItem: CustomFieldDefinition | null = null;

  searchQuery = '';
  statusFilter = '';
  readonly statusFilters = [
    { label: 'COMMON.FILTERS.ALL', value: '' },
    { label: 'COMMON.ACTIVE', value: 'true' },
    { label: 'COMMON.INACTIVE', value: 'false' },
  ];
  typeFilter = '';
  readonly typeFilters = [
    { label: 'COMMON.FILTERS.ALL', value: '' },
    ...CUSTOM_FIELD_DATA_TYPES.map((t) => ({ label: 'CUSTOM_FIELDS_MODULE.TYPES.' + t, value: t })),
  ];

  // ── Record type tabs ──
  readonly entityTypes = CUSTOM_FIELD_ENTITY_TYPES;
  entityType: CustomFieldEntityType = 'CUSTOMER';
  /** Fields per record type, for the tab badges. */
  counts: Partial<Record<CustomFieldEntityType, number>> = {};
  entityIcon(et: CustomFieldEntityType): string {
    return ({ CUSTOMER: 'pi-user', ACCOUNT: 'pi-wallet', LOAN: 'pi-money-bill', USER: 'pi-id-card' } as const)[et];
  }
  setEntityType(et: CustomFieldEntityType) {
    if (et === this.entityType) return;
    this.entityType = et;
    this.clearFilters();
    this.visibleCount = this.pageSize;
    this.load();
  }
  private loadCounts() {
    for (const et of this.entityTypes) {
      this.svc.getAll(et).pipe(takeUntil(this.destroy$)).subscribe({
        next: (d) => { this.counts = { ...this.counts, [et]: (d ?? []).length }; this.cdr.markForCheck(); },
      });
    }
  }
  get needsOptions(): boolean {
    const t = this.form.value.dataType;
    return t === 'SELECT' || t === 'MULTI_SELECT';
  }

  get statusSelectOptions(): SearchSelectOption[] {
    return this.statusFilters.map((f) => ({ value: f.value, label: this.translate.instant(f.label) }));
  }
  get typeSelectOptions(): SearchSelectOption[] {
    return this.typeFilters.map((f) => ({ value: f.value, label: this.translate.instant(f.label) }));
  }
  get dataTypeOptions(): SearchSelectOption[] {
    return this.typeFilters.filter((f) => f.value).map((f) => ({ value: f.value, label: this.translate.instant(f.label) }));
  }

  hasActiveFilters(): boolean {
    return !!this.searchQuery || !!this.statusFilter || !!this.typeFilter;
  }

  clearFilters() {
    this.searchQuery = '';
    this.statusFilter = '';
    this.typeFilter = '';
  }

  filteredItems(): CustomFieldDefinition[] {
    let list = this.items();
    if (this.searchQuery.trim()) {
      const q = this.searchQuery.trim().toLowerCase();
      list = list.filter(f => f.label.toLowerCase().includes(q) || f.fieldKey.toLowerCase().includes(q));
    }
    if (this.statusFilter) list = list.filter(f => String(f.isActive) === this.statusFilter);
    if (this.typeFilter) list = list.filter(f => f.dataType === this.typeFilter);
    return list;
  }

  form = this.fb.group({
    label:           ['', Validators.required],
    fieldKey:        ['', [Validators.required, Validators.pattern(/^[a-zA-Z][a-zA-Z0-9_]{1,49}$/)]],
    dataType:        ['TEXT' as CustomFieldDataType, Validators.required],
    isRequired:      [false],
    validationRegex: [''],
    minValue:        [null as number | null],
    maxValue:        [null as number | null],
    options:         this.fb.array([]),
    helpText:        ['', Validators.maxLength(255)],
    displayOrder:    [0, [Validators.min(0), Validators.max(9999)]],
  });

  ngOnInit() {
    this.load();
    // app-search-select has no native (change) event to bind in the
    // template (ControlValueAccessor, not a native <select>) — react to
    // the control's own valueChanges instead, same as the old (change).
    this.form.get('dataType')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe(() => this.onTypeChange());
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  get optionsArray(): FormArray { return this.form.get('options') as FormArray; }
  optCtrl(i: number, key: string) { return (this.optionsArray.at(i) as any).get(key); }

  addOption() {
    this.optionsArray.push(this.fb.group({ label: ['', Validators.required], value: ['', Validators.required] }));
  }
  removeOption(i: number) { this.optionsArray.removeAt(i); }

  onTypeChange() {
    if (this.needsOptions && this.optionsArray.length === 0) this.addOption();
  }

  load() {
    this.loading.set(true);
    const et = this.entityType;
    this.svc.getAll(et)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading.set(false); this.cdr.detectChanges(); }))
      .subscribe({ next: (data) => { if (et !== this.entityType) return; this.items.set(data); this.counts = { ...this.counts, [et]: (data ?? []).length }; this.cdr.detectChanges(); } });
    if (!this.countsLoaded) { this.countsLoaded = true; this.loadCounts(); }
  }

  private countsLoaded = false;

  openDialog(f?: CustomFieldDefinition) {
    this.editing = f ?? null;
    this.optionsArray.clear();
    this.form.reset({ dataType: 'TEXT', isRequired: false, helpText: '', displayOrder: (this.items().length + 1) * 10 });
    if (f) {
      this.form.patchValue(f as any);
      (f.options || []).forEach(o => this.optionsArray.push(this.fb.group({ label: [o.label, Validators.required], value: [o.value, Validators.required] })));
    }
    this.showDialog = true;
    this.cdr.detectChanges();
  }

  save() {
    if (this.form.invalid) { this.form.markAllAsTouched(); this.cdr.detectChanges(); scrollToFirstInvalidField(document.body); return; }
    const val = this.form.getRawValue();
    if ((val.dataType === 'SELECT' || val.dataType === 'MULTI_SELECT') && this.optionsArray.length === 0) {
      this.msg.add({ severity: 'warn', summary: this.translate.instant('CUSTOM_FIELDS_MODULE.TOASTS.OPTION_REQUIRED_TITLE'), detail: this.translate.instant('CUSTOM_FIELDS_MODULE.TOASTS.OPTION_REQUIRED') });
      return;
    }

    this.saving.set(true);
    const payload: any = {
      label: val.label,
      isRequired: val.isRequired,
      ...(val.dataType === 'TEXT'   && { validationRegex: val.validationRegex || null }),
      ...(val.dataType === 'NUMBER' && { minValue: val.minValue, maxValue: val.maxValue }),
      ...((val.dataType === 'SELECT' || val.dataType === 'MULTI_SELECT') && { options: val.options }),
      helpText: (val.helpText ?? '').trim() || null,
      displayOrder: Number(val.displayOrder) || 0,
    };
    if (!this.editing) {
      payload.entityType = this.entityType;
      payload.fieldKey = val.fieldKey;
      payload.dataType = val.dataType;
    }

    const obs = this.editing
      ? this.svc.update(this.editing.id, payload)
      : this.svc.create(payload);

    obs.pipe(takeUntil(this.destroy$), finalize(() => { this.saving.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.msg.add({ severity: 'success', summary: this.translate.instant('CUSTOM_FIELDS_MODULE.TOASTS.SAVED_TITLE'), detail: this.translate.instant('CUSTOM_FIELDS_MODULE.TOASTS.SAVED') });
          this.showDialog = false;
          this.load();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: m || this.translate.instant('CUSTOM_FIELDS_MODULE.TOASTS.SAVE_FAILED') });
        },
      });
  }

  pendingStatusToggle: CustomFieldDefinition | null = null;
  showStatusConfirm = false;
  isTogglingStatus = false;

  toggleStatus(f: CustomFieldDefinition) {
    this.pendingStatusToggle = f;
    this.showStatusConfirm = true;
  }

  cancelStatusToggle() {
    this.showStatusConfirm = false;
    this.pendingStatusToggle = null;
  }

  confirmStatusToggle() {
    const f = this.pendingStatusToggle;
    if (!f) return;
    f.isUpdating = true;
    this.isTogglingStatus = true;
    this.cdr.detectChanges();
    this.svc.toggleStatus(f.id, !f.isActive)
      .pipe(takeUntil(this.destroy$), finalize(() => {
        f.isUpdating = false;
        this.isTogglingStatus = false;
        this.showStatusConfirm = false;
        this.pendingStatusToggle = null;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: () => {
          f.isActive = !f.isActive;
          this.msg.add({ severity: 'success', summary: this.translate.instant('CUSTOM_FIELDS_MODULE.TOASTS.UPDATED_TITLE'), detail: `${f.label} ${this.translate.instant(f.isActive ? 'CUSTOM_FIELDS_MODULE.TOASTS.ACTIVATED' : 'CUSTOM_FIELDS_MODULE.TOASTS.DEACTIVATED')}.` });
        },
        error: (err) => this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err.error?.message || this.translate.instant('COMMON.TOASTS.OPERATION_FAILED') }),
      });
  }

  confirmDelete(f: CustomFieldDefinition) {
    this.deletingItem = f;
    this.showDeleteModal = true;
    this.cdr.detectChanges();
  }

  executeDelete() {
    if (!this.deletingItem) return;
    this.deleting.set(true);
    this.svc.remove(this.deletingItem.id)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.deleting.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.msg.add({ severity: 'success', summary: this.translate.instant('CUSTOM_FIELDS_MODULE.TOASTS.DELETED_TITLE'), detail: `${this.deletingItem?.label} ${this.translate.instant('CUSTOM_FIELDS_MODULE.TOASTS.DELETED')}` });
          this.showDeleteModal = false;
          this.deletingItem = null;
          this.load();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: m || this.translate.instant('COMMON.TOASTS.OPERATION_FAILED'), life: 8000 });
          // Still in use: it can't be deleted without losing the values
          // already saved, so offer the safe way out at once.
          const field = this.deletingItem;
          this.showDeleteModal = false;
          this.deletingItem = null;
          if (err.status === 409 && field?.isActive) this.toggleStatus(field);
          this.cdr.detectChanges();
        },
      });
  }

  dataTypeLabel(type: string): string { return this.translate.instant('CUSTOM_FIELDS_MODULE.TYPES.' + type); }

  isInvalid(f: string) { const c = this.form.get(f); return !!(c?.invalid && (c.dirty || c.touched)); }

  errorMsg(f: string, label: string) { return getFieldErrorMessage(this.form.get(f), label, this.translate); }
}
