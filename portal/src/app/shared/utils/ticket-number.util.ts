/** Mirrors the API's TicketEntity.formatTicketNumber() exactly — the
 * backend is the one that actually assigns the number (a platform-wide
 * Postgres sequence, see the AddTicketNumber migration), this just needs
 * to render it the same way everywhere a ticket is shown. */
export function formatTicketNumber(ticketNumber: number): string {
  return `TKT-${String(ticketNumber).padStart(6, '0')}`;
}
