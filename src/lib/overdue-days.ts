import type { TicketStatus } from "@/server/tickets/lifecycle";
import type { TicketSlaExtension } from "@/server/tickets/overdue-projection";

export interface TicketOverdueFacts {
  status: TicketStatus;
  statusEnteredAt: string | null;
  slaExtension: TicketSlaExtension | null;
}

const TAIPEI_DATE = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Taipei",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const MS_PER_DAY = 86_400_000;
export const OVERDUE_THRESHOLDS: Record<TicketStatus, number> = {
  pending: 3,
  in_progress: 7,
  completed: Number.POSITIVE_INFINITY,
  closed: Number.POSITIVE_INFINITY,
  cancelled: Number.POSITIVE_INFINITY,
};

function taipeiDay(value: string | Date): number | null {
  const instant = value instanceof Date ? value.getTime() : Date.parse(value);
  if (!Number.isFinite(instant)) return null;

  const [year, month, day] = TAIPEI_DATE.format(instant).split("-").map(Number);

  return year && month && day ? Date.UTC(year, month - 1, day) / MS_PER_DAY : null;
}

export function getTicketOverdueDays(ticket: TicketOverdueFacts, reference: Date = new Date()): number | null {
  const deadline = ticket.slaExtension ? taipeiDay(ticket.slaExtension.deadline) : null;
  if (ticket.slaExtension && deadline === null) return null;
  const today = taipeiDay(reference);
  if (today === null) return null;

  if (deadline !== null) {
    return today > deadline ? today - deadline : null;
  }

  const enteredDay = ticket.statusEnteredAt ? taipeiDay(ticket.statusEnteredAt) : null;
  if (enteredDay === null) return null;

  const daysInStatus = today - enteredDay;
  const threshold = OVERDUE_THRESHOLDS[ticket.status];
  return daysInStatus > threshold ? daysInStatus - threshold : null;
}
