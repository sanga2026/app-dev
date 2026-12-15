import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { GlAccountKind } from '../entities/gl-account.entity';
import { VoucherType } from '../entities/journal-entry.entity';
import { GlGroupType } from '../entities/gl-group.entity';

const KINDS = Object.values(GlAccountKind);
const VOUCHERS = Object.values(VoucherType);

export class CreateGlAccountDto {
  @IsUUID()
  groupId: string;

  /** Society-assigned head number. Printed as the Day Book's "Ledg. Code",
   *  so it is a number staff actually read out. */
  @IsInt()
  @Min(1)
  code: number;

  /**
   * Optional only because `names` can carry the English name instead. Exactly
   * one of the two has to supply it, which the service enforces -- a head
   * with no English name at all would have nothing to fall back to for a
   * viewer whose own language is untranslated.
   */
  @IsOptional()
  @IsString()
  @MaxLength(150)
  nameEn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(250)
  nameKn?: string;


  /**
   * The head's name in any number of languages: { en, kn, hi, ... }. Optional
   * and additive -- nameEn/nameKn still work exactly as before and are folded
   * into the same map, so every existing caller (the chart importer included)
   * is unaffected. Declared here because the global ValidationPipe runs with
   * forbidNonWhitelisted: an undeclared field does not get ignored, it 400s
   * the whole request.
   */
  @IsOptional()
  @IsObject()
  names?: Record<string, string>;

  @IsOptional()
  @IsIn(KINDS)
  kind?: GlAccountKind;

  /** AccountType enum value whose member balances roll up here. */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  controlAccountType?: string;

  @IsOptional()
  @IsUUID()
  controlProductId?: string;
}

export class UpdateGlAccountDto {
  // Changeable only while the head has never been posted to — see
  // GeneralLedgerService.updateAccount(). A bank adopting its own numbering
  // onto our pre-seeded chart has to be able to correct these; a bank whose
  // day book already prints the number must not.
  @IsOptional() @IsInt() @Min(1) @Max(99999) code?: number;
  /** Rename in any language at once -- see CreateGlAccountDto.names. */
  @IsOptional() @IsObject() names?: Record<string, string>;
  @IsOptional() @IsUUID() groupId?: string;
  @IsOptional() @IsString() @MaxLength(150) nameEn?: string;
  @IsOptional() @IsString() @MaxLength(250) nameKn?: string;
  @IsOptional() @IsIn(KINDS) kind?: GlAccountKind;
  @IsOptional() @IsString() @MaxLength(40) controlAccountType?: string;
  @IsOptional() @IsUUID() controlProductId?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class ImportChartRowDto {
  @IsInt() @Min(1) @Max(99999) code: number;
  @IsString() @MaxLength(150) nameEn: string;
  @IsOptional() @IsString() @MaxLength(250) nameKn?: string;
  /**
   * Which side of the balance sheet this head sits on.
   *
   * Constrained to the enum the entity is already typed to. It was accepted as
   * any string of up to 20 characters, so a direct call could store a head
   * belonging to no side at all — one that every band-based report would then
   * silently skip.
   */
  @IsEnum(GlGroupType)
  groupType: GlGroupType;
  /** Optional: the group's own code within that side. Falls back to the
   *  bank's first group of that type, which is what a plain list implies. */
  @IsOptional() @IsInt() groupCode?: number;
}

export class ImportChartDto {
  @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true })
  @Type(() => ImportChartRowDto)
  rows: ImportChartRowDto[];

  /** Report what would happen and write nothing. The default, deliberately:
   *  a chart import is not something to find out about afterwards. */
  @IsOptional() @IsBoolean() dryRun?: boolean;

  /** Rename an existing head when the code matches but the name differs.
   *  Off by default — a bank importing its own list usually means to adopt
   *  its names, but that is a decision, not an assumption. */
  @IsOptional() @IsBoolean() renameExisting?: boolean;
}

export class VoucherLineDto {
  @IsUUID()
  glAccountId: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  debit?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  credit?: number;

  @IsOptional() @IsString() @MaxLength(250) particular?: string;
  @IsOptional() @IsString() @MaxLength(300) remarks?: string;
}

/**
 * A figure the society enters by hand when opening the books.
 *
 * The derived lines cover what the app already knows - member deposits, share
 * holdings and loans outstanding. They cannot cover what it has never seen:
 * cash in the drawer, balances at other banks, investments, furniture. Those
 * are the other side of the opening entry, and without them roughly two
 * thirds of the balance sheet lands in Opening Balance Difference.
 */
export class OpeningLineDto {
  @IsUUID()
  glAccountId: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  debit?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  credit?: number;
}

export class PostOpeningBalancesDto {
  /** The position is taken as at this date; defaults to today. */
  @IsOptional()
  @IsDateString()
  asOn?: string;

  /**
   * Open one branch's books. Omitted opens the bank as a single set.
   *
   * Per branch is the right way round for a society whose auditor inspects
   * branches: each branch gets a real opening position, and the surplus it
   * has placed with head office lands in the inter-branch head instead of a
   * society-wide figure nobody can explain.
   */
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OpeningLineDto)
  manualLines?: OpeningLineDto[];
}

export class PostVoucherDto {
  @IsOptional()
  @IsUUID()
  branchId?: string;

  /** Value date, not posting time — a voucher entered today for yesterday's
   *  business belongs in yesterday's Day Book. */
  @IsOptional()
  @IsDateString()
  entryDate?: string;

  @IsOptional()
  @IsIn(VOUCHERS)
  voucherType?: VoucherType;

  @IsOptional() @IsString() @MaxLength(300) narration?: string;
  @IsOptional() @IsString() @MaxLength(400) narrationKn?: string;

  /** At least two, because one line cannot balance against anything. */
  @IsArray()
  @ArrayMinSize(2)
  @ValidateNested({ each: true })
  @Type(() => VoucherLineDto)
  lines: VoucherLineDto[];
}

export class RejectVoucherDto {
  /** Required: whoever raised it has to be told what to fix. */
  @IsString()
  @MaxLength(300)
  reason: string;
}

export class AppropriationDto {
  @IsUUID()
  glAccountId: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  amount: number;
}

/**
 * Closing a day, month or year. Was an inline body type, which the global
 * ValidationPipe never checks — a request without periodType reached the
 * insert and failed as a 500 instead of a clear 400.
 */
export class ClosePeriodDto {
  @IsIn(['DAY', 'MONTH', 'YEAR'])
  periodType: 'DAY' | 'MONTH' | 'YEAR';

  @IsOptional()
  @IsDateString()
  fromDate?: string;

  @IsDateString()
  toDate: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AppropriationDto)
  appropriations?: AppropriationDto[];

  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string;
}
