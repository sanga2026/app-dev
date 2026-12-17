import { Pipe, PipeTransform, inject } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';

/** The parts of a form this helper needs. */
export interface FormTextSource {
  code?: string | null;
  isStandard?: boolean;
  name: string;
  description?: string | null;
}

/**
 * Standard forms are stored with English names and descriptions. On a
 * Kannada or Hindi screen show the translated text from DOCS.STD.<code>,
 * but only while the stored text is still the delivered English one — if the
 * platform renamed a standard form, its own wording wins.
 */
/** The English wording each standard form is delivered with (seed 42). */
const DELIVERED: Record<string, { name: string; desc: string }> = {
  STD_PASSBOOK: { name: 'Passbook', desc: 'Passbook-size pages with every entry from account opening.' },
  STD_ACCOUNT_STATEMENT: { name: 'Account statement', desc: 'A4 statement for a chosen period with opening and closing balance.' },
  STD_LOAN_STATEMENT: { name: 'Loan statement', desc: 'Loan details with every repayment, split into interest and principal.' },
  STD_ACCOUNT_SUMMARY: { name: 'Account summary', desc: "All of a customer's accounts and balances on one page." },
  STD_INTEREST_CERTIFICATE: { name: 'Interest certificate', desc: 'Interest earned on a deposit in a financial year (for income tax).' },
  STD_FD_CERTIFICATE: { name: 'Fixed deposit receipt', desc: 'Deposit receipt with amount in words, rate, term and maturity value.' },
  STD_LOAN_INTEREST_CERTIFICATE: { name: 'Loan interest certificate', desc: 'Interest and principal paid on a loan in a financial year.' },
  STD_BALANCE_CONFIRMATION: { name: 'Balance confirmation', desc: 'Letter confirming the balance of an account on a date.' },
  STD_CUSTOMER_LETTER: { name: 'Letter to a customer', desc: 'A plain letter on the bank letterhead — a starting point for your own letters.' },
};

export function formText(t: TranslateService, f: FormTextSource | null | undefined, part: 'name' | 'description'): string {
  if (!f) return '';
  const stored = (part === 'name' ? f.name : f.description) ?? '';
  const delivered = f.isStandard && f.code ? DELIVERED[f.code] : undefined;
  if (!delivered) return stored;
  if ((part === 'name' ? delivered.name : delivered.desc).trim() !== stored.trim()) return stored;
  const key = `DOCS.STD.${f.code}.${part === 'name' ? 'NAME' : 'DESC'}`;
  const shown = t.instant(key);
  return typeof shown === 'string' && shown && shown !== key ? shown : stored;
}

@Pipe({ name: 'formText', standalone: true, pure: false })
export class FormTextPipe implements PipeTransform {
  private readonly t = inject(TranslateService);
  transform(f: FormTextSource | null | undefined, part: 'name' | 'description' = 'name'): string {
    return formText(this.t, f, part);
  }
}
