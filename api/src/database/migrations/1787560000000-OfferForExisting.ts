import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Offers that apply on their own can also reach existing subscribers at
 * their next bill (`forExisting`). See docs/offers.md.
 */
export class OfferForExisting1787560000000 implements MigrationInterface {
  name = 'OfferForExisting1787560000000';
  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE promotions ADD COLUMN IF NOT EXISTS "forExisting" boolean NOT NULL DEFAULT false`);
    await q.query(`ALTER TABLE promotion_redemptions ADD COLUMN IF NOT EXISTS source varchar(20) NOT NULL DEFAULT 'SUBSCRIBE'`);
    await q.query(`ALTER TABLE promotion_redemptions ADD COLUMN IF NOT EXISTS reason varchar(300)`);
  }
  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE promotion_redemptions DROP COLUMN IF EXISTS reason`);
    await q.query(`ALTER TABLE promotion_redemptions DROP COLUMN IF EXISTS source`);
    await q.query(`ALTER TABLE promotions DROP COLUMN IF EXISTS "forExisting"`);
  }
}
