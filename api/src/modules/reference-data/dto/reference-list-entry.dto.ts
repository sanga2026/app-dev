import {
  IsString,
  IsNotEmpty,
  MaxLength,
  IsOptional,
  IsBoolean,
  IsEnum,
  IsInt,
  IsObject,
  Matches,
} from 'class-validator';
import { PartialType } from '@nestjs/swagger';
import { ReferenceListKey } from '../entities/reference-list-entry.entity';

export class CreateReferenceListEntryDto {
  @IsEnum(ReferenceListKey)
  listKey: ReferenceListKey;

  @IsString()
  @IsNotEmpty({ message: 'Value is required.' })
  @Matches(/^[A-Z][A-Z0-9_]*$/, {
    message:
      'Value must be uppercase letters, numbers, and underscores only, starting with a letter (e.g. TECHNICAL_ISSUE).',
  })
  @MaxLength(50)
  value: string;

  // Map of platform-language code -> label, e.g. { en: 'Technical Issue', kn:
  // 'ತಾಂತ್ರಿಕ ಸಮಸ್ಯೆ' }. Must carry at least the platform's default language's
  // key — enforced in ReferenceListService, not here, since the set of valid
  // codes is itself platform-managed data, not something a static decorator
  // can validate against.
  @IsObject()
  @IsNotEmpty({ message: 'At least one language label is required.' })
  labels: Record<string, string>;

  @IsOptional()
  @IsInt()
  displayOrder?: number;
}

// value and listKey are immutable once created — see the entity's doc
// comment on why renaming the stored value would orphan existing rows.
// PartialType only (not OmitType) — under this app's global
// ValidationPipe({forbidNonWhitelisted: true}), omitting a field from the
// DTO doesn't just make it "not checkable", it makes the whole request get
// REJECTED the instant that field is present at all, before it ever reaches
// ReferenceListService.update()'s own lockedFields check (the real
// enforcement point — see its doc comment). Matches the identical fix
// already applied to every other Update*Dto this session.
export class UpdateReferenceListEntryDto extends PartialType(
  CreateReferenceListEntryDto,
) {}

export class UpdateReferenceListEntryStatusDto {
  @IsBoolean({ message: 'isActive must be a boolean value.' })
  @IsNotEmpty()
  isActive: boolean;
}
