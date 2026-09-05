import { MigrationInterface, QueryRunner } from 'typeorm';
import { computeAccrual } from '../../modules/loans/loan-interest.util';
import { LoanApplicationEntity } from '../../modules/loans/entities/loan-application.entity';

/**
 * One-time backfill for loans disbursed BEFORE penaltyInterestAccrued
 * existed (see AddLoanPenaltyInterestAccrued's own doc comment) — without
 * this, an already-overdue loan predating the column shows ₹0 penalty until
 * its NEXT posting, even though real penalty interest is already sitting
 * inside its current interestOutstanding.
 *
 * Reconstructs the historical base/penalty split by replaying
 * computeAccrual() from disbursement through the loan's own
 * lastInterestAccrualDate (a synthetic "started at 0, anchored at
 * disbursedAt" snapshot) — this reproduces the TRUE historical split ONLY
 * when nothing has ever reduced interestOutstanding via a repayment/
 * settlement, since the replay has no way to know how a partial payment
 * was allocated between base and penalty interest. The replay's own total
 * is compared against what's actually persisted; only an exact match (down
 * to a cent) is trusted and written — any mismatch means a repayment
 * happened at some point, and that loan's true historical split can't be
 * reconstructed, so it's deliberately left at the safe 0 default rather
 * than guessed.
 */
export class BackfillLoanPenaltyInterestAccrued1786930000000
  implements MigrationInterface
{
  name = 'BackfillLoanPenaltyInterestAccrued1786930000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const loans = await queryRunner.manager.find(LoanApplicationEntity, {
      where: { status: 'DISBURSED' },
    });

    let backfilled = 0;
    let skipped = 0;
    for (const loan of loans) {
      if (
        loan.principalOutstanding == null ||
        !loan.disbursedAt ||
        !loan.lastInterestAccrualDate
      ) {
        skipped++;
        continue;
      }

      const synthetic: LoanApplicationEntity = {
        ...loan,
        lastInterestAccrualDate: loan.disbursedAt,
        interestOutstanding: 0,
      } as LoanApplicationEntity;
      const replay = computeAccrual(synthetic, loan.lastInterestAccrualDate);

      const matchesPersisted =
        Math.abs(
          replay.newInterestOutstanding - Number(loan.interestOutstanding ?? 0),
        ) <= 0.01;

      if (matchesPersisted && replay.penaltyInterestAccrued > 0) {
        await queryRunner.manager.update(LoanApplicationEntity, loan.id, {
          penaltyInterestAccrued: replay.penaltyInterestAccrued,
        });
        backfilled++;
      } else {
        skipped++;
      }
    }

    console.log(
      `[BackfillLoanPenaltyInterestAccrued] ${backfilled} loan(s) backfilled, ${skipped} skipped (no penalty owed, or interest already reduced by a repayment at some point).`,
    );
  }

  public async down(): Promise<void> {
    // No-op — 0 (the pre-backfill state) is still a valid, safe value for
    // every row this touched; nothing to reverse that would be meaningful.
  }
}
