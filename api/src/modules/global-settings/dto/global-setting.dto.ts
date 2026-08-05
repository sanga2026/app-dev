// src/modules/global-settings/dto/global-setting.dto.ts

import { IsString, IsNotEmpty, IsEnum, IsOptional, ValidateIf } from 'class-validator';

export enum SettingType {
  STRING = 'string',
  NUMBER = 'number',
  BOOLEAN = 'boolean',
  JSON = 'json',
}

export class CreateSettingDto {
  @IsString()
  @IsNotEmpty()
  key: string;

  @IsString()
  @IsNotEmpty()
  value: string; // Always a string, but validated later based on type

  @IsEnum(SettingType)
  @IsNotEmpty()
  type: SettingType;

  @IsString()
  @IsOptional()
  description?: string;
}

export class UpdateSettingDto {
  @IsString()
  @IsOptional()
  value?: string;

  // Optional — lets a caller migrate a setting's stored shape (e.g. a plain
  // string schedule becoming a richer JSON one) without a manual DB fix.
  // Omitted in the vast majority of updates, which only ever change value.
  @IsEnum(SettingType)
  @IsOptional()
  type?: SettingType;

  @IsString()
  @IsOptional()
  description?: string;
}