import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsArray,
  ValidateNested,
  Matches,
  MaxLength,
  Min,
  ValidateIf,
  ArrayMinSize,
  ArrayMaxSize,
  Max,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  CustomFieldEntityType,
  CustomFieldDataType,
} from '../entities/custom-field-definition.entity';
import { CustomFieldOptionDto } from './custom-field-option.dto';

// Machine key: lowercase/uppercase letters, numbers, underscore — safe to use as a JSON key
const FIELD_KEY_REGEX = /^[a-zA-Z][a-zA-Z0-9_]{1,49}$/;

export class CreateCustomFieldDefinitionDto {
  @IsEnum(CustomFieldEntityType)
  entityType: CustomFieldEntityType;

  @IsString()
  @IsNotEmpty()
  @Matches(FIELD_KEY_REGEX, {
    message:
      'fieldKey must start with a letter and contain only letters, numbers, or underscores.',
  })
  fieldKey: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  label: string;

  @IsEnum(CustomFieldDataType)
  dataType: CustomFieldDataType;

  @IsOptional()
  @IsBoolean()
  isRequired?: boolean;

  // Required (and non-empty) only when dataType === SELECT
  @ValidateIf(
    (o) =>
      o.dataType === CustomFieldDataType.SELECT ||
      o.dataType === CustomFieldDataType.MULTI_SELECT,
  )
  @IsArray({ message: 'Dropdown fields need a list of choices (1 to 100).' })
  @ArrayMinSize(1, { message: 'Dropdown fields need a list of choices (1 to 100).' })
  @ArrayMaxSize(100, { message: 'Dropdown fields need a list of choices (1 to 100).' })
  @ValidateNested({ each: true })
  @Type(() => CustomFieldOptionDto)
  options?: CustomFieldOptionDto[];

  @ValidateIf(
    (o) =>
      o.dataType === CustomFieldDataType.TEXT &&
      o.validationRegex !== undefined,
  )
  @IsString()
  @MaxLength(255)
  validationRegex?: string;

  @ValidateIf(
    (o) =>
      o.dataType === CustomFieldDataType.NUMBER && o.minValue !== undefined,
  )
  @IsNumber()
  minValue?: number;

  @ValidateIf(
    (o) =>
      o.dataType === CustomFieldDataType.NUMBER && o.maxValue !== undefined,
  )
  @IsNumber()
  maxValue?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(9999)
  displayOrder?: number;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  helpText?: string | null;
}
