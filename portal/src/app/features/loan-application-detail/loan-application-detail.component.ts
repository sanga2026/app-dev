import {
  Component, OnInit, OnDestroy, inject, ChangeDetectorRef, ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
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
import { LoanDisburseModalComponent } from '../../shared/components/modals/loan-disburse-modal/loan-disburse-modal.component';
import { frequencyLabel, getLoanTenureUnit, LoanTenureUnit } from '../../shared/utils/format.util';
import { accountTypeLabel } from '../../shared/constants/account-type-options.constant';
import { resolveAttachmentUrl } from '../../shared/models/attachment.model';
import { ButtonComponent } from '../../shared/components/ui/button/button.component';
import { ModalShellComponent } from '../../shared/components/ui/modal-shell/modal-shell.component';
import { ChangeHistoryModalComponent } from '../../shared/components/modals/change-history-modal/change-history-modal.component';
import { CopyButtonComponent } from '../../shared/components/ui/copy-button/copy-button.component';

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
@Component({
  selector: 'app-loan-application-detail',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, TranslateModule, TooltipModule, HasPermissionDirective, BackButtonComponent, LoanDisburseModalComponent, ButtonComponent, ModalShellComponent, CopyButtonComponent, ChangeHistoryModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './loan-application-detail.component.html',
})
export class LoanApplicationDetailComponent implements OnInit, OnDestroy {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private http = inject(HttpClient);
  private authService = inject(AuthService);
  private realtimeService = inject(RealtimeService);
  private msg = inject(MessageService);
  private translate = inject(TranslateService);
  readonly cdr = inject(ChangeDetectorRef);
  accountTypeLabel(value: string | null | undefined): string { return accountTypeLabel(value, this.translate); }
  frequencyLabel(value: string | null | undefined): string { return frequencyLabel(value, this.translate); }
  readonly resolveAttachmentUrl = resolveAttachmentUrl;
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
  rejectError = '';

  showDisburseModal = false;

  readonly steps: { key: string; label: string; icon: string }[] = [
    { key: 'PENDING', label: 'Applied', icon: 'pi-file' },
    { key: 'APPROVED', label: 'Approved', icon: 'pi-check' },
    { key: 'DISBURSED', label: 'Disbursed', icon: 'pi-wallet' },
    { key: 'CLOSED', label: 'Closed', icon: 'pi-lock' },
  ];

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
      return this.authService.hasPermission('loans', 'approve') || this.authService.hasPermission('loans', 'reject');
    }
    if (this.loan.status === 'APPROVED') {
      return this.authService.hasPermission('loans', 'disburse');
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
        next: (r) => { this.loan = r.data ?? r; this.cdr.detectChanges(); },
        error: () => { this.loan = null; this.cdr.detectChanges(); },
      });
  }

  stepReached(stepKey: string): boolean {
    const order = ['PENDING', 'APPROVED', 'DISBURSED', 'CLOSED'];
    if (this.loan.status === 'REJECTED') return stepKey === 'PENDING';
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
        next: () => { this.msg.add({ severity: 'success', summary: this.translate.instant('MY_TASKS.TOASTS.APPROVED'), detail: this.translate.instant('LOAN_APP_DETAIL.TOASTS.APPROVE_SUCCESS') }); this.load(); },
        error: (err) => { this.actionError = err.error?.message || this.translate.instant('LOAN_APP_DETAIL.TOASTS.APPROVE_FAILED'); this.cdr.detectChanges(); },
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

  onLoanDisbursed(res: any) {
    this.msg.add({ severity: 'success', summary: this.translate.instant('LOAN_APP_DETAIL.TOASTS.DISBURSED'), detail: this.translate.instant('LOAN_APP_DETAIL.TOASTS.DISBURSE_SUCCESS', { account: res.loanAccountNumber }) });
    this.load();
  }
}
