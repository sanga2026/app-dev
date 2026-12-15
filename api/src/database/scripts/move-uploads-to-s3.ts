/**
 * One-off: copy documents already on the API's disk (<api>/uploads/**) into
 * the S3 bucket, under the same keys.
 *
 * Safe to run more than once — an object already in the bucket with the same
 * size is skipped. Local files are NOT deleted unless --delete-local is given,
 * and then only after the copy in the bucket has been checked.
 *
 * No database change is needed: keys are the same in both places, and the
 * download route tries the active driver first and the other one second.
 *
 *   dev:    npx ts-node src/database/scripts/move-uploads-to-s3.ts [--dry-run] [--delete-local]
 *   docker: docker compose exec api node dist/database/scripts/move-uploads-to-s3.js [--dry-run]
 *
 * Needs the S3_* variables (STORAGE_DRIVER itself does not matter here).
 */
import { config } from 'dotenv';
import { readdir, stat, unlink } from 'fs/promises';
import { join, relative, sep } from 'path';
import { ObjectStorageDriver } from '../../common/storage/object-storage.driver';

config();

const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
};

async function* walk(dir: string): AsyncGenerator<string> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (entry.isFile()) yield full;
  }
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const dryRun = args.has('--dry-run');
  const deleteLocal = args.has('--delete-local');
  const root = join(process.cwd(), 'uploads');

  const s3 = new ObjectStorageDriver();
  if (!s3.isConfigured()) {
    console.error('S3 is not configured. Set S3_BUCKET, S3_REGION, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY.');
    process.exit(2);
  }
  const conn = await s3.checkConnection();
  if (!conn.ok) {
    console.error(`Cannot reach S3 ${s3.describe()}: ${conn.error}`);
    process.exit(2);
  }
  console.log(`Copying ${root} -> S3 ${s3.describe()}${dryRun ? ' (dry run)' : ''}`);

  let copied = 0, skipped = 0, failed = 0, removed = 0, ignored = 0;
  for await (const file of walk(root)) {
    const key = relative(root, file).split(sep).join('/');
    // Only "<context>/<file>" keys are documents; anything else (stray files,
    // nested folders) is not something the app ever wrote.
    if (!/^[a-z0-9_-]+\/[A-Za-z0-9._-]+$/.test(key)) {
      ignored++;
      continue;
    }
    try {
      const size = (await stat(file)).size;
      const there = await s3.sizeOf(key);
      if (there === size) {
        skipped++;
      } else if (dryRun) {
        console.log(`  would copy ${key} (${size} bytes)`);
        copied++;
      } else {
        const ext = key.split('.').pop()?.toLowerCase() ?? '';
        await s3.upload(key, file, MIME[ext] ?? 'application/octet-stream', size);
        if ((await s3.sizeOf(key)) !== size) throw new Error('size in bucket does not match after copy');
        copied++;
      }
      if (deleteLocal && !dryRun && (await s3.sizeOf(key)) === size) {
        await unlink(file);
        removed++;
      }
    } catch (e) {
      failed++;
      console.error(`  FAILED ${key}: ${s3.errorText(e)}`);
    }
  }

  console.log(
    `Done. ${dryRun ? 'To copy' : 'Copied'}: ${copied}, already there: ${skipped}, failed: ${failed}` +
      (deleteLocal ? `, local copies removed: ${removed}` : '') +
      (ignored ? `, not documents (left alone): ${ignored}` : ''),
  );
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
