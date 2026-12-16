import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * How this installation is delivered. See docs/on-premise.md.
 *
 *  - `cloud` (default): we host it; billing, subscriptions and online
 *    payment work as before. Updates are done by the platform team.
 *  - `on-premise`: it runs on the bank's own server, possibly with no
 *    internet at all. A signed licence file replaces online billing, the
 *    bank admin installs updates from the System page, and email/SMS wait
 *    in a queue until the line is up.
 */
export type DeploymentMode = 'cloud' | 'on-premise';

export function deploymentMode(): DeploymentMode {
  return (process.env.DEPLOYMENT_MODE ?? '').trim().toLowerCase() === 'on-premise' ? 'on-premise' : 'cloud';
}

export const isOnPremise = (): boolean => deploymentMode() === 'on-premise';

let cachedVersion: string | null = null;
/** The running version: APP_VERSION (set by the package / compose), else package.json. */
export function appVersion(): string {
  if (process.env.APP_VERSION && process.env.APP_VERSION !== 'latest') return process.env.APP_VERSION;
  if (cachedVersion) return cachedVersion;
  try {
    cachedVersion = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')).version ?? '0.0.0';
  } catch {
    cachedVersion = '0.0.0';
  }
  return cachedVersion!;
}

/** Folder shared with the updater container (update packages, requests, status). */
export const updatesDir = (): string => resolve(process.env.UPDATES_DIR || join(process.cwd(), 'updates'));

/** The backup container's output folder, mounted read-only into the API. */
export const backupsDir = (): string => resolve(process.env.BACKUPS_DIR || join(process.cwd(), 'backups'));

/** Where the newest release is announced (JSON), for on-premise update checks. */
export const updateFeedUrl = (): string => (process.env.UPDATE_FEED_URL ?? '').trim();

/** Days a fresh on-premise install works before a licence file is needed. */
export const TRIAL_DAYS = 30;
/** Days before expiry the bank admin is warned. */
export const WARN_DAYS = 30;
/** Days after expiry everything still works (with a red warning). */
export const GRACE_DAYS = 15;

/** Semantic-version compare: >0 when a is newer than b. */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => v.replace(/^v/, '').split(/[.+-]/).slice(0, 3).map((x) => Number.parseInt(x, 10) || 0);
  const [pa, pb] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  }
  return 0;
}
