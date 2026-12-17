import { IsBoolean, IsIn, IsOptional, IsUUID } from 'class-validator';
import { LifecycleReasonDto } from '../../tenant-lifecycle/dto/lifecycle-reason.dto';
import { HOSTING_MODELS } from '../../tenant-lifecycle/lifecycle.constants';

/** PATCH /banks/:id/status — switching a bank off needs a reason. */
export class BankStatusDto extends LifecycleReasonDto {
  @IsBoolean()
  isActive: boolean;
}

/** PATCH /banks/:id/hosting */
export class ChangeHostingDto extends LifecycleReasonDto {
  @IsIn(HOSTING_MODELS as unknown as string[])
  hostingModel: 'CLOUD' | 'ON_PREMISE';

  /** Needed when a bank with no plan moves to the cloud. */
  @IsOptional()
  @IsUUID()
  planId?: string;
}

/**
 * POST /banks/:id/primary-admin/reset-password. "screen" shows the new
 * temporary password to the person resetting it, and is allowed only on an
 * office server, where there may be no email at all.
 */
export class ResetAdminPasswordDto {
  @IsOptional()
  @IsIn(['email', 'screen'])
  deliver?: 'email' | 'screen';
}
