import { AbstractControl } from '@angular/forms';
import { TranslateService } from '@ngx-translate/core';

/**
 * Turns a FormControl's current validation error into a message that names
 * the FIELD, not just "Required"/"Invalid" — e.g. "Bank Name is required"
 * rather than a bare "Required" that leaves the user to infer which field
 * (or why) from context. `fieldLabel` should be the same human-readable
 * label already shown next to the input (e.g. "Code", "Symbol", "Display
 * Name") so the message reads as a natural continuation of it.
 *
 * Only covers the handful of built-in Angular validators used for generic
 * "empty/too short/too long/out of range" cases. A field with its own
 * format-specific requirement (IFSC, PAN, GSTIN, a custom regex, password
 * complexity, etc.) should keep using its own dedicated, fully-specific
 * message for the `pattern`/custom-validator case instead of this
 * function's generic fallback — see e.g. BANKS.VALIDATION.IFSC_INVALID.
 */
export function getFieldErrorMessage(
  control: AbstractControl | null | undefined,
  fieldLabel: string,
  translate: TranslateService,
): string {
  const errors = control?.errors;
  if (!errors) return '';

  // Checked before `required` — a SearchSelectComponent with typed-but-
  // unresolved text is technically also `required`-invalid (its bound
  // value is null), but "X doesn't match anything" is far more useful to
  // the user than "X is required" when they can see they DID type
  // something.
  if (errors['noMatch']) {
    return translate.instant('VALIDATION.FIELD_NO_MATCH', { field: fieldLabel, value: errors['noMatch'].value });
  }
  if (errors['required']) {
    return translate.instant('VALIDATION.FIELD_REQUIRED', { field: fieldLabel });
  }
  if (errors['minlength']) {
    return translate.instant('VALIDATION.FIELD_MIN_LENGTH', { field: fieldLabel, min: errors['minlength'].requiredLength });
  }
  if (errors['maxlength']) {
    return translate.instant('VALIDATION.FIELD_MAX_LENGTH', { field: fieldLabel, max: errors['maxlength'].requiredLength });
  }
  if (errors['min']) {
    return translate.instant('VALIDATION.FIELD_MIN_VALUE', { field: fieldLabel, min: errors['min'].min });
  }
  if (errors['max']) {
    return translate.instant('VALIDATION.FIELD_MAX_VALUE', { field: fieldLabel, max: errors['max'].max });
  }
  if (errors['email']) {
    return translate.instant('VALIDATION.INVALID_EMAIL');
  }
  if (errors['futureDate']) {
    return translate.instant('VALIDATION.FIELD_FUTURE_DATE', { field: fieldLabel });
  }
  // Generic fallback for `pattern` and any other/custom validator — a field
  // with a more specific requirement than "wrong format" should override
  // this with its own dedicated message rather than relying on it.
  return translate.instant('VALIDATION.FIELD_INVALID', { field: fieldLabel });
}
