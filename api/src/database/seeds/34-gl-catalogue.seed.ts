import { AppDataSource } from '../../config/data-source';
import { GlCatalogueGroupEntity } from '../../modules/general-ledger/entities/gl-catalogue-group.entity';
import { GlCatalogueHeadEntity } from '../../modules/general-ledger/entities/gl-catalogue-head.entity';
import {
  SEED_GROUPS,
  SEED_ACCOUNTS,
  STANDARD_HINDI_NAMES,
} from '../../modules/general-ledger/chart-of-accounts.const';

/**
 * Load the platform's chart of accounts into the catalogue tables.
 *
 * chart-of-accounts.const.ts stays the source of the shipped chart — it is
 * reviewable in a diff, which a table is not — and this seed is what puts it
 * where a Platform Owner can extend it at runtime without a release. From
 * here on the two roles are clearly split:
 *
 *   the const  — what we ship, versioned in git
 *   the tables — what we ship PLUS whatever the platform has added since
 *
 * A bank adopts from the tables, never from the const, so a head added on the
 * Platform screen this afternoon reaches the next society onboarded tonight.
 *
 * Insert-only for names: a catalogue row edited on the platform screen keeps
 * its edit across re-seeds, because a re-seed is a deployment step and must
 * never quietly revert somebody's deliberate change. Structural fields
 * (group, kind, control type, system key) ARE re-synced, because those are
 * ours and a drift there is a bug rather than an opinion.
 */
export async function seedGlCatalogue() {
  const groupRepo = AppDataSource.getRepository(GlCatalogueGroupEntity);
  const headRepo = AppDataSource.getRepository(GlCatalogueHeadEntity);

  let groupsAdded = 0;
  let groupsSynced = 0;
  for (const g of SEED_GROUPS) {
    const existing = await groupRepo.findOne({ where: { type: g.type, code: g.code } });
    if (existing) {
      existing.displayOrder = g.displayOrder;
      // Fill only the language slots nobody has filled in yet.
      const names = { ...(existing.names ?? {}) };
      let changed = false;
      if (!names['en'] && g.nameEn) { names['en'] = g.nameEn; changed = true; }
      if (!names['kn'] && g.nameKn) { names['kn'] = g.nameKn; changed = true; }
      if (!names['hi'] && STANDARD_HINDI_NAMES[g.nameEn]) { names['hi'] = STANDARD_HINDI_NAMES[g.nameEn]; changed = true; }
      if (changed) existing.names = names;
      await groupRepo.save(existing);
      groupsSynced++;
      continue;
    }
    const names: Record<string, string> = { en: g.nameEn };
    if (g.nameKn) names['kn'] = g.nameKn;
    if (STANDARD_HINDI_NAMES[g.nameEn]) names['hi'] = STANDARD_HINDI_NAMES[g.nameEn];
    await groupRepo.save(
      groupRepo.create({
        type: g.type,
        code: g.code,
        names,
        displayOrder: g.displayOrder,
        // Every shipped heading is one the statements are built around.
        isProtected: true,
        isActive: true,
      }),
    );
    groupsAdded++;
  }

  let headsAdded = 0;
  let headsSynced = 0;
  for (const a of SEED_ACCOUNTS) {
    const existing = await headRepo.findOne({ where: { code: a.code } });
    if (existing) {
      existing.groupType = a.groupType;
      existing.groupCode = a.groupCode;
      existing.kind = a.kind ?? existing.kind;
      existing.controlAccountType = a.controlAccountType ?? null;
      existing.systemKey = a.systemKey ?? null;
      const names = { ...(existing.names ?? {}) };
      let changed = false;
      if (!names['en'] && a.nameEn) { names['en'] = a.nameEn; changed = true; }
      if (!names['kn'] && a.nameKn) { names['kn'] = a.nameKn; changed = true; }
      if (!names['hi'] && STANDARD_HINDI_NAMES[a.nameEn]) { names['hi'] = STANDARD_HINDI_NAMES[a.nameEn]; changed = true; }
      if (changed) existing.names = names;
      await headRepo.save(existing);
      headsSynced++;
      continue;
    }
    const names: Record<string, string> = { en: a.nameEn };
    if (a.nameKn) names['kn'] = a.nameKn;
    if (STANDARD_HINDI_NAMES[a.nameEn]) names['hi'] = STANDARD_HINDI_NAMES[a.nameEn];
    await headRepo.save(
      headRepo.create({
        groupType: a.groupType,
        groupCode: a.groupCode,
        code: a.code,
        names,
        kind: a.kind,
        controlAccountType: a.controlAccountType ?? null,
        systemKey: a.systemKey ?? null,
        displayOrder: a.code,
        // A head automatic posting resolves to by key cannot be retired out
        // from under the posting rules that look for it.
        isProtected: !!a.systemKey,
        isActive: true,
      }),
    );
    headsAdded++;
  }

  /**
   * Tie the banks' existing chart rows back to the catalogue they came from.
   *
   * Matched on `code` rather than on name, because the code is what the
   * platform hands down unchanged and the name is precisely the thing a
   * society is free to have altered. Only rows still inside the reserved band
   * are claimed — a head a bank invented above the band is its own and must
   * never start receiving our updates.
   */
  const linked = await AppDataSource.query(`
    UPDATE "gl_accounts" a
       SET "catalogueCode" = a."code"
      FROM "gl_catalogue_heads" c
     WHERE a."catalogueCode" IS NULL
       AND c."code" = a."code"
    RETURNING a."id"
  `);

  // Banks' own charts: fill the Hindi slot only where it is empty and the
  // bank still uses the standard English name (a renamed head is the bank's).
  await AppDataSource.query(`SELECT set_config('app.platform_scope', 'on', false)`);
  const hi = JSON.stringify(STANDARD_HINDI_NAMES);
  const headsHi = await AppDataSource.query(
    `UPDATE gl_accounts SET names = names || jsonb_build_object('hi', ($1::jsonb) ->> (names ->> 'en'))
      WHERE NOT (names ? 'hi') AND ($1::jsonb) ? (names ->> 'en') RETURNING id`, [hi]);
  const groupsHi = await AppDataSource.query(
    `UPDATE gl_groups SET names = names || jsonb_build_object('hi', ($1::jsonb) ->> (names ->> 'en'))
      WHERE NOT (names ? 'hi') AND ($1::jsonb) ? (names ->> 'en') RETURNING id`, [hi]);
  const count = (r: any) => (Array.isArray(r?.[0]) ? r[0].length : (r?.length ?? 0));
  console.log(`   GL Hindi names: ${count(headsHi)} bank head(s), ${count(groupsHi)} group(s) filled in.`);

  console.log(
    `   GL catalogue: ${groupsAdded} group(s) added, ${groupsSynced} synced; ` +
      `${headsAdded} head(s) added, ${headsSynced} synced; ` +
      `${Array.isArray(linked?.[0]) ? linked[0].length : (linked?.length ?? 0)} bank head(s) linked back.`,
  );
}
