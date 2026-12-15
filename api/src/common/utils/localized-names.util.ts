import { CodedBadRequestException } from './coded-exception.util';

/**
 * The only fields a person's name may be localised for.
 *
 * A closed list, not "whatever the client sent". This jsonb is written from a
 * browser, so without it a caller could park arbitrary keys and arbitrary
 * volumes of text in a member record — the column would quietly become an
 * unvalidated bucket, which is exactly what the customFields mechanism exists
 * to do properly.
 *
 * Shared by everyone a society records by name — the member, and the nominees
 * and guarantors attached to their accounts and loans. A nominee has no
 * address of its own, so the address lines simply never appear in its payload;
 * one list is still better than three that can drift apart.
 */
export const LOCALIZABLE_NAME_FIELDS = [
  'firstName',
  'middleName',
  'lastName',
  'guardianName',
  'addressLine1',
  'addressLine2',
] as const;

/**
 * The bank's own name/address fields that may be localized — mirrors
 * LOCALIZABLE_NAME_FIELDS above but for BankEntity's field names, which
 * differ from a customer's (`name` instead of `firstName`+`lastName`, no
 * `guardianName`). Kept as a separate closed list rather than widening the
 * customer one, since the two entities' fields don't overlap 1:1.
 */
export const BANK_LOCALIZABLE_NAME_FIELDS = [
  'name',
  'addressLine1',
  'addressLine2',
] as const;

/** Same idea, for BranchEntity's own name/address fields. */
export const BRANCH_LOCALIZABLE_NAME_FIELDS = [
  'name',
  'addressLine1',
  'addressLine2',
] as const;

/** Same idea, for a staff/admin UserEntity's own name fields — no address,
 *  unlike a customer/bank/branch, since a user's own home address isn't
 *  captured here. */
export const USER_LOCALIZABLE_NAME_FIELDS = [
  'firstName',
  'middleName',
  'lastName',
] as const;

/** Same idea, for a bank-custom RoleEntity's own name/description — a
 *  system role's name (e.g. "Branch Manager") is effectively a fixed
 *  platform label, but a bank-defined custom role's name/description is
 *  genuinely free text someone typed. */
export const ROLE_LOCALIZABLE_NAME_FIELDS = ['name', 'description'] as const;

/** Same idea, for an AccountProductEntity's own name/description. */
export const ACCOUNT_PRODUCT_LOCALIZABLE_NAME_FIELDS = ['productName', 'description'] as const;

/** Length cap per value — matches the widest of the Latin columns. */
const MAX_VALUE_LENGTH = 255;

/** Scripts a name may be stored in, mirroring the portal's own list. */
const ALLOWED_SCRIPTS = ['kn', 'hi'];

/**
 * Check and tidy the localised-name payload, or throw.
 *
 * Returns null when there is nothing worth storing, so a member captured in
 * one script only keeps a null column rather than an empty object — the normal
 * case, and the one that should cost nothing.
 */
export function sanitizeLocalizedNames(
  input: unknown,
  // Defaults to the customer/nominee/guarantor field list — every existing
  // caller shares those exact field names, so passing nothing keeps them
  // all unchanged. A different entity (e.g. a bank's own name/address) passes
  // its own closed list here instead, for the same reason the default list
  // is closed: this jsonb is written from a browser, and without a fixed
  // list a caller could park arbitrary keys and arbitrary text in it.
  allowedFields: readonly string[] = LOCALIZABLE_NAME_FIELDS,
): Record<string, Record<string, string>> | null {
  if (input === null || input === undefined) return null;
  if (typeof input !== 'object' || Array.isArray(input)) {
    throw new CodedBadRequestException(
      'CUSTOMERS.LOCALIZED_NAMES_INVALID',
      'Localized names must be an object keyed by language.',
    );
  }

  const out: Record<string, Record<string, string>> = {};

  for (const [script, fields] of Object.entries(input as Record<string, unknown>)) {
    if (!ALLOWED_SCRIPTS.includes(script)) {
      throw new CodedBadRequestException(
        'CUSTOMERS.LOCALIZED_NAMES_BAD_SCRIPT',
        `'${script}' is not a language names can be stored in.`,
        { script },
      );
    }
    if (!fields || typeof fields !== 'object' || Array.isArray(fields)) {
      throw new CodedBadRequestException(
        'CUSTOMERS.LOCALIZED_NAMES_INVALID',
        `Localized names for '${script}' must be an object of field names.`,
        { script },
      );
    }

    const cleaned: Record<string, string> = {};
    for (const [field, value] of Object.entries(fields as Record<string, unknown>)) {
      if (!allowedFields.includes(field)) {
        throw new CodedBadRequestException(
          'CUSTOMERS.LOCALIZED_NAMES_BAD_FIELD',
          `'${field}' is not a field a name can be localized for.`,
          { field },
        );
      }
      if (value === null || value === undefined || value === '') continue;
      if (typeof value !== 'string') {
        throw new CodedBadRequestException(
          'CUSTOMERS.LOCALIZED_NAMES_INVALID',
          `The localized '${field}' must be text.`,
          { field },
        );
      }
      const trimmed = value.trim();
      if (!trimmed) continue;
      if (trimmed.length > MAX_VALUE_LENGTH) {
        throw new CodedBadRequestException(
          'CUSTOMERS.LOCALIZED_NAMES_TOO_LONG',
          `The localized '${field}' is longer than ${MAX_VALUE_LENGTH} characters.`,
          { field, max: MAX_VALUE_LENGTH },
        );
      }
      cleaned[field] = trimmed;
    }

    if (Object.keys(cleaned).length) out[script] = cleaned;
  }

  return Object.keys(out).length ? out : null;
}
