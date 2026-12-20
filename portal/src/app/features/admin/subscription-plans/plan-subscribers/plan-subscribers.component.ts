import { ChangeDetectionStrategy, ChangeDetectorRef, Component, EventEmitter, Input, OnChanges, OnDestroy, Output, SimpleChanges, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { Subject } from 'rxjs';
import { debounceTime, finalize, takeUntil } from 'rxjs/operators';
import { ModalShellComponent } from '../../../../shared/components/ui/modal-shell/modal-shell.component';
import { ButtonComponent } from '../../../../shared/components/ui/button/button.component';
import { SubscriptionPlansService } from '../../../../shared/services/subscription-plans.service';
import { SubscriptionPlan } from '../../../../shared/models/bank.model';
import { formatCurrencyExact } from '../../../../shared/utils/format.util';

type Filter = '' | 'ACTIVE' | 'SETTING_UP' | 'OVERDUE' | 'SUSPENDED' | 'STOPPED' | 'JOINING' | 'LEAVING';

/**
 * "Banks on this plan" (docs/plans.md): every bank on the plan, joining it or
 * leaving it, with its standing (active, setting up, overdue, suspended,
 * stopped), billing frequency, next bill and unpaid amount. Server-paged,
 * 25 at a time; each row opens the bank's Billing tab.
 */
@Component({
  selector: 'app-plan-subscribers',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, TranslateModule, ModalShellComponent, ButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './plan-subscribers.component.html',
})
export class PlanSubscribersComponent implements OnChanges, OnDestroy {
  private plans = inject(SubscriptionPlansService);
  private cdr = inject(ChangeDetectorRef);
  private destroy$ = new Subject<void>();
  private search$ = new Subject<void>();

  @Input() plan: SubscriptionPlan | null = null;
  @Input() visible = false;
  @Output() visibleChange = new EventEmitter<boolean>();

  readonly money = formatCurrencyExact;
  readonly filters: Filter[] = ['', 'ACTIVE', 'SETTING_UP', 'OVERDUE', 'SUSPENDED', 'STOPPED', 'JOINING', 'LEAVING'];

  filter: Filter = '';
  search = '';
  rows: any[] = [];
  total = 0;
  counts: Record<string, number> = {};
  branchPlans = { total: 0, suspended: 0 };
  page = 1;
  loading = false;

  constructor() {
    this.search$.pipe(debounceTime(350), takeUntil(this.destroy$)).subscribe(() => this.load(true));
  }

  ngOnChanges(c: SimpleChanges) {
    if ((c['visible'] || c['plan']) && this.visible && this.plan) {
      this.filter = '';
      this.search = '';
      this.load(true);
    }
  }
  ngOnDestroy() { this.destroy$.next(); this.destroy$.complete(); }

  close() { this.visible = false; this.visibleChange.emit(false); }

  countOf(f: Filter): number {
    if (!f) return (this.counts['onPlan'] ?? 0) + (this.counts['joining'] ?? 0);
    if (f === 'JOINING') return this.counts['joining'] ?? 0;
    if (f === 'LEAVING') return this.counts['leaving'] ?? 0;
    return this.counts[f] ?? 0;
  }

  setFilter(f: Filter) { this.filter = f; this.load(true); }
  onSearch() { this.search$.next(); }

  load(reset: boolean) {
    if (!this.plan) return;
    if (reset) { this.page = 1; this.rows = []; }
    this.loading = true;
    this.cdr.markForCheck();
    this.plans.subscribers(this.plan.id, { status: this.filter || undefined, search: this.search || undefined, page: this.page, limit: 25 })
      .pipe(takeUntil(this.destroy$), finalize(() => { this.loading = false; this.cdr.markForCheck(); }))
      .subscribe({
        next: (d) => {
          this.rows = reset ? d.rows : [...this.rows, ...d.rows];
          this.total = d.total;
          this.counts = d.counts;
          this.branchPlans = d.branchPlans;
        },
      });
  }

  more() { this.page++; this.load(false); }

  cycleKey(c: string | null | undefined) { return 'SUBSCRIPTION_PLANS.CYCLE.' + (c || 'MONTHLY'); }
  filterKey(f: Filter) { return f ? 'PLAN_SUBSCRIBERS.F_' + f : 'PLAN_SUBSCRIBERS.F_ALL'; }
  standingClass(s: string) {
    return {
      ACTIVE: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-300',
      SETTING_UP: 'bg-sky-50 text-sky-700 dark:bg-sky-900/20 dark:text-sky-300',
      OVERDUE: 'bg-amber-50 text-amber-700 dark:bg-amber-900/20 dark:text-amber-300',
      SUSPENDED: 'bg-red-50 text-red-700 dark:bg-red-900/20 dark:text-red-300',
      STOPPED: 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400',
    }[s] ?? '';
  }
  trackRow = (_: number, r: any) => r.bankId;
}
