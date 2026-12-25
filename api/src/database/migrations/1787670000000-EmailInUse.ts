import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Answers one question across every bank: is this sign-in email already
 * taken? Emails are unique platform-wide, but the app's runtime user only
 * sees its own bank's users, so a bank admin adding someone whose email is
 * used in another bank only found out when the insert failed. SECURITY
 * DEFINER lets just this function look past that, and it returns a yes/no
 * only: no names, no ids, no rows.
 */
export class EmailInUse1787670000000 implements MigrationInterface {
  name = 'EmailInUse1787670000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE OR REPLACE FUNCTION email_in_use(addr text)
      RETURNS boolean
      LANGUAGE sql STABLE SECURITY DEFINER
      SET search_path = public
      AS $fn$
        SELECT EXISTS (SELECT 1 FROM users WHERE lower(email) = lower(trim(addr)))
      $fn$`);
    await q.query(`REVOKE ALL ON FUNCTION email_in_use(text) FROM PUBLIC`);
    await q.query(`DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'banking_os_app') THEN
        GRANT EXECUTE ON FUNCTION email_in_use(text) TO banking_os_app;
      END IF; END $$`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP FUNCTION IF EXISTS email_in_use(text)`);
  }
}
