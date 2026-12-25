import { Injectable, Logger } from '@nestjs/common';
import { DataSource, EntityManager, IsNull } from 'typeorm';
import { NumberRangeEntity } from './entities/number-range.entity';
import { BusinessClock } from '../../common/business-date/business-clock';
import {
  CodedBadRequestException,
  CodedNotFoundException,
} from '../../common/utils/coded-exception.util';

/** What a branch series looks like when it is first made. */
export interface SeriesKind {
  type: string;
  prefix: string;
  /** Counts again from 1 every financial year, with the year in the number. */
  yearly?: boolean;
  /** Where numbers of this kind are stored — checked so a number already in
   *  use (older format, a number typed in by hand) is skipped, never reused. */
  table: string;
  column: string;
}

/** Default prefix per account type. Kept complete on purpose: every value of
 *  AccountType has its own series, so no account ever borrows another
 *  type's prefix. */
export const ACCOUNT_TYPE_PREFIXES: Record<string, string> = {
  SAVINGS: 'SB', SAVINGS_BASIC: 'BSB', CURRENT: 'CA', FIXED_DEPOSIT: 'FD',
  RECURRING_DEPOSIT: 'RD', PIGMY: 'PG', NRE_SAVINGS: 'NRE', NRO_SAVINGS: 'NRO',
  CASH_CREDIT: 'CC', OVERDRAFT: 'OD', SHARE: 'SH', HOME_LOAN: 'HL',
  PERSONAL_LOAN: 'PL', AUTO_LOAN: 'AL', GOLD_LOAN: 'GL', EDUCATION_LOAN: 'EL',
  AGRICULTURE_LOAN: 'AG', MICROFINANCE: 'MF', CONSUMER_DURABLE_LOAN: 'CD',
  TERM_LOAN: 'TL', WORKING_CAPITAL: 'WC', TRADE_FINANCE: 'TF',
  SYNDICATED_LOAN: 'SL', BILL_DISCOUNTING: 'BD', LOAN_AGAINST_DEPOSIT: 'LAD',
};

/** Every number a branch hands out. The order is the order of the cards. */
export const BRANCH_SERIES: SeriesKind[] = [
  { type: 'CUSTOMER', prefix: 'CUS', table: 'customers', column: 'customerNumber' },
  { type: 'LOAN', prefix: 'LN', table: 'loan_applications', column: 'loanNumber' },
  { type: 'LOAN_ACCOUNT', prefix: 'LAC', table: 'accounts', column: 'accountNumber' },
  { type: 'JOURNAL', prefix: 'JV', yearly: true, table: 'journal_entries', column: 'entryNumber' },
  { type: 'VOUCHER_REQUEST', prefix: 'VR', yearly: true, table: 'voucher_requests', column: 'requestNumber' },
  { type: 'ADJUSTMENT', prefix: 'ADJ', yearly: true, table: 'ledger_adjustments', column: 'adjustmentNumber' },
  { type: 'INVESTMENT', prefix: 'INV', yearly: true, table: 'investments', column: 'investmentNumber' },
];

/** Account series made at branch onboarding even before a product exists —
 *  the ones every society opens. Others are made the first time used. */
export const STARTER_ACCOUNT_TYPES = ['SAVINGS', 'CURRENT', 'FIXED_DEPOSIT', 'RECURRING_DEPOSIT', 'PIGMY', 'SHARE'];

/** Head-office series: numbers that belong to the bank, not a branch. */
export const HEAD_OFFICE_TYPES = ['BRANCH'];

export const YEARLY_TYPES = new Set(BRANCH_SERIES.filter(k => k.yearly).map(k => k.type));

export function seriesKind(type: string): SeriesKind | null {
  const t = type.toUpperCase();
  const k = BRANCH_SERIES.find(x => x.type === t);
  if (k) return k;
  if (t.startsWith('ACCOUNT_')) {
    const at = t.slice('ACCOUNT_'.length);
    return { type: t, prefix: ACCOUNT_TYPE_PREFIXES[at] ?? at.slice(0, 3), table: 'accounts', column: 'accountNumber' };
  }
  return null;
}

/** The financial year a date falls in, by its start year (1 April – 31 March). */
export function financialYearOf(on?: string | Date | null): number {
  const d = on ? new Date(on) : new Date(BusinessClock.today());
  return d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
}

/** The branch's part of a number: the digits of its code, at least three
 *  (BR003 → 003). A code with no digits is used as it is (FORT → FORT). */
export function branchPart(branchCode: string | null | undefined): string {
  const code = (branchCode ?? '').trim().toUpperCase();
  const digits = code.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
  if (digits) return digits.padStart(3, '0');
  return code.replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'BR';
}

/** Builds a number from its parts. Shared with the screen's preview so what
 *  the card shows is exactly what gets issued. */
export function formatSeriesNumber(
  r: Pick<NumberRangeEntity, 'prefix' | 'separator' | 'padding' | 'showBranch' | 'showYear'>,
  n: number,
  branch: string | null,
  year: number | null,
): string {
  const sep = r.separator ?? '';
  const parts = [
    r.prefix || '',
    r.showBranch && branch ? branch : '',
    r.showYear && year ? String(year) : '',
    String(n).padStart(r.padding ?? 0, '0'),
  ].filter(Boolean);
  return parts.join(sep);
}

/**
 * Hands out the next number of a branch series (and head office's yearly
 * ledger series). Depends on nothing but the database, so the ledger,
 * investments, accounts and loans can all use it without module cycles.
 *
 * Safe under load: the series row is locked (FOR UPDATE) for the rest of the
 * caller's transaction, so two tellers never get the same number, and the
 * increment rolls back with the caller's work if that fails.
 */
@Injectable()
export class NumberSeriesService {
  private readonly logger = new Logger(NumberSeriesService.name);

  constructor(private readonly dataSource: DataSource) {}

  /** The next number of `type` for this branch (or head office when
   *  branchId is null — only yearly ledger kinds come here that way). */
  async next(
    bankId: string,
    type: string,
    opts: { branchId?: string | null; date?: string | Date | null; manager?: EntityManager } = {},
  ): Promise<string> {
    const mgr = opts.manager ?? this.dataSource.manager;
    let t = type.toUpperCase().trim();
    if (t === 'SAVINGS') t = 'ACCOUNT_SAVINGS';
    const kind = seriesKind(t);
    if (!kind) {
      throw new CodedBadRequestException('NUMBER_RANGES.KIND_UNKNOWN', `There is no number series called '${t}'.`, { type: t });
    }
    const branchId = opts.branchId ?? null;
    const year = financialYearOf(opts.date);

    await this.ensureRow(mgr, bankId, branchId, kind, year);
    const range = await mgr.findOne(NumberRangeEntity, {
      where: branchId ? { bankId, branchId, type: t } : { bankId, type: t, branchId: IsNull() },
      lock: { mode: 'pessimistic_write' },
    });
    if (!range) {
      throw new CodedNotFoundException('NUMBER_RANGES.NO_ACTIVE_SEQUENCE', `No number series for '${t}'.`, { type: t, name: '' });
    }
    if (!range.isActive) {
      throw new CodedBadRequestException('NUMBER_RANGES.SERIES_OFF', `The number series for '${t}' is switched off. Switch it on in Number Ranges.`, { type: t });
    }

    const branch = range.showBranch && branchId ? await this.branchCodePart(mgr, branchId) : null;

    // Yearly series keep one counter per financial year, so an entry dated
    // last year (back-dated) still gets last year's number and label.
    const yearly = range.resetEachYear;
    const counters: Record<string, number> = { ...((range.metadata as any)?.years ?? {}) };
    if (yearly && range.lastYear != null && counters[range.lastYear] == null) counters[range.lastYear] = range.currentNumber;
    let current: number;
    if (!yearly) current = range.currentNumber ?? range.startNumber - 1;
    else if (counters[year] != null) current = counters[year];
    else current = Math.max(range.startNumber - 1, await this.highestIssued(mgr, bankId, kind, range, branch, year));
    const shownYear = range.showYear ? year : null;

    // Skip any number already used (older format, typed in by hand).
    for (let attempt = 0; attempt < 200; attempt++) {
      const n = current + 1;
      if (n > range.endNumber) {
        range.isExhausted = true;
        await mgr.save(range);
        throw new CodedBadRequestException(
          'NUMBER_RANGES.LIMIT_REACHED',
          `The number series for ${t} has reached its last number. Raise the last number in Number Ranges.`,
          { type: t },
        );
      }
      current = n;
      const value = formatSeriesNumber(range, n, branch, shownYear);
      const taken = await mgr.query(
        `SELECT 1 FROM "${kind.table}" WHERE "bankId" = $1 AND "${kind.column}" = $2 LIMIT 1`,
        [bankId, value],
      );
      if (!taken.length) {
        this.record(range, yearly, counters, year, n);
        await mgr.save(range);
        return value;
      }
    }
    this.record(range, yearly, counters, year, current);
    await mgr.save(range);
    throw new CodedBadRequestException(
      'NUMBER_RANGES.ALL_TAKEN',
      `The next 200 numbers of ${t} are already in use. Change the prefix or the next number in Number Ranges.`,
      { type: t },
    );
  }

  private record(range: NumberRangeEntity, yearly: boolean, counters: Record<string, number>, year: number, n: number) {
    if (!yearly) { range.currentNumber = n; return; }
    counters[year] = n;
    range.metadata = { ...(range.metadata ?? {}), years: counters } as any;
    if (range.lastYear == null || year >= range.lastYear) { range.lastYear = year; range.currentNumber = n; }
  }

  /** The highest number already issued in this series for a year (by its
   *  look, e.g. everything starting "JV-003-2025-"). */
  private async highestIssued(
    mgr: EntityManager, bankId: string, kind: SeriesKind, range: NumberRangeEntity, branch: string | null, year: number,
  ): Promise<number> {
    const sample = formatSeriesNumber(range, 0, branch, range.showYear ? year : null);
    const stem = sample.slice(0, sample.length - String(0).padStart(range.padding ?? 0, '0').length);
    if (!stem) return 0;
    const r = await mgr.query(
      `SELECT COALESCE(MAX(NULLIF(substring("${kind.column}" FROM $3), '')::bigint), 0) AS max
         FROM "${kind.table}" WHERE "bankId" = $1 AND "${kind.column}" LIKE $2 AND substring("${kind.column}" FROM $3) ~ '^[0-9]+$'`,
      [bankId, stem + '%', stem.length + 1],
    );
    return Number(r[0]?.max ?? 0);
  }

  /** Makes the branch's missing series. Returns the kinds it made. */
  async setupBranch(bankId: string, branchId: string, actorId: string | null, mgr?: EntityManager): Promise<string[]> {
    const m = mgr ?? this.dataSource.manager;
    const year = financialYearOf();
    const kinds = await this.kindsForBranch(m, bankId);
    const made: string[] = [];
    for (const k of kinds) {
      if (await this.ensureRow(m, bankId, branchId, k, year, actorId)) made.push(k.type);
    }
    if (made.length) this.logger.log(`[NUMBER_SERIES] branch ${branchId}: made ${made.join(', ')}`);
    return made;
  }

  /** The kinds a branch should have: the fixed list, the starter account
   *  types, and one per account type the bank already offers. */
  async kindsForBranch(mgr: EntityManager, bankId: string): Promise<SeriesKind[]> {
    const rows: { accountType: string }[] = await mgr.query(
      `SELECT DISTINCT "accountType" FROM account_products WHERE "bankId" = $1 AND deleted_at IS NULL`,
      [bankId],
    ).catch(() => []);
    const types = new Set([...STARTER_ACCOUNT_TYPES, ...rows.map(r => String(r.accountType).toUpperCase())]);
    const accountKinds = [...types].map(at => seriesKind(`ACCOUNT_${at}`)!).filter(Boolean);
    return [...BRANCH_SERIES.slice(0, 1), ...accountKinds, ...BRANCH_SERIES.slice(1)];
  }

  /** Which of a branch's kinds are not set up yet. */
  async missingForBranch(bankId: string, branchId: string): Promise<string[]> {
    const m = this.dataSource.manager;
    const kinds = await this.kindsForBranch(m, bankId);
    const have: { type: string }[] = await m.query(
      `SELECT type FROM number_ranges WHERE "bankId" = $1 AND "branchId" = $2 AND deleted_at IS NULL`,
      [bankId, branchId],
    );
    const set = new Set(have.map(h => h.type));
    return kinds.map(k => k.type).filter(t => !set.has(t));
  }

  async branchCodePart(mgr: EntityManager, branchId: string): Promise<string> {
    const r = await mgr.query(`SELECT "branchCode" FROM branches WHERE id = $1`, [branchId]);
    return branchPart(r[0]?.branchCode);
  }

  /** Creates the series row if missing (race-safe). True if it made one. */
  private async ensureRow(
    mgr: EntityManager,
    bankId: string,
    branchId: string | null,
    kind: SeriesKind,
    year: number,
    actorId: string | null = null,
  ): Promise<boolean> {
    const exists = await mgr.query(
      branchId
        ? `SELECT 1 FROM number_ranges WHERE "bankId"=$1 AND "branchId"=$2 AND type=$3 AND deleted_at IS NULL`
        : `SELECT 1 FROM number_ranges WHERE "bankId"=$1 AND "branchId" IS NULL AND type=$2 AND deleted_at IS NULL`,
      branchId ? [bankId, branchId, kind.type] : [bankId, kind.type],
    );
    if (exists.length) return false;

    const yearly = !!kind.yearly;
    // Head office's yearly ledger series keep the bank's existing look
    // (JV-2026-000856, no branch code): highestIssued() continues from it.
    const current = 0;
    const res = await mgr.query(
      `INSERT INTO number_ranges
         (id, "bankId", "branchId", type, prefix, separator, "startNumber", "currentNumber", "endNumber", padding,
          "isActive", "isExhausted", metadata, "showBranch", "showYear", "resetEachYear", "lastYear", created_by, updated_by, created_at, updated_at)
       VALUES (uuid_generate_v4(), $1, $2, $3, $4, '-', 1, $5, $6, $7, true, false, '{}'::jsonb, $8, $9, $9, $10, $11, $11, now(), now())
       ON CONFLICT DO NOTHING
       RETURNING id`,
      [bankId, branchId, kind.type, kind.prefix, current, 99999999, 6, !!branchId, yearly, yearly ? year : null, actorId],
    );
    return res.length > 0;
  }
}
