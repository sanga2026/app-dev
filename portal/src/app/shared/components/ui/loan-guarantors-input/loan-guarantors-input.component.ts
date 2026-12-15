import { Component, Input, EventEmitter, Output, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormArray, FormGroup, FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { SearchSelectComponent, SearchSelectOption } from '../search-select/search-select.component';
import { DigitsOnlyDirective } from '../../../directives/digits-only.directive';
import { AppValidators } from '../../../../core/utils/app-validators.util';
import { getFieldErrorMessage } from '../../../utils/validation.util';
import { DROPDOWN_OPTIONS } from '../../../constants/dropdown-options.constant';
import { TranslitPreviewComponent } from '../translit-preview/translit-preview.component';
import { TransliterationService } from '../../../../core/services/transliteration.service';
import { localizedNamesFor } from '../account-nominees-input/account-nominees-input.component';

/**
 * Surety/guarantor editor for a loan — shared across the loan-application
 * modals (customer-accounts, global-loans) AND the account-detail edit
 * flow, so the add/remove/running-total UX and the mandatory/sum-must-match
 * messaging only exist in one place. Each row is First/Middle/Last name +
 * optional phone + this guarantor's own share of the loan amount — the
 * REAL enforcement (mandatory unless Loan Against Deposit, sum must equal
 * the requested amount) happens server-side (see LoanGuarantorEntity's own
 * doc comment); this component only mirrors that rule live so staff catch
 * a mismatch before submitting, never as the actual gate.
 *
 * Name/phone fields use the exact same validators (AppValidators.
 * FIRST_NAME_REGEX/LAST_NAME_REGEX/MIDDLE_NAME_REGEX/MOBILE_REGEX) and the
 * same phoneCode+phoneNumber split (see customer-onboard-modal.component.ts)
 * as every other name/phone field in the app — a guarantor is a real
 * person, not a free-text note, so there's no reason it should be held to a
 * looser standard than a customer or staff member's own name/phone.
 */
@Component({
  selector: 'app-loan-guarantors-input',
  standalone: true,
  imports: [TranslitPreviewComponent, CommonModule, ReactiveFormsModule, TranslateModule, SearchSelectComponent, DigitsOnlyDirective],
  templateUrl: './loan-guarantors-input.component.html',
})
export class LoanGuarantorsInputComponent {
  @Input({ required: true }) formArray!: FormArray;
  /** The loan's own requested/sanctioned amount — guarantor amounts must sum
   * to exactly this. Null while the amount hasn't been entered yet. */
  @Input() totalAmount: number | null | undefined = null;
  /** False for LOAN_AGAINST_DEPOSIT — the linked deposit's lien already
   * covers the exposure, so guarantors are optional there. */
  @Input() mandatory = true;
  @Input() disabled = false;
  @Output() rowsChanged = new EventEmitter<void>();

  private readonly translate = inject(TranslateService);
  readonly countryCodeOptions: SearchSelectOption[] = DROPDOWN_OPTIONS.COUNTRY_CODES;

  constructor(private readonly fb: FormBuilder) {}

  addRow(seed?: any) {
    if (this.disabled) return;
    this.formArray.push(buildGuarantorRow(this.fb, seed));
    this.rowsChanged.emit();
  }

  removeRow(i: number) {
    if (this.disabled) return;
    this.formArray.removeAt(i);
    this.rowsChanged.emit();
  }

  get rows(): FormGroup[] {
    return this.formArray.controls as FormGroup[];
  }

  isInvalid(row: FormGroup, field: string): boolean {
    const c = row.get(field);
    return !!(c?.invalid && (c.dirty || c.touched));
  }

  errorMsg(row: FormGroup, field: string, label: string): string {
    const c = row.get(field);
    if (field === 'phoneNumber' && c?.errors?.['pattern']) {
      return this.translate.instant('LOAN_APPLICATION.GUARANTORS.PHONE_ERROR');
    }
    if ((field === 'firstName' || field === 'middleName' || field === 'lastName') && c?.errors?.['pattern']) {
      return this.translate.instant('LOAN_APPLICATION.GUARANTORS.NAME_ERROR');
    }
    return getFieldErrorMessage(c, label, this.translate);
  }

  get totalGuaranteed(): number {
    return this.rows.reduce((sum, r) => sum + (Number(r.get('guaranteedAmount')?.value) || 0), 0);
  }

  /** Only meaningful once there's at least one row AND a total amount to
   * compare against — an empty list's "mismatch" is really the separate
   * "mandatory, none added yet" case handled by the template directly. */
  get sumMismatch(): boolean {
    if (this.rows.length === 0 || this.totalAmount == null) return false;
    return Math.abs(this.totalGuaranteed - Number(this.totalAmount)) > 0.01;
  }

  get remaining(): number {
    return Number(this.totalAmount ?? 0) - this.totalGuaranteed;
  }

  get remainingAbs(): number {
    return Math.abs(this.remaining);
  }

}

/** Splits a stored "+919876543210"-shaped value back into the phoneCode/
 * phoneNumber pair the form's two separate controls need — the inverse of
 * mapGuarantorRowsForSubmit()'s own combine step. Falls back to the default
 * code with whatever digits are left when the value doesn't start with a
 * recognized code (e.g. a bare 10-digit number saved before this split
 * existed). Exported so account-detail.component.ts's own edit-guarantors
 * form (built independently of this component, since it has to seed from
 * already-loaded loan data rather than a fresh empty row) builds identical
 * rows via buildGuarantorRow() below rather than drifting out of sync. */
function splitGuarantorPhone(stored: string | null | undefined): { phoneCode: string; phoneNumber: string } {
  const value = (stored ?? '').trim();
  const codes = DROPDOWN_OPTIONS.COUNTRY_CODES.map((o) => o.value).sort((a, b) => b.length - a.length);
  const match = codes.find((code) => value.startsWith(code));
  return match
    ? { phoneCode: match, phoneNumber: value.slice(match.length) }
    : { phoneCode: codes[0] ?? '+91', phoneNumber: value.replace(/\D/g, '') };
}

/** One guarantor row's FormGroup, identical wherever a guarantor form is
 * built (this component's own addRow(), and account-detail.component.ts's
 * openEditGuarantorsModal(), which seeds from already-loaded loan data
 * rather than adding a fresh blank row). */
export function buildGuarantorRow(fb: FormBuilder, g?: any): FormGroup {
  const { phoneCode, phoneNumber } = splitGuarantorPhone(g?.phoneNumber);
  return fb.group({
    firstName: [g?.firstName ?? '', [Validators.required, Validators.pattern(AppValidators.FIRST_NAME_REGEX), Validators.maxLength(100)]],
    middleName: [g?.middleName ?? '', [Validators.pattern(AppValidators.MIDDLE_NAME_REGEX), Validators.maxLength(100)]],
    lastName: [g?.lastName ?? '', [Validators.required, Validators.pattern(AppValidators.LAST_NAME_REGEX), Validators.maxLength(100)]],
    phoneCode: [phoneCode, Validators.required],
    phoneNumber: [phoneNumber, Validators.pattern(AppValidators.MOBILE_REGEX)],
    guaranteedAmount: [g?.guaranteedAmount ?? null, [Validators.required, Validators.min(0.01)]],
  });
}

/** Transforms this component's FormArray.getRawValue() rows into the shape
 * LoanGuarantorDto actually accepts on the wire — every consumer
 * (customer-accounts, global-loans, account-detail) calls this identically
 * rather than each re-deriving the phoneCode+phoneNumber combine step
 * itself. Mirrors customer-onboard-modal.component.ts's own
 * `${val.phoneCode}${val.phoneNumber.trim()}` combine exactly. An empty
 * phoneNumber stays empty/omitted (it's an optional field) rather than
 * becoming a dangling "+91" with no digits after it. */
export function mapGuarantorRowsForSubmit(
  rows: any[],
  translit?: TransliterationService,
): {
  firstName: string; middleName?: string; lastName: string; phoneNumber?: string;
  guaranteedAmount: number;
  localizedNames?: Record<string, Record<string, string>>;
}[] {
  return rows.map((r) => {
    const digits = (r.phoneNumber ?? '').trim();
    return {
      firstName: r.firstName,
      middleName: r.middleName || undefined,
      lastName: r.lastName,
      phoneNumber: digits ? `${r.phoneCode ?? '+91'}${digits}` : undefined,
      guaranteedAmount: r.guaranteedAmount,
      // Saved beside the Latin, never instead of it — a guarantor is pursued
      // by name on a legal notice, which is written in the Latin form.
      localizedNames: localizedNamesFor(r, translit),
    };
  });
}
