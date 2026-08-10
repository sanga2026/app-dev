/**
 * Safely extracts a message from an unknown error type.
 * This guarantees we always get a readable string for our logs
 * without breaking TypeScript's strict rules.
 */
export function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as Record<string, unknown>).message);
  }

  if (typeof error === 'string') {
    return error;
  }

  return String(error);
}

/**
 * Turns a raw Postgres unique-violation (code 23505) into a message that
 * names the actual field(s) that collided, instead of a generic guess.
 * Postgres's `error.detail` on a violation reads like
 * `Key ("registrationNumber")=(U74140...) already exists.` — this app's
 * columns are camelCase (no snake_case naming strategy), so the detail
 * carries the real property name directly, just double-quoted. A caller
 * passes a `fieldLabels` map (DB column -> human label) covering every
 * unique column on that entity, since a single 23505 could stem from any
 * one of several `@Column({ unique: true })` fields, not just the couple
 * a hand-written message might happen to mention.
 */
export function parseDuplicateKeyMessage(
  error: unknown,
  fieldLabels: Record<string, string>,
  fallback: string,
): string {
  const detail = (error as { detail?: string } | null)?.detail;
  if (!detail) return fallback;
  const match = /Key \(([^)]+)\)=/.exec(detail);
  if (!match) return fallback;
  const labels = match[1]
    .split(',')
    .map((c) => c.trim().replace(/^"|"$/g, ''))
    .map((c) => fieldLabels[c] ?? c);
  return `A record with this ${labels.join(' / ')} already exists — please use a different value.`;
}
