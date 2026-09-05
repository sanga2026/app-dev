import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Simple vs Compound interest as a real, product-configurable choice — see
 * InterestCalculationMethod's own doc comment (common/utils/accrual-period.util.ts)
 * for the full rationale and exactly where computeDepositAccrual()/
 * computeAccrual() branch on it.
 *
 * Backfill reasoning (three tables, three different rules, each chosen to
 * make this migration a pure config-and-columns change — never a change to
 * any already-real number):
 *
 *  - account_products: every PRE-EXISTING row gets the new column's DEFAULT
 *    ('SIMPLE') EXCEPT FIXED_DEPOSIT/RECURRING_DEPOSIT products, which are
 *    flipped to 'COMPOUND' — a product row is just a template, but a bank
 *    editing an old FD/RD product's toggle later is a deliberate, visible
 *    choice; leaving it defaulted to SIMPLE would silently start handing out
 *    SIMPLE-interest FDs under a product nobody touched. LOAN-category
 *    products need no such flip: loans have never capitalized interest (see
 *    computeAccrual()), so 'SIMPLE' *is* their correct historical value.
 *  - accounts: only FIXED_DEPOSIT/RECURRING_DEPOSIT rows are touched, backfilled
 *    to 'COMPOUND' — every such account's currentBalance has always grown by
 *    having each period's accrued interest folded back in before the next
 *    period runs (interest-realization.util.ts), i.e. real, already-compounded
 *    money. Every other accountType is left NULL (ignored either way — see
 *    the column's own comment on account.entity.ts). New FD/RD accounts get
 *    this set explicitly by AccountsService.create() from the resolved
 *    product, never from a column default.
 *  - loan_applications: no backfill UPDATE at all. A NULL here already means
 *    exactly what every already-disbursed loan has always done — interest
 *    accrues on principalOutstanding alone, never capitalized — so
 *    computeAccrual() treating NULL as SIMPLE reproduces today's real
 *    behavior without touching a single row.
 */
export class AddInterestCalculationMethod1787000000000
  implements MigrationInterface
{
  name = 'AddInterestCalculationMethod1787000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."account_products_interestcalculationmethod_enum" AS ENUM('SIMPLE', 'COMPOUND')`,
    );
    await queryRunner.query(
      `ALTER TABLE "account_products" ADD "interestCalculationMethod" "public"."account_products_interestcalculationmethod_enum" NOT NULL DEFAULT 'SIMPLE'`,
    );
    await queryRunner.query(
      `UPDATE "account_products" SET "interestCalculationMethod" = 'COMPOUND' WHERE "accountType" IN ('FIXED_DEPOSIT', 'RECURRING_DEPOSIT')`,
    );

    await queryRunner.query(
      `CREATE TYPE "public"."accounts_interestcalculationmethod_enum" AS ENUM('SIMPLE', 'COMPOUND')`,
    );
    await queryRunner.query(
      `ALTER TABLE "accounts" ADD "interestCalculationMethod" "public"."accounts_interestcalculationmethod_enum"`,
    );
    await queryRunner.query(
      `UPDATE "accounts" SET "interestCalculationMethod" = 'COMPOUND' WHERE "accountType" IN ('FIXED_DEPOSIT', 'RECURRING_DEPOSIT')`,
    );
    await queryRunner.query(
      `ALTER TABLE "accounts" ADD "interestPrincipalBase" numeric(18,2)`,
    );

    await queryRunner.query(
      `CREATE TYPE "public"."loan_applications_interestcalculationmethod_enum" AS ENUM('SIMPLE', 'COMPOUND')`,
    );
    await queryRunner.query(
      `ALTER TABLE "loan_applications" ADD "interestCalculationMethod" "public"."loan_applications_interestcalculationmethod_enum"`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "loan_applications" DROP COLUMN "interestCalculationMethod"`,
    );
    await queryRunner.query(
      `DROP TYPE "public"."loan_applications_interestcalculationmethod_enum"`,
    );

    await queryRunner.query(
      `ALTER TABLE "accounts" DROP COLUMN "interestPrincipalBase"`,
    );
    await queryRunner.query(
      `ALTER TABLE "accounts" DROP COLUMN "interestCalculationMethod"`,
    );
    await queryRunner.query(
      `DROP TYPE "public"."accounts_interestcalculationmethod_enum"`,
    );

    await queryRunner.query(
      `ALTER TABLE "account_products" DROP COLUMN "interestCalculationMethod"`,
    );
    await queryRunner.query(
      `DROP TYPE "public"."account_products_interestcalculationmethod_enum"`,
    );
  }
}
