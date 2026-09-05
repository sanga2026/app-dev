import { IsUUID, IsBoolean, IsOptional } from 'class-validator';

// Designating a branch's KYC approver — see KycApproverEntity's own doc
// comment. Deliberately just the approver: unlike a loan approver there's no
// per-row amount, because a KYC decision has no value to size a limit against.
export class CreateKycApproverDto {
  @IsUUID('4', { message: 'Approver ID must be a valid UUID.' })
  approverId: string;
}

export class UpdateKycApproverDto {
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
