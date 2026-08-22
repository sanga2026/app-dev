import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { RLS_ENABLED_TABLES } from './rls-table-tiers.const';

/**
 * Boot-time assertion, gated behind `RLS_ENFORCED=true`: refuses to start
 * the app at all unless every Tier A/B/C table genuinely has Row-Level
 * Security enabled AND the connected runtime role is neither superuser nor
 * BYPASSRLS. Converts "RLS silently isn't enforced" (the worst possible
 * failure mode for a security control — everything appears to work, the
 * backstop just isn't there) into "the app won't boot," which is by far
 * the single highest-value piece of the whole RLS effort relative to its
 * size.
 *
 * Deliberately does nothing when `RLS_ENFORCED` is unset/false — that's the
 * expected state through most of the rollout (see the architecture plan's
 * Phase 2.6 staged table): migrations can ship, policies can exist, and the
 * app can keep running exactly as before while connecting as the owner/
 * superuser, with this check inert. Only flip `RLS_ENFORCED=true` once
 * `DB_USERNAME` has also been pointed at the non-superuser runtime role
 * (`banking_os_app`) — turning this on while still connecting as owner
 * would fail every boot, since the owner always bypasses RLS regardless of
 * policies.
 */
@Injectable()
export class RlsHealthService implements OnApplicationBootstrap {
  private readonly logger = new Logger(RlsHealthService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly config: ConfigService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const enforced = this.config.get<string>('RLS_ENFORCED') === 'true';
    if (!enforced) {
      this.logger.warn(
        'RLS_ENFORCED is not "true" — skipping the Row-Level Security boot assertion. ' +
          'The app is relying on application-level tenant isolation ONLY; RLS policies (if migrated) are not being verified as active.',
      );
      return;
    }

    const roleCheck = await this.dataSource.query<
      { rolname: string; rolsuper: boolean; rolbypassrls: boolean }[]
    >(`SELECT rolname, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`);
    const role = roleCheck[0];
    const roleProblems: string[] = [];
    if (!role) roleProblems.push('could not resolve current_user in pg_roles');
    if (role?.rolsuper) roleProblems.push(`connected role '${role.rolname}' is a SUPERUSER — RLS is unconditionally bypassed`);
    if (role?.rolbypassrls) roleProblems.push(`connected role '${role.rolname}' has BYPASSRLS — RLS is unconditionally bypassed`);

    const tableCheck = await this.dataSource.query<
      { relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }[]
    >(
      `SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class
       WHERE relnamespace = 'public'::regnamespace AND relname = ANY($1)`,
      [RLS_ENABLED_TABLES],
    );
    const byName = new Map(tableCheck.map((r) => [r.relname, r]));
    const tableProblems: string[] = [];
    for (const table of RLS_ENABLED_TABLES) {
      const row = byName.get(table);
      if (!row) {
        tableProblems.push(`table '${table}' not found in the database at all`);
      } else if (!row.relrowsecurity) {
        tableProblems.push(`table '${table}' does not have ROW LEVEL SECURITY enabled`);
      } else if (!row.relforcerowsecurity) {
        tableProblems.push(`table '${table}' has RLS enabled but not FORCEd — a session connected as the table owner would still bypass it`);
      }
    }

    const problems = [...roleProblems, ...tableProblems];
    if (problems.length > 0) {
      const message =
        `RLS_ENFORCED=true but Row-Level Security is not actually in effect. Refusing to start. Problems found:\n` +
        problems.map((p) => `  - ${p}`).join('\n');
      this.logger.error(message);
      throw new Error(message);
    }

    this.logger.log(
      `RLS boot assertion passed: connected as non-superuser/non-bypassrls role '${role!.rolname}', all ${RLS_ENABLED_TABLES.length} Tier A/B/C tables have RLS enabled and forced.`,
    );
  }
}
