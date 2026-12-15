import { Pipe, PipeTransform, inject } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { canTransliterateTo, transliterate } from '../utils/transliterate.util';

/**
 * Reference text that has only ever been stored in English, shown in the
 * reader's script.
 *
 *   {{ town.name | localizedText }}      Bangalore -> ಬೆಂಗಳೂರು
 *   {{ doc.name | localizedText }}       Aadhaar Card -> ಆಧಾರ್ ಕಾರ್ಡ್
 *
 * Geography (country/state/town/village) and document types come from tables
 * with one English `name` column, so a Kannada branch reads a Kannada form
 * with English place names scattered through it. Until those tables carry
 * curated labels per language, sounding the name out is far better than
 * leaving it in a script the clerk may not read — and for the places that
 * matter it is not a guess at all, because their real Kannada names are in the
 * engine's dictionary (Bangalore is ಬೆಂಗಳೂರು, not a reading of the English).
 *
 * A pure pipe would be wrong here: the active language changes without the
 * input changing, exactly as with TimeAgoPipe.
 */
@Pipe({ name: 'localizedText', standalone: true, pure: false })
export class LocalizedTextPipe implements PipeTransform {
  private translate = inject(TranslateService);

  transform(text: string | null | undefined): string {
    if (!text) return '';
    const lang = this.translate.currentLang || this.translate.getDefaultLang();
    if (!canTransliterateTo(lang)) return text;
    return transliterate(text, lang);
  }
}
