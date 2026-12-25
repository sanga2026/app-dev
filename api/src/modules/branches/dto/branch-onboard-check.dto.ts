import { IsOptional, IsString, MaxLength } from 'class-validator';

/** Answers from the Onboard Branch window, checked before anything is created. */
export class BranchOnboardCheckDto {
  @IsOptional() @IsString() @MaxLength(255) name?: string;
  @IsOptional() @IsString() @MaxLength(11) ifsc?: string;
  @IsOptional() @IsString() @MaxLength(9) micrCode?: string;
  @IsOptional() @IsString() @MaxLength(150) managerEmail?: string;
}
