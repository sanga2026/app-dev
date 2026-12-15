// src/common/utils/app-validators.ts

export class AppValidators {
  // 🔐 Strict Banking Rules
  // Exactly 2 letters (A-Z) followed by exactly 8 digits (0-9)
  static readonly USERNAME_REGEX = /^[a-zA-Z]{2}[0-9]{8}$/;
  static readonly EMAIL_REGEX =
    /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
  static readonly MOBILE_REGEX = /^[0-9]{10}$/;

  // Password: 8-64 chars, 1 Upper, 1 Lower, 1 Number, 1 Special, Max 20 characters
  static readonly PASSWORD_REGEX =
    /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,25}$/;

  // Names: letters in ANY script, plus spaces/hyphens/apostrophes; 2-100 chars.
  //
  // \p{L} rather than a-z because the societies this serves keep their books
  // in Kannada, Hindi or Marathi, and a member's name is DATA — translating the
  // interface does nothing for it. The old [a-zA-Z] rejected ರಾಜೇಶ್ outright,
  // so a Kannada keyboard (and the English->Kannada switch in the customer
  // form) could not save a name at all.
  //
  // \p{M} is not optional alongside it: in an abugida the vowels are combining
  // marks, so ರಾಜೇಶ್ is letters and marks interleaved and would fail a
  // letters-only test. The original intent is unchanged — still no digits and
  // no punctuation beyond hyphen and apostrophe.
  static readonly FIRST_NAME_REGEX = /^\p{L}[\p{L}\p{M}\s\-']{1,99}$/u;
  static readonly MIDDLE_NAME_REGEX = /^\p{L}[\p{L}\p{M}\s\-']{0,99}$/u;
  static readonly LAST_NAME_REGEX = /^\p{L}[\p{L}\p{M}\s\-']{0,99}$/u;

  // Generic UUID/ID check for safety
  static readonly UUID_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  /* =========================================================================
   * BANKING & COMPLIANCE REGEX
   * ========================================================================= */

  // 🏦 IFSC Prefix: Exactly 4 letters (Case-insensitive 'i' flag for better UX)
  static readonly IFSC_PREFIX_REGEX = /^[A-Z]{4}$/i;

  // 🏛️ GSTIN format: exactly 15 alphanumeric characters. A GSTIN embeds a
  // PAN within it (chars 3-12), but is a distinct identifier — the
  // institution's own PAN is tracked separately (see PAN_REGEX below).
  static readonly TAX_ID_REGEX = /^[A-Z0-9]{15}$/i;

  // 🪪 Individual PAN: 5 letters, 4 digits, 1 letter (e.g. ABCDE1234F)
  static readonly PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/i;

  // 📍 Indian Postal Code: Exactly 6 digits, cannot start with 0
  static readonly POSTAL_CODE_REGEX = /^[1-9][0-9]{5}$/;

  // 🌐 Corporate Website URL
  static readonly URL_REGEX =
    /^((https?:\/\/)?(www\.)?[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})(\/[a-zA-Z0-9.-]*)*\/?$/;
  public static readonly CIN_REGEX =
    /^[LUu][0-9]{5}[A-Za-z]{2}[0-9]{4}[A-Za-z]{3}[0-9]{6}$/;

  // 🏦 MICR Code: exactly 9 digits
  static readonly MICR_CODE_REGEX = /^[0-9]{9}$/;

  // 🏦 SWIFT/BIC Code: 8 alphanumeric, optionally +3 for the branch suffix
  static readonly SWIFT_CODE_REGEX = /^[A-Za-z0-9]{8}([A-Za-z0-9]{3})?$/;

  // 🏦 RBI Banking License Number: no single fixed public format across
  // license categories (BR.No..., cooperative Registrar licenses, etc) —
  // permissive alphanumeric + dot/hyphen/slash/space, 4-30 chars.
  static readonly RBI_LICENSE_REGEX = /^[A-Za-z0-9.\-/ ]{4,30}$/;

  // 🕐 24-hour HH:mm
  static readonly TIME_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;
}
