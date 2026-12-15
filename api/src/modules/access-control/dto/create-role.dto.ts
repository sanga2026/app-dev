// src/modules/access-control/dto/create-role.dto.ts
import {
  IsString,
  IsNotEmpty,
  IsObject,
  IsOptional,
  MaxLength,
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

  // Deliberately loose at the DTO layer (no @ValidateNested/strict per-resource
  // shape) — the real shape lives in RoleEntity.PermissionMatrix and the
  // portal's role.model.ts, both of which evolve independently as new
  // resources/actions/flags are added; a rigid DTO schema here would need a
  // matching edit every time either does.
  @IsObject()
  @IsNotEmpty()
  permissions: Record<string, Record<string, boolean>>;

  // The role's own name/description in the creating admin's script, keyed
  // by language — same pattern as CreateBankDto.localizedNames. Shape is
  // checked server-side by sanitizeLocalizedNames() against
  // ROLE_LOCALIZABLE_NAME_FIELDS.
  @IsOptional()
  @IsObject()
  localizedNames?: Record<string, Record<string, string>>;
}
