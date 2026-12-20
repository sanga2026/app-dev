import {
  IsString,
  MinLength,
  IsOptional,
  IsArray,
  IsBoolean,
  ValidateNested,
  MaxLength,
  ArrayMaxSize,
} from 'class-validator';
import { Type } from 'class-transformer';
import { TicketAttachmentDto } from './create-ticket.dto';

export class CreateTicketCommentDto {
  @IsString()
  @MinLength(1, { message: 'Comment cannot be empty.' })
  @MaxLength(5000)
  message: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => TicketAttachmentDto)
  attachments?: TicketAttachmentDto[];

  // An internal note is seen only by the writer's own side: a platform note
  // never reaches the bank, and a bank note never reaches platform support.
  // The side is decided on the server from who is writing, not from the body.
  @IsOptional()
  @IsBoolean()
  isInternalNote?: boolean;
}
