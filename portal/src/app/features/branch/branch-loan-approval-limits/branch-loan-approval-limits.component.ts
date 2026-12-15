import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { AuthService } from '../../auth/auth.service';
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
  imports: [CommonModule, TranslateModule, BranchLoanApprovalsComponent, BranchKycApproversComponent, BranchVoucherApproversComponent],
  templateUrl: './branch-loan-approval-limits.component.html',
})
export class BranchLoanApprovalLimitsComponent implements OnInit {
  private authService = inject(AuthService);

  bankId = '';
  branchId = '';
  activeTab: 'LOAN' | 'KYC' | 'VOUCHER' = 'LOAN';

  ngOnInit() {
    const p = this.authService.getUserProfile();
    this.bankId = p?.bankId || '';
    this.branchId = p?.branchId || '';
  }
}
