import {
  Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy, HostListener,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { AuthService } from '../auth/auth.service';
import { HasPermissionDirective } from '../../shared/directives/has-permission.directive';
import { ButtonComponent } from '../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../shared/components/ui/modal-shell/modal-shell.component';
import { SearchSelectComponent, SearchSelectOption } from '../../shared/components/ui/search-select/search-select.component';
import { LoadingSkeletonComponent } from '../../shared/components/ui/loading-skeleton/loading-skeleton.component';

/**
 * Where the society's own money is placed.
 *
 * Not a customer screen: nothing here belongs to a member. It answers the
 * treasurer's questions — which institution holds our funds, on what terms,
 * what is coming back and when, and what it has earned — and every action on
 * it writes to the books immediately, because placing money IS a transaction.
 */
@Component({
  selector: 'app-investments',
  standalone: true,
  imports: [
    CommonModule, FormsModule, TranslateModule,
    HasPermissionDirective, ButtonComponent, ModalShellComponent,
    SearchSelectComponent, LoadingSkeletonComponent,
  ],
  providers: [MessageService],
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

  bankId = '';
  /** Set for a branch user. The server pins them to it regardless, so this
   *  drives what the screen OFFERS rather than what it is allowed. */
  branchId: string | null = null;
  branches: any[] = [];
  /** Which branch a bank-level user is looking at. Null = the whole bank. */
  viewBranchId: string | null = null;
  loading = false;
  rows: any[] = [];
  summary: any = null;
  statusFilter = 'ACTIVE';
  readonly statuses = ['ACTIVE', 'MATURED', 'CLOSED_EARLY', 'ALL'];

  readonly instruments = ['BANK_DEPOSIT', 'GOVERNMENT_SECURITY', 'INSTITUTIONAL_SHARES', 'MUTUAL_FUND', 'OTHER'];

  // -- Placing money -----------------------------------------------------
  showPlace = false;
  saving = false;
  formError = '';
  form: any = this.blank();

  private blank() {
    return {
      instrumentType: 'BANK_DEPOSIT', counterparty: '', instrumentReference: '',
      principal: null as number | null, interestRate: null as number | null,
      investedOn: new Date().toISOString().slice(0, 10),
      maturityDate: '', fundedFrom: 'BANK', notes: '',
      // A branch user's is set server-side from their own scope; sending it
      // would be theatre. A bank user chooses, defaulting to whatever branch
      // they are already looking at.
      branchId: null as string | null,
    };
  }

  // -- What there is to invest -------------------------------------------
  /** Bank balance and cash in hand, in the scope the placement will post to.
   *  Loaded when the modal opens so the figure is current, not from page
   *  load ten minutes ago. */
  funds: any = null;
  fundsLoading = false;

  private loadFunds() {
    if (!this.bankId) return;
    this.fundsLoading = true;
    this.funds = null;
    const branch = this.canChooseBranch && this.form?.branchId ? `?branchId=${this.form.branchId}` : '';
    this.http.get<any>(`${this.base()}/funds${branch}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.fundsLoading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => { this.funds = r?.data ?? null; this.cdr.detectChanges(); },
        error: () => { this.funds = null; },
      });
  }

  /** The head the money would leave from, whichever source is selected. */
  get purse(): any {
    return this.funds ? this.funds[this.form?.fundedFrom === 'CASH' ? 'CASH' : 'BANK'] : null;
  }

  /** What that head would hold once this amount has gone out. Negative is
   *  the state the server refuses, and the form says so before they try. */
  get remainingAfter(): number | null {
    if (!this.purse) return null;
    return Number((Number(this.purse.available) - Number(this.form?.principal || 0)).toFixed(2));
  }

  get notEnough(): boolean {
    const r = this.remainingAfter;
    return r !== null && r < -0.005;
  }

  // -- Interest / maturity -----------------------------------------------
  showInterest = false;
  showClose = false;
  target: any = null;
  interestAmount: number | null = null;
  interestOn = new Date().toISOString().slice(0, 10);
  closeAmount: number | null = null;
  closeOn = new Date().toISOString().slice(0, 10);
  closeEarly = false;
  intoAccount = 'BANK';

  ngOnInit() {
    const p = this.auth.getUserProfile();
    this.bankId = p?.bankId || '';
    this.branchId = p?.branchId || null;
    if (this.canChooseBranch) this.loadBranches();
    this.load();
  }

  /** Only a bank-level user picks a branch; a branch user has one. */
  get canChooseBranch(): boolean { return !this.branchId; }

  get branchOptions(): SearchSelectOption[] {
    return this.branches.map((b) => ({ value: b.id, label: b.name || b.branchName || b.code }));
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

  /** The branch a row belongs to, for the column. Head office when unset. */
  branchName(row: any): string {
    if (!row?.branchId) return this.translate.instant('INVESTMENTS.HEAD_OFFICE');
    const b = this.branches.find((x) => x.id === row.branchId);
    return b?.name || b?.branchName || '—';
  }

  onBranchChange() { this.load(); }

  /** The purse belongs to a branch, so it changes with the branch. */
  onPlaceBranchChange() { this.loadFunds(); }

  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  private base() { return `/banks/${this.bankId}/investments`; }

  load() {
    if (!this.bankId) return;
    this.loading = true;
    this.cdr.detectChanges();
    const branch = this.canChooseBranch && this.viewBranchId ? `&branchId=${this.viewBranchId}` : '';
    this.http.get<any>(`${this.base()}?status=${this.statusFilter}${branch}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          this.rows = r?.data ?? [];
          this.summary = r?.summary ?? null;
          this.cdr.detectChanges();
        },
        error: (e) => this.toastError(e),
      });
  }

  setStatus(s: string) { this.statusFilter = s; this.load(); }

  get instrumentOptions(): SearchSelectOption[] {
    return this.instruments.map((v) => ({
      value: v,
      label: this.translate.instant('INVESTMENTS.INSTRUMENT.' + v),
    }));
  }

  /** How many days until this one comes back — negative means overdue. */
  daysToMaturity(row: any): number | null {
    if (!row?.maturityDate || row.status !== 'ACTIVE') return null;
    return Math.round((new Date(row.maturityDate).getTime() - Date.now()) / 86400000);
  }

  openPlace() {
    this.form = this.blank();
    // Pre-set to the branch already on screen, so the commonest case needs
    // no second decision.
    if (this.canChooseBranch) this.form.branchId = this.viewBranchId;
    this.formError = '';
    this.loadFunds();
    this.showPlace = true;
    this.cdr.detectChanges();
  }

  get canPlace(): boolean {
    const f = this.form;
    return !this.saving
      && !!f.counterparty?.trim()
      && Number(f.principal) > 0
      && !!f.investedOn
      // Caught here as well as at the API, so the operator is told before
      // they commit rather than after.
      && (!f.maturityDate || f.maturityDate >= f.investedOn)
      // Mirrors the server's own refusal: money that is not there cannot be
      // placed, and an asset head must never be driven negative.
      && !this.notEnough;
  }

  place() {
    this.saving = true;
    this.formError = '';
    this.cdr.detectChanges();
    const f = this.form;
    this.http.post<any>(this.base(), {
      instrumentType: f.instrumentType,
      counterparty: f.counterparty.trim(),
      instrumentReference: f.instrumentReference?.trim() || undefined,
      principal: Number(f.principal),
      interestRate: f.interestRate != null ? Number(f.interestRate) : undefined,
      investedOn: f.investedOn,
      maturityDate: f.maturityDate || undefined,
      fundedFrom: f.fundedFrom,
      notes: f.notes?.trim() || undefined,
      // Omitted entirely for a branch user — the server fills it from their
      // own scope and would reject any other value anyway.
      branchId: this.canChooseBranch ? (f.branchId || undefined) : undefined,
    })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.saving = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          this.msg.add({
            severity: 'success',
            summary: this.translate.instant('INVESTMENTS.PLACED'),
            detail: r?.data?.investmentNumber ?? '',
          });
          this.showPlace = false;
          this.load();
        },
        error: (e) => {
          const m = Array.isArray(e.error?.message) ? e.error.message[0] : e.error?.message;
          this.formError = m || this.translate.instant('INVESTMENTS.SAVE_FAILED');
          this.cdr.detectChanges();
        },
      });
  }

  openInterest(row: any) {
    this.target = row;
    // Pre-filled with what the certificate says it has earned but not paid.
    // The operator still confirms against the advice they received — this is
    // to save arithmetic, not to replace the counterparty's own figure.
    const awaited = Number(row?.earnings?.awaited ?? 0);
    this.interestAmount = awaited > 0 ? awaited : null;
    this.interestOn = new Date().toISOString().slice(0, 10);
    this.intoAccount = 'BANK';
    this.formError = '';
    this.showInterest = true;
    this.cdr.detectChanges();
  }

  recordInterest() {
    if (!(Number(this.interestAmount) > 0)) return;
    this.saving = true;
    this.cdr.detectChanges();
    this.http.post<any>(`${this.base()}/${this.target.id}/interest`, {
      amount: Number(this.interestAmount),
      receivedOn: this.interestOn,
      receivedInto: this.intoAccount,
    })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.saving = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.msg.add({ severity: 'success', summary: this.translate.instant('INVESTMENTS.INTEREST_RECORDED') });
          this.showInterest = false;
          this.load();
        },
        error: (e) => this.toastError(e),
      });
  }

  // -- Row action menu ----------------------------------------------------
  /**
   * The row whose menu is open, and where to draw it.
   *
   * Positioned with `fixed` from the button's own rectangle rather than
   * absolutely inside the row: the table lives in an overflow-x-auto
   * container, which would clip a panel anchored within it.
   */
  menuFor: any = null;
  menuTop = 0;
  menuLeft = 0;

  /** Whether there is anything to put behind the kebab for this user. */
  get hasRowMenu(): boolean {
    return this.auth.hasPermission('investments', 'update')
      || this.auth.hasPermission('investments', 'delete');
  }

  toggleRowMenu(row: any, ev: MouseEvent) {
    ev.stopPropagation();
    if (this.menuFor?.id === row.id) { this.closeRowMenu(); return; }
    const btn = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    const WIDTH = 208;   // w-52
    const HEIGHT = 190;  // enough for the tallest arrangement
    // Right-aligned to the button, and flipped above it when there is no
    // room below — a menu half off the bottom of the window is unusable.
    this.menuLeft = Math.max(8, Math.min(btn.right - WIDTH, window.innerWidth - WIDTH - 8));
    this.menuTop = btn.bottom + HEIGHT > window.innerHeight
      ? Math.max(8, btn.top - HEIGHT)
      : btn.bottom + 6;
    this.menuFor = row;
    this.cdr.detectChanges();
  }

  closeRowMenu() {
    if (!this.menuFor) return;
    this.menuFor = null;
    this.cdr.detectChanges();
  }

  runRowAction(action: 'close' | 'edit' | 'withdraw') {
    const row = this.menuFor;
    this.menuFor = null;
    if (!row) return;
    if (action === 'close') this.openClose(row);
    else if (action === 'edit') this.openEdit(row);
    else this.openWithdraw(row);
  }

  /** A fixed panel does not travel with the page, so it closes instead of
   *  drifting away from the row it belongs to. */
  @HostListener('window:scroll')
  @HostListener('window:resize')
  onViewportChange() { this.closeRowMenu(); }

  @HostListener('document:keydown.escape')
  onEscape() { this.closeRowMenu(); }

  // -- Correcting the record --------------------------------------------
  showEdit = false;
  editForm: any = null;

  openEdit(row: any) {
    this.target = row;
    // Only what the ledger did not post. Principal and the placing date are
    // shown read-only in the modal so it is obvious WHY they cannot move.
    this.editForm = {
      instrumentType: row.instrumentType,
      counterparty: row.counterparty,
      instrumentReference: row.instrumentReference || '',
      interestRate: row.interestRate != null ? Number(row.interestRate) : null,
      maturityDate: row.maturityDate ? String(row.maturityDate).slice(0, 10) : '',
      notes: row.notes || '',
    };
    this.formError = '';
    this.showEdit = true;
    this.cdr.detectChanges();
  }

  get canSaveEdit(): boolean {
    const f = this.editForm;
    return !!f && !this.saving && !!f.counterparty?.trim()
      && (!f.maturityDate || !this.target?.investedOn
          || f.maturityDate >= String(this.target.investedOn).slice(0, 10));
  }

  saveEdit() {
    if (!this.canSaveEdit) return;
    this.saving = true;
    this.formError = '';
    this.cdr.detectChanges();
    const f = this.editForm;
    this.http.patch<any>(`${this.base()}/${this.target.id}`, {
      instrumentType: f.instrumentType,
      counterparty: f.counterparty.trim(),
      instrumentReference: f.instrumentReference?.trim() || '',
      interestRate: f.interestRate != null ? Number(f.interestRate) : undefined,
      maturityDate: f.maturityDate || undefined,
      notes: f.notes?.trim() || '',
    })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.saving = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.msg.add({ severity: 'success', summary: this.translate.instant('INVESTMENTS.UPDATED') });
          this.showEdit = false;
          this.load();
        },
        error: (e) => {
          const m = Array.isArray(e.error?.message) ? e.error.message[0] : e.error?.message;
          this.formError = m || this.translate.instant('INVESTMENTS.SAVE_FAILED');
          this.cdr.detectChanges();
        },
      });
  }

  // -- Withdrawing one recorded in error ---------------------------------
  showWithdraw = false;
  withdrawReason = '';

  openWithdraw(row: any) {
    this.target = row;
    this.withdrawReason = '';
    this.formError = '';
    this.showWithdraw = true;
    this.cdr.detectChanges();
  }

  withdraw() {
    if (!this.withdrawReason.trim()) return;
    this.saving = true;
    this.cdr.detectChanges();
    // A body on DELETE: the reason goes onto the reversing entry, so it is
    // not optional and does not belong in a query string.
    this.http.request<any>('delete', `${this.base()}/${this.target.id}`,
      { body: { reason: this.withdrawReason.trim() } })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.saving = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.msg.add({ severity: 'success', summary: this.translate.instant('INVESTMENTS.WITHDRAWN') });
          this.showWithdraw = false;
          this.load();
        },
        error: (e) => {
          const m = Array.isArray(e.error?.message) ? e.error.message[0] : e.error?.message;
          this.formError = m || this.translate.instant('INVESTMENTS.SAVE_FAILED');
          this.cdr.detectChanges();
        },
      });
  }

  openClose(row: any) {
    this.target = row;
    // Pre-filled with the principal: the commonest case is getting back what
    // was placed plus whatever it earned, and typing the principal again from
    // memory is how a digit gets dropped.
    this.closeAmount = Number(row.principal);
    this.closeOn = new Date().toISOString().slice(0, 10);
    this.closeEarly = !!row.maturityDate && new Date(row.maturityDate).getTime() > Date.now();
    this.intoAccount = 'BANK';
    this.formError = '';
    this.showClose = true;
    this.cdr.detectChanges();
  }

  /** What the society earned on the way out, shown live as they type. */
  get closePremium(): number {
    if (!this.target) return 0;
    return Number((Number(this.closeAmount || 0) - Number(this.target.principal)).toFixed(2));
  }

  closeInvestment() {
    if (!(Number(this.closeAmount) > 0)) return;
    this.saving = true;
    this.cdr.detectChanges();
    this.http.post<any>(`${this.base()}/${this.target.id}/close`, {
      amountReceived: Number(this.closeAmount),
      closedOn: this.closeOn,
      receivedInto: this.intoAccount,
      early: this.closeEarly,
    })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.saving = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.msg.add({ severity: 'success', summary: this.translate.instant('INVESTMENTS.CLOSED') });
          this.showClose = false;
          this.load();
        },
        error: (e) => this.toastError(e),
      });
  }

  private toastError(e: any) {
    const m = Array.isArray(e?.error?.message) ? e.error.message[0] : e?.error?.message;
    this.msg.add({
      severity: 'error',
      summary: this.translate.instant('COMMON.MISC.ERROR'),
      detail: m || this.translate.instant('INVESTMENTS.LOAD_FAILED'),
    });
    this.cdr.detectChanges();
  }
}
