import { ArrayNotEmpty, IsArray, IsUUID } from 'class-validator';

export class RemoveManyNotificationsDto {
  @IsArray()
  @ArrayNotEmpty()
  @IsUUID('4', { each: true })
  ids: string[];
}
