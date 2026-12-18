import { Component, Input, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { AuthService } from '../../auth/auth.service';
import { BranchAdjustmentApproversComponent } from '../../admin/banks/branch-detail/tabs/branch-adjustment-approvers/branch-adjustment-approvers.component';
import { BranchLoanApprovalsComponent } from '../../admin/banks/branch-detail/tabs/branch-loan-approvals/branch-loan-approvals.component';
import { BranchKycApproversComponent } from '../../admin/banks/branch-detail/tabs/branch-kyc-approvers/branch-kyc-approvers.component';
import { BranchVoucherApproversComponent } from '../../admin/banks/branch-detail/tabs/branch-voucher-approvers/branch-voucher-approvers.component';

/**
 * Self-service approvals page for a branch-scoped user (Branch Manager),
 * hosting BOTH of the branch's approval tables as tabs:
 *
 *   · Loan Approvers    — who may approve loans here, and up to what amount.
 *   · KYC Approvers     — who may clear customer KYC here.
 *   · Voucher Approvers — who may pass a hand-entered ledger voucher here.
 *   · Ledger adjustments — who may approve year-end adjustments here, and
 *     up to what amount.
 *
 * All three share the empty-table rule: nobody configured means that kind of
 * work is not held for review at this branch at all.
 *
 * They live together because they answer the same question ("who signs off
 * what at this branch") and share one permission resource. Each wraps the
 * same component Branch Detail uses, pre-scoped to the logged-in user's own
 * bank/branch — Branch Detail itself is Bank-Admin/Platform-Owner-only
 * (notBranchScopedGuard), so this is the only route a Branch Manager has to
 * reach either table.
 */
@Component({
  selector: 'app-branch-loan-approval-limits',
  standalone: true,
  imports: [CommonModule, TranslateModule, BranchLoanApprovalsComponent, BranchKycApproversComponent, BranchVoucherApproversComponent, BranchAdjustmentApproversComponent],
  templateUrl: './branch-loan-approval-limits.component.html',
})
export class BranchLoanApprovalLimitsComponent implements OnInit {
  private authService = inject(AuthService);
  private route = inject(ActivatedRoute);

  /**
   * Set when hosted on a branch's page by a bank-level user (Branch Detail →
   * Approvers); left empty on the branch manager's own page, which uses
   * their own bank and branch.
   */
  @Input() bankId = '';
  @Input() branchId = '';
  activeTab: 'LOAN' | 'KYC' | 'VOUCHER' | 'ADJUSTMENT' = 'LOAN';

  ngOnInit() {
    const p = this.authService.getUserProfile();
    this.bankId = this.bankId || p?.bankId || '';
    this.branchId = this.branchId || p?.branchId || '';
    // ?approvals=ADJUSTMENT opens straight on that list (linked from the Ledger).
    const want = this.route.snapshot.queryParamMap.get('approvals');
    if (want === 'KYC' || want === 'VOUCHER' || want === 'ADJUSTMENT' || want === 'LOAN') this.activeTab = want;
  }
}
