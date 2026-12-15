import { Injectable, Logger } from '@nestjs/common';
import { DataSource, EntityManager, IsNull } from 'typeorm';
import { CodedBadRequestException } from '../../common/utils/coded-exception.util';
import { GlAccountEntity, GlAccountKind } from './entities/gl-account.entity';
import {
  JournalEntryEntity,
  JournalSource,
  VoucherType,
} from './entities/journal-entry.entity';
import { JournalLineEntity } from './entities/journal-line.entity';
import { LedgerPeriodCloseEntity } from './entities/ledger-period-close.entity';
import { GlDailyBalanceEntity } from './entities/gl-daily-balance.entity';
import { runInTransaction } from 'typeorm-transactional';

import { BusinessClock } from '../../common/business-date/business-clock';
/** One side of an entry, as callers express it. */
export interface JournalLineInput {
  /** Stable key of the head to post to — resolved per bank. Prefer this. */
  systemKey?: string;
  /** Or the customer account type whose control head should take the line. */
  controlAccountType?: string;
  /** Or the head directly, when the caller already resolved it. */
  glAccountId?: string;
  /**
   * The account product this line belongs to, when the caller happens to
   * know it. Optional: post() resolves it from `accountId` otherwise, so no
   * posting path has to be taught about products to benefit.
   */
  productId?: string | null;
  debit?: number;
  credit?: number;
  /** The member account this line is for, on a control head. */
  accountId?: string | null;
  particular?: string | null;
  remarks?: string | null;
}

export interface PostJournalInput {
  bankId: string;
  branchId?: string | null;
  entryDate?: string | Date;
  voucherType?: VoucherType;
  source?: JournalSource;
  sourceType?: string;
  sourceId?: string | null;
  transactionId?: string | null;
  narration?: string | null;
  narrationKn?: string | null;
  lines: JournalLineInput[];
  userId?: string | null;
}

/**
 * Writes double entries. Every figure that ever reaches a statement passes
 * through here, so this is deliberately the only way in.
 *
 * Three properties it guarantees, in order of how badly their absence would
 * hurt:
 *
 *  1. **It never silently drops an entry.** If a line's ledger head cannot be
 *     resolved, the line is posted to Suspense and flagged — not discarded.
 *     A dropped line unbalances the books invisibly, which is the one failure
 *     a ledger cannot recover from; a Suspense balance is ugly and obvious,
 *     which is what you want.
 *  2. **It posts inside the caller's transaction.** Callers pass their own
 *     EntityManager, so a customer posting and its ledger entry commit or
 *     roll back together. A ledger that can disagree with the ledger it
 *     accounts for is worse than no ledger.
 *  3. **It cannot post an unbalanced entry.** Not because of the check below
 *     — that only produces a good error message — but because the database
 *     holds a deferred constraint trigger that fires at COMMIT. The check
 *     here is a courtesy; the trigger is the guarantee.
 */
@Injectable()
export class JournalService {
  private readonly logger = new Logger(JournalService.name);

  constructor(private readonly dataSource: DataSource) {}

  /**
   * Resolve a bank's ledger heads once and hand back a lookup. Callers that
   * post many entries in a loop (the interest job) should hold one of these
   * rather than resolving per entry.
   */
  async loadChart(bankId: string, manager?: EntityManager) {
    const mgr = manager ?? this.dataSource.manager;
    const heads = await mgr.find(GlAccountEntity, {
      where: { bankId, isActive: true, deletedAt: IsNull() },
    });
    const bySystemKey = new Map<string, GlAccountEntity>();
    const byControlType = new Map<string, GlAccountEntity>();
    const byControlProduct = new Map<string, GlAccountEntity>();
    let suspense: GlAccountEntity | null = null;

    for (const h of heads) {
      if (h.systemKey) bySystemKey.set(h.systemKey, h);
      if (h.controlProductId) byControlProduct.set(h.controlProductId, h);
      else if (h.controlAccountType) byControlType.set(h.controlAccountType, h);
      if (h.kind === GlAccountKind.SUSPENSE) suspense = h;
    }
    return { heads, bySystemKey, byControlType, byControlProduct, suspense };
  }

  /**
   * Whether this bank has a chart of accounts at all.
   *
   * Until a bank is onboarded onto the ledger, every posting path must carry
   * on exactly as it does today. That is what lets this ship without
   * disturbing a single existing bank: no chart, no journal, no behaviour
   * change — rather than a half-posted ledger nobody asked for.
   */
  async isEnabled(bankId: string, manager?: EntityManager): Promise<boolean> {
    const mgr = manager ?? this.dataSource.manager;
    const count = await mgr.count(GlAccountEntity, {
      where: { bankId, deletedAt: IsNull() },
    });
    return count > 0;
  }

  /**
   * The latest date this bank's books are closed to, or null if never closed.
   *
   * Read on every posting, so it is a single indexed MAX over a small table
   * rather than anything cleverer. A reopened close does not count — that is
   * the whole point of reopening.
   */
  async lockedUpTo(bankId: string, manager?: EntityManager): Promise<string | null> {
    const mgr = manager ?? this.dataSource.manager;
    const row = await mgr
      .createQueryBuilder(LedgerPeriodCloseEntity, 'c')
      .select('MAX(c."toDate")', 'max')
      .where('c."bankId" = :bankId', { bankId })
      .andWhere('c."isReopened" = false')
      .andWhere('c.deleted_at IS NULL')
      .getRawOne<{ max: string | null }>();
    // Postgres hands a DATE back as a JS Date, and String(Date) is
    // "Wed Mar 31 2027 ...", so slicing it produced "Wed Mar 31". Every
    // comparison against an ISO entry date then went lexicographic —
    // "2027-04-10" <= "Wed Mar 31" is TRUE because digits sort before
    // letters — which silently locked the ledger against ALL future dates,
    // not just closed ones. Normalise through the same helper every other
    // date here uses.
    const v = row?.max ?? null;
    return v ? this.toDateOnly(v as unknown as string | Date) : null;
  }

  /**
   * Post one balanced entry. Returns null when the bank has no chart yet,
   * so callers can invoke this unconditionally and stay a no-op until the
   * bank is onboarded.
   */
  async post(
    input: PostJournalInput,
    manager?: EntityManager,
  ): Promise<JournalEntryEntity | null> {
    const mgr = manager ?? this.dataSource.manager;
    const chart = await this.loadChart(input.bankId, mgr);
    if (!chart.heads.length) return null;

    const entryDate = this.toDateOnly(input.entryDate ?? BusinessClock.now());

    // Closed books are closed. Checked here rather than at each call site
    // because there are a dozen call sites and only one of them has to forget
    // for a closed year to start moving again. A correction for a locked
    // period is posted into the OPEN one with its value date recorded — which
    // is what an auditor expects to see — or the period is deliberately
    // reopened first, on the record.
    const locked = await this.lockedUpTo(input.bankId, mgr);
    if (locked && entryDate <= locked) {
      throw new CodedBadRequestException(
        'LEDGER.PERIOD_CLOSED',
        `The books are closed to ${locked}. An entry dated ${entryDate} cannot be posted — post it in the open period, or reopen that period first.`,
        { entryDate, lockedUpTo: locked },
      );
    }

    // A ledger records what HAS happened. A future date is a typo or an
    // attempt to park something outside the current period, and it can never
    // be closed — you cannot close a period that has not occurred.
    const todayOnly = this.toDateOnly(new Date());
    if (entryDate > todayOnly) {
      throw new CodedBadRequestException(
        'LEDGER.ENTRY_IN_FUTURE',
        `An entry cannot be dated ${entryDate}, which is in the future. The books record what has already happened.`,
        { entryDate, today: todayOnly },
      );
    }

    // Nothing may predate the society's own opening entry: that entry states
    // what the books started with, so anything before it contradicts it. The
    // opening itself is exempt, being the thing that sets the boundary.
    // Without this, a mistyped year (1990 for 2026) minted a whole phantom
    // financial-year numbering sequence.
    if (input.source !== JournalSource.OPENING) {
      const openedOn = await this.openingDate(input.bankId, mgr);
      if (openedOn && entryDate < openedOn) {
        throw new CodedBadRequestException(
          'LEDGER.ENTRY_BEFORE_OPENING',
          `These books open on ${openedOn}. An entry dated ${entryDate} would come before the opening balances, which is what those balances already account for.`,
          { entryDate, openedOn },
        );
      }
    }

    // ── Which product does each member account belong to? ────────────────
    //
    // A bank may open a ledger head OF ITS OWN NAMING and bind it to one
    // product — "Vehicle Loan", "Mahila Loan", whatever it calls the thing —
    // so that product's accounts get their own line on the balance sheet
    // instead of being folded into the account-type head with every other
    // loan. Reconciliation and the schedules already honoured that binding;
    // posting did not, which made the binding decorative.
    //
    // Resolved HERE, from the accountId every control line already carries,
    // rather than threaded through all eleven posting call sites: nothing
    // upstream has to know products exist. Skipped entirely when the bank has
    // bound no heads to products, so it costs those banks nothing.
    const productOf = new Map<string, string>();
    if (chart.byControlProduct.size > 0) {
      const accountIds = Array.from(new Set(
        input.lines.map((l) => l.accountId).filter((id): id is string => !!id),
      ));
      if (accountIds.length) {
        const rows: Array<{ id: string; productId: string | null }> = await mgr.query(
          'SELECT id, "productId" FROM accounts WHERE id = ANY($1)', [accountIds],
        );
        for (const r of rows) if (r.productId) productOf.set(r.id, r.productId);
      }
    }

    // ── Resolve every line to a real head before writing anything ────────
    const resolved: Array<{
      glAccountId: string;
      debit: number;
      credit: number;
      accountId: string | null;
      particular: string | null;
      remarks: string | null;
      unresolved: boolean;
    }> = [];

    for (const line of input.lines) {
      const debit = this.money(line.debit);
      const credit = this.money(line.credit);
      if (debit === 0 && credit === 0) continue; // nothing to post
      if (debit > 0 && credit > 0) {
        throw new CodedBadRequestException(
          'LEDGER.LINE_TWO_SIDED',
          'A journal line cannot be both a debit and a credit.',
        );
      }

      let head: GlAccountEntity | null = null;
      if (line.glAccountId) {
        head = chart.heads.find((h) => h.id === line.glAccountId) ?? null;
      } else if (line.systemKey) {
        head = chart.bySystemKey.get(line.systemKey) ?? null;
      } else if (line.controlAccountType || line.productId || line.accountId) {
        // A head bound to this line's product wins over the account-type
        // head. Falling back keeps every product without one behaving
        // exactly as before.
        const productId = line.productId
          ?? (line.accountId ? productOf.get(line.accountId) ?? null : null);
        head = (productId ? chart.byControlProduct.get(productId) : null)
          ?? (line.controlAccountType ? chart.byControlType.get(line.controlAccountType) : null)
          ?? null;
      }

      const unresolved = !head;
      if (!head) head = chart.suspense;
      if (!head) {
        // No suspense head either — the chart is malformed. Refuse rather
        // than invent a destination for real money.
        throw new CodedBadRequestException(
          'LEDGER.NO_SUSPENSE_ACCOUNT',
          'This bank has no Suspense ledger head, so an unresolvable entry cannot be parked. Re-run the chart of accounts setup.',
        );
      }

      resolved.push({
        glAccountId: head.id,
        debit,
        credit,
        accountId: line.accountId ?? null,
        particular: line.particular ?? null,
        remarks: unresolved
          ? `[UNRESOLVED ${line.systemKey ?? line.controlAccountType ?? 'head'}] ${line.remarks ?? ''}`.trim()
          : (line.remarks ?? null),
        unresolved,
      });
    }

    if (!resolved.length) return null;

    // One head, debited and credited, with no member account named on either
    // side: the two lines cancel and the entry moves nothing. It is not
    // wrong so much as empty, and it still lands in the day book and in
    // every turnover figure.
    //
    // Deliberately NOT refused when a line names an accountId — a transfer
    // between two members under one control head has exactly this shape and
    // is entirely legitimate: the head nets to zero because the money never
    // left it.
    const distinctHeads = new Set(resolved.map((l) => l.glAccountId));
    const namesAnAccount = resolved.some((l) => !!l.accountId);
    if (distinctHeads.size === 1 && !namesAnAccount && resolved.length > 1) {
      throw new CodedBadRequestException(
        'LEDGER.ENTRY_MOVES_NOTHING',
        'Both sides of this entry are the same ledger head, so it moves nothing. Name the head the money actually came from or went to.',
      );
    }

    const totalDebit = this.money(resolved.reduce((s, l) => s + l.debit, 0));
    const totalCredit = this.money(resolved.reduce((s, l) => s + l.credit, 0));
    if (totalDebit !== totalCredit) {
      // The DB trigger would catch this at COMMIT, but by then the caller's
      // whole transaction dies with a Postgres error nobody can act on. Fail
      // here instead, naming both sides.
      throw new CodedBadRequestException(
        'LEDGER.ENTRY_UNBALANCED',
        `Journal entry is out of balance: debits ₹${totalDebit.toFixed(2)}, credits ₹${totalCredit.toFixed(2)}.`,
        { totalDebit, totalCredit },
      );
    }

    const entry = mgr.create(JournalEntryEntity, {
      bankId: input.bankId,
      branchId: input.branchId ?? null,
      entryDate,
      docNo: await this.nextDocNo(mgr, input.bankId, input.branchId ?? null, entryDate),
      entryNumber: await this.nextEntryNumber(mgr, input.bankId, entryDate),
      voucherType: input.voucherType ?? VoucherType.JOURNAL,
      source: input.source ?? JournalSource.AUTO,
      sourceType: input.sourceType ?? null,
      sourceId: input.sourceId ?? null,
      transactionId: input.transactionId ?? null,
      narration: input.narration ?? null,
      narrationKn: input.narrationKn ?? null,
      totalAmount: totalDebit,
      createdBy: input.userId ?? undefined,
      updatedBy: input.userId ?? undefined,
    } as Partial<JournalEntryEntity>);
    const saved = await mgr.save(entry);

    await mgr.save(
      resolved.map((l, i) =>
        mgr.create(JournalLineEntity, {
          bankId: input.bankId,
          entryId: saved.id,
          glAccountId: l.glAccountId,
          debit: l.debit,
          credit: l.credit,
          accountId: l.accountId,
          particular: l.particular,
          remarks: l.remarks,
          lineOrder: i,
          createdBy: input.userId ?? undefined,
          updatedBy: input.userId ?? undefined,
        } as Partial<JournalLineEntity>),
      ),
    );

    // The rollup moves with the journal, inside the same transaction: if
    // the entry commits, so does its movement, and if it rolls back neither
    // exists. That is what stops the cache drifting from the books.
    await this.applyToRollup(
      mgr, input.bankId, entryDate,
      resolved.map((l) => ({ glAccountId: l.glAccountId, debit: l.debit, credit: l.credit })),
      input.branchId ?? null,
    );

    const parked = resolved.filter((l) => l.unresolved);
    if (parked.length) {
      // Loud on purpose. A suspense posting means a posting rule is pointing
      // at a head that does not exist, and it will keep happening until
      // someone fixes the chart.
      this.logger.warn(
        `[LEDGER_SUSPENSE] ${parked.length} line(s) parked in Suspense on entry ${saved.entryNumber} ` +
          `(${input.sourceType ?? 'manual'}) — chart of accounts is missing a head.`,
      );
    }

    return saved;
  }

  /**
   * Write the reversal of an existing entry. Never edits or deletes the
   * original: it writes a mirror-image entry citing it, and marks the
   * original reversed so a statement can exclude the pair if asked.
   */
  async reverse(
    entryId: string,
    reason: string,
    userId: string,
    manager?: EntityManager,
    /** Defaults to the business date (the working date when back-dated). */
    onDate?: string,
  ): Promise<JournalEntryEntity> {
    const mgr = manager ?? this.dataSource.manager;
    const original = await mgr.findOne(JournalEntryEntity, {
      where: { id: entryId, deletedAt: IsNull() },
      relations: ['lines'],
    });
    if (!original) {
      throw new CodedBadRequestException('LEDGER.ENTRY_NOT_FOUND', 'Journal entry not found.');
    }
    if (original.isReversed) {
      throw new CodedBadRequestException(
        'LEDGER.ALREADY_REVERSED',
        'This entry has already been reversed.',
      );
    }

    const entryDate = onDate ?? this.toDateOnly(BusinessClock.now());
    const reversal = mgr.create(JournalEntryEntity, {
      bankId: original.bankId,
      branchId: original.branchId,
      entryDate,
      docNo: await this.nextDocNo(mgr, original.bankId, original.branchId, entryDate),
      entryNumber: await this.nextEntryNumber(mgr, original.bankId, entryDate),
      voucherType: original.voucherType,
      source: JournalSource.REVERSAL,
      sourceType: original.sourceType,
      sourceId: original.sourceId,
      transactionId: original.transactionId,
      narration: `Reversal of ${original.entryNumber ?? original.id}: ${reason}`,
      totalAmount: original.totalAmount,
      reversalOfEntryId: original.id,
      reversalReason: reason,
      createdBy: userId,
      updatedBy: userId,
    });
    const saved = await mgr.save(reversal);

    // Debit becomes credit and vice versa — that is the whole reversal.
    await mgr.save(
      (original.lines ?? []).map((l, i) =>
        mgr.create(JournalLineEntity, {
          bankId: original.bankId,
          entryId: saved.id,
          glAccountId: l.glAccountId,
          debit: l.credit,
          credit: l.debit,
          accountId: l.accountId,
          particular: l.particular,
          remarks: `Reversal: ${l.remarks ?? ''}`.trim(),
          lineOrder: i,
          createdBy: userId,
          updatedBy: userId,
        }),
      ),
    );

    // A reversal is movement of its own, on its own date - the same upsert.
    await this.applyToRollup(
      mgr, original.bankId, this.toDateOnly(reversal.entryDate as any),
      (original.lines ?? []).map((l) => ({
        glAccountId: l.glAccountId,
        debit: Number(l.credit),
        credit: Number(l.debit),
      })),
      original.branchId ?? null,
    );

    original.isReversed = true;
    original.updatedBy = userId;
    await mgr.save(original);

    this.logger.log(
      `[LEDGER_REVERSED] ${original.entryNumber} reversed by ${saved.entryNumber} — ${reason}`,
    );
    return saved;
  }

  // ── helpers ────────────────────────────────────────────────────────────

  /** Day Book doc numbers restart at 1 each day per branch, because that is
   *  the number staff read to each other off the printed book. */
  private async nextDocNo(
    mgr: EntityManager,
    bankId: string,
    branchId: string | null,
    entryDate: string,
  ): Promise<number> {
    const row = await mgr
      .createQueryBuilder(JournalEntryEntity, 'je')
      .select('COALESCE(MAX(je."docNo"), 0)', 'max')
      .where('je."bankId" = :bankId', { bankId })
      .andWhere('je."entryDate" = :entryDate', { entryDate })
      .andWhere(branchId ? 'je."branchId" = :branchId' : 'je."branchId" IS NULL',
        branchId ? { branchId } : {})
      .getRawOne<{ max: string }>();
    return Number(row?.max ?? 0) + 1;
  }

  /** JV-<FY>-<seq>, unique for the life of the bank. The financial year runs
   *  1 April to 31 March, matching the society's own books.
   *
   *  A high-water mark, deliberately not a count. Counting assumes the
   *  sequence has no gaps and that only one entry is ever being posted at a
   *  time, and neither holds: a soft-deleted entry keeps its number in the
   *  audit trail but drops out of a COUNT, so the next entry would be handed
   *  a number already issued and die on UQ_JE_NUMBER_PER_BANK; and two
   *  tellers posting at the same moment would both read the same count.
   *
   *  So: serialize on an advisory lock keyed to this bank's financial year,
   *  then take MAX of the numeric suffix. The lock is transaction-scoped —
   *  it lifts at COMMIT with nothing to release — and only ever contends
   *  between two posts into the same bank's same year at the same instant.
   *  `withDeleted()` keeps a removed entry's number spent, so a gap is left
   *  as a gap rather than re-used under a number an audit trail still cites.
   */
  private async nextEntryNumber(
    mgr: EntityManager,
    bankId: string,
    entryDate: string,
  ): Promise<string> {
    const d = new Date(entryDate);
    const fyStart = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
    const prefix = `JV-${fyStart}-`;

    await mgr.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
      `gl-entry-no:${bankId}:${fyStart}`,
    ]);

    const row = await mgr
      .createQueryBuilder(JournalEntryEntity, 'je')
      .withDeleted()
      .select(
        `COALESCE(MAX(NULLIF(regexp_replace(je."entryNumber", '^.*-', ''), '')::int), 0)`,
        'max',
      )
      .where('je."bankId" = :bankId', { bankId })
      .andWhere('je."entryNumber" LIKE :prefix', { prefix: `${prefix}%` })
      .getRawOne<{ max: string }>();

    return `${prefix}${String(Number(row?.max ?? 0) + 1).padStart(6, '0')}`;
  }

  /**
   * The date this society's books open on — the value date of its OPENING
   * entry, if it has posted one. Null before the books are opened, which is
   * why the guard above only applies once an opening exists.
   *
   * Reversed openings are ignored: a reversed opening is one that was
   * withdrawn, and the boundary it set went with it.
   */
  async openingDate(bankId: string, manager?: EntityManager): Promise<string | null> {
    const mgr = manager ?? this.dataSource.manager;
    const row = await mgr
      .createQueryBuilder(JournalEntryEntity, 'e')
      .select('MIN(e."entryDate")', 'd')
      .where('e."bankId" = :bankId', { bankId })
      .andWhere('e.source = :src', { src: JournalSource.OPENING })
      .andWhere('e.deleted_at IS NULL')
      .andWhere('e."isReversed" = false')
      .getRawOne<{ d: string | Date | null }>();
    return row?.d ? this.toDateOnly(row.d as any) : null;
  }

  private money(v: number | undefined | null): number {
    const n = Number(v ?? 0);
    if (!Number.isFinite(n) || n < 0) return 0;
    return Number(n.toFixed(2));
  }

  /**
   * Add one entry's movement to the per-head, per-day rollup.
   *
   * An upsert per head, not per line: an entry touching the same head twice
   * (a split posting) must add up rather than collide on the unique index.
   * ON CONFLICT ... DO UPDATE makes the whole thing one statement per head
   * and safe under concurrency - two tellers posting to Cash on the same day
   * increment the same row rather than racing to create it.
   */
  private async applyToRollup(
    mgr: EntityManager,
    bankId: string,
    date: string,
    lines: Array<{ glAccountId: string; debit?: number; credit?: number }>,
    branchId: string | null = null,
  ): Promise<void> {
    const byHead = new Map<string, { debit: number; credit: number }>();
    for (const l of lines) {
      if (!l.glAccountId) continue;
      const cur = byHead.get(l.glAccountId) ?? { debit: 0, credit: 0 };
      cur.debit = Number((cur.debit + (Number(l.debit) || 0)).toFixed(2));
      cur.credit = Number((cur.credit + (Number(l.credit) || 0)).toFixed(2));
      byHead.set(l.glAccountId, cur);
    }

    for (const [glAccountId, m] of byHead) {
      // The conflict target must match the unique index, which coalesces a
      // null branch to a sentinel — NULL never equals NULL, so without that
      // every head-office posting would insert instead of accumulate.
      await mgr.query(
        `INSERT INTO "gl_daily_balances" ("bankId", "branchId", "glAccountId", "date", "debit", "credit")
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT ("bankId", COALESCE("branchId", '00000000-0000-0000-0000-000000000000'::uuid), "glAccountId", "date")
         DO UPDATE SET "debit" = "gl_daily_balances"."debit" + EXCLUDED."debit",
                       "credit" = "gl_daily_balances"."credit" + EXCLUDED."credit"`,
        [bankId, branchId, glAccountId, date, m.debit, m.credit],
      );
    }
  }

  /**
   * Rebuild the rollup from the journal.
   *
   * The journal is the only source of truth, so this is always safe to run:
   * it discards whatever the cache held and re-derives it. Scoped to one bank
   * so one society's rebuild never touches another's.
   */
  async rebuildRollup(bankId: string): Promise<{ rows: number }> {
    return runInTransaction(async () => {
      const mgr = this.dataSource.manager;
      await mgr.query(`DELETE FROM "gl_daily_balances" WHERE "bankId" = $1`, [bankId]);
      await mgr.query(
        `INSERT INTO "gl_daily_balances" ("bankId", "branchId", "glAccountId", "date", "debit", "credit")
         SELECT l."bankId", e."branchId", l."glAccountId", e."entryDate",
                COALESCE(SUM(l."debit"), 0), COALESCE(SUM(l."credit"), 0)
           FROM "journal_lines" l
           JOIN "journal_entries" e ON e."id" = l."entryId"
          WHERE l."bankId" = $1 AND l."deleted_at" IS NULL AND e."deleted_at" IS NULL
          GROUP BY l."bankId", e."branchId", l."glAccountId", e."entryDate"`,
        [bankId],
      );
      const [{ n }] = await mgr.query(
        `SELECT count(*)::int AS n FROM "gl_daily_balances" WHERE "bankId" = $1`, [bankId]);
      this.logger.log(`[LEDGER_ROLLUP_REBUILT] bank ${bankId}: ${n} row(s)`);
      return { rows: Number(n) };
    });
  }

  /**
   * Does the cache still agree with the books?
   *
   * A derived table nobody checks is a derived table nobody can trust, so the
   * comparison is a first-class operation rather than something to reach for
   * only once figures look wrong.
   */
  async verifyRollup(bankId: string) {
    const rows = await this.dataSource.query(
      `WITH raw AS (
         SELECT l."glAccountId" AS id, SUM(l.credit - l.debit) AS bal
           FROM "journal_lines" l
           JOIN "journal_entries" e ON e."id" = l."entryId"
          WHERE l."bankId" = $1 AND l."deleted_at" IS NULL AND e."deleted_at" IS NULL
          GROUP BY l."glAccountId"
       ), cached AS (
         SELECT "glAccountId" AS id, SUM(credit - debit) AS bal
           FROM "gl_daily_balances" WHERE "bankId" = $1 GROUP BY "glAccountId"
       )
       SELECT COALESCE(raw.id, cached.id) AS "glAccountId",
              COALESCE(raw.bal, 0) AS "journalBalance",
              COALESCE(cached.bal, 0) AS "cachedBalance"
         FROM raw FULL OUTER JOIN cached ON cached.id = raw.id
        WHERE ABS(COALESCE(raw.bal, 0) - COALESCE(cached.bal, 0)) > 0.005`,
      [bankId],
    );
    return { inSync: rows.length === 0, driftedHeads: rows };
  }

  private toDateOnly(v: string | Date): string {
    if (typeof v === 'string') return v.slice(0, 10);
    // NOT toISOString(): a Postgres DATE arrives as a Date at LOCAL midnight,
    // and converting that to UTC moves it back a day anywhere east of
    // Greenwich. In IST that made "closed to the 31st" read as the 30th, and
    // left the final day of every closed period quietly still postable.
    const y = v.getFullYear();
    const m = String(v.getMonth() + 1).padStart(2, '0');
    const d = String(v.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
}
