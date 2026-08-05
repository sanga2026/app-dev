import { Component } from '@angular/core';
import { BankNumberRangesComponent } from '../admin/banks/bank-detail/tabs/bank-number-ranges/bank-number-ranges.component';

/**
 * Global "Manage Number Ranges" page — thin routed wrapper around the same
 * component the Bank Detail "Number Ranges" tab uses. No [bankId] is bound
 * here, which puts the component into its "global mode" (mirrors
 * ManageBankProductsComponent): a platform user gets a bank search-picker in
 * the create dialog and sees every bank's sequences with a Bank badge; a
 * bank-scoped user (Bank Admin) gets auto-locked to their own bank instead.
 */
@Component({
  selector: 'app-manage-number-ranges',
  standalone: true,
  imports: [BankNumberRangesComponent],
  templateUrl: './manage-number-ranges.component.html',
})
export class ManageNumberRangesComponent {}
