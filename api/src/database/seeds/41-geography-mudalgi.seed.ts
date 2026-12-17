import { AppDataSource } from '../../config/data-source';

/**
 * Address master for the first rollout: India → Karnataka → Belagavi
 * (district) → Mudalgi (taluk) → its villages. Adds whatever is missing and
 * never deletes, so running it again is safe and admin edits are kept.
 */
const VILLAGES = [
  'Dharmatti', 'Gujanatti', 'Gurlapur', 'Hallur', 'Jokanatti', 'Kamaladinni', 'Khanatti',
  'Masaguppi', 'Mudalgi (Rural)', 'Munyal', 'Patagundi', 'Rangapur', 'Shivapur',
];

export async function seedGeographyMudalgi() {
  const q = (sql: string, p: any[] = []) => AppDataSource.query(sql, p);
  const one = async (sql: string, p: any[]) => (await q(sql, p))[0]?.id as string | undefined;

  const [india] = await q(`SELECT code FROM countries WHERE code = 'IN'`);
  if (!india) {
    await q(`INSERT INTO countries (code, name, "dialCode", "currencyCode", "isActive") VALUES ('IN', 'India', '+91', 'INR', true)`);
  }
  const stateId = (await one(`SELECT id FROM states WHERE "countryCode" = 'IN' AND lower(trim(name)) = 'karnataka'`, []))
    ?? (await one(`INSERT INTO states ("countryCode", name, code, "isActive") VALUES ('IN', 'Karnataka', 'KA', true) RETURNING id`, []));
  const districtId = (await one(`SELECT id FROM towns WHERE "stateId" = $1 AND lower(trim(name)) = 'belagavi'`, [stateId]))
    ?? (await one(`INSERT INTO towns ("stateId", name, "isActive") VALUES ($1, 'Belagavi', true) RETURNING id`, [stateId]));
  const talukId = (await one(`SELECT id FROM taluks WHERE "townId" = $1 AND lower(trim(name)) = 'mudalgi'`, [districtId]))
    ?? (await one(`INSERT INTO taluks ("townId", name, "pinCode", "isActive") VALUES ($1, 'Mudalgi', '591312', true) RETURNING id`, [districtId]));
  let added = 0;
  for (const v of VILLAGES) {
    const found = await one(`SELECT id FROM villages WHERE "talukId" = $1 AND lower(trim(name)) = lower($2)`, [talukId, v]);
    if (!found) {
      await q(`INSERT INTO villages ("townId", "talukId", name, "isActive") VALUES ($1, $2, $3, true)`, [districtId, talukId, v]);
      added++;
    }
  }
  console.log(`✅ Geography: India → Karnataka → Belagavi → Mudalgi (${added} villages added)`);
}
