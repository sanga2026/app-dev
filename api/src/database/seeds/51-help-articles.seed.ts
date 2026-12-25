import { AppDataSource } from '../../config/data-source';
import { STANDARD_HELP_ARTICLES as BASE_ARTICLES } from './51-help-articles.data';
import { LEDGER_TAB_ARTICLES } from './51-help-articles.ledger.data';
import { HELP_BODY_I18N } from './51-help-articles.translations';

const STANDARD_HELP_ARTICLES = [...BASE_ARTICLES, ...LEDGER_TAB_ARTICLES];

/**
 * Standard Help articles. New ones are added; an existing one is refreshed only
 * while nobody has edited it on the Help page (updatedById still empty), so the
 * platform's own wording is never overwritten. Safe to run again.
 */
export async function seedHelpArticles(): Promise<void> {
  const ds = AppDataSource;
  await ds.query(`SELECT set_config('app.platform_scope', 'on', false)`);
  let added = 0;
  let refreshed = 0;
  for (const a of STANDARD_HELP_ARTICLES) {
    const body = { en: a.body, ...(HELP_BODY_I18N[a.slug] ?? {}), ...(a.bodyI18n ?? {}) };
    const [found] = await ds.query(
      `SELECT id, "updatedById" FROM help_articles WHERE slug = $1 AND "bankId" IS NULL`, [a.slug]);
    if (!found) {
      await ds.query(
        `INSERT INTO help_articles (slug, category, audience, title, summary, body, tags, "sortOrder", "isPublished")
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,true)`,
        [a.slug, a.category, a.audience ?? 'ALL', JSON.stringify(a.title), JSON.stringify(a.summary),
          JSON.stringify(body), a.tags, a.sortOrder]);
      added++;
    } else if (!found.updatedById) {
      await ds.query(
        `UPDATE help_articles SET category=$2, audience=$3, title=$4, summary=$5, body=$6, tags=$7, "sortOrder"=$8
          WHERE id = $1`,
        [found.id, a.category, a.audience ?? 'ALL', JSON.stringify(a.title), JSON.stringify(a.summary),
          JSON.stringify(body), a.tags, a.sortOrder]);
      refreshed++;
    }
  }
  // Standard articles no longer shipped (e.g. the old platform-team pages) are
  // removed, again only while nobody has edited them.
  const slugs = STANDARD_HELP_ARTICLES.map((a) => a.slug);
  const gone = await ds.query(
    `DELETE FROM help_articles WHERE "bankId" IS NULL AND "updatedById" IS NULL AND NOT (slug = ANY($1)) RETURNING slug`, [slugs]);
  const removed = Array.isArray(gone) && Array.isArray(gone[0]) ? gone[0].length : (Array.isArray(gone) ? gone.length : 0);
  console.log(`  Help articles: ${added} added, ${refreshed} refreshed, ${removed} retired`);
}
