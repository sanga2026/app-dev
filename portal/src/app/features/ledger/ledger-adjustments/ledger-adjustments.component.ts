import {
  ChangeDetectionStrategy, ChangeDetectorRef, Component, EventEmitter, Input, OnChanges, OnDestroy, OnInit,
  Output, SimpleChanges, inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';
import { Subject } from 'rxjs';
import { finalize, takeUntil } from 'rxjs/operators';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { AuthService } from '../../auth/auth.service';
import { ButtonComponent } from '../../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../../shared/components/ui/modal-shell/modal-shell.component';
import { SearchSelectComponent, SearchSelectOption } from '../../../shared/components/ui/search-select/search-select.component';
import { ConfirmModalComponent } from '../../../shared/components/modals/confirm-modal/confirm-modal.component';
import { InfiniteScrollDirective } from '../../../shared/directives/infinite-scroll.directive';

export interface LedgerYear { code: string; from: string; to: string; isCurrent: boolean; closed: boolean; closedOn: string | null }
type Action = 'ADD' | 'CHANGE' | 'REMOVE';
type Status = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
interface EditLine { glAccountId: string | null; debit: number | null; credit: number | null; particular: string }

function localDay(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
/** Rupees to whole paise, so totals are compared exactly, never as floats. */
const paise = (v: number | null | undefined) => Math.round((Number(v) || 0) * 100);

/**
 * Year-end adjustments for one financial year.
 *
 * The register is readable by everyone who can read the books. Raising an
 * adjustment is the branch manager's (adjustEntries) and only while the
 * year is open; passing one is someone else's (approveAdjustment), and the
 * bank admin keeps the list of who that is per branch. Nothing is edited in
 * place: a change reverses the original and posts the corrected voucher.
 */
/** What a row elsewhere in the Ledger asks the adjustment form to start with. */
export interface AdjustStart {
  action: 'ADD' | 'CHANGE' | 'REMOVE';
  /** The voucher to change or remove (its id or number). */
  ref?: string;
  /** For ADD: the head to put on the first line. */
  headId?: string;
  /** For ADD from a report: the head as the report shows it, so the form can work from its balance. */
  head?: { name: string; balance: number; nature: 'DEBIT' | 'CREDIT'; asOn?: string };
  nonce: number;
}

@Component({
  selector: 'app-ledger-adjustments',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ButtonComponent, ModalShellComponent,
            SearchSelectComponent, ConfirmModalComponent, InfiniteScrollDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './ledger-adjustments.component.html',
})
export class LedgerAdjustmentsComponent implements OnInit, OnChanges, OnDestroy {
  private http = inject(HttpClient);
  private auth = inject(AuthService);
  private msg = inject(MessageService);
  private translate = inject(TranslateService);
  private cdr = inject(ChangeDetectorRef);
  private route = inject(ActivatedRoute);
  private destroy$ = new Subject<void>();

  @Input() bankId = '';
  /** The branch whose register is shown (null = every branch, bank users). */
  @Input() branchId: string | null = null;
  @Input() year: LedgerYear | null = null;
  /**
   * Opened from a row elsewhere in the Ledger (Edit / Remove on a voucher,
   * Adjust on a head): the form starts already filled in. `nonce` makes the
   * same request count again when it is clicked twice.
   */
  @Input() start: AdjustStart | null = null;
  /**
   * Only the form, no register: used when Adjust / Edit / Remove is clicked
   * on another tab, so the reader stays on the tab they were reading.
   */
  @Input() formOnly = false;
  /** Tells the ledger how many are waiting, for the tab badge. */
  @Output() pendingChange = new EventEmitter<number>();
  /** The form was closed (saved or not). */
  @Output() formClosed = new EventEmitter<void>();
  /** An adjustment was saved: its number, and whether it waits for approval. */
  @Output() saved = new EventEmitter<{ number: string; queued: boolean }>();

  readonly statuses: Array<Status | ''> = ['', 'PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'];
  status: Status | '' = '';
  items: any[] = [];
  total = 0;
  summary: Record<string, number> = { PENDING: 0, APPROVED: 0, REJECTED: 0, CANCELLED: 0 };
  loading = false;
  loadingMore = false;
  readonly pageSize = 25;
  get hasMore(): boolean { return this.items.length < this.total; }

  /** The signed-in user's own branch: only a branch user raises adjustments. */
  get ownBranchId(): string | null { return this.auth.getUserProfile()?.branchId || null; }
  get canAdjust(): boolean {
    return this.auth.hasPermission('general-ledger', 'adjustEntries') && !!this.ownBranchId && !!this.year && !this.year.closed;
  }
  get canApprove(): boolean { return this.auth.hasPermission('general-ledger', 'approveAdjustment'); }
  /** The approver list is the bank's to keep (bank-level users only). */
  get canManageApprovers(): boolean { return this.canApprove && !this.ownBranchId; }

  ngOnInit() {
    const id = this.route.snapshot.queryParamMap.get('adjustment');
    if (id && !this.formOnly) this.openById(id);
  }

  ngOnChanges(ch: SimpleChanges) {
    if ((ch['year'] || ch['branchId'] || ch['bankId']) && !this.formOnly) {
      this.reload();
      this.loadApprovers();
    }
    if (ch['start'] && this.start) this.applyStart(this.start);
  }

  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  private base() { return `/banks/${this.bankId}/ledger`; }

  // ── Register ─────────────────────────────────────────────────────────

  setStatus(s: Status | '') { this.status = s; this.reload(); }

  reload() {
    if (!this.bankId || !this.year || this.formOnly) return;
    this.loading = true;
    this.items = [];
    this.cdr.detectChanges();
    this.fetch(0, (d) => {
      this.items = d.items ?? [];
      this.total = d.total ?? 0;
      this.summary = d.summary ?? this.summary;
      this.pendingChange.emit(this.summary['PENDING'] ?? 0);
    }, () => { this.loading = false; this.cdr.detectChanges(); });
  }

  loadMore() {
    if (this.loading || this.loadingMore || !this.hasMore) return;
    this.loadingMore = true;
    this.fetch(this.items.length, (d) => {
      const seen = new Set(this.items.map((x) => x.id));
      this.items = [...this.items, ...(d.items ?? []).filter((x: any) => !seen.has(x.id))];
      this.total = d.total ?? this.total;
    }, () => { this.loadingMore = false; this.cdr.detectChanges(); });
  }

  private fetch(offset: number, ok: (d: any) => void, done: () => void) {
    const p: Record<string, string> = { financialYear: this.year!.code, limit: String(this.pageSize), offset: String(offset) };
    if (this.status) p['status'] = this.status;
    if (this.branchId) p['branchId'] = this.branchId;
    this.http.get<any>(`${this.base()}/adjustments`, { params: p })
      .pipe(takeUntil(this.destroy$), finalize(done))
      .subscribe({ next: (r) => ok(r?.data ?? {}), error: (e) => this.toastError(e) });
  }

  statusTone(s: string): string {
    return s === 'APPROVED' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
      : s === 'PENDING' ? 'bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
      : s === 'REJECTED' ? 'bg-rose-50 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300'
      : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300';
  }

  actionIcon(a: string): string {
    return a === 'ADD' ? 'pi-plus-circle' : a === 'CHANGE' ? 'pi-pencil' : 'pi-minus-circle';
  }

  // ── Detail / decide ──────────────────────────────────────────────────

  detail: any = null;
  showDetail = false;
  decisionNote = '';
  deciding = false;
  confirmDecision: 'APPROVE' | 'REJECT' | 'CANCEL' | null = null;

  open(row: any) { this.openById(row.id); }

  private openById(id: string) {
    if (!this.bankId) return;
    this.http.get<any>(`${this.base()}/adjustments/${id}`).pipe(takeUntil(this.destroy$)).subscribe({
      next: (r) => { this.detail = r?.data ?? null; this.decisionNote = ''; this.showDetail = !!this.detail; this.cdr.detectChanges(); },
      error: (e) => this.toastError(e),
    });
  }

  get detailLines(): any[] { return this.detail?.lines ?? []; }
  get mayDecide(): boolean {
    return !!this.detail && this.detail.status === 'PENDING' && this.canApprove && !this.detail.isMine;
  }
  get mayCancel(): boolean { return !!this.detail && this.detail.status === 'PENDING' && this.detail.isMine; }

  askDecision(kind: 'APPROVE' | 'REJECT' | 'CANCEL') {
    if (kind === 'REJECT' && !this.decisionNote.trim()) {
      this.toast('warn', this.translate.instant('LEDGER.ADJ.REJECT_NEEDS_NOTE'));
      return;
    }
    this.confirmDecision = kind;
    this.cdr.detectChanges();
  }

  decide() {
    const kind = this.confirmDecision;
    if (!kind || !this.detail) return;
    const path = kind === 'APPROVE' ? 'approve' : kind === 'REJECT' ? 'reject' : 'cancel';
    const body = kind === 'CANCEL' ? {} : { note: this.decisionNote.trim() || undefined };
    this.deciding = true;
    this.cdr.detectChanges();
    this.http.post<any>(`${this.base()}/adjustments/${this.detail.id}/${path}`, body)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.deciding = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.confirmDecision = null;
          this.showDetail = false;
          this.toast('success', this.translate.instant('LEDGER.ADJ.DONE_' + kind));
          this.reload();
        },
        error: (e) => { this.confirmDecision = null; this.toastError(e); },
      });
  }

  // ── New adjustment ───────────────────────────────────────────────────

  showForm = false;
  step: 'EDIT' | 'REVIEW' = 'EDIT';
  action: Action = 'ADD';
  entryRef = '';
  lookingUp = false;
  original: any = null;
  entryDate = localDay();
  voucherType = 'JOURNAL';
  readonly voucherTypes = ['JOURNAL', 'RECEIPT', 'PAYMENT', 'CONTRA'];
  narration = '';
  reason = '';
  lines: EditLine[] = [];
  checked = false;
  confirmSubmit = false;
  submitting = false;
  heads: any[] = [];

  get headOptions(): SearchSelectOption[] {
    const lang = this.translate.currentLang || 'en';
    return this.heads
      .filter((h) => h.isActive !== false && h.kind !== 'CONTROL')
      .map((h) => ({
        value: h.id,
        label: `${h.code} · ${h.names?.[lang] || (lang === 'kn' && h.nameKn) || h.nameEn}`,
        sublabel: h.group?.nameEn ?? '',
        searchText: `${h.code} ${h.nameEn ?? ''} ${h.nameKn ?? ''} ${Object.values(h.names ?? {}).join(' ')}`,
      }));
  }

  headLabel(id: string | null): string {
    const h = this.heads.find((x) => x.id === id);
    return h ? `${h.code} · ${h.nameEn}` : '';
  }

  /** Latest date the year allows: its last day, or today if it is still running. */
  get maxDate(): string {
    const t = localDay();
    return this.year && this.year.to < t ? this.year.to : t;
  }

  /** A note at the top of the form, e.g. why a head picked elsewhere was left out. */
  startNote = '';
  private startHeadId: string | null = null;

  /** The head being adjusted when the form was opened from a report row. */
  target: { id: string; name: string; balance: number; nature: 'DEBIT' | 'CREDIT'; asOn?: string } | null = null;
  /** The balance the head should show; the voucher is built from the difference. */
  targetBalance: number | null = null;

  private applyStart(st: AdjustStart) {
    if (!this.canAdjust) return;
    this.startHeadId = st.action === 'ADD' ? st.headId ?? null : null;
    this.pendingTarget = st.action === 'ADD' && st.headId && st.head ? { id: st.headId, ...st.head } : null;
    this.openForm();
    if (st.action !== 'ADD') {
      this.setAction(st.action);
      this.entryRef = st.ref ?? '';
      this.pickedEntryId = st.ref && /^[0-9a-f-]{36}$/i.test(st.ref) ? st.ref : null;
      if (this.entryRef) this.lookup();
    } else {
      this.applyStartHead();
    }
  }

  /** Put the head picked on the report into the first line, if it can take an adjustment. */
  private applyStartHead() {
    const id = this.startHeadId;
    if (!id || !this.heads.length) return;
    this.startHeadId = null;
    const h = this.heads.find((x) => x.id === id);
    if (!h) return;
    if (h.kind === 'CONTROL') {
      this.startNote = this.translate.instant('LEDGER.ADJ.WHY.ADJUST_CONTROL_HEAD');
    } else if (this.lines.length) {
      this.lines[0].glAccountId = h.id;
      this.lines = [...this.lines];
      const t = this.pendingTarget;
      if (t && t.id === h.id) {
        this.target = t;
        this.targetBalance = Number(t.balance) || 0;
        if (!this.narration) this.narration = this.translate.instant('LEDGER.ADJ.TARGET.NARRATION', { head: t.name });
      }
    }
    this.pendingTarget = null;
    this.cdr.detectChanges();
  }

  private pendingTarget: { id: string; name: string; balance: number; nature: 'DEBIT' | 'CREDIT'; asOn?: string } | null = null;

  /** Difference the new balance asks for, in paise (positive = the balance goes up). */
  get targetDiffPaise(): number {
    if (!this.target || this.targetBalance === null || this.targetBalance === undefined || (this.targetBalance as any) === '') return 0;
    return paise(this.targetBalance) - paise(this.target.balance);
  }

  /**
   * Put the difference on the head and the same amount, the other way, on
   * the second line. Raising a credit-natured head (a fund, an income) is a
   * credit to it; raising a debit-natured one (an asset, an expense) a debit.
   * The second line's head is the person's choice and is kept.
   */
  onTargetBalance() {
    if (!this.target || this.lines.length < 2) return;
    const d = this.targetDiffPaise;
    const amt = Math.abs(d) / 100 || null;
    const headOnDebit = (d > 0) === (this.target.nature === 'DEBIT');
    const [first, second, ...rest] = this.lines;
    first.glAccountId = this.target.id;
    first.debit = d && headOnDebit ? amt : null;
    first.credit = d && !headOnDebit ? amt : null;
    second.debit = d && !headOnDebit ? amt : null;
    second.credit = d && headOnDebit ? amt : null;
    this.lines = [first, second, ...rest];
    this.cdr.detectChanges();
  }

  openForm() {
    if (!this.canAdjust) return;
    this.startNote = '';
    this.target = null;
    this.targetBalance = null;
    this.step = 'EDIT';
    this.action = 'ADD';
    this.entryRef = '';
    this.original = null;
    this.entryDate = this.maxDate;
    this.voucherType = 'JOURNAL';
    this.narration = '';
    this.reason = '';
    this.checked = false;
    this.lines = [this.blankLine(), this.blankLine()];
    this.showForm = true;
    if (!this.heads.length) {
      this.http.get<any>(`${this.base()}/accounts`).pipe(takeUntil(this.destroy$)).subscribe({
        next: (r) => { this.heads = r?.data ?? []; this.applyStartHead(); this.cdr.detectChanges(); },
        error: (e) => this.toastError(e),
      });
    } else {
      this.applyStartHead();
    }
    this.cdr.detectChanges();
  }

  // ── Voucher suggestions for Change / Remove ──────────────────────────
  entries: any[] = [];
  loadingEntries = false;
  pickedEntryId: string | null = null;
  /** Typing the number instead of picking it from the list. */
  typeRef = false;
  private entriesFor = '';

  get entryOptions(): SearchSelectOption[] {
    return this.entries.map((e) => ({
      value: e.id,
      label: `${e.entryNumber} · ₹${Number(e.totalAmount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      sublabel: [e.entryDate, e.narration].filter(Boolean).join(' · '),
      searchText: `${e.entryNumber} ${e.narration ?? ''} ${e.totalAmount} ${e.entryDate}`,
    }));
  }

  private loadEntries() {
    if (!this.year || this.entriesFor === this.year.code) return;
    this.entriesFor = this.year.code;
    this.loadingEntries = true;
    this.http.get<any>(`${this.base()}/adjustments/adjustable-entries`, { params: { financialYear: this.year.code } })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loadingEntries = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          const items = r?.data?.items ?? [];
          const o = this.original;
          this.entries = o?.id && !items.some((x: any) => x.id === o.id)
            ? [{ id: o.id, entryNumber: o.entryNumber, entryDate: o.entryDate, narration: o.narration, totalAmount: o.totalAmount }, ...items]
            : items;
        },
        error: (e) => { this.entriesFor = ''; this.toastError(e); },
      });
  }

  onEntryPicked(id: string | null) {
    if (!id) { this.original = null; this.entryRef = ''; this.cdr.detectChanges(); return; }
    this.entryRef = id;
    this.lookup();
  }

  setAction(a: Action) {
    this.action = a;
    this.original = null;
    this.entryRef = '';
    this.pickedEntryId = null;
    this.typeRef = false;
    // A note about a head picked on a report belongs to Add only.
    this.startNote = '';
    if (a !== 'ADD') { this.target = null; this.targetBalance = null; }
    if (a !== 'ADD') { this.entriesFor = ''; this.loadEntries(); }
    this.lines = a === 'ADD' ? [this.blankLine(), this.blankLine()] : [];
    this.cdr.detectChanges();
  }

  private blankLine(): EditLine { return { glAccountId: null, debit: null, credit: null, particular: '' }; }
  addLine() { if (this.lines.length < 200) this.lines = [...this.lines, this.blankLine()]; }
  removeLine(i: number) { if (this.lines.length > 2) this.lines = this.lines.filter((_, j) => j !== i); }

  /** A line carries one side only: typing a debit clears its credit. */
  onSide(l: EditLine, side: 'debit' | 'credit') {
    if (side === 'debit' && l.debit) l.credit = null;
    if (side === 'credit' && l.credit) l.debit = null;
  }

  lookup() {
    const ref = this.entryRef.trim();
    if (!ref) return;
    this.lookingUp = true;
    this.original = null;
    this.cdr.detectChanges();
    this.http.get<any>(`${this.base()}/adjustments/lookup-entry`, { params: { ref } })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.lookingUp = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          this.original = r?.data ?? null;
          if (this.original?.entryNumber) this.entryRef = this.original.entryNumber;
          if (this.original?.id && !this.entries.some((x) => x.id === this.original.id)) {
            // Opened from a row: make sure the picked voucher shows in the list.
            this.entries = [{ id: this.original.id, entryNumber: this.original.entryNumber, entryDate: this.original.entryDate,
              narration: this.original.narration, totalAmount: this.original.totalAmount }, ...this.entries];
          }
          if (this.original?.id) this.pickedEntryId = this.original.id;
          if (this.original?.adjustable && this.action === 'CHANGE') {
            this.lines = (this.original.lines ?? []).map((l: any) => ({
              glAccountId: l.glAccountId, debit: Number(l.debit) || null, credit: Number(l.credit) || null,
              particular: l.particular ?? '',
            }));
            this.voucherType = this.original.voucherType ?? 'JOURNAL';
            this.narration = this.original.narration ?? '';
            this.entryDate = this.original.entryDate ?? this.entryDate;
          }
        },
        error: (e) => this.toastError(e),
      });
  }

  get debitPaise(): number { return this.lines.reduce((a, l) => a + paise(l.debit), 0); }
  get creditPaise(): number { return this.lines.reduce((a, l) => a + paise(l.credit), 0); }
  get diffPaise(): number { return this.debitPaise - this.creditPaise; }
  rupees(p: number): number { return p / 100; }

  /** Every reason the form cannot go forward yet, in the reader's language. */
  get problems(): string[] {
    const out: string[] = [];
    const t = (k: string) => this.translate.instant('LEDGER.ADJ.PROBLEM.' + k);
    if (this.action !== 'ADD' && !(this.original?.adjustable)) out.push(t('NEED_ENTRY'));
    if (this.reason.trim().length < 5) out.push(t('REASON'));
    if (this.action !== 'REMOVE') {
      const used = this.lines.filter((l) => l.glAccountId || l.debit || l.credit);
      if (used.length < 2) out.push(t('TWO_LINES'));
      if (used.some((l) => !l.glAccountId)) out.push(t('HEAD'));
      if (used.some((l) => !paise(l.debit) && !paise(l.credit))) out.push(t('AMOUNT'));
      if (used.some((l) => [l.debit, l.credit].some((v) => v != null && Math.abs(Number(v) * 100 - Math.round(Number(v) * 100)) > 1e-6))) out.push(t('PAISE'));
      if (this.diffPaise !== 0) out.push(t('BALANCE'));
      if (!this.entryDate || (this.year && (this.entryDate < this.year.from || this.entryDate > this.maxDate))) out.push(t('DATE'));
    }
    return out;
  }

  /** First confirmation: show exactly what will happen, ask them to tick it. */
  review() {
    if (this.problems.length) return;
    this.step = 'REVIEW';
    this.checked = false;
    this.loadPreview();
    this.cdr.detectChanges();
  }

  // ── Preview: the books after this adjustment, before it is saved ──────

  preview: any = null;
  previewing = false;
  previewError = '';

  private loadPreview() {
    this.preview = null;
    this.previewError = '';
    this.previewing = true;
    this.http.post<any>(`${this.base()}/adjustments/preview`, this.buildBody(false))
      .pipe(takeUntil(this.destroy$), finalize(() => { this.previewing = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => { this.preview = r?.data ?? null; },
        error: (e) => {
          const m = e?.error?.message;
          this.previewError = (Array.isArray(m) ? m.join(' ') : m) || this.translate.instant('LEDGER.ADJ.PREVIEW.FAILED');
        },
      });
  }

  /** A preview figure's change, signed: +₹100.00 / −₹100.00. */
  signed(n: number): string {
    const v = Math.abs(Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return (n > 0 ? '+' : n < 0 ? '−' : '') + '₹' + v;
  }

  /**
   * Which side of the voucher moved a head, net: "Dr ₹10.00" or "Cr ₹10.00".
   * A debit-natured head (asset, expense) rises with a debit; a
   * credit-natured one (liability, income) rises with a credit.
   */
  drCr(h: { change: number; side: 'DEBIT' | 'CREDIT' }): string {
    const raw = h.side === 'DEBIT' ? -h.change : h.change; // credit minus debit
    if (Math.abs(raw) < 0.005) return '';
    const v = Math.abs(raw).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return this.translate.instant(raw < 0 ? 'LEDGER.ADJ.PREVIEW.DR' : 'LEDGER.ADJ.PREVIEW.CR', { amount: '₹' + v });
  }

  diffOf(key: string): number {
    if (!this.preview) return 0;
    return Math.round(((this.preview.after?.[key] ?? 0) - (this.preview.before?.[key] ?? 0)) * 100) / 100;
  }

  /** Second confirmation: the yes/no before anything is saved. */
  askSubmit() { if (this.checked) { this.confirmSubmit = true; this.cdr.detectChanges(); } }

  onFormVisible(v: boolean) {
    this.showForm = v;
    if (!v) this.formClosed.emit();
  }

  closeForm() {
    this.showForm = false;
    this.formClosed.emit();
  }

  /** The adjustment as sent to the server — for saving, and (without the reason) for the preview. */
  private buildBody(withReason = true): any {
    const used = this.lines.filter((l) => l.glAccountId && (paise(l.debit) || paise(l.credit)));
    const body: any = {
      action: this.action,
      financialYear: this.year!.code,
    };
    if (withReason) body.reason = this.reason.trim();
    if (this.action !== 'ADD') body.originalEntryId = this.original.id;
    if (this.action !== 'REMOVE') {
      body.entryDate = this.entryDate;
      body.voucherType = this.voucherType;
      body.narration = this.narration.trim() || undefined;
      body.lines = used.map((l) => ({
        glAccountId: l.glAccountId,
        ...(paise(l.debit) ? { debit: paise(l.debit) / 100 } : { credit: paise(l.credit) / 100 }),
        particular: l.particular.trim() || undefined,
      }));
    }
    return body;
  }

  submit() {
    const body = this.buildBody(true);
    this.submitting = true;
    this.cdr.detectChanges();
    this.http.post<any>(`${this.base()}/adjustments`, body)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.submitting = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          this.confirmSubmit = false;
          this.showForm = false;
          const no = r?.data?.adjustmentNumber ?? '';
          this.toast('success', this.translate.instant(r?.queued ? 'LEDGER.ADJ.SENT_FOR_APPROVAL' : 'LEDGER.ADJ.POSTED', { number: no }));
          this.saved.emit({ number: no, queued: !!r?.queued });
          this.formClosed.emit();
          this.reload();
        },
        error: (e) => { this.confirmSubmit = false; this.toastError(e); },
      });
  }

  // ── Who approves ─────────────────────────────────────────────────────

  approvers: any = null;
  eligible: any[] = [];
  pickApprover: string | null = null;
  savingApprover = false;
  showApprovers = false;

  /** The branch the list is about: the viewer's own, or the one picked above. */
  get approverBranch(): string | null { return this.ownBranchId || this.branchId; }

  loadApprovers() {
    const b = this.approverBranch;
    this.approvers = null;
    if (!this.bankId || !b) return;
    this.http.get<any>(`${this.base()}/branches/${b}/adjustment-approvers`).pipe(takeUntil(this.destroy$)).subscribe({
      next: (r) => { this.approvers = r?.data ?? null; this.cdr.detectChanges(); },
      error: () => { this.approvers = null; },
    });
    if (this.canManageApprovers) {
      this.http.get<any>(`${this.base()}/branches/${b}/adjustment-approvers/eligible`).pipe(takeUntil(this.destroy$)).subscribe({
        next: (r) => { this.eligible = r?.data ?? []; this.cdr.detectChanges(); },
        error: () => { this.eligible = []; },
      });
    }
  }

  get eligibleOptions(): SearchSelectOption[] {
    return this.eligible.map((u) => ({
      value: u.id,
      label: `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim() || u.username,
      sublabel: `${u.username}${u.bankLevel ? ' · ' + this.translate.instant('LEDGER.ADJ.BANK_LEVEL') : ''}`,
    }));
  }

  addApprover() {
    const b = this.approverBranch;
    if (!b || !this.pickApprover) return;
    this.savingApprover = true;
    this.http.post<any>(`${this.base()}/branches/${b}/adjustment-approvers`, { approverId: this.pickApprover })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.savingApprover = false; this.cdr.detectChanges(); }))
      .subscribe({ next: () => { this.pickApprover = null; this.loadApprovers(); }, error: (e) => this.toastError(e) });
  }

  toggleApprover(a: any) {
    this.http.patch<any>(`${this.base()}/adjustment-approvers/${a.id}`, { isActive: !a.isActive })
      .pipe(takeUntil(this.destroy$)).subscribe({ next: () => this.loadApprovers(), error: (e) => this.toastError(e) });
  }

  removeApprover(a: any) {
    this.http.delete<any>(`${this.base()}/adjustment-approvers/${a.id}`)
      .pipe(takeUntil(this.destroy$)).subscribe({ next: () => this.loadApprovers(), error: (e) => this.toastError(e) });
  }

  personName(u: any): string {
    if (!u) return '';
    return `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim() || u.username || '';
  }

  // ── Messages ─────────────────────────────────────────────────────────

  private toast(severity: 'success' | 'warn' | 'error', detail: string) {
    this.msg.add({ severity, summary: this.translate.instant(severity === 'success' ? 'LEDGER.ADJ.TOAST_OK' : 'LEDGER.ADJ.TOAST_ERR'), detail });
    this.cdr.detectChanges();
  }

  private toastError(e: any) {
    const m = Array.isArray(e?.error?.message) ? e.error.message[0] : e?.error?.message;
    this.toast('error', m || this.translate.instant('LEDGER.LOAD_FAILED'));
  }
}
