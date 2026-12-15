import { IsUUID, IsBoolean, IsOptional } from 'class-validator';

// Designating a branch's voucher approver — see VoucherApproverEntity's own
// doc comment. Just the approver, like the KYC table and unlike the loan one:
// how large a voucher may be is the bank's voucherApprovalThreshold, a policy
// about the voucher rather than about the person.
export class CreateVoucherApproverDto {
  @IsUUID('4', { message: 'Approver ID must be a valid UUID.' })
  approverId: string;
}

export class UpdateVoucherApproverDto {
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
