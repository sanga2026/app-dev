import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Creates the non-superuser role the app connects as once RLS is actually
 * enforced (see EnableRls migration + rls-health.service.ts's boot
 * assertion). A superuser — or the table owner without FORCE ROW LEVEL
 * SECURITY — bypasses every RLS policy unconditionally, so this role is a
 * hard prerequisite, not an optional hardening step.
 *
 * Deliberately simpler than the plan's original two-role design
 * (`banking_os_owner` + `banking_os_app`): this app's migrations/CLI/seeds
 * already run as the existing `postgres` superuser (DB_USERNAME in .env),
 * and re-parenting every table's ownership away from `postgres` on a
 * running system is itself a risky, unnecessary operation — the actual
 * safety property RLS depends on is just "the RUNTIME connection is not
 * superuser and not BYPASSRLS", which `banking_os_app` alone satisfies.
 * `postgres` keeps running migrations/seeds; `banking_os_app` is added
 * purely as the future runtime login.
 *
 * `ALTER DEFAULT PRIVILEGES FOR ROLE CURRENT_USER` scopes the "grant
 * automatically to future tables too" behavior to whichever role actually
 * runs this migration (postgres in every environment today) — so later
 * migrations creating new tables don't each need their own grant statement.
 */
export class CreateAppRuntimeRole1786762400000 implements MigrationInterface {
  name = 'CreateAppRuntimeRole1786762400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const appPassword = process.env.DB_APP_PASSWORD || 'change_me_banking_os_app_dev_only';

    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'banking_os_app') THEN
          CREATE ROLE banking_os_app LOGIN PASSWORD '${appPassword.replace(/'/g, "''")}'
            NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION;
        END IF;
      END
      $$;
    `);

    // Explicit, not inherited: confirm the role is genuinely NOBYPASSRLS and
    // not superuser even if it already existed with different flags from a
    // prior manual setup.
    await queryRunner.query(
      `ALTER ROLE banking_os_app NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;`,
    );

    await queryRunner.query(`GRANT USAGE ON SCHEMA public TO banking_os_app;`);
    await queryRunner.query(
      `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO banking_os_app;`,
    );
    await queryRunner.query(
      `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO banking_os_app;`,
    );
    await queryRunner.query(`
      ALTER DEFAULT PRIVILEGES FOR ROLE CURRENT_USER IN SCHEMA public
        GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO banking_os_app;
    `);
    await queryRunner.query(`
      ALTER DEFAULT PRIVILEGES FOR ROLE CURRENT_USER IN SCHEMA public
        GRANT USAGE, SELECT ON SEQUENCES TO banking_os_app;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER DEFAULT PRIVILEGES FOR ROLE CURRENT_USER IN SCHEMA public
        REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM banking_os_app;
    `);
    await queryRunner.query(`
      ALTER DEFAULT PRIVILEGES FOR ROLE CURRENT_USER IN SCHEMA public
        REVOKE USAGE, SELECT ON SEQUENCES FROM banking_os_app;
    `);
    await queryRunner.query(
      `REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM banking_os_app;`,
    );
    await queryRunner.query(
      `REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM banking_os_app;`,
    );
    await queryRunner.query(`REVOKE USAGE ON SCHEMA public FROM banking_os_app;`);
    // Role itself intentionally NOT dropped in down() — other sessions may
    // be actively connected as it (that's the whole point once RLS is
    // enforced); dropping a role with live connections/owned grants fails
    // anyway. Revoking privileges is enough to make the down migration a
    // real functional reversal.
  }
}
