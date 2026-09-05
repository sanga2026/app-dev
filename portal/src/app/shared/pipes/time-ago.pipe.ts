import { Pipe, PipeTransform } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { timeAgoParts } from '../utils/format.util';

/** "2026-07-24T10:00:00Z" -> "3m ago" translated into the active language.
 * Impure so it re-renders as time passes, matching the old plain-function
 * behavior this replaces (see [[timeAgoParts]]). */
@Pipe({ name: 'timeAgo', standalone: true, pure: false })
export class TimeAgoPipe implements PipeTransform {
  constructor(private translate: TranslateService) {}

  transform(iso: string | null | undefined): string {
    if (!iso) return '';
    const parts = timeAgoParts(iso);
    if (parts.literal) return parts.literal;
    return this.translate.instant(parts.key!, parts.params);
  }
}
