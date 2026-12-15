/** Anything carrying a name plus optional per-script versions of it. */
export interface HasLocalizedNames {
  firstName?: string | null;
  middleName?: string | null;
  lastName?: string | null;
  localizedNames?: Record<string, Record<string, string>> | null;
}

/**
 * One field of a name, in the language the reader is working in.
 *
 * Falls back to the Latin value whenever there is no version in that language,
 * which is the normal case — a society working in English stores no localised
 * names at all, and one working in Kannada may have localised only some
 * members. Falling back rather than blanking means a half-converted roll still
 * reads as a roll.
 */
export function localizedField(
  record: HasLocalizedNames | null | undefined,
  field: string,
  lang: string | null | undefined,
): string {
  if (!record) return '';
  const fallback = String((record as Record<string, unknown>)[field] ?? '');
  if (!lang) return fallback;
  const inLanguage = record.localizedNames?.[lang]?.[field];
  return inLanguage?.trim() ? inLanguage : fallback;
}

/**
 * The member's full name as this reader should see it.
 *
 * Mixing scripts within one name would be worse than either script alone —
 * "ವೆಂಕಟೇಶ್ Basava ಗೌಡ" reads as a data error — so the whole name comes from
 * one place: the localised set only if it has a first name to offer, and the
 * Latin otherwise.
 */
export function localizedFullName(
  record: HasLocalizedNames | null | undefined,
  lang: string | null | undefined,
): string {
  if (!record) return '';
  const useLocal = !!(lang && record.localizedNames?.[lang]?.['firstName']?.trim());
  const pick = (field: string) =>
    useLocal
      ? (record.localizedNames?.[lang!]?.[field] ?? '').trim()
      : String((record as Record<string, unknown>)[field] ?? '').trim();

  return [pick('firstName'), pick('middleName'), pick('lastName')]
    .filter(Boolean)
    .join(' ');
}
