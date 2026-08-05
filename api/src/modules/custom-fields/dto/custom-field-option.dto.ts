import { IsString, IsNotEmpty, MaxLength } from 'class-validator';

export class CustomFieldOptionDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  label: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  value: string;
}
