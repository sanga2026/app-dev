import { IsOptional, IsString, MaxLength } from 'class-validator';

/** Copy a role into a new custom role. The name is optional ("<name> (copy)"). */
export class CopyRoleDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  name?: string;
}
