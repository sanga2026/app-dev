import { Component, Input, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

/**
 * "X of Y records" — every list page's API response already returns
 * meta.total (see e.g. CustomersService.findAll()'s `meta: { total, limit,
 * offset, hasMore }`), but only System Logs/System Jobs ever displayed it,
 * each with its own hand-duplicated markup. This is that markup, shared.
 * `loaded` is however many rows are actually in the page's array right now
 * (post-filter, so it drops correctly when a filter narrows the list before
 * the next page loads); `total` is the server's total for the CURRENT
 * filter set, not a lifetime count.
 *
 * Also owns the app-wide manual-refresh affordance — a small animated icon
 * button right after the count, present on every one of the ~35 list pages
 * that already render this component with zero extra markup on their part.
 * `showRefresh` defaults true so every existing call site picks it up
 * automatically; a consumer only needs to bind `(refresh)` to its own
 * fetch method (and optionally `[refreshing]` to its own loading flag, for
 * the spin animation) to make it live — set `showRefresh="false"` for the
 * rare page where a manual refresh genuinely makes no sense (e.g. this
 * component rendered inside a modal that's about to close anyway).
 */
@Component({
  selector: 'app-record-count',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  templateUrl: './record-count.component.html',
})
export class RecordCountComponent {
  @Input() loaded = 0;
  @Input() total = 0;
  @Input() recordLabel = 'COMMON.MISC.RECORDS';
  @Input() recordLabelSingular = 'COMMON.MISC.RECORD';
  @Input() showRefresh = true;
  @Input() refreshing = false;
  @Output() refresh = new EventEmitter<void>();
}
