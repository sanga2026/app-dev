import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input, OnChanges, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { RouterModule } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { PayOnlineComponent } from '../pay-online/pay-online.component';

/** Every branch of a bank with its own plan, next bill and what it owes.
 * Head office sees all branches here (read-only) and can pay for any of
 * them; the platform sees the same list. */
@Component({
  selector: 'app-branch-plans-overview',
  standalone: true,
  imports: [CommonModule, RouterModule, TranslateModule, PayOnlineComponent],
  templateUrl: './branch-plans-overview.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BranchPlansOverviewComponent implements OnChanges {
  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);

  @Input() bankId = '';
  /** The bank's own head-office users may pay for a branch. */
  @Input() canPay = false;

  rows: any[] = [];
  loading = false;
  failed = false;
  payKey = 0;

  ngOnChanges() { if (this.bankId) this.load(); }

  load() {
    this.loading = true; this.failed = false;
    this.http.get<any>(`/banks/${this.bankId}/branches/billing/overview`).subscribe({
      next: (r) => { this.rows = r?.data ?? []; this.loading = false; this.cdr.markForCheck(); },
      error: () => { this.rows = []; this.loading = false; this.failed = true; this.cdr.markForCheck(); },
    });
  }

  get totalOwed(): number { return this.rows.reduce((a, r) => a + Number(r.owed || 0), 0); }
  count(state: string): number { return this.rows.filter((r) => r.state === state).length; }

  stateClass(state: string): string {
    switch (state) {
      case 'PAID_UP': return 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-300';
      case 'OWES': return 'bg-amber-50 text-amber-700 dark:bg-amber-900/20 dark:text-amber-300';
      case 'DEPOSIT_DUE': return 'bg-blue-50 text-blue-700 dark:bg-blue-900/20 dark:text-blue-300';
      case 'SUSPENDED': return 'bg-red-50 text-red-700 dark:bg-red-900/20 dark:text-red-300';
      default: return 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400';
    }
  }
  onPaid() { this.payKey++; this.load(); }
}
