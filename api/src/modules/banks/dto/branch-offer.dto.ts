import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

/** Add an offer to a branch's plan by its code. */
export class ApplyOfferDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  code: string;

  /** Required when the platform team adds or replaces an offer. */
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}

/** Take the offer off a branch's plan (platform team only). */
export class RemoveOfferDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  reason: string;
}
