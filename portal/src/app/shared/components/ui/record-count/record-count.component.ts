import { Component, Input } from '@angular/core';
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
 */
@Component({
  selector: 'app-record-count',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  template: `
    <p *ngIf="total > 0" class="text-[10px] text-slate-400 dark:text-slate-500 font-medium whitespace-nowrap">
      {{ loaded }} {{ 'COMMON.MISC.OF' | translate }} {{ total }}
      {{ (total === 1 ? recordLabelSingular : recordLabel) | translate }}
    </p>
  `,
})
export class RecordCountComponent {
  @Input() loaded = 0;
  @Input() total = 0;
  @Input() recordLabel = 'COMMON.MISC.RECORDS';
  @Input() recordLabelSingular = 'COMMON.MISC.RECORD';
}
