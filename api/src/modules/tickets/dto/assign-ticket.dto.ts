import { IsOptional, IsUUID } from 'class-validator';

/**
 * Replaces the previous `@Body('assignedToUserId') assignedToUserId: string
 * | null` raw extraction in tickets.controller.ts — an unvalidated string
 * reaching `TicketsService.assign()`'s `userRepo.findOne({ where: { id:
 * assignedToUserId } })` unchanged. A malformed (non-UUID) value hit
 * Postgres's own `invalid input syntax for type uuid` error, which wasn't
 * caught anywhere in between and surfaced as a raw 500 to the client instead
 * of a clean 400. `null` (explicit unassign) still validates fine — @IsUUID
 * only runs when the property isn't null/undefined thanks to @IsOptional.
 */
export class AssignTicketDto {
  @IsOptional()
  @IsUUID('4', { message: 'assignedToUserId must be a valid UUID.' })
  assignedToUserId?: string | null;
}
