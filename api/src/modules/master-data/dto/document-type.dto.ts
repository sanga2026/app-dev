import {
  IsString,
  IsNotEmpty,
  MaxLength,
  IsOptional,
  IsBoolean,
  IsEnum,
  Matches,
} from 'class-validator';
import { PartialType } from '@nestjs/swagger';
import { DocumentCategory } from '../entities/document-type.entity';

// ==========================================
// 1. CREATE DTO
// ==========================================
export class CreateDocumentTypeDto {
  @IsString()
  @IsNotEmpty({ message: 'Document ID code is required (e.g., PAN, AADHAAR).' })
  @Matches(/^[A-Z_]+$/, {
    message: 'ID must contain only uppercase letters and underscores.',
  })
  @MaxLength(20)
  id: string;

  @IsString()
  @IsNotEmpty({ message: 'Document display name is required.' })
  @MaxLength(100)
  name: string;

  @IsOptional()
  @IsEnum(DocumentCategory)
  category?: DocumentCategory;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsBoolean()
  isMandatory?: boolean;

  // Made mandatory based on your controller logic
  @IsString()
  @IsNotEmpty({
    message:
      'A Regex validation pattern is required to enforce data integrity.',
  })
  @MaxLength(255)
  validationRegex: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  placeholder?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  country?: string;
}

// ==========================================
// 2. UPDATE DTO
// ==========================================
/**
 * PartialType clones every field on CreateDocumentTypeDto and makes it
 * optional — deliberately NOT OmitType(['id']). Under this app's global
 * ValidationPipe({forbidNonWhitelisted: true}), omitting a field from the
 * DTO doesn't just make it "not checkable" — it makes the whole request get
 * REJECTED the instant that field is present at all (e.g. a form resending
 * its full loaded object, id included), before it ever reaches
 * DocumentTypeService.update()'s own immutability check. See
 * UpdateCustomerDto/UpdateBranchDto/UpdateBankProductDto for the identical
 * fix already applied elsewhere this session.
 */
export class UpdateDocumentTypeDto extends PartialType(CreateDocumentTypeDto) {}

// ==========================================
// 3. STATUS TOGGLE DTO
// ==========================================
export class UpdateDocumentStatusDto {
  @IsBoolean({ message: 'isActive must be a boolean value.' })
  @IsNotEmpty()
  isActive: boolean;
}
