import { Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MessageService } from 'primeng/api';
import { TooltipModule } from 'primeng/tooltip';
import { AuthService } from '../auth/auth.service';
import { GlobalSettingsService } from '../../core/services/global-settings.service';
import { GlCatalogueService } from '../../core/services/gl-catalogue.service';
import { ACCOUNT_TYPE_OPTIONS } from '../../shared/constants/account-type-options.constant';
import { HasPermissionDirective } from '../../shared/directives/has-permission.directive';
import { ButtonComponent } from '../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../shared/components/ui/modal-shell/modal-shell.component';
import { SearchSelectComponent, SearchSelectOption } from '../../shared/components/ui/search-select/search-select.component';
import { ConfirmModalComponent } from '../../shared/components/modals/confirm-modal/confirm-modal.component';
import { LoadingSkeletonComponent } from '../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { AdjustStart, LedgerAdjustmentsComponent, LedgerYear } from './ledger-adjustments/ledger-adjustments.component';
import { downloadFile } from '../../shared/utils/file-download.util';
import { extractErrorMessage } from '../../shared/utils/error.util';
import { environment } from '../../../environments/environment';

/**
 * Today, on the reader's own calendar.
 *
 * toISOString() reports UTC, so anywhere east of Greenwich it names
 * YESTERDAY for the first hours of the working day — in IST, until 05:30.
 * A statement that silently defaults to the wrong day is worse than one
 * that asks.
 */
function localDay(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

type Tab = 'BALANCE_SHEET' | 'PROFIT_LOSS' | 'TRIAL_BALANCE' | 'DAY_BOOK' | 'CASH_BANK' | 'SCHEDULES' | 'CHART' | 'RECONCILIATION' | 'VOUCHERS' | 'ADJUSTMENTS' | 'PERIODS';
type PeriodType = 'DAY' | 'MONTH' | 'YEAR';

/**
 * The society's own books.
 *
 * One screen with tabs rather than six routes, deliberately: in the legacy
 * system every one of these lives under a single "Accounts > Reports" menu,
 * and staff move between them constantly — a balance-sheet line raises a
 * question the day book answers. Splitting them across routes would put a
 * page load between two halves of the same thought.
 *
 * Everything here is read-only except the chart and the voucher form, and the
 * write paths are gated separately (`manageChart`, `postVoucher`) from the
 * read paths (`read`) — a teller may need to see where money sits without
 * being able to restructure the books.
 */
@Component({
  selector: 'app-ledger',
  standalone: true,
  imports: [
    CommonModule, FormsModule, TranslateModule, TooltipModule,
    HasPermissionDirective, ButtonComponent, ModalShellComponent,
    SearchSelectComponent, LoadingSkeletonComponent, ConfirmModalComponent, LedgerAdjustmentsComponent,
  ],
  providers: [MessageService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './ledger.component.html',
})
export class LedgerComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private auth = inject(AuthService);
  private settings = inject(GlobalSettingsService);
  private msg = inject(MessageService);
  private translate = inject(TranslateService);
  private cdr = inject(ChangeDetectorRef);
  private route = inject(ActivatedRoute);
  /** A deep link (?tab=…&head=…&view=…) is applied once, on the first load. */
  private deepLinkUsed = false;
  // Only for resolveName() -- a chart head and a catalogue head resolve
  // their language map by exactly the same rule, so the rule lives once.
  private catalogue = inject(GlCatalogueService);
  private destroy$ = new Subject<void>();

  bankId = '';
  branchId: string | null = null;

  // -- Whose books am I looking at? --------------------------------------
  //
  // Their own software runs one installation per branch and names it in the
  // title bar, so an operator always knows. Here a branch user has no choice
  // to make — the server forces their own branch and ignores anything else —
  // so they get the same statement of fact rather than a control. A bank user
  // does have a choice, and gets a picker.
  branches: any[] = [];
  viewBranchId: string | null = null;
  branchName = '';

  /** True for a bank-level user, who may look at any branch or all of them. */
  get canChooseBranch(): boolean { return !this.branchId; }

  activeTab: Tab = 'BALANCE_SHEET';
  // Every tab is a reading of the books, Closing included: it states whether
  // a period is locked and up to when, which is exactly what someone needs to
  // understand a refused back-dated voucher. The three close buttons inside
  // it are gated on closePeriod separately, so the tab informs everyone and
  // acts only for those who may.
  // Cash & Bank sits beside the Day Book: both are the cash side of the
  // books, and someone closing the drawer moves between the two.
  readonly tabs: Tab[] = ['BALANCE_SHEET', 'PROFIT_LOSS', 'TRIAL_BALANCE', 'DAY_BOOK', 'CASH_BANK', 'SCHEDULES', 'CHART', 'RECONCILIATION', 'VOUCHERS', 'ADJUSTMENTS', 'PERIODS'];

  loading = false;
  /** Null until the status probe answers — the difference between "this bank
   *  keeps no books" and "we have not asked yet" matters for what we show. */
  enabled: boolean | null = null;
  accountCount = 0;
  groupCount = 0;
  /** Money the ledger could not classify. Non-zero is always worth raising. */
  suspense: any = null;

  /** Value date for the point-in-time statements; today by default. */
  asOn = localDay();
  /** Period start for the flow statements. Blank = the financial year to date. */
  fromDate = '';
  dayBookDate = localDay();

  // ── Financial year ───────────────────────────────────────────────────
  //
  // The books' years from the server, newest first. A new year appears on
  // its own on 1 April because the server derives the list from today and
  // the books' opening date. Picking one moves every statement's dates into
  // it; a closed year is read-only everywhere.
  years: LedgerYear[] = [];
  selectedFy = '';
  /** A ?fy= deep link waits here until the years have loaded. */
  private pendingFy: string | null = null;
  pendingAdjustments = 0;

  get selectedYear(): LedgerYear | null {
    return this.years.find((y) => y.code === this.selectedFy) ?? null;
  }

  /** Tabs that read within a year, so the year picker means something there. */
  get showsYear(): boolean {
    return this.years.length > 0 && ['BALANCE_SHEET', 'PROFIT_LOSS', 'TRIAL_BALANCE', 'DAY_BOOK', 'ADJUSTMENTS'].includes(this.activeTab);
  }

  private fyCodeOf(d: string): string {
    const start = Number(this.fyStartOf(d).slice(0, 4));
    return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
  }

  private loadYears() {
    this.http.get<any>(`${this.base()}/financial-years`).pipe(takeUntil(this.destroy$)).subscribe({
      next: (r) => {
        this.years = r?.data ?? [];
        const wanted = this.pendingFy && this.years.some((y) => y.code === this.pendingFy) ? this.pendingFy : null;
        this.pendingFy = null;
        if (wanted && wanted !== this.fyCodeOf(this.asOn)) { this.selectedFy = wanted; this.onYearChange(); return; }
        this.syncYear();
        this.loadPendingAdjustments();
        this.cdr.detectChanges();
      },
      error: () => { this.years = []; },
    });
  }

  /** The tab badge: adjustments of the current year waiting for a decision. */
  private loadPendingAdjustments() {
    const cur = this.years.find((y) => y.isCurrent) ?? this.years[0];
    if (!cur) return;
    const params: Record<string, string> = { financialYear: cur.code, status: 'PENDING', limit: '1' };
    if (this.viewBranchId) params['branchId'] = this.viewBranchId;
    this.http.get<any>(`${this.base()}/adjustments`, { params }).pipe(takeUntil(this.destroy$)).subscribe({
      next: (r) => { this.pendingAdjustments = r?.data?.total ?? 0; this.cdr.detectChanges(); },
      error: () => {},
    });
  }

  /** Keep the picker on the year the dates on screen fall in. */
  private syncYear() {
    if (!this.years.length) return;
    const d = this.activeTab === 'DAY_BOOK' ? this.dayBookDate : this.asOn;
    const code = this.fyCodeOf(d || localDay());
    if (this.years.some((y) => y.code === code)) this.selectedFy = code;
  }

  /** Move every date into the chosen year: its end (or today), from its start. */
  onYearChange() {
    const y = this.selectedYear;
    if (!y) return;
    const today = localDay();
    const end = y.to < today ? y.to : today;
    this.asOn = end;
    this.fromDate = y.from;
    if (this.dayBookDate < y.from || this.dayBookDate > end) this.dayBookDate = end;
    this.compareTo = '';
    this.loadTab();
  }

  onPendingAdjustments(n: number) { this.pendingAdjustments = n; this.cdr.detectChanges(); }

  // ── PDF of the tab on screen ─────────────────────────────────────────
  //
  // Printed through the bank's chosen ledger form (Forms & Reports), with
  // the same dates and branch the screen shows, so the paper matches.
  private readonly printTypes: Partial<Record<Tab, string>> = {
    BALANCE_SHEET: 'LEDGER_BALANCE_SHEET', PROFIT_LOSS: 'LEDGER_PROFIT_LOSS', TRIAL_BALANCE: 'LEDGER_TRIAL_BALANCE',
    DAY_BOOK: 'LEDGER_DAY_BOOK', CASH_BANK: 'LEDGER_CASH_BANK', CHART: 'LEDGER_CHART', ADJUSTMENTS: 'LEDGER_ADJUSTMENTS',
    SCHEDULES: 'LEDGER_SCHEDULES', RECONCILIATION: 'LEDGER_RECONCILIATION', VOUCHERS: 'LEDGER_VOUCHERS', PERIODS: 'LEDGER_PERIODS',
  };
  downloadingPdf = false;
  get printable(): boolean { return !!this.printTypes[this.activeTab]; }

  /** The form a tab prints: a head's own schedule when one head is open on Schedules. */
  private printTypeNow(): string | undefined {
    if (this.activeTab === 'SCHEDULES' && this.scheduleView === 'SCHEDULE' && this.scheduleHeadId) return 'LEDGER_SCHEDULE_HEAD';
    return this.printTypes[this.activeTab];
  }

  // ── Adjust from where the figure is ───────────────────────────────────

  /** Handed to the Adjustments tab to open its form already filled in. */
  adjustStart: AdjustStart | null = null;

  /** A branch manager with the right, in a year that is still open. */
  get canAdjustEntries(): boolean {
    return this.auth.hasPermission('general-ledger', 'adjustEntries') && !!this.auth.getUserProfile()?.branchId;
  }

  /** Whether the year holding this date can still be adjusted. */
  canAdjustOn(date?: string | null): boolean {
    if (!this.canAdjustEntries) return false;
    const y = this.years.find((x) => x.code === this.fyCodeOf(String(date || this.asOn).slice(0, 10)));
    return !!y && !y.closed;
  }

  /**
   * Open the adjustment form from a row: Change or Remove a voucher, or Add
   * a voucher on a head. The form still shows the review step and both
   * confirmations; nothing changes the books until it is approved.
   */
  startAdjustment(action: AdjustStart['action'], opts: { ref?: string; headId?: string; date?: string | null; head?: AdjustStart['head'] }) {
    const date = String(opts.date || this.asOn).slice(0, 10);
    const code = this.fyCodeOf(date);
    const y = this.years.find((x) => x.code === code);
    if (!y || y.closed || !this.canAdjustEntries) return;
    if (code !== this.selectedFy) {
      this.selectedFy = code;
      const today = localDay();
      this.asOn = y.to < today ? y.to : today;
      this.fromDate = y.from;
      this.loadTab();
    }
    // The form opens over the tab being read; the reader stays where they were.
    this.adjustNotice = null;
    this.adjustStart = { action, ref: opts.ref, headId: opts.headId, head: opts.head ? { ...opts.head, asOn: date } : undefined, nonce: Date.now() };
  }

  /** After an adjustment is saved from another tab: its number, and a way to the register. */
  adjustNotice: { number: string; queued: boolean; selfApproved?: boolean } | null = null;

  onAdjustClosed() {
    this.adjustStart = null;
    this.cdr.detectChanges();
  }

  onAdjustSaved(e: { number: string; queued: boolean; selfApproved?: boolean }) {
    this.adjustNotice = e;
    this.cdr.detectChanges();
  }

  openAdjustmentsTab() {
    this.adjustNotice = null;
    this.setTab('ADJUSTMENTS');
  }

  /** A head on a report that an adjustment can be raised on (not a made-up total row). */
  isRealHead(id: unknown): boolean {
    return typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id);
  }

  /**
   * Control heads (deposits, loans, member share) must always equal the
   * member accounts beneath them, so they are corrected on the accounts, not
   * here: Adjust is offered on every other head only.
   */
  private controlHeadIds: Set<string> | null = null;
  private loadingControlHeads = false;
  canAdjustHead(id: unknown): boolean {
    if (!this.isRealHead(id)) return false;
    if (!this.controlHeadIds) { this.loadControlHeads(); return false; }
    return !this.controlHeadIds.has(id as string);
  }
  private loadControlHeads() {
    if (this.loadingControlHeads || !this.canAdjustEntries) return;
    this.loadingControlHeads = true;
    this.http.get<any>(`${this.base()}/accounts`).pipe(takeUntil(this.destroy$)).subscribe({
      next: (r) => {
        this.controlHeadIds = new Set((r?.data ?? []).filter((h: any) => h.kind === 'CONTROL').map((h: any) => h.id));
        this.cdr.detectChanges();
      },
      error: () => { this.loadingControlHeads = false; },
    });
  }

  /** A trial balance row as a head with its balance read the natural way round. */
  tbHead(r: any): AdjustStart['head'] {
    const creditNatured = r.groupType === 'LIABILITY' || r.groupType === 'INCOME';
    const bal = Number(r.balance) || 0; // credit minus debit
    return { name: r.nameEn, balance: creditNatured ? bal : -bal, nature: creditNatured ? 'CREDIT' : 'DEBIT' };
  }

  async downloadPdf() {
    const type = this.printTypeNow();
    if (!type || this.downloadingPdf) return;
    let params = new HttpParams();
    const set = (k: string, v: string | null | undefined) => { if (v) params = params.set(k, v); };
    set('branchId', this.viewBranchId);
    if (this.activeTab === 'DAY_BOOK') set('asOf', this.dayBookDate);
    else if (this.activeTab === 'PROFIT_LOSS') { set('dateFrom', this.fromDate); set('dateTo', this.asOn); }
    else if (this.activeTab === 'TRIAL_BALANCE') { set('asOf', this.asOn); set('dateFrom', this.fromDate); }
    else if (this.activeTab === 'BALANCE_SHEET') set('asOf', this.asOn);
    else if (this.activeTab === 'ADJUSTMENTS') set('financialYear', this.selectedFy);
    else if (this.activeTab === 'VOUCHERS') set('status', this.voucherFilter);
    if (type === 'LEDGER_SCHEDULE_HEAD') set('glAccountId', this.scheduleHeadId);
    const day = this.activeTab === 'DAY_BOOK' ? this.dayBookDate : this.activeTab === 'ADJUSTMENTS' ? this.selectedFy : this.asOn;
    const url = `${environment.apiUrl}/banks/${this.bankId}/documents/ledger/${type}`;
    this.downloadingPdf = true;
    this.cdr.detectChanges();
    try {
      await downloadFile(this.http, url, params, `${type.toLowerCase().replace(/_/g, '-')}-${day}.pdf`);
    } catch (err) {
      this.msg.add({ severity: 'error', summary: this.translate.instant('COMMON.TOAST.DOWNLOAD_FAILED'), detail: extractErrorMessage(err) });
    } finally {
      this.downloadingPdf = false;
      this.cdr.detectChanges();
    }
  }

  balanceSheet: any = null;
  profitLoss: any = null;
  trialBalance: any = null;
  dayBook: any = null;
  chart: any[] = [];
  groups: any[] = [];
  reconciliation: any = null;

  /** Prior-year column on the two statements. Off by default because it
   *  doubles the figures on screen, on when an auditor is reading - their
   *  printed sheet carries the previous year beside the current one, and
   *  they keep separate "2 Years" reports for exactly this. */
  compare = false;

  // -- Closing the books -------------------------------------------------
  periods: any[] = [];
  /** The date the books are locked to, or null. Read from the periods
   *  endpoint so the banner is never guessed from the history rows. */
  lockedUpTo: string | null = null;

  showClose = false;
  closeType: PeriodType = 'YEAR';
  closeToDate = new Date().toISOString().slice(0, 10);
  closeNotes = '';
  closePreview: any = null;
  /** glAccountId -> amount. A map rather than an array so the template can
   *  bind straight to the reserve row without index bookkeeping. */
  appropriations: Record<string, number | null> = {};
  closing = false;
  closeError = '';

  // -- Editing the chart --------------------------------------------------
  /**
   * The society's own chart, editable by the society.
   *
   * Their legacy system lets an operator add a head and decide which product
   * rolls up to it; ours could too, but only through the API - the screen was
   * read-only, so in practice a new product had no way to reach the books and
   * its postings went to Suspense. This is the flexibility that closes that.
   */
  showHead = false;
  headSaving = false;
  headError = '';
  editingHeadId: string | null = null;
  headForm: {
    groupId: string; code: number | null; nameEn: string; nameKn: string;
    kind: string; controlAccountType: string; controlProductId: string; isActive: boolean;
  } = this.blankHead();
  products: any[] = [];

  private blankHead() {
    return {
      groupId: '', code: null as number | null, nameEn: '', nameKn: '',
      kind: 'STANDARD', controlAccountType: '', controlProductId: '', isActive: true,
    };
  }

  // -- Schedules: the evidence behind each balance-sheet line -------------
  /** SUMMARY lists every head; SCHEDULE and DAY_BOOK drill into one. */
  // INSTITUTIONS is the fourth view rather than its own tab: someone comes
  // to Schedules for the evidence behind a balance, and "what is our whole
  // position with this society" is that same question asked of a
  // relationship rather than a head.
  scheduleView: 'SUMMARY' | 'SCHEDULE' | 'DAY_BOOK' | 'INSTITUTIONS' | 'DETAILS' = 'SUMMARY';

  // Ledger Details: one head's own entries over a range, with the running
  // balance their printed report carries. The service has computed this from
  // the beginning; nothing ever called it.
  ledgerDetails: any = null;
  /** Defaults to the financial year to date, which is the range their report
   *  opens on — 1 April to today, matching the society's own books. */
  detailsFrom = (() => {
    const d = new Date();
    const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
    return `${y}-04-01`;
  })();
  scheduleSummary: any = null;
  scheduleDetail: any = null;
  subsidiaryDayBook: any = null;
  scheduleHeadId = '';
  schedulePage = 1;
  get pageSize(): number { return this.settings.getDefaultPageSize(); }
  scheduleSearch = '';
  scheduleIncludeZero = false;
  scheduleDayBookDate = new Date().toISOString().slice(0, 10);

  // -- The approval queue ------------------------------------------------
  voucherRequests: any[] = [];

  // ── Head requests ─────────────────────────────────────────────────────
  //
  // A branch cannot create a head: the chart is the society's, and one
  // branch's new head shows up in every branch. This is the other half of
  // that rule — the branch says what it needs and why, the bank decides and
  // assigns the number.
  headRequests: any[] = [];
  headRequestFilter: 'PENDING' | 'APPROVED' | 'REJECTED' | '' = 'PENDING';
  readonly headRequestFilters: Array<'PENDING' | 'APPROVED' | 'REJECTED' | ''> =
    ['PENDING', 'APPROVED', 'REJECTED', ''];
  showHeadRequestModal = false;
  savingHeadRequest = false;
  headRequestForm: { groupId: string; nameEn: string; nameKn: string; kind: string; controlAccountType: string; reason: string } =
    { groupId: '', nameEn: '', nameKn: '', kind: 'STANDARD', controlAccountType: '', reason: '' };

  // Rejection needs a reason, so it gets its own small dialog rather than a
  // browser prompt — the text goes back to the branch verbatim.
  showHeadRejectModal = false;
  rejectingHeadRequest: any = null;
  headRejectReason = '';
  decidingHeadRequest = false;

  /** Can ask for a head but not make one — the branch case this exists for. */
  get canRequestHead(): boolean {
    return this.auth.hasPermission('general-ledger', 'requestHead');
  }

  get canDecideHeadRequest(): boolean {
    return this.auth.hasPermission('general-ledger', 'manageChart');
  }

  openHeadRequest() {
    this.headRequestForm = {
      groupId: '', nameEn: '', nameKn: '', kind: 'STANDARD',
      controlAccountType: '', reason: '',
    };
    this.showHeadRequestModal = true;
    this.cdr.detectChanges();
  }

  get canSubmitHeadRequest(): boolean {
    const f = this.headRequestForm;
    if (!f.groupId || !f.nameEn.trim() || f.reason.trim().length < 3) return false;
    if (f.kind === 'CONTROL' && !f.controlAccountType.trim()) return false;
    return true;
  }

  submitHeadRequest() {
    if (!this.canSubmitHeadRequest) return;
    this.savingHeadRequest = true;
    this.cdr.detectChanges();
    const f = this.headRequestForm;
    // Sent as a language map, so approving is a straight copy with nothing
    // retyped. Note there is no `code` — the bank assigns that.
    const names: Record<string, string> = { en: f.nameEn.trim() };
    if (f.nameKn.trim()) names['kn'] = f.nameKn.trim();

    this.http.post<any>(`${this.base()}/head-requests`, {
      groupId: f.groupId,
      names,
      kind: f.kind,
      controlAccountType: f.kind === 'CONTROL' ? f.controlAccountType.trim() : undefined,
      reason: f.reason.trim(),
    }).pipe(takeUntil(this.destroy$), finalize(() => { this.savingHeadRequest = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          this.msg.add({
            severity: 'success',
            summary: this.translate.instant('COMMON.SUCCESS'),
            detail: this.translate.instant('LEDGER.HR.RAISED', { number: r?.data?.requestNumber ?? '' }),
          });
          this.showHeadRequestModal = false;
          this.loadHeadRequests();
        },
        error: (e) => this.toastError(e),
      });
  }

  loadHeadRequests() {
    const qs = this.headRequestFilter ? `?status=${this.headRequestFilter}` : '';
    this.http.get<any>(`${this.base()}/head-requests${qs}`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => { this.headRequests = r?.data ?? []; this.cdr.detectChanges(); },
        error: () => { /* the tab still renders its vouchers */ },
      });
  }

  setHeadRequestFilter(f: any) { this.headRequestFilter = f; this.loadHeadRequests(); }

  approveHeadRequest(req: any) {
    this.decidingHeadRequest = true;
    this.cdr.detectChanges();
    // No code sent: the bank's next free number is the right answer almost
    // always, and the server refuses anything inside the platform band.
    this.http.post<any>(`${this.base()}/head-requests/${req.id}/approve`, {})
      .pipe(takeUntil(this.destroy$), finalize(() => { this.decidingHeadRequest = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          this.msg.add({
            severity: 'success',
            summary: this.translate.instant('COMMON.SUCCESS'),
            detail: this.translate.instant('LEDGER.HR.APPROVED', { code: r?.data?.head?.code ?? '' }),
          });
          this.loadHeadRequests();
          this.loadStatus();
        },
        error: (e) => this.toastError(e),
      });
  }

  openHeadReject(req: any) {
    this.rejectingHeadRequest = req;
    this.headRejectReason = '';
    this.showHeadRejectModal = true;
    this.cdr.detectChanges();
  }

  confirmHeadReject() {
    if (!this.rejectingHeadRequest || this.headRejectReason.trim().length < 3) return;
    this.decidingHeadRequest = true;
    this.cdr.detectChanges();
    this.http.post<any>(`${this.base()}/head-requests/${this.rejectingHeadRequest.id}/reject`,
      { reason: this.headRejectReason.trim() })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.decidingHeadRequest = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.msg.add({
            severity: 'success',
            summary: this.translate.instant('COMMON.SUCCESS'),
            detail: this.translate.instant('LEDGER.HR.REJECTED'),
          });
          this.showHeadRejectModal = false;
          this.rejectingHeadRequest = null;
          this.loadHeadRequests();
        },
        error: (e) => this.toastError(e),
      });
  }

  cancelHeadRequest(req: any) {
    this.http.post<any>(`${this.base()}/head-requests/${req.id}/cancel`, {})
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: () => { this.loadHeadRequests(); },
        error: (e) => this.toastError(e),
      });
  }

  pendingVouchers = 0;
  voucherFilter = 'PENDING';
  // DIRECT is not a request status — it lists the hand-entered vouchers that
  // never became requests because the branch keeps no approver. They belong
  // on this screen (it is where someone comes to ask "what was entered by
  // hand and by whom") but they are a different kind of thing, so they get
  // their own filter rather than being folded in with a made-up approver.
  readonly voucherFilters = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'DIRECT', 'ALL'];
  directEntries: any[] = [];
  reverseTarget: any = null;
  reverseReason = '';
  reverseError = '';
  reversing = false;
  /** What happens when THIS user posts a voucher: straight in, or queued. */
  voucherPolicy: any = null;
  decidingVoucher = false;

  showRejectVoucher = false;
  rejectTarget: any = null;
  rejectReason = '';

  showReopen = false;
  reopenTarget: any = null;
  reopenReason = '';
  reopening = false;

  // ── Voucher entry ─────────────────────────────────────────────────────
  showVoucher = false;
  savingVoucher = false;
  voucherError = '';
  /** Typed array rather than an inline literal in the template: an inline
   *  ['RECEIPT',...] widens to string[], which will not assign back to the
   *  union. */
  readonly voucherTypes: Array<'RECEIPT' | 'PAYMENT' | 'JOURNAL' | 'CONTRA'> =
    ['RECEIPT', 'PAYMENT', 'JOURNAL', 'CONTRA'];
  voucherType: 'RECEIPT' | 'PAYMENT' | 'JOURNAL' | 'CONTRA' = 'PAYMENT';
  voucherDate = new Date().toISOString().slice(0, 10);
  voucherNarration = '';
  voucherLines: Array<{ glAccountId: string; debit: number | null; credit: number | null; particular: string }> = [];

  // ── Opening the books ─────────────────────────────────────────────────
  /** Whether the books in view have already been opened, from the status
   *  probe. The server refuses a second opening either way; this is so the
   *  screen says so before someone types the society's cash in by hand. */
  openingPosted: { posted: boolean; entryNumber: string | null; entryDate: string | null } | null = null;
  showOpening = false;
  openingPreview: any = null;
  postingOpening = false;
  /** What the society holds that the app has never seen - cash in the
   *  drawer, balances at other banks, investments, furniture. Without these
   *  the opening entry balances itself against Opening Balance Difference,
   *  which on a real book is most of the asset side. */
  openingManual: Array<{ glAccountId: string; debit: number | null; credit: number | null }> = [];

  ngOnInit() {
    const p = this.auth.getUserProfile();
    this.bankId = p?.bankId || '';
    this.branchId = p?.branchId || null;
    // A branch user's view is fixed to their own branch, matching what the
    // server will do regardless.
    this.viewBranchId = this.branchId;
    this.ensureFromDate(this.activeTab);
    if (this.canChooseBranch) this.loadBranches();
    this.loadStatus();
    // Where this bank's own head numbers start. Fetched once; the chart form
    // uses it to pre-fill and to warn before the server has to.
    if (this.bankId) { this.loadCodePolicy(); this.loadControlTypeUsage(); }
    this.restoreHelpPreference();
  }

  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  private base() { return `/banks/${this.bankId}/ledger`; }

  loadStatus() {
    if (!this.bankId) return;
    this.loading = true;
    this.cdr.detectChanges();
    this.http.get<any>(`${this.base()}/status`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          const d = r?.data ?? {};
          this.enabled = !!d.enabled;
          this.accountCount = d.accountCount ?? 0;
          this.groupCount = d.groupCount ?? 0;
          this.suspense = d.suspense ?? null;
          // The server is the authority on which branch this user is scoped
          // to — the profile carries only an id, and for a branch user the
          // name is what belongs in the heading.
          if (d.branchName) this.branchName = d.branchName;
          this.openingPosted = d.opening ?? null;
          if (this.enabled) {
            // A deep link to one head waits for the chart, so the head picker
            // shows the head's name rather than its id.
            const linkedHead = !this.deepLinkUsed && !!this.route.snapshot.queryParamMap.get('head');
            if (!linkedHead && !this.applyDeepLink()) this.loadTab();
            this.loadYears();
            this.loadVoucherPolicy();
            // The schedule and voucher head pickers both need the chart, and
            // the operator may never open the Chart tab.
            if (!this.chart.length) {
              this.http.get<any>(`${this.base()}/accounts`).pipe(takeUntil(this.destroy$))
                .subscribe({ next: (r) => {
                  this.chart = r?.data ?? [];
                  if (linkedHead && !this.applyDeepLink()) this.loadTab();
                  this.cdr.detectChanges();
                } });
            } else if (linkedHead && !this.applyDeepLink()) {
              this.loadTab();
            }
          }
          this.cdr.detectChanges();
        },
        error: () => { this.enabled = false; this.cdr.detectChanges(); },
      });
  }

  /** Switch to the consolidated view, from the note that explains why the
   *  branch view is smaller. */
  viewWholeBank() {
    this.viewBranchId = null;
    this.onBranchChange();
  }

  /**
   * 1 April of the financial year containing `d` — the same rule the server
   * applies when `from` is omitted. Mirrored here so the box can SHOW the
   * default rather than sitting empty while the server picks one silently.
   */
  private fyStartOf(d: string): string {
    const x = new Date(d);
    const y = x.getMonth() >= 3 ? x.getFullYear() : x.getFullYear() - 1;
    return `${y}-04-01`;
  }

  /** The books' own start, for statements that accumulate from it. */
  get booksOpenedOn(): string | null {
    return this.openingPosted?.entryDate ?? null;
  }

  /** The date the comparative column is drawn at. Empty means "a year
   *  before the date on screen", which the server applies as the default —
   *  their printed sheet is year-on-year. */
  compareTo = '';

  /** Clearing the tick should not leave a stale comparison date behind to
   *  surprise whoever ticks it again. */
  onCompareToggle() {
    if (!this.compare) this.compareTo = '';
    this.loadTab();
  }

  // ── Filters ──────────────────────────────────────────────────────────

  /** Tabs that read a position AS AT a date, rather than for a day or a
   *  range. Named here rather than as a six-way inline negation in the
   *  template, which was unreadable and would go quietly wrong the next
   *  time a tab was added. */
  get showsAsOn(): boolean {
    return ['BALANCE_SHEET', 'PROFIT_LOSS', 'TRIAL_BALANCE'].includes(this.activeTab);
  }

  /** Tabs that read a PERIOD and so carry a start date. */
  get showsFrom(): boolean {
    return this.activeTab === 'PROFIT_LOSS' || this.activeTab === 'TRIAL_BALANCE';
  }

  /** Tabs with enough rows on screen for narrowing them to help. */
  get searchableTab(): boolean {
    // Only the tabs whose rows the box actually filters (see matchesFilter).
    return ['TRIAL_BALANCE', 'DAY_BOOK', 'CHART'].includes(this.activeTab);
  }

  /** Free text applied to what is already rendered — see `matchesFilter`. */
  rowFilter = '';

  onRowFilter() { this.cdr.detectChanges(); }

  /**
   * Does a row survive the current filter?
   *
   * Matches a head's code or its name, case-insensitively, and accepts a row
   * when the filter is empty so callers can use it unconditionally. Code is
   * compared as a string because a reader types "16", not 16.
   */
  matchesFilter(row: { code?: unknown; nameEn?: string | null;
                       ledgerCode?: unknown; ledgerNameEn?: string | null;
                       particular?: string | null; accountNumber?: string | null } | null): boolean {
    const needle = this.rowFilter.trim().toLowerCase();
    if (!needle) return true;
    if (!row) return false;
    return [row.code, row.ledgerCode, row.nameEn, row.ledgerNameEn, row.particular, row.accountNumber]
      .some((v) => v !== null && v !== undefined && String(v).toLowerCase().includes(needle));
  }

  /**
   * Does this tab carry any filter controls at all?
   *
   * Approvals and Closing carry none, and the bar was still rendering above
   * them as an empty white strip.
   */
  get hasFilterBar(): boolean {
    return this.canChooseBranch || this.searchableTab || this.showsAsOn
      || this.activeTab === 'DAY_BOOK' || this.showsYear || this.printable;
  }

  /**
   * Has the reader moved anything OFF its default?
   *
   * The test is per control and per tab, because a date box showing the
   * value it was born with is not a filter — offering to clear it invited
   * the reader to "clear" their way to the same screen. Controls the
   * current tab does not show are ignored: a from-date left over from the
   * Trial Balance must not put a clear button on the Day Book.
   */
  get hasLedgerFilters(): boolean {
    const today = localDay();
    if (this.searchableTab && this.rowFilter.trim()) return true;
    if (this.canChooseBranch && (this.viewBranchId || null) !== (this.branchId || null)) return true;
    if (this.activeTab === 'DAY_BOOK' && this.dayBookDate !== today) return true;
    if (this.showsAsOn && this.asOn !== today) return true;
    if (this.showsFrom && this.fromDate !== this.fyStartOf(this.asOn)) return true;
    if ((this.activeTab === 'BALANCE_SHEET' || this.activeTab === 'PROFIT_LOSS') && this.compare) return true;
    return false;
  }

  /** Back to the defaults — NOT to empty boxes. An empty as-on date is not
   *  a cleared filter, it is a statement with no date. */
  clearLedgerFilters() {
    const today = localDay();
    this.rowFilter = '';
    this.compare = false;
    this.compareTo = '';
    this.asOn = today;
    this.dayBookDate = today;
    this.fromDate = this.showsFrom ? this.fyStartOf(today) : '';
    if (this.canChooseBranch) this.viewBranchId = this.branchId;
    this.loadTab();
  }

  // ── Why is the balance sheet out? ────────────────────────────────────
  /**
   * The badge said a difference existed and left the reader to go looking
   * for it. This asks the server to walk the causes an imbalance can have
   * and reports what it found, in the same scope the sheet is showing.
   */
  showBalanceCheck = false;
  balanceCheck: any = null;
  balanceCheckLoading = false;

  openBalanceCheck() {
    this.showBalanceCheck = true;
    this.balanceCheck = null;
    this.balanceCheckLoading = true;
    this.cdr.detectChanges();
    this.get(`${this.base()}/balance-check?asOn=${this.asOn}${this.branchParam}`,
      (d) => (this.balanceCheck = d),
      () => { this.balanceCheckLoading = false; this.cdr.detectChanges(); });
  }

  /** Earlier financial years whose profit no year-end close has cleared. */
  get openEarlierYears(): any[] {
    return (this.balanceSheet?.earlierYears?.years ?? []).filter((y: any) => !y.closed && Math.abs(y.net) > 0.005);
  }

  /** Closed earlier years still carried on a BRANCH sheet (the close is posted society-wide). */
  get closedEarlierYears(): any[] {
    return (this.balanceSheet?.earlierYears?.years ?? []).filter((y: any) => y.closed && Math.abs(y.net) > 0.005);
  }

  /** A numbered list of steps kept in the translations as an array. */
  /** Earlier-year notice: the close steps are folded away until asked for. */
  showEarlierSteps = false;
  /** Can this user close a year themselves (else they ask the bank admin)? */
  get canClosePeriods(): boolean {
    return this.auth.hasPermission('general-ledger', 'closePeriod');
  }
  /** "FY 2025-26" or "FY 2024-25, FY 2025-26" for the notice. */
  get openEarlierYearLabels(): string {
    return this.openEarlierYears.map((y: any) => 'FY ' + y.label).join(', ');
  }

  stepsFor(key: string): string[] {
    const v = this.translate.instant(key);
    return Array.isArray(v) ? v : [];
  }

  /** That year's Profit & Loss, so staff can check what they are about to close. */
  viewYearPl(y: { from: string; to: string }) {
    this.showBalanceCheck = false;
    this.fromDate = y.from;
    this.asOn = y.to;
    this.setTab('PROFIT_LOSS');
  }

  /** The Closing tab with the year-end close already open for that year. */
  closeEarlierYear(y: { to: string }) {
    this.showBalanceCheck = false;
    this.setTab('PERIODS');
    this.openClose('YEAR');
    if (this.closeToDate !== y.to) { this.closeToDate = y.to; this.loadClosePreview(); }
  }

  /**
   * Open the ledger where a link pointed — e.g. a dashboard figure's
   * "confirm in the ledger": ?tab=SCHEDULES&head=<head id>&view=DAY_BOOK
   * opens that head's schedule; ?tab=CASH_BANK / RECONCILIATION / … opens
   * the tab. Returns true when it loaded something itself.
   */
  private applyDeepLink(): boolean {
    if (this.deepLinkUsed) return false;
    this.deepLinkUsed = true;
    const qp = this.route.snapshot.queryParamMap;
    const tab = qp.get('tab') as Tab | null;
    const valid: Tab[] = ['BALANCE_SHEET', 'PROFIT_LOSS', 'TRIAL_BALANCE', 'DAY_BOOK', 'CASH_BANK', 'SCHEDULES', 'CHART', 'RECONCILIATION', 'VOUCHERS', 'ADJUSTMENTS', 'PERIODS'];
    const fy = qp.get('fy');
    if (fy) this.pendingFy = fy;
    if (!tab || !valid.includes(tab)) return false;
    const head = qp.get('head');
    if (tab === 'SCHEDULES' && head) {
      const v = qp.get('view');
      this.openSchedule(head, v === 'DAY_BOOK' ? 'DAY_BOOK' : v === 'DETAILS' ? 'DETAILS' : 'SCHEDULE');
      return true;
    }
    this.setTab(tab);
    return true;
  }

  setTab(t: Tab) {
    if (t !== this.activeTab) this.resetPerTabOptions();
    this.activeTab = t;
    this.ensureFromDate(t);
    this.loadTab();
  }

  /**
   * Options that belong to one tab's reading of the books, cleared on the
   * way out so the next tab starts from its own default.
   *
   * The row filter matters most: carried across, it silently hides rows on
   * a tab the reader never filtered, and a statement missing rows for no
   * visible reason is worse than an unhelpful one.
   *
   * The branch, the as-on date and the from date are NOT cleared — they are
   * the context being read, not options, and re-entering them on every tab
   * change would be its own annoyance.
   */
  private resetPerTabOptions() {
    this.compare = false;
    this.compareTo = '';
    this.rowFilter = '';
  }

  /**
   * Statements that read a PERIOD start at the financial year, so the box
   * shows that date instead of an empty field the server fills in silently.
   * Left alone once the reader has chosen their own.
   */
  private ensureFromDate(t: Tab) {
    const needsFrom = t === 'PROFIT_LOSS' || t === 'TRIAL_BALANCE';
    if (needsFrom && !this.fromDate) this.fromDate = this.fyStartOf(this.asOn);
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
        error: () => { this.branches = []; },
      });
  }

  get branchOptions(): SearchSelectOption[] {
    return [
      { value: '', label: this.translate.instant('LEDGER.ALL_BRANCHES') },
      ...this.branches.map((b) => ({ value: b.id, label: b.name, sublabel: b.branchCode ?? '' })),
    ];
  }

  onBranchChange() {
    this.chart = [];
    this.loadStatus();
  }

  /** Only sent when the reader has actually chosen a date; otherwise the
   *  server applies its year-back default. */
  private get compareParam(): string {
    return this.compare && this.compareTo ? `&compareTo=${this.compareTo}` : '';
  }

  /** Appended to every report call; the server enforces it either way. */
  private get branchParam(): string {
    return this.viewBranchId ? `&branchId=${this.viewBranchId}` : '';
  }

  /** The branch being looked at, for the heading. */
  get viewingBranchName(): string {
    if (this.branchId) return this.branchName;
    const b = this.branches.find((x) => x.id === this.viewBranchId);
    return b?.name ?? '';
  }

  // ── Cash & Bank ──────────────────────────────────────────────────────
  /**
   * The cash book and the bank book, and the contra voucher that moves money
   * between them — the everyday act the software had no way to record.
   */
  cashBank: any = null;
  showTransfer = false;
  transferSaving = false;
  transferError = '';
  transferForm: any = this.blankTransfer();

  private blankTransfer() {
    return {
      direction: 'DEPOSIT' as 'DEPOSIT' | 'WITHDRAW',
      bankHeadId: '',
      amount: null as number | null,
      entryDate: localDay(),
      reference: '',
      note: '',
    };
  }

  openTransfer(direction: 'DEPOSIT' | 'WITHDRAW') {
    this.transferForm = this.blankTransfer();
    this.transferForm.direction = direction;
    // One bank account is the common case; pre-selecting it removes a
    // decision that has only one answer.
    const banks = this.cashBank?.banks ?? [];
    this.transferForm.bankHeadId = banks.length === 1 ? banks[0].id : '';
    this.transferError = '';
    this.showTransfer = true;
    this.cdr.detectChanges();
  }

  get bankHeadOptions(): SearchSelectOption[] {
    return (this.cashBank?.banks ?? []).map((b: any) => ({
      value: b.id,
      label: b.name,
      sublabel: String(b.code),
    }));
  }

  /** The head the money leaves, and what it holds — the side that can run out. */
  get transferFrom(): any {
    if (!this.cashBank) return null;
    if (this.transferForm.direction === 'DEPOSIT') return this.cashBank.cash;
    return (this.cashBank.banks ?? []).find((b: any) => b.id === this.transferForm.bankHeadId) ?? null;
  }

  get transferRemaining(): number | null {
    const from = this.transferFrom;
    if (!from) return null;
    return Number((Number(from.balance) - Number(this.transferForm.amount || 0)).toFixed(2));
  }

  get transferShort(): boolean {
    const r = this.transferRemaining;
    return r !== null && r < -0.005;
  }

  get canTransfer(): boolean {
    const f = this.transferForm;
    return !this.transferSaving && !!f.bankHeadId && Number(f.amount) > 0
      && !!f.entryDate && !this.transferShort;
  }

  submitTransfer() {
    if (!this.canTransfer) return;
    this.transferSaving = true;
    this.transferError = '';
    this.cdr.detectChanges();
    const f = this.transferForm;
    this.http.post<any>(`${this.base()}/cash-bank/transfer`, {
      direction: f.direction,
      bankHeadId: f.bankHeadId,
      amount: Number(f.amount),
      entryDate: f.entryDate,
      reference: f.reference?.trim() || undefined,
      note: f.note?.trim() || undefined,
      branchId: this.viewBranchId || undefined,
    })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.transferSaving = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.msg.add({
            severity: 'success',
            summary: this.translate.instant(
              f.direction === 'DEPOSIT' ? 'LEDGER.CASH_BANK.DEPOSITED' : 'LEDGER.CASH_BANK.WITHDRAWN'),
          });
          this.showTransfer = false;
          this.loadTab();
        },
        error: (e) => {
          const m = Array.isArray(e.error?.message) ? e.error.message[0] : e.error?.message;
          this.transferError = m || this.translate.instant('COMMON.MISC.ERROR');
          this.cdr.detectChanges();
        },
      });
  }

  /** Anything parked in Suspense, in either direction, needs explaining. */
  get hasSuspense(): boolean {
    return !!this.suspense?.hasHead && Math.abs(Number(this.suspense.balance || 0)) > 0.005;
  }

  /** Each tab fetches only what it shows. A balance sheet is a different
   *  query from a day book, and loading all six up front would make the first
   *  paint wait on five things nobody is looking at. */
  loadTab() {
    if (!this.enabled) return;
    this.syncYear();
    // The register loads itself, inside its own component.
    if (this.activeTab === 'ADJUSTMENTS') { this.loading = false; this.cdr.detectChanges(); return; }
    this.loading = true;
    this.cdr.detectChanges();
    const done = () => { this.loading = false; this.cdr.detectChanges(); };
    const from = this.fromDate ? `&from=${this.fromDate}` : '';

    switch (this.activeTab) {
      case 'BALANCE_SHEET':
        this.get(`${this.base()}/balance-sheet?asOn=${this.asOn}&compare=${this.compare}${this.compareParam}${this.branchParam}`, (d) => (this.balanceSheet = d), done);
        break;
      case 'PROFIT_LOSS':
        this.get(`${this.base()}/profit-and-loss?to=${this.asOn}${from}&compare=${this.compare}${this.compareParam}${this.branchParam}`, (d) => (this.profitLoss = d), done);
        break;
      case 'TRIAL_BALANCE':
        this.get(`${this.base()}/trial-balance?asOn=${this.asOn}${from}${this.branchParam}`, (d) => (this.trialBalance = d), done);
        break;
      case 'DAY_BOOK':
        this.get(`${this.base()}/day-book?date=${this.dayBookDate}${this.branchParam}`, (d) => (this.dayBook = d), done);
        break;
      case 'CHART':
        this.http.get<any>(`${this.base()}/groups`).pipe(takeUntil(this.destroy$)).subscribe({
          next: (g) => { this.groups = g?.data ?? []; this.cdr.detectChanges(); },
        });
        this.get(`${this.base()}/accounts`, (d) => (this.chart = d ?? []), done);
        break;
      case 'CASH_BANK':
        this.get(`${this.base()}/cash-bank${this.branchParam.replace('&', '?')}`,
          (d) => (this.cashBank = d), done);
        break;
      case 'RECONCILIATION':
        this.get(`${this.base()}/reconciliation`, (d) => (this.reconciliation = d), done);
        break;
      case 'SCHEDULES':
        this.loadSchedules(done);
        break;
      case 'VOUCHERS':
        if (this.voucherFilter === 'DIRECT') {
          this.http.get<any>(`${this.base()}/direct-entries?limit=50`)
            .pipe(takeUntil(this.destroy$), finalize(done))
            .subscribe({
              next: (r) => { this.directEntries = r?.data ?? []; this.cdr.detectChanges(); },
              error: (e) => this.toastError(e),
            });
          break;
        }
        this.http.get<any>(`${this.base()}/voucher-requests?status=${this.voucherFilter}`)
          .pipe(takeUntil(this.destroy$), finalize(done))
          .subscribe({
            next: (r) => {
              this.voucherRequests = r?.data ?? [];
              this.pendingVouchers = r?.pendingCount ?? 0;
              this.cdr.detectChanges();
              // The other thing waiting on the same people.
              this.loadHeadRequests();
            },
            error: (e) => this.toastError(e),
          });
        break;
      case 'PERIODS':
        this.http.get<any>(`${this.base()}/periods`)
          .pipe(takeUntil(this.destroy$), finalize(done))
          .subscribe({
            next: (r) => {
              this.periods = r?.data ?? [];
              this.lockedUpTo = r?.lockedUpTo ?? null;
              this.cdr.detectChanges();
            },
            error: (e) => this.toastError(e),
          });
        break;
    }
  }

  private get(url: string, assign: (d: any) => void, done: () => void) {
    this.http.get<any>(url)
      .pipe(takeUntil(this.destroy$), finalize(done))
      .subscribe({
        next: (r) => { assign(r?.data ?? r); this.cdr.detectChanges(); },
        error: (e) => { this.toastError(e); },
      });
  }

  // ── Setting the books up ──────────────────────────────────────────────

  setupChart() {
    this.loading = true;
    this.cdr.detectChanges();
    this.http.post<any>(`${this.base()}/setup`, {})
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          this.msg.add({
            severity: 'success',
            summary: this.translate.instant('LEDGER.SETUP_DONE'),
            detail: this.translate.instant('LEDGER.SETUP_DONE_DETAIL', {
              groups: r?.groupsCreated ?? 0, accounts: r?.accountsCreated ?? 0,
            }),
          });
          this.loadStatus();
        },
        error: (e) => this.toastError(e),
      });
  }

  /** Why the opening preview could not be built. Held rather than toasted:
   *  a structural failure recurs on every attempt, so the reason belongs in
   *  the dialog the operator is looking at, not in a message that fades. */
  openingError: string | null = null;

  openOpeningDialog() {
    this.showOpening = true;
    this.openingPreview = null;
    this.openingError = null;
    this.openingManual = [];
    // The head picker needs the chart, and the operator may never have
    // opened the Chart tab in this session.
    if (!this.chart.length) {
      this.http.get<any>(`${this.base()}/accounts`).pipe(takeUntil(this.destroy$))
        .subscribe({ next: (r) => { this.chart = r?.data ?? []; this.cdr.detectChanges(); } });
    }
    this.cdr.detectChanges();
    this.http.get<any>(`${this.base()}/opening-balances/preview?asOn=${this.asOn}${this.branchParam}`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => { this.openingPreview = r; this.cdr.detectChanges(); },
        error: (e) => {
          // Stays open, stating the reason. Closing the dialog would leave
          // the operator with nothing to read and nothing to act on.
          const m = Array.isArray(e?.error?.message) ? e.error.message[0] : e?.error?.message;
          this.openingError = m || this.translate.instant('LEDGER.LOAD_FAILED');
          this.cdr.detectChanges();
        },
      });
  }

  /** What the opening control should read: an invitation, or a record. */
  get booksAlreadyOpen(): boolean {
    return !!this.openingPosted?.posted;
  }

  postOpening() {
    this.postingOpening = true;
    this.cdr.detectChanges();
    this.http.post<any>(`${this.base()}/opening-balances`, {
      asOn: this.asOn,
      manualLines: this.openingManual
        .filter((l) => l.glAccountId && ((l.debit ?? 0) > 0 || (l.credit ?? 0) > 0))
        .map((l) => ({
          glAccountId: l.glAccountId,
          debit: Number(l.debit) || undefined,
          credit: Number(l.credit) || undefined,
        })),
    })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.postingOpening = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          this.msg.add({ severity: 'success', summary: this.translate.instant('LEDGER.OPENING_POSTED') });
          this.showOpening = false;
          // The control turns from an action into a record straight away,
          // rather than still inviting a second opening until a reload.
          const e = r?.data?.entry;
          this.openingPosted = {
            posted: true,
            entryNumber: e?.entryNumber ?? null,
            entryDate: e?.entryDate ? String(e.entryDate).slice(0, 10) : this.asOn,
          };
          this.loadTab();
        },
        error: (e) => this.toastError(e),
      });
  }

  /**
   * A head's name in the language this person is reading in.
   *
   * `names` is the source of truth and carries every language the head has
   * been given; nameEn is the flat mirror the server groups its reports on.
   * Falling back through the map rather than straight to nameEn means a
   * society that has translated its chart into Hindi but not English still
   * reads correctly.
   */
  glName(row: { names?: Record<string, string>; nameEn?: string } | null | undefined): string {
    return this.catalogue.resolveName(row?.names, row?.nameEn ?? '');
  }

  /**
   * The OTHER name for a head — the one the reader is NOT currently seeing.
   *
   * No longer printed beside the resolved name: the app shows the language
   * you signed in with, and nothing else. It survives as the `title` on a
   * chart entry, so the society's bilingual statutory print can still be
   * cross-checked on hover without every line saying everything twice.
   *
   * Returns '' when there is no different name to offer.
   */
  glAltName(row: { names?: Record<string, string>; nameEn?: string; nameKn?: string | null } | null | undefined): string {
    const shown = this.glName(row);
    const names = row?.names ?? {};
    const alt = names['en'] ?? row?.nameEn ?? '';
    if (alt && alt !== shown) return alt;
    const kn = names['kn'] ?? row?.nameKn ?? '';
    return kn && kn !== shown ? kn : '';
  }

  /** Every language a head is known by, so searching finds it by any of
   *  them -- their index is bilingual and half the counter reads the
   *  Kannada column first. */
  private allNames(row: { names?: Record<string, string>; nameKn?: string | null }): string {
    const fromMap = Object.values(row?.names ?? {}).join(' ');
    return fromMap || (row?.nameKn ?? '');
  }

  // ── Voucher entry ────────────────────────────────────────────────────

  get openingHeadOptions(): SearchSelectOption[] {
    return this.chart
      .filter((a) => a.kind !== 'CONTROL' && a.kind !== 'SUSPENSE' && a.systemKey !== 'OPENING_DIFFERENCE')
      .map((a) => ({
        value: a.id,
        label: `${a.code} · ${this.glName(a)}`,
        sublabel: this.glName(a.group),
        searchText: `${this.allNames(a)} ${a.code}`,
      }));
  }

  addOpeningLine() {
    this.openingManual.push({ glAccountId: '', debit: null, credit: null });
    this.cdr.detectChanges();
  }

  removeOpeningLine(i: number) {
    this.openingManual.splice(i, 1);
    this.cdr.detectChanges();
  }

  onOpeningDebit(l: any) { if (l.debit) l.credit = null; this.cdr.detectChanges(); }
  onOpeningCredit(l: any) { if (l.credit) l.debit = null; this.cdr.detectChanges(); }

  /**
   * The member-record lines, without the server's balancing line.
   *
   * The preview arrives already balanced against Opening Balance Difference.
   * Showing that line in the table alongside a difference note that updates
   * as you type puts two different figures for the same thing on screen - the
   * table said 51,07,728 while the note said 41,07,728. The note is the one
   * that is live, so the table drops the line and states the real, unbalanced
   * position of what we actually know.
   */
  get openingDerivedLines(): any[] {
    return (this.openingPreview?.lines ?? []).filter((l: any) => !this.isDiffLine(l));
  }

  get openingDebitTotal(): number {
    return Number((this.derivedTotals.debit + this.openingManualDebit).toFixed(2));
  }
  get openingCreditTotal(): number {
    return Number((this.derivedTotals.credit + this.openingManualCredit).toFixed(2));
  }

  private get derivedTotals(): { debit: number; credit: number } {
    const rows = this.openingDerivedLines;
    return {
      debit: Number(rows.reduce((t: number, l: any) => t + Number(l.debit || 0), 0).toFixed(2)),
      credit: Number(rows.reduce((t: number, l: any) => t + Number(l.credit || 0), 0).toFixed(2)),
    };
  }

  private isDiffLine(l: any): boolean {
    return String(l.particular || '').startsWith('Unexplained on opening');
  }

  get openingManualDebit(): number {
    return Number(this.openingManual.reduce((t, l) => t + (Number(l.debit) || 0), 0).toFixed(2));
  }
  get openingManualCredit(): number {
    return Number(this.openingManual.reduce((t, l) => t + (Number(l.credit) || 0), 0).toFixed(2));
  }

  /** What will land in Opening Balance Difference if they post as it stands.
   *  Positive means credits still exceed debits - the usual case, because
   *  deposits are known and the cash backing them is not. */
  get openingDifference(): number {
    const d = this.derivedTotals;
    return Number(
      ((d.credit + this.openingManualCredit) - (d.debit + this.openingManualDebit)).toFixed(2),
    );
  }

  get glOptions(): SearchSelectOption[] {
    return this.chart.map((a) => ({
      value: a.id,
      label: `${a.code} · ${this.glName(a)}`,
      sublabel: this.glName(a.group),
      // Every language it is known by finds it, not just the two we ship.
      searchText: `${this.allNames(a)} ${a.code}`,
    }));
  }

  /**
   * One tab, three views of the same evidence.
   *
   * Their legacy system prints these as four separate reports per product
   * (Subsidiary Daybook, Schedule in Kannada, the same Schedule in English,
   * Schedule Summary). The two Schedules differ only in the language of their
   * headings, which this app already switches globally, so they collapse into
   * one - leaving the three views that actually differ.
   */
  loadSchedules(done: () => void) {
    if (this.scheduleView === 'DETAILS') {
      if (!this.scheduleHeadId) { done(); return; }
      this.get(
        `${this.base()}/accounts/${this.scheduleHeadId}/ledger?from=${this.detailsFrom}&to=${this.asOn}${this.branchParam}`,
        (d) => (this.ledgerDetails = d), done,
      );
      return;
    }
    if (this.scheduleView === 'INSTITUTIONS') {
      // Not through get(): that helper unwraps `data` for callers who only
      // want the payload, and this view needs the envelope too — the totals
      // and the as-on date it was computed for.
      this.http.get<any>(`${this.base()}/counterparties/statement?asOn=${this.asOn}`)
        .pipe(takeUntil(this.destroy$), finalize(done))
        .subscribe({
          next: (r) => { this.cpStatement = r; this.cdr.detectChanges(); },
          error: (e) => this.toastError(e),
        });
      return;
    }
    if (this.scheduleView === 'SUMMARY') {
      this.get(`${this.base()}/schedule-summary?x=1${this.branchParam}`, (d) => (this.scheduleSummary = d), done);
      return;
    }
    if (!this.scheduleHeadId) { done(); return; }
    if (this.scheduleView === 'SCHEDULE') {
      const q = [
        `page=${this.schedulePage}`,
        `limit=${this.pageSize}`,
        `includeZero=${this.scheduleIncludeZero}`,
        this.scheduleSearch.trim() ? `search=${encodeURIComponent(this.scheduleSearch.trim())}` : '',
        this.viewBranchId ? `branchId=${this.viewBranchId}` : '',
      ].filter(Boolean).join('&');
      this.get(`${this.base()}/schedule/${this.scheduleHeadId}?${q}`, (d) => (this.scheduleDetail = d), done);
    } else {
      this.get(
        `${this.base()}/subsidiary-day-book/${this.scheduleHeadId}?date=${this.scheduleDayBookDate}${this.branchParam}`,
        (d) => (this.subsidiaryDayBook = d), done,
      );
    }
  }

  /** Drill from a summary row (or a balance-sheet line) into its members. */
  openSchedule(glAccountId: string, view: 'SCHEDULE' | 'DAY_BOOK' | 'DETAILS' = 'SCHEDULE') {
    this.scheduleHeadId = glAccountId;
    this.scheduleView = view;
    this.schedulePage = 1;
    this.scheduleSearch = '';
    this.activeTab = 'SCHEDULES';
    this.loadTab();
  }

  setScheduleView(v: 'SUMMARY' | 'SCHEDULE' | 'DAY_BOOK' | 'INSTITUTIONS' | 'DETAILS') {
    this.scheduleView = v;
    this.schedulePage = 1;
    this.loadTab();
  }

  /** Control heads only — a standard head has no member accounts beneath it. */
  get controlHeadOptions(): SearchSelectOption[] {
    // Control heads, plus whichever head is open — Ledger Details also shows
    // standard heads (Cash in Hand, a bank account) reached from a link, and
    // the picker must name it rather than show its id.
    return this.chart
      .filter((a) => a.kind === 'CONTROL' || a.id === this.scheduleHeadId)
      .map((a) => ({
        value: a.id,
        label: `${a.code} \u00b7 ${this.glName(a)}`,
        sublabel: this.glName(a.group),
        searchText: `${this.allNames(a)} ${a.code}`,
      }));
  }

  /**
   * Take the platform catalogue's wording for the heads this society adopted,
   * in every language it has no name of its own for yet.
   *
   * A pull rather than a push, because a society's books are reachable only
   * from inside the society's own request -- gl_accounts is scoped by RLS to
   * one bank with no platform escape hatch. It is also the better rule: the
   * society decides when its chart gets reworded, and a name they have chosen
   * is never replaced.
   */
  syncingTranslations = false;

  syncTranslations() {
    this.syncingTranslations = true;
    this.cdr.detectChanges();
    this.http.post<any>(`${this.base()}/sync-translations`, {})
      .pipe(takeUntil(this.destroy$), finalize(() => { this.syncingTranslations = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          const updated = Number(r?.data?.updated ?? 0);
          this.msg.add({
            severity: updated ? 'success' : 'info',
            summary: this.translate.instant('COMMON.SUCCESS'),
            detail: updated
              ? this.translate.instant('LEDGER.SYNC_TRANSLATIONS_DONE', { count: updated })
              : this.translate.instant('LEDGER.SYNC_TRANSLATIONS_NONE'),
          });
          if (updated) this.loadTab();
        },
        error: (e) => this.msg.add({
          severity: 'error',
          summary: this.translate.instant('COMMON.ERROR'),
          detail: e?.error?.message ?? this.translate.instant('COMMON.SOMETHING_WENT_WRONG'),
        }),
      });
  }

  /**
   * The "what am I looking at" panel.
   *
   * Which terms each tab explains. Only the ones a reader cannot infer: the
   * Chart tab does not need "Code" spelled out, but Reconciliation very much
   * needs "unmapped", because a type with no control head is the one thing on
   * that screen that passes silently while being unchecked.
   */
  readonly helpFields: Record<string, string[]> = {
    BALANCE_SHEET: ['LIABILITIES', 'ASSETS', 'NET_PROFIT', 'AS_ON', 'IN_BALANCE'],
    PROFIT_LOSS: ['INCOME', 'EXPENDITURE', 'NET_PROFIT', 'YEAR'],
    TRIAL_BALANCE: ['DEBIT_CREDIT', 'TOTALS', 'VS_BALANCE_SHEET'],
    DAY_BOOK: ['RECEIPT', 'PAYMENT', 'CONTRA', 'CASH_PANEL', 'LF_ACNO'],
    CASH_BANK: ['CASH', 'BANK', 'DEPOSIT', 'WITHDRAW', 'REFERENCE'],
    SCHEDULES: ['SUMMARY', 'SCHEDULE', 'DETAILS', 'SUB_DAY_BOOK', 'INSTITUTIONS', 'NATURAL_SIDE'],
    CHART: ['CODE', 'HEADING', 'KIND', 'BANDS'],
    RECONCILIATION: ['LEDGER_BALANCE', 'MEMBER_BALANCE', 'DIFFERENCE', 'UNMAPPED'],
    VOUCHERS: ['VOUCHER', 'HEAD_REQUEST', 'WAITING_ON'],
    PERIODS: ['CLOSING', 'LOCK', 'YEAR_END', 'REOPEN'],
  };

  showHelp = false;

  toggleHelp() {
    this.showHelp = !this.showHelp;
    // Remembered per browser: somebody learning the ledger wants it open on
    // every tab, not re-opened nine times.
    try { localStorage.setItem('ledger_help_open', this.showHelp ? '1' : '0'); } catch { /* private window */ }
    this.cdr.detectChanges();
  }

  private restoreHelpPreference() {
    try { this.showHelp = localStorage.getItem('ledger_help_open') === '1'; } catch { this.showHelp = false; }
  }

  onScheduleHeadChange() { this.schedulePage = 1; this.loadTab(); }

  get schedulePages(): number {
    const t = Number(this.scheduleDetail?.total ?? 0);
    return Math.max(1, Math.ceil(t / this.pageSize));
  }

  goSchedulePage(p: number) {
    if (p < 1 || p > this.schedulePages) return;
    this.schedulePage = p;
    this.loadTab();
  }

  // -- Chart editing -----------------------------------------------------

  get groupOptions(): SearchSelectOption[] {
    return this.groups.map((g) => ({
      value: g.id,
      label: `${g.code} \u00b7 ${this.glName(g)}`,
      sublabel: g.type,
      searchText: `${this.allNames(g)} ${g.code}`,
    }));
  }

  readonly headKinds = [
    { value: 'STANDARD', key: 'STANDARD' },
    { value: 'CONTROL', key: 'CONTROL' },
    { value: 'CASH', key: 'CASH' },
  ];

  /**
   * What this society actually runs, from its own products and accounts.
   * Loaded once; until it arrives the picker still offers the full enum, so
   * the form is never blocked on a request.
   */
  controlTypeUsage: Array<{ accountType: string; products: number; accounts: number; inUse: boolean }> = [];

  loadControlTypeUsage() {
    this.http.get<any>(`${this.base()}/control-account-types`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => { this.controlTypeUsage = r?.data ?? []; this.cdr.detectChanges(); },
        error: () => { /* the full enum is a perfectly good fallback */ },
      });
  }

  /**
   * The types a control head can point at, this society's own first.
   *
   * A control head exists so its balance can be checked against the member
   * accounts beneath it. Wiring one to a type the society does not offer
   * produces a head that reconciles to nothing forever — which is exactly
   * what happened here: 25 control heads for 8 product types.
   *
   * The rest are still listed, below a divider, because a society about to
   * launch a scheme has to create the head before the first account exists.
   * Hiding them would trade one broken case for another.
   */
  get accountTypeOptions(): SearchSelectOption[] {
    const usage = new Map(this.controlTypeUsage.map((u) => [u.accountType, u]));
    const label = (o: { value: string; label: string }) => this.translate.instant(o.label);

    const describe = (o: { value: string; label: string; category: string }): SearchSelectOption => {
      const u = usage.get(o.value);
      const bits: string[] = [];
      if (u?.products) bits.push(this.translate.instant('LEDGER.HEAD.N_PRODUCTS', { count: u.products }));
      if (u?.accounts) bits.push(this.translate.instant('LEDGER.HEAD.N_ACCOUNTS', { count: u.accounts }));
      return {
        value: o.value,
        label: label(o),
        sublabel: bits.length ? bits.join(' · ') : o.category,
        searchText: `${o.value} ${o.category}`,
      };
    };

    if (!this.controlTypeUsage.length) return ACCOUNT_TYPE_OPTIONS.map(describe);

    const mine = ACCOUNT_TYPE_OPTIONS.filter((o) => usage.get(o.value)?.inUse);
    const rest = ACCOUNT_TYPE_OPTIONS.filter((o) => !usage.get(o.value)?.inUse);
    return [
      ...mine.map(describe),
      // A non-selectable divider, so the second list reads as "available but
      // not yours yet" rather than as more of the same.
      ...(rest.length && mine.length
        ? [{ value: '__heading_other__', label: this.translate.instant('LEDGER.HEAD.OTHER_TYPES'), heading: true }]
        : []),
      ...rest.map(describe),
    ];
  }

  /** True when the chosen type has nothing in this society to reconcile
   *  against — worth saying out loud on the form, not after the fact. */
  get controlTypeUnused(): boolean {
    const t = this.headForm.controlAccountType;
    if (!t || !this.controlTypeUsage.length) return false;
    return !this.controlTypeUsage.find((u) => u.accountType === t)?.inUse;
  }

  /**
   * Narrowed to the chosen account type — a Savings head should not offer a
   * loan product, which is the sort of mismapping that lands in Suspense.
   *
   * Retired products are left out for the same reason the account-type picker
   * leads with types the society runs: a head wired to something withdrawn
   * reconciles against nothing. The exception is whatever this head already
   * points at, which stays listed so editing an older head cannot silently
   * drop its own product.
   */
  get productOptions(): SearchSelectOption[] {
    const t = this.headForm.controlAccountType;
    const chosen = this.headForm.controlProductId;
    return this.products
      .filter((p) => !t || !p.accountType || p.accountType === t)
      .filter((p) => p.isActive !== false || p.id === chosen)
      .map((p) => ({
        value: p.id,
        // productName, not name. The entity has no `name` field at all, so
        // this read undefined and the whole list rendered blank.
        label: p.productName ?? p.productCode ?? '',
        // Names are not unique — this bank has four products called "Claude
        // Simple Savings Test" — so the code is what tells them apart.
        sublabel: [p.productCode, p.isActive === false ? this.translate.instant('COMMON.INACTIVE') : '']
          .filter(Boolean).join(' · '),
        searchText: `${p.productCode ?? ''} ${p.accountType ?? ''}`,
      }));
  }

  openHead(row?: any) {
    this.headError = '';
    this.editingHeadId = row?.id ?? null;
    this.headForm = row
      ? {
        groupId: row.groupId ?? '', code: row.code, nameEn: row.nameEn,
        nameKn: row.nameKn ?? '', kind: row.kind ?? 'STANDARD',
        controlAccountType: row.controlAccountType ?? '',
        controlProductId: row.controlProductId ?? '', isActive: row.isActive !== false,
      }
      : this.blankHead();
    if (!this.groups.length) {
      this.http.get<any>(`${this.base()}/groups`).pipe(takeUntil(this.destroy$))
        .subscribe({ next: (r) => { this.groups = r?.data ?? []; this.cdr.detectChanges(); } });
    }
    if (!this.products.length) {
      this.http.get<any>('/account-products').pipe(takeUntil(this.destroy$))
        .subscribe({
          next: (r) => { this.products = r?.data ?? r ?? []; this.cdr.detectChanges(); },
          error: () => { this.products = []; },
        });
    }
    this.showHead = true;
    this.cdr.detectChanges();
  }

  /** Changing the type invalidates a product chosen under the previous one. */
  onHeadTypeChange() { this.headForm.controlProductId = ''; this.cdr.detectChanges(); }

  // -- Head numbering ----------------------------------------------------
  //
  // The society's chart is banded: liabilities 1-29, assets 30-79, income
  // 80-89, expenditure 90-98, with 99 reserved for Suspense. The bands are
  // not an accounting standard and the software does not depend on them - a
  // head's GROUP is what decides where it prints. They matter because the
  // number is read by people: a deposit numbered 45 would sit in the middle
  // of the asset range and read as an asset to anyone who knows the scheme.
  //
  // So the form suggests rather than enforces, and says what it is doing.

  /** The band for whichever group is currently chosen, or null. */
  get selectedBand(): { from: number; to: number } | null {
    const g = this.groups.find((x) => x.id === this.headForm.groupId);
    return g?.codeBand ?? null;
  }

  /** The head already using the typed code, if any. */
  get codeClash(): any | null {
    const c = Number(this.headForm.code);
    if (!c) return null;
    return this.chart.find((a) => a.code === c && a.id !== this.editingHeadId) ?? null;
  }

  /** True when the typed code sits outside its group's band. */
  get codeOutOfBand(): boolean {
    const b = this.selectedBand;
    const c = Number(this.headForm.code);
    if (!b || !c) return false;
    // A bank's own head is ABOVE the reserved band by rule, and every group
    // band sits inside it — so this warning would fire on every head a bank
    // ever creates, right after the form suggested that very number. The
    // bands describe the platform's shipped chart; they say nothing about
    // the bank's own numbering space.
    if (c > this.reservedMax) return false;
    // A full band has nowhere left to be in-band, so warning about it would
    // fire on every head added to that section and mean nothing.
    if (this.bandFull) return false;
    return c < b.from || c > b.to;
  }

  /** Lowest unused number in the band, or null when the band is full. */
  /**
   * Where this bank's own numbering starts, and the next number free in it.
   * Filled from the server so the screen and the rule can never disagree;
   * until it arrives, ownCodeFloor() falls back to 0 and the suggester
   * behaves exactly as it did before.
   */
  reservedMax = 0;
  nextOwnCode: number | null = null;

  loadCodePolicy() {
    this.http.get<{ data: { nextCode: number; reservedMax: number } }>(
      `/banks/${this.bankId}/ledger/accounts/next-code`,
    ).subscribe({
      next: (r) => {
        this.reservedMax = Number(r?.data?.reservedMax ?? 0);
        this.nextOwnCode = Number(r?.data?.nextCode ?? 0) || null;
        this.cdr.detectChanges();
      },
      // Never blocks the chart from rendering: without it the form simply
      // stops pre-filling a number, and the server still enforces the rule.
      error: () => { /* the rule is the server's, not the form's */ },
    });
  }

  /** The first number this bank may give a head of its own. */
  private ownCodeFloor(): number {
    return this.reservedMax + 1;
  }

  private nextFreeCode(band: { from: number; to: number }): number | null {
    const used = new Set(this.chart.map((a) => Number(a.code)));
    // Never below the floor: every one of the society's own reading-bands
    // sits inside the platform's reserved range, so walking a band from its
    // start would offer a number the server is bound to refuse.
    const from = Math.max(band.from, this.ownCodeFloor());
    const to = Math.max(band.to, from);
    for (let c = from; c <= to; c++) {
      if (!used.has(c)) return c;
    }
    return null;
  }

  /**
   * The society's bands are narrow and some are already full — income runs
   * 80-89 and all ten are taken. When that happens the honest thing is to say
   * so and offer the next free number ANYWHERE, rather than quietly hand out
   * one that belongs to another part of the books.
   */
  private nextFreeAnywhere(): number {
    const used = new Set(this.chart.map((a) => Number(a.code)));
    const from = this.ownCodeFloor();
    for (let c = from; c < 100000; c++) {
      if (!used.has(c)) return c;
    }
    return from;
  }

  /** A number the server will refuse outright, as opposed to one that merely
   *  reads oddly. Shown as an error rather than the band's amber warning. */
  get codeInPlatformBand(): boolean {
    const c = Number(this.headForm.code);
    return !!c && c <= this.reservedMax;
  }

  /** True when there is no room left in the chosen group's band. */
  get bandFull(): boolean {
    const b = this.selectedBand;
    return !!b && this.nextFreeCode(b) === null;
  }

  /**
   * Picking a group fills in a number, but only for a NEW head and only if
   * the operator has not typed one. An existing head's code never moves.
   */
  onHeadGroupChange() {
    if (!this.editingHeadId && this.selectedBand && !this.headForm.code) {
      this.headForm.code = this.nextFreeCode(this.selectedBand) ?? this.nextFreeAnywhere();
    }
    this.cdr.detectChanges();
  }

  /** Offered when the typed code clashes or strays out of its band. */
  suggestCode() {
    if (!this.selectedBand) return;
    this.headForm.code = this.nextFreeCode(this.selectedBand) ?? this.nextFreeAnywhere();
    this.cdr.detectChanges();
  }

  onHeadKindChange() {
    if (this.headForm.kind !== 'CONTROL') {
      this.headForm.controlAccountType = '';
      this.headForm.controlProductId = '';
    }
    this.cdr.detectChanges();
  }

  get canSaveHead(): boolean {
    const f = this.headForm;
    if (this.headSaving) return false;
    if (!f.groupId || !f.nameEn?.trim() || !f.code || f.code < 1) return false;
    // The API refuses a duplicate with a 409 either way; catching it here
    // means the operator finds out while typing rather than after saving.
    if (this.codeClash) return false;
    // A control head that controls nothing is the exact shape that silently
    // fails to reconcile, so it is refused here rather than discovered later.
    if (f.kind === 'CONTROL' && !f.controlAccountType) return false;
    return true;
  }

  saveHead() {
    this.headSaving = true;
    this.headError = '';
    this.cdr.detectChanges();
    const f = this.headForm;
    const body: any = {
      nameEn: f.nameEn.trim(),
      nameKn: f.nameKn?.trim() || undefined,
      kind: f.kind,
      controlAccountType: f.kind === 'CONTROL' ? f.controlAccountType : undefined,
      controlProductId: f.kind === 'CONTROL' && f.controlProductId ? f.controlProductId : undefined,
    };
    const req = this.editingHeadId
      ? this.http.patch<any>(`${this.base()}/accounts/${this.editingHeadId}`, { ...body, groupId: f.groupId, isActive: f.isActive })
      : this.http.post<any>(`${this.base()}/accounts`, { ...body, groupId: f.groupId, code: Number(f.code) });

    req.pipe(takeUntil(this.destroy$), finalize(() => { this.headSaving = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.msg.add({
            severity: 'success',
            summary: this.translate.instant(this.editingHeadId ? 'LEDGER.HEAD.UPDATED' : 'LEDGER.HEAD.CREATED'),
            detail: f.nameEn.trim(),
          });
          this.showHead = false;
          this.chart = [];
          this.loadTab();
          this.loadStatus();
        },
        error: (e) => {
          const m = Array.isArray(e.error?.message) ? e.error.message[0] : e.error?.message;
          this.headError = m || this.translate.instant('LEDGER.HEAD.SAVE_FAILED');
          this.cdr.detectChanges();
        },
      });
  }

  /**
   * Ask before removing a head from the chart.
   *
   * The trash icon is revealed on hover in a dense three-column grid, so the
   * click is easy to make by accident. The server refuses a system head or
   * one with postings, which means nothing carrying history can be lost —
   * but an unused head still disappears, and an unused head is often simply
   * a new one or a dormant one. Worth a question.
   */
  showDeleteHeadModal = false;
  deletingHeadRow: any = null;
  deletingHeadNow = false;

  deleteHead(row: any) {
    this.deletingHeadRow = row;
    this.showDeleteHeadModal = true;
    this.cdr.detectChanges();
  }

  confirmDeleteHead() {
    const row = this.deletingHeadRow;
    if (!row) return;
    this.deletingHeadNow = true;
    this.cdr.detectChanges();
    this.http.delete<any>(`${this.base()}/accounts/${row.id}`)
      .pipe(takeUntil(this.destroy$),
        finalize(() => { this.deletingHeadNow = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.msg.add({ severity: 'success', summary: this.translate.instant('LEDGER.HEAD.DELETED') });
          this.showDeleteHeadModal = false;
          this.deletingHeadRow = null;
          this.chart = [];
          this.loadTab();
        },
        // The API refuses to delete a system head or one that has been posted
        // to, and says why. That message is the useful thing to show — and the
        // dialog stays open behind it, so the reason is read next to the head
        // it is about.
        error: (e) => this.toastError(e),
      });
  }

  /** From the reconciliation warning straight into creating the missing head. */
  createHeadForType(accountType: string) {
    this.openHead();
    this.headForm.kind = 'CONTROL';
    this.headForm.controlAccountType = accountType;
    this.cdr.detectChanges();
  }

  loadVoucherPolicy() {
    this.http.get<any>(`${this.base()}/voucher-policy`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => { this.voucherPolicy = r?.data ?? null; this.cdr.detectChanges(); },
        // A teller without postVoucher gets a 403 here and simply never sees
        // the notice - not an error worth a toast.
        error: () => { this.voucherPolicy = null; },
      });
  }

  /** Refreshed after every decision so the tab badge cannot go stale. */
  private refreshPendingCount() {
    this.http.get<any>(`${this.base()}/voucher-requests?status=PENDING`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => { this.pendingVouchers = r?.pendingCount ?? 0; this.cdr.detectChanges(); },
        error: () => {},
      });
  }

  setVoucherFilter(f: string) { this.voucherFilter = f; this.loadTab(); }

  // ── Importing a chart ──────────────────────────────────────────────────
  showImport = false;
  importText = '';
  importRenameExisting = false;
  importReport: any = null;
  importing = false;
  importError = '';

  /**
   * Parse whatever was pasted. Tab- or comma-separated, one head per line:
   *   code, English name, Kannada name, side
   * Kannada may be blank. The side is matched loosely because someone
   * pasting from a spreadsheet writes "Asset" as often as "ASSET".
   */
  private parseImport(): { rows: any[]; bad: string[] } {
    const rows: any[] = [];
    const bad: string[] = [];
    const SIDES: Record<string, string> = {
      LIABILITY: 'LIABILITY', LIABILITIES: 'LIABILITY', L: 'LIABILITY',
      ASSET: 'ASSET', ASSETS: 'ASSET', A: 'ASSET',
      INCOME: 'INCOME', I: 'INCOME',
      EXPENDITURE: 'EXPENDITURE', EXPENSE: 'EXPENDITURE', EXPENSES: 'EXPENDITURE', E: 'EXPENDITURE',
    };
    this.importText.split(/\r?\n/).forEach((raw, i) => {
      const line = raw.trim();
      if (!line) return;
      const parts = line.split(/\t|,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((p) => p.trim().replace(/^"|"$/g, ''));
      const code = Number(parts[0]);
      const nameEn = parts[1];
      const side = SIDES[String(parts[3] ?? '').toUpperCase()];
      if (!Number.isFinite(code) || code < 1 || !nameEn || !side) {
        bad.push(`Line ${i + 1}: ${line.slice(0, 60)}`);
        return;
      }
      rows.push({ code, nameEn, nameKn: parts[2] || undefined, groupType: side });
    });
    return { rows, bad };
  }

  // ── Position by institution ────────────────────────────────────────────
  cpStatement: any = null;

  loadCounterpartyStatement() {
    this.http.get<any>(`${this.base()}/counterparties/statement?asOn=${this.asOn}`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => { this.cpStatement = r; this.cdr.detectChanges(); },
        error: (e) => this.toastError(e),
      });
  }

  openImport() {
    this.showImport = true;
    this.importText = '';
    this.importReport = null;
    this.importError = '';
    this.importRenameExisting = false;
    this.cdr.detectChanges();
  }

  /** Ask what would happen. Nothing is written. */
  previewImport() {
    const { rows, bad } = this.parseImport();
    if (bad.length) {
      this.importError = this.translate.instant('LEDGER.IMPORT.UNREADABLE', { lines: bad.slice(0, 3).join(' · ') });
      this.importReport = null;
      this.cdr.detectChanges();
      return;
    }
    if (!rows.length) {
      this.importError = this.translate.instant('LEDGER.IMPORT.NOTHING');
      this.cdr.detectChanges();
      return;
    }
    this.importError = '';
    this.importing = true;
    this.cdr.detectChanges();
    this.http.post<any>(`${this.base()}/chart/import`, { rows, renameExisting: this.importRenameExisting })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.importing = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => { this.importReport = r; this.cdr.detectChanges(); },
        error: (e) => { this.importError = e.error?.message || 'Could not read that list.'; this.cdr.detectChanges(); },
      });
  }

  /** Write it, having shown what it would do. */
  confirmImport() {
    const { rows } = this.parseImport();
    this.importing = true;
    this.cdr.detectChanges();
    this.http.post<any>(`${this.base()}/chart/import`,
      { rows, dryRun: false, renameExisting: this.importRenameExisting })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.importing = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          this.msg.add({
            severity: 'success',
            summary: this.translate.instant('LEDGER.IMPORT.DONE'),
            detail: this.translate.instant('LEDGER.IMPORT.DONE_DETAIL', {
              created: r?.summary?.create ?? 0, skipped: r?.summary?.skipped ?? 0,
            }),
            life: 7000,
          });
          this.showImport = false;
          this.loadTab();
        },
        error: (e) => { this.importError = e.error?.message || 'The import failed.'; this.cdr.detectChanges(); },
      });
  }

  get importVerdicts(): any[] {
    return this.importReport?.report ?? [];
  }

  // ── Institutions ───────────────────────────────────────────────────────
  showCounterparties = false;
  counterparties: any[] = [];
  counterpartyRoles: any[] = [];
  cpLoading = false;
  cpForm: any = { name: '', shortName: '', type: 'SOCIETY', balanceKind: 'S.B', place: '' };
  cpSaving = false;
  cpError = '';
  cpRolesWanted: string[] = ['BALANCE', 'DEPOSIT', 'SHARE', 'INTEREST'];

  openCounterparties() {
    this.showCounterparties = true;
    this.cpError = '';
    this.loadCounterparties();
    if (!this.counterpartyRoles.length) {
      this.http.get<any>(`${this.base()}/counterparties/roles`).pipe(takeUntil(this.destroy$))
        .subscribe({ next: (r) => { this.counterpartyRoles = r?.data ?? []; this.cdr.detectChanges(); } });
    }
  }

  loadCounterparties() {
    this.cpLoading = true;
    this.cdr.detectChanges();
    this.http.get<any>(`${this.base()}/counterparties`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.cpLoading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => { this.counterparties = r?.data ?? []; this.cdr.detectChanges(); },
        error: (e) => this.toastError(e),
      });
  }

  toggleCpRole(role: string) {
    const i = this.cpRolesWanted.indexOf(role);
    if (i >= 0) this.cpRolesWanted.splice(i, 1);
    else this.cpRolesWanted.push(role);
    this.cdr.detectChanges();
  }

  /** Record the institution and open the heads chosen, in one go — which is
   *  the whole point: one action instead of five. */
  saveCounterparty() {
    const name = (this.cpForm.name || '').trim();
    if (!name) {
      this.cpError = this.translate.instant('LEDGER.CP.NAME_REQUIRED');
      this.cdr.detectChanges();
      return;
    }
    this.cpSaving = true;
    this.cpError = '';
    this.cdr.detectChanges();
    this.http.post<any>(`${this.base()}/counterparties`, {
      name,
      shortName: (this.cpForm.shortName || '').trim() || undefined,
      type: this.cpForm.type,
      balanceKind: this.cpForm.balanceKind,
      place: (this.cpForm.place || '').trim() || undefined,
    })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => {
          const id = r?.data?.id;
          const roles = [...this.cpRolesWanted];
          if (!id || !roles.length) {
            this.cpSaving = false;
            this.cpForm = { name: '', shortName: '', type: 'SOCIETY', balanceKind: 'S.B', place: '' };
            this.loadCounterparties();
            this.loadTab();
            return;
          }
          this.http.post<any>(`${this.base()}/counterparties/${id}/heads`, { roles })
            .pipe(takeUntil(this.destroy$), finalize(() => { this.cpSaving = false; this.cdr.detectChanges(); }))
            .subscribe({
              next: (h) => {
                this.msg.add({
                  severity: 'success',
                  summary: this.translate.instant('LEDGER.CP.RECORDED'),
                  detail: this.translate.instant('LEDGER.CP.HEADS_OPENED', {
                    count: h?.data?.opened?.length ?? 0, name,
                  }),
                  life: 7000,
                });
                this.cpForm = { name: '', shortName: '', type: 'SOCIETY', balanceKind: 'S.B', place: '' };
                this.loadCounterparties();
                this.loadTab();
              },
              error: (e) => { this.cpError = e.error?.message || 'The heads could not be opened.'; this.cdr.detectChanges(); },
            });
        },
        error: (e) => {
          this.cpSaving = false;
          this.cpError = e.error?.message || 'That institution could not be recorded.';
          this.cdr.detectChanges();
        },
      });
  }

  /** Open a role that was not chosen when the institution was recorded. */
  openCpRole(cp: any, role: string) {
    this.http.post<any>(`${this.base()}/counterparties/${cp.id}/heads`, { roles: [role] })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: () => { this.loadCounterparties(); this.loadTab(); },
        error: (e) => this.toastError(e),
      });
  }

  // ── Adopting a head that already exists ────────────────────────────────
  // An imported chart already holds these heads, and they carry postings —
  // re-creating them would orphan every entry that cites them, so the master
  // has to be able to adopt rather than replace.
  adoptFor: any = null;
  adoptHeadId = '';
  adoptRole = '';
  adoptError = '';
  adopting = false;

  openAdopt(cp: any) {
    this.adoptFor = cp;
    // Only one head left to choose → choose it.
    const heads = this.adoptableHeads;
    this.adoptHeadId = heads.length === 1 ? heads[0].id : '';
    this.adoptRole = this.cpMissingRoles(cp)[0]?.role ?? '';
    this.adoptError = '';
    this.cdr.detectChanges();
  }

  /** Heads not already attributed to some institution. */
  get adoptableHeads(): any[] {
    const taken = new Set<string>();
    this.counterparties.forEach((c) => (c.heads ?? []).forEach((h: any) => taken.add(h.id)));
    return this.chart.filter((h: any) => !taken.has(h.id) && !h.isSystem);
  }

  confirmAdopt() {
    if (!this.adoptHeadId || !this.adoptRole) {
      this.adoptError = this.translate.instant('LEDGER.CP.ADOPT_PICK');
      this.cdr.detectChanges();
      return;
    }
    this.adopting = true;
    this.adoptError = '';
    this.cdr.detectChanges();
    this.http.post<any>(`${this.base()}/counterparties/${this.adoptFor.id}/attach`,
      { links: [{ glAccountId: this.adoptHeadId, role: this.adoptRole }] })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.adopting = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          const refused = r?.data?.refused?.[0];
          if (refused) {
            this.adoptError = refused.reason;
            this.cdr.detectChanges();
            return;
          }
          this.adoptFor = null;
          this.loadCounterparties();
          this.loadTab();
        },
        error: (e) => {
          this.adoptError = e.error?.message || 'That head could not be attached.';
          this.cdr.detectChanges();
        },
      });
  }

  cpMissingRoles(cp: any): any[] {
    const open = new Set(cp.openRoles ?? []);
    return this.counterpartyRoles.filter((r) => !open.has(r.role));
  }

  // ── Reconciliation ─────────────────────────────────────────────────────
  /** Show only the heads that disagree. Off by default: the full list is the
   *  proof that everything else ties, which is most of the report's value. */
  reconOnlyBreaks = false;

  /** The heads that do not tie, worst first — a ₹6,000 gap matters more than
   *  a ₹1 one, and the banner has room for a few names, not for all of them. */
  get reconBreaks(): any[] {
    return (this.reconciliation?.rows ?? [])
      .filter((r: any) => Math.abs(Number(r.difference) || 0) >= 0.005)
      .sort((a: any, b: any) => Math.abs(Number(b.difference)) - Math.abs(Number(a.difference)));
  }

  get reconRows(): any[] {
    const rows = this.reconciliation?.rows ?? [];
    return this.reconOnlyBreaks ? this.reconBreaks : rows;
  }

  toggleReconOnlyBreaks() {
    this.reconOnlyBreaks = !this.reconOnlyBreaks;
    this.cdr.detectChanges();
  }

  /**
   * Go to the evidence. A break is a disagreement between a head's balance
   * and the member accounts under it, so the schedule — which lists exactly
   * those accounts — is the screen that answers "which one".
   */
  openBreak(row: any) {
    if (!row?.glAccountId) return;
    this.openSchedule(row.glAccountId, 'SCHEDULE');
  }

  /**
   * CR or DR, as their report prints it. A bare figure on a liability head
   * does not say whether the society owes it or is owed it, and that is the
   * first thing anyone reading a statement needs to know.
   */
  drCr(value: number): string {
    // The server says which side this head runs on; a positive balance sits
    // there and a negative one on the other. Assuming CR printed the
    // society's own cash as a debit.
    const natural = this.ledgerDetails?.naturalSide === 'DR' ? 'DR' : 'CR';
    const opposite = natural === 'DR' ? 'CR' : 'DR';
    return Number(value) < 0 ? opposite : natural;
  }

  /** Whether this viewer may write the reversal of a posted entry. */
  get canReverse(): boolean {
    return this.auth.hasPermission('general-ledger', 'reverseEntry');
  }

  openReverse(e: any) {
    this.reverseTarget = e;
    this.reverseReason = '';
    this.reverseError = '';
    this.cdr.detectChanges();
  }

  /**
   * Reversing writes the opposite entry and marks the original reversed. It
   * never edits or deletes what was posted — the books keep both, which is
   * what makes the correction auditable rather than a quiet fix.
   */
  confirmReverse() {
    const reason = this.reverseReason.trim();
    if (reason.length < 5) {
      this.reverseError = this.translate.instant('LEDGER.REVERSE.REASON_REQUIRED');
      this.cdr.detectChanges();
      return;
    }
    this.reversing = true;
    this.cdr.detectChanges();
    this.http.post<any>(`${this.base()}/entries/${this.reverseTarget.id}/reverse`, { reason })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.reversing = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          this.msg.add({
            severity: 'success',
            summary: this.translate.instant('LEDGER.REVERSE.DONE'),
            detail: this.translate.instant('LEDGER.REVERSE.DONE_DETAIL', {
              number: r?.data?.entryNumber ?? '',
            }),
            life: 7000,
          });
          this.reverseTarget = null;
          this.loadTab();
        },
        error: (e) => {
          const m = Array.isArray(e.error?.message) ? e.error.message[0] : e.error?.message;
          this.reverseError = m || this.translate.instant('LEDGER.REVERSE.FAILED');
          this.cdr.detectChanges();
        },
      });
  }

  approveVoucherRequest(row: any) {
    this.decidingVoucher = true;
    this.cdr.detectChanges();
    this.http.post<any>(`${this.base()}/voucher-requests/${row.id}/approve`, {})
      .pipe(takeUntil(this.destroy$), finalize(() => { this.decidingVoucher = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          this.msg.add({
            severity: 'success',
            summary: this.translate.instant('LEDGER.VR.APPROVED'),
            detail: r?.entry?.entryNumber ?? '',
          });
          this.loadTab();
          this.refreshPendingCount();
        },
        error: (e) => this.toastError(e),
      });
  }

  openRejectVoucher(row: any) {
    this.rejectTarget = row;
    this.rejectReason = '';
    this.showRejectVoucher = true;
    this.cdr.detectChanges();
  }

  submitRejectVoucher() {
    if (!this.rejectReason.trim() || !this.rejectTarget) return;
    this.decidingVoucher = true;
    this.cdr.detectChanges();
    this.http.post<any>(`${this.base()}/voucher-requests/${this.rejectTarget.id}/reject`, {
      reason: this.rejectReason.trim(),
    })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.decidingVoucher = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.msg.add({ severity: 'warn', summary: this.translate.instant('LEDGER.VR.REJECTED') });
          this.showRejectVoucher = false;
          this.loadTab();
          this.refreshPendingCount();
        },
        error: (e) => this.toastError(e),
      });
  }

  cancelVoucherRequest(row: any) {
    this.http.post<any>(`${this.base()}/voucher-requests/${row.id}/cancel`, {})
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: () => {
          this.msg.add({ severity: 'info', summary: this.translate.instant('LEDGER.VR.CANCELLED') });
          this.loadTab();
          this.refreshPendingCount();
        },
        error: (e) => this.toastError(e),
      });
  }

  /** Only the person who raised it may withdraw it. */
  isMine(row: any): boolean {
    return row?.createdBy === this.auth.getUserProfile()?.id;
  }

  openVoucher() {
    this.voucherType = 'PAYMENT';
    this.voucherDate = new Date().toISOString().slice(0, 10);
    this.voucherNarration = '';
    // Two lines to start with, because one line cannot balance against
    // anything and an empty form gives the operator nothing to aim at.
    this.voucherLines = [
      { glAccountId: '', debit: null, credit: null, particular: '' },
      { glAccountId: '', debit: null, credit: null, particular: '' },
    ];
    this.voucherError = '';
    if (!this.chart.length) {
      this.http.get<any>(`${this.base()}/accounts`).pipe(takeUntil(this.destroy$))
        .subscribe({ next: (r) => { this.chart = r?.data ?? []; this.cdr.detectChanges(); } });
    }
    this.showVoucher = true;
    this.cdr.detectChanges();
  }

  addVoucherLine() {
    this.voucherLines.push({ glAccountId: '', debit: null, credit: null, particular: '' });
    this.cdr.detectChanges();
  }

  removeVoucherLine(i: number) {
    if (this.voucherLines.length <= 2) return;
    this.voucherLines.splice(i, 1);
    this.cdr.detectChanges();
  }

  /** A line is one side or the other. Typing in one clears the other rather
   *  than letting a line claim to be both, which the server refuses anyway. */
  onDebitChange(line: any) { if (line.debit) line.credit = null; this.cdr.detectChanges(); }
  onCreditChange(line: any) { if (line.credit) line.debit = null; this.cdr.detectChanges(); }

  get voucherDebitTotal(): number {
    return Number(this.voucherLines.reduce((s, l) => s + (Number(l.debit) || 0), 0).toFixed(2));
  }
  get voucherCreditTotal(): number {
    return Number(this.voucherLines.reduce((s, l) => s + (Number(l.credit) || 0), 0).toFixed(2));
  }
  get voucherBalanced(): boolean {
    return this.voucherDebitTotal > 0 && Math.abs(this.voucherDebitTotal - this.voucherCreditTotal) < 0.005;
  }
  get voucherDifference(): number {
    return Number((this.voucherDebitTotal - this.voucherCreditTotal).toFixed(2));
  }
  get canPostVoucher(): boolean {
    const filled = this.voucherLines.filter((l) => l.glAccountId && ((l.debit ?? 0) > 0 || (l.credit ?? 0) > 0));
    return filled.length >= 2 && this.voucherBalanced && !this.savingVoucher;
  }

  postVoucher() {
    this.savingVoucher = true;
    this.voucherError = '';
    this.cdr.detectChanges();
    this.http.post<any>(`${this.base()}/vouchers`, {
      branchId: this.branchId ?? undefined,
      entryDate: this.voucherDate,
      voucherType: this.voucherType,
      narration: this.voucherNarration?.trim() || undefined,
      lines: this.voucherLines
        .filter((l) => l.glAccountId && ((l.debit ?? 0) > 0 || (l.credit ?? 0) > 0))
        .map((l) => ({
          glAccountId: l.glAccountId,
          debit: Number(l.debit) || undefined,
          credit: Number(l.credit) || undefined,
          particular: l.particular?.trim() || undefined,
        })),
    })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.savingVoucher = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          // Queued and posted are different outcomes and the operator has to
          // be told which one they got - a cheerful "Posted" on a voucher
          // that is actually sitting in a queue is a lie they would act on.
          const queued = !!r?.queued;
          // Name where it landed, not just what it is called. A bare
          // "JV-2026-000023" assumes the reader already knows a JV number
          // means the books — and someone who has just been sent to a queue
          // by the OTHER outcome has every reason to go looking there.
          this.msg.add({
            severity: queued ? 'info' : 'success',
            summary: this.translate.instant(queued ? 'LEDGER.VR.QUEUED' : 'LEDGER.VOUCHER_POSTED'),
            detail: queued
              ? this.translate.instant('LEDGER.VR.QUEUED_DETAIL', { number: r?.data?.requestNumber ?? '' })
              : this.translate.instant('LEDGER.VOUCHER_POSTED_DETAIL', { number: r?.data?.entryNumber ?? '' }),
            life: 7000,
          });
          this.showVoucher = false;
          if (queued) { this.pendingVouchers = (this.pendingVouchers || 0) + 1; }
          this.loadTab();
        },
        error: (e) => {
          const m = Array.isArray(e.error?.message) ? e.error.message[0] : e.error?.message;
          this.voucherError = m || this.translate.instant('LEDGER.VOUCHER_FAILED');
          this.cdr.detectChanges();
        },
      });
  }

  // -- Closing the books ------------------------------------------------

  /**
   * Day and month closes are a single confirmation; a year close is not.
   *
   * Closing a year computes the surplus and asks where it goes, so it opens
   * the same dialog in a different mode rather than a second screen - it is
   * one decision made once a year, and splitting it would hide the number
   * being appropriated from the act of appropriating it.
   */
  openClose(type: PeriodType) {
    this.closeType = type;
    this.closeNotes = '';
    this.closeError = '';
    this.appropriations = {};
    this.closePreview = null;
    const today = new Date().toISOString().slice(0, 10);
    this.closeToDate =
      type === 'DAY' ? today
      : type === 'MONTH' ? this.lastDayOfMonth(today)
      : this.priorFyEnd(today);
    this.showClose = true;
    this.cdr.detectChanges();
    if (type === 'YEAR') this.loadClosePreview();
  }

  /** Re-run when the operator moves the year-end date - the surplus on offer
   *  belongs to the year they picked, not the one we guessed. */
  loadClosePreview() {
    if (this.closeType !== 'YEAR' || !this.closeToDate) return;
    this.closePreview = null;
    this.cdr.detectChanges();
    this.http.get<any>(`${this.base()}/periods/year-end-preview?asOn=${this.closeToDate}`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => { this.closePreview = r?.data ?? null; this.cdr.detectChanges(); },
        error: (e) => { this.toastError(e); this.cdr.detectChanges(); },
      });
  }

  private lastDayOfMonth(d: string): string {
    const x = new Date(d);
    const end = new Date(x.getFullYear(), x.getMonth() + 1, 0);
    return `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`;
  }

  /** Their financial year ends 31 March. Default a year close to the year
   *  that has *ended*, not the one running - nobody closes a live year. */
  private priorFyEnd(d: string): string {
    const x = new Date(d);
    const y = x.getMonth() >= 3 ? x.getFullYear() : x.getFullYear() - 1;
    return `${y}-03-31`;
  }

  get appropriatedTotal(): number {
    return Number(
      Object.values(this.appropriations).reduce((s: number, v) => s + (Number(v) || 0), 0).toFixed(2),
    );
  }

  /** What stays in Retained Surplus. Shown live so nobody has to work out
   *  what the reserves did not take. */
  get unappropriated(): number {
    const net = Number(this.closePreview?.netProfit ?? 0);
    return Number((net - this.appropriatedTotal).toFixed(2));
  }

  /** Convenience for the percentage buttons on each reserve row. */
  setAppropriationPct(glAccountId: string, pct: number) {
    const net = Number(this.closePreview?.netProfit ?? 0);
    if (net <= 0) return;
    this.appropriations[glAccountId] = Number(((net * pct) / 100).toFixed(2));
    this.cdr.detectChanges();
  }

  get canClose(): boolean {
    if (this.closing || !this.closeToDate) return false;
    if (this.closeType !== 'YEAR') return true;
    if (!this.closePreview) return false;
    // Over-appropriating is refused by the server too; catching it here means
    // the operator sees it while they are still typing.
    return this.appropriatedTotal <= Number(this.closePreview.netProfit ?? 0) + 0.005;
  }

  submitClose() {
    this.closing = true;
    this.closeError = '';
    this.cdr.detectChanges();
    const appropriations = Object.entries(this.appropriations)
      .filter(([, v]) => Number(v) > 0)
      .map(([glAccountId, amount]) => ({ glAccountId, amount: Number(amount) }));

    this.http.post<any>(`${this.base()}/periods/close`, {
      periodType: this.closeType,
      toDate: this.closeToDate,
      appropriations: this.closeType === 'YEAR' ? appropriations : undefined,
      notes: this.closeNotes?.trim() || undefined,
    })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.closing = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.msg.add({
            severity: 'success',
            summary: this.translate.instant('LEDGER.PERIOD.CLOSED'),
            detail: this.closeToDate,
          });
          this.showClose = false;
          this.loadTab();
        },
        error: (e) => {
          const m = Array.isArray(e.error?.message) ? e.error.message[0] : e.error?.message;
          this.closeError = m || this.translate.instant('LEDGER.PERIOD.CLOSE_FAILED');
          this.cdr.detectChanges();
        },
      });
  }

  openReopen(row: any) {
    this.reopenTarget = row;
    this.reopenReason = '';
    this.showReopen = true;
    this.cdr.detectChanges();
  }

  submitReopen() {
    if (!this.reopenReason.trim() || !this.reopenTarget) return;
    this.reopening = true;
    this.cdr.detectChanges();
    this.http.post<any>(`${this.base()}/periods/${this.reopenTarget.id}/reopen`, {
      reason: this.reopenReason.trim(),
    })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.reopening = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          this.msg.add({
            severity: 'warn',
            summary: this.translate.instant('LEDGER.PERIOD.REOPENED'),
            // The closing entry is still standing. Saying so is the whole
            // point - reopening without dealing with it leaves last year's
            // surplus appropriated twice if the year is closed again blind.
            detail: r?.appropriationEntryId
              ? this.translate.instant('LEDGER.PERIOD.REOPEN_ENTRY_NOTE')
              : '',
            life: 8000,
          });
          this.showReopen = false;
          this.loadTab();
        },
        error: (e) => { this.toastError(e); },
      });
  }

  // -- Prior-year lookups for the comparative column --------------------
  /** Matched on group code, not array position: a group with no movement
   *  last year is simply absent from that year's statement. */
  prevGroupTotal(list: any[] | undefined, code: number): number | null {
    const g = (list ?? []).find((x) => x.code === code);
    return g ? Number(g.total) : null;
  }
  prevAccountBalance(list: any[] | undefined, code: number, glAccountId: string): number | null {
    const g = (list ?? []).find((x) => x.code === code);
    const a = (g?.accounts ?? []).find((x: any) => x.glAccountId === glAccountId);
    return a ? Number(a.balance) : null;
  }

  // ── helpers ──────────────────────────────────────────────────────────

  groupsOfType(type: string) { return this.groups.filter((g) => g.type === type); }
  accountsOfGroup(groupId: string) { return this.chart.filter((a) => a.groupId === groupId); }

  /** Their statements are laid out by group type, in this order. */
  readonly groupTypes = ['LIABILITY', 'ASSET', 'INCOME', 'EXPENDITURE'];

  /** Whether this viewer could pass anyone's voucher at all. Used only to
   *  explain an empty action row — the server decides who actually may. */
  get canApproveVouchers(): boolean {
    return this.auth.hasPermission('general-ledger', 'approveVoucher');
  }

  /** The people a pending voucher is waiting on, read as a sentence. Long
   *  lists are trimmed — the point is who to ask, not a full roster. */
  waitingNames(v: any): string {
    const names = (v?.waitingOn ?? []).map((u: any) => u.name).filter(Boolean);
    if (names.length <= 3) return names.join(', ');
    return `${names.slice(0, 3).join(', ')} +${names.length - 3}`;
  }

  private toastError(e: any) {
    const m = Array.isArray(e?.error?.message) ? e.error.message[0] : e?.error?.message;
    this.msg.add({
      severity: 'error',
      summary: this.translate.instant('COMMON.MISC.ERROR'),
      detail: m || this.translate.instant('LEDGER.LOAD_FAILED'),
    });
    this.cdr.detectChanges();
  }
}
