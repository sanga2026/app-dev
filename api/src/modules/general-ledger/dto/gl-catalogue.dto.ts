import {
  IsString, IsOptional, IsInt, IsBoolean, IsEnum, IsObject, Min, Max, IsNotEmpty,
} from 'class-validator';
import { GlGroupType } from '../entities/gl-group.entity';
import { GlAccountKind } from '../entities/gl-account.entity';

/**
 * `names` is a free-form language map ({ en, kn, hi, ... }) rather than a
 * fixed set of fields, for the same reason reference data uses one: adding a
 * platform language must never require a migration or a DTO change. The
 * service validates that the platform's DEFAULT language is present, which
 * is the only key anything actually depends on.
 */
export class CreateGlCatalogueGroupDto {
  @IsEnum(GlGroupType)
  type: GlGroupType;

  @IsInt()
  @Min(1)
  code: number;

  @IsObject()
  names: Record<string, string>;

  @IsOptional() @IsInt()
  displayOrder?: number;

  @IsOptional() @IsBoolean()
  isProtected?: boolean;
}

export class UpdateGlCatalogueGroupDto {
  @IsOptional() @IsObject()
  names?: Record<string, string>;

  @IsOptional() @IsInt() @Min(1)
  code?: number;

  @IsOptional() @IsInt()
  displayOrder?: number;
}

export class CreateGlCatalogueHeadDto {
  @IsEnum(GlGroupType)
  groupType: GlGroupType;

  @IsInt() @Min(1)
  groupCode: number;

  @IsInt() @Min(1)
  code: number;

  @IsObject()
  names: Record<string, string>;

  @IsOptional() @IsEnum(GlAccountKind)
  kind?: GlAccountKind;

  @IsOptional() @IsString()
  controlAccountType?: string | null;

  @IsOptional() @IsString()
  systemKey?: string | null;

  @IsOptional() @IsInt()
  displayOrder?: number;

  @IsOptional() @IsBoolean()
  isProtected?: boolean;
}

export class UpdateGlCatalogueHeadDto {
  @IsOptional() @IsObject()
  names?: Record<string, string>;

  @IsOptional() @IsInt() @Min(1)
  code?: number;

  @IsOptional() @IsEnum(GlGroupType)
  groupType?: GlGroupType;

  @IsOptional() @IsInt() @Min(1)
  groupCode?: number;

  @IsOptional() @IsEnum(GlAccountKind)
  kind?: GlAccountKind;

  @IsOptional() @IsString()
  controlAccountType?: string | null;

  @IsOptional() @IsInt()
  displayOrder?: number;
}

export class ToggleActiveDto {
  @IsBoolean()
  isActive: boolean;
}

export class SetReservedMaxDto {
  /** Capped well below a realistic bank head number so the boundary can
   *  never be pushed so high that a bank has nowhere left to number. */
  @IsInt() @Min(1) @Max(9999)
  reservedMax: number;
}

export class AdoptCatalogueDto {
  /** Catalogue head codes to adopt. Omitted means "everything active the
   *  bank does not already carry". */
  @IsOptional()
  codes?: number[];
}
