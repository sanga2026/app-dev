// src/modules/auth/dto/login.dto.ts
import { IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import {
  IsBankIdentifier,
  IsBankPassword,
} from '../../../common/decorators/is-bank-validated.decorator';

export class LoginDto {
  @IsNotEmpty()
  @IsBankIdentifier()
  identifier: string;

  @IsNotEmpty()
  @IsBankPassword()
  password: string;

  /** This browser's / phone's own random key (kept across sign-outs). */
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{16,100}$/, { message: 'deviceKey is not valid' })
  deviceKey?: string;

  /** Shown to the approver, e.g. "Pigmy Collect (Android)". */
  @IsOptional()
  @IsString()
  @MaxLength(60)
  deviceName?: string;
}
