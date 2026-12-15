import { EntityManager, SelectQueryBuilder } from 'typeorm';

/**
 * Which member accounts belong to a control head.
 *
 * There are two kinds of control head and they select differently:
 *
 *  - A head bound to a PRODUCT ("Vehicle Loan", whatever the society calls
 *    its own product) takes that product's accounts. The product already
 *    implies the account type, so matching on type as well is redundant —
 *    and fatal, because such a head usually carries no controlAccountType at
 *    all and `accountType = NULL` matches nothing.
 *
 *  - A head bound to an account TYPE takes that type's accounts, EXCEPT any
 *    whose product has a head of its own. Without that exclusion the same
 *    account is claimed twice: once by its product's head and once by the
 *    type head, so the type head reconciles against members it no longer
 *    holds the money for.
 *
 * Both halves are needed for the books to tie. They live here rather than in
 * each of the five places that ask the question — reconciliation, the opening
 * entry, and three schedule queries — because a rule copied five times is a
 * rule that drifts.
 */

/** Product ids that have a ledger head of their own, for this bank. */
export async function productsWithOwnHead(
  mgr: EntityManager,
  bankId: string,
): Promise<string[]> {
  const rows: Array<{ controlProductId: string }> = await mgr.query(
    `SELECT DISTINCT "controlProductId" FROM gl_accounts
      WHERE "bankId" = $1 AND "controlProductId" IS NOT NULL AND deleted_at IS NULL`,
    [bankId],
  );
  return rows.map((r) => r.controlProductId).filter(Boolean);
}

/**
 * Narrow an accounts query to the members of one control head.
 *
 * `alias` is the accounts alias already joined into the builder. Pass the
 * list from productsWithOwnHead() so the exclusion above can be applied; an
 * empty list means no bank product has its own head yet and the type heads
 * behave exactly as they always did.
 */
export function scopeAccountsToHead<T extends object>(
  qb: SelectQueryBuilder<T>,
  alias: string,
  head: { controlAccountType?: string | null; controlProductId?: string | null },
  ownHeadProductIds: string[],
): void {
  if (head.controlProductId) {
    qb.andWhere(`${alias}."productId" = :chProductId`, { chProductId: head.controlProductId });
    return;
  }

  qb.andWhere(`${alias}."accountType" = :chAccountType`, { chAccountType: head.controlAccountType });
  if (ownHeadProductIds.length) {
    qb.andWhere(
      `(${alias}."productId" IS NULL OR ${alias}."productId" NOT IN (:...chExcluded))`,
      { chExcluded: ownHeadProductIds },
    );
  }
}
