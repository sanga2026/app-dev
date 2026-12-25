import { GlGroupType } from './entities/gl-group.entity';
import { GlAccountKind } from './entities/gl-account.entity';

/**
 * The starting chart of accounts a bank is provisioned with.
 *
 * Copied from the live legacy system of Shri Adavisiddeshwar Urban Co-op.
 * Credit Society rather than from a textbook, because a cooperative credit
 * society's audited statement is not the RBI Schedule I-XII form used by
 * scheduled commercial banks — it is the two-column layout their auditor and
 * the Registrar already expect, and their group codes are historical
 * (1,2,3,4,12,136,140) rather than contiguous.
 *
 * Everything here is a starting point, not a fixture: a bank renames, adds
 * and retires heads freely afterwards. The only parts that must survive are
 * the `systemKey` values, which is exactly why posting rules resolve on those
 * rather than on names or codes.
 */

export interface SeedGroup {
  type: GlGroupType;
  code: number;
  nameEn: string;
  nameKn: string;
  displayOrder: number;
}

export interface SeedAccount {
  groupType: GlGroupType;
  groupCode: number;
  code: number;
  nameEn: string;
  nameKn: string;
  kind?: GlAccountKind;
  /** AccountType enum value whose customer balances roll up here. */
  controlAccountType?: string;
  systemKey?: string;
}

export const SEED_GROUPS: SeedGroup[] = [
  // ── Liabilities ─ their own codes and order ──────────────────────────
  { type: GlGroupType.LIABILITY, code: 1, nameEn: 'Share Capital', nameKn: 'ಶೇರ ಬಂಡವಾಳ', displayOrder: 10 },
  { type: GlGroupType.LIABILITY, code: 2, nameEn: 'Funds', nameKn: 'ನಿಧಿಗಳು', displayOrder: 20 },
  { type: GlGroupType.LIABILITY, code: 3, nameEn: 'Deposits', nameKn: 'ಠೇವಣಿಗಳು', displayOrder: 30 },
  { type: GlGroupType.LIABILITY, code: 4, nameEn: 'Others Payables', nameKn: 'ಇತರೆ ಕೊಡತಕ್ಕವುಗಳು', displayOrder: 40 },
  { type: GlGroupType.LIABILITY, code: 5, nameEn: 'Profit & Loss A/c', nameKn: 'ಲಾಭ ಹಾನಿ ಖಾತೆ', displayOrder: 50 },
  { type: GlGroupType.LIABILITY, code: 6, nameEn: 'Employee Welfare Fund', nameKn: 'ಸಿಬ್ಬಂದಿ ಕ್ಷೇಮ ನಿಧಿ', displayOrder: 60 },
  { type: GlGroupType.LIABILITY, code: 7, nameEn: 'Contribution A/c', nameKn: 'ಕಾಣಿಕೆ ಖಾತೆ', displayOrder: 70 },

  // ── Assets ───────────────────────────────────────────────────────────
  { type: GlGroupType.ASSET, code: 1, nameEn: 'Cash in Hand', nameKn: 'ಕೈಯಲ್ಲಿನ ನಗದು', displayOrder: 10 },
  { type: GlGroupType.ASSET, code: 2, nameEn: 'Loans and Advance', nameKn: 'ಸಾಲಗಳು ಮತ್ತು ಮುಂಗಡಗಳು', displayOrder: 20 },
  { type: GlGroupType.ASSET, code: 3, nameEn: 'Bank Balances', nameKn: 'ಬ್ಯಾಂಕ್ ಶಿಲ್ಕು', displayOrder: 30 },
  { type: GlGroupType.ASSET, code: 4, nameEn: 'Investments', nameKn: 'ಗುಂತಾಣಿಗಳು', displayOrder: 40 },
  { type: GlGroupType.ASSET, code: 5, nameEn: 'Fixed Assets', nameKn: 'ಸ್ಥಿರ ಆಸ್ತಿಗಳು', displayOrder: 50 },
  { type: GlGroupType.ASSET, code: 6, nameEn: 'Others Receivables', nameKn: 'ಇತರೆ ಬರತಕ್ಕವುಗಳು', displayOrder: 60 },

  // ── Income ─ their codes again start at 1 ────────────────────────────
  { type: GlGroupType.INCOME, code: 1, nameEn: 'Interest Received on Investment', nameKn: 'ಗುಂತಾಣಿಗಳ ಮೇಲೆ ಬಂದ ಬಡ್ಡಿ', displayOrder: 10 },
  { type: GlGroupType.INCOME, code: 2, nameEn: 'Interest Received on Member Loans', nameKn: 'ಸಾಲಗಳ ಮೇಲೆ ಬಂದ ಬಡ್ಡಿ', displayOrder: 20 },
  { type: GlGroupType.INCOME, code: 3, nameEn: 'Others Income', nameKn: 'ಇತರೆ ಆದಾಯ', displayOrder: 30 },

  // ── Expenditure ──────────────────────────────────────────────────────
  { type: GlGroupType.EXPENDITURE, code: 1, nameEn: 'Interest Paid on Deposits', nameKn: 'ಠೇವಣಿಗಳ ಮೇಲೆ ಕೊಟ್ಟ ಬಡ್ಡಿ', displayOrder: 10 },
  { type: GlGroupType.EXPENDITURE, code: 2, nameEn: 'Establishment Expenses', nameKn: 'ಸಂಸ್ಥೆಯ ಖರ್ಚುಗಳು', displayOrder: 20 },
  { type: GlGroupType.EXPENDITURE, code: 3, nameEn: 'Other Expenses', nameKn: 'ಇತರೆ ಖರ್ಚುಗಳು', displayOrder: 30 },
  { type: GlGroupType.EXPENDITURE, code: 4, nameEn: 'Provisions & Write-offs', nameKn: 'ಮೀಸಲು ಮತ್ತು ಮನ್ನಾ', displayOrder: 40 },
];

/**
 * Ledger heads. Codes follow the society's own scheme where we know it — 1
 * Member Share, 11 Mallikarjun Cash Certificate, 13 Fixed Deposit, 16 Savings
 * Bank, 62 Vehicle Loan, 64 Gold Loan, 65 M T Loan, 68 Cash Credit — because
 * those numbers appear on a decade of their printed statements and on the
 * Day Book's "Ledg. Code" column that staff read aloud.
 *
 * `controlAccountType` is the join that makes reconciliation possible, and it
 * is the app's own AccountType enum value. This is the legacy system's "Typ"
 * column: type 62 is Vehicle Loan both on the loan-opening screen and in the
 * ledger, which is what lets one number tie a member's account to a
 * balance-sheet line.
 */
/**
 * Which numbers belong to which side of the books.
 *
 * These are the society's own bands, read off their existing chart — not an
 * accounting standard. There is no mandated numbering for cooperative credit
 * societies the way France has the PCG, so what matters is that a head keeps
 * the number their staff, their auditor and their old printouts already know
 * it by. A tidier scheme would have been cleaner on paper and would have
 * broken every historical reference.
 *
 * The gaps inside each band (2, 3, 12, 22 …) are deliberate room to grow.
 *
 * The code carries no meaning the software relies on — a head's GROUP decides
 * where it prints. The band exists so the number does not lie to the person
 * reading it: a deposit numbered 45 would sit in the middle of the asset
 * range and read as an asset to anyone who knows the scheme.
 */
export const CODE_BANDS: Record<GlGroupType, { from: number; to: number }> = {
  [GlGroupType.LIABILITY]: { from: 1, to: 29 },
  [GlGroupType.ASSET]: { from: 30, to: 79 },
  [GlGroupType.INCOME]: { from: 80, to: 89 },
  // Runs well past 99 in practice: their live chart carries PRINTING &
  // STATIONERY at 113 under "Administrative and Other Expenses". The 90-98
  // range is only what the balance-sheet summary happens to show, so the band
  // is widened to match the real chart rather than warn on ordinary heads.
  // 99 itself is Suspense, which is why the band steps over it.
  [GlGroupType.EXPENDITURE]: { from: 90, to: 199 },
};

export const SEED_ACCOUNTS: SeedAccount[] = [
  // ── Liabilities ──────────────────────────────────────────────────────
  { groupType: GlGroupType.LIABILITY, groupCode: 1, code: 1, nameEn: 'Member Share A/c', nameKn: 'ಸದಸ್ಯರ ಶೇರ ಖಾತೆ',
    kind: GlAccountKind.CONTROL, controlAccountType: 'SHARE', systemKey: 'SHARE_CAPITAL' },

  { groupType: GlGroupType.LIABILITY, groupCode: 2, code: 9, nameEn: 'Building Fund', nameKn: 'ಕಟ್ಟಡ ನಿಧಿ', systemKey: 'BUILDING_FUND' },
  { groupType: GlGroupType.LIABILITY, groupCode: 2, code: 10, nameEn: 'Statutory Reserve Fund', nameKn: 'ಶಾಸನಬದ್ಧ ಮೀಸಲು ನಿಧಿ', systemKey: 'STATUTORY_RESERVE' },
  { groupType: GlGroupType.LIABILITY, groupCode: 2, code: 8, nameEn: 'Bad & Doubtful Debt Reserve', nameKn: 'ಸಂಶಯಾಸ್ಪದ ಸಾಲ ಮೀಸಲು', systemKey: 'BDDR' },
  { groupType: GlGroupType.LIABILITY, groupCode: 2, code: 7, nameEn: 'Dividend Equalisation Fund', nameKn: 'ಲಾಭಾಂಶ ಸಮೀಕರಣ ನಿಧಿ', systemKey: 'DIVIDEND_EQUALISATION' },
  { groupType: GlGroupType.LIABILITY, groupCode: 6, code: 6, nameEn: 'Employee Welfare Fund', nameKn: 'ಸಿಬ್ಬಂದಿ ಕ್ಷೇಮ ನಿಧಿ', systemKey: 'EMPLOYEE_WELFARE_FUND' },
  { groupType: GlGroupType.LIABILITY, groupCode: 7, code: 5, nameEn: 'Contribution A/c', nameKn: 'ಕಾಣಿಕೆ ಖಾತೆ', systemKey: 'CONTRIBUTION' },
  // What the year-end appropriation DEBITS. Sits under the society's own
  // Profit & Loss group so an un-appropriated surplus keeps showing there as
  // retained, exactly as their statement prints it, instead of vanishing into
  // a reserve nobody directed it to.
  { groupType: GlGroupType.LIABILITY, groupCode: 5, code: 4, nameEn: 'Retained Surplus', nameKn: 'ಉಳಿಸಿದ ಲಾಭ', systemKey: 'RETAINED_SURPLUS' },

  { groupType: GlGroupType.LIABILITY, groupCode: 3, code: 11, nameEn: 'Mallikarjun Cash Certificate', nameKn: 'ಮಲ್ಲಿಕಾರ್ಜುನ ನಗದು ಪ್ರಮಾಣಪತ್ರ', systemKey: 'DEPOSIT_CASH_CERTIFICATE' },
  { groupType: GlGroupType.LIABILITY, groupCode: 3, code: 13, nameEn: 'Fixed Deposit A/c', nameKn: 'ನಿಶ್ಚಿತ ಠೇವಣಿ ಖಾತೆ',
    kind: GlAccountKind.CONTROL, controlAccountType: 'FIXED_DEPOSIT', systemKey: 'DEPOSIT_FD' },
  { groupType: GlGroupType.LIABILITY, groupCode: 3, code: 14, nameEn: 'Recurring Deposit A/c', nameKn: 'ಆವರ್ತಕ ಠೇವಣಿ ಖಾತೆ',
    kind: GlAccountKind.CONTROL, controlAccountType: 'RECURRING_DEPOSIT', systemKey: 'DEPOSIT_RD' },
  { groupType: GlGroupType.LIABILITY, groupCode: 3, code: 15, nameEn: 'Pigmy Deposit A/c', nameKn: 'ಪಿಗ್ಮಿ ಠೇವಣಿ ಖಾತೆ',
    kind: GlAccountKind.CONTROL, controlAccountType: 'PIGMY', systemKey: 'DEPOSIT_PIGMY' },
  { groupType: GlGroupType.LIABILITY, groupCode: 3, code: 16, nameEn: 'Savings Bank A/c', nameKn: 'ಉಳಿತಾಯ ಖಾತೆ',
    kind: GlAccountKind.CONTROL, controlAccountType: 'SAVINGS', systemKey: 'DEPOSIT_SB' },
  { groupType: GlGroupType.LIABILITY, groupCode: 3, code: 17, nameEn: 'Savings Bank A/c (Basic)', nameKn: 'ಮೂಲ ಉಳಿತಾಯ ಖಾತೆ',
    kind: GlAccountKind.CONTROL, controlAccountType: 'SAVINGS_BASIC', systemKey: 'DEPOSIT_SB_BASIC' },
  { groupType: GlGroupType.LIABILITY, groupCode: 3, code: 18, nameEn: 'Current A/c', nameKn: 'ಚಾಲ್ತಿ ಖಾತೆ',
    kind: GlAccountKind.CONTROL, controlAccountType: 'CURRENT', systemKey: 'DEPOSIT_CURRENT' },
  { groupType: GlGroupType.LIABILITY, groupCode: 3, code: 19, nameEn: 'NRE Savings A/c', nameKn: 'ಎನ್‌ಆರ್‌ಇ ಉಳಿತಾಯ ಖಾತೆ',
    kind: GlAccountKind.CONTROL, controlAccountType: 'NRE_SAVINGS', systemKey: 'DEPOSIT_NRE' },
  { groupType: GlGroupType.LIABILITY, groupCode: 3, code: 23, nameEn: 'NRO Savings A/c', nameKn: 'ಎನ್‌ಆರ್‌ಒ ಉಳಿತಾಯ ಖಾತೆ',
    kind: GlAccountKind.CONTROL, controlAccountType: 'NRO_SAVINGS', systemKey: 'DEPOSIT_NRO' },

  { groupType: GlGroupType.LIABILITY, groupCode: 4, code: 20, nameEn: 'Interest Payable on Deposits', nameKn: 'ಠೇವಣಿ ಬಡ್ಡಿ ಕೊಡತಕ್ಕದ್ದು', systemKey: 'INTEREST_PAYABLE' },
  { groupType: GlGroupType.LIABILITY, groupCode: 4, code: 21, nameEn: 'Sundry Creditors', nameKn: 'ವಿವಿಧ ಸಾಲದಾರರು', systemKey: 'SUNDRY_CREDITORS' },
  // Never chosen by a human — see GlAccountKind.SUSPENSE.
  { groupType: GlGroupType.LIABILITY, groupCode: 4, code: 99, nameEn: 'Suspense A/c', nameKn: 'ತಾತ್ಕಾಲಿಕ ಖಾತೆ',
    kind: GlAccountKind.SUSPENSE, systemKey: 'SUSPENSE' },
  // (Opening Balance Difference lives on the ASSET side — see below.)

  // ── Assets ───────────────────────────────────────────────────────────
  { groupType: GlGroupType.ASSET, groupCode: 1, code: 30, nameEn: 'Cash in Hand', nameKn: 'ಕೈಯಲ್ಲಿನ ನಗದು',
    kind: GlAccountKind.CASH, systemKey: 'CASH_IN_HAND' },

  { groupType: GlGroupType.ASSET, groupCode: 2, code: 62, nameEn: 'Vehicle Loan', nameKn: 'ವಾಹನ ಸಾಲ',
    kind: GlAccountKind.CONTROL, controlAccountType: 'AUTO_LOAN', systemKey: 'LOAN_VEHICLE' },
  { groupType: GlGroupType.ASSET, groupCode: 2, code: 64, nameEn: 'Gold Loan', nameKn: 'ಚಿನ್ನದ ಸಾಲ',
    kind: GlAccountKind.CONTROL, controlAccountType: 'GOLD_LOAN', systemKey: 'LOAN_GOLD' },
  { groupType: GlGroupType.ASSET, groupCode: 2, code: 65, nameEn: 'M T Loan A/c', nameKn: 'ಮಧ್ಯಮ ಅವಧಿ ಸಾಲ',
    kind: GlAccountKind.CONTROL, controlAccountType: 'TERM_LOAN', systemKey: 'LOAN_TERM' },
  { groupType: GlGroupType.ASSET, groupCode: 2, code: 66, nameEn: 'Personal Loan', nameKn: 'ವೈಯಕ್ತಿಕ ಸಾಲ',
    kind: GlAccountKind.CONTROL, controlAccountType: 'PERSONAL_LOAN', systemKey: 'LOAN_PERSONAL' },
  { groupType: GlGroupType.ASSET, groupCode: 2, code: 67, nameEn: 'Loan Against Deposit', nameKn: 'ಠೇವಣಿ ಮೇಲಿನ ಸಾಲ',
    kind: GlAccountKind.CONTROL, controlAccountType: 'LOAN_AGAINST_DEPOSIT', systemKey: 'LOAN_AGAINST_DEPOSIT' },
  { groupType: GlGroupType.ASSET, groupCode: 2, code: 68, nameEn: 'Cash Credit Loan', nameKn: 'ನಗದು ಸಾಲ',
    kind: GlAccountKind.CONTROL, controlAccountType: 'CASH_CREDIT', systemKey: 'LOAN_CASH_CREDIT' },
  { groupType: GlGroupType.ASSET, groupCode: 2, code: 69, nameEn: 'Agriculture Loan', nameKn: 'ಕೃಷಿ ಸಾಲ',
    kind: GlAccountKind.CONTROL, controlAccountType: 'AGRICULTURE_LOAN', systemKey: 'LOAN_AGRICULTURE' },
  { groupType: GlGroupType.ASSET, groupCode: 2, code: 70, nameEn: 'Home Loan', nameKn: 'ಗೃಹ ಸಾಲ',
    kind: GlAccountKind.CONTROL, controlAccountType: 'HOME_LOAN', systemKey: 'LOAN_HOME' },
  { groupType: GlGroupType.ASSET, groupCode: 2, code: 71, nameEn: 'Education Loan', nameKn: 'ಶಿಕ್ಷಣ ಸಾಲ',
    kind: GlAccountKind.CONTROL, controlAccountType: 'EDUCATION_LOAN', systemKey: 'LOAN_EDUCATION' },
  { groupType: GlGroupType.ASSET, groupCode: 2, code: 72, nameEn: 'Overdraft', nameKn: 'ಓವರ್‌ಡ್ರಾಫ್ಟ್',
    kind: GlAccountKind.CONTROL, controlAccountType: 'OVERDRAFT', systemKey: 'LOAN_OVERDRAFT' },
  // Every remaining lendable type. A loan type with no control head does not
  // fail — JournalService parks it in Suspense — but a disbursement landing
  // in Suspense is a bookkeeping incident, and a chart that only covers the
  // common types guarantees one the first time a bank uses an uncommon
  // product. Cheaper to seed them all.
  { groupType: GlGroupType.ASSET, groupCode: 2, code: 73, nameEn: 'Microfinance Loan', nameKn: 'ಸೂಕ್ಷ್ಮ ಹಣಕಾಸು ಸಾಲ',
    kind: GlAccountKind.CONTROL, controlAccountType: 'MICROFINANCE', systemKey: 'LOAN_MICROFINANCE' },
  { groupType: GlGroupType.ASSET, groupCode: 2, code: 74, nameEn: 'Consumer Durable Loan', nameKn: 'ಗ್ರಾಹಕ ಸಾಮಗ್ರಿ ಸಾಲ',
    kind: GlAccountKind.CONTROL, controlAccountType: 'CONSUMER_DURABLE_LOAN', systemKey: 'LOAN_CONSUMER_DURABLE' },
  { groupType: GlGroupType.ASSET, groupCode: 2, code: 75, nameEn: 'Working Capital Loan', nameKn: 'ದುಡಿಯುವ ಬಂಡವಾಳ ಸಾಲ',
    kind: GlAccountKind.CONTROL, controlAccountType: 'WORKING_CAPITAL', systemKey: 'LOAN_WORKING_CAPITAL' },
  { groupType: GlGroupType.ASSET, groupCode: 2, code: 76, nameEn: 'Trade Finance', nameKn: 'ವ್ಯಾಪಾರ ಹಣಕಾಸು',
    kind: GlAccountKind.CONTROL, controlAccountType: 'TRADE_FINANCE', systemKey: 'LOAN_TRADE_FINANCE' },
  { groupType: GlGroupType.ASSET, groupCode: 2, code: 77, nameEn: 'Syndicated Loan', nameKn: 'ಸಿಂಡಿಕೇಟ್ ಸಾಲ',
    kind: GlAccountKind.CONTROL, controlAccountType: 'SYNDICATED_LOAN', systemKey: 'LOAN_SYNDICATED' },
  { groupType: GlGroupType.ASSET, groupCode: 2, code: 78, nameEn: 'Bill Discounting', nameKn: 'ಬಿಲ್ ರಿಯಾಯಿತಿ',
    kind: GlAccountKind.CONTROL, controlAccountType: 'BILL_DISCOUNTING', systemKey: 'LOAN_BILL_DISCOUNTING' },

  { groupType: GlGroupType.ASSET, groupCode: 3, code: 40, nameEn: 'Balance with Apex / Scheduled Banks', nameKn: 'ಇತರೆ ಬ್ಯಾಂಕುಗಳಲ್ಲಿನ ಶಿಲ್ಕು', systemKey: 'BANK_BALANCE' },
  { groupType: GlGroupType.ASSET, groupCode: 4, code: 45, nameEn: 'Investments', nameKn: 'ಗುಂತಾಣಿಗಳು', systemKey: 'INVESTMENTS' },
  { groupType: GlGroupType.ASSET, groupCode: 5, code: 50, nameEn: 'Fixed Assets', nameKn: 'ಸ್ಥಿರ ಆಸ್ತಿಗಳು', systemKey: 'FIXED_ASSETS' },
  { groupType: GlGroupType.ASSET, groupCode: 6, code: 55, nameEn: 'Interest Receivable on Advances', nameKn: 'ಸಾಲದ ಮೇಲಿನ ಬರತಕ್ಕ ಬಡ್ಡಿ', systemKey: 'INTEREST_RECEIVABLE' },
  { groupType: GlGroupType.ASSET, groupCode: 6, code: 56, nameEn: 'Sundry Debtors', nameKn: 'ವಿವಿಧ ಋಣಿಗಳು', systemKey: 'SUNDRY_DEBTORS' },
  // Where the opening entry parks what the app cannot know.
  //
  // On day one the ledger derives every member-facing balance — deposits,
  // share capital, loans — because those are real rows. What it cannot derive
  // is the society's cash in hand, its investments, its building fund or its
  // accumulated reserves, none of which the app models. Deposits exceed loans
  // by design in a credit society, and that surplus is sitting in exactly
  // those unmodelled places.
  //
  // On the ASSET side deliberately. It is nearly always a debit — deposits
  // taken in exceed loans given out — and an asset is what that surplus
  // actually IS. Parked under Others Payables instead it printed as a
  // NEGATIVE liability of Rs.51 lakh: balanced, but describing the society's
  // cash reserve as a debt owed backwards. Forcing it into Cash in Hand would
  // be worse still, inventing a counted cash balance nobody counted.
  { groupType: GlGroupType.ASSET, groupCode: 6, code: 57, nameEn: 'Opening Balance Difference', nameKn: 'ಆರಂಭಿಕ ಶಿಲ್ಕು ವ್ಯತ್ಯಾಸ',
    systemKey: 'OPENING_DIFFERENCE' },

  /**
   * What a branch has sent up to head office, or drawn from it.
   *
   * Every branch takes in more member deposits than it lends out; the surplus
   * physically goes to head office, which invests it. Without a head for that
   * movement a branch's books cannot balance on their own — its deposits have
   * no matching asset — and the whole society-wide surplus ends up in a single
   * unexplained "Opening Balance Difference".
   *
   * Debit balance at a branch (head office owes it money), credit balance at
   * head office (it owes the branches). Summed across every branch the head
   * nets to zero, which is the check that inter-branch accounting is right.
   */
  { groupType: GlGroupType.ASSET, groupCode: 6, code: 58, nameEn: 'Head Office / Inter-Branch A/c', nameKn: 'ಮುಖ್ಯ ಕಚೇರಿ / ಅಂತರ-ಶಾಖೆ ಖಾತೆ',
    systemKey: 'INTER_BRANCH' },

  // Investment heads (Dec 2026). Interest the society has EARNED on a deposit
  // but not yet been paid, and the tax an institution kept back from that
  // interest — both are money owed TO the society, so both are receivables.
  { groupType: GlGroupType.ASSET, groupCode: 6, code: 59, nameEn: 'Interest Accrued on Investments', nameKn: 'ಗುಂತಾಣಿಗಳ ಮೇಲಿನ ಬರತಕ್ಕ ಬಡ್ಡಿ',
    systemKey: 'INVESTMENT_INTEREST_ACCRUED' },
  { groupType: GlGroupType.ASSET, groupCode: 6, code: 60, nameEn: 'TDS Receivable', nameKn: 'ಮೂಲದಲ್ಲಿ ಕಡಿತಗೊಂಡ ತೆರಿಗೆ (ಬರತಕ್ಕದ್ದು)',
    systemKey: 'TDS_RECEIVABLE' },

  // ── Income ───────────────────────────────────────────────────────────
  { groupType: GlGroupType.INCOME, groupCode: 1, code: 80, nameEn: 'Interest on Investments', nameKn: 'ಗುಂತಾಣಿ ಬಡ್ಡಿ', systemKey: 'INCOME_INVESTMENT_INTEREST' },
  { groupType: GlGroupType.INCOME, groupCode: 1, code: 79, nameEn: 'Dividend Received', nameKn: 'ಲಾಭಾಂಶ ಸ್ವೀಕೃತಿ', systemKey: 'INCOME_DIVIDEND' },
  { groupType: GlGroupType.INCOME, groupCode: 1, code: 100, nameEn: 'Profit on Sale of Investments', nameKn: 'ಗುಂತಾಣಿ ಮಾರಾಟದ ಲಾಭ', systemKey: 'INCOME_INVESTMENT_GAIN' },
  { groupType: GlGroupType.INCOME, groupCode: 2, code: 81, nameEn: 'Interest on Member Loans', nameKn: 'ಸಾಲದ ಬಡ್ಡಿ', systemKey: 'INCOME_LOAN_INTEREST' },
  { groupType: GlGroupType.INCOME, groupCode: 2, code: 82, nameEn: 'Penal Interest', nameKn: 'ದಂಡ ಬಡ್ಡಿ', systemKey: 'INCOME_PENAL_INTEREST' },
  // Heads their P&L already carries that our app does not yet collect.
  { groupType: GlGroupType.INCOME, groupCode: 3, code: 83, nameEn: 'Loan Processing Fees', nameKn: 'ಸಾಲ ಪ್ರಕ್ರಿಯೆ ಶುಲ್ಕ', systemKey: 'INCOME_PROCESSING_FEE' },
  { groupType: GlGroupType.INCOME, groupCode: 3, code: 84, nameEn: 'Share Fee', nameKn: 'ಶೇರ ಶುಲ್ಕ', systemKey: 'INCOME_SHARE_FEE' },
  { groupType: GlGroupType.INCOME, groupCode: 3, code: 85, nameEn: 'Admission Fee', nameKn: 'ಪ್ರವೇಶ ಶುಲ್ಕ', systemKey: 'INCOME_ADMISSION_FEE' },
  { groupType: GlGroupType.INCOME, groupCode: 3, code: 86, nameEn: 'Foreclosure & Prepayment Charges', nameKn: 'ಮುಂಚಿತ ಪಾವತಿ ಶುಲ್ಕ', systemKey: 'INCOME_FORECLOSURE' },
  { groupType: GlGroupType.INCOME, groupCode: 3, code: 87, nameEn: 'Service & Ledger Folio Charges', nameKn: 'ಸೇವಾ ಶುಲ್ಕ', systemKey: 'INCOME_SERVICE_CHARGES' },
  { groupType: GlGroupType.INCOME, groupCode: 3, code: 88, nameEn: 'Other Receipt', nameKn: 'ಇತರೆ ಸ್ವೀಕೃತಿ', systemKey: 'INCOME_OTHER_RECEIPT' },
  // Whole-rupee rounding the society keeps on settlement — small, but real
  // income that currently lands nowhere at all.
  { groupType: GlGroupType.INCOME, groupCode: 3, code: 89, nameEn: 'Rounding Income', nameKn: 'ಪೂರ್ಣಾಂಕ ಆದಾಯ', systemKey: 'INCOME_ROUNDING' },

  // ── Expenditure ──────────────────────────────────────────────────────
  { groupType: GlGroupType.EXPENDITURE, groupCode: 1, code: 90, nameEn: 'Interest Paid on Deposits', nameKn: 'ಠೇವಣಿ ಬಡ್ಡಿ', systemKey: 'EXPENSE_DEPOSIT_INTEREST' },
  { groupType: GlGroupType.EXPENDITURE, groupCode: 2, code: 91, nameEn: 'Salaries & Allowances', nameKn: 'ಸಂಬಳ ಮತ್ತು ಭತ್ಯೆ', systemKey: 'EXPENSE_SALARIES' },
  { groupType: GlGroupType.EXPENDITURE, groupCode: 2, code: 92, nameEn: 'Rent, Rates & Taxes', nameKn: 'ಬಾಡಿಗೆ ಮತ್ತು ತೆರಿಗೆ', systemKey: 'EXPENSE_RENT' },
  { groupType: GlGroupType.EXPENDITURE, groupCode: 2, code: 93, nameEn: 'Printing, Stationery & Postage', nameKn: 'ಮುದ್ರಣ ಮತ್ತು ಲೇಖನ ಸಾಮಗ್ರಿ', systemKey: 'EXPENSE_STATIONERY' },
  { groupType: GlGroupType.EXPENDITURE, groupCode: 2, code: 94, nameEn: 'Audit Fees & Professional Charges', nameKn: 'ಲೆಕ್ಕಪರಿಶೋಧನಾ ಶುಲ್ಕ', systemKey: 'EXPENSE_AUDIT' },
  { groupType: GlGroupType.EXPENDITURE, groupCode: 3, code: 95, nameEn: 'Agent Commission', nameKn: 'ಏಜೆಂಟ್ ಕಮಿಷನ್', systemKey: 'EXPENSE_AGENT_COMMISSION' },
  { groupType: GlGroupType.EXPENDITURE, groupCode: 3, code: 96, nameEn: 'Other Expenses', nameKn: 'ಇತರೆ ಖರ್ಚು', systemKey: 'EXPENSE_OTHER' },
  { groupType: GlGroupType.EXPENDITURE, groupCode: 3, code: 101, nameEn: 'Loss on Investments', nameKn: 'ಗುಂತಾಣಿ ನಷ್ಟ', systemKey: 'EXPENSE_INVESTMENT_LOSS' },
  { groupType: GlGroupType.EXPENDITURE, groupCode: 4, code: 97, nameEn: 'Provision for Bad & Doubtful Debts', nameKn: 'ಸಂಶಯಾಸ್ಪದ ಸಾಲ ಮೀಸಲು ವೆಚ್ಚ', systemKey: 'EXPENSE_BDDR_PROVISION' },
  { groupType: GlGroupType.EXPENDITURE, groupCode: 4, code: 98, nameEn: 'Depreciation', nameKn: 'ಸವಕಳಿ', systemKey: 'EXPENSE_DEPRECIATION' },
];


/**
 * Self-check on the seed data above.
 *
 * `setupChart` deliberately skips any head whose code a bank already has —
 * that is what makes re-running it safe against a bank that renamed things.
 * The side effect is that a duplicate code WITHIN this file is silently
 * dropped rather than reported, which is exactly how "Opening Balance
 * Difference" went missing behind "Depreciation" on code 98 and only
 * surfaced as a confusing runtime error much later.
 *
 * Running at import time means a bad edit fails the app immediately, in
 * development, naming the clash — rather than provisioning a bank with a
 * quietly incomplete chart.
 */
function assertSeedIntegrity(): void {
  const seenAccountCodes = new Map<number, string>();
  for (const a of SEED_ACCOUNTS) {
    const prior = seenAccountCodes.get(a.code);
    if (prior) {
      throw new Error(
        `Chart of accounts seed is invalid: code ${a.code} is used by both "${prior}" and "${a.nameEn}". Ledger head codes must be unique within a bank.`,
      );
    }
    seenAccountCodes.set(a.code, a.nameEn);
  }

  const seenKeys = new Map<string, string>();
  for (const a of SEED_ACCOUNTS) {
    if (!a.systemKey) continue;
    const prior = seenKeys.get(a.systemKey);
    if (prior) {
      throw new Error(
        `Chart of accounts seed is invalid: systemKey "${a.systemKey}" is used by both "${prior}" and "${a.nameEn}". Posting rules resolve on systemKey, so it must be unique.`,
      );
    }
    seenKeys.set(a.systemKey, a.nameEn);
  }

  // Group codes are scoped per type, matching the society's own numbering.
  const seenGroups = new Map<string, string>();
  for (const g of SEED_GROUPS) {
    const key = `${g.type}:${g.code}`;
    const prior = seenGroups.get(key);
    if (prior) {
      throw new Error(
        `Chart of accounts seed is invalid: ${g.type} group code ${g.code} is used by both "${prior}" and "${g.nameEn}".`,
      );
    }
    seenGroups.set(key, g.nameEn);
  }

  // Every head must land in a group that actually exists.
  for (const a of SEED_ACCOUNTS) {
    if (!seenGroups.has(`${a.groupType}:${a.groupCode}`)) {
      throw new Error(
        `Chart of accounts seed is invalid: "${a.nameEn}" refers to ${a.groupType} group ${a.groupCode}, which is not defined.`,
      );
    }
  }
}

assertSeedIntegrity();

/**
 * The platform setting that says where the platform's own head numbers stop
 * and a bank's own begin, and what it defaults to.
 *
 * Why a setting rather than a constant: the boundary is a policy decision
 * about OUR catalogue, and it has to be able to move outward as we ship more
 * heads. Why it defaults to 199 rather than the tidier 100: our shipped chart
 * already runs expenditure up to 199 (their live chart carries PRINTING &
 * STATIONERY at 113), so a boundary at 100 would collide with heads we hand
 * out on the very first day. The band has to be honest about what we
 * actually ship.
 *
 * The rule for a bank is exactly the intended one either way: everything at
 * or below this number is ours and arrives identically at every society;
 * everything above it is the bank's own and it may number freely there.
 * GlCatalogueService refuses to lower the boundary below the highest code the
 * catalogue is actually using, so it can never be moved into a live head.
 */
export const GL_RESERVED_CODE_MAX_KEY = 'GL_RESERVED_CODE_MAX';
export const GL_RESERVED_CODE_MAX_DEFAULT = 199;

/** The number-range type a bank's own head numbering is issued from, so the
 *  first bank-created head lands at reserved+1 and never inside our band. */
export const GL_HEAD_NUMBER_RANGE_TYPE = 'GL_HEAD';

/**
 * Hindi names of the standard groups and heads, by their English name. The
 * catalogue seed fills them into the language slot nobody has filled yet, in
 * the catalogue and in each bank's own chart (only where the bank kept the
 * standard English name), so Hindi screens and forms read in Hindi.
 */
export const STANDARD_HINDI_NAMES: Record<string, string> = {
  'Share Capital': 'शेयर पूंजी', 'Funds': 'निधियाँ', 'Deposits': 'जमा', 'Others Payables': 'अन्य देय',
  'Profit & Loss A/c': 'लाभ-हानि खाता', 'Employee Welfare Fund': 'कर्मचारी कल्याण निधि', 'Contribution A/c': 'अंशदान खाता',
  'Cash in Hand': 'हाथ में नकद', 'Loans and Advance': 'ऋण और अग्रिम', 'Bank Balances': 'बैंक शेष', 'Investments': 'निवेश',
  'Fixed Assets': 'स्थायी परिसंपत्तियाँ', 'Others Receivables': 'अन्य प्राप्य',
  'Interest Received on Investment': 'निवेश पर प्राप्त ब्याज', 'Interest Received on Member Loans': 'सदस्य ऋणों पर प्राप्त ब्याज',
  'Others Income': 'अन्य आय', 'Interest Paid on Deposits': 'जमा पर दिया ब्याज', 'Establishment Expenses': 'स्थापना व्यय',
  'Other Expenses': 'अन्य व्यय', 'Provisions & Write-offs': 'प्रावधान और बट्टे खाते',
  'Member Share A/c': 'सदस्य शेयर खाता', 'Building Fund': 'भवन निधि', 'Statutory Reserve Fund': 'वैधानिक आरक्षित निधि',
  'Bad & Doubtful Debt Reserve': 'अशोध्य और संदिग्ध ऋण आरक्षित', 'Dividend Equalisation Fund': 'लाभांश समकरण निधि',
  'Retained Surplus': 'प्रतिधारित अधिशेष', 'Mallikarjun Cash Certificate': 'मल्लिकार्जुन नकद प्रमाणपत्र',
  'Fixed Deposit A/c': 'सावधि जमा खाता', 'Recurring Deposit A/c': 'आवर्ती जमा खाता', 'Pigmy Deposit A/c': 'पिग्मी जमा खाता',
  'Savings Bank A/c': 'बचत खाता', 'Savings Bank A/c (Basic)': 'बचत खाता (मूल)', 'Current A/c': 'चालू खाता',
  'NRE Savings A/c': 'एनआरई बचत खाता', 'NRO Savings A/c': 'एनआरओ बचत खाता', 'Interest Payable on Deposits': 'जमा पर देय ब्याज',
  'Sundry Creditors': 'विविध लेनदार', 'Suspense A/c': 'उचंत खाता',
  'Vehicle Loan': 'वाहन ऋण', 'Gold Loan': 'स्वर्ण ऋण', 'M T Loan A/c': 'मध्यम अवधि ऋण खाता', 'Personal Loan': 'व्यक्तिगत ऋण',
  'Loan Against Deposit': 'जमा पर ऋण', 'Cash Credit Loan': 'नकद साख ऋण', 'Agriculture Loan': 'कृषि ऋण', 'Home Loan': 'गृह ऋण',
  'Education Loan': 'शिक्षा ऋण', 'Overdraft': 'ओवरड्राफ्ट', 'Microfinance Loan': 'सूक्ष्म वित्त ऋण',
  'Consumer Durable Loan': 'उपभोक्ता टिकाऊ वस्तु ऋण', 'Working Capital Loan': 'कार्यशील पूंजी ऋण', 'Trade Finance': 'व्यापार वित्त',
  'Syndicated Loan': 'सिंडिकेटेड ऋण', 'Bill Discounting': 'बिल भुनाई',
  'Balance with Apex / Scheduled Banks': 'शीर्ष / अनुसूचित बैंकों में शेष',
  'Interest Receivable on Advances': 'अग्रिमों पर प्राप्य ब्याज', 'Sundry Debtors': 'विविध देनदार',
  'Opening Balance Difference': 'प्रारंभिक शेष अंतर', 'Head Office / Inter-Branch A/c': 'प्रधान कार्यालय / अंतर-शाखा खाता',
  'Interest on Investments': 'निवेश पर ब्याज', 'Interest on Member Loans': 'सदस्य ऋणों पर ब्याज', 'Penal Interest': 'दंड ब्याज',
  'Loan Processing Fees': 'ऋण प्रक्रिया शुल्क', 'Share Fee': 'शेयर शुल्क', 'Admission Fee': 'प्रवेश शुल्क',
  'Foreclosure & Prepayment Charges': 'पूर्व-बंदी और अग्रिम भुगतान शुल्क', 'Service & Ledger Folio Charges': 'सेवा और खाता फोलियो शुल्क',
  'Other Receipt': 'अन्य प्राप्ति', 'Rounding Income': 'पूर्णांकन आय', 'Salaries & Allowances': 'वेतन और भत्ते',
  'Rent, Rates & Taxes': 'किराया, दरें और कर', 'Printing, Stationery & Postage': 'मुद्रण, लेखन सामग्री और डाक',
  'Audit Fees & Professional Charges': 'लेखा परीक्षा शुल्क और पेशेवर प्रभार', 'Agent Commission': 'एजेंट कमीशन',
  'Provision for Bad & Doubtful Debts': 'अशोध्य और संदिग्ध ऋणों के लिए प्रावधान', 'Depreciation': 'मूल्यह्रास',
};
