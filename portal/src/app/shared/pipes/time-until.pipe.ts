import { Pipe, PipeTransform } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { timeUntilParts } from '../utils/format.util';

/** Mirror of [[TimeAgoPipe]] for a future timestamp — "in 45m" translated
 * into the active language. Null/past input (nothing to forecast, or the
 * boundary already passed) returns null so callers can hide the line
 * entirely, matching the old [[timeUntilParts]] contract. */
@Pipe({ name: 'timeUntil', standalone: true, pure: false })
export class TimeUntilPipe implements PipeTransform {
  constructor(private translate: TranslateService) {}

  transform(iso: string | Date | null | undefined): string | null {
    const parts = timeUntilParts(iso);
    if (!parts) return null;
    if (parts.literal) return parts.literal;
    return this.translate.instant(parts.key!, parts.params);
  }
}
