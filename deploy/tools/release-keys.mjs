#!/usr/bin/env node
/**
 * Our side only (never shipped to a bank): make the signing keys, issue
 * licence files and sign release packages for on-premise banks.
 * See docs/on-premise.md.
 *
 *   node release-keys.mjs keygen <folder>
 *       Makes licence + release key pairs in <folder> (keep it OFF the repo,
 *       backed up and secret). Prints the public keys to paste into
 *       api/src/modules/deployment/deployment-keys.ts.
 *
 *   node release-keys.mjs licence <licence-private.pem> --licensee "Kittur Souharda Co-op"
 *       --branches 5 --until 2027-12-31 [--from 2026-12-16] [--id LIC-2026-001]
 *       [--bank-id <uuid>] [--notes "..."] [--out kittur.lic]
 *       Writes a licence file the bank uploads under System → Licence.
 *
 *   node release-keys.mjs sign <release-private.pem> banking-os-1.2.0.tar.gz
 *       Writes banking-os-1.2.0.tar.gz.sig next to the package, and prints
 *       the feed entry (JSON) for online update checks.
 */
import { generateKeyPairSync, createPrivateKey, sign, createHash, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, existsSync, createReadStream } from 'node:fs';
import { basename, join } from 'node:path';

const [, , cmd, ...rest] = process.argv;
const flag = (name, fallback = undefined) => {
  const i = rest.indexOf('--' + name);
  return i >= 0 ? rest[i + 1] : fallback;
};
const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fail = (msg) => { console.error(msg); process.exit(1); };

if (cmd === 'keygen') {
  const dir = rest[0] ?? fail('usage: keygen <folder>');
  mkdirSync(dir, { recursive: true });
  for (const kind of ['licence', 'release']) {
    const priv = join(dir, `${kind}-private.pem`);
    if (existsSync(priv)) fail(`${priv} already exists; refusing to overwrite a signing key.`);
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    writeFileSync(priv, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
    writeFileSync(join(dir, `${kind}-public.pem`), publicKey.export({ type: 'spki', format: 'pem' }));
    console.log(`\n${kind.toUpperCase()} public key (paste into deployment-keys.ts):\n${publicKey.export({ type: 'spki', format: 'pem' })}`);
  }
  console.log(`Private keys are in ${dir}. Keep a backup copy somewhere safe; without them no new licence or update can be issued.`);
} else if (cmd === 'licence') {
  const keyPath = rest[0] ?? fail('usage: licence <licence-private.pem> --licensee ... --branches N --until YYYY-MM-DD');
  const licensee = flag('licensee') ?? fail('--licensee is required');
  const until = flag('until') ?? fail('--until YYYY-MM-DD is required');
  const branches = Number(flag('branches') ?? fail('--branches is required'));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(until) || !Number.isInteger(branches) || branches < 1) fail('check --until and --branches');
  const payload = {
    v: 1,
    licenceId: flag('id') ?? `LIC-${new Date().getFullYear()}-${randomBytes(3).toString('hex').toUpperCase()}`,
    edition: 'ON_PREMISE',
    licensee,
    bankId: flag('bank-id') ?? null,
    maxBranches: branches,
    validFrom: flag('from') ?? new Date().toISOString().slice(0, 10),
    validUntil: until,
    issuedAt: new Date().toISOString(),
    notes: flag('notes') ?? null,
  };
  const body = Buffer.from(JSON.stringify(payload));
  const sig = sign(null, body, createPrivateKey(readFileSync(keyPath)));
  const text = `-----BEGIN BANKING OS LICENCE-----\n${b64url(body)}.${b64url(sig)}\n-----END BANKING OS LICENCE-----\n`;
  const out = flag('out') ?? `${payload.licenceId}.lic`;
  writeFileSync(out, text);
  console.log(`Wrote ${out}: ${licensee}, up to ${branches} branch(es), valid ${payload.validFrom} → ${until}.`);
} else if (cmd === 'sign') {
  const keyPath = rest[0];
  const file = rest[1];
  if (!keyPath || !file) fail('usage: sign <release-private.pem> <package.tar.gz>');
  const hash = createHash('sha256');
  await new Promise((res, rej) => createReadStream(file).on('data', (c) => hash.update(c)).on('end', res).on('error', rej));
  const sha256 = hash.digest('hex');
  const name = basename(file);
  const signature = sign(null, Buffer.from(`${name}\n${sha256}`), createPrivateKey(readFileSync(keyPath))).toString('base64');
  writeFileSync(`${file}.sig`, `${signature}\n`);
  const version = (name.match(/banking-os-(.+)\.tar\.gz$/) ?? [])[1] ?? null;
  console.log(`Wrote ${file}.sig\nFeed entry (publish as the file UPDATE_FEED_URL points at):`);
  console.log(JSON.stringify({ version, publishedAt: new Date().toISOString(), file: name, url: `https://YOUR-DOWNLOAD-HOST/${name}`, sha256, signature, notes: '' }, null, 2));
} else {
  fail('commands: keygen <folder> | licence <key> --licensee … --branches N --until YYYY-MM-DD | sign <key> <package>');
}
