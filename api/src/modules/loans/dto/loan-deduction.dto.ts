import { IsNumber, IsUUID, Min } from 'class-validator';

/**
 * One amount held back from a disbursement and credited to a ledger head of
 * the society's choosing.
 *
 * Processing fee and share credit are the two deductions the product itself
 * knows about. Every society has more — a building fund, a welfare fund, an
 * admission fee — and which ones exist is theirs to decide, so they are named
 * by the head the money lands in rather than by a fixed list of fields.
 *
 * Only the head and the amount are stored. The head's name and number are
 * read back live at display time, so renaming a head does not leave old loans
 * quoting a name that no longer exists.
 */
export class LoanDeductionDto {
  @IsUUID('4', { message: 'Each deduction needs a valid ledger head.' })
  glAccountId: string;

  @IsNumber({}, { message: 'Each deduction needs an amount.' })
  @Min(0.01, { message: 'A deduction must be greater than zero.' })
  amount: number;
}
