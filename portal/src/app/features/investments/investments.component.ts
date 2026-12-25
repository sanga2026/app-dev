import {
  Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy, Input,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { RouterModule } from '@angular/router';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime } from 'rxjs/operators';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { AuthService } from '../auth/auth.service';
import { HasPermissionDirective } from '../../shared/directives/has-permission.directive';
import { InfiniteScrollDirective } from '../../shared/directives/infinite-scroll.directive';
import { ButtonComponent } from '../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../shared/components/ui/modal-shell/modal-shell.component';
import { SearchSelectComponent, SearchSelectOption } from '../../shared/components/ui/search-select/search-select.component';
import { LoadingSkeletonComponent } from '../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { RecordCountComponent } from '../../shared/components/ui/record-count/record-count.component';

/** The windows that move money or change the record. */
type Action = 'place' | 'add' | 'interest' | 'accrue' | 'redeem' | 'renew' | 'close' | 'edit' | 'withdraw' | 'value';
/** One line of the ledger entry an action will post, shown before it is saved. */
interface PreviewLine { head: string; debit: number; credit: number }

const MONEY_ACTIONS: Action[] = ['place', 'add', 'interest', 'accrue', 'redeem', 'renew', 'close'];

/**
 * Where the society's own money is placed — with any institution, in any
 * kind of instrument, from cash or any bank account it keeps.
 *
 * Every money action shows the exact ledger entry it will post and asks for
 * a second confirmation before saving, because each one writes to the books
 * immediately. The strip under the cards says whether the investment heads
 * in the books still equal this register.
 */
@Component({
  selector: 'app-investments',
  standalone: true,
  imports: [
    CommonModule, FormsModule, TranslateModule, RouterModule,
    HasPermissionDirective, InfiniteScrollDirective, ButtonComponent, ModalShellComponent,
    SearchSelectComponent, LoadingSkeletonComponent, RecordCountComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './investments.component.html',
})
export class InvestmentsComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private auth = inject(AuthService);
  private msg = inject(MessageService);
  private translate = inject(TranslateService);
  private cdr = inject(ChangeDetectorRef);
  private destroy$ = new Subject<void>();
  private search$ = new Subject<void>();

  readonly instruments = [
    'BANK_DEPOSIT', 'RECURRING_DEPOSIT', 'POST_OFFICE', 'GOVERNMENT_SECURITY', 'TREASURY_BILL',
    'BONDS_DEBENTURES', 'INSTITUTIONAL_SHARES', 'MUTUAL_FUND', 'OTHER',
  ];
  readonly payouts = ['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'YEARLY', 'AT_MATURITY'];
  /** Kinds held as a number of units (shares, fund units, bonds). */
  private readonly unitTypes = new Set(['INSTITUTIONAL_SHARES', 'MUTUAL_FUND', 'BONDS_DEBENTURES', 'GOVERNMENT_SECURITY']);
  /** Kinds whose gain on sale is a profit rather than interest. */
  private readonly tradedTypes = new Set(['INSTITUTIONAL_SHARES', 'MUTUAL_FUND', 'BONDS_DEBENTURES', 'GOVERNMENT_SECURITY']);

  bankId = '';
  /** Set for a branch user, whom the server pins to it regardless. */
  branchId: string | null = null;
  branches: any[] = [];
  viewBranchId: string | null = null;
  /** Set when head office opens one branch (Branch → Investments tab): that
   *  branch only, view only. */
  @Input() lockedBranchId: string | null = null;

  // ── list ─────────────────────────────────────────────────────────────
  loading = false;
  loadingMore = false;
  rows: any[] = [];
  total = 0;
  page = 1;
  totalPages = 1;
  summary: any = null;
  books: any = null;
  institutions: any[] = [];

  // Every filter starts on All.
  statusFilter = 'ALL';
  typeFilter = 'ALL';
  institutionFilter = 'ALL';
  maturingFilter = 'ALL';
  search = '';
  readonly statuses = ['ALL', 'ACTIVE', 'CLOSED', 'MATURED', 'CLOSED_EARLY', 'RENEWED'];
  readonly maturings = ['ALL', '30', '90', '365', 'OVERDUE'];

  ngOnInit() {
    const p = this.auth.getUserProfile();
    this.bankId = p?.bankId || '';
    this.branchId = p?.branchId || null;
    if (this.canChooseBranch) this.loadBranches();
    this.loadInstitutions();
    this.search$.pipe(debounceTime(300), takeUntil(this.destroy$)).subscribe(() => this.load());
    this.load();
  }

  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  get canChooseBranch(): boolean { return !this.branchId && !this.lockedBranchId; }
  /** Head office: read only, whether looking at all branches or one. */
  get headOfficeView(): boolean { return !this.branchId; }
  private base() { return `/banks/${this.bankId}/investments`; }
  private branchQuery(prefix = '&') {
    const b = this.lockedBranchId || (this.canChooseBranch ? this.viewBranchId : null);
    return b ? `${prefix}branchId=${b}` : '';
  }

  private loadBranches() {
    this.http.get<any>('/branches', { params: { limit: '200' } as any })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => {
          const rows = r?.data ?? r?.items ?? r ?? [];
          this.branches = Array.isArray(rows) ? rows : [];
          this.cdr.detectChanges();
        },
      });
  }

  private loadInstitutions(selectId?: string) {
    this.http.get<any>(`${this.base()}/institutions`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => {
          this.institutions = r?.data ?? [];
          if (selectId && this.form) {
            this.form.institutionId = selectId;
            this.onInstitutionPicked();
          }
          this.cdr.detectChanges();
        },
      });
  }

  get branchOptions(): SearchSelectOption[] {
    return this.branches.map((b) => ({ value: b.id, label: b.name || b.branchName || b.code }));
  }

  get institutionOptions(): SearchSelectOption[] {
    return this.institutions.filter((i) => i.isActive).map((i) => ({
      value: i.id,
      label: i.place ? `${i.name}, ${i.place}` : i.name,
    }));
  }

  get institutionFilterOptions(): SearchSelectOption[] {
    return [{ value: 'ALL', label: this.translate.instant('INVESTMENTS.STATUS.ALL') }, ...this.institutions.map((i) => ({
      value: i.id, label: i.place ? `${i.name}, ${i.place}` : i.name,
    }))];
  }

  get typeFilterOptions(): SearchSelectOption[] {
    return [{ value: 'ALL', label: this.translate.instant('INVESTMENTS.STATUS.ALL') }, ...this.instrumentOptions];
  }

  get instrumentOptions(): SearchSelectOption[] {
    return this.instruments.map((v) => ({ value: v, label: this.translate.instant('INVESTMENTS.INSTRUMENT.' + v) }));
  }

  get payoutOptions(): SearchSelectOption[] {
    return this.payouts.map((v) => ({ value: v, label: this.translate.instant('INVESTMENTS.PAYOUT.' + v) }));
  }

  branchName(row: any): string {
    if (!row?.branchId) return this.translate.instant('INVESTMENTS.HEAD_OFFICE');
    const b = this.branches.find((x) => x.id === row.branchId);
    return b?.name || b?.branchName || '—';
  }

  get activeFilters(): boolean {
    return this.statusFilter !== 'ALL' || this.typeFilter !== 'ALL' || this.institutionFilter !== 'ALL'
      || this.maturingFilter !== 'ALL' || !!this.search.trim();
  }

  clearFilters() {
    this.statusFilter = 'ALL';
    this.typeFilter = 'ALL';
    this.institutionFilter = 'ALL';
    this.maturingFilter = 'ALL';
    this.search = '';
    this.load();
  }

  setStatus(s: string) { this.statusFilter = s; this.load(); }
  onSearch() { this.search$.next(); }

  /** A summary card that is also a filter: tapping it shows those rows. */
  showMaturing(which: string) {
    this.statusFilter = 'ACTIVE';
    this.maturingFilter = which;
    this.load();
  }

  private listUrl(page: number) {
    const p = new URLSearchParams({
      status: this.statusFilter, type: this.typeFilter, institutionId: this.institutionFilter,
      maturing: this.maturingFilter, page: String(page), limit: '20',
    });
    if (this.search.trim()) p.set('search', this.search.trim());
    return `${this.base()}?${p.toString()}${this.branchQuery()}`;
  }

  load() {
    if (!this.bankId) return;
    this.loading = true;
    this.page = 1;
    this.cdr.detectChanges();
    this.http.get<any>(this.listUrl(1))
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          this.rows = r?.data ?? [];
          this.total = r?.meta?.total ?? this.rows.length;
          this.totalPages = r?.meta?.totalPages ?? 1;
          this.summary = r?.summary ?? null;
        },
        error: (e) => this.toastError(e),
      });
    this.loadBooks();
  }

  loadMore() {
    if (this.loadingMore || this.loading || this.page >= this.totalPages) return;
    this.loadingMore = true;
    this.cdr.detectChanges();
    const next = this.page + 1;
    this.http.get<any>(this.listUrl(next))
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loadingMore = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          const seen = new Set(this.rows.map((x) => x.id));
          this.rows = [...this.rows, ...(r?.data ?? []).filter((x: any) => !seen.has(x.id))];
          this.page = next;
        },
        error: (e) => this.toastError(e),
      });
  }

  get hasMore(): boolean { return this.page < this.totalPages; }

  /** Do the investment heads in the books still equal this register? */
  private loadBooks() {
    this.http.get<any>(`${this.base()}/reconcile${this.branchQuery('?')}`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({ next: (r) => { this.books = r?.data ?? null; this.cdr.detectChanges(); }, error: () => { this.books = null; } });
  }

  /** Active principal by kind, largest first — the "where is it" bars. */
  get typeBars(): Array<{ type: string; principal: number; count: number; pct: number }> {
    const by = this.summary?.byType ?? {};
    const list = Object.entries(by).map(([type, v]: [string, any]) => ({ type, principal: Number(v.principal), count: v.count, pct: 0 }));
    const max = Math.max(1, ...list.map((x) => x.principal));
    return list.sort((a, b) => b.principal - a.principal).map((x) => ({ ...x, pct: Math.max(4, Math.round((x.principal / max) * 100)) }));
  }

  get marketGain(): number | null {
    if (this.summary?.marketValue === null || this.summary?.marketValue === undefined) return null;
    return Number((Number(this.summary.marketValue) - Number(this.summary.marketCost)).toFixed(2));
  }

  // ── detail ───────────────────────────────────────────────────────────
  showDetail = false;
  detail: any = null;
  history: any[] = [];
  historyLoading = false;

  openDetail(row: any) {
    this.detail = row;
    this.history = [];
    this.showDetail = true;
    this.historyLoading = true;
    this.cdr.detectChanges();
    this.http.get<any>(`${this.base()}/${row.id}`).pipe(takeUntil(this.destroy$)).subscribe({
      next: (r) => { this.detail = r?.data ?? row; this.cdr.detectChanges(); },
    });
    this.http.get<any>(`${this.base()}/${row.id}/history`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.historyLoading = false; this.cdr.detectChanges(); }))
      .subscribe({ next: (r) => { this.history = r?.data ?? []; } });
  }

  isUnits(type: string) { return this.unitTypes.has(type); }

  // Investments are run by each branch: head office sees every branch but
  // changes none (the server refuses it too — INVESTMENTS.BRANCH_ONLY).
  get canCreate() { return !this.headOfficeView && this.auth.hasPermission('investments', 'create'); }
  get canUpdate() { return !this.headOfficeView && this.auth.hasPermission('investments', 'update'); }
  get canDelete() { return !this.headOfficeView && this.auth.hasPermission('investments', 'delete'); }

  // ── actions ──────────────────────────────────────────────────────────
  action: Action | null = null;
  /** Second step: the entry is shown and must be confirmed again. */
  reviewing = false;
  saving = false;
  formError = '';
  form: any = null;
  target: any = null;
  funds: any = null;
  fundsLoading = false;
  /** Inline "new institution" mini form inside Place. */
  addingInstitution = false;
  newInstitution = { name: '', shortName: '', type: 'BANK', place: '' };

  get isMoneyAction(): boolean { return !!this.action && MONEY_ACTIONS.includes(this.action); }

  private today() {
    const d = new Date();
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  open(action: Action, row?: any) {
    this.target = row ?? null;
    this.action = action;
    this.reviewing = false;
    this.formError = '';
    this.addingInstitution = false;
    const t = this.today();
    const r = row ?? {};
    const awaited = Math.max(0, Number(r?.earnings?.awaited ?? 0));
    switch (action) {
      case 'place':
        this.form = {
          instrumentType: 'BANK_DEPOSIT', institutionId: null, counterparty: '', instrumentReference: '',
          principal: null, interestRate: null, investedOn: t, maturityDate: '', interestPayout: 'QUARTERLY',
          units: null, instalmentAmount: null, purse: null, notes: '',
        };
        break;
      case 'add':
        this.form = { amount: r.instalmentAmount ? Number(r.instalmentAmount) : null, on: t, units: null, purse: null };
        break;
      case 'interest':
        this.form = { kind: this.tradedTypes.has(r.instrumentType) ? 'DIVIDEND' : 'INTEREST', amount: awaited || null, tds: null, on: t, reinvest: false, purse: null };
        break;
      case 'accrue':
        this.form = { amount: Number(r?.earnings?.unbooked ?? 0) || null, on: t };
        break;
      case 'redeem':
        this.form = { cost: null, amountReceived: null, units: null, on: t, purse: null };
        break;
      case 'close':
        this.form = {
          amountReceived: Number(r.principal) + Number(r.interestAccrued ?? 0), tds: null, on: t, purse: null,
          early: !!r.maturityDate && String(r.maturityDate).slice(0, 10) > t,
        };
        break;
      case 'renew': {
        const value = Number((Number(r.principal) + Math.max(awaited, Number(r.interestAccrued ?? 0))).toFixed(2));
        this.form = {
          maturityAmount: value, tds: null, reinvestAmount: value, on: t, interestRate: r.interestRate != null ? Number(r.interestRate) : null,
          maturityDate: '', interestPayout: r.interestPayout || 'QUARTERLY', instrumentReference: '', purse: null, notes: '',
        };
        break;
      }
      case 'edit':
        this.form = {
          instrumentType: r.instrumentType, counterparty: r.counterparty, instrumentReference: r.instrumentReference || '',
          interestRate: r.interestRate != null ? Number(r.interestRate) : null,
          maturityDate: r.maturityDate ? String(r.maturityDate).slice(0, 10) : '', interestPayout: r.interestPayout || null,
          units: r.units != null ? Number(r.units) : null, instalmentAmount: r.instalmentAmount != null ? Number(r.instalmentAmount) : null,
          notes: r.notes || '',
        };
        break;
      case 'value':
        this.form = { marketValue: r.marketValue != null ? Number(r.marketValue) : null, on: t };
        break;
      case 'withdraw':
        this.form = { reason: '' };
        break;
    }
    if (this.needsPurse) this.loadFunds();
    // A row from the list has no head names; the entry preview should name
    // the real heads ("BDCC Deposit"), so fetch them once.
    if (row?.id && !row.assetHead) {
      this.http.get<any>(`${this.base()}/${row.id}`).pipe(takeUntil(this.destroy$)).subscribe({
        next: (r) => { if (this.target?.id === row.id && r?.data) { this.target = r.data; this.cdr.detectChanges(); } },
      });
    }
    this.cdr.detectChanges();
  }

  closeAction() {
    if (this.saving) return;
    this.action = null;
    this.reviewing = false;
    this.cdr.detectChanges();
  }

  /** Actions where money leaves or arrives through one of the society's accounts. */
  get needsPurse(): boolean {
    const a = this.action;
    if (a === 'interest') return !this.form?.reinvest;
    if (a === 'renew') return this.renewPayout > 0.004;
    return a === 'place' || a === 'add' || a === 'redeem' || a === 'close';
  }

  /** Money going OUT of the purse (so it must hold it). */
  get paysOut(): boolean { return this.action === 'place' || this.action === 'add'; }

  loadFunds() {
    if (!this.bankId) return;
    this.fundsLoading = true;
    // Only branch staff move money, so the purses are always their own branch's.
    this.http.get<any>(`${this.base()}/funds`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.fundsLoading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          this.funds = r?.data ?? null;
          const purses = this.funds?.purses ?? [];
          // Keep the choice if it is still offered; otherwise the bank account, then cash.
          if (this.form && !purses.some((p: any) => p.glAccountId === this.form.purse)) {
            this.form.purse = (purses.find((p: any) => p.kind === 'BANK') ?? purses[0])?.glAccountId ?? null;
          }
        },
        error: () => { this.funds = null; },
      });
  }

  onReinvestChange() { if (this.needsPurse && !this.funds) this.loadFunds(); }

  get purses(): any[] { return this.funds?.purses ?? []; }
  get purse(): any { return this.purses.find((p) => p.glAccountId === this.form?.purse) ?? null; }

  /** The amount leaving the purse for place/add. */
  get outAmount(): number {
    if (this.action === 'place') return Number(this.form?.principal || 0);
    if (this.action === 'add') return Number(this.form?.amount || 0);
    return 0;
  }

  get notEnough(): boolean {
    return this.paysOut && !!this.purse && this.outAmount > Number(this.purse.available) + 0.005;
  }

  get renewPayout(): number {
    if (this.action !== 'renew' || !this.form) return 0;
    return Number((Number(this.form.maturityAmount || 0) - Number(this.form.tds || 0) - Number(this.form.reinvestAmount || 0)).toFixed(2));
  }

  /** Whether the first step can go on to the review. */
  get canContinue(): boolean {
    const f = this.form;
    if (!f || this.saving) return false;
    const t = this.target;
    const placed = t?.investedOn ? String(t.investedOn).slice(0, 10) : '';
    const notBefore = (d: string) => !placed || !d || d >= placed;
    const pos = (n: any) => Number(n) > 0;
    switch (this.action) {
      case 'place':
        return pos(f.principal) && !!f.investedOn && (!!f.institutionId || !!f.counterparty?.trim())
          && (!f.maturityDate || f.maturityDate >= f.investedOn) && !!this.purse && !this.notEnough;
      case 'add':
        return pos(f.amount) && notBefore(f.on) && !!this.purse && !this.notEnough;
      case 'interest':
        return pos(f.amount) && Number(f.tds || 0) < Number(f.amount) && notBefore(f.on) && (f.reinvest || !!this.purse);
      case 'accrue':
        return pos(f.amount) && notBefore(f.on);
      case 'redeem':
        return pos(f.cost) && pos(f.amountReceived) && Number(f.cost) < Number(t?.principal) && notBefore(f.on) && !!this.purse;
      case 'close':
        return pos(f.amountReceived) && notBefore(f.on) && !!this.purse;
      case 'renew':
        return pos(f.maturityAmount) && pos(f.reinvestAmount) && this.renewPayout >= -0.004 && notBefore(f.on)
          && (!f.maturityDate || f.maturityDate >= f.on) && (this.renewPayout <= 0.004 || !!this.purse);
      case 'edit':
        return !!f.counterparty?.trim() && (!f.maturityDate || !placed || f.maturityDate >= placed);
      case 'value':
        return f.marketValue !== null && f.marketValue !== '' && Number(f.marketValue) >= 0;
      case 'withdraw':
        return !!f.reason?.trim();
    }
    return false;
  }

  private headName(key: string) { return this.translate.instant('INVESTMENTS.HEADS.' + key); }

  /** The institution head names the detail call returned, or the standard ones. */
  private assetName(row: any) {
    if (row?.assetHead?.name) return row.assetHead.name;
    if (row?.institutionName && this.action === 'place') return row.institutionName;
    return this.headName(row?.glAccountId ? 'INSTITUTION_DEPOSIT' : 'INVESTMENTS');
  }
  private incomeName(row: any) {
    return row?.incomeHead?.name || this.headName(row?.incomeGlAccountId ? 'INSTITUTION_INTEREST' : 'INTEREST');
  }

  /**
   * The ledger entry this action will post, worked out exactly as the server
   * does it, so the second confirmation shows real Dr / Cr lines.
   */
  get preview(): PreviewLine[] {
    const f = this.form;
    const t = this.target ?? {};
    if (!f) return [];
    const r2 = (n: number) => Number(n.toFixed(2));
    const purseName = this.purse?.name ?? '';
    const lines: PreviewLine[] = [];
    const add = (head: string, debit = 0, credit = 0) => {
      if (Math.abs(debit) >= 0.005 || Math.abs(credit) >= 0.005) lines.push({ head, debit: r2(debit), credit: r2(credit) });
    };
    const traded = this.tradedTypes.has(t.instrumentType ?? f.instrumentType);
    const gainHead = traded ? this.headName('GAIN') : this.incomeName(t);
    const accrued = Number(t.interestAccrued ?? 0);
    const settle = (gross: number, tds: number) => {
      const principal = Number(t.principal);
      add(this.assetName(t), 0, principal);
      add(this.headName('TDS'), tds, 0);
      add(this.headName('ACCRUED'), 0, accrued);
      const extra = r2(gross - principal - accrued);
      if (extra > 0) add(gainHead, 0, extra);
      else if (extra < 0) {
        const unbook = Math.min(-extra, accrued);
        add(this.incomeName(t), unbook, 0);
        add(this.headName('LOSS'), r2(-extra - unbook), 0);
      }
    };
    switch (this.action) {
      case 'place': {
        const inst = this.institutions.find((i) => i.id === f.institutionId);
        const asset = inst
          ? this.translate.instant('INVESTMENTS.HEADS.OWN_HEAD', { name: inst.shortName || inst.name })
          : this.headName('INVESTMENTS');
        add(asset, Number(f.principal || 0), 0);
        add(purseName, 0, Number(f.principal || 0));
        break;
      }
      case 'add':
        add(this.assetName(t), Number(f.amount || 0), 0);
        add(purseName, 0, Number(f.amount || 0));
        break;
      case 'interest': {
        const gross = Number(f.amount || 0), tds = Number(f.tds || 0);
        const dividend = f.kind === 'DIVIDEND';
        add(f.reinvest ? this.assetName(t) : purseName, gross - tds, 0);
        add(this.headName('TDS'), tds, 0);
        const cleared = dividend ? 0 : Math.min(accrued, gross);
        add(this.headName('ACCRUED'), 0, cleared);
        add(dividend ? this.headName('DIVIDEND') : this.incomeName(t), 0, gross - cleared);
        break;
      }
      case 'accrue':
        add(this.headName('ACCRUED'), Number(f.amount || 0), 0);
        add(this.incomeName(t), 0, Number(f.amount || 0));
        break;
      case 'redeem': {
        const got = Number(f.amountReceived || 0), cost = Number(f.cost || 0);
        add(purseName, got, 0);
        add(this.assetName(t), 0, cost);
        const diff = r2(got - cost);
        if (diff > 0) add(gainHead, 0, diff);
        else if (diff < 0) add(this.headName('LOSS'), -diff, 0);
        break;
      }
      case 'close': {
        const got = Number(f.amountReceived || 0), tds = Number(f.tds || 0);
        add(purseName, got, 0);
        settle(got + tds, tds);
        break;
      }
      case 'renew': {
        const tds = Number(f.tds || 0);
        add(this.assetName(t), Number(f.reinvestAmount || 0), 0);
        if (this.renewPayout > 0.004) add(purseName, this.renewPayout, 0);
        settle(Number(f.maturityAmount || 0), tds);
        // The same head debited and credited nets, exactly as the server posts it.
        const net = new Map<string, number>();
        for (const l of lines) net.set(l.head, r2((net.get(l.head) ?? 0) + l.debit - l.credit));
        return [...net.entries()].filter(([, v]) => Math.abs(v) >= 0.005)
          .map(([head, v]) => ({ head, debit: v > 0 ? v : 0, credit: v < 0 ? -v : 0 }));
      }
    }
    return lines;
  }

  get previewTotal(): number {
    return Number(this.preview.reduce((s, l) => s + l.debit, 0).toFixed(2));
  }

  /** Earning on close/renew, shown live: what came back above the money placed. */
  get closeEarning(): number {
    const t = this.target;
    const f = this.form;
    if (!t || !f) return 0;
    const gross = this.action === 'renew'
      ? Number(f.maturityAmount || 0)
      : Number(f.amountReceived || 0) + Number(f.tds || 0);
    return Number((gross - Number(t.principal)).toFixed(2));
  }

  get redeemDiff(): number {
    if (!this.form) return 0;
    return Number((Number(this.form.amountReceived || 0) - Number(this.form.cost || 0)).toFixed(2));
  }

  /** Step one → the review. Edits, values and withdrawals save directly (they still confirm once). */
  next() {
    if (!this.canContinue) return;
    if (this.isMoneyAction && !this.reviewing) {
      this.reviewing = true;
      this.cdr.detectChanges();
      return;
    }
    this.save();
  }

  back() { this.reviewing = false; this.cdr.detectChanges(); }

  private pursePayload(prefix: 'funded' | 'received') {
    const p = this.purse;
    if (!p) return {};
    const kind = p.kind === 'CASH' ? 'CASH' : p.kind === 'BANK' ? 'BANK' : 'ACCOUNT';
    return prefix === 'funded'
      ? { fundedFrom: kind, fundingAccountId: kind === 'ACCOUNT' ? p.glAccountId : undefined }
      : { receivedInto: kind, receivedAccountId: kind === 'ACCOUNT' ? p.glAccountId : undefined };
  }

  private num(v: any) { return v === null || v === undefined || v === '' ? undefined : Number(v); }

  save() {
    const f = this.form;
    const id = this.target?.id;
    let req;
    switch (this.action) {
      case 'place':
        req = this.http.post<any>(this.base(), {
          instrumentType: f.instrumentType,
          institutionId: f.institutionId || undefined,
          counterparty: f.counterparty?.trim() || undefined,
          instrumentReference: f.instrumentReference?.trim() || undefined,
          principal: Number(f.principal),
          interestRate: this.num(f.interestRate),
          investedOn: f.investedOn,
          maturityDate: f.maturityDate || undefined,
          interestPayout: f.interestPayout || undefined,
          units: this.isUnits(f.instrumentType) ? this.num(f.units) : undefined,
          instalmentAmount: f.instrumentType === 'RECURRING_DEPOSIT' ? this.num(f.instalmentAmount) : undefined,
          notes: f.notes?.trim() || undefined,
          ...this.pursePayload('funded'),
        });
        break;
      case 'add':
        req = this.http.post<any>(`${this.base()}/${id}/add`, {
          amount: Number(f.amount), on: f.on, units: this.num(f.units), ...this.pursePayload('funded'),
        });
        break;
      case 'interest':
        req = this.http.post<any>(`${this.base()}/${id}/interest`, {
          amount: Number(f.amount), tds: this.num(f.tds), kind: f.kind, reinvest: !!f.reinvest, receivedOn: f.on,
          ...(f.reinvest ? {} : this.pursePayload('received')),
        });
        break;
      case 'accrue':
        req = this.http.post<any>(`${this.base()}/${id}/accrue`, { amount: Number(f.amount), on: f.on });
        break;
      case 'redeem':
        req = this.http.post<any>(`${this.base()}/${id}/redeem`, {
          cost: Number(f.cost), amountReceived: Number(f.amountReceived), units: this.num(f.units), on: f.on,
          ...this.pursePayload('received'),
        });
        break;
      case 'close':
        req = this.http.post<any>(`${this.base()}/${id}/close`, {
          amountReceived: Number(f.amountReceived), tds: this.num(f.tds), closedOn: f.on, early: !!f.early,
          ...this.pursePayload('received'),
        });
        break;
      case 'renew':
        req = this.http.post<any>(`${this.base()}/${id}/renew`, {
          maturityAmount: Number(f.maturityAmount), tds: this.num(f.tds), reinvestAmount: Number(f.reinvestAmount),
          on: f.on, interestRate: this.num(f.interestRate), maturityDate: f.maturityDate || undefined,
          interestPayout: f.interestPayout || undefined, instrumentReference: f.instrumentReference?.trim() || undefined,
          notes: f.notes?.trim() || undefined,
          ...(this.renewPayout > 0.004 ? this.pursePayload('received') : {}),
        });
        break;
      case 'edit':
        req = this.http.patch<any>(`${this.base()}/${id}`, {
          instrumentType: f.instrumentType, counterparty: f.counterparty.trim(),
          instrumentReference: f.instrumentReference?.trim() || '', interestRate: this.num(f.interestRate),
          maturityDate: f.maturityDate || undefined, interestPayout: f.interestPayout || null,
          units: this.num(f.units), instalmentAmount: this.num(f.instalmentAmount), notes: f.notes?.trim() || '',
        });
        break;
      case 'value':
        req = this.http.patch<any>(`${this.base()}/${id}`, { marketValue: Number(f.marketValue), marketValueOn: f.on });
        break;
      case 'withdraw':
        req = this.http.request<any>('delete', `${this.base()}/${id}`, { body: { reason: f.reason.trim() } });
        break;
    }
    if (!req) return;
    this.saving = true;
    this.formError = '';
    this.cdr.detectChanges();
    const done = this.action!;
    req.pipe(takeUntil(this.destroy$), finalize(() => { this.saving = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r: any) => {
          this.msg.add({
            severity: 'success',
            summary: this.translate.instant('INVESTMENTS.DONE.' + done.toUpperCase()),
            detail: r?.data?.investmentNumber ?? '',
          });
          this.action = null;
          this.reviewing = false;
          // The detail window, if open, would show stale figures.
          this.showDetail = false;
          this.load();
        },
        error: (e: any) => {
          const m = Array.isArray(e.error?.message) ? e.error.message[0] : e.error?.message;
          this.formError = m || this.translate.instant('INVESTMENTS.SAVE_FAILED');
          // Back to the form so the operator can correct what the server refused.
          this.reviewing = false;
          this.cdr.detectChanges();
        },
      });
  }

  // ── a new institution, without leaving the Place window ─────────────
  startInstitution() {
    this.addingInstitution = true;
    this.newInstitution = { name: '', shortName: '', type: 'BANK', place: '' };
    this.cdr.detectChanges();
  }

  saveInstitution() {
    const n = this.newInstitution;
    if (!n.name.trim()) return;
    this.saving = true;
    this.cdr.detectChanges();
    this.http.post<any>(`${this.base()}/institutions`, {
      name: n.name.trim(), shortName: n.shortName.trim() || undefined, type: n.type, place: n.place.trim() || undefined,
    }).pipe(takeUntil(this.destroy$), finalize(() => { this.saving = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          this.addingInstitution = false;
          this.msg.add({ severity: 'success', summary: this.translate.instant('INVESTMENTS.INSTITUTION_ADDED') });
          this.loadInstitutions(r?.data?.id);
        },
        error: (e) => {
          const m = Array.isArray(e.error?.message) ? e.error.message[0] : e.error?.message;
          this.formError = m || this.translate.instant('INVESTMENTS.SAVE_FAILED');
          this.cdr.detectChanges();
        },
      });
  }

  onInstitutionPicked() {
    const inst = this.institutions.find((i) => i.id === this.form?.institutionId);
    if (inst && !this.form.counterparty?.trim()) this.form.counterparty = inst.place ? `${inst.name}, ${inst.place}` : inst.name;
  }

  actionTitle(): string {
    return this.action ? this.translate.instant('INVESTMENTS.ACT.' + this.action.toUpperCase()) : '';
  }

  actionIcon(): string {
    const icons: Record<Action, string> = {
      place: 'pi-briefcase', add: 'pi-plus-circle', interest: 'pi-arrow-down-left', accrue: 'pi-calendar-plus',
      redeem: 'pi-arrow-up-right', renew: 'pi-refresh', close: 'pi-check-circle', edit: 'pi-pencil',
      value: 'pi-chart-line', withdraw: 'pi-undo',
    };
    return this.action ? icons[this.action] : 'pi-briefcase';
  }

  statusTone(s: string): string {
    return s === 'ACTIVE' ? 'badge-green' : s === 'MATURED' ? 'badge-blue' : s === 'RENEWED' ? 'badge-purple' : 'badge-amber';
  }

  sourceLabel(t: string) { return this.translate.instant('INVESTMENTS.ENTRY.' + (t || '').replace('INVESTMENT_', '')); }

  private toastError(e: any) {
    const m = Array.isArray(e?.error?.message) ? e.error.message[0] : e?.error?.message;
    this.msg.add({
      severity: 'error',
      summary: this.translate.instant('COMMON.ERROR'),
      detail: m || this.translate.instant('INVESTMENTS.LOAD_FAILED'),
    });
    this.cdr.detectChanges();
  }
}
