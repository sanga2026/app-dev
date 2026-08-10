import {
  IsString,
  MinLength,
  MaxLength,
  IsEnum,
  IsOptional,
  IsUUID,
  IsArray,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { TicketPriority } from '../entities/ticket.entity';
import { AttachmentDto as TicketAttachmentDto } from '../../../common/uploads/attachment.dto';

// Re-exported under its original name — create-ticket-comment.dto.ts (and
// anything else in this module) still imports `TicketAttachmentDto` from
// here; the validation class itself now lives in the shared uploads util so
// customers/loans/chat can reuse the exact same shape.
export { TicketAttachmentDto };

export class CreateTicketDto {
  @IsString()
  @MinLength(5, { message: 'Title must be at least 5 characters.' })
  @MaxLength(150)
  title: string;

  @IsString()
  @MinLength(10, {
    message: 'Please describe the issue in at least 10 characters.',
  })
  description: string;

  // Platform-managed reference list (Reference Data > TICKET_CATEGORY), not
  // a fixed enum — trusted like loanType/loan.status elsewhere in this app,
  // since the UI only ever offers values the platform admin has configured.
  @IsString()
  @MaxLength(50)
  category: string;

  @IsEnum(TicketPriority)
  priority: TicketPriority;

  @IsOptional()
  @IsUUID('4')
  branchId?: string | null;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TicketAttachmentDto)
  attachments?: TicketAttachmentDto[];
}
