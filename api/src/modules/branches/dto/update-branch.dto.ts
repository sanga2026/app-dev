import { PartialType, OmitType } from '@nestjs/swagger';
import { CreateBranchDto } from './create-branch.dto';

// Core identifiers stay immutable via generic update — bankId/ifsc/branchCode are locked
// (also stripped defensively in the controller before this DTO validates the body).
export class UpdateBranchDto extends PartialType(
  OmitType(CreateBranchDto, ['bankId', 'ifsc', 'slug'] as const),
) {}
