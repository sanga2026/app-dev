import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, IsNull } from 'typeorm';
import { UserEntity } from '../users/entities/user.entity';
import { TenantScope } from '../../common/utils/tenant-scope.util';
import { GlGroupEntity, GlGroupType } from './entities/gl-group.entity';
import { GlAccountEntity } from './entities/gl-account.entity';
import { JournalEntryEntity } from './entities/journal-entry.entity';
import { JournalLineEntity } from './entities/journal-line.entity';
import { AccountEntity } from '../accounting/entities/account.entity';
import { CustomerEntity } from '../customers/entities/customer.entity';

/**
 * The four statements, each a query over the journal rather than a stored
 * document.
 *
 * That is not a stylistic choice. The legacy system's Day Book, Trial
 * Balance, P&L and Balance Sheet agree with one another precisely because
 * they are all derived from the same vouchers; the moment one of them is
 * maintained separately, it can disagree, and reconciling four documents by
 * hand is the work this feature exists to abolish.
 *
 * Their financial year runs 1 April to 31 March, which every period default
 * here follows.
 */
@Injectable()
export class LedgerReportsService {
  constructor(
    @InjectRepository(GlGroupEntity)
    private readonly groupRepo: Repository<GlGroupEntity>,
    @InjectRepository(GlAccountEntity)
    private readonly accountRepo: Repository<GlAccountEntity>,
    @InjectRepository(JournalEntryEntity)
    private readonly entryRepo: Repository<JournalEntryEntity>,
    @InjectRepository(JournalLineEntity)
    private readonly lineRepo: Repository<JournalLineEntity>,
    private readonly dataSource: DataSource,
  ) {}

  /** 1 April of the financial year containing `asOn`. */
  fyStart(asOn: string): string {
    const d = new Date(asOn);
    const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
    return `${y}-04-01`;
  }

  // ══════════════ Day Book ══════════════

  /**
   * Every voucher for a date, grouped by ledger head with per-head subtotals
   * and a closing total — the exact shape of their printed Day Book, down to
   * the Ledg. Code / Particular / Doc No / Credit / Debit columns.
   */
  /**
   * The language this reader is reading in.
   *
   * Same source the system-message translator uses
   * (SystemMessageService.resolveRequestLanguage), so a statement and the
   * toast that announces it can never disagree about what language the
   * person is in.
   */
  langOf(user: UserEntity): string {
    // The language being VIEWED wins over the one saved on the profile: a
    // person who switches language mid-session expects the ledger to follow,
    // and every other localised path in the app already resolves the header
    // first (see resolveRequestLanguage).
    return (user as any)?.requestLanguage
      || (user as any)?.preferences?.language
      || 'en';
  }

  /**
   * A head's name in that language, resolved in SQL.
   *
   * The code is whitelisted rather than passed as a bind parameter because
   * this expression has to appear in GROUP BY as well as SELECT, where
   * Postgres matches it textually; anything that is not a plain language tag
   * is refused and falls back to English before it can reach the query.
   */
  /**
   * The member's full name, assembled from the customer joined through the
   * line's account. Middle name is optional, so it is filtered out rather
   * than concatenated as an empty string with stray spaces around it.
   */
  private holderNameSql(alias = 'cu'): string {
    return `NULLIF(BTRIM(CONCAT_WS(' ', NULLIF(${alias}."firstName", ''), `
      + `NULLIF(${alias}."middleName", ''), NULLIF(${alias}."lastName", ''))), '')`;
  }

  private nameSql(alias: string, lang: string): string {
    const safe = /^[a-z]{2,8}(-[a-z]{2,8})?$/i.test(lang) ? lang.toLowerCase() : 'en';
    return `COALESCE(NULLIF(${alias}."names"->>'${safe}', ''), ${alias}."nameEn")`;
  }

  async dayBook(
    bankId: string,
    user: UserEntity,
    opts: { date: string; branchId?: string },
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");

    // Which entries touched cash. A transfer between the society's own
    // accounts moves no money through the drawer, and their day book marks
    // those with a C and totals them separately — without it, a page of
    // movement says nothing about how much cash actually changed hands.
    const cashEntryRows = await this.lineRepo
      .createQueryBuilder('l')
      .select('DISTINCT l."entryId"', 'entryId')
      .innerJoin(GlAccountEntity, 'ca', 'ca.id = l."glAccountId"')
      .innerJoin(JournalEntryEntity, 'ce', 'ce.id = l."entryId" AND ce.deleted_at IS NULL')
      .where('l."bankId" = :bankId', { bankId })
      .andWhere('ca."systemKey" = :key', { key: 'CASH_IN_HAND' })
      .andWhere('ce."entryDate" = :date', { date: opts.date })
      .andWhere('l.deleted_at IS NULL')
      .getRawMany<{ entryId: string }>();
    const cashEntries = new Set(cashEntryRows.map((r) => r.entryId));

    const q = this.lineRepo
      .createQueryBuilder('l')
      .innerJoin(JournalEntryEntity, 'e', 'e.id = l."entryId"')
      .innerJoin(GlAccountEntity, 'a', 'a.id = l."glAccountId"')
      // The member's own account number, which is what a teller reads back
      // across the counter. Left join: a head-level line has no account.
      .leftJoin(AccountEntity, 'acc', 'acc.id = l."accountId"')
      // Whose account it is — the Particular column names the member.
      .leftJoin(CustomerEntity, 'cu', 'cu.id = acc."customerId"')
      .select([
        'a.code AS "ledgerCode"',
        `${this.nameSql('a', this.langOf(user))} AS "ledgerNameEn"`,
        'a."nameKn" AS "ledgerNameKn"',
        'e."docNo" AS "docNo"',
        'e."entryNumber" AS "entryNumber"',
        'e."voucherType" AS "voucherType"',
        'e.narration AS "narration"',
        'e."transactionId" AS "transactionId"',
        'e.id AS "entryId"',
        // Whether a branch manager may still correct this voucher from the
        // Day Book: not a member transaction, not already reversed, not a
        // reversal or the opening entry itself.
        `(e."transactionId" IS NULL AND e."isReversed" = false AND e."reversalOfEntryId" IS NULL AND e.source NOT IN ('OPENING', 'REVERSAL')) AS "adjustable"`,
        'l.particular AS "particular"',
        'l.debit AS "debit"',
        'l.credit AS "credit"',
        // Which member account this line is really about.
        //
        // A head-level line — cash, the bank balance, a loan control head —
        // carries no accountId of its own, so both the number and the name
        // sat blank on exactly the rows a clerk most wants to trace. Resolved
        // once here and used for BOTH columns, so they can never disagree:
        //
        //   1. the line's own account, when it has one
        //   2. the single member account on the same voucher — only when
        //      there is exactly one. A transfer between two members has two,
        //      and naming either would be half true; blank beats wrong.
        //   3. the loan account behind the voucher's source application —
        //      loan events name the application, and only the principal leg
        //      (when there is one) carries the account, so an interest-only
        //      repayment or an accrual had nothing on any line.
        // Only the RAW ingredients here. Resolving the member's account used
        // to be done inline, as a COALESCE of two correlated subqueries —
        // repeated for the number AND the name, so four per row. Postgres
        // planned that badly enough to take over three seconds on 71 lines
        // while every other ledger report answered in under seventy
        // milliseconds. The same answer is assembled below from three
        // set-based lookups instead, which is both faster and easier to
        // read than the nested COALESCE ever was.
        'l."accountId" AS "lineAccountId"',
        'e."sourceId" AS "sourceId"',
      ])
      .where('l."bankId" = :bankId', { bankId })
      .andWhere('e."entryDate" = :date', { date: opts.date })
      .andWhere('l.deleted_at IS NULL')
      .andWhere('e.deleted_at IS NULL');
    if (opts.branchId) q.andWhere('e."branchId" = :branchId', { branchId: opts.branchId });

    const rows = await q
      .orderBy('a.code', 'ASC')
      .addOrderBy('e."docNo"', 'ASC')
      .addOrderBy('l."lineOrder"', 'ASC')
      .getRawMany();

    // ── Which member each line belongs to ────────────────────────────────
    //
    // Three ways a line names an account, in order of directness:
    //   1. the line carries it itself;
    //   2. every line of the entry that DOES carry one names the same member,
    //      so the entry as a whole is about that member — a fee or interest
    //      leg posted at head level then inherits it;
    //   3. the voucher's source is a loan application, and the loan account
    //      is on the application rather than on any line (an interest-only
    //      accrual has nothing on any line at all).
    //
    // Done as three lookups over the whole page rather than per row: the
    // per-row version was the reason this report took seconds.
    const entryIds = [...new Set(rows.map((r: any) => r.entryId).filter(Boolean))];
    const sourceIds = [...new Set(rows.map((r: any) => r.sourceId).filter(Boolean))];

    const soleAccountByEntry = new Map<string, string>();
    if (entryIds.length) {
      const sole = await this.lineRepo
        .createQueryBuilder('l2')
        .select('l2."entryId"', 'entryId')
        .addSelect('MIN(l2."accountId"::text)', 'accountId')
        .where('l2."entryId" IN (:...ids)', { ids: entryIds })
        .andWhere('l2."accountId" IS NOT NULL')
        .andWhere('l2.deleted_at IS NULL')
        .groupBy('l2."entryId"')
        // Only when the entry points at exactly ONE member. Two members in
        // one entry (a transfer) must not have either name put on a line
        // that names neither.
        .having('COUNT(DISTINCT l2."accountId") = 1')
        .getRawMany<{ entryId: string; accountId: string }>();
      sole.forEach((r) => soleAccountByEntry.set(r.entryId, r.accountId));
    }

    const loanAccountBySource = new Map<string, string>();
    if (sourceIds.length) {
      const loans = await this.lineRepo.manager
        .createQueryBuilder()
        .select('la.id', 'id')
        .addSelect('la."loanAccountId"', 'loanAccountId')
        .from('loan_applications', 'la')
        .where('la.id IN (:...ids)', { ids: sourceIds })
        .andWhere('la."loanAccountId" IS NOT NULL')
        .getRawMany<{ id: string; loanAccountId: string }>();
      loans.forEach((r) => loanAccountBySource.set(r.id, r.loanAccountId));
    }

    const resolvedIdFor = (r: any): string | null =>
      r.lineAccountId
      || soleAccountByEntry.get(r.entryId)
      || (r.sourceId ? loanAccountBySource.get(r.sourceId) : null)
      || null;

    const wantedAccountIds = [
      ...new Set(rows.map((r: any) => resolvedIdFor(r)).filter(Boolean) as string[]),
    ];
    const accountInfo = new Map<string, { accountNumber: string; holderName: string | null }>();
    if (wantedAccountIds.length) {
      const infos = await this.lineRepo.manager
        .createQueryBuilder()
        .select('a5.id', 'id')
        .addSelect('a5."accountNumber"', 'accountNumber')
        .addSelect(this.holderNameSql('cu5'), 'holderName')
        .from('accounts', 'a5')
        .leftJoin('customers', 'cu5', 'cu5.id = a5."customerId"')
        .where('a5.id IN (:...ids)', { ids: wantedAccountIds })
        .getRawMany<{ id: string; accountNumber: string; holderName: string | null }>();
      infos.forEach((r) =>
        accountInfo.set(r.id, { accountNumber: r.accountNumber, holderName: r.holderName }));
    }

    // Group in code, not SQL: the printed book shows a subtotal after each
    // head, which a flat result set cannot express.
    const groups = new Map<number, any>();
    for (const r of rows) {
      const key = Number(r.ledgerCode);
      if (!groups.has(key)) {
        groups.set(key, {
          ledgerCode: key,
          ledgerNameEn: r.ledgerNameEn,
          ledgerNameKn: r.ledgerNameKn,
          lines: [],
          debitTotal: 0,
          creditTotal: 0,
        });
      }
      const g = groups.get(key);
      const debit = Number(r.debit);
      const credit = Number(r.credit);
      const resolvedId = resolvedIdFor(r);
      const info = resolvedId ? accountInfo.get(resolvedId) : undefined;
      g.lines.push({
        docNo: r.docNo,
        entryId: r.entryId,
        entryNumber: r.entryNumber,
        voucherType: r.voucherType,
        // A line on a member's account is printed under that member's
        // name. Only head-level lines fall back to what was written.
        particular: info?.holderName ?? r.particular ?? r.narration,
        transactionId: r.transactionId,
        adjustable: r.adjustable === true || r.adjustable === 't',
        // Their Acno column.
        accountNumber: info?.accountNumber ?? null,
        // Their C column: this entry never touched the cash head.
        contra: !cashEntries.has(r.entryId),
        debit,
        credit,
      });
      g.debitTotal = Number((g.debitTotal + debit).toFixed(2));
      g.creditTotal = Number((g.creditTotal + credit).toFixed(2));
    }

    const data = [...groups.values()];

    // ── The cash proof ────────────────────────────────────────────────────
    // Debit and credit totals balance by construction — the database will
    // not accept an entry that does not — so they say nothing about the
    // money in the drawer. This is the figure the branch closes on: what
    // was carried in, what came over the counter, what went out, and what
    // should therefore be there to count.
    const cashHead = await this.accountRepo.findOne({
      where: { bankId, systemKey: 'CASH_IN_HAND', deletedAt: IsNull() },
    });
    let cash: {
      headCode: number | null; headName: string | null;
      opening: number; receipts: number; payments: number; closing: number;
      // Split the way their footer splits it: what went through the drawer,
      // and what was only moved between the society's own accounts.
      cashReceipt: number; cashPayment: number;
      contraReceipt: number; contraPayment: number;
    } | null = null;

    if (cashHead) {
      const movement = async (from: 'before' | 'on') => {
        const cq = this.lineRepo
          .createQueryBuilder('l')
          .select('COALESCE(SUM(l.debit), 0)', 'dr')
          .addSelect('COALESCE(SUM(l.credit), 0)', 'cr')
          .innerJoin(JournalEntryEntity, 'e', 'e.id = l."entryId" AND e.deleted_at IS NULL')
          .where('l."glAccountId" = :id', { id: cashHead.id })
          .andWhere('l.deleted_at IS NULL')
          .andWhere(from === 'before' ? 'e."entryDate" < :date' : 'e."entryDate" = :date',
            { date: opts.date });
        if (opts.branchId) cq.andWhere('e."branchId" = :branchId', { branchId: opts.branchId });
        const row = await cq.getRawOne<{ dr: string; cr: string }>();
        return { dr: Number(row?.dr ?? 0), cr: Number(row?.cr ?? 0) };
      };

      // Their ನಗದು ಅಂತೂ / ಹೊಂದಾಣಿಕೆ ಅಂತೂ — how much of the day's movement
      // went through the drawer, and how much was a transfer between the
      // society's own accounts. Mixing the two makes a busy day look like a
      // busy till.
      let cashSideReceipt = 0, cashSidePayment = 0, contraReceipt = 0, contraPayment = 0;
      for (const g of data) {
        // The cash head's OWN line is skipped on the cash side. It is the
        // other half of the same movement, and counting it too made a single
        // ₹990 payment print as "Receipt ₹990 · Payment ₹990" — money that
        // both arrived and left, which is not what happened. What belongs in
        // these columns is the head the cash went TO or came FROM, exactly as
        // a paper day book lists the contra head beside the amount.
        const isCashHead = cashHead !== null && g.ledgerCode === cashHead.code;
        for (const line of g.lines) {
          if (line.contra) {
            contraReceipt += line.credit;
            contraPayment += line.debit;
          } else if (!isCashHead) {
            // A debit on the other head means cash left to fund it; a credit
            // means cash came in from it.
            cashSideReceipt += line.credit;
            cashSidePayment += line.debit;
          }
        }
      }

      const before = await movement('before');
      const today = await movement('on');
      const money = (n: number) => Number(n.toFixed(2));
      // Cash is an asset: a debit brings money in, a credit pays it out.
      const opening = money(before.dr - before.cr);
      const receipts = money(today.dr);
      const payments = money(today.cr);
      cash = {
        headCode: cashHead.code,
        headName: cashHead.nameEn,
        opening,
        receipts,
        payments,
        closing: money(opening + receipts - payments),
        // The day's movement split the way their footer splits it.
        cashReceipt: money(cashSideReceipt),
        cashPayment: money(cashSidePayment),
        contraReceipt: money(contraReceipt),
        contraPayment: money(contraPayment),
      };
    }

    return {
      success: true,
      data: {
        date: opts.date,
        groups: data,
        debitTotal: Number(data.reduce((s, g) => s + g.debitTotal, 0).toFixed(2)),
        creditTotal: Number(data.reduce((s, g) => s + g.creditTotal, 0).toFixed(2)),
        voucherCount: new Set(rows.map((r) => r.entryId)).size,
        cash,
      },
    };
  }

  // ══════════════ Trial Balance ══════════════

  /**
   * Every head with its debit and credit totals. It balances by construction
   * — the database will not accept an unbalanced entry — so an out-of-balance
   * trial balance is impossible rather than something to hunt for.
   */
  async trialBalance(
    bankId: string,
    user: UserEntity,
    opts: { asOn: string; from?: string; branchId?: string | null },
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    const from = opts.from ?? this.fyStart(opts.asOn);

    const qb = this.lineRepo
      .createQueryBuilder('l')
      .innerJoin(JournalEntryEntity, 'e', 'e.id = l."entryId"')
      .innerJoin(GlAccountEntity, 'a', 'a.id = l."glAccountId"')
      .innerJoin(GlGroupEntity, 'g', 'g.id = a."groupId"')
      .select([
        'a.id AS "glAccountId"',
        'a.code AS "code"',
        `${this.nameSql('a', this.langOf(user))} AS "nameEn"`,
        'a."nameKn" AS "nameKn"',
        'g.type AS "groupType"',
        `${this.nameSql('g', this.langOf(user))} AS "groupNameEn"`,
        'a."isActive" AS "isActive"',
        'COALESCE(SUM(l.debit), 0) AS "debit"',
        'COALESCE(SUM(l.credit), 0) AS "credit"',
      ])
      .where('l."bankId" = :bankId', { bankId })
      .andWhere('e."entryDate" BETWEEN :from AND :asOn', { from, asOn: opts.asOn })
      .andWhere('l.deleted_at IS NULL')
      .andWhere('e.deleted_at IS NULL');
    // A branch trial balance is what an auditor visiting that branch is
    // handed; it reads the entries, not the rollup, because it needs the
    // debit and credit sides separately rather than a net balance.
    if (opts.branchId) {
      qb.andWhere('e."branchId" = :branchId', { branchId: opts.branchId });
    }
    const rows = await qb
      .groupBy('a.id')
      .addGroupBy('a.code')
      .addGroupBy(this.nameSql('a', this.langOf(user)))
      .addGroupBy('a."nameKn"')
      .addGroupBy('a."isActive"')
      .addGroupBy('g.type')
      .addGroupBy(this.nameSql('g', this.langOf(user)))
      .orderBy('a.code', 'ASC')
      .getRawMany();

    const data = rows
      .map((r) => ({
        glAccountId: r.glAccountId,
        code: Number(r.code),
        nameEn: r.nameEn,
        nameKn: r.nameKn,
        groupType: r.groupType,
        groupNameEn: r.groupNameEn,
        isActive: r.isActive !== false,
        debit: Number(Number(r.debit).toFixed(2)),
        credit: Number(Number(r.credit).toFixed(2)),
        balance: Number((Number(r.credit) - Number(r.debit)).toFixed(2)),
      }))
      // Everything that moved is listed, retired heads included. A trial
      // balance is a proof: its totals have to equal the journal's, so
      // hiding even a head whose debits and credits cancel makes it stop
      // proving anything. (Tried that; the paisa oracle caught it ₹10 out.)
      // A folded-away duplicate is dealt with by RENAMING it, not by
      // dropping it from the page.
      .map(({ isActive: _unused, ...row }) => row);

    const debitTotal = Number(data.reduce((s, r) => s + r.debit, 0).toFixed(2));
    const creditTotal = Number(data.reduce((s, r) => s + r.credit, 0).toFixed(2));
    return {
      success: true,
      data: {
        from, asOn: opts.asOn, rows: data,
        debitTotal, creditTotal,
        inBalance: Math.abs(debitTotal - creditTotal) < 0.005,
      },
    };
  }

  // ══════════════ Profit & Loss ══════════════

  /**
   * Income against expenditure for a period, with the difference shown as
   * Net Profit on whichever side balances the statement — exactly how theirs
   * prints, with Net Profit sitting under Expenditures when the society is
   * in surplus.
   */
  async profitAndLoss(
    bankId: string,
    user: UserEntity,
    opts: { from?: string; to: string; compare?: boolean; compareTo?: string | null; branchId?: string | null },
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    const from = opts.from ?? this.fyStart(opts.to);
    const grouped = await this.groupedBalances(bankId, from, opts.to, [
      GlGroupType.INCOME,
      GlGroupType.EXPENDITURE,
    ], opts.branchId, this.langOf(user));

    const income = grouped.filter((g) => g.type === GlGroupType.INCOME);
    const expenditure = grouped.filter((g) => g.type === GlGroupType.EXPENDITURE);
    const incomeTotal = Number(income.reduce((s, g) => s + g.total, 0).toFixed(2));
    const expenditureTotal = Number(expenditure.reduce((s, g) => s + g.total, 0).toFixed(2));
    const netProfit = Number((incomeTotal - expenditureTotal).toFixed(2));

    // The prior financial year, for the "2 Years" variant.
    let previous: any = null;
    if (opts.compare) {
      // Shifting BOTH ends keeps the comparative period the same length as
      // the one on screen; comparing a year against a week says nothing.
      const span = new Date(opts.to).getTime() - new Date(from).getTime();
      const prevTo = opts.compareTo || this.aYearBefore(opts.to);
      const prevFromDate = new Date(new Date(prevTo).getTime() - span);
      const p = (n: number) => String(n).padStart(2, '0');
      const prevFrom = `${prevFromDate.getFullYear()}-${p(prevFromDate.getMonth() + 1)}-${p(prevFromDate.getDate())}`;
      const prev = await this.profitAndLoss(bankId, user, {
        from: prevFrom, to: prevTo, branchId: opts.branchId,
      });
      const openedOn = await this.booksOpenedOn(bankId);
      previous = {
        from: prevFrom, to: prevTo,
        beforeBooksOpened: !!openedOn && prevTo < openedOn,
        booksOpenedOn: openedOn,
        income: prev.data.income,
        expenditure: prev.data.expenditure,
        incomeTotal: prev.data.incomeTotal,
        expenditureTotal: prev.data.expenditureTotal,
        netProfit: prev.data.netProfit,
      };
    }

    return {
      success: true,
      data: {
        from, to: opts.to,
        income, expenditure,
        incomeTotal, expenditureTotal,
        netProfit,
        // Which column the balancing figure prints in.
        netProfitSide: netProfit >= 0 ? 'EXPENDITURE' : 'INCOME',
        grandTotal: Number(Math.max(incomeTotal, expenditureTotal).toFixed(2)),
        previous,
      },
    };
  }

  // ══════════════ Balance Sheet ══════════════

  /**
   * Liabilities against assets as at a date, in their two-column form, with
   * the period's Net Profit carried onto the liabilities side. Both totals
   * agree by construction; if they ever did not, the journal itself would be
   * unbalanced, which the database prevents.
   */
  /**
   * `compare` adds the prior year's figures alongside.
   *
   * Not a nicety — their printed balance sheet carries a prior-year column
   * (the 29/08/2025 column beside 29/08/2026), and they keep separate
   * "Balance Sheet - 2 Years" and "Profit & Loss A/c - 2 Years" reports. A
   * statement without it is not the statement their auditor reads.
   */
  async balanceSheet(
    bankId: string,
    user: UserEntity,
    opts: { asOn: string; compare?: boolean; compareTo?: string | null; branchId?: string | null },
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    const from = this.fyStart(opts.asOn);

    // Assets and liabilities accumulate from the beginning of the books;
    // income and expenditure only within the year, because they are closed
    // out into reserves at year end.
    const balanceGroups = await this.groupedBalances(bankId, null, opts.asOn, [
      GlGroupType.LIABILITY,
      GlGroupType.ASSET,
    ], opts.branchId, this.langOf(user));
    // Same scope as the sections above. Without branchId this returned the
    // whole bank's profit against one branch's liabilities, and the sheet
    // was out by exactly the profit earned outside this branch.
    const pl = await this.profitAndLoss(bankId, user, {
      from, to: opts.asOn, branchId: opts.branchId,
    });
    const netProfit = pl.data.netProfit;
    // Income and expenditure from BEFORE this year that no year-end close
    // has cleared. Leaving it out was the bug: once back-dated entries put
    // income into an earlier, never-closed year, the sheet came out short by
    // exactly that year's surplus while the books themselves were fine.
    const earlier = await this.earlierYearsResult(bankId, from, opts.branchId);

    const liabilities = balanceGroups.filter((g) => g.type === GlGroupType.LIABILITY);
    // Already sign-normalised by groupedBalances — flipping again here was a
    // double negation that put assets back upside down.
    const assets = balanceGroups.filter((g) => g.type === GlGroupType.ASSET);

    if (Math.abs(netProfit) > 0.005) {
      liabilities.push({
        groupId: 'NET_PROFIT',
        type: GlGroupType.LIABILITY,
        // Deliberately no code. This row is computed, not a head anyone can
        // post to, and borrowing a number prints something that means a real
        // head in the reader's own chart — 12 is Election Fee in the society
        // whose index prompted this.
        code: null,
        nameEn: netProfit >= 0 ? 'Net Profit' : 'Net Loss',
        nameKn: netProfit >= 0 ? 'ನಿವ್ವಳ ಲಾಭ' : 'ನಿವ್ವಳ ನಷ್ಟ',
        displayOrder: 999,
        total: netProfit,
        accounts: [{
          glAccountId: 'NET_PROFIT',
          code: 12,
          nameEn: netProfit >= 0 ? 'Net Profit' : 'Net Loss',
          nameKn: netProfit >= 0 ? 'ನಿವ್ವಳ ಲಾಭ' : 'ನಿವ್ವಳ ನಷ್ಟ',
          balance: netProfit,
        }],
      } as any);
    }
    if (Math.abs(earlier.total) > 0.005) {
      const surplus = earlier.total >= 0;
      liabilities.push({
        groupId: 'EARLIER_YEARS',
        type: GlGroupType.LIABILITY,
        code: null,
        nameEn: surplus ? 'Surplus of earlier years' : 'Deficit of earlier years',
        nameKn: surplus ? 'ಹಿಂದಿನ ವರ್ಷಗಳ ಲಾಭ' : 'ಹಿಂದಿನ ವರ್ಷಗಳ ನಷ್ಟ',
        displayOrder: 998,
        total: earlier.total,
        computed: true,
        accounts: earlier.years.filter((y) => Math.abs(y.net) > 0.005).map((y) => ({
          glAccountId: 'EARLIER_YEARS:' + y.from,
          code: null,
          nameEn: `FY ${y.label}${y.closed ? '' : ' (not closed)'}`,
          nameKn: `ಆ.ವ. ${y.label}${y.closed ? '' : ' (ಮುಕ್ತಾಯವಾಗಿಲ್ಲ)'}`,
          balance: y.net,
          fyFrom: y.from, fyTo: y.to, closed: y.closed,
        })),
      } as any);
    }

    const liabilitiesTotal = Number(liabilities.reduce((s, g) => s + g.total, 0).toFixed(2));
    const assetsTotal = Number(assets.reduce((s, g) => s + g.total, 0).toFixed(2));

    // Same date one year earlier. Computed by re-running the whole statement
    // rather than by differencing, because a comparative column has to be a
    // real balance sheet in its own right — that is what makes it comparable.
    let previous: any = null;
    if (opts.compare) {
      const prevAsOn = opts.compareTo || this.aYearBefore(opts.asOn);
      const prev = await this.balanceSheet(bankId, user, { asOn: prevAsOn, branchId: opts.branchId });
      const openedOn = await this.booksOpenedOn(bankId);
      previous = {
        asOn: prevAsOn,
        // An empty comparative column is usually not a fault — it is a date
        // before this society had any books. Say which.
        beforeBooksOpened: !!openedOn && prevAsOn < openedOn,
        booksOpenedOn: openedOn,
        liabilities: prev.data.liabilities,
        assets: prev.data.assets,
        liabilitiesTotal: prev.data.liabilitiesTotal,
        assetsTotal: prev.data.assetsTotal,
      };
    }

    // What this scope is NOT showing. A branch sheet excludes anything
    // posted at bank level — most often the opening balances, which are
    // entered for the society as a whole. Without this the reader sees two
    // very different totals and no reason for either.
    const outOfScope = opts.branchId
      ? await this.bankLevelHoldings(bankId, opts.asOn)
      : null;

    return {
      success: true,
      data: {
        asOn: opts.asOn,
        liabilities, assets,
        liabilitiesTotal, assetsTotal,
        netProfit,
        earlierYears: earlier,
        // The statement in one line, for the summary shown above it.
        computation: {
          fyFrom: from,
          liabilitiesExclProfit: Number((liabilitiesTotal - netProfit - earlier.total).toFixed(2)),
          netProfit,
          earlierYears: earlier.total,
          liabilitiesTotal,
          assetsTotal,
        },
        inBalance: Math.abs(liabilitiesTotal - assetsTotal) < 0.005,
        difference: Number((liabilitiesTotal - assetsTotal).toFixed(2)),
        outOfScope,
        previous,
      },
    };
  }

  /**
   * How much of the society sits at BANK level, outside any branch.
   *
   * Returns null when there is nothing there, so the caller can simply not
   * mention it — a note explaining a difference of zero is noise.
   *
   * `openingOnly` matters for the wording: if every bank-level entry is an
   * opening balance, the honest sentence is "the opening balances are held
   * for the society as a whole", which is a bookkeeping choice. If other
   * entries are mixed in, that is a different conversation.
   */
  private async bankLevelHoldings(bankId: string, asOn: string) {
    const rows = await this.dataSource.query(
      `SELECT g.type,
              ROUND(SUM(l.credit - l.debit)::numeric, 2) AS net
         FROM journal_lines l
         JOIN journal_entries e ON e.id = l."entryId"
         JOIN gl_accounts a ON a.id = l."glAccountId"
         JOIN gl_groups g ON g.id = a."groupId"
        WHERE e."bankId" = $1 AND e."branchId" IS NULL
          AND e."entryDate" <= $2
          AND e.deleted_at IS NULL AND l.deleted_at IS NULL
        GROUP BY g.type`, [bankId, asOn]);
    if (!rows.length) return null;

    const of = (t: string) => Number(rows.find((r: any) => r.type === t)?.net ?? 0);
    // Assets are debit-natured, so their credit-minus-debit total is negative.
    const total = Number((-of('ASSET')).toFixed(2));
    if (Math.abs(total) < 0.005) return null;

    // WHICH heads, so the note can name them rather than characterise them.
    // An earlier version said "mostly opening balances", which stopped being
    // true the moment anything else was posted at bank level.
    const heads = await this.dataSource.query(
      `SELECT a.code,
              ${this.nameSql('a', 'en')} AS "nameEn",
              ROUND(SUM(l.credit - l.debit)::numeric, 2) AS net
         FROM journal_lines l
         JOIN journal_entries e ON e.id = l."entryId"
         JOIN gl_accounts a ON a.id = l."glAccountId"
         JOIN gl_groups g ON g.id = a."groupId"
        WHERE e."bankId" = $1 AND e."branchId" IS NULL
          AND e."entryDate" <= $2
          AND e.deleted_at IS NULL AND l.deleted_at IS NULL
          AND g.type = 'ASSET'
        GROUP BY a.code, a."names", a."nameEn"
       HAVING ROUND(SUM(l.credit - l.debit)::numeric, 2) <> 0
        ORDER BY ABS(SUM(l.credit - l.debit)) DESC
        LIMIT 6`, [bankId, asOn]);

    return {
      total,
      // ASSET heads only, and SIGNED. `total` is the net asset position held
      // outside any branch, so only asset heads can add up to it, and a head
      // that is negative has to look negative or the line will not tot.
      heads: heads.map((h: any) => ({
        code: h.code,
        nameEn: h.nameEn,
        amount: -Number(h.net),
      })),
    };
  }

  /**
   * Income less expenditure for every financial year before `before`, one
   * row per year, with whether that year has been closed.
   *
   * At bank level a closed year nets to nil (its closing entry zeroes the
   * income and expenditure heads), so anything left here is a year nobody
   * closed. A branch keeps its own figure even after a close, because the
   * closing entry is posted for the society as a whole, not per branch —
   * that is why `closed` is reported rather than inferred from the amount.
   */
  async earlierYearsResult(bankId: string, before: string, branchId?: string | null) {
    const params: unknown[] = [bankId, before];
    let branchSql = '';
    if (branchId) { params.push(branchId); branchSql = 'AND l."branchId" = $3'; }
    const rows = await this.dataSource.query(
      `SELECT (EXTRACT(YEAR FROM l."date" - INTERVAL '3 months'))::int AS fy,
              ROUND(SUM(CASE WHEN g.type = 'INCOME' THEN l.credit - l.debit ELSE 0 END)::numeric, 2) AS income,
              ROUND(SUM(CASE WHEN g.type = 'EXPENDITURE' THEN l.debit - l.credit ELSE 0 END)::numeric, 2) AS expenditure
         FROM gl_daily_balances l
         JOIN gl_accounts a ON a.id = l."glAccountId"
         JOIN gl_groups g ON g.id = a."groupId"
        WHERE l."bankId" = $1 AND l."date" < $2 ${branchSql}
          AND g.type IN ('INCOME', 'EXPENDITURE')
        GROUP BY 1 ORDER BY 1`, params);
    const closes = await this.dataSource.query(
      `SELECT "fromDate"::text AS f, "toDate"::text AS t FROM ledger_period_closes
        WHERE "bankId" = $1 AND "periodType" = 'YEAR' AND "isReopened" = false`, [bankId]);
    const years = rows.map((r: any) => {
      const y = Number(r.fy);
      const from = `${y}-04-01`, to = `${y + 1}-03-31`;
      const income = Number(r.income), expenditure = Number(r.expenditure);
      return {
        label: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
        from, to, income, expenditure,
        net: Number((income - expenditure).toFixed(2)),
        closed: closes.some((c: any) => c.f <= from && c.t >= to),
      };
    }).filter((y: any) => Math.abs(y.income) > 0.005 || Math.abs(y.expenditure) > 0.005);
    const total = Number(years.reduce((s: number, y: any) => s + y.net, 0).toFixed(2));
    return { total, years };
  }

  /**
   * The day this society's books start, or null before they are opened.
   * A comparative column dated before it can only ever be empty, and
   * saying so is kinder than printing a column of dashes.
   */
  private async booksOpenedOn(bankId: string): Promise<string | null> {
    const row = await this.dataSource.query(
      `SELECT MIN("entryDate")::text AS d
         FROM journal_entries
        WHERE "bankId" = $1 AND source = 'OPENING'
          AND deleted_at IS NULL AND "isReversed" = false`, [bankId]);
    return row?.[0]?.d ?? null;
  }

  /** One year before `d`, the statutory default for a comparative column. */
  private aYearBefore(d: string): string {
    const x = new Date(d);
    x.setFullYear(x.getFullYear() - 1);
    const p = (n: number) => String(n).padStart(2, '0');
    // Local parts, not toISOString(): a date at local midnight converts to
    // the PREVIOUS day in UTC, which would shift the comparison by a day.
    return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}`;
  }

  // ══════════════ Why is it out of balance? ══════════════

  /**
   * Chase down a balance-sheet difference.
   *
   * Returns the difference and a list of findings, worst first. An empty
   * list with a non-zero difference is itself informative: it means the
   * books are internally consistent and the report is at fault, which is a
   * different bug from bad data.
   */
  async balanceCheck(
    bankId: string,
    user: UserEntity,
    opts: { asOn: string; branchId?: string | null },
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    const sheet = await this.balanceSheet(bankId, user, opts);
    const difference = Number(sheet.data.difference ?? 0);
    const findings: Array<{
      code: string; severity: 'error' | 'warning' | 'info';
      amount: number | null; count: number; detail: Record<string, unknown>;
    }> = [];

    const branchWhere = opts.branchId ? 'AND e."branchId" = $2' : '';
    const params: unknown[] = opts.branchId ? [bankId, opts.branchId] : [bankId];

    // 1. A voucher whose two sides disagree.
    const unbalanced = await this.dataSource.query(
      `SELECT e."entryNumber", e."entryDate",
              ROUND(SUM(l.debit)::numeric,2) AS dr, ROUND(SUM(l.credit)::numeric,2) AS cr
         FROM journal_entries e JOIN journal_lines l ON l."entryId" = e.id
        WHERE e."bankId" = $1 ${branchWhere}
          AND e.deleted_at IS NULL AND l.deleted_at IS NULL
        GROUP BY e."entryNumber", e."entryDate"
       HAVING ROUND(SUM(l.debit)::numeric,2) <> ROUND(SUM(l.credit)::numeric,2)
        ORDER BY e."entryDate" DESC LIMIT 20`, params);
    if (unbalanced.length) {
      findings.push({
        code: 'UNBALANCED_ENTRY', severity: 'error',
        amount: unbalanced.reduce((a: number, r: any) => a + (Number(r.dr) - Number(r.cr)), 0),
        count: unbalanced.length, detail: { entries: unbalanced },
      });
    }

    // 2. The sheet reads the rollup; has it drifted from the journal?
    const drift = await this.dataSource.query(
      `WITH j AS (
         SELECT l."glAccountId" AS id, ROUND(SUM(l.credit - l.debit)::numeric,2) AS v
           FROM journal_lines l JOIN journal_entries e ON e.id = l."entryId"
          WHERE e."bankId" = $1 AND e.deleted_at IS NULL AND l.deleted_at IS NULL
          GROUP BY 1),
            r AS (
         SELECT "glAccountId" AS id, ROUND(SUM(credit - debit)::numeric,2) AS v
           FROM gl_daily_balances WHERE "bankId" = $1 GROUP BY 1)
       SELECT a.code, a."nameEn",
              COALESCE(j.v,0) AS journal, COALESCE(r.v,0) AS rollup,
              ROUND((COALESCE(r.v,0) - COALESCE(j.v,0))::numeric,2) AS drift
         FROM j FULL OUTER JOIN r ON r.id = j.id
         JOIN gl_accounts a ON a.id = COALESCE(j.id, r.id)
        WHERE ROUND((COALESCE(r.v,0) - COALESCE(j.v,0))::numeric,2) <> 0
        ORDER BY ABS(COALESCE(r.v,0) - COALESCE(j.v,0)) DESC LIMIT 20`, [bankId]);
    if (drift.length) {
      findings.push({
        code: 'ROLLUP_DRIFT', severity: 'error',
        amount: Number(drift.reduce((a: number, r: any) => a + Number(r.drift), 0).toFixed(2)),
        count: drift.length, detail: { heads: drift },
      });
    }

    // 3. Money on a head that belongs to no section of the sheet.
    const orphaned = await this.dataSource.query(
      `SELECT a.code, a."nameEn", a."isActive",
              (a."groupId" IS NULL) AS no_group,
              ROUND(SUM(l.credit - l.debit)::numeric,2) AS net
         FROM journal_lines l
         JOIN journal_entries e ON e.id = l."entryId"
         JOIN gl_accounts a ON a.id = l."glAccountId"
        WHERE e."bankId" = $1 ${branchWhere}
          AND e.deleted_at IS NULL AND l.deleted_at IS NULL
          AND (a."groupId" IS NULL OR a."isActive" = false OR a.deleted_at IS NOT NULL)
        GROUP BY a.code, a."nameEn", a."isActive", a."groupId"
       -- Only a head still HOLDING something can move either total; a
       -- retired head at nil is harmless and reporting it is just noise.
       HAVING ROUND(SUM(l.credit - l.debit)::numeric,2) <> 0`, params);
    if (orphaned.length) {
      findings.push({
        code: 'ORPHANED_HEAD', severity: 'error',
        amount: Number(orphaned.reduce((a: number, r: any) => a + Number(r.net), 0).toFixed(2)),
        count: orphaned.length, detail: { heads: orphaned },
      });
    }

    // 4. Suspense: not an imbalance, but usually the thing being hunted.
    const suspense = await this.dataSource.query(
      `SELECT a.code, a."nameEn", ROUND(SUM(l.credit - l.debit)::numeric,2) AS net,
              COUNT(*)::int AS lines
         FROM journal_lines l
         JOIN journal_entries e ON e.id = l."entryId"
         JOIN gl_accounts a ON a.id = l."glAccountId"
        WHERE e."bankId" = $1 ${branchWhere}
          AND e.deleted_at IS NULL AND l.deleted_at IS NULL AND a.kind = 'SUSPENSE'
        GROUP BY a.code, a."nameEn"
       HAVING ROUND(SUM(l.credit - l.debit)::numeric,2) <> 0`, params);
    if (suspense.length) {
      findings.push({
        code: 'SUSPENSE_BALANCE', severity: 'warning',
        amount: Number(suspense.reduce((a: number, r: any) => a + Number(r.net), 0).toFixed(2)),
        count: suspense.reduce((a: number, r: any) => a + Number(r.lines), 0),
        detail: { heads: suspense },
      });
    }

    // 5. An earlier year still open. Not an error — the sheet now carries its
    // surplus as its own line — but it is the thing to fix: until the year is
    // closed its profit sits in neither the reserves nor this year's figure.
    const open = (sheet.data.earlierYears?.years ?? []).filter((y: any) => !y.closed && Math.abs(y.net) > 0.005);
    if (open.length) {
      findings.push({
        code: 'EARLIER_YEAR_NOT_CLOSED', severity: 'warning',
        amount: Number(open.reduce((a: number, y: any) => a + y.net, 0).toFixed(2)),
        count: open.length,
        detail: { years: open },
      });
    }

    // 6. Nothing found in the data, but the sheet still does not balance.
    if (Math.abs(difference) >= 0.005 && findings.every((f) => f.severity !== 'error')) {
      findings.push({
        code: 'REPORT_ONLY', severity: 'error', amount: difference, count: 0,
        detail: {
          note: 'Every entry balances and the rollup agrees with the journal, '
            + 'so the difference is in how this report is built rather than in the books.',
        },
      });
    }

    return {
      success: true,
      data: {
        asOn: opts.asOn,
        branchId: opts.branchId ?? null,
        difference,
        inBalance: Math.abs(difference) < 0.005,
        // The two sides as the sheet built them, so the modal can show the sum.
        liabilitiesTotal: sheet.data.liabilitiesTotal,
        assetsTotal: sheet.data.assetsTotal,
        netProfit: sheet.data.netProfit,
        earlierYears: sheet.data.earlierYears,
        findings,
      },
    };
  }

  // ══════════════ Ledger drill-down ══════════════

  /** One head's entries over a period, with a running balance — their
   *  Ledger Details, and the drill-down target from every statement line. */
  async ledgerDetails(
    bankId: string,
    user: UserEntity,
    opts: { glAccountId: string; from?: string; to: string; branchId?: string | null },
  ) {
    TenantScope.assertBankAccess(user, bankId, "this bank's ledger");
    const from = opts.from ?? this.fyStart(opts.to);
    // A branch's view of a head is its own entries only — without this a
    // branch user read every branch's cash, bank and member lines here.
    const branchId = opts.branchId ?? null;

    const head = await this.accountRepo.findOne({
      where: { id: opts.glAccountId, bankId },
      relations: ['group'],
    });

    // Which way this head runs. An asset or an expense grows on the debit
    // side, a liability or income on the credit side, and a statement that
    // ignores the difference prints the society's own cash as a negative.
    const debitNatured = head?.group?.type === GlGroupType.ASSET
      || head?.group?.type === GlGroupType.EXPENDITURE;
    const naturalSql = debitNatured
      ? 'COALESCE(SUM(l.debit - l.credit), 0)'
      : 'COALESCE(SUM(l.credit - l.debit), 0)';

    const openingRow = await this.lineRepo
      .createQueryBuilder('l')
      .innerJoin(JournalEntryEntity, 'e', 'e.id = l."entryId"')
      .select(naturalSql, 'bal')
      .where('l."glAccountId" = :id', { id: opts.glAccountId })
      .andWhere('e."entryDate" < :from', { from })
      .andWhere('l.deleted_at IS NULL')
      .andWhere('e.deleted_at IS NULL')
      .andWhere(branchId ? 'e."branchId" = :branchId' : '1=1', { branchId })
      .getRawOne<{ bal: string }>();
    let running = Number(Number(openingRow?.bal ?? 0).toFixed(2));
    const opening = running;

    const rows = await this.lineRepo
      .createQueryBuilder('l')
      .innerJoin(JournalEntryEntity, 'e', 'e.id = l."entryId"')
      // Same member resolution as the main day book, so the two books never
      // name the same line differently.
      .leftJoin(AccountEntity, 'acc', 'acc.id = l."accountId"')
      .leftJoin(CustomerEntity, 'cu', 'cu.id = acc."customerId"')
      .select([
        'e."entryDate" AS "entryDate"',
        'e."docNo" AS "docNo"',
        'e."entryNumber" AS "entryNumber"',
        'e.narration AS "narration"',
        'e."transactionId" AS "transactionId"',
        'e.id AS "entryId"',
        'l.particular AS "particular"',
        `${this.holderNameSql('cu')} AS "holderName"`,
        'l.debit AS "debit"',
        'l.credit AS "credit"',
      ])
      .where('l."glAccountId" = :id', { id: opts.glAccountId })
      .andWhere('e."entryDate" BETWEEN :from AND :to', { from, to: opts.to })
      .andWhere('l.deleted_at IS NULL')
      .andWhere('e.deleted_at IS NULL')
      .andWhere(branchId ? 'e."branchId" = :branchId' : '1=1', { branchId })
      .orderBy('e."entryDate"', 'ASC')
      .addOrderBy('e."docNo"', 'ASC')
      .getRawMany();

    const lines = rows.map((r) => {
      const move = debitNatured
        ? Number(r.debit) - Number(r.credit)
        : Number(r.credit) - Number(r.debit);
      running = Number((running + move).toFixed(2));
      return {
        entryDate: r.entryDate,
        docNo: r.docNo,
        entryId: r.entryId,
        entryNumber: r.entryNumber,
        // A line on a member's account is printed under that member's
        // name. Only head-level lines fall back to what was written.
        particular: r.holderName ?? r.particular ?? r.narration,
        transactionId: r.transactionId,
        debit: Number(Number(r.debit).toFixed(2)),
        credit: Number(Number(r.credit).toFixed(2)),
        balance: running,
      };
    });

    return {
      success: true,
      data: {
        head: head
          // Loaded as an entity rather than through SQL, so the language map
          // is resolved here instead. Same rule, same fallback.
          ? {
              id: head.id,
              code: head.code,
              nameEn: head.names?.[this.langOf(user)] || head.nameEn,
              nameKn: head.nameKn,
              groupType: head.group?.type,
            }
          : null,
        // Which side a positive balance sits on, so the reader is not left
        // inferring it from the group type.
        naturalSide: debitNatured ? 'DR' : 'CR',
        from, to: opts.to,
        opening, closing: running, lines,
      },
    };
  }

  // ── shared: balances rolled up group -> head ───────────────────────────

  private async groupedBalances(
    bankId: string,
    from: string | null,
    to: string,
    types: GlGroupType[],
    branchId?: string | null,
    // Threaded through rather than read from a request, because this is the
    // shared engine behind both the P&L and the balance sheet and neither
    // should be able to render in a different language from the other.
    lang = 'en',
  ) {
    // Read from the daily rollup rather than the lines themselves. Same
    // money, same answer - see GlDailyBalanceEntity and the measurements in
    // migration 1787140000000 for why (5.5s vs 61ms at three years' volume).
    const q = this.dataSource
      .createQueryBuilder()
      .from('gl_daily_balances', 'l')
      .innerJoin(GlAccountEntity, 'a', 'a.id = l."glAccountId"')
      .innerJoin(GlGroupEntity, 'g', 'g.id = a."groupId"')
      .select([
        'g.id AS "groupId"',
        'g.type AS "type"',
        'g.code AS "groupCode"',
        `${this.nameSql('g', lang)} AS "groupNameEn"`,
        'g."nameKn" AS "groupNameKn"',
        'g."displayOrder" AS "displayOrder"',
        'a.id AS "glAccountId"',
        'a.code AS "code"',
        `${this.nameSql('a', lang)} AS "nameEn"`,
        'a."nameKn" AS "nameKn"',
        'COALESCE(SUM(l.credit - l.debit), 0) AS "balance"',
      ])
      .where('l."bankId" = :bankId', { bankId })
      .andWhere('g.type IN (:...types)', { types })
      .andWhere('l."date" <= :to', { to });
    if (from) q.andWhere('l."date" >= :from', { from });
    // A branch's books, exactly as their software presents them: not a
    // filtered view of the society, but that branch's own statement.
    if (branchId) q.andWhere('l."branchId" = :branchId', { branchId });

    const rows = await q
      .groupBy('g.id').addGroupBy('g.type').addGroupBy('g.code')
      .addGroupBy(this.nameSql('g', lang)).addGroupBy('g."nameKn"').addGroupBy('g."displayOrder"')
      .addGroupBy('a.id').addGroupBy('a.code').addGroupBy(this.nameSql('a', lang)).addGroupBy('a."nameKn"')
      .orderBy('g."displayOrder"', 'ASC')
      .addOrderBy('a.code', 'ASC')
      .getRawMany();

    const groups = new Map<string, any>();
    for (const r of rows) {
      // Assets and expenditure are debit-natured: their natural balance is
      // debit-minus-credit, the opposite of liabilities and income. Flip them
      // here so every statement receives the figure already in the sign it
      // prints in, and no caller has to remember to do it.
      const debitNatured =
        r.type === GlGroupType.ASSET || r.type === GlGroupType.EXPENDITURE;
      const raw = Number(Number(r.balance).toFixed(2));
      const bal = debitNatured ? Number((-raw).toFixed(2)) : raw;
      // A head with no movement at all does not print on their statement.
      if (Math.abs(bal) < 0.005) continue;
      if (!groups.has(r.groupId)) {
        groups.set(r.groupId, {
          groupId: r.groupId,
          type: r.type,
          code: Number(r.groupCode),
          nameEn: r.groupNameEn,
          nameKn: r.groupNameKn,
          displayOrder: Number(r.displayOrder),
          total: 0,
          accounts: [],
        });
      }
      const g = groups.get(r.groupId);
      g.accounts.push({
        glAccountId: r.glAccountId,
        code: Number(r.code),
        nameEn: r.nameEn,
        nameKn: r.nameKn,
        balance: bal,
      });
      g.total = Number((g.total + bal).toFixed(2));
    }
    return [...groups.values()].sort((a, b) => a.displayOrder - b.displayOrder);
  }
}
