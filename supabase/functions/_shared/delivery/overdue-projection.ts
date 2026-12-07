type RawOverdueState = Record<string, unknown>;

export interface TicketSlaExtension {
  deadline: string;
  reason: string;
  handlerName: string;
  updatedAt: string;
}

export interface OverdueTicketProjection {
  statusEnteredAt: string | null;
  slaExtension: TicketSlaExtension | null;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

export function parseOverdueTicketProjection(rawOverdueState: unknown): OverdueTicketProjection {
  const raw = Array.isArray(rawOverdueState) ? rawOverdueState[0] : rawOverdueState;
  const state = raw && typeof raw === "object" ? (raw as RawOverdueState) : null;
  const deadline = state?.sla_extension_deadline;
  const reason = state?.sla_extension_reason;
  const handlerName = state?.sla_extension_handler;
  const updatedAt = state?.sla_extension_updated_at;

  return {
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
