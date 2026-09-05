import { IsString, IsOptional, MaxLength } from 'class-validator';

/**
 * Payload for putting a REJECTED customer back into the KYC queue.
 *
 * The note is OPTIONAL by design, unlike RejectKycDto's mandatory reason: a
 * rejection has to justify itself to the person it blocks, whereas a
 * resubmission's justification is usually already visible in the customer's
 * own change history (the corrected field is right there). Forcing a comment
 * here would just train people to type "fixed".
 */
export class ResubmitKycDto {
  @IsOptional()
  @IsString()
  @MaxLength(500, { message: 'Resubmission note cannot exceed 500 characters.' })
  note?: string;
}
