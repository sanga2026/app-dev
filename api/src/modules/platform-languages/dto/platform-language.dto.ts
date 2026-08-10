import {
  IsString,
  IsNotEmpty,
  MaxLength,
  IsOptional,
  IsBoolean,
  IsInt,
  Matches,
} from 'class-validator';
import { PartialType, OmitType } from '@nestjs/swagger';

export class CreatePlatformLanguageDto {
  @IsString()
  @IsNotEmpty({ message: 'Language code is required.' })
  @Matches(/^[a-z]{2}(-[A-Z]{2})?$/, {
    message: "Code must be a lowercase ISO 639-1 code, e.g. 'en' or 'kn' (optionally region-tagged like 'en-US').",
  })
  @MaxLength(10)
  code: string;

  @IsString()
  @IsNotEmpty({ message: 'A display name is required.' })
  @MaxLength(100)
  name: string;

  @IsString()
  @IsNotEmpty({ message: "The language's own native name is required." })
  @MaxLength(100)
  nativeName: string;

  @IsOptional()
  @IsInt()
  displayOrder?: number;
}

// code is immutable once created — every reference-data entry's `labels`
// map is keyed by it, so renaming it would orphan every existing label.
export class UpdatePlatformLanguageDto extends PartialType(
  OmitType(CreatePlatformLanguageDto, ['code'] as const),
) {}

export class UpdatePlatformLanguageStatusDto {
  @IsBoolean({ message: 'isActive must be a boolean value.' })
  @IsNotEmpty()
  isActive: boolean;
}
