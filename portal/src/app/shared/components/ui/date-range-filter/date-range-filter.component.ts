import { Component, Input, Output, EventEmitter, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

export interface DateRange {
  dateFrom: string | null; // yyyy-MM-dd
  dateTo: string | null;   // yyyy-MM-dd
}

/**
 * Compact "from / to" date-range filter for list/table pages — matches
 * BankFilterComponent/BranchFilterComponent's footprint so it drops into the
 * same filter-bar row. Emits plain yyyy-MM-dd strings; the caller's fetch()
 * decides how to turn "to" into an inclusive/exclusive boundary for its API
 * call (see global-accounting/branch-transactions — dateTo is sent as the
 * start of the NEXT day so the whole selected end-day's transactions are
 * included, consistent with how the dashboard chart's bucketEnd already
 * works as an exclusive upper bound).
 */
@Component({
  selector: 'app-date-range-filter',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="flex items-center gap-1.5 shrink-0">
      <div class="relative">
        <input type="date" [ngModel]="dateFrom" (ngModelChange)="onFromChange($event)" [max]="dateTo || undefined"
               class="w-[9.5rem] text-xs py-2 pl-2.5 pr-1 rounded-xl border border-slate-200 dark:border-slate-700
                      bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 outline-none
                      focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 transition-all" />
      </div>
      <span class="text-slate-300 dark:text-slate-600 text-xs font-bold">–</span>
      <div class="relative">
        <input type="date" [ngModel]="dateTo" (ngModelChange)="onToChange($event)" [min]="dateFrom || undefined"
               class="w-[9.5rem] text-xs py-2 pl-2.5 pr-1 rounded-xl border border-slate-200 dark:border-slate-700
                      bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 outline-none
                      focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 transition-all" />
      </div>
      <button *ngIf="dateFrom || dateTo" type="button" (click)="clear()"
              class="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg
                     hover:bg-slate-100 dark:hover:bg-slate-800 transition-all focus:outline-none" title="Clear date filter">
        <i class="pi pi-times text-xs"></i>
      </button>
    </div>
  `,
})
export class DateRangeFilterComponent {
  @Input() dateFrom: string | null = null;
  @Input() dateTo: string | null = null;
  @Output() rangeChange = new EventEmitter<DateRange>();

  onFromChange(v: string) {
    this.dateFrom = v || null;
    this.rangeChange.emit({ dateFrom: this.dateFrom, dateTo: this.dateTo });
  }
  onToChange(v: string) {
    this.dateTo = v || null;
    this.rangeChange.emit({ dateFrom: this.dateFrom, dateTo: this.dateTo });
  }
  clear() {
    this.dateFrom = null;
    this.dateTo = null;
    this.rangeChange.emit({ dateFrom: null, dateTo: null });
  }
}
