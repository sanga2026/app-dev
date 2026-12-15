import { EntityManager } from 'typeorm';
import { CodedBadRequestException } from '../../common/utils/coded-exception.util';
import {
  GlAccountEntity,
  GlAccountKind,
} from '../general-ledger/entities/gl-account.entity';

/** A deduction as stored on the loan: head + amount, nothing else. */
export interface LoanDeduction {
  glAccountId: string;
  amount: number;
}

/** The same, with the head resolved for posting and for display. */
export interface ResolvedLoanDeduction extends LoanDeduction {
  code: number;
  name: string;
}

/**
 * Which heads a disbursement may hold money back into — and, far more
 * importantly, which it may not.
 *
 * A CONTROL head's balance IS the sum of the member accounts beneath it, so
 * crediting one from a loan deduction breaks that identity permanently and
 * reconciliation then reports a difference nothing in the app can heal. This
 * is the same rule the manual voucher enforces (see
 * VoucherApprovalService.validate()); it is repeated here because this is a
 * second, independent way to reach the ledger, and a rule enforced on only
 * one of two paths is not enforced at all.
 *
 * Cash in Hand is excluded for a different reason: the disbursement moves no
 * cash — it credits the member's savings account — so a deduction crediting
 * the drawer would claim banknotes arrived that nobody handed over.
 */
export function deductionHeadsQuery(mgr: EntityManager, bankId: string) {
  return mgr
    .createQueryBuilder(GlAccountEntity, 'a')
    .where('a."bankId" = :bankId', { bankId })
    .andWhere('a.deleted_at IS NULL')
    .andWhere('a."isActive" = true')
    .andWhere('a.kind = :kind', { kind: GlAccountKind.STANDARD })
    .andWhere('(a."systemKey" IS NULL OR a."systemKey" <> :cash)', {
      cash: 'CASH_IN_HAND',
    });
}

/**
 * Validate what the branch chose and resolve each head for posting.
 *
 * Everything here is checked against the database rather than trusted from
 * the request: the head must belong to THIS bank, be live, and be one the
 * query above would have offered in the first place. A client that posts a
 * head id it was never shown gets the same refusal as one that posts a
 * control head deliberately.
 */
export async function resolveLoanDeductions(
  mgr: EntityManager,
  bankId: string,
  raw: unknown,
): Promise<ResolvedLoanDeduction[]> {
  if (raw == null) return [];
  if (!Array.isArray(raw)) {
    throw new CodedBadRequestException(
      'LOANS.DEDUCTIONS_INVALID',
      'Deductions must be a list of ledger heads and amounts.',
    );
  }
  if (raw.length === 0) return [];

  const items = raw as LoanDeduction[];
  const amounts = items.map((d) => Number(d?.amount));
  if (amounts.some((a) => !Number.isFinite(a) || a <= 0)) {
    throw new CodedBadRequestException(
      'LOANS.DEDUCTION_AMOUNT_INVALID',
      'Every deduction needs an amount greater than zero.',
    );
  }

  const ids = items.map((d) => d?.glAccountId);
  if (ids.some((id) => !id)) {
    throw new CodedBadRequestException(
      'LOANS.DEDUCTION_HEAD_REQUIRED',
      'Every deduction needs a ledger head — pick one for each amount.',
    );
  }
  // The same head twice would post two lines to it and read as a mistake on
  // the statement. One row per head, with the amounts added up by the person
  // entering them, is what the branch means.
  const unique = new Set(ids);
  if (unique.size !== ids.length) {
    throw new CodedBadRequestException(
      'LOANS.DEDUCTION_HEAD_DUPLICATED',
      'The same ledger head is listed twice — combine those into one line.',
    );
  }

  const heads = await deductionHeadsQuery(mgr, bankId)
    .andWhere('a.id IN (:...ids)', { ids: [...unique] })
    .getMany();
  const byId = new Map(heads.map((h) => [h.id, h]));

  const missing = [...unique].filter((id) => !byId.has(id));
  if (missing.length) {
    // Deliberately does not distinguish "no such head", "another bank's
    // head", "retired" or "control head" in the message: naming which one it
    // is would confirm the existence of heads outside the caller's bank.
    throw new CodedBadRequestException(
      'LOANS.DEDUCTION_HEAD_NOT_POSTABLE',
      `${missing.length === 1 ? 'One of the deductions is' : `${missing.length} of the deductions are`} `
        + 'on a ledger head this branch cannot post to. Member-account heads and Cash in Hand '
        + 'are not available here — pick a fund, fee or income head instead.',
      { count: missing.length },
    );
  }

  return items.map((d) => {
    const head = byId.get(d.glAccountId)!;
    return {
      glAccountId: d.glAccountId,
      amount: Number(Number(d.amount).toFixed(2)),
      code: head.code,
      name: head.nameEn,
    };
  });
}

/** What the deductions come to, to two paise-accurate places. */
export function totalDeductions(deductions: LoanDeduction[]): number {
  return Number(
    deductions.reduce((sum, d) => sum + Number(d.amount), 0).toFixed(2),
  );
}
