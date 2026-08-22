import { Component, OnInit, OnDestroy, inject, signal, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, FormGroup, Validators } from '@angular/forms';
import { Subject } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';
import { MessageService } from 'primeng/api';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { HasPermissionDirective } from '../../../shared/directives/has-permission.directive';
import { LoadingSkeletonComponent } from '../../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { ConfirmModalComponent } from '../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { ReferenceListService, ReferenceListEntry } from '../../../core/services/reference-list.service';
import { PlatformLanguageService, PlatformLanguage } from '../../../core/services/platform-language.service';
import { getFieldErrorMessage } from '../../../shared/utils/validation.util';
import { InfiniteScrollDirective } from '../../../shared/directives/infinite-scroll.directive';
import { RecordCountComponent } from '../../../shared/components/ui/record-count/record-count.component';
import { GlobalSettingsService } from '../../../core/services/global-settings.service';
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../../shared/components/ui/modal-shell/modal-shell.component';
import { SearchSelectComponent, SearchSelectOption } from '../../../shared/components/ui/search-select/search-select.component';

const LIST_KEYS = [
  'TICKET_CATEGORY',
  'BANK_CATEGORY',
  'CUSTOMER_CATEGORY',
  'GENDER',
  'MARITAL_STATUS',
  'BRANCH_TYPE',
] as const;

/** One language's text on an entry, resolved against the platform language
 * catalog for display — the row shape the "manage value" modal's language
 * list renders. */
interface LanguageTextRow {
  code: string;
  text: string;
  name: string;
  nativeName: string;
  isDefault: boolean;
}

@Component({
  selector: 'app-reference-data',
  standalone: true,
  imports: [
    CommonModule, FormsModule, ReactiveFormsModule, TranslateModule,
    HasPermissionDirective, LoadingSkeletonComponent, ConfirmModalComponent,
    InfiniteScrollDirective, RecordCountComponent, ButtonComponent, ModalShellComponent, SearchSelectComponent,
  ],
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './reference-data.component.html',
})
export class ReferenceDataComponent implements OnInit, OnDestroy {
  private fb = inject(FormBuilder);
  private msg = inject(MessageService);
  private translate = inject(TranslateService);
  private refListSvc = inject(ReferenceListService);
  private languageSvc = inject(PlatformLanguageService);
  private globalSettings = inject(GlobalSettingsService);
  readonly cdr = inject(ChangeDetectorRef);
  private destroy$ = new Subject<void>();

  readonly listKeys = LIST_KEYS;
  activeListKey: (typeof LIST_KEYS)[number] = 'TICKET_CATEGORY';

  // These lists are small, bounded admin-managed sets (also fetched in full
  // elsewhere to populate real dropdowns — see ReferenceListService.raw()/
  // options() — so the underlying fetch here deliberately stays "everything
  // at once," never paginated). What's RENDERED here is still paginated
  // client-side for visual consistency with every other table in the app.
  readonly pageSize = this.globalSettings.getDefaultPageSize();
  visibleCount = this.pageSize;
  get hasMoreVisible(): boolean { return this.visibleCount < this.entries().length; }
  loadMoreVisible() {
    this.visibleCount = Math.min(this.visibleCount + this.pageSize, this.entries().length);
    this.cdr.markForCheck();
  }

  loading = signal(true);
  saving = signal(false);
  deleting = signal(false);
  entries = signal<ReferenceListEntry[]>([]);

  /** Every platform language a text slot can exist for — active ones only,
   * so a deactivated language quietly stops being offered here without
   * losing whatever text it already has saved on any entry. */
  languages = signal<PlatformLanguage[]>([]);

  // ── Create a brand-new value ────────────────────────────────────────────
  // Deliberately minimal — just the value code and its ONE mandatory
  // (default-language) text. Every other language's text is added
  // afterward, one at a time, from the value's own "Manage" modal — that's
  // the same real operation either way (ReferenceListService.update()'s
  // merge semantics), so there's no need to front-load every language
  // before an entry can be saved at all.
  showCreateDialog = false;
  createForm!: FormGroup;

  // ── Manage one value (opened by clicking its row) ───────────────────────
  showManageDialog = false;
  managingEntry: ReferenceListEntry | null = null;
  managingOrder = 0;
  savingOrder = signal(false);

  // Add-or-edit-one-language-text sub-form, shared by both flows — adding a
  // new language and editing an existing one are the exact same backend
  // call (update() merges by key), so one small form covers both.
  showLangForm = false;
  langFormMode: 'add' | 'edit' = 'add';
  langFormCode = '';
  langFormText = '';
  savingLabel = signal(false);

  showDeleteLanguageModal = false;
  deletingLangCode: string | null = null;
  deletingLangLabel = '';

  // ── Delete an entire value ───────────────────────────────────────────────
  showDeleteModal = false;
  deletingItem: ReferenceListEntry | null = null;

  ngOnInit() {
    this.buildCreateForm();
    this.languageSvc.getAll()
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (langs) => { this.languages.set(langs); this.cdr.markForCheck(); },
      });
    this.load();
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  private buildCreateForm() {
    this.createForm = this.fb.group({
      value: ['', [Validators.required, Validators.pattern(/^[A-Z][A-Z0-9_]*$/)]],
      text: ['', Validators.required],
      displayOrder: [0],
    });
  }

  selectList(key: (typeof LIST_KEYS)[number]) {
    if (this.activeListKey === key) return;
    this.activeListKey = key;
    this.visibleCount = this.pageSize;
    this.load();
  }

  load() {
    this.loading.set(true);
    this.cdr.markForCheck();
    this.refListSvc.raw(this.activeListKey, true)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading.set(false); this.cdr.markForCheck(); }))
      .subscribe({
        next: (data) => {
          this.entries.set(data);
          // Keep the open "manage" modal (if any) in sync with the reload —
          // e.g. after adding/editing/removing a language text.
          if (this.managingEntry) {
            this.managingEntry = data.find((e) => e.id === this.managingEntry!.id) ?? this.managingEntry;
          }
          this.cdr.markForCheck();
        },
        error: () => this.cdr.markForCheck(),
      });
  }

  defaultLanguageCode(): string {
    return this.languages().find((l) => l.isDefault)?.code ?? 'en';
  }

  /** The label shown for an entry in a context with no single "current
   * language" (e.g. a confirmation dialog body) — the platform default's
   * label, falling back to whatever label exists. */
  defaultLabel(entry: ReferenceListEntry | null): string {
    if (!entry) return '';
    const def = this.defaultLanguageCode();
    return entry.labels[def] ?? Object.values(entry.labels)[0] ?? entry.value;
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
    this.createForm.reset({ value: '', text: '', displayOrder: this.entries().length + 1 });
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
    const labels = { [this.defaultLanguageCode()]: (v.text as string).trim() };
    this.refListSvc.create({
      listKey: this.activeListKey,
      value: (v.value as string).trim().toUpperCase(),
      labels,
      displayOrder: v.displayOrder ?? 0,
    })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.saving.set(false); this.cdr.markForCheck(); }))
      .subscribe({
        next: () => {
          this.showCreateDialog = false;
          this.msg.add({ severity: 'success', summary: this.translate.instant('COMMON.SAVED'), detail: this.translate.instant('REFERENCE_DATA.SAVED_DETAIL') });
          this.load();
        },
        error: (err) => {
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('COMMON.ERRORS.SYSTEM_ERROR_DETAIL') });
        },
      });
  }

  // ── Manage one value ─────────────────────────────────────────────────────
  openManageDialog(entry: ReferenceListEntry) {
    this.managingEntry = entry;
    this.managingOrder = entry.displayOrder;
    this.showLangForm = false;
    this.showManageDialog = true;
  }

  closeManageDialog() {
    this.showManageDialog = false;
    this.managingEntry = null;
  }

  /** This entry's saved language texts, resolved against the platform
   * language catalog — default language always first, then alphabetical. */
  languageRows(): LanguageTextRow[] {
    if (!this.managingEntry) return [];
    return Object.entries(this.managingEntry.labels)
      .map(([code, text]) => {
        const lang = this.languages().find((l) => l.code === code);
        return { code, text, name: lang?.name ?? code, nativeName: lang?.nativeName ?? '', isDefault: lang?.isDefault ?? code === this.defaultLanguageCode() };
      })
      .sort((a, b) => (Number(b.isDefault) - Number(a.isDefault)) || a.name.localeCompare(b.name));
  }

  /** Active platform languages this entry doesn't have text for yet — the
   * only ones offered in the "Add Language" form. */
  availableLanguagesToAdd(): PlatformLanguage[] {
    if (!this.managingEntry) return [];
    const used = new Set(Object.keys(this.managingEntry.labels));
    return this.languages().filter((l) => !used.has(l.code));
  }

  get langFormCodeOptions(): SearchSelectOption[] {
    const source = this.langFormMode === 'edit' ? this.languages() : this.availableLanguagesToAdd();
    return source.map((l) => ({ value: l.code, label: `${l.name} (${l.nativeName})` }));
  }

  saveOrder() {
    if (!this.managingEntry) return;
    this.savingOrder.set(true);
    this.refListSvc.update(this.managingEntry.id, this.activeListKey, { displayOrder: this.managingOrder })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.savingOrder.set(false); this.cdr.markForCheck(); }))
      .subscribe({
        next: () => {
          this.msg.add({ severity: 'success', summary: this.translate.instant('COMMON.SAVED'), detail: this.translate.instant('REFERENCE_DATA.ORDER_SAVED_DETAIL') });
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

  cancelLangForm() {
    this.showLangForm = false;
  }

  saveLangForm() {
    if (!this.managingEntry || !this.langFormCode || !this.langFormText.trim()) return;
    this.savingLabel.set(true);
    const isAdd = this.langFormMode === 'add';
    this.refListSvc.update(this.managingEntry.id, this.activeListKey, { labels: { [this.langFormCode]: this.langFormText.trim() } })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.savingLabel.set(false); this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => {
          this.managingEntry = res.data;
          this.showLangForm = false;
          this.msg.add({
            severity: 'success',
            summary: this.translate.instant('COMMON.SAVED'),
            detail: this.translate.instant(isAdd ? 'REFERENCE_DATA.LANGUAGE_ADDED_DETAIL' : 'REFERENCE_DATA.SAVED_DETAIL'),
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
    if (!this.managingEntry || !this.deletingLangCode) return;
    this.deleting.set(true);
    this.refListSvc.removeLabel(this.managingEntry.id, this.activeListKey, this.deletingLangCode)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.deleting.set(false); this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => {
          this.managingEntry = res.data;
          this.showDeleteLanguageModal = false;
          this.msg.add({ severity: 'success', summary: this.translate.instant('COMMON.DELETED'), detail: this.translate.instant('REFERENCE_DATA.LANGUAGE_REMOVED_DETAIL') });
          this.load();
        },
        error: (err) => {
          this.showDeleteLanguageModal = false;
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('COMMON.ERRORS.SYSTEM_ERROR_DETAIL') });
        },
      });
  }

  // ── Status toggle (unchanged — still directly on the table row) ────────
  toggleStatus(entry: ReferenceListEntry, event: Event) {
    event.stopPropagation();
    entry.isUpdating = true;
    this.refListSvc.toggleStatus(entry.id, this.activeListKey, !entry.isActive)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: () => this.load(),
        error: (err) => {
          entry.isUpdating = false;
          this.cdr.markForCheck();
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('COMMON.ERRORS.SYSTEM_ERROR_DETAIL') });
        },
      });
  }

  // ── Delete an entire value ───────────────────────────────────────────────
  confirmDelete(entry: ReferenceListEntry) {
    this.deletingItem = entry;
    this.showDeleteModal = true;
  }

  executeDelete() {
    if (!this.deletingItem) return;
    this.deleting.set(true);
    this.refListSvc.remove(this.deletingItem.id, this.activeListKey)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.deleting.set(false); this.cdr.markForCheck(); }))
      .subscribe({
        next: () => {
          this.showDeleteModal = false;
          // The value being managed no longer exists — close that modal too.
          if (this.managingEntry?.id === this.deletingItem!.id) this.closeManageDialog();
          this.msg.add({ severity: 'success', summary: this.translate.instant('COMMON.DELETED'), detail: this.translate.instant('REFERENCE_DATA.DELETED_DETAIL') });
          this.load();
        },
        error: (err) => {
          this.showDeleteModal = false;
          this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err?.error?.message || this.translate.instant('COMMON.ERRORS.SYSTEM_ERROR_DETAIL') });
        },
      });
  }
}
