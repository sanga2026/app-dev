import { Component, OnInit, OnDestroy, inject, signal, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, FormGroup, Validators } from '@angular/forms';
import { Subject } from 'rxjs';
import { takeUntil, debounceTime, distinctUntilChanged, finalize } from 'rxjs/operators';
import { MessageService } from 'primeng/api';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { LoadingSkeletonComponent } from '../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { ConfirmModalComponent } from '../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { SystemMessageService, SystemMessage } from '../../../core/services/system-message.service';
import { PlatformLanguageService, PlatformLanguage } from '../../../core/services/platform-language.service';
import { getFieldErrorMessage } from '../../../shared/utils/validation.util';
import { InfiniteScrollDirective } from '../../../shared/directives/infinite-scroll.directive';
import { RecordCountComponent } from '../../../shared/components/ui/record-count/record-count.component';
import { GlobalSettingsService } from '../../../core/services/global-settings.service';
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../../shared/components/ui/modal-shell/modal-shell.component';
import { SearchSelectComponent, SearchSelectOption } from '../../../shared/components/ui/search-select/search-select.component';
import { formatEnumLabel } from '../../../shared/utils/format.util';

/** One language's text on a message, resolved against the platform language
 * catalog for display — the row shape the "manage message" modal's language
 * list renders. Same shape reference-data.component.ts's own LanguageTextRow
 * uses for the identical UI pattern. */
interface LanguageTextRow {
  code: string;
  text: string;
  name: string;
  nativeName: string;
  isDefault: boolean;
}

// Kept in sync with SystemMessageCategory (api/src/modules/system-messages/
// entities/system-message.entity.ts) — one category per module/table.
const DEFAULT_CATEGORIES = [
  'VALIDATION', 'AUTH', 'USERS', 'ROLES', 'BANKS', 'BRANCHES', 'CUSTOMERS', 'ACCOUNTS', 'LOANS',
  'ACCOUNT_PRODUCTS', 'TICKETS', 'CHAT', 'NOTIFICATIONS', 'SUPPORT_ACCESS', 'GEOGRAPHY', 'CURRENCIES',
  'MASTER_DATA', 'REFERENCE_DATA', 'CUSTOM_FIELDS', 'NUMBER_RANGES', 'RECORD_LOCKS', 'BILLING',
  'SUBSCRIPTION_PLANS', 'PROMOTIONS', 'FEATURE_ACCESS', 'GLOBAL_SETTINGS', 'REPORTS', 'SYSTEM_JOBS',
  'SYSTEM_LOGS', 'UPLOADS', 'SYSTEM',
];

@Component({
  selector: 'app-system-messages',
  standalone: true,
  imports: [
    CommonModule, FormsModule, ReactiveFormsModule, TranslateModule,
    HasPermissionDirective, LoadingSkeletonComponent, ConfirmModalComponent,
    InfiniteScrollDirective, RecordCountComponent, ButtonComponent, ModalShellComponent,
    SearchSelectComponent,
  ],
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './system-messages.component.html',
})
export class SystemMessagesComponent implements OnInit, OnDestroy {
  private fb = inject(FormBuilder);
  private msg = inject(MessageService);
  private translate = inject(TranslateService);
  private messagesSvc = inject(SystemMessageService);
  private languageSvc = inject(PlatformLanguageService);
  private globalSettings = inject(GlobalSettingsService);
  readonly cdr = inject(ChangeDetectorRef);
  private destroy$ = new Subject<void>();
  private searchSubject = new Subject<string>();

  readonly pageSize = this.globalSettings.getDefaultPageSize();
  visibleCount = this.pageSize;
  get hasMoreVisible(): boolean { return this.visibleCount < this.messages().length; }
  loadMoreVisible() {
    this.visibleCount = Math.min(this.visibleCount + this.pageSize, this.messages().length);
    this.cdr.markForCheck();
  }

  loading = signal(true);
  saving = signal(false);
  deleting = signal(false);
  messages = signal<SystemMessage[]>([]);
  categories = signal<string[]>([]);

  categoryFilter = '';
  searchQuery = '';

  readonly categoryLabel = formatEnumLabel;

  get categorySelectOptions(): SearchSelectOption[] {
    return [
      { value: '', label: this.translate.instant('SYSTEM_MESSAGES.ALL_CATEGORIES') },
      ...this.categories().map((c) => ({ value: c, label: formatEnumLabel(c) })),
    ];
  }

  languages = signal<PlatformLanguage[]>([]);

  // ── Create a brand-new message ──────────────────────────────────────────
  showCreateDialog = false;
  createForm!: FormGroup;
  get createCategoryOptions(): SearchSelectOption[] {
    const merged = [...new Set([...DEFAULT_CATEGORIES, ...this.categories()])].sort();
    return merged.map((c) => ({ value: c, label: formatEnumLabel(c) }));
  }

  // ── Manage one message (opened by clicking its row) ─────────────────────
  showManageDialog = false;
  managingMessage: SystemMessage | null = null;
  managingCategory = '';
  managingDescription = '';
  savingMeta = signal(false);

  showLangForm = false;
  langFormMode: 'add' | 'edit' = 'add';
  langFormCode = '';
  langFormText = '';
  savingText = signal(false);

  showDeleteLanguageModal = false;
  deletingLangCode: string | null = null;
  deletingLangLabel = '';

  showDeleteModal = false;
  deletingItem: SystemMessage | null = null;

  ngOnInit() {
    this.buildCreateForm();
    this.languageSvc.getAll().pipe(takeUntil(this.destroy$)).subscribe({
      next: (langs) => { this.languages.set(langs); this.cdr.markForCheck(); },
    });
    this.loadCategories();
    this.searchSubject.pipe(takeUntil(this.destroy$), debounceTime(350), distinctUntilChanged())
      .subscribe((q) => { this.searchQuery = q; this.visibleCount = this.pageSize; this.load(); });
    this.load();
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  private buildCreateForm() {
    this.createForm = this.fb.group({
      code: ['', [Validators.required, Validators.pattern(/^[A-Z][A-Z0-9_.]*$/)]],
      category: ['', Validators.required],
      text: ['', Validators.required],
      description: [''],
    });
  }

  private loadCategories() {
    this.messagesSvc.categories().pipe(takeUntil(this.destroy$)).subscribe({
      next: (r) => { this.categories.set(r.data); this.cdr.markForCheck(); },
    });
  }

  onSearch(event: Event) { this.searchSubject.next((event.target as HTMLInputElement).value); }
  setCategoryFilter(v: string) { this.categoryFilter = v; this.visibleCount = this.pageSize; this.load(); }
  hasActiveFilters(): boolean { return !!this.categoryFilter || !!this.searchQuery; }
  clearFilters() {
    this.categoryFilter = ''; this.searchQuery = '';
    this.visibleCount = this.pageSize;
    this.load();
  }

  load() {
    this.loading.set(true);
    this.cdr.markForCheck();
    this.messagesSvc.findAll({ category: this.categoryFilter || undefined, search: this.searchQuery || undefined, includeInactive: true })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading.set(false); this.cdr.markForCheck(); }))
      .subscribe({
        next: (r) => {
          this.messages.set(r.data);
          if (this.managingMessage) {
            this.managingMessage = r.data.find((m) => m.id === this.managingMessage!.id) ?? this.managingMessage;
          }
          this.cdr.markForCheck();
        },
        error: () => this.cdr.markForCheck(),
      });
  }

  defaultLanguageCode(): string {
    return this.languages().find((l) => l.isDefault)?.code ?? 'en';
  }

  /** SAP-message-class-style display number, e.g. "AUTH-003" — see
   * SystemMessage.messageNumber's own doc comment. */
  messageNumberLabel(m: SystemMessage): string {
    return `${m.category}-${String(m.messageNumber).padStart(3, '0')}`;
  }

  /** The text shown for a message in a context with no single "current
   * language" (e.g. the table row, a confirmation dialog) — the platform
   * default's text, falling back to whatever text exists. */
  defaultText(m: SystemMessage | null): string {
    if (!m) return '';
    const def = this.defaultLanguageCode();
    return m.texts[def] ?? Object.values(m.texts)[0] ?? '';
  }

  isInvalid(form: FormGroup, field: string): boolean {
    const c = form.get(field);
    return !!(c && c.invalid && (c.dirty || c.touched));
  }
  errorMsg(form: FormGroup, field: string, label: string): string {
    return getFieldErrorMessage(form.get(field), label, this.translate);
  }

  // ── Create ───────────────────────────────────────────────────────────────
  openCreateDialog() {
    this.buildCreateForm();
    this.showCreateDialog = true;
  }

  saveCreate() {
    if (this.createForm.invalid) {
      this.createForm.markAllAsTouched();
      this.cdr.markForCheck();
      return;
    }
    this.saving.set(true);
    const v = this.createForm.getRawValue();
    const texts = { [this.defaultLanguageCode()]: (v.text as string).trim() };
    this.messagesSvc.create({
      code: (v.code as string).trim().toUpperCase(),
      category: v.category as string,
      texts,
      description: (v.description as string)?.trim() || undefined,
    })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.saving.set(false); this.cdr.markForCheck(); }))
      .subscribe({
        next: () => {
          this.showCreateDialog = false;
          this.msg.add({ severity: 'success', summary: this.translate.instant('COMMON.SAVED'), detail: this.translate.instant('SYSTEM_MESSAGES.SAVED_DETAIL') });
          this.loadCategories();
          this.load();
        },
        error: (err) => {
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('COMMON.ERRORS.SYSTEM_ERROR_DETAIL') });
        },
      });
  }

  // ── Manage one message ────────────────────────────────────────────────────
  openManageDialog(m: SystemMessage) {
    this.managingMessage = m;
    this.managingCategory = m.category;
    this.managingDescription = m.description ?? '';
    this.showLangForm = false;
    this.showManageDialog = true;
  }

  closeManageDialog() {
    this.showManageDialog = false;
    this.managingMessage = null;
  }

  languageRows(): LanguageTextRow[] {
    if (!this.managingMessage) return [];
    return Object.entries(this.managingMessage.texts)
      .map(([code, text]) => {
        const lang = this.languages().find((l) => l.code === code);
        return { code, text, name: lang?.name ?? code, nativeName: lang?.nativeName ?? '', isDefault: lang?.isDefault ?? code === this.defaultLanguageCode() };
      })
      .sort((a, b) => (Number(b.isDefault) - Number(a.isDefault)) || a.name.localeCompare(b.name));
  }

  availableLanguagesToAdd(): PlatformLanguage[] {
    if (!this.managingMessage) return [];
    const used = new Set(Object.keys(this.managingMessage.texts));
    return this.languages().filter((l) => !used.has(l.code));
  }

  get langFormCodeOptions(): SearchSelectOption[] {
    const source = this.langFormMode === 'edit' ? this.languages() : this.availableLanguagesToAdd();
    return source.map((l) => ({ value: l.code, label: `${l.name} (${l.nativeName})` }));
  }

  saveMeta() {
    if (!this.managingMessage) return;
    this.savingMeta.set(true);
    this.messagesSvc.update(this.managingMessage.id, {
      category: this.managingCategory,
      description: this.managingDescription?.trim() || undefined,
    })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.savingMeta.set(false); this.cdr.markForCheck(); }))
      .subscribe({
        next: () => {
          this.msg.add({ severity: 'success', summary: this.translate.instant('COMMON.SAVED'), detail: this.translate.instant('SYSTEM_MESSAGES.SAVED_DETAIL') });
          this.loadCategories();
          this.load();
        },
        error: (err) => {
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('COMMON.ERRORS.SYSTEM_ERROR_DETAIL') });
        },
      });
  }

  // ── Add / edit one language's text ──────────────────────────────────────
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
    if (!this.managingMessage || !this.langFormCode || !this.langFormText.trim()) return;
    this.savingText.set(true);
    const isAdd = this.langFormMode === 'add';
    this.messagesSvc.update(this.managingMessage.id, { texts: { [this.langFormCode]: this.langFormText.trim() } })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.savingText.set(false); this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => {
          this.managingMessage = res.data;
          this.showLangForm = false;
          this.msg.add({
            severity: 'success',
            summary: this.translate.instant('COMMON.SAVED'),
            detail: this.translate.instant(isAdd ? 'SYSTEM_MESSAGES.LANGUAGE_ADDED_DETAIL' : 'SYSTEM_MESSAGES.SAVED_DETAIL'),
          });
          this.load();
        },
        error: (err) => {
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('COMMON.ERRORS.SYSTEM_ERROR_DETAIL') });
        },
      });
  }

  // ── Remove one language's text ──────────────────────────────────────────
  confirmDeleteLanguage(row: LanguageTextRow) {
    this.deletingLangCode = row.code;
    this.deletingLangLabel = `${row.name}${row.nativeName ? ' (' + row.nativeName + ')' : ''}`;
    this.showDeleteLanguageModal = true;
  }

  executeDeleteLanguage() {
    if (!this.managingMessage || !this.deletingLangCode) return;
    this.deleting.set(true);
    this.messagesSvc.removeText(this.managingMessage.id, this.deletingLangCode)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.deleting.set(false); this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => {
          this.managingMessage = res.data;
          this.showDeleteLanguageModal = false;
          this.msg.add({ severity: 'success', summary: this.translate.instant('COMMON.DELETED'), detail: this.translate.instant('SYSTEM_MESSAGES.LANGUAGE_REMOVED_DETAIL') });
          this.load();
        },
        error: (err) => {
          this.showDeleteLanguageModal = false;
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('COMMON.ERRORS.SYSTEM_ERROR_DETAIL') });
        },
      });
  }

  // ── Status toggle ────────────────────────────────────────────────────────
  toggleStatus(m: SystemMessage, event: Event) {
    event.stopPropagation();
    m.isUpdating = true;
    this.messagesSvc.toggleStatus(m.id, !m.isActive)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: () => this.load(),
        error: (err) => {
          m.isUpdating = false;
          this.cdr.markForCheck();
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('COMMON.ERRORS.SYSTEM_ERROR_DETAIL') });
        },
      });
  }

  // ── Delete an entire message ─────────────────────────────────────────────
  confirmDelete(m: SystemMessage) {
    this.deletingItem = m;
    this.showDeleteModal = true;
  }

  executeDelete() {
    if (!this.deletingItem) return;
    this.deleting.set(true);
    this.messagesSvc.remove(this.deletingItem.id)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.deleting.set(false); this.cdr.markForCheck(); }))
      .subscribe({
        next: () => {
          this.showDeleteModal = false;
          if (this.managingMessage?.id === this.deletingItem!.id) this.closeManageDialog();
          this.msg.add({ severity: 'success', summary: this.translate.instant('COMMON.DELETED'), detail: this.translate.instant('SYSTEM_MESSAGES.DELETED_DETAIL') });
          this.loadCategories();
          this.load();
        },
        error: (err) => {
          this.showDeleteModal = false;
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('COMMON.ERRORS.SYSTEM_ERROR_DETAIL') });
        },
      });
  }
}
