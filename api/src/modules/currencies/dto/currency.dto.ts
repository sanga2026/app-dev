import {
  IsString,
  Length,
  IsOptional,
  IsBoolean,
  IsInt,
  IsObject,
  IsNotEmpty,
  Min,
  Max,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateCurrencyDto {
  @ApiProperty({ example: 'INR', description: 'ISO 4217 3-char currency code' })
  @IsString()
  @Length(3, 3, { message: 'Currency code must be exactly 3 letters (e.g. INR, USD).' })
  code: string;

  // Map of platform-language code -> display name, e.g. { en: 'Indian
  // Rupee' }. Must carry at least the platform's default language's key —
  // enforced in CurrenciesService, not here, since the set of valid codes
  // is itself platform-managed data, not something a static decorator can
  // validate against.
  @ApiProperty({ example: { en: 'Indian Rupee' } })
  @IsObject()
  @IsNotEmpty({ message: 'At least one language name is required.' })
  labels: Record<string, string>;

  @ApiProperty({ example: '₹' })
  @IsString()
  @Length(1, 10, { message: 'Symbol must be between 1 and 10 characters.' })
  symbol: string;

  @ApiPropertyOptional({ example: 2 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(6)
  decimalPlaces?: number;
}

export class UpdateCurrencyDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  labels?: Record<string, string>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 10, { message: 'Symbol must be between 1 and 10 characters.' })
  symbol?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(6)
  decimalPlaces?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
