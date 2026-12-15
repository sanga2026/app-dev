import { FormGroup } from '@angular/forms';
import { TransliterationService } from '../../core/services/transliteration.service';

/** A form field holding free text a person typed. */
export type TransliterableField = string;

/**
 * The customer name and address fields, wherever a customer is captured.
 *
 * Only free text belongs here. A date, a phone number, an Aadhaar or anything
 * chosen from a dropdown is either already language-neutral or already
 * translated, and running it through a script converter would do real damage —
 * a mobile number is not a word.
 *
 * Shared by the onboarding modal and the customer detail page's edit form,
 * which capture exactly the same six fields; keeping one list means a member's
 * name cannot come out one way when created and another way when corrected.
 */
export const CUSTOMER_TRANSLITERABLE_FIELDS: TransliterableField[] = [
  'firstName',
  'middleName',
  'lastName',
  'guardianName',
  'addressLine1',
  'addressLine2',
];

/**
 * The name in the society's script, to be saved ALONGSIDE what was typed.
 *
 * Deliberately does NOT touch the form. An earlier version replaced each field
 * with the converted text, which threw the Latin away — and the Latin is what
 * customer search matches, what a cheque and an NEFT beneficiary line carry,
 * and what regulatory returns are filed in. Transliteration is lossy in both
 * directions, so nothing could reconstruct it afterwards.
 *
 * Returns null when there is nothing to add: the branch keeps names in English
 * only (see TransliterationService.useBranch), or the clerk typed in the script
 * directly — in which case the ordinary fields already hold it and a second
 * copy would say nothing new.
 */
export function collectLocalizedNames(
  svc: TransliterationService,
  form: FormGroup,
  fields: TransliterableField[] = CUSTOMER_TRANSLITERABLE_FIELDS,
): Record<string, Record<string, string>> | null {
  const script = svc.script;
  if (!script || !svc.active) return null;

  const localized: Record<string, string> = {};
  for (const field of fields) {
    const typed = form.get(field)?.value;
    if (!typed) continue;
    const converted = svc.preview(String(typed));
    if (converted) localized[field] = converted;
  }

  return Object.keys(localized).length ? { [script]: localized } : null;
}
