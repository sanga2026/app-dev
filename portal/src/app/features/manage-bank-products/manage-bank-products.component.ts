import { Component } from '@angular/core';
import { BankAccountProductsComponent } from '../admin/banks/bank-detail/tabs/bank-account-products/bank-account-products.component';

/**
 * Global "Manage Bank Products" page — thin routed wrapper around the same
 * component the Bank Detail "Account Products" tab uses. No [bankId] is bound
 * here, which puts the component into its "global mode": it lists/creates
 * across every bank (plus platform-level templates) instead of one bank.
 */
@Component({
  selector: 'app-manage-bank-products',
  standalone: true,
  imports: [BankAccountProductsComponent],
  template: `
    <div class="max-w-[1400px] mx-auto animate-fade-in-up">
      <app-bank-account-products></app-bank-account-products>
    </div>
  `,
})
export class ManageBankProductsComponent {}
