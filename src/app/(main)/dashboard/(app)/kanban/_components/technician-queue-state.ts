import type { TicketRecord } from "@/server/tickets/query";

export type QueueRealtimeEvent = "INSERT" | "UPDATE";

export function mergeEligibleQueueTicket(
  tickets: TicketRecord[],
  event: QueueRealtimeEvent,
  ticketId: string,
  eligibleTicket: TicketRecord | null,
): TicketRecord[] {
  if (event !== "INSERT" && event !== "UPDATE") return tickets;

  if (!eligibleTicket || eligibleTicket.id !== ticketId || eligibleTicket.status !== "pending") {
    if (event === "UPDATE") {
      return tickets.filter((ticket) => ticket.id !== ticketId || ticket.status !== "pending");
    }
    return tickets;
  }

  if (tickets.some((ticket) => ticket.id === ticketId && ticket.status === "pending")) return tickets;

  return [eligibleTicket, ...tickets.filter((ticket) => ticket.id !== ticketId)];
}

export function claimQueueTicket(tickets: TicketRecord[], ticket: TicketRecord): TicketRecord[] {
  return [{ ...ticket, status: "in_progress" }, ...tickets.filter((current) => current.id !== ticket.id)];
}

export function rollbackClaimQueueTicket(tickets: TicketRecord[], ticket: TicketRecord): TicketRecord[] {
  return tickets.map((current) => (current.id === ticket.id ? ticket : current));
}

export function completeTicket(tickets: TicketRecord[], ticketId: string): TicketRecord[] {
  return tickets.map((ticket) => (ticket.id === ticketId ? { ...ticket, status: "completed" } : ticket));
}
