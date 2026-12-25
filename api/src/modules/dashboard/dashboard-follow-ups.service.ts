import { ForbiddenException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { UserEntity } from '../users/entities/user.entity';
import { BusinessClock } from '../../common/business-date/business-clock';

/** One deposit that matures soon, or one loan that is past its due date. */
export interface FollowUpRow {
  accountId: string;
  accountNumber: string;
  accountType: string;
  customerId: string | null;
  customerName: string;
  date: string; // maturity date (deposits) or due date (loans), YYYY-MM-DD
  days: number; // days until maturity (deposits) or days overdue (loans)
  amount: number; // deposit balance, or principal + interest still owed
}

export interface FollowUps {
  asOf: string;
  maturing: { count: number; amount: number; rows: FollowUpRow[] };
  overdueLoans: { count: number; amount: number; rows: FollowUpRow[] };
  kycPending: number;
}

/** How far ahead "maturing soon" looks, and how many rows each list returns. */
const MATURING_DAYS = 7;
const ROW_LIMIT = 5;

/**
 * Today's follow-ups for one branch: the people a branch should call today.
 *
 *  - Fixed / recurring deposits and Pigmy maturing in the next 7 days
 *    (so the member can be asked to renew or collect).
 *  - Disbursed loans past their due date with money still owed.
 *  - Customers whose KYC is still waiting for a decision.
 *
 * Branch users only: it answers for the user's own branch and nothing else.
 * Dates follow the working date, so a back-dated day shows that day's list.
 */
@Injectable()
export class DashboardFollowUpsService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async forBranch(user: UserEntity): Promise<FollowUps> {
    if (!user.branchId) throw new ForbiddenException('Follow-ups are shown to branch users only.');
    const branchId = user.branchId;
    const today = BusinessClock.today();

    const maturingWhere = `a."branchId" = $1 AND a.deleted_at IS NULL AND a.status = 'ACTIVE'
        AND a."accountType"::text IN ('FIXED_DEPOSIT', 'RECURRING_DEPOSIT', 'PIGMY')
        AND a."maturityDate" IS NOT NULL
        AND a."maturityDate"::date BETWEEN $2::date AND ($2::date + ${MATURING_DAYS})`;
    const overdueWhere = `l."branchId" = $1 AND l.deleted_at IS NULL AND l.status = 'DISBURSED'
        AND l."loanAccountId" IS NOT NULL AND l."dueDate" IS NOT NULL
        AND l."dueDate"::date < $2::date
        AND (COALESCE(l."principalOutstanding", 0) + COALESCE(l."interestOutstanding", 0)) > 0`;

    const [mAgg] = await this.dataSource.query(
      `SELECT COUNT(*)::int AS n, COALESCE(SUM(a."currentBalance"), 0) AS s FROM accounts a WHERE ${maturingWhere}`,
      [branchId, today],
    );
    const maturing = await this.dataSource.query(
      `SELECT a.id, a."accountNumber", a."accountType"::text AS "accountType", a."customerId",
              TRIM(CONCAT(c."firstName", ' ', c."lastName")) AS "customerName",
              to_char(a."maturityDate"::date, 'YYYY-MM-DD') AS d,
              (a."maturityDate"::date - $2::date) AS days, a."currentBalance" AS amount
         FROM accounts a LEFT JOIN customers c ON c.id = a."customerId"
        WHERE ${maturingWhere}
        ORDER BY a."maturityDate" ASC, a."accountNumber" ASC
        LIMIT ${ROW_LIMIT}`,
      [branchId, today],
    );

    const [oAgg] = await this.dataSource.query(
      `SELECT COUNT(*)::int AS n,
              COALESCE(SUM(COALESCE(l."principalOutstanding", 0) + COALESCE(l."interestOutstanding", 0)), 0) AS s
         FROM loan_applications l WHERE ${overdueWhere}`,
      [branchId, today],
    );
    const overdue = await this.dataSource.query(
      `SELECT a.id, a."accountNumber", a."accountType"::text AS "accountType", l."customerId",
              TRIM(CONCAT(c."firstName", ' ', c."lastName")) AS "customerName",
              to_char(l."dueDate"::date, 'YYYY-MM-DD') AS d,
              ($2::date - l."dueDate"::date) AS days,
              (COALESCE(l."principalOutstanding", 0) + COALESCE(l."interestOutstanding", 0)) AS amount
         FROM loan_applications l
         JOIN accounts a ON a.id = l."loanAccountId"
         LEFT JOIN customers c ON c.id = l."customerId"
        WHERE ${overdueWhere}
        ORDER BY l."dueDate" ASC, a."accountNumber" ASC
        LIMIT ${ROW_LIMIT}`,
      [branchId, today],
    );

    const [kyc] = await this.dataSource.query(
      `SELECT COUNT(*)::int AS n FROM customers
        WHERE "branchId" = $1 AND deleted_at IS NULL AND "kycStatus"::text = 'PENDING'`,
      [branchId],
    );

    const toRow = (r: any): FollowUpRow => ({
      accountId: r.id,
      accountNumber: r.accountNumber,
      accountType: r.accountType,
      customerId: r.customerId ?? null,
      customerName: r.customerName || '',
      date: r.d,
      days: Number(r.days),
      amount: Number(Number(r.amount ?? 0).toFixed(2)),
    });
    return {
      asOf: today,
      maturing: { count: Number(mAgg.n), amount: Number(Number(mAgg.s).toFixed(2)), rows: maturing.map(toRow) },
      overdueLoans: { count: Number(oAgg.n), amount: Number(Number(oAgg.s).toFixed(2)), rows: overdue.map(toRow) },
      kycPending: Number(kyc.n),
    };
  }
}
