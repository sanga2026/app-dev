import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input, OnChanges, OnDestroy, SimpleChanges, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { TranslateModule } from '@ngx-translate/core';
import { Subject, takeUntil } from 'rxjs';
import { formatCurrencyExact } from '../../../utils/format.util';

/**
 * The bank's plan as branch staff see it (read-only): plan, frequency, next
 * due date, features, branches/users used and the onboarding deposit.
 * Data: GET /banks/:id/plan-summary (no bills or payments).
 */
@Component({
  selector: 'app-bank-plan-summary',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  templateUrl: './bank-plan-summary.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BankPlanSummaryComponent implements OnChanges, OnDestroy {
  private http = inject(HttpClient);
  private cdr = inject(ChangeDetectorRef);
  private destroy$ = new Subject<void>();

  @Input() bankId = '';
  data: any = null;
  loading = false;
  readonly money = formatCurrencyExact;

  ngOnChanges(c: SimpleChanges) {
    if (c['bankId'] && this.bankId) this.load();
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  load() {
    this.loading = true;
    this.http.get<any>(`/banks/${this.bankId}/plan-summary`).pipe(takeUntil(this.destroy$)).subscribe({
      next: (r) => { this.data = r?.data ?? null; this.loading = false; this.cdr.detectChanges(); },
      error: () => { this.data = null; this.loading = false; this.cdr.detectChanges(); },
    });
  }

  unlimited(n: number | null | undefined) { return Number(n ?? 0) >= 9999; }
  cycleKey(c: string | undefined) { return 'SUBSCRIPTION_PLANS.CYCLE.' + (c ?? 'MONTHLY'); }
  get included() { return (this.data?.features?.optional ?? []).filter((f: any) => f.included); }
}
