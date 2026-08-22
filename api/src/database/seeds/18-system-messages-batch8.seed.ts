import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/**
 * Eighth batch — currencies, geography, reference-data, custom-fields,
 * number-ranges, record-locks, loan-approval-limits, feature-access. Same
 * idempotent seed pattern as batches 1-7. Codes already seeded earlier
 * (CUSTOM_FIELDS.DELETED, NUMBER_RANGES.INITIALIZED) are deliberately not
 * repeated here.
 */
const MESSAGES: {
  code: string;
  category: string;
  texts: Record<string, string>;
  description?: string;
}[] = [
  { code: 'CURRENCIES.DEFAULT_LANGUAGE_NAME_REQUIRED', category: 'CURRENCIES',
    texts: { en: "A name for the platform's default language ({name}) is required.", kn: "ಪ್ಲಾಟ್‌ಫಾರ್ಮ್‌ನ ಡೀಫಾಲ್ಟ್ ಭಾಷೆಗೆ ({name}) ಹೆಸರು ಅಗತ್ಯವಿದೆ." } },
  { code: 'CURRENCIES.NOT_FOUND', category: 'CURRENCIES',
    texts: { en: "Currency '{code}' not found.", kn: "ಕರೆನ್ಸಿ '{code}' ಕಂಡುಬಂದಿಲ್ಲ." } },
  { code: 'CURRENCIES.ALREADY_EXISTS', category: 'CURRENCIES',
    texts: { en: "Currency '{code}' already exists.", kn: "ಕರೆನ್ಸಿ '{code}' ಈಗಾಗಲೇ ಅಸ್ತಿತ್ವದಲ್ಲಿದೆ." } },
  { code: 'CURRENCIES.CANNOT_REMOVE_DEFAULT_LANGUAGE', category: 'CURRENCIES',
    texts: { en: "Cannot remove the platform's default language ({name}) — every currency must keep at least this one name.", kn: 'ಪ್ಲಾಟ್‌ಫಾರ್ಮ್‌ನ ಡೀಫಾಲ್ಟ್ ಭಾಷೆಯನ್ನು ({name}) ತೆಗೆದುಹಾಕಲಾಗುವುದಿಲ್ಲ — ಪ್ರತಿ ಕರೆನ್ಸಿ ಕನಿಷ್ಠ ಈ ಒಂದು ಹೆಸರನ್ನು ಉಳಿಸಿಕೊಳ್ಳಬೇಕು.' } },
  { code: 'CURRENCIES.NAME_NOT_FOUND_FOR_LANGUAGE', category: 'CURRENCIES',
    texts: { en: "This currency has no name for language '{langCode}'.", kn: "ಈ ಕರೆನ್ಸಿಗೆ ಭಾಷೆ '{langCode}' ಗಾಗಿ ಹೆಸರಿಲ್ಲ." } },
  { code: 'CURRENCIES.IN_USE', category: 'CURRENCIES',
    texts: { en: "Cannot delete currency '{code}' — it is still referenced by {count} record(s) (accounts, products, or banks). Deactivate it instead if it shouldn't be offered anymore.", kn: "ಕರೆನ್ಸಿ '{code}' ಅನ್ನು ಅಳಿಸಲಾಗುವುದಿಲ್ಲ — ಇದನ್ನು ಇನ್ನೂ {count} ದಾಖಲೆ(ಗಳು) (ಖಾತೆಗಳು, ಉತ್ಪನ್ನಗಳು, ಅಥವಾ ಬ್ಯಾಂಕುಗಳು) ಉಲ್ಲೇಖಿಸುತ್ತವೆ. ಇನ್ನು ಒದಗಿಸಬಾರದಿದ್ದರೆ ಬದಲಿಗೆ ಅದನ್ನು ನಿಷ್ಕ್ರಿಯಗೊಳಿಸಿ." } },

  { code: 'GEOGRAPHY.COUNTRY_NOT_FOUND', category: 'GEOGRAPHY',
    texts: { en: "Country '{code}' not found.", kn: "ದೇಶ '{code}' ಕಂಡುಬಂದಿಲ್ಲ." } },
  { code: 'GEOGRAPHY.COUNTRY_ALREADY_EXISTS', category: 'GEOGRAPHY',
    texts: { en: "Country '{code}' already exists.", kn: "ದೇಶ '{code}' ಈಗಾಗಲೇ ಅಸ್ತಿತ್ವದಲ್ಲಿದೆ." } },
  { code: 'GEOGRAPHY.STATE_NOT_FOUND', category: 'GEOGRAPHY',
    texts: { en: "State '{id}' not found.", kn: "ರಾಜ್ಯ '{id}' ಕಂಡುಬಂದಿಲ್ಲ." } },
  { code: 'GEOGRAPHY.TOWN_NOT_FOUND', category: 'GEOGRAPHY',
    texts: { en: "Town '{id}' not found.", kn: "ಪಟ್ಟಣ '{id}' ಕಂಡುಬಂದಿಲ್ಲ." } },
  { code: 'GEOGRAPHY.VILLAGE_NOT_FOUND', category: 'GEOGRAPHY',
    texts: { en: "Village '{id}' not found.", kn: "ಗ್ರಾಮ '{id}' ಕಂಡುಬಂದಿಲ್ಲ." } },
  { code: 'GEOGRAPHY.COUNTRY_HAS_STATES', category: 'GEOGRAPHY',
    texts: { en: "Cannot delete '{code}' — {count} state(s) exist under it. Delete those first.", kn: "'{code}' ಅನ್ನು ಅಳಿಸಲಾಗುವುದಿಲ್ಲ — ಅದರಡಿ {count} ರಾಜ್ಯ(ಗಳು) ಇವೆ. ಮೊದಲು ಅವುಗಳನ್ನು ಅಳಿಸಿ." } },
  { code: 'GEOGRAPHY.COUNTRY_DELETED', category: 'GEOGRAPHY',
    texts: { en: "Country '{code}' deleted.", kn: "ದೇಶ '{code}' ಅಳಿಸಲಾಗಿದೆ." } },
  { code: 'GEOGRAPHY.STATE_HAS_TOWNS', category: 'GEOGRAPHY',
    texts: { en: 'Cannot delete this state — {count} town(s) exist under it. Delete those first.', kn: 'ಈ ರಾಜ್ಯವನ್ನು ಅಳಿಸಲಾಗುವುದಿಲ್ಲ — ಅದರಡಿ {count} ಪಟ್ಟಣ(ಗಳು) ಇವೆ. ಮೊದಲು ಅವುಗಳನ್ನು ಅಳಿಸಿ.' } },
  { code: 'GEOGRAPHY.STATE_DELETED', category: 'GEOGRAPHY',
    texts: { en: "State '{id}' deleted.", kn: "ರಾಜ್ಯ '{id}' ಅಳಿಸಲಾಗಿದೆ." } },
  { code: 'GEOGRAPHY.TOWN_HAS_VILLAGES', category: 'GEOGRAPHY',
    texts: { en: 'Cannot delete this town — {count} village(s) exist under it. Delete those first.', kn: 'ಈ ಪಟ್ಟಣವನ್ನು ಅಳಿಸಲಾಗುವುದಿಲ್ಲ — ಅದರಡಿ {count} ಗ್ರಾಮ(ಗಳು) ಇವೆ. ಮೊದಲು ಅವುಗಳನ್ನು ಅಳಿಸಿ.' } },
  { code: 'GEOGRAPHY.TOWN_DELETED', category: 'GEOGRAPHY',
    texts: { en: "Town '{id}' deleted.", kn: "ಪಟ್ಟಣ '{id}' ಅಳಿಸಲಾಗಿದೆ." } },
  { code: 'GEOGRAPHY.VILLAGE_DELETED', category: 'GEOGRAPHY',
    texts: { en: "Village '{id}' deleted.", kn: "ಗ್ರಾಮ '{id}' ಅಳಿಸಲಾಗಿದೆ." } },

  { code: 'REFERENCE_DATA.DEFAULT_LANGUAGE_LABEL_REQUIRED', category: 'REFERENCE_DATA',
    texts: { en: "A label for the platform's default language ({name}) is required.", kn: 'ಪ್ಲಾಟ್‌ಫಾರ್ಮ್‌ನ ಡೀಫಾಲ್ಟ್ ಭಾಷೆಗೆ ({name}) ಲೇಬಲ್ ಅಗತ್ಯವಿದೆ.' } },
  { code: 'REFERENCE_DATA.VALUE_ALREADY_EXISTS', category: 'REFERENCE_DATA',
    texts: { en: "'{value}' already exists in {listKey}.", kn: "'{value}' ಈಗಾಗಲೇ {listKey} ನಲ್ಲಿ ಅಸ್ತಿತ್ವದಲ್ಲಿದೆ." } },
  { code: 'REFERENCE_DATA.ENTRY_NOT_FOUND', category: 'REFERENCE_DATA',
    texts: { en: 'Reference list entry not found.', kn: 'ಉಲ್ಲೇಖ ಪಟ್ಟಿ ನಮೂದು ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'REFERENCE_DATA.IMMUTABLE_FIELDS', category: 'REFERENCE_DATA',
    texts: { en: 'Security Policy: Permanent operational keys ({fields}) cannot be altered.', kn: 'ಭದ್ರತಾ ನೀತಿ: ಶಾಶ್ವತ ಕಾರ್ಯಾಚರಣೆ ಕೀಗಳನ್ನು ({fields}) ಬದಲಾಯಿಸಲಾಗುವುದಿಲ್ಲ.' } },
  { code: 'REFERENCE_DATA.CANNOT_REMOVE_DEFAULT_LANGUAGE', category: 'REFERENCE_DATA',
    texts: { en: "Cannot remove the platform's default language ({name}) — every entry must keep at least this one label.", kn: 'ಪ್ಲಾಟ್‌ಫಾರ್ಮ್‌ನ ಡೀಫಾಲ್ಟ್ ಭಾಷೆಯನ್ನು ({name}) ತೆಗೆದುಹಾಕಲಾಗುವುದಿಲ್ಲ — ಪ್ರತಿ ನಮೂದು ಕನಿಷ್ಠ ಈ ಒಂದು ಲೇಬಲ್ ಅನ್ನು ಉಳಿಸಿಕೊಳ್ಳಬೇಕು.' } },
  { code: 'REFERENCE_DATA.LABEL_NOT_FOUND_FOR_LANGUAGE', category: 'REFERENCE_DATA',
    texts: { en: "This entry has no label for language '{code}'.", kn: "ಈ ನಮೂದಿಗೆ ಭಾಷೆ '{code}' ಗಾಗಿ ಲೇಬಲ್ ಇಲ್ಲ." } },
  { code: 'REFERENCE_DATA.PROTECTED_VALUE_UNDELETABLE', category: 'REFERENCE_DATA',
    texts: { en: "'{label}' is a protected value the platform relies on and cannot be deleted. Deactivate it instead if it shouldn't be offered anymore.", kn: "'{label}' ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಅವಲಂಬಿಸಿರುವ ಸಂರಕ್ಷಿತ ಮೌಲ್ಯವಾಗಿದೆ ಮತ್ತು ಅದನ್ನು ಅಳಿಸಲಾಗುವುದಿಲ್ಲ. ಇನ್ನು ಒದಗಿಸಬಾರದಿದ್ದರೆ ಬದಲಿಗೆ ಅದನ್ನು ನಿಷ್ಕ್ರಿಯಗೊಳಿಸಿ." } },
  { code: 'REFERENCE_DATA.IN_USE', category: 'REFERENCE_DATA',
    texts: { en: "Cannot delete '{label}' — {count} existing record(s) still use it. Deactivate it instead if it shouldn't be offered for NEW records anymore.", kn: "'{label}' ಅನ್ನು ಅಳಿಸಲಾಗುವುದಿಲ್ಲ — {count} ಅಸ್ತಿತ್ವದಲ್ಲಿರುವ ದಾಖಲೆ(ಗಳು) ಇನ್ನೂ ಇದನ್ನು ಬಳಸುತ್ತವೆ. ಹೊಸ ದಾಖಲೆಗಳಿಗೆ ಒದಗಿಸಬಾರದಿದ್ದರೆ ಬದಲಿಗೆ ಅದನ್ನು ನಿಷ್ಕ್ರಿಯಗೊಳಿಸಿ." } },

  { code: 'CUSTOM_FIELDS.REGEX_INVALID', category: 'CUSTOM_FIELDS',
    texts: { en: "'{pattern}' is not a valid regular expression.", kn: "'{pattern}' ಮಾನ್ಯ ರೆಗ್ಯುಲರ್ ಎಕ್ಸ್‌ಪ್ರೆಶನ್ ಅಲ್ಲ." } },
  { code: 'CUSTOM_FIELDS.ALREADY_EXISTS', category: 'CUSTOM_FIELDS',
    texts: { en: "A custom field '{key}' already exists for {entityType}.", kn: "'{key}' ಎಂಬ ಕಸ್ಟಮ್ ಕ್ಷೇತ್ರ {entityType} ಗಾಗಿ ಈಗಾಗಲೇ ಅಸ್ತಿತ್ವದಲ್ಲಿದೆ." } },
  { code: 'CUSTOM_FIELDS.NOT_FOUND', category: 'CUSTOM_FIELDS',
    texts: { en: 'Custom field not found.', kn: 'ಕಸ್ಟಮ್ ಕ್ಷೇತ್ರ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'CUSTOM_FIELDS.GLOBAL_TEMPLATE_IMMUTABLE', category: 'CUSTOM_FIELDS',
    texts: { en: 'Global custom field templates cannot be modified. Create a bank-specific field instead.', kn: 'ಜಾಗತಿಕ ಕಸ್ಟಮ್ ಕ್ಷೇತ್ರ ಟೆಂಪ್ಲೇಟ್‌ಗಳನ್ನು ಮಾರ್ಪಡಿಸಲಾಗುವುದಿಲ್ಲ. ಬದಲಿಗೆ ಬ್ಯಾಂಕ್-ನಿರ್ದಿಷ್ಟ ಕ್ಷೇತ್ರವನ್ನು ರಚಿಸಿ.' } },
  { code: 'CUSTOM_FIELDS.IMMUTABLE_FIELDS', category: 'CUSTOM_FIELDS',
    texts: { en: 'Security Policy: {fields} cannot be changed after the field is created. Delete and recreate it instead.', kn: 'ಭದ್ರತಾ ನೀತಿ: ಕ್ಷೇತ್ರ ರಚಿಸಿದ ನಂತರ {fields} ಬದಲಾಯಿಸಲಾಗುವುದಿಲ್ಲ. ಬದಲಿಗೆ ಅದನ್ನು ಅಳಿಸಿ ಮತ್ತೆ ರಚಿಸಿ.' } },
  { code: 'CUSTOM_FIELDS.GLOBAL_TEMPLATE_UNDELETABLE', category: 'CUSTOM_FIELDS',
    texts: { en: 'Global custom field templates cannot be deleted.', kn: 'ಜಾಗತಿಕ ಕಸ್ಟಮ್ ಕ್ಷೇತ್ರ ಟೆಂಪ್ಲೇಟ್‌ಗಳನ್ನು ಅಳಿಸಲಾಗುವುದಿಲ್ಲ.' } },
  { code: 'CUSTOM_FIELDS.UNKNOWN_FIELD', category: 'CUSTOM_FIELDS',
    texts: { en: "Unknown custom field '{key}'. It is not defined for your institution.", kn: "ಅಪರಿಚಿತ ಕಸ್ಟಮ್ ಕ್ಷೇತ್ರ '{key}'. ಇದನ್ನು ನಿಮ್ಮ ಸಂಸ್ಥೆಗೆ ವ್ಯಾಖ್ಯಾನಿಸಲಾಗಿಲ್ಲ." } },
  { code: 'CUSTOM_FIELDS.REQUIRED', category: 'CUSTOM_FIELDS',
    texts: { en: "Custom field '{label}' is required.", kn: "ಕಸ್ಟಮ್ ಕ್ಷೇತ್ರ '{label}' ಅಗತ್ಯವಿದೆ." } },
  { code: 'CUSTOM_FIELDS.MUST_BE_TEXT', category: 'CUSTOM_FIELDS',
    texts: { en: "Custom field '{label}' must be text.", kn: "ಕಸ್ಟಮ್ ಕ್ಷೇತ್ರ '{label}' ಪಠ್ಯವಾಗಿರಬೇಕು." } },
  { code: 'CUSTOM_FIELDS.MISCONFIGURED_FORMAT_RULE', category: 'CUSTOM_FIELDS',
    texts: { en: "Custom field '{label}' has a misconfigured format rule — contact your administrator.", kn: "ಕಸ್ಟಮ್ ಕ್ಷೇತ್ರ '{label}' ತಪ್ಪಾಗಿ ಸಂರಚಿಸಲಾದ ಸ್ವರೂಪ ನಿಯಮವನ್ನು ಹೊಂದಿದೆ — ನಿಮ್ಮ ನಿರ್ವಾಹಕರನ್ನು ಸಂಪರ್ಕಿಸಿ." } },
  { code: 'CUSTOM_FIELDS.UNEXPECTED_FORMAT', category: 'CUSTOM_FIELDS',
    texts: { en: "Custom field '{label}' is not in the expected format.", kn: "ಕಸ್ಟಮ್ ಕ್ಷೇತ್ರ '{label}' ನಿರೀಕ್ಷಿತ ಸ್ವರೂಪದಲ್ಲಿಲ್ಲ." } },
  { code: 'CUSTOM_FIELDS.MUST_BE_NUMBER', category: 'CUSTOM_FIELDS',
    texts: { en: "Custom field '{label}' must be a number.", kn: "ಕಸ್ಟಮ್ ಕ್ಷೇತ್ರ '{label}' ಸಂಖ್ಯೆಯಾಗಿರಬೇಕು." } },
  { code: 'CUSTOM_FIELDS.BELOW_MINIMUM', category: 'CUSTOM_FIELDS',
    texts: { en: "Custom field '{label}' must be at least {min}.", kn: "ಕಸ್ಟಮ್ ಕ್ಷೇತ್ರ '{label}' ಕನಿಷ್ಠ {min} ಆಗಿರಬೇಕು." } },
  { code: 'CUSTOM_FIELDS.ABOVE_MAXIMUM', category: 'CUSTOM_FIELDS',
    texts: { en: "Custom field '{label}' must be at most {max}.", kn: "ಕಸ್ಟಮ್ ಕ್ಷೇತ್ರ '{label}' ಗರಿಷ್ಠ {max} ಆಗಿರಬೇಕು." } },
  { code: 'CUSTOM_FIELDS.MUST_BE_BOOLEAN', category: 'CUSTOM_FIELDS',
    texts: { en: "Custom field '{label}' must be true or false.", kn: "ಕಸ್ಟಮ್ ಕ್ಷೇತ್ರ '{label}' true ಅಥವಾ false ಆಗಿರಬೇಕು." } },
  { code: 'CUSTOM_FIELDS.MUST_BE_DATE', category: 'CUSTOM_FIELDS',
    texts: { en: "Custom field '{label}' must be a valid date.", kn: "ಕಸ್ಟಮ್ ಕ್ಷೇತ್ರ '{label}' ಮಾನ್ಯ ದಿನಾಂಕವಾಗಿರಬೇಕು." } },
  { code: 'CUSTOM_FIELDS.NOT_IN_ALLOWED_OPTIONS', category: 'CUSTOM_FIELDS',
    texts: { en: "Custom field '{label}' must be one of: {allowed}.", kn: "ಕಸ್ಟಮ್ ಕ್ಷೇತ್ರ '{label}' ಈ ಕೆಳಗಿನವುಗಳಲ್ಲಿ ಒಂದಾಗಿರಬೇಕು: {allowed}." } },

  { code: 'NUMBER_RANGES.BANK_ID_REQUIRED', category: 'NUMBER_RANGES',
    texts: { en: 'Institutional Error: Target Bank ID is required for sequence initialization.', kn: 'ಸಾಂಸ್ಥಿಕ ದೋಷ: ಅನುಕ್ರಮ ಪ್ರಾರಂಭಕ್ಕೆ ಗುರಿ ಬ್ಯಾಂಕ್ ID ಅಗತ್ಯವಿದೆ.' } },
  { code: 'NUMBER_RANGES.BANK_MISSING_OR_INACTIVE', category: 'NUMBER_RANGES',
    texts: { en: 'Compliance Block: Target Bank is either missing or inactive.', kn: 'ಅನುಸರಣೆ ನಿರ್ಬಂಧ: ಗುರಿ ಬ್ಯಾಂಕ್ ಕಾಣೆಯಾಗಿದೆ ಅಥವಾ ನಿಷ್ಕ್ರಿಯವಾಗಿದೆ.' } },
  { code: 'NUMBER_RANGES.START_AFTER_END', category: 'NUMBER_RANGES',
    texts: { en: 'Configuration Error: startNumber cannot be greater than endNumber.', kn: 'ಸಂರಚನೆ ದೋಷ: startNumber endNumber ಗಿಂತ ಹೆಚ್ಚಿರುವಂತಿಲ್ಲ.' } },
  { code: 'NUMBER_RANGES.SEQUENCE_ALREADY_EXISTS', category: 'NUMBER_RANGES',
    texts: { en: "Configuration Conflict: Sequence '{type}' already exists for {name}.", kn: "ಸಂರಚನೆ ಸಂಘರ್ಷ: ಅನುಕ್ರಮ '{type}' ಈಗಾಗಲೇ {name} ಗಾಗಿ ಅಸ್ತಿತ್ವದಲ್ಲಿದೆ." } },
  { code: 'NUMBER_RANGES.SETUP_FAILED', category: 'NUMBER_RANGES',
    texts: { en: 'Technical Failure: Unable to setup number range.', kn: 'ತಾಂತ್ರಿಕ ವಿಫಲತೆ: ಸಂಖ್ಯೆ ಶ್ರೇಣಿಯನ್ನು ಸ್ಥಾಪಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.' } },
  { code: 'NUMBER_RANGES.BANK_ID_REQUIRED_BOOTSTRAP', category: 'NUMBER_RANGES',
    texts: { en: 'Target Bank ID is required.', kn: 'ಗುರಿ ಬ್ಯಾಂಕ್ ID ಅಗತ್ಯವಿದೆ.' } },
  { code: 'NUMBER_RANGES.DEFAULTS_CREATED', category: 'NUMBER_RANGES',
    texts: { en: '{count} default sequence(s) created: {types}.', kn: '{count} ಡೀಫಾಲ್ಟ್ ಅನುಕ್ರಮ(ಗಳು) ರಚಿಸಲಾಗಿದೆ: {types}.' } },
  { code: 'NUMBER_RANGES.DEFAULTS_ALREADY_CONFIGURED', category: 'NUMBER_RANGES',
    texts: { en: 'All core sequences are already configured for this bank.', kn: 'ಈ ಬ್ಯಾಂಕ್‌ಗೆ ಎಲ್ಲಾ ಪ್ರಮುಖ ಅನುಕ್ರಮಗಳನ್ನು ಈಗಾಗಲೇ ಸಂರಚಿಸಲಾಗಿದೆ.' } },
  { code: 'NUMBER_RANGES.BANK_IDENTIFIER_INVALID', category: 'NUMBER_RANGES',
    texts: { en: 'Sequence Generation Error: Bank identifier is missing or invalid.', kn: 'ಅನುಕ್ರಮ ಉತ್ಪಾದನೆ ದೋಷ: ಬ್ಯಾಂಕ್ ಗುರುತಿಸುವಿಕೆ ಕಾಣೆಯಾಗಿದೆ ಅಥವಾ ಅಮಾನ್ಯವಾಗಿದೆ.' } },
  { code: 'NUMBER_RANGES.TYPE_REQUIRED', category: 'NUMBER_RANGES',
    texts: { en: 'Sequence Generation Error: Sequence type is required.', kn: 'ಅನುಕ್ರಮ ಉತ್ಪಾದನೆ ದೋಷ: ಅನುಕ್ರಮ ಪ್ರಕಾರ ಅಗತ್ಯವಿದೆ.' } },
  { code: 'NUMBER_RANGES.NO_ACTIVE_SEQUENCE', category: 'NUMBER_RANGES',
    texts: { en: "No active sequence found for type '{type}' in {name}.", kn: "'{type}' ಪ್ರಕಾರಕ್ಕೆ {name} ನಲ್ಲಿ ಯಾವುದೇ ಸಕ್ರಿಯ ಅನುಕ್ರಮ ಕಂಡುಬಂದಿಲ್ಲ." } },
  { code: 'NUMBER_RANGES.EXHAUSTED', category: 'NUMBER_RANGES',
    texts: { en: "Sequence '{type}' has been exhausted.", kn: "ಅನುಕ್ರಮ '{type}' ಮುಗಿದಿದೆ." } },
  { code: 'NUMBER_RANGES.LIMIT_REACHED', category: 'NUMBER_RANGES',
    texts: { en: 'Limit reached for {type}. Please extend the range in settings.', kn: '{type} ಗೆ ಮಿತಿ ತಲುಪಿದೆ. ದಯವಿಟ್ಟು ಸೆಟ್ಟಿಂಗ್‌ಗಳಲ್ಲಿ ಶ್ರೇಣಿಯನ್ನು ವಿಸ್ತರಿಸಿ.' } },
  { code: 'NUMBER_RANGES.GENERATION_FAILED', category: 'NUMBER_RANGES',
    texts: { en: 'Technical Failure: Could not generate the next sequence number for {type}.', kn: 'ತಾಂತ್ರಿಕ ವಿಫಲತೆ: {type} ಗಾಗಿ ಮುಂದಿನ ಅನುಕ್ರಮ ಸಂಖ್ಯೆಯನ್ನು ರಚಿಸಲಾಗಲಿಲ್ಲ.' } },
  { code: 'NUMBER_RANGES.IDENTIFIER_REQUIRED', category: 'NUMBER_RANGES',
    texts: { en: 'Sequence identifier (ID or Type) is required.', kn: 'ಅನುಕ್ರಮ ಗುರುತಿಸುವಿಕೆ (ID ಅಥವಾ ಪ್ರಕಾರ) ಅಗತ್ಯವಿದೆ.' } },
  { code: 'NUMBER_RANGES.IDENTIFIER_NOT_FOUND', category: 'NUMBER_RANGES',
    texts: { en: "Sequence identifier '{idOrType}' was not found.", kn: "ಅನುಕ್ರಮ ಗುರುತಿಸುವಿಕೆ '{idOrType}' ಕಂಡುಬಂದಿಲ್ಲ." } },
  { code: 'NUMBER_RANGES.UNEXPECTED_ERROR', category: 'NUMBER_RANGES',
    texts: { en: 'An unexpected error occurred.', kn: 'ಅನಿರೀಕ್ಷಿತ ದೋಷ ಸಂಭವಿಸಿದೆ.' } },
  { code: 'NUMBER_RANGES.COUNTER_CANNOT_MOVE_BACKWARDS', category: 'NUMBER_RANGES',
    texts: { en: 'Audit Conflict: Counter cannot move backwards.', kn: 'ಆಡಿಟ್ ಸಂಘರ್ಷ: ಕೌಂಟರ್ ಹಿಂದಕ್ಕೆ ಚಲಿಸಲಾಗುವುದಿಲ್ಲ.' } },
  { code: 'NUMBER_RANGES.UPDATED', category: 'NUMBER_RANGES',
    texts: { en: 'Updated.', kn: 'ನವೀಕರಿಸಲಾಗಿದೆ.' } },
  { code: 'NUMBER_RANGES.STATUS_ACTIVATED', category: 'NUMBER_RANGES',
    texts: { en: "Sequence '{type}' is now Active.", kn: "ಅನುಕ್ರಮ '{type}' ಈಗ ಸಕ್ರಿಯವಾಗಿದೆ." } },
  { code: 'NUMBER_RANGES.STATUS_DEACTIVATED', category: 'NUMBER_RANGES',
    texts: { en: "Sequence '{type}' is now Inactive.", kn: "ಅನುಕ್ರಮ '{type}' ಈಗ ನಿಷ್ಕ್ರಿಯವಾಗಿದೆ." } },
  { code: 'NUMBER_RANGES.STATUS_UPDATE_FAILED', category: 'NUMBER_RANGES',
    texts: { en: 'An unexpected error occurred while updating the sequence status.', kn: 'ಅನುಕ್ರಮ ಸ್ಥಿತಿಯನ್ನು ನವೀಕರಿಸುವಾಗ ಅನಿರೀಕ್ಷಿತ ದೋಷ ಸಂಭವಿಸಿದೆ.' } },
  { code: 'NUMBER_RANGES.LIST_RETRIEVE_FAILED', category: 'NUMBER_RANGES',
    texts: { en: 'An unexpected error occurred while retrieving the number ranges.', kn: 'ಸಂಖ್ಯೆ ಶ್ರೇಣಿಗಳನ್ನು ಪಡೆಯುವಾಗ ಅನಿರೀಕ್ಷಿತ ದೋಷ ಸಂಭವಿಸಿದೆ.' } },

  { code: 'RECORD_LOCKS.LOCKED_BY_OTHER', category: 'RECORD_LOCKS',
    texts: { en: "The {subject} is currently locked by {lockedByName}. Please wait until it's unlocked.", kn: '{subject} ಪ್ರಸ್ತುತ {lockedByName} ರಿಂದ ಲಾಕ್ ಆಗಿದೆ. ಅನ್‌ಲಾಕ್ ಆಗುವವರೆಗೆ ಕಾಯಿರಿ.' } },
  { code: 'RECORD_LOCKS.LOCKED_BY_OTHER_NAMED', category: 'RECORD_LOCKS',
    texts: { en: "The {subject} is currently locked by {lockedByName}. Please wait until it's unlocked.", kn: '{subject} ಪ್ರಸ್ತುತ {lockedByName} ರಿಂದ ಲಾಕ್ ಆಗಿದೆ. ಅನ್‌ಲಾಕ್ ಆಗುವವರೆಗೆ ಕಾಯಿರಿ.' } },
  { code: 'RECORD_LOCKS.SELF_LOCKED', category: 'RECORD_LOCKS',
    texts: { en: 'You already have {subject} open for editing in another tab or window. Finish or cancel that one first.', kn: 'ಇನ್ನೊಂದು ಟ್ಯಾಬ್ ಅಥವಾ ವಿಂಡೋದಲ್ಲಿ {subject} ಸಂಪಾದನೆಗೆ ತೆರೆದಿದೆ. ಮೊದಲು ಅದನ್ನು ಮುಗಿಸಿ ಅಥವಾ ರದ್ದುಗೊಳಿಸಿ.' } },
  { code: 'RECORD_LOCKS.SELF_LOCKED_NAMED', category: 'RECORD_LOCKS',
    texts: { en: 'You already have {subject} open for editing in another tab or window. Finish or cancel that one first.', kn: 'ಇನ್ನೊಂದು ಟ್ಯಾಬ್ ಅಥವಾ ವಿಂಡೋದಲ್ಲಿ {subject} ಸಂಪಾದನೆಗೆ ತೆರೆದಿದೆ. ಮೊದಲು ಅದನ್ನು ಮುಗಿಸಿ ಅಥವಾ ರದ್ದುಗೊಳಿಸಿ.' } },
  { code: 'RECORD_LOCKS.NOT_FOUND', category: 'RECORD_LOCKS',
    texts: { en: 'This lock no longer exists — it may have already been released.', kn: 'ಈ ಲಾಕ್ ಇನ್ನು ಅಸ್ತಿತ್ವದಲ್ಲಿಲ್ಲ — ಇದನ್ನು ಈಗಾಗಲೇ ಬಿಡುಗಡೆ ಮಾಡಿರಬಹುದು.' } },
  { code: 'RECORD_LOCKS.OUT_OF_SCOPE', category: 'RECORD_LOCKS',
    texts: { en: 'This lock belongs to a different bank/branch — you can only force-unlock records within your own scope.', kn: 'ಈ ಲಾಕ್ ಬೇರೆ ಬ್ಯಾಂಕ್/ಶಾಖೆಗೆ ಸೇರಿದೆ — ನಿಮ್ಮ ಸ್ವಂತ ವ್ಯಾಪ್ತಿಯೊಳಗಿನ ದಾಖಲೆಗಳನ್ನು ಮಾತ್ರ ನೀವು ಬಲವಂತವಾಗಿ ಅನ್‌ಲಾಕ್ ಮಾಡಬಹುದು.' } },
  { code: 'RECORD_LOCKS.STILL_ACTIVE', category: 'RECORD_LOCKS',
    texts: { en: 'This record is still actively locked by {lockedByName} (locked within the last {ttlMinutes} minutes) — only a stale lock past the configured timeout can be force-unlocked.', kn: 'ಈ ದಾಖಲೆ ಇನ್ನೂ {lockedByName} ರಿಂದ ಸಕ್ರಿಯವಾಗಿ ಲಾಕ್ ಆಗಿದೆ (ಕಳೆದ {ttlMinutes} ನಿಮಿಷಗಳಲ್ಲಿ ಲಾಕ್ ಆಗಿದೆ) — ಸಂರಚಿತ ಸಮಯಮೀರಿದ ಹಳೆಯ ಲಾಕ್ ಅನ್ನು ಮಾತ್ರ ಬಲವಂತವಾಗಿ ಅನ್‌ಲಾಕ್ ಮಾಡಬಹುದು.' } },

  { code: 'LOAN_APPROVAL_LIMITS.APPROVER_NOT_FOUND', category: 'LOAN_APPROVAL_LIMITS',
    texts: { en: 'Designated approver not found.', kn: 'ಗೊತ್ತುಪಡಿಸಿದ ಅನುಮೋದಕ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'LOAN_APPROVAL_LIMITS.APPROVER_WRONG_BRANCH', category: 'LOAN_APPROVAL_LIMITS',
    texts: { en: 'The designated approver must belong to this branch.', kn: 'ಗೊತ್ತುಪಡಿಸಿದ ಅನುಮೋದಕ ಈ ಶಾಖೆಗೆ ಸೇರಿರಬೇಕು.' } },
  { code: 'LOAN_APPROVAL_LIMITS.NOT_FLAGGED_AS_APPROVER', category: 'LOAN_APPROVAL_LIMITS',
    texts: { en: '{firstName} {lastName} is not marked as a loan approver — enable "Loan Approver" on their profile first.', kn: '{firstName} {lastName} ಅವರನ್ನು ಸಾಲ ಅನುಮೋದಕ ಎಂದು ಗುರುತಿಸಲಾಗಿಲ್ಲ — ಮೊದಲು ಅವರ ಪ್ರೊಫೈಲ್‌ನಲ್ಲಿ "ಸಾಲ ಅನುಮೋದಕ" ಅನ್ನು ಸಕ್ರಿಯಗೊಳಿಸಿ.' } },
  { code: 'LOAN_APPROVAL_LIMITS.APPROVER_INACTIVE', category: 'LOAN_APPROVAL_LIMITS',
    texts: { en: '{firstName} {lastName} is currently inactive and cannot be designated as an approver.', kn: '{firstName} {lastName} ಪ್ರಸ್ತುತ ನಿಷ್ಕ್ರಿಯರಾಗಿದ್ದಾರೆ ಮತ್ತು ಅನುಮೋದಕರಾಗಿ ಗೊತ್ತುಪಡಿಸಲಾಗುವುದಿಲ್ಲ.' } },
  { code: 'LOAN_APPROVAL_LIMITS.ALREADY_CONFIGURED', category: 'LOAN_APPROVAL_LIMITS',
    texts: { en: 'This user already has an approval limit configured for this branch. Edit the existing entry instead.', kn: 'ಈ ಬಳಕೆದಾರರಿಗೆ ಈ ಶಾಖೆಗೆ ಈಗಾಗಲೇ ಅನುಮೋದನೆ ಮಿತಿ ಸಂರಚಿಸಲಾಗಿದೆ. ಬದಲಿಗೆ ಅಸ್ತಿತ್ವದಲ್ಲಿರುವ ನಮೂದನ್ನು ಸಂಪಾದಿಸಿ.' } },
  { code: 'LOAN_APPROVAL_LIMITS.NOT_FOUND', category: 'LOAN_APPROVAL_LIMITS',
    texts: { en: 'Approval limit entry not found.', kn: 'ಅನುಮೋದನೆ ಮಿತಿ ನಮೂದು ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'LOAN_APPROVAL_LIMITS.REMOVED', category: 'LOAN_APPROVAL_LIMITS',
    texts: { en: 'Approval limit entry removed.', kn: 'ಅನುಮೋದನೆ ಮಿತಿ ನಮೂದನ್ನು ತೆಗೆದುಹಾಕಲಾಗಿದೆ.' } },

  { code: 'FEATURE_ACCESS.NOT_CONTROLLABLE', category: 'FEATURE_ACCESS',
    texts: { en: "'{featureKey}' is not a platform-controllable feature.", kn: "'{featureKey}' ಪ್ಲಾಟ್‌ಫಾರ್ಮ್-ನಿಯಂತ್ರಿಸಬಹುದಾದ ವೈಶಿಷ್ಟ್ಯವಲ್ಲ." } },
  { code: 'FEATURE_ACCESS.ALREADY_EXCLUDED', category: 'FEATURE_ACCESS',
    texts: { en: 'This bank is already excluded from this feature.', kn: 'ಈ ಬ್ಯಾಂಕ್ ಈ ವೈಶಿಷ್ಟ್ಯದಿಂದ ಈಗಾಗಲೇ ಹೊರಗಿಡಲಾಗಿದೆ.' } },
  { code: 'FEATURE_ACCESS.BANK_NOT_FOUND', category: 'FEATURE_ACCESS',
    texts: { en: 'Bank not found.', kn: 'ಬ್ಯಾಂಕ್ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'FEATURE_ACCESS.EXCLUDED', category: 'FEATURE_ACCESS',
    texts: { en: '{name} excluded from this feature.', kn: '{name} ಈ ವೈಶಿಷ್ಟ್ಯದಿಂದ ಹೊರಗಿಡಲಾಗಿದೆ.' } },
  { code: 'FEATURE_ACCESS.EXCLUDE_FAILED', category: 'FEATURE_ACCESS',
    texts: { en: 'Failed to exclude bank from feature.', kn: 'ಬ್ಯಾಂಕ್ ಅನ್ನು ವೈಶಿಷ್ಟ್ಯದಿಂದ ಹೊರಗಿಡಲು ವಿಫಲವಾಗಿದೆ.' } },
  { code: 'FEATURE_ACCESS.INCLUDED', category: 'FEATURE_ACCESS',
    texts: { en: 'Bank re-included — this feature is available for them again.', kn: 'ಬ್ಯಾಂಕ್ ಅನ್ನು ಮರುಸೇರ್ಪಡೆಗೊಳಿಸಲಾಗಿದೆ — ಈ ವೈಶಿಷ್ಟ್ಯ ಅವರಿಗೆ ಮತ್ತೆ ಲಭ್ಯವಿದೆ.' } },
];

export async function seedSystemMessagesBatch8() {
  const repo = AppDataSource.getRepository(SystemMessageEntity);
  let created = 0;

  for (const m of MESSAGES) {
    const exists = await repo.findOne({ where: { code: m.code } });
    if (!exists) {
      const row = await repo
        .createQueryBuilder('m')
        .select('MAX(m.messageNumber)', 'max')
        .where('m.category = :category', { category: m.category })
        .getRawOne<{ max: number | null }>();
      await repo.save(repo.create({ ...m, messageNumber: (row?.max ?? 0) + 1, isSystem: false }));
      created++;
    }
  }

  console.log(
    `✅ System messages batch 8 seeded (${created} new, ${MESSAGES.length - created} already present)`,
  );
}
