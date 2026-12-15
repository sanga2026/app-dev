import { Component, Input, EventEmitter, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  FormArray,
  FormBuilder,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import {
  SearchSelectComponent,
  SearchSelectOption,
} from '../search-select/search-select.component';

/**
 * Extra amounts held back from a loan and credited to the society's own
 * ledger heads — a building fund, a welfare fund, an admission fee.
 *
 * Processing fee and share credit are the two the product itself knows about;
 * every society has more, and which ones exist is theirs to decide. So the
 * row names a HEAD rather than a fixed field, picked from the bank's own
 * chart through the same searchable select used everywhere else.
 *
 * Shared between Apply for Loan and Approve & Disburse so the add/remove/
 * running-total behaviour exists once. What the picker offers is decided by
 * the server (see loan-deduction.util.ts) — member-account heads and Cash in
 * Hand are never in the list, and a head sent that was not offered is refused
 * at the API regardless of what this component allowed.
 */
@Component({
  selector: 'app-loan-deductions-input',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, TranslateModule, SearchSelectComponent],
  templateUrl: './loan-deductions-input.component.html',
})
export class LoanDeductionsInputComponent {
  @Input({ required: true }) formArray!: FormArray;
  /** The bank's postable heads, already shaped for app-search-select. */
  @Input() headOptions: SearchSelectOption[] = [];
  /** The loan amount these come out of — drives the "leaves the borrower"
   *  figure. Null while no amount has been entered yet. */
  @Input() loanAmount: number | null | undefined = null;
  /** Already held back by the product's own rules, so the remaining figure
   *  tells the truth rather than counting only these rows. */
  @Input() otherHeldBack = 0;
  @Input() disabled = false;
  @Output() rowsChanged = new EventEmitter<void>();

  constructor(private readonly fb: FormBuilder) {}

  get rows(): FormGroup[] {
    return this.formArray.controls as FormGroup[];
  }

  addRow(seed?: { glAccountId?: string; amount?: number }) {
    if (this.disabled) return;
    this.formArray.push(buildDeductionRow(this.fb, seed));
    this.rowsChanged.emit();
  }

  removeRow(i: number) {
    if (this.disabled) return;
    this.formArray.removeAt(i);
    this.rowsChanged.emit();
  }

  /** What these rows come to. */
  get total(): number {
    return this.rows.reduce((sum, r) => sum + (Number(r.get('amount')?.value) || 0), 0);
  }

  /** What actually reaches the borrower once everything is held back. */
  get netToBorrower(): number {
    return Number(this.loanAmount ?? 0) - Number(this.otherHeldBack || 0) - this.total;
  }

  /** The one mistake worth showing live: holding back more than the loan. */
  get overdrawn(): boolean {
    return this.loanAmount != null && this.netToBorrower < 0;
  }

  /** A head chosen on two rows posts two lines to it and reads as an error on
   *  the statement — the server refuses it, so say so before submitting. */
  isDuplicate(i: number): boolean {
    const id = this.rows[i]?.get('glAccountId')?.value;
    if (!id) return false;
    return this.rows.some((r, j) => j < i && r.get('glAccountId')?.value === id);
  }

  get hasDuplicates(): boolean {
    return this.rows.some((_, i) => this.isDuplicate(i));
  }

  isInvalid(row: FormGroup, field: string): boolean {
    const c = row.get(field);
    return !!(c?.invalid && (c.dirty || c.touched));
  }
}

/** One head as /funding-context returns it. */
export interface DeductionHead {
  id: string;
  code: number;
  name: string;
  nameKn?: string | null;
  groupName?: string | null;
  groupNameKn?: string | null;
  /** Every language the head is known by, keyed by language code. */
  names?: Record<string, string> | null;
}

/**
 * Shape the bank's heads for the picker, the way Post a Voucher shapes its
 * own (see LedgerComponent.glOptions).
 *
 * Three things matter and all three were missing when this just sent
 * `code — name`:
 *
 *  - the head reads as "9 · Building Fund", not a truncated "9 — Building F…",
 *    which is why the row gives the picker its full width
 *  - the GROUP sits underneath it, because "Reserves and Funds" is what tells
 *    a teller they picked the right one out of several similarly-named heads
 *  - searchText carries EVERY name the head is known by, so a Kannada search
 *    finds a head whose English name is showing, and vice versa — the whole
 *    point of the society keeping both
 *
 * Defined here rather than in each modal so the two cannot drift.
 */
export function mapDeductionHeadOptions(
  heads: DeductionHead[] | null | undefined,
  lang: string,
): SearchSelectOption[] {
  const kn = (lang || '').toLowerCase().startsWith('kn');
  return (heads ?? []).map((h) => {
    const name = (kn && h.nameKn) || h.name;
    const group = (kn && h.groupNameKn) || h.groupName || '';
    const allNames = Object.values(h.names ?? {}).filter(Boolean).join(' ');
    return {
      value: h.id,
      label: `${h.code} \u00b7 ${name}`,
      sublabel: group,
      searchText: `${allNames || name} ${h.name} ${h.nameKn ?? ''} ${h.code}`.trim(),
    };
  });
}

/** One deduction row, shaped exactly as the API's LoanDeductionDto. */
export function buildDeductionRow(
  fb: FormBuilder,
  seed?: { glAccountId?: string; amount?: number },
): FormGroup {
  return fb.group({
    glAccountId: [seed?.glAccountId ?? null, Validators.required],
    amount: [seed?.amount ?? null, [Validators.required, Validators.min(0.01)]],
  });
}

/** The rows as the API wants them — dropped if either half is still blank, so
 *  a half-filled row the user abandoned never reaches the server. */
export function collectDeductions(
  formArray: FormArray,
): Array<{ glAccountId: string; amount: number }> {
  return (formArray.controls as FormGroup[])
    .map((r) => ({
      glAccountId: r.get('glAccountId')?.value,
      amount: Number(r.get('amount')?.value),
    }))
    .filter((d) => !!d.glAccountId && Number.isFinite(d.amount) && d.amount > 0);
}
