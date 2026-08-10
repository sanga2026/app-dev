import { PartialType } from '@nestjs/swagger';
import { CreateTicketDto } from './create-ticket.dto';

// Category/priority can be edited by the reporter too (e.g. they under-filed
// severity) but branchId is fixed once filed and attachments only ever grow
// via the comment thread, not by rewriting the original ticket body. Plain
// PartialType (not OmitType) so a client resending the full loaded ticket
// unchanged isn't rejected outright by the global forbidNonWhitelisted
// ValidationPipe — TicketsService.update() enforces the immutability itself
// with a friendly message instead (see feedback_omittype_forbidnonwhitelisted_bug
// in project memory for why this has to be the service's job, not the DTO's).
export class UpdateTicketDto extends PartialType(CreateTicketDto) {}
