import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Trusted devices (2026-12-24): see TrustedDeviceEntity. Not under row-level
 * security, like sessions: only read during sign-in and by the user's own
 * session list.
 */
export class TrustedDevices1787610000000 implements MigrationInterface {
  name = 'TrustedDevices1787610000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS "trusted_devices" (
      "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
      "userId" uuid NOT NULL,
      "keyHash" character varying(64) NOT NULL,
      "label" character varying(120) NOT NULL,
      "approvedBy" uuid,
      "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
      "lastUsedAt" TIMESTAMP WITH TIME ZONE,
      "revokedAt" TIMESTAMP WITH TIME ZONE,
      CONSTRAINT "PK_trusted_devices" PRIMARY KEY ("id"),
      CONSTRAINT "FK_trusted_devices_user" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE
    )`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_trusted_devices_user_key" ON "trusted_devices" ("userId", "keyHash")`);
    await q.query(`ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "trustedDeviceId" uuid`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "sessions" DROP COLUMN IF EXISTS "trustedDeviceId"`);
    await q.query(`DROP TABLE IF EXISTS "trusted_devices"`);
  }
}
