import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { BankNumberRangesComponent } from '../admin/banks/bank-detail/tabs/bank-number-ranges/bank-number-ranges.component';
import { BranchNumberRangesComponent } from '../../shared/components/number-ranges/branch-number-ranges/branch-number-ranges.component';
import { BranchFilterComponent } from '../../shared/components/ui/branch-filter/branch-filter.component';
import { AuthService } from '../auth/auth.service';

/**
 * "Number Ranges" page.
 *  - Branch user: their own branch's series only.
 *  - Head office: pick a branch, or "Head office" for head office's own
 *    series (branch codes, numbers for entries made at head office).
 *  - Platform: the older all-banks list.
 */
@Component({
  selector: 'app-manage-number-ranges',
  standalone: true,
  imports: [CommonModule, TranslateModule, BankNumberRangesComponent, BranchNumberRangesComponent, BranchFilterComponent],
  templateUrl: './manage-number-ranges.component.html',
})
export class ManageNumberRangesComponent {
  private auth = inject(AuthService);
  private profile = this.auth.getUserProfile();

  readonly bankId: string | null = this.profile?.bankId ?? null;
  readonly ownBranchId: string | null = this.profile?.branchId ?? null;
  /** Head office's choice; null = head office itself. */
  pickedBranchId: string | null = null;

  get isPlatform(): boolean { return !this.bankId; }
  get shownBranchId(): string | null { return this.ownBranchId ?? this.pickedBranchId; }
}
