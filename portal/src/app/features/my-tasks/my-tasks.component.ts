import {
  Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Subject, forkJoin, of } from 'rxjs';
import { takeUntil, finalize, debounceTime, distinctUntilChanged, catchError } from 'rxjs/operators';
import { MessageService } from 'primeng/api';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { AuthService } from '../auth/auth.service';
import { RealtimeService } from '../../core/services/realtime.service';
import { HasPermissionDirective } from '../../shared/directives/has-permission.directive';
import { InfiniteScrollDirective } from '../../shared/directives/infinite-scroll.directive';
import { LoadingSkeletonComponent } from '../../shared/components/ui/loading-skeleton/loading-skeleton.component';
import { MyTasksStateService } from './my-tasks-state.service';
import { accountTypeLabel } from '../../shared/constants/account-type-options.constant';
import { getLoanTenureUnit } from '../../shared/utils/format.util';
import { LoanDisburseModalComponent } from '../../shared/components/modals/loan-disburse-modal/loan-disburse-modal.component';
import { RecordCountComponent } from '../../shared/components/ui/record-count/record-count.component';
import { GlobalSettingsService } from '../../core/services/global-settings.service';
import { MasterDataService } from '../../shared/services/master-data.service';
import { ButtonComponent } from '../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../shared/components/ui/modal-shell/modal-shell.component';
import { ConfirmModalComponent } from '../../shared/components/modals/confirm-modal/confirm-modal.component';

type TaskType = 'LOAN' | 'CUSTOMER' | 'VOUCHER' | 'HEAD_REQUEST' | 'ADJUSTMENT';
type UnifiedTab = 'PENDING' | 'DONE' | 'REJECTED';

// Each task type has its own status vocabulary — map the one unified tab the
// user sees onto whatever that source actually calls it.
const LOAN_STATUS: Record<UnifiedTab, string> = { PENDING: 'PENDING', DONE: 'APPROVED', REJECTED: 'REJECTED' };
const KYC_STATUS: Record<UnifiedTab, string> = { PENDING: 'PENDING', DONE: 'VERIFIED', REJECTED: 'REJECTED' };
// A voucher is APPROVED rather than VERIFIED, and its "done" is the same word
// the ledger's own queue uses.
const VOUCHER_STATUS: Record<UnifiedTab, string> = { PENDING: 'PENDING', DONE: 'APPROVED', REJECTED: 'REJECTED' };

interface FeedState { offset: number; hasMore: boolean; }

/**
 * One unified inbox for everything awaiting the user's review — loan
 * approvals and customer KYC together, Outlook/Gmail-style: a compact
 * subject-line list on the left (the subject itself says what kind of task
 * it is), a reading pane on the right that fills in on click, a single
 * search box, and infinite scroll. Two independently-paginated backend
 * sources (loans, KYC) are merged and re-sorted client-side into one feed —
 * each "page" pulls the next slice from whichever source(s) still have more.
 */
@Component({
  selector: 'app-my-tasks',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, HasPermissionDirective, InfiniteScrollDirective, LoadingSkeletonComponent, LoanDisburseModalComponent, RecordCountComponent, ButtonComponent, ModalShellComponent, ConfirmModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './my-tasks.component.html',
})
export class MyTasksComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  private messageService = inject(MessageService);
  private authService = inject(AuthService);
  private realtimeService = inject(RealtimeService);
  private translate = inject(TranslateService);
  private router = inject(Router);
  private viewState = inject(MyTasksStateService);
  private globalSettings = inject(GlobalSettingsService);
  private masterDataSvc = inject(MasterDataService);
  private destroy$ = new Subject<void>();
  private searchSubject = new Subject<string>();

  public canSeeLoans = false;
  public canSeeKyc = false;
  public canSeeVouchers = false;
  /** A branch asking the bank for a ledger head — decided by the same
   *  permission that gates creating one directly. */
  public canSeeHeadRequests = false;
  public headRequestTotal = 0;
  /** Ledger adjustments (add/change/remove a voucher) waiting on this
   *  approver — the same list the ledger's Adjustments tab shows them. */
  public canSeeAdjustments = false;
  public adjustmentTotal = 0;
  public viewerIsBranchScoped = false;

  /** Type chips above the list: All, or one kind of request. */
  public typeFilter: TaskType | 'ALL' = 'ALL';
  /** What the list shows (merged, narrowed by the type chip). Kept as a
   *  field, not a getter, so the list is not rebuilt on every check. */
  public shown: any[] = [];
  public readonly taskTypes: TaskType[] = ['LOAN', 'CUSTOMER', 'VOUCHER', 'ADJUSTMENT', 'HEAD_REQUEST'];

  public activeTab: UnifiedTab = 'PENDING';
  public searchInput = '';
  public searchQuery = '';

  public readonly pageSize = this.globalSettings.getDefaultPageSize();
  private loanFeed: FeedState = { offset: 0, hasMore: true };
  private kycFeed: FeedState = { offset: 0, hasMore: true };
  private voucherFeed: FeedState = { offset: 0, hasMore: true };
  private headRequestFeed: FeedState = { offset: 0, hasMore: true };
  private adjustmentFeed: FeedState = { offset: 0, hasMore: true };
  public merged: any[] = [];
  public isLoading = false;
  public get hasMore(): boolean { return this.loanFeed.hasMore || this.kycFeed.hasMore || this.voucherFeed.hasMore || this.headRequestFeed.hasMore || this.adjustmentFeed.hasMore; }

  // Two independently-paginated sources merged into one feed — the combined
  // total is just the sum of each source's own server-reported total (not
  // fetched again here, just remembered from each page's meta.total).
  private loanTotal = 0;
  private kycTotal = 0;
  private voucherTotal = 0;
  public get combinedTotal(): number {
    return this.loanTotal + this.kycTotal + this.voucherTotal + this.headRequestTotal + this.adjustmentTotal;
  }

  /** How many of each kind, for the chips (the server's own totals). */
  public countOf(t: TaskType | 'ALL'): number {
    switch (t) {
      case 'LOAN': return this.loanTotal;
      case 'CUSTOMER': return this.kycTotal;
      case 'VOUCHER': return this.voucherTotal;
      case 'HEAD_REQUEST': return this.headRequestTotal;
      case 'ADJUSTMENT': return this.adjustmentTotal;
      default: return this.combinedTotal;
    }
  }
  public canSeeType(t: TaskType): boolean {
    return t === 'LOAN' ? this.canSeeLoans : t === 'CUSTOMER' ? this.canSeeKyc : t === 'VOUCHER' ? this.canSeeVouchers
      : t === 'HEAD_REQUEST' ? this.canSeeHeadRequests && this.activeTab === 'PENDING'
      : this.canSeeAdjustments && this.activeTab === 'PENDING';
  }
  public setTypeFilter(t: TaskType | 'ALL') {
    this.typeFilter = t;
    this.refreshShown();
    if (this.selected && !this.shown.includes(this.selected)) this.selectItem(this.shown[0] ?? null);
    this.cdr.markForCheck();
  }
  private refreshShown() {
    this.shown = this.typeFilter === 'ALL' ? this.merged : this.merged.filter((i) => i.taskType === this.typeFilter);
  }

  /** Icon and colour per kind of request. */
  public typeIcon(t: TaskType): string {
    return { LOAN: 'pi-wallet', CUSTOMER: 'pi-id-card', VOUCHER: 'pi-file-edit', HEAD_REQUEST: 'pi-sitemap', ADJUSTMENT: 'pi-sliders-h' }[t];
  }
  public typeTone(t: TaskType): string {
    return {
      LOAN: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-200',
      CUSTOMER: 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-200',
      VOUCHER: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-200',
      HEAD_REQUEST: 'bg-teal-100 text-teal-700 dark:bg-teal-900/40 dark:text-teal-200',
      ADJUSTMENT: 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-200',
    }[t];
  }

  /** "3 h", "2 d": how long a pending request has waited. */
  public ageOf(item: any): string {
    const ms = Date.now() - new Date(item.createdAt).getTime();
    const h = Math.floor(ms / 3600000);
    if (h < 1) return this.translate.instant('MY_TASKS.AGE.MINUTES', { n: Math.max(1, Math.floor(ms / 60000)) });
    if (h < 24) return this.translate.instant('MY_TASKS.AGE.HOURS', { n: h });
    return this.translate.instant('MY_TASKS.AGE.DAYS', { n: Math.floor(h / 24) });
  }
  /** Waiting over a day: amber; over three days: red. */
  public ageTone(item: any): string {
    const h = (Date.now() - new Date(item.createdAt).getTime()) / 3600000;
    return h >= 72 ? 'badge-red' : h >= 24 ? 'badge-amber' : 'badge-gray';
  }
  public trackByTask = (_: number, i: any) => i.taskType + ':' + i.id;

  public goToLedger(tab: 'VOUCHERS' | 'ADJUSTMENTS') {
    this.router.navigate(['/ledger'], { queryParams: { tab, from: 'my-tasks' } });
  }

  public isActing = false;
  public selected: any = null;

  // Platform-managed (Master Data > Document Types) — fetched including
  // inactive/retired ones so an older customer's stored code still resolves
  // to a real name instead of falling back to the raw code.
  public documentTypes: any[] = [];
  public docTypeLabel(code: string | null | undefined): string {
    if (!code) return '';
    return this.documentTypes.find(d => d.id === code)?.name ?? code;
  }

  public showDisburseModal = false;
  public disburseLoanId: string | null = null;
  public disburseAlsoApprove = false;

  public rejectTarget: any = null;
  public rejectReason = '';
  public rejectError = '';

  // Opened inline, on top of this same page, instead of navigating away —
  // First name of whoever is reading this inbox — for the "Dear <name>,"
  // greeting in the message body below.
  public viewerName = '';

  ngOnInit() {
    this.canSeeLoans = this.authService.hasPermission('loans', 'read');
    // Approving a voucher is a role permission rather than a profile flag —
    // see VoucherApproverEntity for why there is no isVoucherApprover.
    this.canSeeVouchers = this.authService.hasPermission('general-ledger', 'approveVoucher');
    this.canSeeHeadRequests = this.authService.hasPermission('general-ledger', 'manageChart');
    this.canSeeKyc = this.authService.hasPermission('customers', 'read');
    this.canSeeAdjustments = this.authService.hasPermission('general-ledger', 'approveAdjustment');
    this.viewerIsBranchScoped = !!this.authService.getUserProfile()?.branchId;
    const viewerProfile = this.authService.getUserProfile();
    this.viewerName = viewerProfile?.firstName || viewerProfile?.fullName || this.translate.instant('MY_TASKS.MESSAGE.FALLBACK_NAME');

    // Restore whatever the user had open before navigating away (e.g. to a
    // customer or loan's detail page) — otherwise this component gets
    // recreated from scratch on the way back and resets to defaults.
    this.activeTab = (this.viewState.activeTab as UnifiedTab) ?? 'PENDING';
    this.searchQuery = this.viewState.searchQuery ?? '';
    this.searchInput = this.searchQuery;

    this.masterDataSvc.getDocumentTypes(false).pipe(takeUntil(this.destroy$)).subscribe((docs) => { this.documentTypes = docs; this.cdr.markForCheck(); });

    this.searchSubject.pipe(takeUntil(this.destroy$), debounceTime(400), distinctUntilChanged()).subscribe((q) => {
      this.searchQuery = q;
      this.viewState.searchQuery = q;
      this.fetchTasks(false);
    });

    this.fetchTasks(false);

    // Live: re-fetch whenever a loan or customer/KYC mutation lands anywhere
    // in the app, so a new pending item (or someone else acting on one)
    // shows up here without a manual refresh. Debounced so a burst of
    // several events (e.g. a bulk import) collapses into one re-fetch
    // instead of firing the full list query once per event.
    this.realtimeService.onResource(['loans', 'customers', 'general-ledger', 'ledger'])
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe(() => this.fetchTasks(false));
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  public setTab(tab: UnifiedTab) {
    if (this.activeTab === tab) return;
    this.activeTab = tab;
    this.viewState.activeTab = tab;
    this.selected = null;
    this.viewState.selectedId = null;
    this.fetchTasks(false);
  }

  public onSearch(q: string) { this.searchSubject.next(q); }

  public hasActiveFilters(): boolean {
    return !!this.searchQuery;
  }

  public clearFilters() {
    this.searchInput = '';
    this.searchQuery = '';
    this.viewState.searchQuery = '';
    this.fetchTasks(false);
  }

  // ── Subject-list rendering helpers ──────────────────────────────────────

  public subjectFor(item: any): string {
    // A head request's subject is the NAME asked for: the request number
    // means nothing to whoever is deciding, and the name is the question.
    if (item.taskType === 'HEAD_REQUEST') {
      const name = item.names?.['en'] ?? '';
      return name ? `${item.requestNumber} · ${name}` : item.requestNumber;
    }
    // A voucher's subject is its own number and what it is for — there is no
    // customer behind it, which is the whole point of a hand-entered voucher.
    if (item.taskType === 'VOUCHER') {
      const narration = (item.narration || '').trim();
      return narration ? `${item.requestNumber} · ${narration}` : item.requestNumber;
    }
    if (item.taskType === 'ADJUSTMENT') {
      return `${item.adjustmentNumber} · ${this.translate.instant('MY_TASKS.ADJ_ACTION.' + item.action)}`;
    }
    if (item.taskType === 'LOAN') {
      const name = item.customer ? `${item.customer.firstName} ${item.customer.lastName}` : this.translate.instant('MY_TASKS.UNKNOWN_CUSTOMER');
      return `${name} · ${this.loanTypeLabel(item)}`;
    }
    return `${item.firstName} ${item.lastName}`;
  }

  // Prefer the configured loan product's human name (e.g. "SBI MaxGain Home
  // Loan") over the raw category code the loan was created from — a
  // fallback formats the code itself ("HOME_LOAN" -> "Home Loan") for the
  // rare loan with no linked product.
  public loanTypeLabel(item: any): string {
    return item.product?.productName || accountTypeLabel(item.loanType, this.translate);
  }

  public snippetFor(item: any): string {
    if (item.taskType === 'ADJUSTMENT') {
      const amount = Number(item.totalAmount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      return `₹${amount}${item.createdByName ? ' · ' + this.translate.instant('LEDGER.VR.RAISED_BY') + ' ' + item.createdByName : ''}`;
    }
    if (item.taskType === 'HEAD_REQUEST') return item.reason || '';
    if (item.taskType === 'VOUCHER') {
      const amount = Number(item.totalAmount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const maker = item.maker ? `${item.maker.firstName} ${item.maker.lastName}` : '';
      return `₹${amount}${maker ? ' · ' + this.translate.instant('LEDGER.VR.RAISED_BY') + ' ' + maker : ''}`;
    }
    if (item.taskType === 'LOAN') {
      return `₹${Number(item.loanAmount).toLocaleString('en-IN')} requested${item.notes ? ' — ' + item.notes : ''}`;
    }
    return `CIF ${item.customerNumber} · ${item.phoneNumber || ''}`;
  }

  public statusOf(item: any): string {
    if (item.taskType === 'VOUCHER' || item.taskType === 'HEAD_REQUEST' || item.taskType === 'ADJUSTMENT') return item.status;
    return item.taskType === 'LOAN' ? item.status : item.kycStatus;
  }

  /** Business-friendly status label — reuses the same MY_TASKS.TABS
   * dictionary messageBody() already translates through (PENDING/APPROVED/
   * VERIFIED/REJECTED/DISBURSED), so the subject-list badge, the reading
   * pane badge, and the narrative sentence all agree on one wording. */
  public taskStatusLabel(item: any): string {
    return this.translate.instant('MY_TASKS.TABS.' + this.statusOf(item));
  }

  /** "Loan" / "KYC" — the subject-list type badge, translated instead of
   * hardcoded English. */
  public taskTypeLabel(item: any): string {
    if (item.taskType === 'HEAD_REQUEST') return this.translate.instant('MY_TASKS.TASK_TYPE_HEAD_REQUEST');
    if (item.taskType === 'ADJUSTMENT') return this.translate.instant('MY_TASKS.TASK_TYPE_ADJUSTMENT');
    if (item.taskType === 'VOUCHER') return this.translate.instant('MY_TASKS.TASK_TYPE_VOUCHER');
    return this.translate.instant(item.taskType === 'LOAN' ? 'MY_TASKS.TASK_TYPE_LOAN' : 'MY_TASKS.TASK_TYPE_KYC');
  }

  public avatarInitials(item: any): string {
    // A voucher has no customer — the face on it is whoever raised it.
    if (item.taskType === 'HEAD_REQUEST') {
      return `${item.requester?.firstName?.charAt(0) ?? ''}${item.requester?.lastName?.charAt(0) ?? ''}`;
    }
    if (item.taskType === 'VOUCHER') {
      return `${item.maker?.firstName?.charAt(0) ?? ''}${item.maker?.lastName?.charAt(0) ?? ''}`;
    }
    if (item.taskType === 'ADJUSTMENT') {
      return (item.createdByName || '?').split(/\s+/).slice(0, 2).map((w: string) => w.charAt(0)).join('');
    }
    const first = item.taskType === 'LOAN' ? item.customer?.firstName : item.firstName;
    const last = item.taskType === 'LOAN' ? item.customer?.lastName : item.lastName;
    return `${first?.charAt(0) ?? ''}${last?.charAt(0) ?? ''}`;
  }

  private customerNameOf(item: any): string {
    if (item.taskType === 'ADJUSTMENT') return item.createdByName || '';
    if (item.taskType === 'VOUCHER') {
      return item.maker ? `${item.maker.firstName} ${item.maker.lastName}` : '';
    }
    if (item.taskType === 'LOAN') {
      return item.customer ? `${item.customer.firstName} ${item.customer.lastName}` : this.translate.instant('MY_TASKS.UNKNOWN_CUSTOMER');
    }
    return `${item.firstName} ${item.lastName}`;
  }

  // The narrative sentence in the reading pane — reads like an actual
  // message rather than a caption over a stat grid, and (like every other
  // label in this component) goes through the translate pipe rather than
  // being hardcoded English, so it renders correctly in every locale.
  public messageBody(item: any): string {
    const customer = this.customerNameOf(item);
    if (item.taskType === 'ADJUSTMENT') {
      const amount = Number(item.totalAmount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      return this.translate.instant('MY_TASKS.MESSAGE.ADJUSTMENT_PENDING', {
        maker: customer || this.translate.instant('MY_TASKS.MESSAGE.FALLBACK_NAME'), amount, number: item.adjustmentNumber,
        action: this.translate.instant('MY_TASKS.ADJ_ACTION.' + item.action).toLowerCase(), year: item.financialYear,
      });
    }
    if (item.taskType === 'HEAD_REQUEST') {
      return this.translate.instant('MY_TASKS.MESSAGE.HEAD_REQUEST_PENDING', {
        maker: item.requester ? `${item.requester.firstName} ${item.requester.lastName}` : '', name: item.names?.['en'] ?? '',
      });
    }
    if (item.taskType === 'VOUCHER') {
      const amount = Number(item.totalAmount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const key = item.status === 'PENDING' ? 'MY_TASKS.MESSAGE.VOUCHER_PENDING'
        : item.status === 'REJECTED' ? 'MY_TASKS.MESSAGE.VOUCHER_REJECTED'
        : 'MY_TASKS.MESSAGE.VOUCHER_DONE';
      return this.translate.instant(key, { maker: customer, amount, number: item.requestNumber });
    }
    if (item.taskType === 'LOAN') {
      const amount = Number(item.loanAmount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      if (item.status === 'PENDING') return this.translate.instant('MY_TASKS.MESSAGE.LOAN_PENDING', { customer, amount });
      if (item.status === 'REJECTED') return this.translate.instant('MY_TASKS.MESSAGE.LOAN_REJECTED', { customer, amount });
      return this.translate.instant('MY_TASKS.MESSAGE.LOAN_DONE', { customer, amount, status: this.translate.instant(`MY_TASKS.TABS.${item.status}`) });
    }
    if (item.kycStatus === 'PENDING') return this.translate.instant('MY_TASKS.MESSAGE.KYC_PENDING', { customer });
    if (item.kycStatus === 'REJECTED') return this.translate.instant('MY_TASKS.MESSAGE.KYC_REJECTED', { customer });
    return this.translate.instant('MY_TASKS.MESSAGE.KYC_DONE', { customer });
  }

  /** A DAILY/WEEKLY-accrual loan's tenure is entered and stored in that same
   * unit, not months — see getLoanTenureUnit()'s doc comment. `interestAccrualFrequency`
   * is the loan's own locked frequency once disbursed; a still-pending/
   * approved item has nothing locked yet, so falls back to the live
   * product's frequency. */
  public tenureLabelKey(item: any): string {
    const unit = getLoanTenureUnit(item.interestAccrualFrequency ?? item.product?.interestAccrualFrequency);
    return unit === 'DAYS' ? 'MY_TASKS.TENURE_DAYS' : unit === 'WEEKS' ? 'MY_TASKS.TENURE_WEEKS' : 'MY_TASKS.TENURE_MONTHS';
  }

  /** One line under the message: what the reader is being asked to do. */
  public hintFor(item: any): string {
    if (this.statusOf(item) !== 'PENDING') return '';
    return this.translate.instant('MY_TASKS.HINT.' + item.taskType);
  }

  public selectItem(item: any) {
    this.selected = item;
    this.viewState.selectedId = item?.id ?? null;
    this.viewState.selectedTaskType = item?.taskType ?? null;
    this.cdr.markForCheck();
  }

  // ── Navigation links out of the reading pane ────────────────────────────

  // Real navigation to the same detail pages every other list in the app
  // uses (not a modal) — MyTasksStateService remembers which item was open
  // so it's re-selected when we land back here, and app-back-button's
  // Location.back() naturally returns to this exact page. The `from:
  // 'my-tasks'` query param lets the sidebar keep "My Tasks" highlighted
  // instead of switching to whatever section the detail route lives under.
  public goToCustomer(item: any) {
    const c = item.customer;
    if (!c) return;
    this.navigateToCustomer(c.id, c.bankId, c.branchId);
  }
  public goToCustomerRecord(item: any) {
    this.navigateToCustomer(item.id, item.bankId, item.branchId);
  }
  private navigateToCustomer(customerId: string, bankId?: string, branchId?: string) {
    const commands = this.viewerIsBranchScoped
      ? ['/branch', 'customers', customerId]
      : ['/banks', bankId, 'branches', branchId, 'customers', customerId];
    this.router.navigate(commands, { queryParams: { from: 'my-tasks' } });
  }
  public goToLoan(item: any) {
    this.router.navigate(['/loans', item.id], { queryParams: { from: 'my-tasks' } });
  }

  public emptyStateMessage(): string {
    if (this.activeTab === 'PENDING') return this.translate.instant('MY_TASKS.EMPTY_PENDING');
    const status = this.translate.instant(`MY_TASKS.TABS.${this.activeTab}`).toLowerCase();
    return this.translate.instant('MY_TASKS.EMPTY_STATUS', { status });
  }

  // ── Merged fetch: pull the next slice from whichever source(s) still have more ──

  public fetchTasks(isLoadMore: boolean) {
    if (this.isLoading || (isLoadMore && !this.hasMore)) return;

    if (!isLoadMore) {
      this.loanFeed = { offset: 0, hasMore: this.canSeeLoans };
      this.kycFeed = { offset: 0, hasMore: this.canSeeKyc };
      this.voucherFeed = { offset: 0, hasMore: this.canSeeVouchers };
      this.headRequestFeed = { offset: 0, hasMore: this.canSeeHeadRequests };
      this.adjustmentFeed = { offset: 0, hasMore: this.canSeeAdjustments };
      this.merged = [];
      this.shown = [];
    }

    this.isLoading = true;
    this.cdr.markForCheck();

    const fetchLoans = this.canSeeLoans && this.loanFeed.hasMore
      ? this.http.get<any>('/maker-checker/my-tasks', {
          params: new HttpParams()
            .set('status', LOAN_STATUS[this.activeTab])
            .set('limit', this.pageSize.toString())
            .set('offset', this.loanFeed.offset.toString())
            .set('search', this.searchQuery || ''),
        }).pipe(catchError(() => of({ data: [], meta: { hasMore: false } })))
      : of(null);

    const fetchKyc = this.canSeeKyc && this.kycFeed.hasMore
      ? this.http.get<any>('/customers/my-kyc-tasks', {
          params: new HttpParams()
            .set('status', KYC_STATUS[this.activeTab])
            .set('limit', this.pageSize.toString())
            .set('offset', this.kycFeed.offset.toString())
            .set('search', this.searchQuery || ''),
        }).pipe(catchError(() => of({ data: [], meta: { hasMore: false } })))
      : of(null);

    const bankId = this.authService.getUserProfile()?.bankId;
    const fetchVouchers = this.canSeeVouchers && this.voucherFeed.hasMore && bankId
      ? this.http.get<any>(`/banks/${bankId}/ledger/my-voucher-tasks`, {
          params: new HttpParams()
            .set('status', VOUCHER_STATUS[this.activeTab])
            .set('limit', this.pageSize.toString())
            .set('offset', this.voucherFeed.offset.toString())
            .set('search', this.searchQuery || ''),
        }).pipe(catchError(() => of({ data: [], meta: { hasMore: false } })))
      : of(null);

    // Only while the PENDING tab is open: unlike a voucher, a decided head
    // request has no lasting interest — the head either exists or it does
    // not, and the chart is where you would look at it.
    const fetchHeadRequests = this.canSeeHeadRequests && this.headRequestFeed.hasMore
      && bankId && this.activeTab === 'PENDING'
      ? this.http.get<any>(`/banks/${bankId}/ledger/my-head-request-tasks`, {
          params: new HttpParams()
            .set('limit', this.pageSize.toString())
            .set('offset', this.headRequestFeed.offset.toString()),
        }).pipe(catchError(() => of({ data: [], meta: { hasMore: false } })))
      : of(null);

    // Pending adjustments come as one short list (the approver's own queue),
    // only on the Pending tab; the ledger's Adjustments tab keeps the rest.
    const fetchAdjustments = this.canSeeAdjustments && this.adjustmentFeed.hasMore
      && bankId && this.activeTab === 'PENDING'
      ? this.http.get<any>(`/banks/${bankId}/ledger/adjustments/my-tasks`).pipe(catchError(() => of({ data: [] })))
      : of(null);

    forkJoin([fetchLoans, fetchKyc, fetchVouchers, fetchHeadRequests, fetchAdjustments])
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoading = false; this.cdr.markForCheck(); }))
      .subscribe(([loanRes, kycRes, voucherRes, headReqRes, adjRes]: [any, any, any, any, any]) => {
        const newItems: any[] = [];

        if (loanRes) {
          const loans = (loanRes.data ?? []).map((l: any) => ({ ...l, taskType: 'LOAN' as TaskType }));
          newItems.push(...loans);
          this.loanFeed.offset += loans.length;
          this.loanFeed.hasMore = loanRes.meta ? loanRes.meta.hasMore : loans.length === this.pageSize;
          this.loanTotal = loanRes.meta ? loanRes.meta.total : this.loanFeed.offset;
        }
        if (kycRes) {
          const kyc = (kycRes.data ?? []).map((c: any) => ({ ...c, taskType: 'CUSTOMER' as TaskType }));
          newItems.push(...kyc);
          this.kycFeed.offset += kyc.length;
          this.kycFeed.hasMore = kycRes.meta ? kycRes.meta.hasMore : kyc.length === this.pageSize;
          this.kycTotal = kycRes.meta ? kycRes.meta.total : this.kycFeed.offset;
        }

        if (voucherRes) {
          const vouchers = (voucherRes.data ?? []).map((v: any) => ({ ...v, taskType: 'VOUCHER' as TaskType }));
          newItems.push(...vouchers);
          this.voucherFeed.offset += vouchers.length;
          this.voucherFeed.hasMore = voucherRes.meta ? voucherRes.meta.hasMore : vouchers.length === this.pageSize;
          this.voucherTotal = voucherRes.meta ? voucherRes.meta.total : this.voucherFeed.offset;
        }

        if (headReqRes) {
          const reqs = (headReqRes.data ?? []).map((h: any) => ({ ...h, taskType: 'HEAD_REQUEST' as TaskType }));
          newItems.push(...reqs);
          this.headRequestFeed.offset += reqs.length;
          this.headRequestFeed.hasMore = headReqRes.meta ? headReqRes.meta.hasMore : reqs.length === this.pageSize;
          this.headRequestTotal = headReqRes.meta?.total ?? this.headRequestFeed.offset;
        }
        if (this.activeTab !== 'PENDING') { this.headRequestTotal = 0; this.adjustmentTotal = 0; }

        if (adjRes) {
          const q = (this.searchQuery || '').toLowerCase();
          const adj = ((adjRes.data ?? []) as any[])
            .filter((a) => !q || [a.adjustmentNumber, a.reason, a.createdByName, a.originalEntryNumber].some((v) => (v || '').toLowerCase().includes(q)))
            .map((a) => ({ ...a, taskType: 'ADJUSTMENT' as TaskType }));
          newItems.push(...adj);
          this.adjustmentFeed.hasMore = false;
          this.adjustmentTotal = adj.length;
        }

        newItems.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        this.merged = isLoadMore ? [...this.merged, ...newItems] : newItems;
        this.refreshShown();

        if (!isLoadMore) {
          // Restoring after a full re-fetch (tab switch, search, or a
          // realtime refresh triggered by someone else's action elsewhere):
          // re-select whatever was open before, rather than always
          // resetting to the first item.
          const restored = this.viewState.selectedId
            ? this.merged.find((d) => d.id === this.viewState.selectedId && d.taskType === this.viewState.selectedTaskType)
            : null;
          if (restored) {
            this.selected = restored;
          } else if (!this.selected && this.merged.length > 0) {
            this.selected = this.merged[0];
            this.viewState.selectedId = this.selected.id;
            this.viewState.selectedTaskType = this.selected.taskType;
          }
        }
        this.cdr.markForCheck();
      });
  }

  /** An adjustment waiting for its final "yes" in the confirm window. */
  public approveConfirm: any = null;
  public approveConfirmed() {
    const a = this.approveConfirm;
    if (!a) return;
    this.approveConfirm = null;
    this.approve(a);
  }

  public approve(item: any) {
    if (this.isActing) return;
    this.isActing = true;
    // Vouchers live on the ledger's own endpoints and are POSTed, not
    // PATCHed — the decision creates a journal entry rather than editing a
    // record in place.
    // A head request is POSTed for the same reason: the decision CREATES a
    // ledger head rather than editing a record in place. No code is sent —
    // the bank's next free number is the right answer, and the server
    // refuses anything inside the platform's reserved band.
    const url = item.taskType === 'ADJUSTMENT'
      ? `/banks/${item.bankId}/ledger/adjustments/${item.id}/approve`
      : item.taskType === 'VOUCHER'
      ? `/banks/${item.bankId}/ledger/voucher-requests/${item.id}/approve`
      : item.taskType === 'HEAD_REQUEST'
        ? `/banks/${item.bankId}/ledger/head-requests/${item.id}/approve`
        : item.taskType === 'LOAN'
          ? `/maker-checker/approve/${item.id}`
          : `/banks/${item.bankId}/branches/${item.branchId}/customers/${item.id}/verify-kyc`;
    const posts = item.taskType === 'VOUCHER' || item.taskType === 'HEAD_REQUEST' || item.taskType === 'ADJUSTMENT';
    (posts ? this.http.post(url, {}) : this.http.patch(url, {}))
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isActing = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res: any) => {
          let detail = res.message || this.translate.instant('MY_TASKS.TOASTS.DONE');
          // Customer's requested default accounts (see the onboarding
          // modal's "Auto-Open Accounts" toggles) were opened automatically
          // the instant KYC was verified — surface that here since it just
          // happened as a side effect of this one click.
          const opened: string[] = res.accountsAutoOpened || [];
          if (opened.length) {
            detail += ' ' + this.translate.instant('CUSTOMER_ONBOARD_MODAL.TOASTS.ACCOUNTS_AUTO_OPENED', { types: opened.join(' & ') });
          }
          this.messageService.add({
            severity: 'success',
            summary: this.translate.instant(
              item.taskType === 'ADJUSTMENT' ? 'MY_TASKS.TOASTS.ADJUSTMENT_APPROVED'
                : item.taskType === 'HEAD_REQUEST' ? 'MY_TASKS.TOASTS.HEAD_APPROVED'
                : item.taskType === 'VOUCHER' ? 'MY_TASKS.TOASTS.VOUCHER_APPROVED'
                : item.taskType === 'LOAN' ? 'MY_TASKS.TOASTS.APPROVED'
                : 'MY_TASKS.TOASTS.KYC_VERIFIED'),
            detail,
          });
          this.selected = null;
          this.viewState.selectedId = null;
          this.fetchTasks(false);
        },
        error: (err) => this.messageService.add({ severity: 'error', summary: this.translate.instant('COMMON.ERROR'), detail: err.error?.message || this.translate.instant('MY_TASKS.TOASTS.ACTION_FAILED') }),
      });
  }

  /** Loan already APPROVED, just needs the payout. */
  public openDisburseOnly(item: any) {
    this.disburseLoanId = item.id;
    this.disburseAlsoApprove = false;
    this.showDisburseModal = true;
  }

  /** Loan still PENDING — the modal approves it first, then disburses in
   * the same confirm click (see LoanDisburseModalComponent.submit()). */
  public openApproveAndDisburse(item: any) {
    this.disburseLoanId = item.id;
    this.disburseAlsoApprove = true;
    this.showDisburseModal = true;
  }

  /** Fires once the modal's approve(-if-needed)+disburse round trip
   * actually completes — both status transitions have already happened
   * server-side by this point, so a plain refetch reflects both live. */
  public onLoanDisbursed(res: any) {
    this.messageService.add({
      severity: 'success',
      summary: this.translate.instant('LOAN_APP_DETAIL.TOASTS.DISBURSED'),
      detail: this.translate.instant('LOAN_APP_DETAIL.TOASTS.DISBURSE_SUCCESS', { account: res?.loanAccountNumber ?? '' }),
    });
    this.selected = null;
    this.viewState.selectedId = null;
    this.fetchTasks(false);
  }

  public openRejectModal(item: any) {
    this.rejectTarget = item;
    this.rejectReason = '';
    this.rejectError = '';
  }

  public closeRejectModal() {
    if (!this.isActing) this.rejectTarget = null;
  }

  public rejectTargetName(): string {
    if (!this.rejectTarget) return '';
    // A voucher has no person behind it — it is identified by its own
    // number, which is what the maker will see in the notification too.
    if (this.rejectTarget.taskType === 'ADJUSTMENT') return this.rejectTarget.adjustmentNumber;
    if (this.rejectTarget.taskType === 'HEAD_REQUEST') return this.rejectTarget.requestNumber;
    if (this.rejectTarget.taskType === 'VOUCHER') {
      const amount = Number(this.rejectTarget.totalAmount)
        .toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      return `${this.rejectTarget.requestNumber} (₹${amount})`;
    }
    if (this.rejectTarget.taskType === 'LOAN') {
      return this.rejectTarget.customer
        ? `${this.rejectTarget.customer.firstName} ${this.rejectTarget.customer.lastName}`
        : this.translate.instant('MY_TASKS.REJECT_MODAL.THIS_CUSTOMER');
    }
    return `${this.rejectTarget.firstName} ${this.rejectTarget.lastName}`;
  }

  public confirmReject() {
    const reason = this.rejectReason.trim();
    if (reason.length < 5) {
      this.rejectError = this.translate.instant('MY_TASKS.REJECT_MODAL.MIN_LENGTH_ERROR');
      this.cdr.markForCheck();
      return;
    }
    this.isActing = true;
    const t = this.rejectTarget;
    const url = t.taskType === 'ADJUSTMENT'
      ? `/banks/${t.bankId}/ledger/adjustments/${t.id}/reject`
      : t.taskType === 'VOUCHER'
      ? `/banks/${t.bankId}/ledger/voucher-requests/${t.id}/reject`
      : t.taskType === 'HEAD_REQUEST'
        ? `/banks/${t.bankId}/ledger/head-requests/${t.id}/reject`
        : t.taskType === 'LOAN'
          ? `/maker-checker/reject/${t.id}`
          : `/banks/${t.bankId}/branches/${t.branchId}/customers/${t.id}/reject-kyc`;
    const rejectPosts = t.taskType === 'VOUCHER' || t.taskType === 'HEAD_REQUEST' || t.taskType === 'ADJUSTMENT';
    // An adjustment's reason travels as its decision note.
    const body = t.taskType === 'ADJUSTMENT' ? { note: reason } : { reason };
    (rejectPosts ? this.http.post(url, body) : this.http.patch(url, body))
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isActing = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (res: any) => {
          this.messageService.add({
            severity: 'success',
            summary: this.translate.instant('MY_TASKS.TOASTS.REJECTED'),
            detail: res.message || this.translate.instant('MY_TASKS.TOASTS.DONE'),
          });
          this.rejectTarget = null;
          this.selected = null;
          this.viewState.selectedId = null;
          this.fetchTasks(false);
        },
        error: (err) => {
          this.rejectError = err.error?.message || this.translate.instant('MY_TASKS.REJECT_MODAL.REJECTION_FAILED');
          this.cdr.markForCheck();
        },
      });
  }
}
