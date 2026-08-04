import { IsUUID, IsNumber, Min, IsOptional, IsBoolean } from 'class-validator';

export class CreateLoanApprovalLimitDto {
  @IsUUID('4', { message: 'approverId must be a valid UUID' })
  approverId: string;

  @IsNumber()
  @Min(0, { message: 'maxApprovalAmount cannot be negative' })
  maxApprovalAmount: number;
}

export class UpdateLoanApprovalLimitDto {
  @IsOptional()
  @IsNumber()
  @Min(0, { message: 'maxApprovalAmount cannot be negative' })
  maxApprovalAmount?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
