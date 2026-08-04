import { IsString, IsNotEmpty, MinLength } from 'class-validator';

export class RejectRequestDto {
  @IsString()
  @IsNotEmpty({ message: 'A rejection reason is mandatory.' })
  @MinLength(5, { message: 'Rejection reason must be at least 5 characters.' })
  reason: string;
}
