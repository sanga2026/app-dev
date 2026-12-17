import { IsDateString, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { Type } from 'class-transformer';

export class IssueLicenceDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  maxBranches: number;

  @IsDateString()
  validUntil: string;

  @IsOptional()
  @IsDateString()
  validFrom?: string;

  /** Defaults to the bank's name. */
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(255)
  licensee?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

/** The feed entry package-offline.sh prints (banking-os-X.feed.json). */
export class PublishReleaseDto {
  @Matches(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/)
  @MaxLength(40)
  version: string;

  @Matches(/^banking-os-\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?\.tar\.gz$/)
  @MaxLength(120)
  file: string;

  @Matches(/^https:\/\/\S+$/, { message: 'url must be an https:// download link' })
  @MaxLength(500)
  url: string;

  @Matches(/^[0-9a-f]{64}$/)
  sha256: string;

  @Matches(/^[A-Za-z0-9+/=]{40,200}$/)
  signature: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  /** Ignored; accepted so the feed file can be pasted as it is. */
  @IsOptional()
  @IsString()
  publishedAt?: string;
}

export class BankAdminsQueryDto {
  @IsOptional() @IsString() @MaxLength(100) search?: string;
  @IsOptional() @IsIn(['CLOUD', 'ON_PREMISE']) hostingModel?: string;
  /** active = signed in at least once; pending = never signed in; off = deactivated. */
  @IsOptional() @IsIn(['active', 'pending', 'off']) state?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) offset?: number;
}
