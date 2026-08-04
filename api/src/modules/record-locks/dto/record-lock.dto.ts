import { IsString, IsUUID, IsOptional, MaxLength } from 'class-validator';

export class AcquireLockDto {
  @IsString()
  @MaxLength(50)
  resource: string;

  @IsUUID()
  entityId: string;

  // A short human-readable label for the record ("Ravi Kumar", "Prime Trust
  // Bank") — the record-locks module has no per-resource knowledge of what
  // a "display name" means, so the caller supplies it for the friendly
  // "locked by X" message's own subject ("The <resource> <displayName> is
  // currently locked by ...").
  @IsOptional()
  @IsString()
  @MaxLength(200)
  displayName?: string;

  @IsOptional()
  @IsUUID()
  bankId?: string;

  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class ReleaseLockDto {
  @IsString()
  @MaxLength(50)
  resource: string;

  @IsUUID()
  entityId: string;
}

export class HeartbeatLockDto {
  @IsString()
  @MaxLength(50)
  resource: string;

  @IsUUID()
  entityId: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  displayName?: string;
}
