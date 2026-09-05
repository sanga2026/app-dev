import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';

/**
 * A "must have already happened" date field (date of birth, joining date,
 * etc.) — an empty value is always valid (pair with Validators.required
 * separately if the field is mandatory). Compares by calendar date only, not
 * time-of-day, so today itself is still accepted; only a date that hasn't
 * happened yet is rejected. Mirrors the backend's IsPastDate() decorator
 * (is-bank-validated.decorator.ts) so client and server never disagree.
 */
export function notFutureDateValidator(): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    if (!control.value) return null;
    const parsed = new Date(control.value);
    if (Number.isNaN(parsed.getTime())) return null;
    const todayEnd = new Date();
    todayEnd.setHours(23, 59, 59, 999);
    return parsed.getTime() > todayEnd.getTime() ? { futureDate: true } : null;
  };
}

/** ISO `yyyy-MM-dd` for today — bind to a date `<input>`'s `[max]` so the
 * native picker itself can't offer a future date in the first place. */
export function todayIsoDate(): string {
  return new Date().toISOString().split('T')[0];
}
