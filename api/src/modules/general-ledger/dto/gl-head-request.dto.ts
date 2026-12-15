import {
  IsString, IsOptional, IsUUID, IsObject, IsIn, IsInt, Min, MaxLength, MinLength,
} from 'class-validator';
import { GlAccountKind } from '../entities/gl-account.entity';

const KINDS = [
  GlAccountKind.STANDARD,
  GlAccountKind.CONTROL,
  GlAccountKind.CASH,
] as const;

/**
 * Deliberately has NO `code` field.
 *
 * A branch describes the head it needs; the bank decides what number it gets.
 * Numbering is bank policy (see the reserved band), and a request carrying
 * its own code would let a branch set that policy by the back door. The
 * global ValidationPipe runs with forbidNonWhitelisted, so a client that
 * sends one is refused rather than quietly ignored.
 */
export class CreateGlHeadRequestDto {
  @IsUUID()
  groupId: string;

  /** { en, kn, hi, ... } — the same language map the chart itself uses, so
   *  approving is a straight copy with nothing retyped. */
  @IsObject()
  names: Record<string, string>;

  /** Accepted as an alternative to names.en, for a simple form. */
  @IsOptional() @IsString() @MaxLength(150)
  nameEn?: string;

  @IsOptional() @IsIn(KINDS as unknown as string[])
  kind?: GlAccountKind;

  @IsOptional() @IsString() @MaxLength(40)
  controlAccountType?: string;

  @IsString() @MinLength(3) @MaxLength(1000)
  reason: string;

  @IsOptional() @IsUUID()
  branchId?: string;
}

export class ApproveGlHeadRequestDto {
  /** Omit to take the bank's next free number, which is almost always right. */
  @IsOptional() @IsInt() @Min(1)
  code?: number;
}

export class RejectGlHeadRequestDto {
  @IsString() @MinLength(3) @MaxLength(1000)
  reason: string;
}
