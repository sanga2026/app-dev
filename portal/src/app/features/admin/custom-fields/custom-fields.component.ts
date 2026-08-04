import { Component, OnInit, OnDestroy, inject, signal, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { scrollToFirstInvalidField } from '../../../core/utils/form-scroll.util';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, FormArray, Validators } from '@angular/forms';
import { Subject } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';
import { MessageService } from 'primeng/api';
import { TranslateService } from '@ngx-translate/core';
import { DialogModule } from 'primeng/dialog';
import { InputSwitchModule } from 'primeng/inputswitch';
import { DropdownModule } from 'primeng/dropdown';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { LoadingSkeletonComponent } from '../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { getFieldErrorMessage } from '../../../shared/utils/validation.util';
import { ConfirmModalComponent } from '../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { CustomFieldsService } from '../../../shared/services/custom-fields.service';
import { CustomFieldDefinition, CustomFieldDataType } from '../../../shared/models/custom-field.model';
import { RecordCountComponent } from '../../../shared/components/ui/record-count/record-count.component';

@Component({
  selector: 'app-custom-fields',
  standalone: true,
  imports: [
    CommonModule, FormsModule, ReactiveFormsModule,
    DialogModule, InputSwitchModule, DropdownModule,
    HasPermissionDirective, LoadingSkeletonComponent, ConfirmModalComponent, RecordCountComponent,
  ],
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
<div class="max-w-[1400px] mx-auto space-y-5 animate-fade-in-up">

  <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
    <div>
      <h1 class="text-xl font-bold text-slate-900 dark:text-white">Custom Fields</h1>
      <p class="text-sm text-slate-400 mt-0.5">Define your institution's own fields for customer records — no code changes needed.</p>
    </div>
    <ng-container *appHasPermission="['custom-fields', 'create']">
      <button type="button" (click)="openDialog()" class="btn-primary px-4 py-2 text-sm gap-2 shrink-0">
        <i class="pi pi-plus text-xs"></i> Add Custom Field
      </button>
    </ng-container>
  </div>

  <!-- Search -->
  <div class="card p-4 flex flex-col sm:flex-row gap-3 items-center">
    <div class="relative flex-1">
      <i class="pi pi-search absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm pointer-events-none z-10"></i>
      <input type="text" [(ngModel)]="searchQuery"
             placeholder="Search by label or field key..."
             style="padding-left:2.5rem!important"
             class="w-full pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700
                    bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm
                    outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 transition-all" />
    </div>
    <button *ngIf="hasActiveFilters()" type="button" (click)="clearFilters()"
            class="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-500 dark:text-slate-400
                   hover:text-primary-600 dark:hover:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/20 transition-all shrink-0">
      <i class="pi pi-filter-slash text-xs"></i> Clear Filters
    </button>
  </div>

  <!-- Status + type pills — own row below the search row. -->
  <div *ngIf="!loading()" class="flex items-center gap-4 flex-wrap">
    <div class="flex items-center gap-1.5 flex-wrap">
      <span class="text-[10px] font-black text-slate-400 uppercase tracking-widest mr-1">Status</span>
      <button *ngFor="let f of statusFilters" type="button" (click)="statusFilter = f.value"
              class="px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all duration-200"
              [class.bg-primary-600]="statusFilter === f.value" [class.text-white]="statusFilter === f.value"
              [class.bg-slate-100]="statusFilter !== f.value" [class.dark:bg-slate-800]="statusFilter !== f.value"
              [class.text-slate-500]="statusFilter !== f.value">
        {{ f.label }}
      </button>
    </div>
    <div class="flex items-center gap-1.5 flex-wrap">
      <span class="text-[10px] font-black text-slate-400 uppercase tracking-widest mr-1">Type</span>
      <button *ngFor="let t of typeFilters" type="button" (click)="typeFilter = t.value"
              class="px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all duration-200"
              [class.bg-primary-600]="typeFilter === t.value" [class.text-white]="typeFilter === t.value"
              [class.bg-slate-100]="typeFilter !== t.value" [class.dark:bg-slate-800]="typeFilter !== t.value"
              [class.text-slate-500]="typeFilter !== t.value">
        {{ t.label }}
      </button>
    </div>
  </div>

  <app-loading-skeleton *ngIf="loading()" [lines]="5"></app-loading-skeleton>

  <div *ngIf="!loading()" class="card overflow-hidden">
    <div *ngIf="filteredItems().length > 0" class="flex items-center justify-end px-5 py-2 border-b border-slate-100 dark:border-slate-800">
      <app-record-count [loaded]="filteredItems().length" [total]="items().length"></app-record-count>
    </div>
    <table class="w-full data-table">
      <thead>
        <tr>
          <th>Label</th>
          <th>Field Key</th>
          <th>Type</th>
          <th>Required</th>
          <th>Scope</th>
          <th>Status</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        <tr *ngIf="filteredItems().length === 0">
          <td colspan="7" class="py-16 text-center">
            <i class="pi pi-sliders-h text-3xl text-slate-300 block mb-3"></i>
            <p class="font-bold text-slate-500">No custom fields {{ items().length === 0 ? 'defined yet' : 'match these filters' }}</p>
          </td>
        </tr>
        <tr *ngFor="let f of filteredItems()" class="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors group">
          <td class="font-semibold text-slate-900 dark:text-white">{{ f.label }}</td>
          <td><span class="font-mono text-xs text-slate-500 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded">{{ f.fieldKey }}</span></td>
          <td class="text-slate-500 text-sm">{{ f.dataType }}</td>
          <td>
            <i class="pi" [class.pi-check-circle]="f.isRequired" [class.text-emerald-500]="f.isRequired"
               [class.pi-times-circle]="!f.isRequired" [class.text-slate-300]="!f.isRequired"></i>
          </td>
          <td>
            <span class="text-[10px] font-bold uppercase tracking-widest px-2 py-0.5 rounded-full"
                  [class.bg-primary-50]="f.bankId === null" [class.text-primary-600]="f.bankId === null"
                  [class.bg-slate-100]="f.bankId !== null" [class.text-slate-500]="f.bankId !== null">
              {{ f.bankId === null ? 'Global' : 'This Bank' }}
            </span>
          </td>
          <td (click)="$event.stopPropagation()">
            <div class="flex items-center gap-2.5">
              <ng-container *appHasPermission="['custom-fields', 'update']">
                <button type="button" (click)="toggleStatus(f)" [disabled]="f.isUpdating"
                        class="relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none disabled:opacity-60"
                        [class.bg-green-500]="f.isActive" [class.dark:bg-green-600]="f.isActive"
                        [class.bg-slate-300]="!f.isActive" [class.dark:bg-slate-700]="!f.isActive">
                  <span class="pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow flex items-center justify-center transition-transform duration-200"
                        [class.translate-x-4]="f.isActive" [class.translate-x-0]="!f.isActive">
                    <i *ngIf="f.isUpdating" class="pi pi-spin pi-spinner text-[8px] text-primary-600"></i>
                  </span>
                </button>
              </ng-container>
              <span class="text-[10px] font-bold uppercase tracking-widest w-14"
                    [class.text-green-600]="f.isActive" [class.dark:text-green-400]="f.isActive"
                    [class.text-slate-400]="!f.isActive">
                {{ f.isActive ? 'Active' : 'Inactive' }}
              </span>
            </div>
          </td>
          <td class="text-right" (click)="$event.stopPropagation()">
            <div class="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
              <ng-container *appHasPermission="['custom-fields', 'update']">
                <button type="button" (click)="openDialog(f)" [disabled]="f.bankId === null"
                        [class.opacity-30]="f.bankId === null" [attr.title]="f.bankId === null ? 'Global templates cannot be edited' : 'Edit'"
                        class="btn-ghost btn-icon w-8 h-8 rounded-lg text-slate-400 hover:text-primary-600 hover:bg-primary-50 dark:hover:bg-primary-900/20">
                  <i class="pi pi-pencil text-sm"></i>
                </button>
              </ng-container>
              <ng-container *appHasPermission="['custom-fields', 'delete']">
                <button type="button" (click)="confirmDelete(f)" [disabled]="f.bankId === null"
                        [class.opacity-30]="f.bankId === null"
                        class="btn-ghost btn-icon w-8 h-8 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20">
                  <i class="pi pi-trash text-sm"></i>
                </button>
              </ng-container>
            </div>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</div>

<!-- Create / Edit Modal -->
<p-dialog [(visible)]="showDialog" [modal]="true" appendTo="body" position="center"
          [style]="{ width: '560px', maxWidth: '98vw' }"
          [showHeader]="false" contentStyleClass="p-0 bg-transparent">
  <div *ngIf="showDialog" class="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden animate-scale-in">
    <div class="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-800/30">
      <div>
        <h3 class="font-bold text-slate-900 dark:text-white text-base">{{ editing ? 'Edit Custom Field' : 'Add Custom Field' }}</h3>
        <p class="text-xs text-slate-400">Applies to Customer records</p>
      </div>
      <button (click)="showDialog = false" class="btn-icon w-8 h-8 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700">
        <i class="pi pi-times text-sm"></i>
      </button>
    </div>

    <form [formGroup]="form" (ngSubmit)="save()" class="p-6 space-y-4 max-h-[70vh] overflow-y-auto">
      <div class="form-group !mb-0">
        <label>Label <span class="text-red-500">*</span></label>
        <input type="text" formControlName="label" placeholder="e.g. Religion" [class.border-red-400]="isInvalid('label')" />
        <p *ngIf="isInvalid('label')" class="text-xs text-red-500 mt-1">{{ errorMsg('label', 'Label') }}</p>
      </div>

      <div class="grid grid-cols-2 gap-4">
        <div class="form-group !mb-0">
          <label>Field Key <span class="text-red-500">*</span> <span class="text-[10px] text-slate-400 font-normal">machine name</span></label>
          <input type="text" formControlName="fieldKey" placeholder="religion" [attr.readonly]="!!editing ? true : null"
                 [class.!opacity-50]="!!editing" [class.border-red-400]="isInvalid('fieldKey')" />
          <p *ngIf="isInvalid('fieldKey')" class="text-xs text-red-500 mt-1">
            {{ form.get('fieldKey')?.errors?.['required'] ? errorMsg('fieldKey', 'Field Key') : 'Must start with a letter and contain only letters, numbers, and underscores' }}
          </p>
        </div>
        <div class="form-group !mb-0">
          <label>Type <span class="text-red-500">*</span></label>
          <select formControlName="dataType" [attr.disabled]="!!editing ? true : null" (change)="onTypeChange()">
            <option value="TEXT">Text</option>
            <option value="NUMBER">Number</option>
            <option value="BOOLEAN">Yes / No</option>
            <option value="DATE">Date</option>
            <option value="SELECT">Dropdown</option>
          </select>
        </div>
      </div>

      <!-- TEXT: optional regex -->
      <div class="form-group !mb-0" *ngIf="form.value.dataType === 'TEXT'">
        <label>Validation Pattern <span class="text-[10px] text-slate-400 font-normal">optional regex</span></label>
        <input type="text" formControlName="validationRegex" placeholder="^[A-Za-z ]+$" />
      </div>

      <!-- NUMBER: min/max -->
      <div class="grid grid-cols-2 gap-4" *ngIf="form.value.dataType === 'NUMBER'">
        <div class="form-group !mb-0">
          <label>Min Value</label>
          <input type="number" formControlName="minValue" />
        </div>
        <div class="form-group !mb-0">
          <label>Max Value</label>
          <input type="number" formControlName="maxValue" />
        </div>
      </div>

      <!-- SELECT: options editor -->
      <div *ngIf="form.value.dataType === 'SELECT'" class="space-y-2">
        <label>Options <span class="text-red-500">*</span></label>
        <div formArrayName="options" class="space-y-2">
          <div *ngFor="let opt of optionsArray.controls; let i = index" [formGroupName]="i" class="flex gap-2">
            <input type="text" [formControl]="optCtrl(i,'label')" placeholder="Label" class="flex-1" />
            <input type="text" [formControl]="optCtrl(i,'value')" placeholder="value" class="flex-1" />
            <button type="button" (click)="removeOption(i)" class="btn-ghost btn-icon w-9 h-9 rounded-lg text-slate-400 hover:text-red-500">
              <i class="pi pi-trash text-xs"></i>
            </button>
          </div>
        </div>
        <button type="button" (click)="addOption()" class="btn-secondary px-3 py-1.5 text-xs gap-1.5">
          <i class="pi pi-plus text-[10px]"></i> Add Option
        </button>
      </div>

      <div class="flex items-center gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700">
        <p-inputSwitch formControlName="isRequired"></p-inputSwitch>
        <div>
          <p class="text-sm font-semibold text-slate-700 dark:text-slate-300">Required</p>
          <p class="text-[11px] text-slate-400">Customers cannot be saved without this field</p>
        </div>
      </div>

      <div class="flex justify-end gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
        <button type="button" (click)="showDialog = false" class="btn-secondary px-4 py-2 text-sm">Cancel</button>
        <button type="submit" [disabled]="saving() || form.invalid" class="btn-primary px-5 py-2 text-sm gap-2">
          <i *ngIf="saving()" class="pi pi-spin pi-spinner text-xs"></i>
          <i *ngIf="!saving()" class="pi pi-check text-xs"></i>
          {{ saving() ? 'Saving...' : 'Save Field' }}
        </button>
      </div>
    </form>
  </div>
</p-dialog>

<app-confirm-modal
  [(visible)]="showDeleteModal"
  [isProcessing]="deleting()"
  title="Delete Custom Field?"
  confirmText="Delete"
  processingText="Deleting..."
  (confirm)="executeDelete()">
  Are you sure you want to delete <strong>{{ deletingItem?.label }}</strong>?
  Existing customer records will keep this value in their data, but it will no longer be editable or validated.
</app-confirm-modal>

<app-confirm-modal
  [visible]="showStatusConfirm"
  [isProcessing]="isTogglingStatus"
  [title]="pendingStatusToggle?.isActive ? 'Disable Field?' : 'Enable Field?'"
  [confirmText]="pendingStatusToggle?.isActive ? 'Yes, Disable' : 'Yes, Enable'"
  processingText="Updating..."
  (confirm)="confirmStatusToggle()"
  (visibleChange)="cancelStatusToggle()">
  Are you sure you want to {{ pendingStatusToggle?.isActive ? 'disable' : 'enable' }} <strong>{{ pendingStatusToggle?.label }}</strong>?
</app-confirm-modal>
  `,
})
export class CustomFieldsComponent implements OnInit, OnDestroy {
  private svc   = inject(CustomFieldsService);
  private fb    = inject(FormBuilder);
  private msg   = inject(MessageService);
  private translate = inject(TranslateService);
  readonly cdr  = inject(ChangeDetectorRef);
  private destroy$ = new Subject<void>();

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
  readonly statusFilters = [{ label: 'All', value: '' }, { label: 'Active', value: 'true' }, { label: 'Inactive', value: 'false' }];
  typeFilter = '';
  readonly typeFilters = [
    { label: 'All', value: '' }, { label: 'Text', value: 'TEXT' }, { label: 'Number', value: 'NUMBER' },
    { label: 'Yes/No', value: 'BOOLEAN' }, { label: 'Date', value: 'DATE' }, { label: 'Dropdown', value: 'SELECT' },
  ];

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
  });

  ngOnInit()    { this.load(); }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  get optionsArray(): FormArray { return this.form.get('options') as FormArray; }
  optCtrl(i: number, key: string) { return (this.optionsArray.at(i) as any).get(key); }

  addOption() {
    this.optionsArray.push(this.fb.group({ label: ['', Validators.required], value: ['', Validators.required] }));
  }
  removeOption(i: number) { this.optionsArray.removeAt(i); }

  onTypeChange() {
    if (this.form.value.dataType === 'SELECT' && this.optionsArray.length === 0) this.addOption();
  }

  load() {
    this.loading.set(true);
    this.svc.getAll('CUSTOMER')
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading.set(false); this.cdr.detectChanges(); }))
      .subscribe({ next: (data) => { this.items.set(data); this.cdr.detectChanges(); } });
  }

  openDialog(f?: CustomFieldDefinition) {
    this.editing = f ?? null;
    this.optionsArray.clear();
    this.form.reset({ dataType: 'TEXT', isRequired: false });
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
    if (val.dataType === 'SELECT' && this.optionsArray.length === 0) {
      this.msg.add({ severity: 'warn', summary: this.translate.instant('CUSTOM_FIELDS_MODULE.TOASTS.OPTION_REQUIRED_TITLE'), detail: this.translate.instant('CUSTOM_FIELDS_MODULE.TOASTS.OPTION_REQUIRED') });
      return;
    }

    this.saving.set(true);
    const payload: any = {
      label: val.label,
      isRequired: val.isRequired,
      ...(val.dataType === 'TEXT'   && { validationRegex: val.validationRegex || null }),
      ...(val.dataType === 'NUMBER' && { minValue: val.minValue, maxValue: val.maxValue }),
      ...(val.dataType === 'SELECT' && { options: val.options }),
    };
    if (!this.editing) {
      payload.entityType = 'CUSTOMER';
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
        error: (err) => this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err.error?.message || this.translate.instant('COMMON.TOASTS.OPERATION_FAILED') }),
      });
  }

  isInvalid(f: string) { const c = this.form.get(f); return !!(c?.invalid && (c.dirty || c.touched)); }

  errorMsg(f: string, label: string) { return getFieldErrorMessage(this.form.get(f), label, this.translate); }
}
