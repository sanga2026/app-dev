import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsEmail,
  IsDateString,
  IsEnum,
  IsUUID,
  MaxLength,
  IsObject,
  Matches,
  IsArray,
  IsBoolean,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { FatcaCrsStatus } from '../entities/customer.entity';
import {
  IsBankName,
  IsBankPan,
  IsBankPostalCode,
  IsPastDate,
} from '../../../common/decorators/is-bank-validated.decorator';
import { AttachmentDto } from '../../../common/uploads/attachment.dto';

export class CreateCustomerDto {
  // 🛡️ The Controller will inject BankId & BranchId, but we allow them here
  // so PlatformOwners can explicitly pass them in the body if needed.
  @IsOptional() @IsUUID('4', { message: 'Bank ID must be a valid UUID v4' }) bankId?: string;
  @IsOptional() @IsUUID('4', { message: 'Branch ID must be a valid UUID v4' }) branchId?: string;

  // --- Identity ---
  // 🚀 FIXED: Renamed to perfectly match the frontend payload and the DB Entity
  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  governmentIdType: string;

  // 🚀 FIXED: Renamed to perfectly match the frontend payload and the DB Entity
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  governmentId: string;

  // --- Personal Info ---
  @IsString()
  @IsNotEmpty()
  @MaxLength(10)
  title: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  @IsBankName('first')
  firstName: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  @IsBankName('middle')
  middleName?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  @IsBankName('last')
  lastName: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  guardianName?: string;

  @IsDateString()
  @IsPastDate({ message: 'Date of Birth cannot be in the future.' })
  dateOfBirth: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  gender: string;

  // Platform-managed reference list (Reference Data > CUSTOMER_CATEGORY).
  @IsString()
  @MaxLength(50)
  customerCategory: string;

  @IsOptional()
  @IsBoolean()
  isNRI?: boolean;

  // Auto-open-on-KYC-approval preferences — see CustomerEntity's own doc
  // comment. Both default true (checked) unless explicitly set false.
  @IsOptional()
  @IsBoolean()
  autoCreateSavingsAccount?: boolean;

  @IsOptional()
  @IsBoolean()
  autoCreateShareAccount?: boolean;

  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  maritalStatus: string;

  @IsOptional()
  @IsDateString()
  marriageDate?: string;

  // Platform-managed reference list (Reference Data > OCCUPATION).
  @IsOptional()
  @IsString()
  @MaxLength(50)
  occupation?: string;

  // --- Contact Info ---
  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  @Matches(/^\+?[1-9]\d{1,14}$/, {
    message: 'Phone number must be a valid E.164 format',
  })
  phoneNumber: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  alternatePhoneNumber?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(150)
  email?: string;

  // --- Address ---
  @IsString() @IsNotEmpty() @MaxLength(255) addressLine1: string;
  @IsOptional() @IsString() @MaxLength(255) addressLine2?: string;
  @IsString() @IsNotEmpty() @MaxLength(100) city: string;
  @IsString() @IsNotEmpty() @MaxLength(100) state: string;
  @IsString() @IsNotEmpty() @MaxLength(100) country: string;
  @IsOptional() @IsString() @MaxLength(100) village?: string;
  @IsOptional() @IsString() @MaxLength(100) taluk?: string;
  // Same exact-6-digit rule as Bank/Branch postal codes — the column is
  // varchar(20) (wide enough for non-Indian postal formats later), but a PIN
  // code today must be a valid Indian 6-digit PIN.
  @IsNotEmpty({ message: 'PIN / Postal Code is mandatory.' })
  @IsBankPostalCode()
  pinCode: string;

  // Pre-generated customer number from the bank's number range sequence
  @IsOptional() @IsString() @MaxLength(50) customerNumber?: string;

  // Lengths must mirror CustomerEntity.cKycNumber/eKycNumber/gstin's varchar(50) —
  // were previously unbounded @IsString(), which let an over-length value pass
  // DTO validation and then fail at the database with a truncation error.
  @IsOptional() @IsString() @MaxLength(50) cKycNumber?: string;
  @IsOptional() @IsString() @MaxLength(50) eKycNumber?: string;
  @IsOptional() @IsString() @MaxLength(50) gstin?: string;

  // Distinct from governmentId — PAN is checked independently of whichever
  // document (Aadhaar/Voter ID/Passport) was used for primary identity KYC.
  @IsOptional()
  @IsBankPan()
  panNumber?: string;

  @IsOptional()
  @IsEnum(FatcaCrsStatus)
  fatcaCrsStatus?: FatcaCrsStatus;

  // --- Custom Fields ---
  // Bank-defined extensibility bag (occupation, caste, risk category, etc).
  // Shape is not fixed here — CustomFieldsService.validateSubmittedValues()
  // checks it server-side against the bank's own registered field definitions.
  @IsOptional()
  @IsObject()
  metadata?: Record<string, any>;

  // The member's name in the society's own script, keyed by language:
  // { "kn": { "firstName": "ವೆಂಕಟೇಶ್", ... } }. The Latin columns above are
  // NOT replaced — see CustomerEntity.localizedNames for why both are kept.
  // Shape is checked server-side by sanitizeLocalizedNames(), which enforces a
  // closed set of languages and fields so this cannot become a free bucket.
  @IsOptional()
  @IsObject()
  localizedNames?: Record<string, Record<string, string>>;

  // --- KYC Proof Documents ---
  // Optional — the same way ticket attachments are: uploaded independently via
  // POST /uploads/customers, then the resulting {url,filename,...} objects are
  // included here so whoever verifies/rejects KYC can review them.
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AttachmentDto)
  documents?: AttachmentDto[];
}
