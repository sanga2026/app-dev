import { ChangeDetectorRef, Component, EventEmitter, Input, OnChanges, Output, OnDestroy, SimpleChanges, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { Subject } from 'rxjs';
import { finalize, takeUntil } from 'rxjs/operators';

import { ButtonComponent } from '../../ui/button/button.component';
import { ModalShellComponent } from '../../ui/modal-shell/modal-shell.component';
import { LoadingSkeletonComponent } from '../../ui/loading-skeleton/loading-skeleton.component';
import { EmptyStateComponent } from '../../ui/empty-state/empty-state.component';
import { HasPermissionDirective } from '../../../directives/has-permission.directive';
import { AuthService } from '../../../../features/auth/auth.service';

/** One number series as the API describes it (GET /number-ranges/branch/:id). */
export interface SeriesCard {
  id: string; type: string; branchId: string | null;
  prefix: string; separator: string; padding: number;
  startNumber: number; endNumber: number; currentNumber: number;
  showBranch: boolean; showYear: boolean; resetEachYear: boolean;
  isActive: boolean; isExhausted: boolean; updatedAt: string;
  branchPart: string | null; lastIssued: string | null; next: string | null;
  issued: number; left: number; usedShare: number; year: string | number | null;
}

/** Fields the Edit window changes. */
interface SeriesForm {
  prefix: string; separator: string; padding: number;
  showBranch: boolean; showYear: boolean; resetEachYear: boolean;
  nextNumber: number; endNumber: number;
}

/**
 * The number series of one branch (or head office when branchId is null):
 * a card per kind showing the last number issued, the next one and how much
 * of the range is used, with an Edit window and "Create missing".
 * Loads only when it is shown and the user may read number ranges.
 */
@Component({
  selector: 'app-branch-number-ranges',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ButtonComponent, ModalShellComponent,
    LoadingSkeletonComponent, EmptyStateComponent, HasPermissionDirective],
  templateUrl: './branch-number-ranges.component.html',
})
export class BranchNumberRangesComponent implements OnChanges, OnDestroy {
  @Input() bankId: string | null = null;
  /** null = head office's own series. */
  @Input() branchId: string | null = null;
  /** After series were made or changed (the branch checklist re-reads). */
  @Output() changed = new EventEmitter<void>();

  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  private toast = inject(MessageService);
  private translate = inject(TranslateService);
  private auth = inject(AuthService);
  private destroy$ = new Subject<void>();

  loading = false;
  settingUp = false;
  saving = false;
  ranges: SeriesCard[] = [];
  missing: string[] = [];
  branch: { id: string; name: string; branchCode: string; part: string } | null = null;
  loadError: string | null = null;

  editing: SeriesCard | null = null;
  form: SeriesForm | null = null;
  saveError: string | null = null;
  switching: string | null = null;

  readonly separators = ['-', '/', '.', '_', ''];

  get canEdit(): boolean { return this.auth.hasPermission('number-ranges', 'update'); }

  ngOnChanges(ch: SimpleChanges): void {
    if (ch['bankId'] || ch['branchId']) this.load();
  }
  ngOnDestroy(): void { this.destroy$.next(); this.destroy$.complete(); }

  load(): void {
    if (!this.bankId) return;
    this.loading = true;
    this.loadError = null;
    const url = this.branchId
      ? `/number-ranges/branch/${this.branchId}?bankId=${this.bankId}`
      : `/number-ranges/head-office?bankId=${this.bankId}`;
    this.http.get<any>(url)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => {
          const d = res?.data ?? res;
          this.ranges = d?.ranges ?? [];
          this.missing = d?.missing ?? [];
          this.branch = d?.branch ?? null;
        },
        error: (e) => { this.ranges = []; this.missing = []; this.loadError = e?.error?.message || this.translate.instant('COMMON.ERROR'); },
      });
  }

  typeLabel(type: string): string {
    const key = `NUMBER_RANGES.TYPES.${type}`;
    const t = this.translate.instant(key);
    if (t !== key) return t;
    // A kind made for a bank's own account product (ACCOUNT_<TYPE>).
    return type.replace(/^ACCOUNT_/, '').replace(/_/g, ' ').toLowerCase().replace(/^\w/, c => c.toUpperCase());
  }
  missingLabels(): string { return this.missing.map(t => this.typeLabel(t)).join(', '); }

  usedPct(r: SeriesCard): number { return Math.round((r.usedShare || 0) * 1000) / 10; }

  /** Make every missing series for this branch in one step. */
  setupMissing(): void {
    if (!this.bankId || !this.branchId || this.settingUp) return;
    this.settingUp = true;
    this.http.post<any>(`/number-ranges/branch/${this.branchId}/setup`, { bankId: this.bankId })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.settingUp = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res) => { this.toast.add({ severity: 'success', summary: this.translate.instant('COMMON.SUCCESS'), detail: res?.message }); this.load(); this.changed.emit(); },
        error: (e) => this.toast.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: e?.error?.message }),
      });
  }

  openEdit(r: SeriesCard): void {
    this.editing = r;
    this.saveError = null;
    this.form = {
      prefix: r.prefix, separator: r.separator ?? '', padding: r.padding,
      showBranch: r.showBranch, showYear: r.showYear, resetEachYear: r.resetEachYear,
      nextNumber: r.currentNumber + 1, endNumber: r.endNumber,
    };
  }
  closeEdit(): void { if (!this.saving) { this.editing = null; this.form = null; } }

  /** The number the form would give next — the same rule as the API's formatSeriesNumber. */
  preview(): string {
    const f = this.form; const r = this.editing;
    if (!f || !r) return '';
    const n = Math.max(1, Math.floor(Number(f.nextNumber) || 1));
    const parts = [String(f.prefix || '').toUpperCase()];
    if (f.showBranch && r.branchPart) parts.push(r.branchPart);
    if (f.showYear) parts.push(String(r.year ?? new Date().getFullYear()));
    parts.push(String(n).padStart(Math.max(1, Math.min(12, Number(f.padding) || 1)), '0'));
    return parts.filter(p => p !== '').join(f.separator ?? '');
  }

  formProblem(): string | null {
    const f = this.form; const r = this.editing;
    if (!f || !r) return null;
    if (!/^[A-Za-z0-9]{1,10}$/.test(f.prefix || '')) return 'NUMBER_RANGES.CARDS.ERR_PREFIX';
    if (!(f.padding >= 1 && f.padding <= 12)) return 'NUMBER_RANGES.CARDS.ERR_DIGITS';
    if (!(f.nextNumber > r.currentNumber)) return 'NUMBER_RANGES.CARDS.ERR_NEXT';
    if (!(f.endNumber >= f.nextNumber)) return 'NUMBER_RANGES.CARDS.ERR_END';
    return null;
  }

  save(): void {
    const f = this.form; const r = this.editing;
    if (!f || !r || this.saving || this.formProblem()) return;
    const body: any = {
      prefix: f.prefix.toUpperCase(), separator: f.separator, padding: Number(f.padding),
      showBranch: f.showBranch, showYear: f.showYear, resetEachYear: f.resetEachYear,
      endNumber: Number(f.endNumber),
    };
    if (Number(f.nextNumber) !== r.currentNumber + 1) body.nextNumber = Number(f.nextNumber);
    this.saving = true;
    this.saveError = null;
    this.http.patch<any>(`/number-ranges/${r.id}`, body)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.saving = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: () => {
          this.toast.add({ severity: 'success', summary: this.translate.instant('COMMON.SUCCESS'), detail: this.translate.instant('NUMBER_RANGES.CARDS.SAVED') });
          this.editing = null; this.form = null; this.load();
        },
        error: (e) => { this.saveError = e?.error?.message || this.translate.instant('COMMON.ERROR'); },
      });
  }

  toggle(r: SeriesCard): void {
    if (this.switching) return;
    this.switching = r.id;
    this.http.patch<any>(`/number-ranges/${r.id}/status`, { isActive: !r.isActive })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.switching = null; this.cdr.markForCheck(); }))
      .subscribe({
        next: () => { r.isActive = !r.isActive; },
        error: (e) => this.toast.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: e?.error?.message }),
      });
  }
}
