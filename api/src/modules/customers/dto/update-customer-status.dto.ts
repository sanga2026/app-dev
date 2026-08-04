// src/modules/customers/dto/update-customer-status.dto.ts

import { IsOptional, IsBoolean } from 'class-validator';

// kycStatus is intentionally NOT editable here — it only moves via the dedicated
// verify-kyc / reject-kyc endpoints, which enforce approver eligibility and a
// mandatory rejection reason. This DTO is for operational flags only.
export class UpdateCustomerStatusDto {
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsBoolean() isBlacklisted?: boolean;
  @IsOptional() @IsBoolean() isLocked?: boolean;
}
