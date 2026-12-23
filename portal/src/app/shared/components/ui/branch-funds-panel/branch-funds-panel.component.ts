import { Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

/** What the funding-context endpoint returns for a branch. */
export interface BranchFunds {
  cash: number;
  bank: number;
  total: number;
  /** Loan money paid into members' savings and not yet withdrawn. */
  waiting?: number;
  /** total − waiting: what the branch is free to lend. */
  free?: number;
}

/**
 * What this branch has to lend with, and what would be left after this loan.
 *
 * A loan disbursement credits the member's savings account and moves no cash,
 * so the drawer alone is the wrong measure — the money backing the advance
 * may be sitting at the apex bank. Both are shown, because the total is what
 * the society can actually honour when the member draws the credit, and that
 * is what the API checks before paying out.
 *
 * Shown on Apply for Loan as a heads-up and on Approve & Disburse as the real
 * thing: the amount only becomes certain at approval, which is why the same
 * panel appears in both places.
 */
@Component({
  selector: 'app-branch-funds-panel',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  templateUrl: './branch-funds-panel.component.html',
})
export class BranchFundsPanelComponent {
  /** Null while loading, or when the bank keeps no books — in which case
   *  nothing is shown rather than a misleading ₹0.00. */
  @Input() funds: BranchFunds | null = null;
  @Input() loading = false;
  /** The amount about to be lent, as currently entered. */
  @Input() amount: number | null | undefined = null;

  get remaining(): number {
    return Number(this.funds?.free ?? this.funds?.total ?? 0) - Number(this.amount ?? 0);
  }

  /** The branch cannot cover this — the API will refuse it, so say so here
   *  rather than after the click. */
  get short(): boolean {
    return !!this.funds && this.amount != null && this.remaining < 0;
  }
}
