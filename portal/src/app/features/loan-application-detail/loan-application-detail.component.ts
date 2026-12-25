import { CustomFieldsPanelComponent } from '../../shared/components/custom-fields/custom-fields-panel/custom-fields-panel.component';
import {
  Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormArray, FormBuilder, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntil, finalize, debounceTime } from 'rxjs/operators';
import { MessageService } from 'primeng/api';
import { TooltipModule } from 'primeng/tooltip';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { AuthService } from '../auth/auth.service';
import { RealtimeService } from '../../core/services/realtime.service';
import { HasPermissionDirective } from '../../shared/directives/has-permission.directive';
import { BackButtonComponent } from '../../shared/components/ui/back-button/back-button.component';
import { ConfirmModalComponent } from '../../shared/components/modals/confirm-modal/confirm-modal.component';
import { BranchFundsPanelComponent, BranchFunds } from '../../shared/components/ui/branch-funds-panel/branch-funds-panel.component';
import { LoanDisburseModalComponent } from '../../shared/components/modals/loan-disburse-modal/loan-disburse-modal.component';
import { frequencyLabel, getLoanTenureUnit, LoanTenureUnit } from '../../shared/utils/format.util';
import { accountTypeLabel } from '../../shared/constants/account-type-options.constant';
import { ButtonComponent } from '../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../shared/components/ui/modal-shell/modal-shell.component';
import { ChangeHistoryModalComponent } from '../../shared/components/modals/change-history-modal/change-history-modal.component';
import { CopyButtonComponent } from '../../shared/components/ui/copy-button/copy-button.component';
import { SearchSelectComponent, SearchSelectOption } from '../../shared/components/ui/search-select/search-select.component';
import {
  LoanGuarantorsInputComponent, buildGuarantorRow, mapGuarantorRowsForSubmit,
} from '../../shared/components/ui/loan-guarantors-input/loan-guarantors-input.component';
import { TransliterationService } from '../../core/services/transliteration.service';

/**
 * A single loan application's WORKFLOW, end to end: Applied -> Approved/
 * Rejected -> Disbursed, who did what and when. Deliberately does NOT show
 * balance/transactions/repayment — once disbursed, that's all on the
 * resulting account's own detail page (linked from here), the one
 * canonical place for a loan's ledger, same as any deposit account. This is
 * the "what happens next" screen the list at /loans links into — approving,
 * rejecting and disbursing all happen right here rather than needing to
 * bounce out to My Tasks.
 */
import { SecureDocOpenDirective, SecureDocSrcDirective } from '../../shared/directives/secure-doc.directive';

@Component({
  selector: 'app-loan-application-detail',
  standalone: true,
  imports: [CustomFieldsPanelComponent, SecureDocOpenDirective, SecureDocSrcDirective, 
    CommonModule, FormsModule, ReactiveFormsModule, RouterLink, TranslateModule, TooltipModule,
    HasPermissionDirective, BackButtonComponent, LoanDisburseModalComponent, ButtonComponent,
    ModalShellComponent, CopyButtonComponent, ChangeHistoryModalComponent,
    SearchSelectComponent, LoanGuarantorsInputComponent, ConfirmModalComponent, BranchFundsPanelComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './loan-application-detail.component.html',
})
export class LoanApplicationDetailComponent implements OnInit, OnDestroy {
  /** Supplies the script form of a nominee/guarantor name on submit. */
  private readonly translit = inject(TransliterationService);

  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private http = inject(HttpClient);
  private authService = inject(AuthService);
  get canEditCustomFields(): boolean { return this.authService.hasPermission('loans', 'update'); }
  private realtimeService = inject(RealtimeService);
  private msg = inject(MessageService);
  private fb = inject(FormBuilder);
  private translate = inject(TranslateService);
  readonly cdr = inject(ChangeDetectorRef);
  accountTypeLabel(value: string | null | undefined): string { return accountTypeLabel(value, this.translate); }
  frequencyLabel(value: string | null | undefined): string { return frequencyLabel(value, this.translate); }
  private destroy$ = new Subject<void>();

  loanId = '';
  loan: any = null;
  showChangeHistory = false;

  /** Already-translated field-key → label map for the shared change-history
   * modal — see that component's own doc comment on why it stays
   * caller-supplied rather than hardcoded there. */
  get changeHistoryFieldLabels(): Record<string, string> {
    const key = 'LOAN_APP_DETAIL.CHANGE_LOG.FIELDS.status';
    const translated = this.translate.instant(key);
    return translated !== key ? { status: translated } : {};
  }

  // A DAILY or WEEKLY-accrual product is a short-cycle/frequent-collection
  // loan — its tenure is entered and means DAYS/WEEKS, not months (see
  // getLoanTenureUnit()). Once DISBURSED, `loan.interestAccrualFrequency`
  // is the loan's own LOCKED frequency (set at disbursement — see
  // loan-interest.util.ts's computeAccrual() doc comment) and takes
  // priority; a still-pending/approved loan has nothing locked yet, so
  // falls back to the live product's frequency as an indicative preview.
  get loanTenureUnit(): LoanTenureUnit {
    return getLoanTenureUnit(
      this.loan?.interestAccrualFrequency ?? this.loan?.product?.interestAccrualFrequency,
    );
  }
  get isDailyLoanTenure(): boolean {
    return this.loanTenureUnit !== 'MONTHS';
  }
  loading = true;

  isActing = false;
  actionError: string | null = null;

  showRejectModal = false;
  rejectReason = '';
  // ── Edit application ──────────────────────────────────────────────────
  showEditModal = false;
  editError = '';
  editProductId: string | null = null;
  editAmount: number | null = null;
  editTermInMonths: number | null = null;
  editNotes = '';
  loanProducts: any[] = [];
  editGuarantors: FormArray = this.fb.array([]);

  showWithdrawModal = false;
  withdrawReason = '';
  withdrawError = '';
  showResubmitModal = false;
  resubmitNote = '';
  resubmitError = '';
  rejectError = '';

  showDisburseModal = false;
  showApproveConfirm = false;

  // ── Branch money for this loan (shown while it waits for approval or payout)
  funds: BranchFunds | null = null;
  fundsLoading = false;
  private fundsFor: string | null = null;
  /** Lets the status bar's fill grow from zero once the page has drawn. */
  barReady = false;

  /** Show the branch's money only to someone who can act on the next step. */
  get showFunds(): boolean {
    if (!this.loan) return false;
    if (this.loan.status === 'PENDING') return this.authService.hasPermission('loans', 'approve');
    if (this.loan.status === 'APPROVED') return this.authService.hasPermission('loans', 'disburse');
    return false;
  }

  /** True when the branch's free money cannot cover this loan. */
  get fundsShort(): boolean {
    if (!this.funds || !this.showFunds) return false;
    const free = Number(this.funds.free ?? this.funds.total ?? 0);
    return Number(this.loan?.loanAmount ?? 0) > free + 0.005;
  }

  /** Gap either side of the bar: half a column, so it runs centre to centre. */
  get trackInset(): number { return 100 / (2 * this.steps.length); }

  /** How far the coloured part of the bar reaches, as a share of the card. */
  get fillWidth(): number {
    const keys = this.steps.map((st) => st.key);
    let last = 0;
    keys.forEach((k, i) => { if (this.stepReached(k)) last = i; });
    const span = 100 - 2 * this.trackInset;
    return keys.length > 1 ? (last / (keys.length - 1)) * span : 0;
  }

  /** The step the application is on now (the last one it reached). */
  isCurrentStep(key: string): boolean {
    const keys = this.steps.map((st) => st.key);
    let last = keys[0];
    keys.forEach((k) => { if (this.stepReached(k)) last = k; });
    return key === last && this.loan?.status !== 'CLOSED';
  }

  stepTone(key: string): string {
    if (key === 'REJECTED') return 'bg-red-500';
    if (key === 'WITHDRAWN') return 'bg-slate-400';
    return 'bg-emerald-500';
  }

  openApproveConfirm() {
    if (this.isActing || this.fundsShort) return;
    this.actionError = null;
    this.showApproveConfirm = true;
  }

  private loadFunds() {
    if (!this.showFunds) { this.funds = null; this.fundsFor = null; return; }
    const key = `${this.loan.branchId}:${this.loan.status}`;
    if (this.fundsLoading) return;
    this.fundsLoading = true;
    this.http.get<any>(`/banks/${this.loan.bankId}/branches/${this.loan.branchId}/loans/funding-context`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.fundsLoading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => { this.funds = (r?.data ?? r)?.funds ?? null; this.fundsFor = key; },
        error: () => { this.funds = null; },
      });
  }

  private readonly happyPath: { key: string; label: string; icon: string }[] = [
    { key: 'PENDING', label: 'Applied', icon: 'pi-file' },
    { key: 'APPROVED', label: 'Approved', icon: 'pi-check' },
    { key: 'DISBURSED', label: 'Disbursed', icon: 'pi-wallet' },
    { key: 'CLOSED', label: 'Closed', icon: 'pi-lock' },
  ];

  /**
   * The path this application actually took.
   *
   * Rejected and Withdrawn are not stages every loan passes through — they
   * are where one STOPS. Adding either as a fifth step would say the opposite:
   * that a loan goes Applied, Approved, Disbursed, Closed and then somehow
   * Withdrawn. So the tail is replaced by the outcome instead, and the bar
   * reads as the two things that really happened — it was applied for, and
   * then it ended.
   *
   * Note that the REJECTED styling in the template has always been there and
   * has never once fired: the key was never in this list for it to match.
   */
  get steps(): { key: string; label: string; icon: string }[] {
    const status = this.loan?.status;
    if (status === 'REJECTED') {
      return [this.happyPath[0], { key: 'REJECTED', label: 'Rejected', icon: 'pi-times' }];
    }
    if (status === 'WITHDRAWN') {
      return [this.happyPath[0], { key: 'WITHDRAWN', label: 'Withdrawn', icon: 'pi-undo' }];
    }
    return this.happyPath;
  }

  // Same branch-scoped-vs-admin route split as accountLink below — without
  // this, a branch-scoped viewer hitting "View Customer Profile" landed on
  // the admin-only /banks/... route, which notBranchScopedGuard rejects
  // outright (redirected to /unauthorized), a real functional break, not
  // just a sidebar-highlight cosmetic issue.
  get customerLink(): string[] {
    const isBranchScoped = !!this.authService.getUserProfile()?.branchId;
    return isBranchScoped
      ? ['/branch/customers', this.loan.customerId]
      : ['/banks', this.loan.bankId, 'branches', this.loan.branchId, 'customers', this.loan.customerId];
  }

  // Where the "View Loan Account" link goes — branch-scoped viewers use the
  // shorter self-service route, everyone else the bank/branch-qualified one
  // (same split accountDetail's own back-link and customer-accounts'
  // openLoanDetail() already use).
  get accountLink(): string[] {
    const isBranchScoped = !!this.authService.getUserProfile()?.branchId;
    return isBranchScoped
      ? ['/branch/accounts', this.loan.loanAccountId]
      : ['/banks', this.loan.bankId, 'branches', this.loan.branchId, 'accounts', this.loan.loanAccountId];
  }

  // Same reasoning as customerLinkQueryParams — without this, landing on the
  // account page resets the sidebar to "Accounts" instead of keeping whatever
  // section (My Tasks, Manage Loans) the reader actually started from.
  get accountLinkQueryParams(): { from: string } {
    if (this.incomingFrom) return { from: this.incomingFrom };
    const isBranchScoped = !!this.authService.getUserProfile()?.branchId;
    return { from: isBranchScoped ? 'branch-loans' : 'loans' };
  }

  // For the admin (non-branch-scoped) case, customerLink above lands on the
  // /banks/... route — without this, the sidebar would jump to "Banks" on
  // click. Carries forward whatever `from` this loan detail page itself was
  // reached with (My Tasks, a Customer's own Loan Facilities tab, etc.) so a
  // multi-hop drill-down keeps showing the section the reader actually
  // started from, rather than resetting at every hop; falls back to Manage
  // Loans (branch- or bank-wide, matching this viewer's own scope) only when
  // reached with no `from` at all.
  get customerLinkQueryParams(): { from: string } {
    if (this.incomingFrom) return { from: this.incomingFrom };
    const isBranchScoped = !!this.authService.getUserProfile()?.branchId;
    return { from: isBranchScoped ? 'branch-loans' : 'loans' };
  }

  /** Maker/checker/disburser/makerReportsTo are always staff of this loan's
   * own bank (never a different tenant), so loan.bankId is always the right
   * anchor — only branchId (bank-level Bank Admin vs. a specific branch's
   * staff) needs to come from the staffer's own record. */
  staffLink(staffer: { id: string; branchId?: string | null } | null | undefined): any[] | null {
    if (!staffer?.id || !this.loan?.bankId) return null;
    return staffer.branchId
      ? ['/banks', this.loan.bankId, 'branches', staffer.branchId, 'staff', staffer.id]
      : ['/banks', this.loan.bankId, 'users', staffer.id];
  }

  private incomingFrom: string | null = null;
  private cameFromMyTasks = false;
  /** Drives the persistent header's title size, matching bank-detail/
   * branch-detail/user-detail's own compact/standard responsiveness — see
   * AuthService.dashboardLayout$. */
  currentLayout: string = 'standard';

  /** Mirrors every *appHasPermission gate inside the top-right action row
   * (Approve/Reject on a PENDING loan, Disburse on an APPROVED one) — a
   * viewer who fails all of them would otherwise still render the row's
   * empty flex container. Used to *ngIf the whole row away instead, same
   * pattern as AccountDetailComponent.hasRowActions. */
  get hasRowActions(): boolean {
    if (!this.loan) return false;
    if (this.loan.status === 'PENDING') {
      return this.authService.hasPermission('loans', 'approve')
        || this.authService.hasPermission('loans', 'reject')
        || this.authService.hasPermission('loans', 'withdraw')
        || this.authService.hasPermission('loans', 'update');
    }
    if (this.loan.status === 'APPROVED') {
      return this.authService.hasPermission('loans', 'disburse');
    }
    // A rejected or withdrawn application is not a dead end any more — the
    // branch can correct it and send it back (see
    // MakerCheckerService.resubmitRequest).
    if (this.loan.status === 'REJECTED' || this.loan.status === 'WITHDRAWN') {
      return this.authService.hasPermission('loans', 'resubmit')
        || this.authService.hasPermission('loans', 'update');
    }
    return false;
  }

  loanTypeLabel(): string {
    return this.loan?.product?.productName || this.accountTypeLabel(this.loan?.loanType);
  }

  isOverdue(): boolean {
    if (!this.loan || this.loan.status !== 'DISBURSED' || !this.loan.dueDate) return false;
    if (!(Number(this.loan.principalOutstanding) > 0)) return false;
    return new Date(this.loan.dueDate).getTime() < Date.now();
  }

  ngOnInit() {
    this.authService.dashboardLayout$?.pipe(takeUntil(this.destroy$)).subscribe((layout) => {
      this.currentLayout = layout || 'standard';
      this.cdr.markForCheck();
    });

    this.loanId = this.route.snapshot.params['loanId'];
    this.incomingFrom = this.route.snapshot.queryParams['from'] ?? null;
    this.cameFromMyTasks = this.incomingFrom === 'my-tasks';

    this.load();

    this.realtimeService.onResource(['loans', 'accounting', 'transactions'])
      .pipe(debounceTime(500), takeUntil(this.destroy$))
      .subscribe(() => this.load());
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  private load() {
    this.loading = true;
    this.http.get<any>(`/maker-checker/${this.loanId}`)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (r) => {
          this.loan = r.data ?? r;
          this.loadFunds();
          if (!this.barReady) setTimeout(() => { this.barReady = true; this.cdr.detectChanges(); }, 60);
          this.cdr.detectChanges();
        },
        error: () => { this.loan = null; this.cdr.detectChanges(); },
      });
  }

  stepReached(stepKey: string): boolean {
    const order = ['PENDING', 'APPROVED', 'DISBURSED', 'CLOSED'];
    // Neither status is ON the happy path, so indexOf would return -1 and
    // light up nothing at all — not even the Applied step that definitely
    // happened. Both stop at Applied, which is the truth: the application was
    // made, and then it went no further.
    if (this.loan.status === 'REJECTED' || this.loan.status === 'WITHDRAWN') {
      // Both of the two steps shown for a stopped application are real: it
      // WAS applied for, and it DID end that way.
      return stepKey === 'PENDING' || stepKey === this.loan.status;
    }
    return order.indexOf(stepKey) <= order.indexOf(this.loan.status);
  }

  nextStepMessage(): string {
    switch (this.loan.status) {
      case 'PENDING': {
        const approver = this.loan.pendingApprovers?.[0];
        return approver
          ? this.translate.instant('LOAN_APP_DETAIL.NEXT_STEP.PENDING_WITH', { name: approver.name })
          : this.translate.instant('LOAN_APP_DETAIL.NEXT_STEP.PENDING_ESCALATED', { bank: this.loan.bank?.name });
      }
      case 'APPROVED': return this.translate.instant('LOAN_APP_DETAIL.NEXT_STEP.APPROVED');
      case 'DISBURSED': return this.translate.instant('LOAN_APP_DETAIL.NEXT_STEP.DISBURSED');
      case 'REJECTED': return this.translate.instant('LOAN_APP_DETAIL.NEXT_STEP.REJECTED');
      case 'WITHDRAWN': return this.translate.instant('LOAN_APP_DETAIL.NEXT_STEP.WITHDRAWN');
      case 'CLOSED': return this.translate.instant('LOAN_APP_DETAIL.NEXT_STEP.CLOSED');
      default: return '';
    }
  }

  approve() {
    if (this.isActing) return;
    this.isActing = true;
    this.actionError = null;
    this.http.patch(`/maker-checker/approve/${this.loanId}`, {})
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isActing = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => { this.showApproveConfirm = false; this.msg.add({ severity: 'success', summary: this.translate.instant('MY_TASKS.TOASTS.APPROVED'), detail: this.translate.instant('LOAN_APP_DETAIL.TOASTS.APPROVE_SUCCESS') }); this.load(); },
        error: (err) => { this.showApproveConfirm = false; this.actionError = err.error?.message || this.translate.instant('LOAN_APP_DETAIL.TOASTS.APPROVE_FAILED'); this.cdr.detectChanges(); },
      });
  }

  openRejectModal() { this.rejectReason = ''; this.rejectError = ''; this.showRejectModal = true; }
  confirmReject() {
    const reason = this.rejectReason.trim();
    if (reason.length < 5) { this.rejectError = this.translate.instant('MY_TASKS.REJECT_MODAL.MIN_LENGTH_ERROR'); this.cdr.detectChanges(); return; }
    this.isActing = true;
    this.http.patch(`/maker-checker/reject/${this.loanId}`, { reason })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isActing = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => { this.msg.add({ severity: 'success', summary: this.translate.instant('MY_TASKS.TOASTS.REJECTED'), detail: this.translate.instant('LOAN_APP_DETAIL.TOASTS.REJECT_SUCCESS') }); this.showRejectModal = false; this.load(); },
        error: (err) => { this.rejectError = err.error?.message || this.translate.instant('LOAN_APP_DETAIL.TOASTS.REJECT_FAILED'); this.cdr.detectChanges(); },
      });
  }

  // ── Withdraw ──────────────────────────────────────────────────────────
  // A reason is optional here, unlike a rejection's: this is the branch
  // saying "ignore this, we raised it in error", not a decision recorded
  // against the member that has to be justified.
  openWithdrawModal() {
    this.withdrawReason = '';
    this.withdrawError = '';
    this.showWithdrawModal = true;
  }

  confirmWithdraw() {
    this.isActing = true;
    const reason = this.withdrawReason.trim();
    this.http.patch(`/maker-checker/withdraw/${this.loanId}`, reason ? { reason } : {})
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isActing = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: () => {
          this.msg.add({
            severity: 'success',
            summary: this.translate.instant('LOAN_APP_DETAIL.TOASTS.WITHDRAWN'),
            detail: this.translate.instant('LOAN_APP_DETAIL.TOASTS.WITHDRAW_SUCCESS'),
          });
          this.showWithdrawModal = false;
          this.load();
        },
        error: (err) => {
          this.withdrawError = err.error?.message
            || this.translate.instant('LOAN_APP_DETAIL.TOASTS.WITHDRAW_FAILED');
          this.cdr.detectChanges();
        },
      });
  }

  // ── Resubmit ──────────────────────────────────────────────────────────
  openResubmitModal() {
    this.resubmitNote = '';
    this.resubmitError = '';
    this.showResubmitModal = true;
  }

  confirmResubmit() {
    this.isActing = true;
    const note = this.resubmitNote.trim();
    this.http.patch(`/maker-checker/resubmit/${this.loanId}`, note ? { note } : {})
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isActing = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res: any) => {
          this.msg.add({
            severity: 'success',
            summary: this.translate.instant('LOAN_APP_DETAIL.TOASTS.RESUBMITTED'),
            // The server says whether it went back to an approver or was
            // auto-approved because the branch has none — repeat its words
            // rather than guessing which happened.
            detail: res?.message
              || this.translate.instant('LOAN_APP_DETAIL.TOASTS.RESUBMIT_SUCCESS'),
          });
          this.showResubmitModal = false;
          this.load();
        },
        error: (err) => {
          this.resubmitError = err.error?.message
            || this.translate.instant('LOAN_APP_DETAIL.TOASTS.RESUBMIT_FAILED');
          this.cdr.detectChanges();
        },
      });
  }

  /** Which of the bank's loan products this can be moved to. */
  get editProductOptions(): SearchSelectOption[] {
    return (this.loanProducts ?? []).map((p: any) => ({
      value: p.id,
      label: p.productName,
      sublabel: [
        p.interestRate != null ? `${p.interestRate}% p.a.` : null,
        p.minLoanAmount != null || p.maxLoanAmount != null
          ? `₹${Number(p.minLoanAmount ?? 0).toLocaleString('en-IN')} – ₹${Number(p.maxLoanAmount ?? 0).toLocaleString('en-IN')}`
          : null,
      ].filter(Boolean).join(' · '),
    }));
  }

  get editSelectedProduct(): any | null {
    return this.loanProducts.find((p) => p.id === this.editProductId) ?? null;
  }

  /** Live mirror of the server's rule, so the mismatch is visible before the
   *  round trip rather than as a refusal after it. */
  get editGuarantorTotal(): number {
    return (this.editGuarantors.controls as any[])
      .reduce((sum, c) => sum + (Number(c.get('guaranteedAmount')?.value) || 0), 0);
  }

  get editGuarantorMismatch(): boolean {
    if (this.loan?.loanType === 'LOAN_AGAINST_DEPOSIT') return false;
    if (!this.editAmount) return false;
    return Math.abs(this.editGuarantorTotal - Number(this.editAmount)) > 0.01;
  }

  openEditModal() {
    this.editError = '';
    // Guarantor names follow the loan's branch's data entry setting.
    this.translit.useBranch(this.loan?.branchId ?? null);
    this.editProductId = this.loan?.productId ?? null;
    this.editAmount = this.loan?.loanAmount != null ? Number(this.loan.loanAmount) : null;
    this.editTermInMonths = this.loan?.tenureMonths ?? null;
    this.editNotes = this.loan?.notes ?? '';
    this.editGuarantors = this.fb.array(
      (this.loan?.guarantors ?? []).map((g: any) =>
        buildGuarantorRow(this.fb, {
          firstName: g.firstName,
          middleName: g.middleName,
          lastName: g.lastName,
          phoneNumber: g.phoneNumber,
          guaranteedAmount: Number(g.guaranteedAmount),
        }),
      ),
    );
    this.showEditModal = true;
    this.loadLoanProducts();
  }

  /** The bank's own loan catalogue — loaded only when the editor opens, since
   *  nothing else on this page needs it. */
  private loadLoanProducts() {
    if (this.loanProducts.length || !this.loan?.bankId) return;
    this.http.get<any>(`/banks/${this.loan.bankId}/account-products?activeOnly=true`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (r) => {
          const rows = r?.data ?? r ?? [];
          this.loanProducts = (Array.isArray(rows) ? rows : [])
            .filter((p: any) => p.isActive && p.productCategory === 'LOAN');
          this.cdr.detectChanges();
        },
        error: () => { this.loanProducts = []; },
      });
  }

  onEditGuarantorsChanged() {
    this.cdr.detectChanges();
  }

  /**
   * `resubmit` decides whether this only corrects the record or also sends it
   * back. A PENDING application is already in the queue, so there is nothing
   * to send back — only a rejected or withdrawn one gets that choice.
   */
  submitEdit(resubmit: boolean) {
    if (this.editGuarantors.invalid) {
      this.editGuarantors.markAllAsTouched();
      this.editError = this.translate.instant('LOAN_APP_DETAIL.EDIT_MODAL.GUARANTORS_INCOMPLETE');
      this.cdr.detectChanges();
      return;
    }
    if (this.editGuarantorMismatch) {
      this.editError = this.translate.instant('LOAN_APP_DETAIL.EDIT_MODAL.GUARANTOR_MISMATCH');
      this.cdr.detectChanges();
      return;
    }
    this.isActing = true;
    this.editError = '';
    const body: any = {
      productId: this.editProductId ?? undefined,
      requestedAmount: this.editAmount ?? undefined,
      termInMonths: this.editTermInMonths ?? undefined,
      notes: this.editNotes?.trim() || undefined,
      guarantors: mapGuarantorRowsForSubmit(this.editGuarantors.getRawValue(), this.translit),
      resubmit,
    };
    this.http.patch<any>(`/maker-checker/application/${this.loanId}`, body)
      .pipe(takeUntil(this.destroy$), finalize(() => { this.isActing = false; this.cdr.detectChanges(); }))
      .subscribe({
        next: (res) => {
          this.msg.add({
            severity: 'success',
            summary: this.translate.instant('LOAN_APP_DETAIL.TOASTS.APPLICATION_UPDATED'),
            detail: res?.message
              ?? this.translate.instant('LOAN_APP_DETAIL.TOASTS.APPLICATION_UPDATED_DETAIL'),
          });
          this.showEditModal = false;
          this.load();
        },
        error: (err) => {
          const m = err.error?.message;
          this.editError = (Array.isArray(m) ? m[0] : m)
            || this.translate.instant('COMMON.SAVE_FAILED');
          this.cdr.detectChanges();
        },
      });
  }

  onLoanDisbursed(res: any) {
    this.msg.add({ severity: 'success', summary: this.translate.instant('LOAN_APP_DETAIL.TOASTS.DISBURSED'), detail: this.translate.instant('LOAN_APP_DETAIL.TOASTS.DISBURSE_SUCCESS', { account: res.loanAccountNumber }) });
    this.load();
  }
}
