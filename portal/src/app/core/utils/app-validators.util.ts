export class AppValidators {
  /* =========================================================================
   * 1. CORE IDENTITY REGEX (Existing)
   * ========================================================================= */
  // 📧 Email: Standard RFC 5322 compliance
  static readonly EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
  
  // 🔐 Password: 1 Upper, 1 Lower, 1 Number, 1 Special, Min 8 chars (Increased from 6 for Banking)
  static readonly PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,25}$/;
  
  // 📱 Mobile: Exactly 10 digits
  static readonly MOBILE_REGEX = /^[0-9]{10}$/;

  // ☎️ Alternate/landline: digits only, 6-15 — deliberately looser than
  // MOBILE_REGEX (this field's own placeholder says "Landline/Other", so a
  // strict 10-digit mobile pattern would wrongly reject a real STD-code
  // landline number) but still bounded, unlike the field's previous bare
  // maxLength(20) with no digit restriction at all, which let a value like
  // 20 literal zeros through.
  static readonly ALTERNATE_PHONE_REGEX = /^[0-9]{6,15}$/;

  // 🚀 Name Patterns: Optimized for Banking (no weird symbols, handles compound names)
  // Bound to 100 chars to mirror the backend's IsBankName decorator
  // (FIRST_NAME_REGEX/LAST_NAME_REGEX in api/src/common/utils/app-validators.util.ts)
  // and UserEntity/CustomerEntity's varchar(100) name columns.
  //
  // Letters in ANY script (\p{L}), not a-z: these societies keep their books in
  // Kannada, and a member's NAME is data, so translating the interface does
  // nothing for it. The old a-zA-Z rejected ರಾಜೇಶ್ outright — a Kannada
  // keyboard could not save a name, nor could the English->Kannada switch.
  // \p{M} goes with it because in an abugida the vowels are combining marks,
  // so ರಾಜೇಶ್ is letters and marks interleaved; a letters-only test fails it.
  // Still no digits and no punctuation beyond hyphen and apostrophe.
  static readonly FIRST_NAME_REGEX = /^\p{L}[\p{L}\p{M}\s\-']{1,99}$/u;
  static readonly LAST_NAME_REGEX = /^\p{L}[\p{L}\p{M}\s\-']{0,99}$/u;
  // Mirrors the backend's own middleName rule exactly — IsBankName('middle')
  // in is-bank-validated.decorator.ts, which resolves to this same pattern
  // via the backend's AppValidators.MIDDLE_NAME_REGEX. Used identically by
  // CreateUserDto, UpdateProfileDto, and UpdateOwnProfileDto now, so both
  // the onboarding modal and the Detail edit form must match it exactly too.
  static readonly MIDDLE_NAME_REGEX = /^\p{L}[\p{L}\p{M}\s\-']{0,99}$/u;
  static readonly USERNAME_REGEX = /^[a-zA-Z]{2}[0-9]{8}$/;

  /* =========================================================================
   * 2. COMPLIANCE & BANKING REGEX (New)
   * ========================================================================= */
  // 🏦 IFSC Prefix: Exactly 4 uppercase letters
  static readonly IFSC_PREFIX_REGEX = /^[A-Z]{4}$/i;

  // 🏛️ GSTIN format: exactly 15 alphanumeric characters. A GSTIN embeds a
  // PAN within it (chars 3-12), but is a distinct identifier — the
  // institution's own PAN is tracked separately (see PAN_REGEX below).
  static readonly TAX_ID_REGEX = /^[A-Z0-9]{15}$/i;

  // 🪪 Individual PAN: 5 letters, 4 digits, 1 letter (e.g. ABCDE1234F)
  static readonly PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/i;

  // 📍 Indian Postal Code: Exactly 6 digits, cannot start with 0 — must
  // mirror the backend's rule exactly (api/src/common/utils/
  // app-validators.util.ts). This used to allow a leading 0 here while the
  // backend rejected it, so a code like "012345" passed client validation
  // and only failed after a round trip to the server.
  static readonly POSTAL_CODE_REGEX = /^[1-9][0-9]{5}$/;

  // 🌐 Corporate Website URL
  static readonly URL_REGEX = /^((https?:\/\/)?(www\.)?[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})(\/[a-zA-Z0-9.-]*)*\/?$/;

  public static readonly CIN_REGEX = /^[LUu][0-9]{5}[A-Za-z]{2}[0-9]{4}[A-Za-z]{3}[0-9]{6}$/;

  /* =========================================================================
   * 3. BRANCH SPECIFIC REGEX (New)
   * ========================================================================= */
  // 🏦 Full IFSC Code: 4 Letters, a zero '0', and 6 Alphanumeric characters
  static readonly FULL_IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/i;

  // 🏢 Branch Code: Alphanumeric, exactly 1 to 10 characters
  static readonly BRANCH_CODE_REGEX = /^[A-Z0-9]{1,10}$/i;

  // ⏰ Time Format: 24-hour HH:mm
  static readonly TIME_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

  // 🏦 SWIFT/BIC Code: 8 alphanumeric, optionally +3 for the branch suffix
  static readonly SWIFT_CODE_REGEX = /^[A-Za-z0-9]{8}([A-Za-z0-9]{3})?$/;

  // 🏦 MICR Code: exactly 9 digits — mirrors the backend's MICR_CODE_REGEX
  // (api/src/common/utils/app-validators.util.ts).
  static readonly MICR_CODE_REGEX = /^[0-9]{9}$/;

  // 🏦 RBI Banking License Number: permissive alphanumeric + dot/hyphen/slash/space, 4-30 chars
  static readonly RBI_LICENSE_REGEX = /^[A-Za-z0-9.\-/ ]{4,30}$/;

  // Add the helper methods at the bottom of the class:
  static isValidFullIfsc(ifsc: string): boolean {
    return !!ifsc && this.FULL_IFSC_REGEX.test(ifsc);
  }
  static isValidBranchCode(code: string): boolean {
    return !!code && this.BRANCH_CODE_REGEX.test(code);
  }
  
  /* =========================================================================
   * VALIDATION METHODS
   * ========================================================================= */

  static isValidEmail(email: string): boolean {
    return !!email && this.EMAIL_REGEX.test(email);
  }

  static isStrongPassword(password: string): boolean {
    return !!password && this.PASSWORD_REGEX.test(password);
  }

  static isValidMobile(mobile: string): boolean {
    return !!mobile && this.MOBILE_REGEX.test(mobile);
  }

  static isValidFirstName(name: string): boolean {
    if (!name) return false;
    const trimmed = name.trim();
    // Banking Rule: Minimum 2 characters for a first name
    return trimmed.length >= 2 && this.FIRST_NAME_REGEX.test(trimmed);
  }

  static isValidLastName(name: string): boolean {
    if (!name) return false;
    const trimmed = name.trim();
    // Last name can be a single character in some cultures (e.g., initials)
    return trimmed.length >= 1 && this.LAST_NAME_REGEX.test(trimmed);
  }

  static isValidMiddleName(name: string): boolean {
    // Optional field app-wide — an empty value is always valid; only a
    // non-empty value gets checked against the regex (which itself already
    // bounds it to 1-100 chars, mirroring MIDDLE_NAME_REGEX).
    if (!name) return true;
    return this.MIDDLE_NAME_REGEX.test(name.trim());
  }

  static isValidUsername(username: string): boolean {
    return !!username && this.USERNAME_REGEX.test(username);
  }

  static isValidIfscPrefix(prefix: string): boolean {
    return !!prefix && this.IFSC_PREFIX_REGEX.test(prefix.toUpperCase());
  }

  static isValidTaxId(taxId: string): boolean {
    return !!taxId && this.TAX_ID_REGEX.test(taxId);
  }

  static isValidPostalCode(postalCode: string): boolean {
    return !!postalCode && this.POSTAL_CODE_REGEX.test(postalCode);
  }

  static isValidUrl(url: string): boolean {
    // URL is often optional in forms, so if it's empty, we might want to return true
    // depending on context. But for strict format checking:
    if (!url) return false; 
    return this.URL_REGEX.test(url);
  }

  static isValidRegistrationNumber(cin: string): boolean {
    // URL is often optional in forms, so if it's empty, we might want to return true
    // depending on context. But for strict format checking:
    if (!cin) return false;
    return this.CIN_REGEX.test(cin);
  }

  
}