"use server";

import { revalidatePath } from "next/cache";

import { requireAdmin, requireAuth, safeAction } from "@/server/auth";
import { actorFromAuthUser, transitionTicket } from "@/server/tickets/lifecycle";
import { addProgressNote as addTicketProgressNote } from "@/server/tickets/progress-note";
import { type AssignableTechnician, getAssignableTechnicians } from "@/server/tickets/read";
import { updateSlaExtension } from "@/server/tickets/sla-extension";

/**
 * Adds a progress note to the ticket without changing its status.
 */
export async function addProgressNote(
  ticketId: string,
  content: string,
): Promise<{ success: boolean; error?: string }> {
  return safeAction(async () => {
    const user = await requireAuth();
    const result = await addTicketProgressNote(user.supabase, {
      ticketId,
      content,
      viewer: { role: user.role, userId: user.userId },
    });

    if (!result.success) {
      return result;
    }

    revalidatePath(`/dashboard/tickets/${ticketId}`);
    return { success: true };
  });
}

/**
 * Fetches technician list for admin assignment dropdown.
 */
export async function fetchTechnicians(): Promise<{
  success: boolean;
  error?: string;
  technicians: AssignableTechnician[];
}> {
  const result = await safeAction(async () => {
    const { supabase } = await requireAdmin();

    return getAssignableTechnicians(supabase);
  });

  if (!result.success) {
    return { success: false, error: result.error, technicians: [] };
  }

  return result;
}

/**
 * Thin Adapter: Claims a pending ticket for the authenticated technician.
 */
export async function claimTicket(ticketId: string): Promise<{ success: boolean; error?: string }> {
  return safeAction(async () => {
    const user = await requireAuth();
    const actor = actorFromAuthUser(user);

    const result = await transitionTicket(user.supabase, {
      ticketId,
      transition: "claim",
      actor,
    });

    return result.success ? { success: true } : { success: false, error: result.error };
  });
}

/**
 * Thin Adapter: Assigns a pending ticket to a designated technician (Admin only).
 */
export async function assignTicket(
  ticketId: string,
  technicianId: string,
): Promise<{ success: boolean; error?: string }> {
  return safeAction(async () => {
    const user = await requireAuth();
    const actor = actorFromAuthUser(user);

    const result = await transitionTicket(user.supabase, {
      ticketId,
      transition: "assign",
      technicianId,
      actor,
    });

    return result.success ? { success: true } : { success: false, error: result.error };
  });
}

/**
 * Thin Adapter: Submits repair closure with completion photos (Technician or Admin).
 */
export async function submitClosure(
  ticketId: string,
  summary: string,
  photosBase64: string[],
): Promise<{ success: boolean; error?: string }> {
  return safeAction(async () => {
    const user = await requireAuth();
    const actor = actorFromAuthUser(user);

    const result = await transitionTicket(user.supabase, {
      ticketId,
      transition: "submit_closure",
      summary,
      photosBase64,
      actor,
    });

    return result.success ? { success: true } : { success: false, error: result.error };
  });
}

/**
 * Thin Adapter: Cancels a ticket with a stated reason (Admin only).
 */
export async function cancelTicket(ticketId: string, reason: string): Promise<{ success: boolean; error?: string }> {
  return safeAction(async () => {
    const user = await requireAuth();
    const actor = actorFromAuthUser(user);

    const result = await transitionTicket(user.supabase, {
      ticketId,
      transition: "cancel",
      reason,
      actor,
    });

    return result.success ? { success: true } : { success: false, error: result.error };
  });
}

/**
 * Thin Adapter: Returns an in-progress ticket back to pending status (Admin only).
 */
export async function returnToPending(ticketId: string): Promise<{ success: boolean; error?: string }> {
  return safeAction(async () => {
    const user = await requireAuth();
    const actor = actorFromAuthUser(user);

    const result = await transitionTicket(user.supabase, {
      ticketId,
      transition: "return_to_pending",
      actor,
    });

    return result.success ? { success: true } : { success: false, error: result.error };
  });
}

/**
 * Thin Adapter: Sets or replaces an SLA Extension (Admin or assigned Technician).
 */
export async function setSlaExtension(
  ticketId: string,
  deadline: string,
  reason: string,
): Promise<{ success: boolean; error?: string }> {
  return safeAction(async () => {
    const user = await requireAuth();
    if (user.role !== "admin" && user.role !== "technician") {
      return { success: false, error: "僅管理者或負責技師可延長維修期限" };
    }

    const result = await updateSlaExtension(user.supabase, {
      ticketId,
      actor: { type: user.role, userId: user.userId },
      operation: "set",
      deadline,
      reason,
    });

    if (!result.success) return result;

    revalidatePath(`/dashboard/tickets/${ticketId}`);
    return { success: true };
  });
}

/**
 * Thin Adapter: Clears an SLA Extension (Admin only).
 */
export async function clearSlaExtension(ticketId: string): Promise<{ success: boolean; error?: string }> {
  return safeAction(async () => {
    const user = await requireAuth();
    if (user.role !== "admin") {
      return { success: false, error: "僅管理者可清除維修期限延長" };
    }

    const result = await updateSlaExtension(user.supabase, {
      ticketId,
      actor: { type: "admin", userId: user.userId },
      operation: "clear",
    });

    if (!result.success) return result;

    revalidatePath(`/dashboard/tickets/${ticketId}`);
    return { success: true };
  });
}
