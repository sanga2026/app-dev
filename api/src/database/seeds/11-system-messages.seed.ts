import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/**
 * Two kinds of entries here:
 *
 * 1. `VALIDATION.*` — one entry per class-validator built-in constraint name
 *    (isNotEmpty, isEmail, ...). main.ts's ValidationPipe exceptionFactory
 *    maps EVERY DTO's validation errors, app-wide, to `VALIDATION.
 *    {constraintKey}` codes with a `{field}` token — seeding this set is
 *    what makes every existing (and future) DTO's validation messages
 *    admin-manageable and multi-language with zero per-DTO changes. A DTO
 *    with its own custom `{ message: '...' }` still works exactly as
 *    before if its constraint key isn't overridden more specifically later.
 *
 * 2. Everything else — real business-exception codes migrated so far (see
 *    CodedBadRequestException & friends at their throw sites). Intentionally
 *    a small starting set (auth login + support-access duplicate-request),
 *    not an attempt to convert every hardcoded exception in one pass; more
 *    call sites migrate incrementally, each just needing a new row here.
 */
const MESSAGES: {
  code: string;
  category: string;
  texts: Record<string, string>;
  description?: string;
  isSystem?: boolean;
}[] = [
  // ── VALIDATION (isSystem — the generic pipe depends on these existing) ──
  { code: 'VALIDATION.isNotEmpty', category: 'VALIDATION', isSystem: true,
    texts: { en: '{field} is required.', kn: '{field} ಅಗತ್ಯವಿದೆ.' } },
  { code: 'VALIDATION.isString', category: 'VALIDATION', isSystem: true,
    texts: { en: '{field} must be text.', kn: '{field} ಪಠ್ಯವಾಗಿರಬೇಕು.' } },
  { code: 'VALIDATION.isEmail', category: 'VALIDATION', isSystem: true,
    texts: { en: '{field} must be a valid email address.', kn: '{field} ಮಾನ್ಯ ಇಮೇಲ್ ವಿಳಾಸವಾಗಿರಬೇಕು.' } },
  { code: 'VALIDATION.isEnum', category: 'VALIDATION', isSystem: true,
    texts: { en: '{field} is not a valid value.', kn: '{field} ಮಾನ್ಯ ಮೌಲ್ಯವಲ್ಲ.' } },
  { code: 'VALIDATION.isUUID', category: 'VALIDATION', isSystem: true,
    texts: { en: '{field} must be a valid identifier.', kn: '{field} ಮಾನ್ಯ ಗುರುತಾಗಿರಬೇಕು.' } },
  { code: 'VALIDATION.isBoolean', category: 'VALIDATION', isSystem: true,
    texts: { en: '{field} must be true or false.', kn: '{field} true ಅಥವಾ false ಆಗಿರಬೇಕು.' } },
  { code: 'VALIDATION.isInt', category: 'VALIDATION', isSystem: true,
    texts: { en: '{field} must be a whole number.', kn: '{field} ಪೂರ್ಣ ಸಂಖ್ಯೆಯಾಗಿರಬೇಕು.' } },
  { code: 'VALIDATION.isNumber', category: 'VALIDATION', isSystem: true,
    texts: { en: '{field} must be a number.', kn: '{field} ಸಂಖ್ಯೆಯಾಗಿರಬೇಕು.' } },
  { code: 'VALIDATION.isPositive', category: 'VALIDATION', isSystem: true,
    texts: { en: '{field} must be a positive number.', kn: '{field} ಧನಾತ್ಮಕ ಸಂಖ್ಯೆಯಾಗಿರಬೇಕು.' } },
  { code: 'VALIDATION.isDateString', category: 'VALIDATION', isSystem: true,
    texts: { en: '{field} must be a valid date.', kn: '{field} ಮಾನ್ಯ ದಿನಾಂಕವಾಗಿರಬೇಕು.' } },
  { code: 'VALIDATION.isArray', category: 'VALIDATION', isSystem: true,
    texts: { en: '{field} must be a list.', kn: '{field} ಪಟ್ಟಿಯಾಗಿರಬೇಕು.' } },
  { code: 'VALIDATION.isObject', category: 'VALIDATION', isSystem: true,
    texts: { en: '{field} must be an object.', kn: '{field} ಆಬ್ಜೆಕ್ಟ್ ಆಗಿರಬೇಕು.' } },
  { code: 'VALIDATION.isIn', category: 'VALIDATION', isSystem: true,
    texts: { en: '{field} is not one of the allowed values.', kn: '{field} ಅನುಮತಿಸಲಾದ ಮೌಲ್ಯಗಳಲ್ಲಿ ಒಂದಲ್ಲ.' } },
  { code: 'VALIDATION.isUrl', category: 'VALIDATION', isSystem: true,
    texts: { en: '{field} must be a valid URL.', kn: '{field} ಮಾನ್ಯ URL ಆಗಿರಬೇಕು.' } },
  { code: 'VALIDATION.matches', category: 'VALIDATION', isSystem: true,
    texts: { en: '{field} is not in the correct format.', kn: '{field} ಸರಿಯಾದ ಸ್ವರೂಪದಲ್ಲಿಲ್ಲ.' } },
  { code: 'VALIDATION.minLength', category: 'VALIDATION', isSystem: true,
    texts: { en: '{field} is too short.', kn: '{field} ತುಂಬಾ ಚಿಕ್ಕದಾಗಿದೆ.' } },
  { code: 'VALIDATION.maxLength', category: 'VALIDATION', isSystem: true,
    texts: { en: '{field} is too long.', kn: '{field} ತುಂಬಾ ಉದ್ದವಾಗಿದೆ.' } },
  { code: 'VALIDATION.min', category: 'VALIDATION', isSystem: true,
    texts: { en: '{field} is below the minimum allowed value.', kn: '{field} ಕನಿಷ್ಠ ಅನುಮತಿಸಲಾದ ಮೌಲ್ಯಕ್ಕಿಂತ ಕಡಿಮೆಯಾಗಿದೆ.' } },
  { code: 'VALIDATION.max', category: 'VALIDATION', isSystem: true,
    texts: { en: '{field} exceeds the maximum allowed value.', kn: '{field} ಗರಿಷ್ಠ ಅನುಮತಿಸಲಾದ ಮೌಲ್ಯವನ್ನು ಮೀರಿದೆ.' } },
  { code: 'VALIDATION.arrayMinSize', category: 'VALIDATION', isSystem: true,
    texts: { en: '{field} needs at least one entry.', kn: '{field} ಗೆ ಕನಿಷ್ಠ ಒಂದು ನಮೂದು ಅಗತ್ಯವಿದೆ.' } },
  { code: 'VALIDATION.whitelistValidation', category: 'VALIDATION', isSystem: true,
    texts: { en: '{field} is not a recognized field.', kn: '{field} ಗುರುತಿಸಲಾದ ಕ್ಷೇತ್ರವಲ್ಲ.' } },

  // ── AUTH ──────────────────────────────────────────────────────────────
  { code: 'AUTH.INVALID_CREDENTIALS', category: 'AUTH',
    description: 'Login: identifier not found, or password mismatch (auth.service.ts doLogin()).',
    texts: { en: 'Invalid email/username or password.', kn: 'ಅಮಾನ್ಯ ಇಮೇಲ್/ಬಳಕೆದಾರಹೆಸರು ಅಥವಾ ಪಾಸ್‌ವರ್ಡ್.' } },
  { code: 'AUTH.ACCOUNT_DEACTIVATED', category: 'AUTH',
    texts: { en: 'Account deactivated. Please contact your administrator.', kn: 'ಖಾತೆ ನಿಷ್ಕ್ರಿಯಗೊಂಡಿದೆ. ದಯವಿಟ್ಟು ನಿಮ್ಮ ನಿರ್ವಾಹಕರನ್ನು ಸಂಪರ್ಕಿಸಿ.' } },
  { code: 'AUTH.BANK_SUSPENDED', category: 'AUTH',
    description: 'Login blocked because {bankName} itself is suspended.',
    texts: { en: "'{bankName}' has been suspended. Please contact the platform administrator.", kn: "'{bankName}' ಅಮಾನತುಗೊಂಡಿದೆ. ದಯವಿಟ್ಟು ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ನಿರ್ವಾಹಕರನ್ನು ಸಂಪರ್ಕಿಸಿ." } },
  { code: 'AUTH.ACCOUNT_LOCKED', category: 'AUTH',
    texts: { en: 'This account has been locked due to too many failed login attempts. Please contact your administrator to reset your password.', kn: 'ಹಲವಾರು ವಿಫಲ ಲಾಗಿನ್ ಪ್ರಯತ್ನಗಳಿಂದಾಗಿ ಈ ಖಾತೆಯನ್ನು ಲಾಕ್ ಮಾಡಲಾಗಿದೆ. ನಿಮ್ಮ ಪಾಸ್‌ವರ್ಡ್ ಮರುಹೊಂದಿಸಲು ದಯವಿಟ್ಟು ನಿಮ್ಮ ನಿರ್ವಾಹಕರನ್ನು ಸಂಪರ್ಕಿಸಿ.' } },

  // ── SUPPORT_ACCESS ───────────────────────────────────────────────────
  { code: 'SUPPORT_ACCESS.DUPLICATE_PENDING', category: 'SUPPORT_ACCESS',
    description: 'Same requester already has a PENDING grant covering an overlapping resource for the same bank/branch target.',
    texts: {
      en: "You already have a pending request covering '{resources}' for {target} — wait for it to be decided before opening another, or revoke it from My Requests first.",
      kn: "'{resources}' ಅನ್ನು ಒಳಗೊಂಡ {target} ಗಾಗಿ ನಿಮ್ಮ ವಿನಂತಿ ಈಗಾಗಲೇ ಬಾಕಿ ಉಳಿದಿದೆ — ಇನ್ನೊಂದನ್ನು ತೆರೆಯುವ ಮೊದಲು ಅದು ನಿರ್ಧರಿಸಲ್ಪಡುವವರೆಗೆ ಕಾಯಿರಿ, ಅಥವಾ ಮೊದಲು ಅದನ್ನು ನನ್ನ ವಿನಂತಿಗಳಿಂದ ಹಿಂಪಡೆಯಿರಿ.",
    } },
  { code: 'SUPPORT_ACCESS.DUPLICATE_ACTIVE', category: 'SUPPORT_ACCESS',
    description: 'Same requester already has an APPROVED, still-live grant covering an overlapping resource for the same bank/branch target.',
    texts: {
      en: "You already have an active grant covering '{resources}' for {target}, active until {expiresAt} — no need to request it again.",
      kn: "'{resources}' ಅನ್ನು ಒಳಗೊಂಡ {target} ಗಾಗಿ ನಿಮ್ಮ ಸಕ್ರಿಯ ಅನುಮತಿ ಈಗಾಗಲೇ ಇದೆ, {expiresAt} ವರೆಗೆ ಸಕ್ರಿಯವಾಗಿದೆ — ಮತ್ತೆ ವಿನಂತಿಸುವ ಅಗತ್ಯವಿಲ್ಲ.",
    } },
];

export async function seedSystemMessages() {
  const repo = AppDataSource.getRepository(SystemMessageEntity);
  let created = 0;

  for (const m of MESSAGES) {
    const exists = await repo.findOne({ where: { code: m.code } });
    if (!exists) {
      await repo.save(repo.create({ ...m, description: m.description ?? null }));
      created++;
    }
  }

  console.log(
    `✅ System messages seeded (${created} new, ${MESSAGES.length - created} already present)`,
  );
}
