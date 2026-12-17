import { IsBoolean } from 'class-validator';
import { LifecycleReasonDto } from '../../tenant-lifecycle/dto/lifecycle-reason.dto';

/** PATCH /banks/:bankId/branches/:branchId/status — suspending needs a reason. */
export class BranchStatusDto extends LifecycleReasonDto {
  @IsBoolean()
  isActive: boolean;
}
