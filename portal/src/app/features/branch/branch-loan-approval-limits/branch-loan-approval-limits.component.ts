import { Component, OnInit, inject } from '@angular/core';
import { AuthService } from '../../auth/auth.service';
import { BranchLoanApprovalsComponent } from '../../admin/banks/branch-detail/tabs/branch-loan-approvals/branch-loan-approvals.component';

/**
 * Self-service "Loan Approval Limits" page for a branch-scoped user (Branch
 * Manager). Wraps the same approval-table component the Branch Detail page
 * uses, pre-scoped to the logged-in user's own bank/branch — Branch Detail
 * itself is Bank-Admin/Super-Admin-only (notBranchScopedGuard), so this is
 * the only route through which a Branch Manager can reach it.
 */
@Component({
  selector: 'app-branch-loan-approval-limits',
  standalone: true,
  imports: [BranchLoanApprovalsComponent],
  template: `
    <div class="max-w-[1400px] mx-auto animate-fade-in-up">
      <app-branch-loan-approvals [bankId]="bankId" [branchId]="branchId"></app-branch-loan-approvals>
    </div>
  `,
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
