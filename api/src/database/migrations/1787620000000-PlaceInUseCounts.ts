import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Counts how many customers, branches and banks still have a place name
 * (country, state, district/city, taluk, village) in their address, across
 * every bank. The app's runtime user only ever sees its own bank's rows, so a
 * platform "is this place still used?" check would always answer "no".
 * SECURITY DEFINER lets just this function count past that, and it returns
 * numbers only: no names, no rows. The column is matched against a fixed
 * list, so nothing else can be passed in.
 */
export class PlaceInUseCounts1787620000000 implements MigrationInterface {
  name = 'PlaceInUseCounts1787620000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE OR REPLACE FUNCTION place_in_use_counts(col text, names text[])
      RETURNS TABLE (customers int, branches int, banks int)
      LANGUAGE plpgsql STABLE SECURITY DEFINER
      SET search_path = public
      AS $fn$
      BEGIN
        IF col NOT IN ('country', 'state', 'city', 'taluk', 'village') THEN
          RAISE EXCEPTION 'place_in_use_counts: unknown column %', col;
        END IF;
        RETURN QUERY EXECUTE format(
          'SELECT
             (SELECT COUNT(*)::int FROM customers WHERE deleted_at IS NULL AND lower(trim(%1$I)) = ANY($1)),
             (SELECT COUNT(*)::int FROM branches  WHERE deleted_at IS NULL AND lower(trim(%1$I)) = ANY($1)),
             (SELECT COUNT(*)::int FROM banks     WHERE deleted_at IS NULL AND lower(trim(%1$I)) = ANY($1))',
          col) USING names;
      END
      $fn$`);
    // Same idea for a platform custom-field template: how many records in
    // any bank still hold a value for the key.
    await q.query(`
      CREATE OR REPLACE FUNCTION custom_field_in_use_count(entity text, field_key text)
      RETURNS int
      LANGUAGE plpgsql STABLE SECURITY DEFINER
      SET search_path = public
      AS $fn$
      DECLARE n int;
      BEGIN
        IF entity = 'CUSTOMER' THEN SELECT COUNT(*)::int INTO n FROM customers WHERE metadata ? field_key;
        ELSIF entity = 'ACCOUNT' THEN SELECT COUNT(*)::int INTO n FROM accounts WHERE "customFields" ? field_key;
        ELSIF entity = 'LOAN' THEN SELECT COUNT(*)::int INTO n FROM loan_applications WHERE "customFields" ? field_key;
        ELSIF entity = 'USER' THEN SELECT COUNT(*)::int INTO n FROM users WHERE "customFields" ? field_key;
        ELSE n := 0;
        END IF;
        RETURN n;
      END
      $fn$`);
    for (const fn of ['place_in_use_counts(text, text[])', 'custom_field_in_use_count(text, text)']) {
      await q.query(`REVOKE ALL ON FUNCTION ${fn} FROM PUBLIC`);
      await q.query(`DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'banking_os_app') THEN
          GRANT EXECUTE ON FUNCTION ${fn} TO banking_os_app;
        END IF; END $$`);
    }
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP FUNCTION IF EXISTS custom_field_in_use_count(text, text)`);
    await q.query(`DROP FUNCTION IF EXISTS place_in_use_counts(text, text[])`);
  }
}
