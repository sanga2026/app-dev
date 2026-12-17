// src/modules/banks/dto/create-bank.dto.ts

import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsBoolean,
  IsEnum,
  IsDateString,
  Length,
  MaxLength,
  MinLength,
  IsUrl,
  Matches, // 🚀 Added Matches for E.164 phone validation
  IsObject,
} from 'class-validator';

// 🚀 Removed IsBankMobile from imports since we are switching to global E.164 regex
import {
  IsBankIfscPrefix,
  IsBankTaxId,
  IsBankEmail,
  IsBankPostalCode,
  IsBankRegistrationNumber,
  IsBankSwiftCode,
  IsBankRbiLicense,
  IsBankPan,
} from '../../../common/decorators/is-bank-validated.decorator';

export class CreateBankDto {
  // --- 1. CORE IDENTITY & BRANDING ---
  // Length must mirror BankEntity.name's varchar(255) — legal names for
  // cooperative/regional institutions (e.g. "The XYZ State Cooperative
  // Urban Bank Employees' Credit and Thrift Co-operative Society Ltd.")
  // can genuinely run long, so this is deliberately generous.
  @IsNotEmpty({ message: 'Bank name is mandatory.' })
  @IsString()
  @MinLength(3, { message: 'Bank name must be at least 3 characters long.' })
  @MaxLength(255, { message: 'Bank name cannot exceed 255 characters.' })
  name: string;

  @IsOptional()
  @IsUrl({}, { message: 'If provided, website must be a valid URL.' })
  @MaxLength(255)
  website?: string;

  // RBI regulatory classification — platform-managed reference list
  // (Reference Data > BANK_CATEGORY), not a fixed enum. Not required for
  // backwards compatibility with pre-existing rows, but every new bank
  // should declare one.
  @IsOptional()
  @IsString()
  @MaxLength(50)
  bankCategory?: string;

  // --- 2. REGULATORY & COMPLIANCE ---
  // IFSC Prefix, CIN, and GSTIN are all optional: many cooperative banks and
  // credit societies aren't NEFT/RTGS participants (no IFSC), aren't
  // registered under the Companies Act (no CIN — cooperatives register
  // under state/multi-state Cooperative Societies Acts instead, which use
  // different identifier formats entirely), and/or fall below the GST
  // registration threshold (no GSTIN). Format is still enforced whenever a
  // value IS provided.
  @IsOptional()
  @IsBankIfscPrefix()
  ifscPrefix?: string;

  @IsOptional()
  @IsBankRegistrationNumber()
  registrationNumber?: string;

  @IsOptional()
  @IsBankTaxId()
  taxIdentifier?: string;

  // The RBI banking license and CIN are two separate registrations — a bank
  // can have one without the other (a cooperative may hold only a state
  // Registrar of Cooperative Societies license, with no RBI license at all).
  @IsOptional()
  @IsBankRbiLicense()
  rbiLicenseNumber?: string;

  // Only meaningful for banks that do cross-border wire transfers —
  // most cooperative/regional banks won't have one.
  @IsOptional()
  @IsBankSwiftCode()
  swiftCode?: string;

  // The institution's own PAN — independent of CIN/GSTIN, see entity comment.
  @IsOptional()
  @IsBankPan()
  panNumber?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  // Institution's founding/incorporation date — informational, used on the
  // regulatory profile only, never in any date-math (deploy checklist,
  // billing, etc. are all independent of this field).
  @IsOptional()
  @IsDateString(
    {},
    { message: 'establishedDate must be a valid date (YYYY-MM-DD).' },
  )
  establishedDate?: string;

  // --- 3. HQ CONTACT & ADDRESS ---
  // Length must mirror BankEntity.hqEmail's varchar(100) — was previously
  // out of sync at 150, which let a 101-150 char email pass DTO validation
  // and then fail at the database with an opaque truncation error.
  @IsOptional()
  @IsBankEmail({
    message: 'If provided, the HQ Email must be a valid email address.',
  })
  @MaxLength(100, { message: 'HQ Email cannot exceed 100 characters.' })
  hqEmail?: string;

  // 🚀 FIXED: Switched to Matches to support the "+91" country code merge from the UI
  @IsNotEmpty({ message: 'HQ Phone number is mandatory.' })
  @IsString()
  @MaxLength(20, { message: 'HQ Phone cannot exceed 20 characters.' })
  @Matches(/^\+?[1-9]\d{1,14}$/, {
    message: 'HQ Phone must be a valid E.164 format (e.g., +919876543210)',
  })
  hqPhone: string;

  @IsNotEmpty({
    message:
      'Address Line 1 is a mandatory field. Please provide the HQ street address.',
  })
  @IsString()
  @MaxLength(255, { message: 'Address Line 1 cannot exceed 255 characters.' })
  addressLine1: string;

  @IsOptional()
  @IsString()
  @MaxLength(255, { message: 'Address Line 2 cannot exceed 255 characters.' })
  addressLine2?: string;

  @IsNotEmpty({ message: 'City is a mandatory field.' })
  @IsString()
  @MaxLength(100, { message: 'City cannot exceed 100 characters.' })
  city: string;

  // 🚀 FIXED: Added village to whitelist so NestJS accepts the new UI payload
  @IsOptional()
  @IsString()
  @MaxLength(100, { message: 'Village cannot exceed 100 characters.' })
  village?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100, { message: 'Taluk cannot exceed 100 characters.' })
  taluk?: string;

  @IsNotEmpty({ message: 'State is a mandatory field.' })
  @IsString()
  @MaxLength(100, { message: 'State cannot exceed 100 characters.' })
  state: string;

  @IsNotEmpty({ message: 'Postal Code (PIN) is mandatory.' })
  @IsBankPostalCode()
  postalCode: string;

  @IsOptional()
  @IsString()
  @MaxLength(50, { message: 'Country cannot exceed 50 characters.' })
  country?: string;

  // --- 4. SAAS CONFIGURATION ---
  // Set once at onboarding and treated as immutable thereafter (see
  // BanksService.update()'s immutableFields) — changing a bank's reporting
  // currency or EOD-batch timezone after transactions exist would corrupt
  // consolidated reporting.
  @IsOptional()
  @IsString()
  @Length(3, 3, {
    message: 'baseCurrency must be a 3-letter ISO 4217 code (e.g. INR).',
  })
  baseCurrency?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50, { message: 'Timezone cannot exceed 50 characters.' })
  timezone?: string;

  // The bank's own name/address in the onboarding clerk's script, keyed by
  // language: { "kn": { "name": "...", "addressLine1": "...", ... } }. The
  // Latin columns above are NOT replaced — see BankEntity.localizedNames.
  // Shape is checked server-side by sanitizeLocalizedNames() against
  // BANK_LOCALIZABLE_NAME_FIELDS, a closed field list, so this cannot become
  // a free bucket the way the metadata/settings fields below deliberately
  // are NOT allowed to be.
  @IsOptional()
  @IsObject()
  localizedNames?: Record<string, Record<string, string>>;

  // NOTE: no `metadata`/`settings` catch-all JSON fields here on purpose.
  // BankEntity used to carry both as untyped JSONB "for future
  // extensibility", but nothing ever read a specific key out of either —
  // and because the global ValidationPipe runs with
  // `forbidNonWhitelisted: true` (see main.ts), any client that tries to
  // slip one in now gets a clear 400 instead of it being silently merged
  // into the bank row. Deploy status and subscription plan — the only two
  // things that ever actually lived in `settings` — are now their own
  // typed, individually-permission-gated fields/entities instead
  // (BankEntity.deploymentStatus, BankSubscriptionEntity).
}
