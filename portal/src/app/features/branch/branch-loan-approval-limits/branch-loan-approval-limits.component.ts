import { Component, OnInit, inject } from '@angular/core';
import { AuthService } from '../../auth/auth.service';
import { BranchLoanApprovalsComponent } from '../../admin/banks/branch-detail/tabs/branch-loan-approvals/branch-loan-approvals.component';

/**
 * Self-service "Loan Approval Limits" page for a branch-scoped user (Branch
 * Manager). Wraps the same approval-table component the Branch Detail page
 * uses, pre-scoped to the logged-in user's own bank/branch — Branch Detail
 * itself is Bank-Admin/Platform-Owner-only (notBranchScopedGuard), so this is
 * the only route through which a Branch Manager can reach it.
 */
@Component({
  selector: 'app-branch-loan-approval-limits',
  standalone: true,
  imports: [BranchLoanApprovalsComponent],
  templateUrl: './branch-loan-approval-limits.component.html',
})
export class BranchLoanApprovalLimitsComponent implements OnInit {
  private authService = inject(AuthService);

  bankId = '';
  branchId = '';

  ngOnInit() {
    const p = this.authService.getUserProfile();
    this.bankId = p?.bankId || '';
    this.branchId = p?.branchId || '';
  }
}
