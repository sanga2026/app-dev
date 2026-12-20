import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { AuthService } from '../../auth/auth.service';
import { BankSubscriptionComponent } from '../../admin/banks/bank-detail/tabs/bank-subscription/bank-subscription.component';
import { BranchSubscriptionComponent as BranchBillingTabComponent } from '../../admin/banks/branch-detail/tabs/branch-subscription/branch-subscription.component';

/**
 * BRANCH-LEVEL BILLING TRANSPARENCY PAGE
 *
 * The bank-wide Subscription tab (BankSubscriptionComponent) lives on the
 * platform admin's Bank Detail page (/banks/:id), which branch-scoped users
 * can never reach (see notBranchScopedGuard on that route) — a Branch
 * Manager has no "Banks" nav item at all. But the user explicitly wants
 * live usage/billing transparency available "at bank or branch manager
 * levels", and the backend already force-scopes a branch-scoped caller's
 * usage-breakdown to their own branch (see BanksController.getUsageBreakdown)
 * and 403s them off the bank-wide usage-by-branch drill-down — the component
 * itself already handles both cases correctly via isBranchScoped. So this
 * page is just a thin standalone wrapper that reuses that exact same
 * component, fed the caller's own bankId (from their JWT profile, not a
 * route param), rather than duplicating any of its logic.
 */
@Component({
  selector: 'app-branch-billing-page',
  standalone: true,
  imports: [CommonModule, TranslateModule, BankSubscriptionComponent, BranchBillingTabComponent],
  templateUrl: './branch-subscription.component.html',
})
export class BranchSubscriptionComponent implements OnInit {
  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  private authService = inject(AuthService);
  // A stable object reference (not an inline template literal) — the child's
  // ngOnChanges only re-fetches when the bound @Input()'s identity changes,
  // so a fresh `{ id: ... }` literal re-evaluated every CD cycle would
  // trigger an infinite refetch loop.
  public readonly bank = { id: this.authService.getUserProfile()?.bankId ?? null };

  public readonly bankId: string = this.authService.getUserProfile()?.bankId ?? '';
  public readonly branchId: string = this.authService.getUserProfile()?.branchId ?? '';
  /** true = the branch is on its own plan (show it); false = still on the bank's plan; null = loading. */
  public hasOwnPlan: boolean | null = null;

  ngOnInit(): void {
    const profile = this.authService.getUserProfile();
    if (!profile?.bankId || !profile?.branchId) { this.hasOwnPlan = false; return; }
    this.http.get<any>(`/banks/${profile.bankId}/branches/${profile.branchId}/subscription`).subscribe({
      next: (res) => { this.hasOwnPlan = !!(res?.data ?? res)?.subscription; this.cdr.markForCheck(); },
      error: () => { this.hasOwnPlan = false; this.cdr.markForCheck(); },
    });
  }
}
