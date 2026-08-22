import { TranslateService } from '@ngx-translate/core';
import { SearchSelectOption } from '../components/ui/search-select/search-select.component';

/**
 * Builds app-search-select options for a fixed TypeScript enum whose
 * translation keys are `${prefix}.${value}` — the common case across the
 * app's static dropdowns (penalty types, frequencies, statuses, etc.).
 * Pass an explicit `keyOf` when a value doesn't map 1:1 onto its i18n key
 * segment (e.g. mixed case, or a key that differs from the stored value).
 */
export function enumSelectOptions(
  translate: TranslateService,
  prefix: string,
  values: string[],
  keyOf?: (v: string) => string,
): SearchSelectOption[] {
  return values.map((v) => ({ value: v, label: translate.instant(`${prefix}.${keyOf ? keyOf(v) : v}`) }));
}
