// src/modules/access-control/dto/create-role.dto.ts
import {
  IsString,
  IsNotEmpty,
  IsObject,
  IsOptional,
  MaxLength,
  IsBoolean,
} from 'class-validator';

export class CreateRoleDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  slug: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsBoolean()
  @IsOptional()
  isSystemRole?: boolean;

  // Deliberately loose at the DTO layer (no @ValidateNested/strict per-resource
  // shape) — the real shape lives in RoleEntity.PermissionMatrix and the
  // portal's role.model.ts, both of which evolve independently as new
  // resources/actions/flags are added; a rigid DTO schema here would need a
  // matching edit every time either does.
  @IsObject()
  @IsNotEmpty()
  permissions: Record<string, Record<string, boolean>>;
}
