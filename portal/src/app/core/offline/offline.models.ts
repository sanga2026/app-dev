/** Shapes used by the Offline counter. See docs/offline-mode.md. */

export type OfflineKind = 'DEPOSIT' | 'LOAN_REPAYMENT';

/**
 * Local life of an entry on this PC:
 *  WAITING  — taken, not yet accepted by the server
 *  POSTED   — in the books
 *  REVIEW   — the server could not post it as taken; a manager will settle it
 *  REJECTED — a manager decided it will not be posted
 *  REFUSED  — the server refused the entry itself (bad data); it cannot be sent
 */
export type OfflineLocalStatus = 'WAITING' | 'POSTED' | 'REVIEW' | 'REJECTED' | 'REFUSED';

export interface OfflineEntry {
  id: string;
  userId: string;
  bankId: string;
  branchId: string;
  kind: OfflineKind;
  /** What the person picked: a pigmy collection is a DEPOSIT into a pigmy account. */
  label: 'DEPOSIT' | 'PIGMY' | 'LOAN_REPAYMENT';
  accountNumber: string;
  customerName: string | null;
  amount: number;
  note: string | null;
  takenAt: string;
  provisionalNo: string;
  deviceId: string;
  status: OfflineLocalStatus;
  attempts: number;
  lastError: string | null;
  postedFor: string | null;
  problem: string | null;
  sentAt: string | null;
  /** Shown at the counter when it was taken, for the receipt. */
  balanceShown: number | null;
  balanceAsOf: string | null;
}

/** Who may use the counter on this PC, saved at sign-in while online. */
export interface OfflinePass {
  userId: string;
  name: string;
  bankId: string;
  bankName: string | null;
  branchId: string;
  branchName: string | null;
  branchCode: string | null;
  canDeposit: boolean;
  canRepay: boolean;
  canReview: boolean;
  maxDays: number;
  savedAt: string;
  validUntil: string;
}

export interface SnapshotAccount {
  accountNumber: string;
  accountType: string;
  balance: number;
  maximumBalance: number | null;
  customerNumber: string | null;
  name: string | null;
  localizedNames: Record<string, Record<string, string>> | null;
}

export interface SnapshotLoan {
  accountNumber: string;
  loanNumber: string | null;
  due: number;
  customerNumber: string | null;
  name: string | null;
  localizedNames: Record<string, Record<string, string>> | null;
}

export interface OfflineSnapshot {
  takenAt: string;
  maxDays: number;
  branch: { name: string | null; code: string | null };
  bank: { name: string | null };
  accounts: SnapshotAccount[];
  loans: SnapshotLoan[];
}

export interface SyncSummary {
  at: string;
  posted: number;
  review: number;
  refused: number;
}
