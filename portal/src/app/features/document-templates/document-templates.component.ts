import { ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { PdfPreviewService } from '../../shared/services/pdf-preview.service';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { HttpErrorResponse } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { forkJoin } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { extractErrorMessage } from '../../shared/utils/error.util';
import { ButtonComponent } from '../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../shared/components/ui/modal-shell/modal-shell.component';
import { ConfirmModalComponent } from '../../shared/components/modals/confirm-modal/confirm-modal.component';
import { LoadingSkeletonComponent } from '../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { SearchSelectComponent, SearchSelectOption } from '../../shared/components/ui/search-select/search-select.component';
import {
  DocumentCatalog, DocumentDefault, DocumentTemplate, DocumentTemplatesService, DocumentType,
} from '../../shared/services/document-templates.service';
import { DOC_TYPE_ICONS } from './document-type-icons';

type Owner = 'ALL' | 'STANDARD' | 'OURS';

/**
 * Forms & Reports: every printable form (passbook, statements, certificates,
 * letters). The platform looks after the standard forms; a bank can copy
 * one or start from scratch, and picks which form prints for each document.
 */
import { FormTextPipe, formText } from './form-text';

@Component({
  selector: 'app-document-templates',
  standalone: true,
  imports: [
    CommonModule, FormsModule, RouterModule, TranslateModule, ButtonComponent, ModalShellComponent,
    ConfirmModalComponent, LoadingSkeletonComponent, SearchSelectComponent, FormTextPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './document-templates.component.html',
})
export class DocumentTemplatesComponent implements OnInit, OnDestroy {
  private svc = inject(DocumentTemplatesService);
  private auth = inject(AuthService);
  private router = inject(Router);
  private sanitizer = inject(DomSanitizer);
  private pdf = inject(PdfPreviewService);
  private toast = inject(MessageService);
  private translate = inject(TranslateService);
  private cdr = inject(ChangeDetectorRef);

  readonly icons = DOC_TYPE_ICONS;
  readonly isPlatform = !this.auth.getUserProfile()?.bankId;
  readonly canCreate = this.auth.hasPermission('document-templates', 'create');
  readonly canUpdate = this.auth.hasPermission('document-templates', 'update');
  readonly canDelete = this.auth.hasPermission('document-templates', 'delete');

  loading = signal(true);
  forms = signal<DocumentTemplate[]>([]);
  defaults = signal<DocumentDefault[]>([]);
  catalog = signal<DocumentCatalog | null>(null);
  typeFilter = signal<string | null>(null);
  owner = signal<Owner>('ALL');
  search = signal('');
  savingDefault = signal<string | null>(null);

  filtered = computed(() => {
    const q = this.search().trim().toLowerCase();
    return this.forms().filter((f) =>
      (!this.typeFilter() || f.documentType === this.typeFilter()) &&
      (this.owner() === 'ALL' || (this.owner() === 'STANDARD') === f.isStandard) &&
      (!q || f.name.toLowerCase().includes(q) || (f.description ?? '').toLowerCase().includes(q)
        || this.shownName(f).toLowerCase().includes(q)),
    );
  });
  ownCount = computed(() => this.forms().filter((f) => !f.isStandard).length);

  typeOptions: SearchSelectOption[] = [];
  /** Options of the "which form prints" pickers, by document type. */
  defaultOptions: Record<string, SearchSelectOption[]> = {};

  // New form
  showNew = false;
  newType: string | null = null;
  newName = '';

  // Copy
  copyTarget: DocumentTemplate | null = null;
  copyName = '';
  copying = false;

  // Delete
  deleteTarget: DocumentTemplate | null = null;
  deleting = false;

  // Preview
  previewTitle = '';
  previewUrl: SafeResourceUrl | null = null;
  private previewRaw: string | null = null;
  previewLoading = false;

  private langSub?: { unsubscribe(): void };

  ngOnInit() {
    this.load();
    // Labels in the pickers (form types, standard form names) follow the screen language.
    this.langSub = this.translate.onLangChange.subscribe(() => { this.buildOptions(); this.cdr.markForCheck(); });
  }

  ngOnDestroy() {
    this.langSub?.unsubscribe();
    this.closePreview();
  }

  load() {
    this.loading.set(true);
    forkJoin({ catalog: this.svc.catalog(), forms: this.svc.list(), defaults: this.svc.defaults() }).subscribe({
      next: ({ catalog, forms, defaults }) => {
        this.catalog.set(catalog);
        this.forms.set(forms);
        this.defaults.set(defaults);
        this.buildOptions();
        this.loading.set(false);
        this.cdr.markForCheck();
      },
      error: (e) => {
        this.loading.set(false);
        this.fail(e);
      },
    });
  }

  private buildOptions() {
    const cat = this.catalog();
    if (!cat) return;
    this.typeOptions = cat.types.map((t) => ({ value: t.type, label: this.typeLabel(t.type) }));
    const std = this.translate.instant('DOCS.LIST.STANDARD');
    const ours = this.translate.instant('DOCS.LIST.OURS');
    this.defaultOptions = {};
    for (const t of cat.types) {
      this.defaultOptions[t.type] = this.forms()
        .filter((f) => f.documentType === t.type && f.isActive && (!this.isPlatform || f.isStandard))
        .map((f) => ({ value: f.id, label: this.shownName(f), sublabel: f.isStandard ? std : ours }));
    }
  }

  typeLabel(type: string): string {
    const key = 'DOCS.TYPE.' + type;
    const v = this.translate.instant(key);
    return v === key ? (this.catalog()?.types.find((t) => t.type === type)?.label ?? type) : v;
  }

  setOwner(o: Owner) {
    this.owner.set(o);
  }

  /** The form that prints now for this type. */
  chosenFor(d: DocumentDefault): string | null {
    return d.templateId;
  }

  changeDefault(d: DocumentDefault, templateId: string | null) {
    if (!templateId || templateId === d.templateId) return;
    // A bank going back to the standard form follows the platform's choice again.
    const send = !this.isPlatform && templateId === d.standardTemplateId ? null : templateId;
    this.savingDefault.set(d.documentType);
    this.svc.setDefault(d.documentType, send).subscribe({
      next: () => {
        this.savingDefault.set(null);
        this.toast.add({ severity: 'success', summary: this.translate.instant('DOCS.LIST.DEFAULT_SAVED', { type: this.typeLabel(d.documentType) }) });
        this.reloadQuietly();
      },
      error: (e) => {
        this.savingDefault.set(null);
        this.fail(e);
        this.reloadQuietly();
      },
    });
  }

  private reloadQuietly() {
    forkJoin({ forms: this.svc.list(), defaults: this.svc.defaults() }).subscribe({
      next: ({ forms, defaults }) => {
        this.forms.set(forms);
        this.defaults.set(defaults);
        this.buildOptions();
        this.cdr.markForCheck();
      },
    });
  }

  // ── New / open ───────────────────────────────────────────────────────
  openNew() {
    this.newType = this.typeFilter();
    this.newName = '';
    this.showNew = true;
  }

  startNew() {
    if (!this.newType || this.newName.trim().length < 3) return;
    this.showNew = false;
    this.router.navigate(['/document-templates', 'new'], { queryParams: { type: this.newType, name: this.newName.trim() } });
  }

  open(f: DocumentTemplate) {
    this.router.navigate(['/document-templates', f.id]);
  }

  /** The form's name as shown on this screen (standard forms in the screen's language). */
  shownName(f: DocumentTemplate): string { return formText(this.translate, f, 'name'); }

  // ── Copy ────────────────────────────────────────────────────────────
  askCopy(f: DocumentTemplate) {
    this.copyTarget = f;
    this.copyName = this.translate.instant('DOCS.LIST.COPY_NAME', { name: this.shownName(f) }).slice(0, 120);
  }

  doCopy() {
    const f = this.copyTarget;
    if (!f || this.copyName.trim().length < 3) return;
    this.copying = true;
    this.svc.copy(f.id, this.copyName.trim()).subscribe({
      next: (created) => {
        this.copying = false;
        this.copyTarget = null;
        this.toast.add({ severity: 'success', summary: this.translate.instant('DOCS.LIST.COPIED') });
        this.router.navigate(['/document-templates', created.id]);
      },
      error: (e) => {
        this.copying = false;
        this.fail(e);
      },
    });
  }

  // ── Delete ──────────────────────────────────────────────────────────
  canRemove(f: DocumentTemplate): boolean {
    return this.canDelete && f.editable && !f.inUse && !(f.isStandard && f.code);
  }

  askDelete(f: DocumentTemplate) {
    this.deleteTarget = f;
  }

  doDelete() {
    const f = this.deleteTarget;
    if (!f) return;
    this.deleting = true;
    this.svc.remove(f.id).subscribe({
      next: () => {
        this.deleting = false;
        this.deleteTarget = null;
        this.toast.add({ severity: 'success', summary: this.translate.instant('DOCS.LIST.DELETED') });
        this.reloadQuietly();
      },
      error: (e) => {
        this.deleting = false;
        this.deleteTarget = null;
        this.fail(e);
        this.cdr.markForCheck();
      },
    });
  }

  // ── Preview ─────────────────────────────────────────────────────────
  preview(f: DocumentTemplate) {
    this.closePreview();
    this.previewTitle = this.shownName(f);
    this.previewLoading = true;
    this.svc.previewSaved(f.id).subscribe({
      next: (blob) => {
        // The sample opens in the app's shared preview (Download / Print in its top bar).
        const title = this.previewTitle;
        this.previewLoading = false;
        this.closePreview();
        this.pdf.open(blob, sampleFileName(title, f.documentType ?? 'form'), title);
        this.cdr.markForCheck();
      },
      error: async (e) => {
        this.previewLoading = false;
        this.previewTitle = '';
        this.fail(await blobError(e));
      },
    });
  }

  closePreview() {
    if (this.previewRaw) URL.revokeObjectURL(this.previewRaw);
    this.previewRaw = null;
    this.previewUrl = null;
    this.previewTitle = '';
  }

  private fail(e: unknown) {
    this.toast.add({ severity: 'error', summary: this.translate.instant('COMMON.TOAST.ERROR'), detail: extractErrorMessage(e) });
    this.cdr.markForCheck();
  }
}

/** A failed blob request carries its JSON error as a Blob; read it. */
export async function blobError(e: unknown): Promise<unknown> {
  if (e instanceof HttpErrorResponse && e.error instanceof Blob) {
    try {
      return new HttpErrorResponse({ error: JSON.parse(await e.error.text()), status: e.status });
    } catch {
      return e;
    }
  }
  return e;
}

export type { DocumentType };

/** A sample PDF's file name from the form's name: "Account statement (copy)" → "account-statement-copy-sample.pdf". */
function sampleFileName(name: string, fallback: string): string {
  const base = (name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || fallback.toLowerCase().replace(/_/g, '-');
  return `${base}-sample.pdf`;
}
