import { AppDataSource } from '../../config/data-source';

/**
 * Older support-access bell messages linked to the My Requests or Access
 * Requests page without naming the request, so clicking one only opened the
 * list. This adds the request (`?grant=<id>`) to each one that can be matched
 * to its request: same person, and the request was decided / ended / raised
 * within a minute before the message. Messages that cannot be matched keep
 * their link. Safe to run again: only links without `?grant=` are touched.
 */
export async function seedSupportAlertLinks(): Promise<void> {
  const ds = AppDataSource;
  const fix = async (types: string[], link: string, match: string, label: string) => {
    const res = await ds.query(
      `WITH m AS (
         SELECT DISTINCT ON (n.id) n.id, g.id AS grant_id
           FROM notifications n
           JOIN support_access_grants g ON ${match}
          WHERE n.type = ANY($1) AND n.link = $2
          ORDER BY n.id, abs(extract(epoch FROM (n.created_at - ${label})))
       )
       UPDATE notifications n SET link = $2 || '?grant=' || m.grant_id
         FROM m WHERE n.id = m.id
       RETURNING 1 AS n`,
      [types, link],
    );
    // UPDATE … RETURNING comes back as [rows, count] from the Postgres driver.
    const rows = Array.isArray(res) && Array.isArray(res[0]) ? res[0] : res;
    return Array.isArray(rows) ? rows.length : 0;
  };
  const near = (col: string) => `${col} IS NOT NULL AND n.created_at BETWEEN ${col} - interval '5 seconds' AND ${col} + interval '60 seconds'`;
  let total = 0;
  total += await fix(['SUPPORT_ACCESS_APPROVED', 'SUPPORT_ACCESS_DENIED'], '/support-access/mine',
    `g."requestedByUserId" = n."recipientId" AND ${near('g."decidedAt"')}`, 'g."decidedAt"');
  total += await fix(['SUPPORT_ACCESS_REVOKED'], '/support-access/mine',
    `g."requestedByUserId" = n."recipientId" AND ${near('g."revokedAt"')}`, 'g."revokedAt"');
  total += await fix(['SUPPORT_ACCESS_REQUESTED'], '/support-access/queue',
    `g."bankId" = (SELECT u."bankId" FROM users u WHERE u.id = n."recipientId") AND ${near('g."createdAt"')}`, 'g."createdAt"');
  console.log(`  Support-access bell links: ${total} pointed at their request`);
}
