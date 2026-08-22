import {
  IsString,
  MinLength,
  IsOptional,
  IsArray,
  IsBoolean,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { TicketAttachmentDto } from './create-ticket.dto';

export class CreateTicketCommentDto {
  @IsString()
  @MinLength(1, { message: 'Comment cannot be empty.' })
  message: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TicketAttachmentDto)
  attachments?: TicketAttachmentDto[];

  // Only ever honored server-side for a platform (Platform Owner) caller — a
  // bank/branch reporter can never mark their own comment as an internal note.
  @IsOptional()
  @IsBoolean()
  isInternalNote?: boolean;
}
