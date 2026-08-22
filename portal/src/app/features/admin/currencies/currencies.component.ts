import { Component, OnInit, OnDestroy, inject, signal, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { scrollToFirstInvalidField } from '../../../core/utils/form-scroll.util';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, FormGroup, Validators } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';
import { MessageService } from 'primeng/api';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { LoadingSkeletonComponent } from '../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { ConfirmModalComponent } from '../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { getFieldErrorMessage } from '../../../shared/utils/validation.util';
import { CurrenciesService } from '../../../shared/services/currencies.service';
import { Currency } from '../../../shared/models/currency.model';
import { PlatformLanguageService, PlatformLanguage } from '../../../core/services/platform-language.service';
import { RecordCountComponent } from '../../../shared/components/ui/record-count/record-count.component';
import { InfiniteScrollDirective } from '../../../shared/directives/infinite-scroll.directive';
import { GlobalSettingsService } from '../../../core/services/global-settings.service';
import { SearchSelectComponent, SearchSelectOption } from '../../../shared/components/ui/search-select/search-select.component';
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../../shared/components/ui/modal-shell/modal-shell.component';

/** One language's name on a currency, resolved against the platform
 * language catalog for display — the row shape the "manage" modal's
 * language list renders. Same shape Reference Data's modal uses. */
interface LanguageTextRow {
  code: string;
  text: string;
  name: string;
  nativeName: string;
  isDefault: boolean;
}

@Component({
  selector: 'app-currencies',
  standalone: true,
  imports: [
    CommonModule, FormsModule, ReactiveFormsModule, TranslateModule,
    HasPermissionDirective, LoadingSkeletonComponent, ConfirmModalComponent, RecordCountComponent,
    InfiniteScrollDirective, SearchSelectComponent, ButtonComponent, ModalShellComponent,
  ],
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './currencies.component.html',
})
export class CurrenciesComponent implements OnInit, OnDestroy {
  private http         = inject(HttpClient);
  private currService  = inject(CurrenciesService);
  private languageSvc  = inject(PlatformLanguageService);
  private fb           = inject(FormBuilder);
  private msg          = inject(MessageService);
  private translate    = inject(TranslateService);
  private globalSettings = inject(GlobalSettingsService);
  readonly cdr         = inject(ChangeDetectorRef);
  private destroy$     = new Subject<void>();
  readonly resolveLabel = (c: Currency) => this.currService.resolveLabel(c);

  readonly pageSize = this.globalSettings.getDefaultPageSize();
  visibleCount = this.pageSize;
  get hasMoreVisible(): boolean { return this.visibleCount < this.filtered().length; }
  loadMoreVisible() {
    this.visibleCount = Math.min(this.visibleCount + this.pageSize, this.filtered().length);
    this.cdr.markForCheck();
  }

  all      = signal<Currency[]>([]);
  filtered = signal<Currency[]>([]);
  loading  = signal(true);
  saving   = signal(false);
  deleting = signal(false);

  /** Every active platform language a name slot can exist for. */
  languages = signal<PlatformLanguage[]>([]);

  showDeleteModal = false;
  deletingItem: Currency | null = null;

  searchQuery  = '';
  activeStatus = 'ALL';

  readonly statusFilters = [
    { label: 'COMMON.FILTERS.ALL', value: 'ALL'    },
    { label: 'COMMON.ACTIVE',      value: 'active' },
    { label: 'COMMON.INACTIVE',    value: 'inactive' },
  ];

  get statusSelectOptions(): SearchSelectOption[] {
    return this.statusFilters.map((f) => ({ value: f.value, label: this.translate.instant(f.label) }));
  }

  // ── Create a brand-new currency ─────────────────────────────────────────
  // Minimal, matching Reference Data's redesign: code/symbol/decimals plus
  // ONE mandatory (default-language) name. Every other language's name is
  // added afterward, one at a time, from the currency's own Manage modal.
  showCreateDialog = false;
  createForm!: FormGroup;

  // ── Manage one currency (opened by clicking its row) ────────────────────
  showManageDialog = false;
  managingEntry: Currency | null = null;
  managingSymbol = '';
  managingDecimalPlaces = 2;
  savingBasics = signal(false);

  // Add-or-edit-one-language-name sub-form, shared by both flows.
  showLangForm = false;
  langFormMode: 'add' | 'edit' = 'add';
  langFormCode = '';
  langFormText = '';
  savingLabel = signal(false);

  showDeleteLanguageModal = false;
  deletingLangCode: string | null = null;
  deletingLangLabel = '';

  pendingStatusToggle: Currency | null = null;
  showStatusConfirm = false;
  isTogglingStatus = false;

  ngOnInit() {
    this.buildCreateForm();
    this.languageSvc.getAll()
      .pipe(takeUntil(this.destroy$))
      .subscribe({ next: (langs) => { this.languages.set(langs); this.cdr.markForCheck(); } });
    this.load();
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  private buildCreateForm() {
    this.createForm = this.fb.group({
      code:          ['', [Validators.required, Validators.minLength(3), Validators.maxLength(3)]],
      symbol:        ['', Validators.required],
      decimalPlaces: [2, [Validators.min(0), Validators.max(6)]],
      text:          ['', Validators.required],
    });
  }

  load() {
    this.loading.set(true);
    this.currService.getAll(false).subscribe({
      next: (data) => {
        this.all.set(data);
        this.applyFilter();
        // Keep the open "manage" modal (if any) in sync with the reload —
        // e.g. after adding/editing/removing a language name.
        if (this.managingEntry) {
          this.managingEntry = data.find((c) => c.code === this.managingEntry!.code) ?? this.managingEntry;
        }
        this.loading.set(false);
        this.cdr.detectChanges();
      },
      error: () => { this.loading.set(false); this.cdr.detectChanges(); },
    });
  }

  defaultLanguageCode(): string {
    return this.languages().find((l) => l.isDefault)?.code ?? 'en';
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
    if (this.activeStatus === 'active')   list = list.filter((c) => c.isActive);
    if (this.activeStatus === 'inactive') list = list.filter((c) => !c.isActive);
    if (this.searchQuery.trim()) {
      const q = this.searchQuery.toLowerCase();
      list = list.filter((c) =>
        c.code?.toLowerCase().includes(q) ||
        c.symbol?.toLowerCase().includes(q) ||
        Object.values(c.labels || {}).some((v) => v.toLowerCase().includes(q))
      );
    }
    this.filtered.set(list);
    this.visibleCount = this.pageSize;
    this.cdr.detectChanges();
  }

  isInvalid(form: FormGroup, field: string) { const c = form.get(field); return !!(c?.invalid && (c.dirty || c.touched)); }
  errorMsg(form: FormGroup, field: string, label: string) { return getFieldErrorMessage(form.get(field), label, this.translate); }

  // ── Create ───────────────────────────────────────────────────────────────
  openCreateDialog() {
    this.buildCreateForm();
    this.createForm.reset({ symbol: '', decimalPlaces: 2, text: '' });
    this.showCreateDialog = true;
  }

  saveCreate() {
    if (this.createForm.invalid) { this.createForm.markAllAsTouched(); this.cdr.detectChanges(); scrollToFirstInvalidField(document.body); return; }
    this.saving.set(true);
    const v = this.createForm.getRawValue();
    const labels = { [this.defaultLanguageCode()]: (v.text as string).trim() };
    this.http.post('/currencies', {
      code: (v.code as string).trim().toUpperCase(),
      symbol: v.symbol,
      decimalPlaces: v.decimalPlaces,
      labels,
    })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.saving.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.msg.add({ severity: 'success', summary: this.translate.instant('CURRENCIES.TOASTS.SAVED_TITLE'), detail: this.translate.instant('CURRENCIES.TOASTS.SAVED') });
          this.showCreateDialog = false;
          this.currService.clearCache();
          this.load();
        },
        error: (err) => {
          const m = Array.isArray(err.error?.message) ? err.error.message[0] : err.error?.message;
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: m || this.translate.instant('CURRENCIES.TOASTS.SAVE_FAILED') });
        },
      });
  }

  // ── Manage one currency ──────────────────────────────────────────────────
  openManageDialog(c: Currency) {
    this.managingEntry = c;
    this.managingSymbol = c.symbol;
    this.managingDecimalPlaces = c.decimalPlaces;
    this.showLangForm = false;
    this.showManageDialog = true;
  }

  closeManageDialog() {
    this.showManageDialog = false;
    this.managingEntry = null;
  }

  languageRows(): LanguageTextRow[] {
    if (!this.managingEntry) return [];
    return Object.entries(this.managingEntry.labels)
      .map(([code, text]) => {
        const lang = this.languages().find((l) => l.code === code);
        return { code, text, name: lang?.name ?? code, nativeName: lang?.nativeName ?? '', isDefault: lang?.isDefault ?? code === this.defaultLanguageCode() };
      })
      .sort((a, b) => (Number(b.isDefault) - Number(a.isDefault)) || a.name.localeCompare(b.name));
  }

  availableLanguagesToAdd(): PlatformLanguage[] {
    if (!this.managingEntry) return [];
    const used = new Set(Object.keys(this.managingEntry.labels));
    return this.languages().filter((l) => !used.has(l.code));
  }

  get langFormCodeOptions(): SearchSelectOption[] {
    const source = this.langFormMode === 'edit' ? this.languages() : this.availableLanguagesToAdd();
    return source.map((l) => ({ value: l.code, label: `${l.name} (${l.nativeName})` }));
  }

  saveBasics() {
    if (!this.managingEntry) return;
    this.savingBasics.set(true);
    this.currService.update(this.managingEntry.code, { symbol: this.managingSymbol, decimalPlaces: this.managingDecimalPlaces })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.savingBasics.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.msg.add({ severity: 'success', summary: this.translate.instant('CURRENCIES.TOASTS.UPDATED_TITLE'), detail: this.translate.instant('CURRENCIES.TOASTS.SAVED') });
          this.load();
        },
        error: (err) => this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err.error?.message || this.translate.instant('COMMON.TOASTS.OPERATION_FAILED') }),
      });
  }

  // ── Add / edit one language's name ──────────────────────────────────────
  openAddLangForm() {
    const first = this.availableLanguagesToAdd()[0];
    if (!first) return;
    this.langFormMode = 'add';
    this.langFormCode = first.code;
    this.langFormText = '';
    this.showLangForm = true;
  }

  openEditLangForm(row: LanguageTextRow) {
    this.langFormMode = 'edit';
    this.langFormCode = row.code;
    this.langFormText = row.text;
    this.showLangForm = true;
  }

  cancelLangForm() { this.showLangForm = false; }

  saveLangForm() {
    if (!this.managingEntry || !this.langFormCode || !this.langFormText.trim()) return;
    this.savingLabel.set(true);
    const isAdd = this.langFormMode === 'add';
    this.currService.update(this.managingEntry.code, { labels: { [this.langFormCode]: this.langFormText.trim() } })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.savingLabel.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: (res) => {
          this.managingEntry = res;
          this.showLangForm = false;
          this.msg.add({
            severity: 'success',
            summary: this.translate.instant('COMMON.SAVED'),
            detail: this.translate.instant(isAdd ? 'REFERENCE_DATA.LANGUAGE_ADDED_DETAIL' : 'REFERENCE_DATA.SAVED_DETAIL'),
          });
          this.load();
        },
        error: (err) => this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err.error?.message || this.translate.instant('COMMON.TOASTS.OPERATION_FAILED') }),
      });
  }

  // ── Remove one language's name ───────────────────────────────────────────
  confirmDeleteLanguage(row: LanguageTextRow) {
    this.deletingLangCode = row.code;
    this.deletingLangLabel = `${row.name}${row.nativeName ? ' (' + row.nativeName + ')' : ''}`;
    this.showDeleteLanguageModal = true;
  }

  executeDeleteLanguage() {
    if (!this.managingEntry || !this.deletingLangCode) return;
    this.deleting.set(true);
    this.currService.removeLabel(this.managingEntry.code, this.deletingLangCode)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.deleting.set(false); this.cdr.detectChanges(); }))
      .subscribe({
        next: (res) => {
          this.managingEntry = res;
          this.showDeleteLanguageModal = false;
          this.msg.add({ severity: 'success', summary: this.translate.instant('COMMON.DELETED'), detail: this.translate.instant('REFERENCE_DATA.LANGUAGE_REMOVED_DETAIL') });
          this.load();
        },
        error: (err) => {
          this.showDeleteLanguageModal = false;
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err.error?.message || this.translate.instant('COMMON.TOASTS.OPERATION_FAILED') });
        },
      });
  }

  // ── Status toggle (unchanged confirm-first pattern) ─────────────────────
  toggleStatus(c: Currency, event: Event) {
    event.stopPropagation();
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

  // ── Delete an entire currency ────────────────────────────────────────────
  confirmDelete(c: Currency) {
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
          this.msg.add({ severity: 'success', summary: this.translate.instant('CURRENCIES.TOASTS.DELETED_TITLE'), detail: `${this.deletingItem!.code} ${this.translate.instant('CURRENCIES.TOASTS.DELETED')}` });
          this.showDeleteModal = false;
          if (this.managingEntry?.code === this.deletingItem!.code) this.closeManageDialog();
          this.deletingItem = null;
          this.currService.clearCache();
          this.load();
        },
        error: (err) => this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err.error?.message || this.translate.instant('COMMON.TOASTS.OPERATION_FAILED') }),
      });
  }
}
