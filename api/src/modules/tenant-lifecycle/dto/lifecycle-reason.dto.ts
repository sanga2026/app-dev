import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { ALL_LIFECYCLE_REASONS } from '../lifecycle.constants';

/**
 * Why a bank or branch is being switched off (or back on). Which codes are
 * allowed for which action, and "OTHER needs a note", are checked by
 * TenantLifecycleService.assertReason().
 */
export class LifecycleReasonDto {
  @IsOptional()
  @IsIn(ALL_LIFECYCLE_REASONS)
  reasonCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
