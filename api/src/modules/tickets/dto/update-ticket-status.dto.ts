import { IsEnum, IsOptional, IsUUID } from 'class-validator';
import { TicketStatus } from '../entities/ticket.entity';

// Platform-only action, deliberately separate from UpdateTicketDto — changing
// status/assignment is a support-queue triage decision, not an edit to the
// reporter's own ticket content.
export class UpdateTicketStatusDto {
  @IsEnum(TicketStatus)
  status: TicketStatus;

  @IsOptional()
  @IsUUID('4')
  assignedToUserId?: string | null;
}
