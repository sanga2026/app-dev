import { Component, OnInit, OnDestroy, inject, signal, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { scrollToFirstInvalidField } from '../../../core/utils/form-scroll.util';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';
import { MessageService } from 'primeng/api';
import { TranslateService } from '@ngx-translate/core';
import { DialogModule } from 'primeng/dialog';
import { InputSwitchModule } from 'primeng/inputswitch';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { LoadingSkeletonComponent } from '../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { ConfirmModalComponent } from '../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { getFieldErrorMessage } from '../../../shared/utils/validation.util';
import { CurrenciesService } from '../../../shared/services/currencies.service';
import { RecordCountComponent } from '../../../shared/components/ui/record-count/record-count.component';

@Component({
  selector: 'app-currencies',
  standalone: true,
  imports: [
    CommonModule, FormsModule, ReactiveFormsModule,
    DialogModule, InputSwitchModule,
    HasPermissionDirective, LoadingSkeletonComponent, ConfirmModalComponent, RecordCountComponent,
  ],
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './currencies.component.html',
})
export class CurrenciesComponent implements OnInit, OnDestroy {
  private http         = inject(HttpClient);
  private currService  = inject(CurrenciesService);
  private fb           = inject(FormBuilder);
  private msg          = inject(MessageService);
  private translate    = inject(TranslateService);
  readonly cdr         = inject(ChangeDetectorRef);
  private destroy$     = new Subject<void>();

  all      = signal<any[]>([]);
  filtered = signal<any[]>([]);
  loading  = signal(true);
  saving   = signal(false);
  deleting = signal(false);

  showDialog     = false;
  showDeleteModal = false;
  editing: any   = null;
  deletingItem: any = null;

  searchQuery  = '';
  activeStatus = 'ALL';

  readonly statusFilters = [
    { label: 'All',      value: 'ALL'    },
    { label: 'Active',   value: 'active' },
    { label: 'Inactive', value: 'inactive' },
  ];

  form = this.fb.group({
    code:          ['', [Validators.required, Validators.minLength(3), Validators.maxLength(3)]],
    name:          ['', Validators.required],
    symbol:        ['', Validators.required],
    decimalPlaces: [2, [Validators.min(0), Validators.max(6)]],
    isActive:      [true],
  });

  ngOnInit() { this.load(); }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  load() {
    this.loading.set(true);
    this.currService.getAll(false).subscribe({
      next: (data) => { this.all.set(data); this.applyFilter(); this.loading.set(false); this.cdr.detectChanges(); },
      error: () => { this.loading.set(false); this.cdr.detectChanges(); },
    });
  }

  hasActiveFilters(): boolean {
    return !!this.searchQuery || this.activeStatus !== 'ALL';
  }

  clearFilters() {
    this.searchQuery = '';
    this.activeStatus = 'ALL';
    this.applyFilter();
  }

  applyFilter() {
    let list = this.all();
    if (this.activeStatus === 'active')   list = list.filter(c => c.isActive);
    if (this.activeStatus === 'inactive') list = list.filter(c => !c.isActive);
    if (this.searchQuery.trim()) {
      const q = this.searchQuery.toLowerCase();
      list = list.filter(c =>
        c.code?.toLowerCase().includes(q) ||
        c.name?.toLowerCase().includes(q) ||
        c.symbol?.toLowerCase().includes(q)
      );
    }
    this.filtered.set(list);
    this.cdr.detectChanges();
  }

  openDialog(c?: any) {
    this.editing = c ?? null;
    this.form.reset({ decimalPlaces: 2, isActive: true });
    if (c) this.form.patchValue(c);
    this.showDialog = true;
    this.cdr.detectChanges();
  }

  save() {
    if (this.form.invalid) { this.form.markAllAsTouched(); this.cdr.detectChanges(); scrollToFirstInvalidField(document.body); return; }
    this.saving.set(true);
    const val = this.form.getRawValue();
    // CreateCurrencyDto doesn't accept isActive (new currencies default to active) — only send it on update.
    const { isActive, ...createVal } = val as any;
    const obs = this.editing
      ? this.http.patch(`/currencies/${this.editing.code}`, val)
      : this.http.post('/currencies', { ...createVal, code: (createVal.code || '').toUpperCase() });

    obs.pipe(takeUntil(this.destroy$), finalize(() => { this.saving.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.msg.add({ severity: 'success', summary: this.translate.instant('CURRENCIES.TOASTS.SAVED_TITLE'), detail: this.translate.instant('CURRENCIES.TOASTS.SAVED') });
          this.showDialog = false;
          this.currService.clearCache();
          this.load();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: m || this.translate.instant('CURRENCIES.TOASTS.SAVE_FAILED') });
        },
      });
  }

  pendingStatusToggle: any = null;
  showStatusConfirm = false;
  isTogglingStatus = false;

  toggleStatus(c: any) {
    this.pendingStatusToggle = c;
    this.showStatusConfirm = true;
  }

  cancelStatusToggle() {
    this.showStatusConfirm = false;
    this.pendingStatusToggle = null;
  }

  confirmStatusToggle() {
    const c = this.pendingStatusToggle;
    if (!c) return;
    c.isUpdating = true;
    this.isTogglingStatus = true;
    this.cdr.detectChanges();
    this.http.patch(`/currencies/${c.code}/status`, {})
      .pipe(takeUntil(this.destroy$), finalize(() => {
        c.isUpdating = false;
        this.isTogglingStatus = false;
        this.showStatusConfirm = false;
        this.pendingStatusToggle = null;
        this.cdr.detectChanges();
      }))
      .subscribe({
        next: () => {
          c.isActive = !c.isActive;
          this.msg.add({ severity: 'success', summary: this.translate.instant('CURRENCIES.TOASTS.UPDATED_TITLE'), detail: `${c.code} ${this.translate.instant(c.isActive ? 'CURRENCIES.TOASTS.ACTIVATED' : 'CURRENCIES.TOASTS.DEACTIVATED')}.` });
          this.applyFilter();
          this.currService.clearCache();
        },
        error: (err) => this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err.error?.message || this.translate.instant('COMMON.TOASTS.OPERATION_FAILED') }),
      });
  }

  confirmDelete(c: any) {
    this.deletingItem = c;
    this.showDeleteModal = true;
    this.cdr.detectChanges();
  }

  executeDelete() {
    if (!this.deletingItem) return;
    this.deleting.set(true);
    this.http.delete(`/currencies/${this.deletingItem.code}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.deleting.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.msg.add({ severity: 'success', summary: this.translate.instant('CURRENCIES.TOASTS.DELETED_TITLE'), detail: `${this.deletingItem.code} ${this.translate.instant('CURRENCIES.TOASTS.DELETED')}` });
          this.showDeleteModal = false;
          this.deletingItem = null;
          this.currService.clearCache();
          this.load();
        },
        error: (err) => this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err.error?.message || this.translate.instant('COMMON.TOASTS.OPERATION_FAILED') }),
      });
  }

  isInvalid(f: string) { const c = this.form.get(f); return !!(c?.invalid && (c.dirty || c.touched)); }

  errorMsg(f: string, label: string) { return getFieldErrorMessage(this.form.get(f), label, this.translate); }
}
