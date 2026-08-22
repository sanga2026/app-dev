import {
  IsString,
  IsNotEmpty,
  MaxLength,
  IsOptional,
  IsBoolean,
  IsObject,
  Matches,
} from 'class-validator';
import { PartialType } from '@nestjs/swagger';

export class CreateSystemMessageDto {
  @IsString()
  @IsNotEmpty({ message: 'Code is required.' })
  @Matches(/^[A-Z][A-Z0-9_.]*$/, {
    message:
      'Code must be uppercase letters, numbers, underscores and dots only, starting with a letter (e.g. SUPPORT_ACCESS.DUPLICATE_PENDING).',
  })
  @MaxLength(100)
  code: string;

  @IsString()
  @IsNotEmpty({ message: 'Category is required.' })
  @MaxLength(50)
  category: string;

  // Map of platform-language code -> text, e.g. { en: '...', kn: '...' }.
  // Must carry at least the platform's default language's key — enforced in
  // SystemMessageService, not here (the set of valid codes is itself
  // platform-managed data).
  @IsObject()
  @IsNotEmpty({ message: 'At least one language text is required.' })
  texts: Record<string, string>;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;
}

// code is immutable once created — see the entity's doc comment on why
// renaming it would silently break every throw site still using the old
// code. PartialType only (not OmitType) — under this app's global
// ValidationPipe({forbidNonWhitelisted: true}), omitting a field from the
// DTO doesn't just make it "not checkable", it makes the whole request get
// REJECTED the instant that field is present at all, before it ever reaches
// SystemMessageService.update()'s own immutability check (the real
// enforcement point). Matches the identical pattern already used by
// UpdateReferenceListEntryDto.
export class UpdateSystemMessageDto extends PartialType(CreateSystemMessageDto) {}

export class UpdateSystemMessageStatusDto {
  @IsBoolean({ message: 'isActive must be a boolean value.' })
  @IsNotEmpty()
  isActive: boolean;
}
