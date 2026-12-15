import { IsOptional, IsString, MaxLength } from 'class-validator';

/**
 * Taking a pending application back.
 *
 * The reason is optional, unlike a rejection's, and the difference is the
 * point: a rejection is a decision recorded against the member and has to be
 * justified, while a withdrawal is the branch saying "ignore this, we raised
 * it in error". Forcing a justification there just produces "n/a".
 */
export class WithdrawLoanDto {
  @IsOptional()
  @IsString()
  @MaxLength(500, { message: 'Keep the reason under 500 characters.' })
  reason?: string;
}

/** Sending a rejected or withdrawn application back for another look. */
export class ResubmitLoanDto {
  @IsOptional()
  @IsString()
  @MaxLength(500, { message: 'Keep the note under 500 characters.' })
  note?: string;
}
