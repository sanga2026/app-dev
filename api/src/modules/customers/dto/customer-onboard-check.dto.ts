import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

/** Answers checked by the add-customer window before anything is saved. */
export class CustomerOnboardCheckDto {
  @IsOptional() @IsString() @MaxLength(64)
  governmentId?: string;

  @IsOptional() @IsString() @MaxLength(10)
  panNumber?: string;

  @IsOptional() @IsString() @MaxLength(20)
  phoneNumber?: string;

  /** When editing: the customer being edited, so it is not counted. */
  @IsOptional() @IsUUID()
  excludeId?: string;
}
