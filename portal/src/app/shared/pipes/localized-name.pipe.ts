import { Pipe, PipeTransform, inject } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import {
  HasLocalizedNames, localizedField, localizedFullName,
} from '../utils/localized-name.util';

/**
 * A member's name in the language the reader is working in.
 *
 *   {{ customer | localizedName }}              full name
 *   {{ customer | localizedName:'firstName' }}  one field
 *
 * Falls back to the Latin name whenever the member has no version in that
 * language, which is most of them. Impure because it depends on the active
 * language, which changes without the record changing — the same reason
 * TimeAgoPipe is impure.
 */
@Pipe({ name: 'localizedName', standalone: true, pure: false })
export class LocalizedNamePipe implements PipeTransform {
  private translate = inject(TranslateService);

  transform(record: HasLocalizedNames | null | undefined, field?: string): string {
    const lang = this.translate.currentLang || this.translate.getDefaultLang();
    return field
      ? localizedField(record, field, lang)
      : localizedFullName(record, lang);
  }
}
