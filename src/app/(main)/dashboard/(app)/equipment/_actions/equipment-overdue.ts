import { getTicketOverdueDays } from "@/components/tickets/ticket-status";
import type { TicketStatus } from "@/server/tickets/lifecycle";
import { getOverdueTicketProjection } from "@/server/tickets/overdue-projection";

interface CurrentRepairTicket {
  status: TicketStatus;
  overdue_state: unknown;
}

export function getCurrentRepairOverdue(
  currentTicket: CurrentRepairTicket | null | undefined,
  reference: Date = new Date(),
) {
  if (!currentTicket) return null;

  const { statusEnteredAt, slaExtension } = getOverdueTicketProjection(
    currentTicket.overdue_state,
    currentTicket.status,
    true,
  );

  return {
    status: currentTicket.status,
    overdueDays: getTicketOverdueDays({ status: currentTicket.status, statusEnteredAt, slaExtension }, reference),
  };
}
