import { Component, ChangeDetectionStrategy, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

/**
 * Page numbers for a server-paged list: "Showing 11–20 of 47" on the left,
 * ‹ 1 2 3 › on the right. The parent loads the page it is told to; this
 * only works out which pages to offer (at most 5 numbers, the current one
 * in the middle).
 */
@Component({
  selector: 'app-pager',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  templateUrl: './pager.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PagerComponent {
  /** 1-based. */
  @Input() page = 1;
  @Input() pageSize = 10;
  @Input() total = 0;
  @Input() disabled = false;
  @Output() pageChange = new EventEmitter<number>();

  get pages(): number { return Math.max(1, Math.ceil(this.total / this.pageSize)); }
  get from(): number { return this.total ? (this.page - 1) * this.pageSize + 1 : 0; }
  get to(): number { return Math.min(this.total, this.page * this.pageSize); }
  get numbers(): number[] {
    const n = this.pages;
    let start = Math.max(1, this.page - 2);
    const end = Math.min(n, start + 4);
    start = Math.max(1, end - 4);
    return Array.from({ length: end - start + 1 }, (_, i) => start + i);
  }
  go(p: number) {
    if (this.disabled || p < 1 || p > this.pages || p === this.page) return;
    this.pageChange.emit(p);
  }
}
