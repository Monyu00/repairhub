import type { SupabaseClient } from "@supabase/supabase-js";

import { getApplicationDateKey } from "@/lib/formatters";
import type { Database } from "@/lib/supabase/database.types";

import { getSlaExtensionCapability } from "./capabilities";

export type SlaExtensionActor = { type: "admin" | "technician"; userId: string; displayName?: string };

export type SlaExtensionErrorCode = "UNAUTHORIZED" | "INVALID_PREVIOUS_STATUS" | "VALIDATION_FAILED" | "DATABASE_ERROR";

export type SlaExtensionResult = { success: true } | { success: false; error: string; code: SlaExtensionErrorCode };

export type SlaExtensionOptions =
  | {
      ticketId: string;
      actor: SlaExtensionActor;
      operation: "set";
      deadline: string;
      reason: string;
    }
  | {
      ticketId: string;
      actor: SlaExtensionActor;
      operation: "clear";
    };

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function isFutureTaipeiDate(value: string) {
  return (
    DATE_PATTERN.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00.000Z`)) && value > getApplicationDateKey()
  );
}

export async function updateSlaExtension(
  supabase: SupabaseClient<Database>,
  options: SlaExtensionOptions,
): Promise<SlaExtensionResult> {
  const { ticketId, actor, operation } = options;
  const { data: ticket, error: ticketError } = await supabase
    .from("tickets")
    .select("id, status, assigned_to")
    .eq("id", ticketId)
    .maybeSingle();

  if (ticketError || !ticket) {
    return { success: false, error: ticketError?.message ?? "找不到該報修單據", code: "DATABASE_ERROR" };
  }

  const decision = getSlaExtensionCapability(
    { status: ticket.status, assignedTo: ticket.assigned_to },
    { role: actor.type, userId: actor.userId },
    operation,
  );

  if (!decision.enabled) {
    return { success: false, error: decision.transitionError, code: decision.errorCode };
  }

  if (operation === "clear") {
    const { error } = await supabase.rpc("set_ticket_sla_extension", {
      p_clear: true,
      p_deadline: null,
      p_reason: null,
      p_ticket_id: ticketId,
    });

    return error ? { success: false, error: error.message, code: "DATABASE_ERROR" } : { success: true };
  }

  const reason = options.reason.trim();
  if (!reason) {
    return { success: false, error: "請輸入延長原因", code: "VALIDATION_FAILED" };
  }

  const deadline = options.deadline.trim();
  if (!isFutureTaipeiDate(deadline)) {
    return { success: false, error: "請選擇未來日期", code: "VALIDATION_FAILED" };
  }

  const { error } = await supabase.rpc("set_ticket_sla_extension", {
    p_clear: false,
    p_deadline: deadline,
    p_reason: reason,
    p_ticket_id: ticketId,
  });

  return error ? { success: false, error: error.message, code: "DATABASE_ERROR" } : { success: true };
}
