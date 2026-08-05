import { PartialType, OmitType } from '@nestjs/swagger';
import { CreateTicketDto } from './create-ticket.dto';

// Category/priority can be edited by the reporter too (e.g. they under-filed
// severity) but branchId is fixed once filed and attachments only ever grow
// via the comment thread, not by rewriting the original ticket body.
export class UpdateTicketDto extends PartialType(
  OmitType(CreateTicketDto, ['branchId', 'attachments'] as const),
) {}
