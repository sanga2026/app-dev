import { Component, Input, Output, EventEmitter, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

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
  imports: [CommonModule, FormsModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './date-range-filter.component.html',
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
