import { ChangeDetectionStrategy, ChangeDetectorRef, Component, EventEmitter, Input, OnChanges, Output, SimpleChanges, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { ModalShellComponent } from '../../ui/modal-shell/modal-shell.component';
import { ButtonComponent } from '../../ui/button/button.component';
import { extractErrorMessage } from '../../../utils/error.util';
import { formatCurrencyExact } from '../../../utils/format.util';

interface Denomination { key: string; value: number; kind: 'NOTE' | 'COIN' }
export interface CashCount {
  id: string;
  countDate: string;
  denominations: Record<string, number>;
  countedTotal: number;
  bookBalance: number;
  difference: number;
  note: string | null;
  countedByName: string | null;
  createdAt: string;
}

/**
 * Day-end cash count: the teller types how many of each note and coin are in
 * the drawer, sees the total add up live, and compares it with the Cash in
 * Hand balance in the books. Saving records the count; it never posts money.
 *
 * Calls: GET /cash-counts/today when the window opens, GET /cash-counts when
 * the "Earlier counts" tab is opened (and on paging), POST /cash-counts on save.
 */
@Component({
  selector: 'app-cash-count-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ModalShellComponent, ButtonComponent],
  templateUrl: './cash-count-modal.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CashCountModalComponent implements OnChanges {
  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  private msg = inject(MessageService);
  private translate = inject(TranslateService);

  @Input() visible = false;
  @Input() bankId = '';
  @Input() branchId = '';
  @Output() visibleChange = new EventEmitter<boolean>();

  tab: 'count' | 'history' = 'count';
  loading = false;
  saving = false;
  /** Two-step save: the first click shows the summary, the second saves. */
  confirming = false;
  error = '';

  denominations: Denomination[] = [];
  pieces: Record<string, number | null> = {};
  bookBalance = 0;
  countDate = '';
  lastCount: CashCount | null = null;
  note = '';

  history: (CashCount & { lines: { d: Denomination; n: number }[] })[] = [];
  historyTotal = 0;
  historyOffset = 0;
  readonly historyLimit = 10;
  historyLoading = false;
  expandedId: string | null = null;

  readonly money = formatCurrencyExact;

  ngOnChanges(ch: SimpleChanges) {
    if (ch['visible'] && this.visible) this.open();
  }

  /** Notes and coins, built once when the sheet loads (fresh arrays on every check would re-render the inputs endlessly). */
  groups: { title: string; rows: Denomination[] }[] = [];

  lineTotal(d: Denomination): number { return (Number(this.pieces[d.key]) || 0) * d.value; }
  get total(): number { return this.denominations.reduce((s, d) => s + this.lineTotal(d), 0); }
  get difference(): number { return Number((this.total - this.bookBalance).toFixed(2)); }
  /** Whole pieces only — a half note is a typo. */
  get piecesValid(): boolean {
    return this.denominations.every((d) => {
      const v = this.pieces[d.key];
      return v === null || v === undefined || (Number.isInteger(Number(v)) && Number(v) >= 0);
    });
  }

  private open() {
    this.tab = 'count';
    this.confirming = false;
    this.error = '';
    this.note = '';
    this.pieces = {};
    this.loading = true;
    this.cdr.markForCheck();
    this.http.get<any>(`/banks/${this.bankId}/cash-counts/today`, { params: this.branchParam() }).subscribe({
      next: (r) => {
        const d = r?.data ?? {};
        this.denominations = d.denominations ?? [];
        this.groups = [
          { title: 'CASH_COUNT.NOTES', rows: this.denominations.filter((x) => x.kind === 'NOTE') },
          { title: 'CASH_COUNT.COINS', rows: this.denominations.filter((x) => x.kind === 'COIN') },
        ];
        this.bookBalance = Number(d.bookBalance ?? 0);
        this.countDate = d.countDate ?? '';
        this.lastCount = d.lastCount ?? null;
        this.loading = false;
        this.cdr.markForCheck();
      },
      error: (e) => { this.error = extractErrorMessage(e); this.loading = false; this.cdr.markForCheck(); },
    });
  }

  private branchParam(): Record<string, string> { return this.branchId ? { branchId: this.branchId } : {}; }

  /** Start again from the last saved count of the day, e.g. after a small correction. */
  copyLast() {
    if (!this.lastCount) return;
    this.pieces = { ...this.lastCount.denominations };
    this.confirming = false;
    this.cdr.markForCheck();
  }

  clear() { this.pieces = {}; this.confirming = false; this.cdr.markForCheck(); }

  onPiecesChange() { this.confirming = false; }

  review() {
    if (this.total <= 0 || !this.piecesValid) return;
    this.confirming = true;
    this.cdr.markForCheck();
  }

  save() {
    if (this.saving || this.total <= 0 || !this.piecesValid) return;
    const denominations: Record<string, number> = {};
    for (const d of this.denominations) {
      const n = Number(this.pieces[d.key]) || 0;
      if (n > 0) denominations[d.key] = n;
    }
    this.saving = true;
    this.error = '';
    this.cdr.markForCheck();
    this.http.post<any>(`/banks/${this.bankId}/cash-counts`, { branchId: this.branchId || undefined, denominations, note: this.note.trim() || undefined }).subscribe({
      next: (r) => {
        const saved: CashCount = r?.data;
        this.saving = false;
        this.confirming = false;
        this.lastCount = saved;
        this.bookBalance = saved?.bookBalance ?? this.bookBalance;
        const key = !saved || saved.difference === 0 ? 'CASH_COUNT.SAVED_MATCH' : saved.difference > 0 ? 'CASH_COUNT.SAVED_EXCESS' : 'CASH_COUNT.SAVED_SHORT';
        this.msg.add({
          severity: saved?.difference === 0 ? 'success' : 'warn',
          summary: this.translate.instant('CASH_COUNT.SAVED_TITLE'),
          detail: this.translate.instant(key, { amount: this.money(Math.abs(saved?.difference ?? 0)) }),
        });
        this.history = [];
        this.cdr.markForCheck();
      },
      error: (e) => { this.saving = false; this.error = extractErrorMessage(e); this.cdr.markForCheck(); },
    });
  }

  showHistory() {
    this.tab = 'history';
    if (!this.history.length) this.loadHistory(0);
    this.cdr.markForCheck();
  }

  loadHistory(offset: number) {
    this.historyLoading = true;
    this.cdr.markForCheck();
    this.http.get<any>(`/banks/${this.bankId}/cash-counts`, {
      params: { ...this.branchParam(), limit: this.historyLimit, offset },
    }).subscribe({
      next: (r) => {
        this.history = (r?.data?.items ?? []).map((c: CashCount) => ({ ...c, lines: this.linesOf(c) }));
        this.historyTotal = r?.data?.total ?? 0;
        this.historyOffset = offset;
        this.historyLoading = false;
        this.cdr.markForCheck();
      },
      error: (e) => { this.error = extractErrorMessage(e); this.historyLoading = false; this.cdr.markForCheck(); },
    });
  }

  /** The non-zero lines of a saved count, biggest note first, for its expanded row. */
  linesOf(c: CashCount): { d: Denomination; n: number }[] {
    return this.denominations.filter((d) => (c.denominations?.[d.key] ?? 0) > 0).map((d) => ({ d, n: c.denominations[d.key] }));
  }

  trackKey = (_: number, d: Denomination) => d.key;

  toggle(id: string) { this.expandedId = this.expandedId === id ? null : id; }

  close() { this.visible = false; this.visibleChange.emit(false); }
}
