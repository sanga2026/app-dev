import { Component, Input, EventEmitter, Output, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormArray, FormGroup, FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { SearchSelectComponent, SearchSelectOption } from '../search-select/search-select.component';
import { DigitsOnlyDirective } from '../../../directives/digits-only.directive';
import { AppValidators } from '../../../../core/utils/app-validators.util';
import { getFieldErrorMessage } from '../../../utils/validation.util';
import { DROPDOWN_OPTIONS } from '../../../constants/dropdown-options.constant';
import { enumSelectOptions } from '../../../utils/select-options.util';
import { TranslitPreviewComponent } from '../translit-preview/translit-preview.component';
import { TransliterationService } from '../../../../core/services/transliteration.service';

/**
 * Nominee editor for a bank account — deliberately modeled on
 * app-loan-guarantors-input (same add/remove UX, same name/phone
 * validators, same per-field error display), shared across the "Open New
 * Account" form and the account-detail edit flow so the two never drift
 * apart. Each row is First/Middle/Last name + optional phone + a mandatory
 * Relationship — unlike a guarantor's guaranteedAmount, there's no
 * cross-row sum to validate here, only the per-account "at least one
 * nominee" rule (mirrored here for live UX; the REAL enforcement is
 * server-side, see AccountsService.create()/updateNominees()).
 */
@Component({
  selector: 'app-account-nominees-input',
  standalone: true,
  imports: [TranslitPreviewComponent, CommonModule, ReactiveFormsModule, TranslateModule, SearchSelectComponent, DigitsOnlyDirective],
  templateUrl: './account-nominees-input.component.html',
})
export class AccountNomineesInputComponent {
  @Input({ required: true }) formArray!: FormArray;
  /** True for NOMINEE_REQUIRED_ACCOUNT_TYPES — every other type has no
   * nominee concept at all and never shows this component in the first
   * place (see account-type-options.constant.ts's NOMINEE_REQUIRED_TYPES). */
  @Input() mandatory = true;
  @Input() disabled = false;
  @Output() rowsChanged = new EventEmitter<void>();

  private readonly translate = inject(TranslateService);
  readonly countryCodeOptions: SearchSelectOption[] = DROPDOWN_OPTIONS.COUNTRY_CODES;

  // A getter, NOT a field initializer — translate.instant() inside
  // enumSelectOptions() would otherwise resolve once, at construction time,
  // before translations may have finished loading, and never update again
  // (see feedback_bg_agent_i18n_field_initializer_bug in project memory).
  // customer-accounts.component.ts's own nomineeRelationshipOptions uses the
  // exact same getter pattern for this reason.
  get relationshipOptions(): SearchSelectOption[] {
    return enumSelectOptions(
      this.translate,
      'ACCOUNTS',
      ['SPOUSE', 'SON', 'DAUGHTER', 'FATHER', 'MOTHER', 'SIBLING', 'OTHER'],
      (v) => `NOMINEE_${v}`,
    );
  }

  constructor(private readonly fb: FormBuilder) {}

  addRow(seed?: any) {
    if (this.disabled) return;
    this.formArray.push(buildNomineeRow(this.fb, seed));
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
      return this.translate.instant('ACCOUNTS.NOMINEES.PHONE_ERROR');
    }
    if ((field === 'firstName' || field === 'middleName' || field === 'lastName') && c?.errors?.['pattern']) {
      return this.translate.instant('ACCOUNTS.NOMINEES.NAME_ERROR');
    }
    return getFieldErrorMessage(c, label, this.translate);
  }

  /** Keeps the share field to at most 3 digits before the decimal point —
   * 100 is the largest legal share, so anything longer is a typo (a stray
   * extra 0). `maxlength` does nothing on <input type="number">, so the cap
   * has to be applied on input: the raw text is trimmed to 3 integer digits
   * (plus up to 2 decimals) and the trimmed value is written straight back,
   * so the user sees the correction immediately rather than typing "10000"
   * and only finding out at submit. Values above 100 are still flagged by
   * the row's own Validators.max — this only stops the field growing
   * unboundedly wide. */
  capShare(row: FormGroup, event: Event) {
    const input = event.target as HTMLInputElement;
    const raw = input.value ?? '';
    if (raw === '') return;
    const match = raw.match(/^(\d{0,3})(?:\.(\d{0,2}))?/);
    const capped = match
      ? match[1] + (match[2] !== undefined ? '.' + match[2] : '')
      : raw.slice(0, 3);
    if (capped !== raw) {
      input.value = capped;
      row.get('sharePercentage')?.setValue(capped === '' ? null : Number(capped));
    }
  }

  /** Running total of every row's share — must land on exactly 100%, the
   * nominee counterpart of the guarantor editor's sum-must-equal-the-loan-
   * amount check (see AccountsService.assertNomineeSharesTotal100(), which
   * is the real gate; this only mirrors it live). */
  get totalShare(): number {
    return this.rows.reduce((sum, r) => sum + (Number(r.get('sharePercentage')?.value) || 0), 0);
  }

  /** Only meaningful once there's at least one row — an empty list's
   * "mismatch" is really the separate "mandatory, none added yet" case the
   * template handles on its own. */
  get shareMismatch(): boolean {
    if (this.rows.length === 0) return false;
    return Math.abs(this.totalShare - 100) > 0.01;
  }

  get remainingShare(): number {
    return 100 - this.totalShare;
  }

  get remainingShareAbs(): number {
    return Math.abs(this.remainingShare);
  }

  /** Splits the remaining share evenly across every row — the one-click fix
   * for the overwhelmingly common "two nominees, 50/50" / "three-way split"
   * case, so staff never have to work out 33.33/33.33/33.34 by hand. Any
   * rounding remainder lands on the LAST row so the total is exactly 100. */
  splitEvenly() {
    if (this.disabled || this.rows.length === 0) return;
    const each = Math.floor((100 / this.rows.length) * 100) / 100;
    this.rows.forEach((row, i) => {
      const value = i === this.rows.length - 1
        ? Number((100 - each * (this.rows.length - 1)).toFixed(2))
        : each;
      row.get('sharePercentage')?.setValue(value);
      row.get('sharePercentage')?.markAsDirty();
    });
  }
}

/** Same phoneCode/phoneNumber split as loan-guarantors-input's
 * splitGuarantorPhone() — the inverse of mapNomineeRowsForSubmit()'s own
 * combine step. Exported so account-detail.component.ts's edit form (seeded
 * from already-loaded nominee data, not a fresh empty row) builds identical
 * rows via buildNomineeRow() rather than drifting out of sync. */
function splitNomineePhone(stored: string | null | undefined): { phoneCode: string; phoneNumber: string } {
  const value = (stored ?? '').trim();
  const codes = DROPDOWN_OPTIONS.COUNTRY_CODES.map((o) => o.value).sort((a, b) => b.length - a.length);
  const match = codes.find((code) => value.startsWith(code));
  return match
    ? { phoneCode: match, phoneNumber: value.slice(match.length) }
    : { phoneCode: codes[0] ?? '+91', phoneNumber: value.replace(/\D/g, '') };
}

/** One nominee row's FormGroup, identical wherever a nominee form is built
 * (this component's own addRow(), and account-detail.component.ts's
 * openEditNomineesModal(), which seeds from already-loaded account data
 * rather than adding a fresh blank row). */
export function buildNomineeRow(fb: FormBuilder, n?: any): FormGroup {
  const { phoneCode, phoneNumber } = splitNomineePhone(n?.phoneNumber);
  return fb.group({
    firstName: [n?.firstName ?? '', [Validators.required, Validators.pattern(AppValidators.FIRST_NAME_REGEX), Validators.maxLength(100)]],
    middleName: [n?.middleName ?? '', [Validators.pattern(AppValidators.MIDDLE_NAME_REGEX), Validators.maxLength(100)]],
    lastName: [n?.lastName ?? '', [Validators.required, Validators.pattern(AppValidators.LAST_NAME_REGEX), Validators.maxLength(100)]],
    phoneCode: [phoneCode, Validators.required],
    phoneNumber: [phoneNumber, Validators.pattern(AppValidators.MOBILE_REGEX)],
    relationship: [n?.relationship ?? '', Validators.required],
    // Mandatory, like the guarantor row's own guaranteedAmount — the
    // cross-row "must total 100%" rule lives in the component/service, but
    // each individual row still has to state a real share of its own.
    sharePercentage: [n?.sharePercentage ?? null, [Validators.required, Validators.min(0.01), Validators.max(100)]],
  });
}

/** Transforms this component's FormArray.getRawValue() rows into the shape
 * AccountNomineeDto actually accepts on the wire — every consumer
 * (customer-accounts, account-detail) calls this identically rather than
 * each re-deriving the phoneCode+phoneNumber combine step itself. Mirrors
 * mapGuarantorRowsForSubmit() exactly. */
export function mapNomineeRowsForSubmit(
  rows: any[],
  translit?: TransliterationService,
): {
  firstName: string; middleName?: string; lastName: string; phoneNumber?: string;
  relationship: string; sharePercentage: number;
  localizedNames?: Record<string, Record<string, string>>;
}[] {
  return rows.map((r) => {
    const digits = (r.phoneNumber ?? '').trim();
    return {
      firstName: r.firstName,
      middleName: r.middleName || undefined,
      lastName: r.lastName,
      phoneNumber: digits ? `${r.phoneCode ?? '+91'}${digits}` : undefined,
      relationship: r.relationship,
      sharePercentage: Number(r.sharePercentage),
      // The nominee's name in the society's script, saved BESIDE the Latin —
      // it is the nominee's name that has to be read out when a claim is made.
      localizedNames: localizedNamesFor(r, translit),
    };
  });
}

/**
 * The script form of one person's name, or undefined when there is none.
 *
 * Shared by the nominee and guarantor mappers: both capture exactly the three
 * name fields, and both must save the script form alongside the Latin rather
 * than instead of it.
 */
export function localizedNamesFor(
  row: { firstName?: string; middleName?: string; lastName?: string },
  translit?: TransliterationService,
): Record<string, Record<string, string>> | undefined {
  const script = translit?.script;
  if (!script || !translit.active) return undefined;
  const out: Record<string, string> = {};
  for (const field of ['firstName', 'middleName', 'lastName'] as const) {
    const typed = row[field];
    if (!typed) continue;
    const converted = translit.preview(String(typed));
    if (converted) out[field] = converted;
  }
  return Object.keys(out).length ? { [script]: out } : undefined;
}
