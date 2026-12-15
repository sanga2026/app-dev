import {
  IsString, IsOptional, IsBoolean, IsIn, IsArray, ArrayMinSize,
  ValidateNested, MaxLength, IsUUID,
} from 'class-validator';
import { Type } from 'class-transformer';
import { CounterpartyType, CounterpartyHeadRole } from '../entities/gl-counterparty.entity';

const TYPES = Object.values(CounterpartyType);
const ROLES = Object.values(CounterpartyHeadRole);

export class CreateCounterpartyDto {
  @IsString() @MaxLength(150) name: string;

  /** What generated head names are built from — kept short so a day book
   *  line stays readable. Falls back to the full name. */
  @IsOptional() @IsString() @MaxLength(60) shortName?: string;

  @IsOptional() @IsIn(TYPES) type?: CounterpartyType;

  /** Their convention distinguishes a savings balance from a current one in
   *  the head's own name. */
  @IsOptional() @IsIn(['S.B', 'C.D']) balanceKind?: string;

  /** Branch or town, for when the same society appears twice. */
  @IsOptional() @IsString() @MaxLength(60) place?: string;
}

export class UpdateCounterpartyDto {
  @IsOptional() @IsString() @MaxLength(150) name?: string;
  @IsOptional() @IsString() @MaxLength(60) shortName?: string;
  @IsOptional() @IsIn(TYPES) type?: CounterpartyType;
  @IsOptional() @IsIn(['S.B', 'C.D']) balanceKind?: string;
  @IsOptional() @IsString() @MaxLength(60) place?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class OpenCounterpartyHeadsDto {
  @IsArray() @ArrayMinSize(1) @IsIn(ROLES, { each: true })
  roles: string[];
}

export class AttachCounterpartyHeadLinkDto {
  @IsUUID('4') glAccountId: string;
  @IsIn(ROLES) role: string;
}

export class AttachCounterpartyHeadsDto {
  @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true })
  @Type(() => AttachCounterpartyHeadLinkDto)
  links: AttachCounterpartyHeadLinkDto[];
}
