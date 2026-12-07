import type { UserRole } from "@/lib/users/projection";
import type { TicketStatus } from "@/server/tickets/lifecycle";

export interface TicketSlaExtension {
  deadline: string;
  reason: string;
  handlerName: string;
  updatedAt: string;
}

export interface OverdueTicketProjection {
  status: TicketStatus;
  statusEnteredAt: string | null;
  slaExtension: TicketSlaExtension | null;
}

export const TICKET_OVERDUE_STATE_SELECT_FIELDS = `overdue_state:ticket_overdue_state(
      status_entered_at,
      sla_extension_deadline,
      sla_extension_reason,
      sla_extension_handler,
      sla_extension_updated_at
    )`;

type RawOverdueState = Record<string, unknown>;

export function isPrivilegedTicketViewer(viewer: { role: UserRole | null }): boolean {
  return viewer.role === "admin" || viewer.role === "technician";
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

export function getOverdueTicketProjection(
  rawOverdueState: unknown,
  status: TicketStatus,
  privileged: boolean,
): OverdueTicketProjection {
  if (!privileged) {
    return { status, statusEnteredAt: null, slaExtension: null };
  }

  const raw = Array.isArray(rawOverdueState) ? rawOverdueState[0] : rawOverdueState;
  const state = raw && typeof raw === "object" ? (raw as RawOverdueState) : null;
  const deadline = state?.sla_extension_deadline;
  const reason = state?.sla_extension_reason;
  const handlerName = state?.sla_extension_handler;
  const updatedAt = state?.sla_extension_updated_at;

  return {
    status,
    statusEnteredAt: isNonEmptyString(state?.status_entered_at) ? state.status_entered_at : null,
    slaExtension:
      isNonEmptyString(deadline) &&
      isNonEmptyString(reason) &&
      isNonEmptyString(handlerName) &&
      isNonEmptyString(updatedAt)
        ? { deadline, reason, handlerName, updatedAt }
        : null,
  };
}
