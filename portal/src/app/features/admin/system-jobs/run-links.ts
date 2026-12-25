import { Router } from '@angular/router';

/**
 * Links from a job's Run details to the record it touched (2026-12-24):
 * the account (with its transactions tab, searched to the posting when the
 * run kept its reference) and the loan. Branch staff use their own account
 * page; head office and platform use the bank/branch one.
 */
export interface RunLine {
  id?: string;
  type?: string;
  accountId?: string | null;
  loanId?: string | null;
  txnReference?: string | null;
  bankId?: string | null;
  branchId?: string | null;
}

export function accountIdOf(d: RunLine): string | null {
  return d.accountId ?? (d.type !== 'LOAN' ? d.id ?? null : null);
}

export function openRunAccount(router: Router, ownBranchId: string | null, d: RunLine, from: string, showTxn = false): boolean {
  const id = accountIdOf(d);
  if (!id) return false;
  const queryParams: Record<string, string> = { from };
  if (showTxn) {
    queryParams['tab'] = 'TRANSACTIONS';
    if (d.txnReference) queryParams['search'] = d.txnReference;
  }
  if (ownBranchId || !d.bankId || !d.branchId) router.navigate(['/branch/accounts', id], { queryParams });
  else router.navigate(['/banks', d.bankId, 'branches', d.branchId, 'accounts', id], { queryParams });
  return true;
}

export function openRunLoan(router: Router, d: RunLine, from: string): boolean {
  const id = d.loanId ?? (d.type === 'LOAN' ? d.id : null);
  if (!id) return false;
  router.navigate(['/loans', id], { queryParams: { from } });
  return true;
}
