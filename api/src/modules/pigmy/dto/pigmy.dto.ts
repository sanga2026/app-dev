import { IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsPositive, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';
import { Transform, Type } from 'class-transformer';

export class CollectPigmyDto {
  @IsUUID()
  accountId: string;

  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Amount must be a number with up to 2 decimal places.' })
  @IsPositive({ message: 'Amount must be greater than zero.' })
  @Max(1_000_000, { message: 'One collection cannot be more than ₹10,00,000.' })
  amount: number;

  /** The phone's own id for this collection (letters, digits, dash). */
  @IsString()
  @Matches(/^[A-Za-z0-9-]{8,64}$/, { message: 'clientRef must be 8–64 letters, digits or dashes.' })
  clientRef: string;

  /** When the money was taken, if the phone was offline. Defaults to now. */
  @IsOptional()
  @IsDateString()
  collectedAt?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  note?: string;
}

export class PigmyAccountsQuery {
  /** Bank-level users pick the branch; branch staff always get their own. */
  @IsOptional() @IsUUID()
  branchId?: string;

  @IsOptional() @IsString() @MaxLength(100)
  search?: string;

  /** PENDING = not collected today yet; COLLECTED = collected today. */
  @IsOptional() @IsIn(['PENDING', 'COLLECTED'])
  status?: 'PENDING' | 'COLLECTED';

  /** true = only members assigned to me as their agent. */
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  mine?: boolean;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100)
  limit?: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(0)
  offset?: number;
}

export class PigmyCollectionsQuery {
  /** Bank-level users pick the branch; branch staff always get their own. */
  @IsOptional() @IsUUID()
  branchId?: string;

  /** YYYY-MM-DD; defaults to the working date. */
  @IsOptional() @IsDateString()
  date?: string;

  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  mine?: boolean;

  @IsOptional() @IsUUID()
  accountId?: string;

  /** A range instead of one day: from and to are both included (YYYY-MM-DD). */
  @IsOptional() @IsDateString()
  from?: string;

  @IsOptional() @IsDateString()
  to?: string;

  /** Only this agent's collections (branch staff id). */
  @IsOptional() @IsUUID()
  agentId?: string;

  /** Member name, customer number, phone or account number. */
  @IsOptional() @IsString() @MaxLength(60)
  search?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100)
  limit?: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(0)
  offset?: number;
}
