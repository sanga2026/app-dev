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

type TaskType = 'LOAN' | 'CUSTOMER';
type UnifiedTab = 'PENDING' | 'DONE' | 'REJECTED';

// Each task type has its own status vocabulary — map the one unified tab the
// user sees onto whatever that source actually calls it.
const LOAN_STATUS: Record<UnifiedTab, string> = { PENDING: 'PENDING', DONE: 'APPROVED', REJECTED: 'REJECTED' };
const KYC_STATUS: Record<UnifiedTab, string> = { PENDING: 'PENDING', DONE: 'VERIFIED', REJECTED: 'REJECTED' };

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
  imports: [CommonModule, FormsModule, TranslateModule, HasPermissionDirective, InfiniteScrollDirective, LoadingSkeletonComponent, LoanDisburseModalComponent, RecordCountComponent, ButtonComponent, ModalShellComponent],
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
  public viewerIsBranchScoped = false;

  public activeTab: UnifiedTab = 'PENDING';
  public searchInput = '';
  public searchQuery = '';

  public readonly pageSize = this.globalSettings.getDefaultPageSize();
  private loanFeed: FeedState = { offset: 0, hasMore: true };
  private kycFeed: FeedState = { offset: 0, hasMore: true };
  public merged: any[] = [];
  public isLoading = false;
  public get hasMore(): boolean { return this.loanFeed.hasMore || this.kycFeed.hasMore; }

  // Two independently-paginated sources merged into one feed — the combined
  // total is just the sum of each source's own server-reported total (not
  // fetched again here, just remembered from each page's meta.total).
  private loanTotal = 0;
  private kycTotal = 0;
  public get combinedTotal(): number { return this.loanTotal + this.kycTotal; }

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
    this.canSeeKyc = this.authService.hasPermission('customers', 'read');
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
    this.realtimeService.onResource(['loans', 'customers'])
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
    if (item.taskType === 'LOAN') {
      return `₹${Number(item.loanAmount).toLocaleString('en-IN')} requested${item.notes ? ' — ' + item.notes : ''}`;
    }
    return `CIF ${item.customerNumber} · ${item.phoneNumber || ''}`;
  }

  public statusOf(item: any): string {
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
    return this.translate.instant(item.taskType === 'LOAN' ? 'MY_TASKS.TASK_TYPE_LOAN' : 'MY_TASKS.TASK_TYPE_KYC');
  }

  public avatarInitials(item: any): string {
    const first = item.taskType === 'LOAN' ? item.customer?.firstName : item.firstName;
    const last = item.taskType === 'LOAN' ? item.customer?.lastName : item.lastName;
    return `${first?.charAt(0) ?? ''}${last?.charAt(0) ?? ''}`;
  }

  private customerNameOf(item: any): string {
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
    if (this.activeTab === 'PENDING') return 'Nothing awaiting your review right now.';
    const status = this.translate.instant(`MY_TASKS.TABS.${this.activeTab}`).toLowerCase();
    return `No ${status} items to show.`;
  }

  // ── Merged fetch: pull the next slice from whichever source(s) still have more ──

  public fetchTasks(isLoadMore: boolean) {
    if (this.isLoading || (isLoadMore && !this.hasMore)) return;

    if (!isLoadMore) {
      this.loanFeed = { offset: 0, hasMore: this.canSeeLoans };
      this.kycFeed = { offset: 0, hasMore: this.canSeeKyc };
      this.merged = [];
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

    forkJoin([fetchLoans, fetchKyc])
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isLoading = false; this.cdr.markForCheck(); }))
      .subscribe(([loanRes, kycRes]: [any, any]) => {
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

        newItems.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        this.merged = isLoadMore ? [...this.merged, ...newItems] : newItems;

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

  public approve(item: any) {
    if (this.isActing) return;
    this.isActing = true;
    const url = item.taskType === 'LOAN'
      ? `/maker-checker/approve/${item.id}`
      : `/banks/${item.bankId}/branches/${item.branchId}/customers/${item.id}/verify-kyc`;
    this.http.patch(url, {})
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
            summary: this.translate.instant(item.taskType === 'LOAN' ? 'MY_TASKS.TOASTS.APPROVED' : 'MY_TASKS.TOASTS.KYC_VERIFIED'),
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
    const url = this.rejectTarget.taskType === 'LOAN'
      ? `/maker-checker/reject/${this.rejectTarget.id}`
      : `/banks/${this.rejectTarget.bankId}/branches/${this.rejectTarget.branchId}/customers/${this.rejectTarget.id}/reject-kyc`;
    this.http.patch(url, { reason })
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
