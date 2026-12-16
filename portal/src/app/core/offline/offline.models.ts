/** Shapes used by offline mode. See docs/offline-mode.md. */

export type OfflineKind = 'DEPOSIT' | 'LOAN_REPAYMENT' | 'CUSTOMER' | 'ACCOUNT_OPEN';

/**
 * Local life of an entry on this PC:
 *  WAITING  — taken, not yet accepted by the server
 *  POSTED   — in the books / created
 *  REVIEW   — the server could not post it as taken; a manager will settle it
 *  REJECTED — a manager decided it will not be posted
 *  REFUSED  — the server refused the entry itself (bad data); it cannot be sent
 */
export type OfflineLocalStatus = 'WAITING' | 'POSTED' | 'REVIEW' | 'REJECTED' | 'REFUSED';

export type OfflineLabel = 'DEPOSIT' | 'PIGMY' | 'LOAN_REPAYMENT' | 'CUSTOMER' | 'ACCOUNT_OPEN';

export interface OfflineEntry {
  id: string;
  userId: string;
  bankId: string;
  branchId: string;
  kind: OfflineKind;
  label: OfflineLabel;
  /** Money entries; for an account opened offline, its temporary number. */
  accountNumber: string | null;
  customerName: string | null;
  amount: number | null;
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
  balanceShown: number | null;
  balanceAsOf: string | null;
  /** New customer / account opening: the body the screen would have sent. */
  payload?: Record<string, any> | null;
  /** Account opening for an existing customer. */
  customerId?: string | null;
  /** Account opening for a customer added offline: that entry's id. */
  customerRef?: string | null;
  /** Deposit into an account opened offline: that entry's id. */
  accountRef?: string | null;
  /** What the server created ({ customerNumber } / { accountNumber }). */
  result?: Record<string, any> | null;
}

/** Who may work offline on this PC, saved at sign-in while online. */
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
  canAddCustomer: boolean;
  canReview: boolean;
  maxDays: number;
  savedAt: string;
  validUntil: string;
}

export interface SnapshotCustomer {
  id: string;
  customerNumber: string | null;
  title: string | null;
  firstName: string;
  middleName: string | null;
  lastName: string;
  phoneNumber: string | null;
  city: string | null;
  village: string | null;
  kycStatus: string;
  isActive: boolean;
  isBlacklisted: boolean;
  localizedNames: Record<string, Record<string, string>> | null;
  customerCategory: string | null;
  governmentIdType: string | null;
}

export interface SnapshotAccount {
  id: string;
  customerId: string;
  status: string;
  productId: string | null;
  openedAt: string | null;
  accountNumber: string;
  accountType: string;
  balance: number;
  currentBalance: number;
  availableBalance: number;
  minimumBalance: number | null;
  maximumBalance: number | null;
  overdraftLimit: number | null;
  customerNumber: string | null;
  name: string | null;
}

export interface SnapshotLoan {
  loanId: string;
  loanAccountId: string;
  customerId: string;
  accountNumber: string;
  loanNumber: string | null;
  due: number;
  customerNumber: string | null;
  name: string | null;
}

export interface OfflineSnapshot {
  takenAt: string;
  maxDays: number;
  branch: { name: string | null; code: string | null };
  bank: { name: string | null };
  customers: SnapshotCustomer[];
  accounts: SnapshotAccount[];
  loans: SnapshotLoan[];
}

export interface SyncSummary {
  at: string;
  posted: number;
  review: number;
  refused: number;
}

/** Thrown back to a screen for something that can't be done offline. */
export const NEEDS_INTERNET = 'OFFLINE.NEEDS_INTERNET';
