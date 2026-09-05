import { Component, Input, forwardRef, inject, OnInit, OnChanges, SimpleChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { SearchSelectComponent, SearchSelectOption } from '../search-select/search-select.component';

export type TenureUnit = 'DAYS' | 'WEEKS' | 'MONTHS' | 'QUARTERS';

/**
 * A due-date/maturity-date field that can be filled in EITHER way — "12
 * months from today" or "27 Jan 2027 exactly" — because different staff
 * (and different real-world situations: a round-number product tenure vs
 * matching a customer's specific requested date) naturally think in
 * whichever one fits. Whichever mode is active, this always emits a single
 * resolved yyyy-mm-dd string — every caller (loan application, deposit
 * open/edit, deposit renewal) only ever has to deal with one date value
 * downstream, exactly as if a plain `<input type="date">` had been used.
 *
 * DURATION mode's calendar-month/quarter math intentionally mirrors
 * customer-accounts.component.ts's old computedDueDate() (now superseded
 * here) and loan-interest.util.ts's computeLoanDueDate() — same "N months
 * from today, same day-of-month" arithmetic used everywhere else in this
 * app that adds a month-based tenure to a date.
 *
 * A prefilled external value (editing an existing record) always lands in
 * DATE mode showing that literal date — there's no way to reverse-engineer
 * which duration+unit combination (if any) originally produced it.
 */
@Component({
  selector: 'app-tenure-or-date-input',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, SearchSelectComponent],
  templateUrl: './tenure-or-date-input.component.html',
  providers: [
    { provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => TenureOrDateInputComponent), multi: true },
  ],
})
export class TenureOrDateInputComponent implements ControlValueAccessor, OnInit, OnChanges {
  private readonly translate = inject(TranslateService);

  /** Floor for DATE mode's native picker — a tenure/maturity almost always
   * has to be at least tomorrow. */
  @Input() minDate: string | null = null;
  @Input() allowedUnits: TenureUnit[] = ['DAYS', 'WEEKS', 'MONTHS', 'QUARTERS'];
  @Input() defaultUnit: TenureUnit = 'MONTHS';
  @Input() disabled = false;

  /** A caller-driven suggestion (e.g. a product's own defaultTenureMonths)
   * to seed DURATION mode with the moment it becomes available — NOT the
   * same thing as writeValue() prefilling an EXISTING date (see this
   * class's own doc comment on why those two cases render differently).
   * Only takes effect while the control is still "fresh" (see
   * hasExternalValue below) — it's a starting suggestion, not something
   * that should silently clobber a value the user (or a genuine record
   * being edited) already put here. */
  @Input() initialDurationValue: number | null = null;
  @Input() initialDurationUnit: TenureUnit | null = null;

  mode: 'DURATION' | 'DATE' = 'DURATION';
  durationValue: number | null = null;
  durationUnit: TenureUnit = 'MONTHS';
  dateValue: string | null = null;

  /** True once writeValue() has landed a real (non-null) value — i.e. this
   * is genuinely editing an existing record, not a fresh create-form
   * control. Gates initialDurationValue so a product's default tenure only
   * ever seeds a BLANK field, never overwrites a real prefilled date. */
  private hasExternalValue = false;

  private onChange: (v: string | null) => void = () => {};
  private onTouchedFn: () => void = () => {};

  ngOnInit() {
    this.durationUnit = this.allowedUnits.includes(this.defaultUnit) ? this.defaultUnit : this.allowedUnits[0];
  }

  ngOnChanges(changes: SimpleChanges) {
    // A caller can swap `allowedUnits`/`defaultUnit` on an ALREADY-mounted
    // instance — e.g. switching the selected loan product from a
    // Daily-accrual one to a Monthly one without the surrounding *ngIf ever
    // destroying/recreating this component — so ngOnInit()'s one-time
    // `durationUnit` derivation never reruns. Left alone, `durationUnit`
    // stays whatever the FIRST product resolved to, which may no longer be
    // in the new `unitOptions` list at all: the bound app-search-select then
    // shows nothing selected (just its placeholder) even though a real,
    // just-stale value is still sitting underneath.
    if (changes['allowedUnits'] && !changes['allowedUnits'].firstChange && !this.allowedUnits.includes(this.durationUnit)) {
      this.durationUnit = this.allowedUnits.includes(this.defaultUnit) ? this.defaultUnit : this.allowedUnits[0];
      if (this.mode === 'DURATION') this.emit();
    }
    if (changes['initialDurationValue'] && this.initialDurationValue != null && !this.hasExternalValue) {
      this.mode = 'DURATION';
      this.durationValue = this.initialDurationValue;
      if (this.initialDurationUnit) this.durationUnit = this.initialDurationUnit;
      // Deferred: on a freshly-created instance, ngOnChanges can run before
      // Angular's forms machinery has called registerOnChange() on this CVA
      // (no guaranteed order between a component's own lifecycle hooks and
      // a co-located FormControlName directive's setup) — calling emit()
      // synchronously here would silently call the still-default no-op
      // onChange and never actually reach the FormControl. Queuing as a
      // microtask lets the current creation tick (registerOnChange included)
      // finish first.
      Promise.resolve().then(() => this.emit());
    }
  }

  get unitOptions(): SearchSelectOption[] {
    const labels: Record<TenureUnit, string> = {
      DAYS: this.translate.instant('COMMON.TENURE_INPUT.UNIT_DAYS'),
      WEEKS: this.translate.instant('COMMON.TENURE_INPUT.UNIT_WEEKS'),
      MONTHS: this.translate.instant('COMMON.TENURE_INPUT.UNIT_MONTHS'),
      QUARTERS: this.translate.instant('COMMON.TENURE_INPUT.UNIT_QUARTERS'),
    };
    return this.allowedUnits.map((u) => ({ value: u, label: labels[u] }));
  }

  /** The single resolved yyyy-mm-dd this component ever emits, whichever
   * mode produced it. */
  get resolvedDate(): string | null {
    if (this.mode === 'DATE') return this.dateValue;
    if (!this.durationValue || this.durationValue <= 0) return null;
    const now = new Date();
    let d: Date;
    switch (this.durationUnit) {
      case 'DAYS':
        d = new Date(now.getTime() + this.durationValue * 86400000);
        break;
      case 'WEEKS':
        d = new Date(now.getTime() + this.durationValue * 7 * 86400000);
        break;
      case 'QUARTERS':
        d = new Date(now.getFullYear(), now.getMonth() + this.durationValue * 3, now.getDate());
        break;
      default: // MONTHS
        d = new Date(now.getFullYear(), now.getMonth() + this.durationValue, now.getDate());
    }
    return d.toISOString().slice(0, 10);
  }

  /** DURATION mode's own live "≈ 27 Jan 2027" preview — DATE mode needs no
   * such preview, the picked date already reads for itself. */
  get resolvedDatePreview(): string | null {
    if (this.mode !== 'DURATION' || !this.resolvedDate) return null;
    return new Date(this.resolvedDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  setMode(m: 'DURATION' | 'DATE') {
    if (this.mode === m) return;
    this.mode = m;
    this.emit();
  }

  onDurationInputChange() {
    this.emit();
  }

  onDateInputChange(v: string) {
    this.dateValue = v || null;
    this.emit();
  }

  private emit() {
    this.onChange(this.resolvedDate);
    this.onTouchedFn();
  }

  writeValue(v: string | null): void {
    this.hasExternalValue = !!v;
    if (v) {
      this.mode = 'DATE';
      this.dateValue = v ? new Date(v).toISOString().slice(0, 10) : null;
      return;
    }
    // A null write (e.g. a fresh control bound to an as-yet-unset
    // formControlName) — deliberately does NOT touch durationValue: on a
    // brand-new component instance (every create-modal in this app tears
    // down and recreates its form via *ngIf on open/close, so there's no
    // stale value to worry about carrying over) this is already null from
    // the class field. Clobbering it here would also erase whatever
    // ngOnChanges's initialDurationValue seed set — writeValue() and
    // ngOnChanges() can both fire during the same creation tick with no
    // guaranteed order between them, and the seed must survive either order.
    this.mode = 'DURATION';
    this.dateValue = null;
  }
  registerOnChange(fn: (v: string | null) => void): void { this.onChange = fn; }
  registerOnTouched(fn: () => void): void { this.onTouchedFn = fn; }
  setDisabledState(isDisabled: boolean): void { this.disabled = isDisabled; }
}
