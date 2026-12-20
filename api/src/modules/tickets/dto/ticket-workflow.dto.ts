import { IsEnum, IsString, MaxLength, MinLength } from 'class-validator';
import { TicketPriority } from '../entities/ticket.entity';

export class SetTicketPriorityDto {
  @IsEnum(TicketPriority)
  priority: TicketPriority;
}

/** The customer side reopens a resolved or closed ticket — says why. */
export class ReopenTicketDto {
  @IsString()
  @MinLength(3)
  @MaxLength(5000)
  message: string;
}
