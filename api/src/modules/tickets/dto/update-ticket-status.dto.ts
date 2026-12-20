import { IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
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

  /** Optional message to the customer, posted as a reply with the change. */
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  message?: string;
}
