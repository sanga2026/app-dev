import { AppDataSource } from '../../config/data-source';
import {
  ReferenceListEntryEntity,
  ReferenceListKey,
} from '../../modules/reference-data/entities/reference-list-entry.entity';

// Lifts the values every one of these columns already held as a fixed enum
// (see the 2026-08 dropdown audit) into the platform-managed reference-list
// table, unchanged — a pure "day one" snapshot so existing data keeps
// resolving exactly as before. Going forward, a Platform Owner manages these
// via Reference Data, no code change needed to add/rename/deactivate one.
// `labels` is keyed by platform-language code (see PlatformLanguageEntity) —
// adding a 4th language later never needs a seed change, only a new label
// on each entry via the admin UI.
const ENTRIES: {
  listKey: ReferenceListKey;
  value: string;
  labels: Record<string, string>;
  displayOrder: number;
  isProtected?: boolean;
}[] = [
  // --- TICKET_CATEGORY ---
  { listKey: ReferenceListKey.TICKET_CATEGORY, value: 'TECHNICAL_ISSUE', labels: { en: 'Technical Issue', kn: 'ತಾಂತ್ರಿಕ ಸಮಸ್ಯೆ' }, displayOrder: 1 },
  { listKey: ReferenceListKey.TICKET_CATEGORY, value: 'ACCOUNT_ACCESS', labels: { en: 'Account Access', kn: 'ಖಾತೆ ಪ್ರವೇಶ' }, displayOrder: 2 },
  { listKey: ReferenceListKey.TICKET_CATEGORY, value: 'DATA_CORRECTION', labels: { en: 'Data Correction', kn: 'ದತ್ತಾಂಶ ತಿದ್ದುಪಡಿ' }, displayOrder: 3 },
  { listKey: ReferenceListKey.TICKET_CATEGORY, value: 'BILLING', labels: { en: 'Billing', kn: 'ಬಿಲ್ಲಿಂಗ್' }, displayOrder: 4 },
  { listKey: ReferenceListKey.TICKET_CATEGORY, value: 'COMPLIANCE', labels: { en: 'Compliance', kn: 'ಅನುಸರಣೆ' }, displayOrder: 5 },
  { listKey: ReferenceListKey.TICKET_CATEGORY, value: 'FEATURE_REQUEST', labels: { en: 'Feature Request', kn: 'ವೈಶಿಷ್ಟ್ಯ ವಿನಂತಿ' }, displayOrder: 6 },
  { listKey: ReferenceListKey.TICKET_CATEGORY, value: 'OTHER', labels: { en: 'Other', kn: 'ಇತರೆ' }, displayOrder: 7, isProtected: true },

  // --- BANK_CATEGORY ---
  { listKey: ReferenceListKey.BANK_CATEGORY, value: 'PUBLIC_SECTOR', labels: { en: 'Public Sector', kn: 'ಸಾರ್ವಜನಿಕ ವಲಯ' }, displayOrder: 1 },
  { listKey: ReferenceListKey.BANK_CATEGORY, value: 'PRIVATE_SECTOR', labels: { en: 'Private Sector', kn: 'ಖಾಸಗಿ ವಲಯ' }, displayOrder: 2 },
  { listKey: ReferenceListKey.BANK_CATEGORY, value: 'COOPERATIVE', labels: { en: 'Cooperative', kn: 'ಸಹಕಾರಿ' }, displayOrder: 3 },
  { listKey: ReferenceListKey.BANK_CATEGORY, value: 'REGIONAL_RURAL', labels: { en: 'Regional Rural', kn: 'ಪ್ರಾದೇಶಿಕ ಗ್ರಾಮೀಣ' }, displayOrder: 4 },
  { listKey: ReferenceListKey.BANK_CATEGORY, value: 'SMALL_FINANCE', labels: { en: 'Small Finance', kn: 'ಸಣ್ಣ ಹಣಕಾಸು' }, displayOrder: 5 },
  { listKey: ReferenceListKey.BANK_CATEGORY, value: 'PAYMENTS_BANK', labels: { en: 'Payments Bank', kn: 'ಪಾವತಿ ಬ್ಯಾಂಕ್' }, displayOrder: 6 },

  // --- CUSTOMER_CATEGORY ---
  { listKey: ReferenceListKey.CUSTOMER_CATEGORY, value: 'PUBLIC', labels: { en: 'Public', kn: 'ಸಾರ್ವಜನಿಕ' }, displayOrder: 1, isProtected: true },
  { listKey: ReferenceListKey.CUSTOMER_CATEGORY, value: 'STAFF', labels: { en: 'Staff', kn: 'ಸಿಬ್ಬಂದಿ' }, displayOrder: 2 },
  { listKey: ReferenceListKey.CUSTOMER_CATEGORY, value: 'SENIOR_CITIZEN', labels: { en: 'Senior Citizen', kn: 'ಹಿರಿಯ ನಾಗರಿಕ' }, displayOrder: 3 },
  { listKey: ReferenceListKey.CUSTOMER_CATEGORY, value: 'CORPORATE', labels: { en: 'Corporate', kn: 'ಕಾರ್ಪೊರೇಟ್' }, displayOrder: 4 },

  // --- GENDER ---
  { listKey: ReferenceListKey.GENDER, value: 'MALE', labels: { en: 'Male', kn: 'ಪುರುಷ' }, displayOrder: 1 },
  { listKey: ReferenceListKey.GENDER, value: 'FEMALE', labels: { en: 'Female', kn: 'ಮಹಿಳೆ' }, displayOrder: 2 },
  { listKey: ReferenceListKey.GENDER, value: 'OTHER', labels: { en: 'Other', kn: 'ಇತರೆ' }, displayOrder: 3, isProtected: true },

  // --- MARITAL_STATUS ---
  { listKey: ReferenceListKey.MARITAL_STATUS, value: 'SINGLE', labels: { en: 'Single', kn: 'ಅವಿವಾಹಿತ' }, displayOrder: 1 },
  { listKey: ReferenceListKey.MARITAL_STATUS, value: 'MARRIED', labels: { en: 'Married', kn: 'ವಿವಾಹಿತ' }, displayOrder: 2 },
  { listKey: ReferenceListKey.MARITAL_STATUS, value: 'DIVORCED', labels: { en: 'Divorced', kn: 'ವಿಚ್ಛೇದಿತ' }, displayOrder: 3 },
  { listKey: ReferenceListKey.MARITAL_STATUS, value: 'WIDOWED', labels: { en: 'Widowed', kn: 'ವಿಧವೆ/ವಿಧುರ' }, displayOrder: 4 },

  // --- OCCUPATION --- standard KYC occupation categories (RBI-style banking
  // onboarding forms) — a universal attribute, not a per-bank custom field.
  { listKey: ReferenceListKey.OCCUPATION, value: 'SALARIED', labels: { en: 'Salaried', kn: 'ಸಂಬಳ ಪಡೆಯುವ' }, displayOrder: 1 },
  { listKey: ReferenceListKey.OCCUPATION, value: 'SELF_EMPLOYED', labels: { en: 'Self-Employed', kn: 'ಸ್ವಯಂ ಉದ್ಯೋಗಿ' }, displayOrder: 2 },
  { listKey: ReferenceListKey.OCCUPATION, value: 'BUSINESS_OWNER', labels: { en: 'Business Owner', kn: 'ವ್ಯಾಪಾರ ಮಾಲೀಕ' }, displayOrder: 3 },
  { listKey: ReferenceListKey.OCCUPATION, value: 'PROFESSIONAL', labels: { en: 'Professional (Doctor, CA, Lawyer, etc.)', kn: 'ವೃತ್ತಿಪರ (ವೈದ್ಯ, ಸಿಎ, ವಕೀಲ, ಇತ್ಯಾದಿ)' }, displayOrder: 4 },
  { listKey: ReferenceListKey.OCCUPATION, value: 'FARMER', labels: { en: 'Farmer', kn: 'ರೈತ' }, displayOrder: 5 },
  { listKey: ReferenceListKey.OCCUPATION, value: 'STUDENT', labels: { en: 'Student', kn: 'ವಿದ್ಯಾರ್ಥಿ' }, displayOrder: 6 },
  { listKey: ReferenceListKey.OCCUPATION, value: 'HOMEMAKER', labels: { en: 'Homemaker', kn: 'ಗೃಹಿಣಿ' }, displayOrder: 7 },
  { listKey: ReferenceListKey.OCCUPATION, value: 'RETIRED', labels: { en: 'Retired', kn: 'ನಿವೃತ್ತ' }, displayOrder: 8 },
  { listKey: ReferenceListKey.OCCUPATION, value: 'UNEMPLOYED', labels: { en: 'Unemployed', kn: 'ನಿರುದ್ಯೋಗಿ' }, displayOrder: 9 },
  { listKey: ReferenceListKey.OCCUPATION, value: 'OTHER', labels: { en: 'Other', kn: 'ಇತರೆ' }, displayOrder: 10, isProtected: true },

  // --- BRANCH_TYPE ---
  { listKey: ReferenceListKey.BRANCH_TYPE, value: 'HEAD_OFFICE', labels: { en: 'Head Office', kn: 'ಮುಖ್ಯ ಕಚೇರಿ' }, displayOrder: 1 },
  { listKey: ReferenceListKey.BRANCH_TYPE, value: 'ZONAL_OFFICE', labels: { en: 'Zonal Office', kn: 'ವಲಯ ಕಚೇರಿ' }, displayOrder: 2 },
  { listKey: ReferenceListKey.BRANCH_TYPE, value: 'REGIONAL_OFFICE', labels: { en: 'Regional Office', kn: 'ಪ್ರಾದೇಶಿಕ ಕಚೇರಿ' }, displayOrder: 3 },
  { listKey: ReferenceListKey.BRANCH_TYPE, value: 'RETAIL_BRANCH', labels: { en: 'Retail Branch', kn: 'ರಿಟೇಲ್ ಶಾಖೆ' }, displayOrder: 4, isProtected: true },
  { listKey: ReferenceListKey.BRANCH_TYPE, value: 'CORPORATE_BRANCH', labels: { en: 'Corporate Branch', kn: 'ಕಾರ್ಪೊರೇಟ್ ಶಾಖೆ' }, displayOrder: 5 },
  { listKey: ReferenceListKey.BRANCH_TYPE, value: 'SERVICE_CENTER', labels: { en: 'Service Center', kn: 'ಸೇವಾ ಕೇಂದ್ರ' }, displayOrder: 6 },
];

export async function seedReferenceLists() {
  const repo = AppDataSource.getRepository(ReferenceListEntryEntity);
  let created = 0;

  for (const entry of ENTRIES) {
    const exists = await repo.findOne({
      where: { listKey: entry.listKey, value: entry.value },
    });
    if (!exists) {
      await repo.save(repo.create(entry));
      created++;
    }
  }

  console.log(
    `✅ Reference list entries seeded (${created} new, ${ENTRIES.length - created} already present)`,
  );
}
