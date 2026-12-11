import { revalidatePath } from "next/cache";

import type { SupabaseClient } from "@supabase/supabase-js";

import { DEFAULT_MAX_PHOTOS } from "@/lib/storage/constants";
import { rollbackTicketPhotos, storeTicketPhotos } from "@/lib/storage/ticket-photos";
import type { Database } from "@/lib/supabase/database.types";
import type { AuthenticatedUser } from "@/server/auth";

import {
  getReporterTransitionCapability,
  getTicketTransitionCapability,
  type ReporterTransitionActor,
  type TicketTransitionDecision,
} from "./capabilities";

export type TicketStatus = Database["public"]["Enums"]["ticket_status"];

export type TicketTransitionType =
  | "claim"
  | "assign"
  | "submit_closure"
  | "confirm_fix"
  | "reopen"
  | "return_to_pending"
  | "cancel";

export type ActorContext =
  | { type: "admin"; userId: string; displayName?: string }
  | { type: "technician"; userId: string; displayName?: string }
  | { type: "user"; userId: string; displayName?: string }
  | { type: "reporter"; email: string };

export function actorFromAuthUser(user: AuthenticatedUser): ActorContext {
  if (user.role === "admin") {
    return {
      type: "admin",
      userId: user.userId,
      displayName: user.displayName ?? undefined,
    };
  }
  return {
    type: user.role === "technician" ? "technician" : "user",
    userId: user.userId,
    displayName: user.displayName ?? undefined,
  };
}

export type TransitionPayload =
  | { transition: "claim" }
  | { transition: "assign"; technicianId: string }
  | { transition: "submit_closure"; summary?: string; photosBase64: string[] }
  | { transition: "confirm_fix"; rating?: number }
  | { transition: "reopen"; feedback: string }
  | { transition: "return_to_pending" }
  | { transition: "cancel"; reason: string };

export type TransitionTicketOptions = {
  ticketId: string;
  actor: ActorContext;
  skipRevalidation?: boolean;
} & TransitionPayload;

export type TransitionErrorCode =
  | "NOT_FOUND"
  | "UNAUTHORIZED"
  | "INVALID_PREVIOUS_STATUS"
  | "VALIDATION_FAILED"
  | "CONCURRENCY_CONFLICT"
  | "PHOTO_UPLOAD_FAILED"
  | "DATABASE_ERROR";

export type TransitionResult =
  | {
      success: true;
      data: {
        ticketId: string;
        previousStatus: TicketStatus;
        newStatus: TicketStatus;
        assignedTo?: string | null;
      };
    }
  | {
      success: false;
      error: string;
      code: TransitionErrorCode;
    };

type TransitionFailure = Pick<Extract<TransitionResult, { success: false }>, "error" | "code">;
type TransitionCapabilityDecision = Extract<TicketTransitionDecision, { enabled: boolean }>;

type TransitionNote = {
  authorId: string | null;
  content: string;
};

type TransitionMutation = {
  newStatus: TicketStatus;
  assignedTo: string | null;
  note?: TransitionNote;
};

type TransitionTicketRow = {
  status: string;
  assigned_to: string | null;
  reporter_email: string | null;
};

type TransitionContext<T extends TransitionPayload> = {
  supabase: SupabaseClient<Database>;
  ticketId: string;
  actor: ActorContext;
  ticket: TransitionTicketRow;
  currentStatus: TicketStatus;
  payload: T;
  skipRevalidation: boolean;
};

type TransitionDefinition<T extends TransitionPayload> = {
  decision: (context: TransitionContext<T>) => TransitionCapabilityDecision;
  guard: (context: TransitionContext<T>, decision: TransitionCapabilityDecision) => TransitionFailure | null;
  mutate: (context: TransitionContext<T>) => Promise<TransitionMutation | TransitionFailure>;
};

type TransitionDefinitions = {
  [K in TicketTransitionType]: TransitionDefinition<Extract<TransitionPayload, { transition: K }>>;
};

function viewerFromActor(actor: ActorContext) {
  return actor.type === "admin" || actor.type === "technician"
    ? { role: actor.type, userId: actor.userId }
    : { role: null, userId: null };
}

function staffUserId(actor: ActorContext): string {
  if ("userId" in actor) return actor.userId;
  throw new Error("Staff capability allowed an actor without a user ID");
}

function reporterEmailMatches(ticketEmail: string | null, actorEmail?: string) {
  return Boolean(ticketEmail && actorEmail && ticketEmail.toLowerCase() === actorEmail.trim().toLowerCase());
}

function reporterTransitionActor(actor: ActorContext, ticketEmail: string | null): ReporterTransitionActor {
  if (actor.type === "admin" || actor.type === "technician") {
    return { role: actor.type, userId: actor.userId };
  }
  if (actor.type === "reporter") {
    return { role: "reporter", emailMatches: reporterEmailMatches(ticketEmail, actor.email) };
  }
  return { role: "reporter", emailMatches: false };
}

function transitionFailure(decision: TransitionCapabilityDecision): TransitionFailure | null {
  if (decision.enabled) return null;

  return {
    error: decision.transitionError,
    code: decision.errorCode,
  };
}

async function updateTicketStatus(
  supabase: SupabaseClient<Database>,
  ticketId: string,
  payload: Database["public"]["Tables"]["tickets"]["Update"],
  previousStatus: TicketStatus | null,
  failure: TransitionFailure,
): Promise<TransitionFailure | null> {
  const query = supabase.from("tickets").update(payload, { count: "exact" }).eq("id", ticketId);
  const { count, error } = previousStatus ? await query.eq("status", previousStatus) : await query;

  if (error) {
    console.error("Failed to update Ticket status:", error);
    return failure;
  }

  if (count === 0) {
    return {
      error: failure.error,
      code: "CONCURRENCY_CONFLICT",
    };
  }

  return null;
}

function staffTransitionLabel(actor: ActorContext): string {
  return actor.type === "admin" ? "管理者" : "技師";
}

export type CreateTicketFieldKey =
  | "building_id"
  | "category_id"
  | "space_id"
  | "description"
  | "reporter_name"
  | "reporter_email"
  | "reporter_phone";
export type CreateTicketInput = {
  categoryId: string;
  buildingId: string;
  spaceId?: string | null;
  description: string;
  reporterName: string;
  reporterEmail: string;
  equipmentId?: string | null;
  equipmentName?: string | null;
  reporterDepartment?: string | null;
  reporterPhone?: string | null;
  photosBase64?: string[];
  authenticatedUser?: { id: string; email?: string | null; displayName?: string | null } | null;
  skipRevalidation?: boolean;
};

export type CreateTicketErrorCode = "VALIDATION_FAILED" | "PHOTO_UPLOAD_FAILED" | "DATABASE_ERROR";

export type CreateTicketResult =
  | {
      success: true;
      data: {
        ticketId: string;
      };
    }
  | {
      success: false;
      error: string;
      code: CreateTicketErrorCode;
      fieldErrors?: Partial<Record<CreateTicketFieldKey, string>>;
    };

/**
 * Automatically revalidates affected Next.js dashboard and tracking route caches.
 */
function revalidateTicketPaths(ticketId: string) {
  try {
    revalidatePath("/dashboard/tickets");
    revalidatePath(`/dashboard/tickets/${ticketId}`);
    revalidatePath("/dashboard/my-tickets");
    revalidatePath(`/track/${ticketId}`);
  } catch (err) {
    // revalidatePath may throw if executed outside of Next.js request context (e.g. background worker)
    console.warn("revalidatePath skipped:", err);
  }
}

/**
 * Deep module: Ticket Intake
 * Validates reporter and ticket fields, inserts ticket in initial 'pending' status,
 * coordinates photo attachments, synchronizes reporter profile info, and invalidates route caches.
 */
export async function createTicket(
  supabase: SupabaseClient<Database>,
  input: CreateTicketInput,
): Promise<CreateTicketResult> {
  const categoryId = input.categoryId.trim();
  const buildingId = input.buildingId.trim();
  const spaceId = input.spaceId?.trim() ?? "";
  const description = input.description.trim();
  const reporterName = input.reporterName.trim() || null;
  const reporterEmail = input.reporterEmail.trim() || input.authenticatedUser?.email?.trim() || null;
  const reporterDepartment = input.reporterDepartment?.trim() || null;
  const reporterPhone = input.reporterPhone?.trim() || null;
  const equipmentId = input.equipmentId?.trim() || null;
  const equipmentName = input.equipmentName?.trim() || null;

  // 1. Field validation
  const fieldErrors: Partial<Record<CreateTicketFieldKey, string>> = {};

  if (!categoryId) {
    fieldErrors.category_id = "請選擇報修類別";
  }
  if (!spaceId && !buildingId) {
    fieldErrors.building_id = "請選擇地點";
  }
  if (!description) {
    fieldErrors.description = "請輸入故障狀況描述";
  }
  if (reporterEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(reporterEmail)) {
    fieldErrors.reporter_email = "請輸入有效的電子郵件格式";
  }

  if (Object.keys(fieldErrors).length > 0) {
    return {
      success: false,
      error: "表單資料驗證失敗，請檢查填寫內容",
      code: "VALIDATION_FAILED",
      fieldErrors,
    };
  }

  // 2. Insert ticket (pending status enforced by aggregate / RLS)
  const { data: ticket, error: ticketError } = await supabase
    .from("tickets")
    .insert({
      category_id: categoryId,
      building_id: spaceId ? null : buildingId,
      space_id: spaceId || null,
      equipment_id: equipmentId,
      equipment_name: equipmentName,
      description,
      reporter_name: reporterName,
      reporter_department: reporterDepartment,
      reporter_email: reporterEmail,
      reporter_phone: reporterPhone,
      status: "pending",
    })
    .select("id")
    .single();

  if (ticketError || !ticket) {
    console.error("Failed to create ticket in lifecycle:", ticketError);
    return {
      success: false,
      error: "目前無法處理您的請求，請稍後再試",
      code: "DATABASE_ERROR",
    };
  }

  // 3. Coordinate photo attachments if provided
  const photos = input.photosBase64?.filter(Boolean) ?? [];
  let uploadedPhotoPaths: string[] = [];
  if (photos.length > 0) {
    if (photos.length > DEFAULT_MAX_PHOTOS) {
      await supabase.from("tickets").delete().eq("id", ticket.id);
      return {
        success: false,
        error: `報修照片最多不可超過 ${DEFAULT_MAX_PHOTOS} 張`,
        code: "VALIDATION_FAILED",
      };
    }

    const photoResult = await storeTicketPhotos(supabase, {
      ticketId: ticket.id,
      phase: "report",
      photosBase64: photos,
    });

    if (!photoResult.success) {
      console.error("Failed to store report photos, rolling back ticket:", photoResult.error);
      await supabase.from("tickets").delete().eq("id", ticket.id);
      return {
        success: false,
        error: photoResult.error ?? "照片上傳失敗，請稍後再試",
        code: "PHOTO_UPLOAD_FAILED",
      };
    }

    uploadedPhotoPaths = photoResult.storagePaths;
  }

  const { error: readinessError } = await supabase
    .from("tickets")
    .update({ notification_ready_at: new Date().toISOString() })
    .eq("id", ticket.id);

  if (readinessError) {
    console.error("Failed to mark Ticket ready for notifications:", readinessError);
    await rollbackTicketPhotos(supabase, uploadedPhotoPaths);
    const { error: deleteError } = await supabase.from("tickets").delete().eq("id", ticket.id);
    if (deleteError) {
      console.error("Failed to roll back Ticket after readiness failure:", deleteError);
    }
    return {
      success: false,
      error: "目前無法處理您的請求，請稍後再試",
      code: "DATABASE_ERROR",
    };
  }

  // 4. Synchronize profile info if user is authenticated
  if (input.authenticatedUser?.id) {
    try {
      const updatePayload = {
        ...(reporterDepartment !== null && { department: reporterDepartment }),
        ...(reporterPhone !== null && { phone: reporterPhone }),
        ...(reporterName && !input.authenticatedUser.displayName && { display_name: reporterName }),
      };

      if (Object.keys(updatePayload).length > 0) {
        await supabase.from("profiles").update(updatePayload).eq("id", input.authenticatedUser.id);
      }
    } catch (syncError) {
      console.error("Failed to sync profile info during ticket intake:", syncError);
    }
  }

  // 5. Revalidate cache
  if (!input.skipRevalidation) {
    revalidateTicketPaths(ticket.id);
  }

  return {
    success: true,
    data: {
      ticketId: ticket.id,
    },
  };
}

async function executeSharedTransition<T extends TransitionPayload>(
  context: TransitionContext<T>,
  definition: TransitionDefinition<T>,
): Promise<TransitionResult> {
  const guardFailure = definition.guard(context, definition.decision(context));
  if (guardFailure) {
    return {
      success: false,
      error: guardFailure.error,
      code: guardFailure.code,
    };
  }

  const mutation = await definition.mutate(context);
  if ("code" in mutation) {
    return {
      success: false,
      error: mutation.error,
      code: mutation.code,
    };
  }

  if (mutation.note) {
    await context.supabase.from("ticket_notes").insert({
      ticket_id: context.ticketId,
      author_id: mutation.note.authorId,
      content: mutation.note.content,
      type: "status_change",
    });
  }

  if (!context.skipRevalidation) revalidateTicketPaths(context.ticketId);

  return {
    success: true,
    data: {
      ticketId: context.ticketId,
      previousStatus: context.currentStatus,
      newStatus: mutation.newStatus,
      assignedTo: mutation.assignedTo,
    },
  };
}

const transitionDefinitions: TransitionDefinitions = {
  claim: {
    decision: ({ actor, currentStatus, ticket }) =>
      getTicketTransitionCapability(
        { status: currentStatus, assignedTo: ticket.assigned_to },
        viewerFromActor(actor),
        "claim",
      ),
    guard: (_context, decision) => transitionFailure(decision),
    mutate: async ({ actor, supabase, ticketId }) => {
      const technicianId = staffUserId(actor);
      const { data: success, error: rpcError } = await supabase.rpc("claim_ticket", {
        p_ticket_id: ticketId,
        p_technician_id: technicianId,
      });

      if (rpcError || !success) {
        if (rpcError) {
          console.error("claim_ticket RPC error:", rpcError);
        }

        return {
          error: rpcError?.message || "接單失敗或該案件已被其他技師接單",
          code: "CONCURRENCY_CONFLICT",
        };
      }

      return {
        newStatus: "in_progress",
        assignedTo: technicianId,
      };
    },
  },
  assign: {
    decision: ({ actor, currentStatus, ticket }) =>
      getTicketTransitionCapability(
        { status: currentStatus, assignedTo: ticket.assigned_to },
        viewerFromActor(actor),
        "assign",
      ),
    guard: ({ payload }, decision) => {
      if (decision.errorCode === "UNAUTHORIZED") {
        return { error: decision.transitionError, code: decision.errorCode };
      }

      if (!payload.technicianId) {
        return { error: "請選擇要指派的技師", code: "VALIDATION_FAILED" };
      }

      return transitionFailure(decision);
    },
    mutate: async ({ actor, currentStatus, payload, supabase, ticketId }) => {
      const { data: techProfile, error: techError } = await supabase
        .from("profiles")
        .select("id, user_role, display_name, is_active")
        .eq("id", payload.technicianId)
        .maybeSingle();

      if (techError || !techProfile || techProfile.user_role !== "technician" || !techProfile.is_active) {
        return {
          error: "所選使用者非有效技師",
          code: "VALIDATION_FAILED",
        };
      }

      const updateFailure = await updateTicketStatus(
        supabase,
        ticketId,
        {
          status: "in_progress",
          assigned_to: payload.technicianId,
        },
        currentStatus,
        {
          error: "指派技師失敗",
          code: "DATABASE_ERROR",
        },
      );
      if (updateFailure) return updateFailure;

      const techName = techProfile.display_name || `技師 (${payload.technicianId.slice(0, 8)})`;

      return {
        newStatus: "in_progress",
        assignedTo: payload.technicianId,
        note: {
          authorId: staffUserId(actor),
          content: `管理者已指派此單據給 ${techName}`,
        },
      };
    },
  },
  submit_closure: {
    decision: ({ actor, currentStatus, ticket }) =>
      getTicketTransitionCapability(
        { status: currentStatus, assignedTo: ticket.assigned_to },
        viewerFromActor(actor),
        "closure",
      ),
    guard: ({ payload }, decision) => {
      const decisionFailure = transitionFailure(decision);
      if (decisionFailure) return decisionFailure;

      if (payload.photosBase64.length === 0) {
        return {
          error: "結案需至少上傳 1 張完工證明照片",
          code: "VALIDATION_FAILED",
        };
      }

      if (payload.photosBase64.length > DEFAULT_MAX_PHOTOS) {
        return {
          error: `完工照片最多不可超過 ${DEFAULT_MAX_PHOTOS} 張`,
          code: "VALIDATION_FAILED",
        };
      }

      return null;
    },
    mutate: async ({ actor, currentStatus, payload, supabase, ticketId, ticket }) => {
      const photoResult = await storeTicketPhotos(supabase, {
        ticketId,
        phase: "closure",
        photosBase64: payload.photosBase64,
      });

      if (!photoResult.success) {
        return {
          error: photoResult.error ?? "結案照片上傳失敗",
          code: "PHOTO_UPLOAD_FAILED",
        };
      }

      const updateFailure = await updateTicketStatus(supabase, ticketId, { status: "completed" }, currentStatus, {
        error: "更新單據狀態失敗",
        code: "DATABASE_ERROR",
      });
      if (updateFailure) return updateFailure;

      return {
        newStatus: "completed",
        assignedTo: ticket.assigned_to,
        note: {
          authorId: staffUserId(actor),
          content: payload.summary?.trim()
            ? `已提交完工結案：${payload.summary.trim()}`
            : "技師已完成維修並提交結案照片",
        },
      };
    },
  },
  confirm_fix: {
    decision: ({ actor, currentStatus, ticket }) =>
      getReporterTransitionCapability(
        { status: currentStatus },
        reporterTransitionActor(actor, ticket.reporter_email),
        "confirmFix",
      ),
    guard: ({ payload }, decision) => {
      const decisionFailure = transitionFailure(decision);
      if (decisionFailure) return decisionFailure;

      if (payload.rating != null && (!Number.isInteger(payload.rating) || payload.rating < 1 || payload.rating > 5)) {
        return {
          error: "評分必須為 1 至 5 之間的整數",
          code: "VALIDATION_FAILED",
        };
      }

      return null;
    },
    mutate: async ({ actor, currentStatus, payload, supabase, ticketId, ticket }) => {
      const updatePayload: Record<string, unknown> = { status: "closed" };
      if (payload.rating != null) {
        updatePayload.rating = payload.rating;
        updatePayload.rated_at = new Date().toISOString();
      }

      const updateFailure = await updateTicketStatus(supabase, ticketId, updatePayload, currentStatus, {
        error: "操作失敗，請稍後再試",
        code: "DATABASE_ERROR",
      });
      if (updateFailure) return updateFailure;

      const authorId = actor.type === "admin" || actor.type === "technician" ? actor.userId : null;
      const ratingLabel = payload.rating != null ? `（評分：${payload.rating} 星）` : "";
      const noteContent =
        actor.type === "admin" || actor.type === "technician"
          ? `${staffTransitionLabel(actor)}已代通報人確認修復完成${ratingLabel}，報修單結案`
          : `通報人已確認修復完成${ratingLabel}，報修單結案`;

      return {
        newStatus: "closed",
        assignedTo: ticket.assigned_to,
        note: {
          authorId,
          content: noteContent,
        },
      };
    },
  },
  reopen: {
    decision: ({ actor, currentStatus, ticket }) =>
      getReporterTransitionCapability(
        { status: currentStatus },
        reporterTransitionActor(actor, ticket.reporter_email),
        "reopen",
      ),
    guard: ({ payload }, decision) => {
      if (decision.errorCode === "INVALID_PREVIOUS_STATUS") {
        return { error: decision.transitionError, code: decision.errorCode };
      }

      if (!payload.feedback.trim()) {
        return {
          error: "請輸入問題反饋說明",
          code: "VALIDATION_FAILED",
        };
      }

      return transitionFailure(decision);
    },
    mutate: async ({ actor, currentStatus, payload, supabase, ticketId, ticket }) => {
      const updateFailure = await updateTicketStatus(
        supabase,
        ticketId,
        {
          status: "in_progress",
          rating: null,
          rated_at: null,
        },
        currentStatus,
        {
          error: "操作失敗，請稍後再試",
          code: "DATABASE_ERROR",
        },
      );
      if (updateFailure) return updateFailure;

      return {
        newStatus: "in_progress",
        assignedTo: ticket.assigned_to,
        note: {
          authorId: actor.type === "admin" || actor.type === "technician" ? actor.userId : null,
          content: `通報人反映問題仍在，已重新開啟工單：${payload.feedback.trim()}`,
        },
      };
    },
  },
  return_to_pending: {
    decision: ({ actor, currentStatus, ticket }) =>
      getTicketTransitionCapability(
        { status: currentStatus, assignedTo: ticket.assigned_to },
        viewerFromActor(actor),
        "returnToPending",
      ),
    guard: (_context, decision) => transitionFailure(decision),
    mutate: async ({ actor, currentStatus, supabase, ticketId }) => {
      const updateFailure = await updateTicketStatus(
        supabase,
        ticketId,
        {
          status: "pending",
          assigned_to: null,
        },
        currentStatus,
        {
          error: "退回待處理失敗",
          code: "DATABASE_ERROR",
        },
      );
      if (updateFailure) return updateFailure;

      return {
        newStatus: "pending",
        assignedTo: null,
        note: {
          authorId: staffUserId(actor),
          content: "管理者已將此單據退回待處理狀態（清除指派技師）",
        },
      };
    },
  },
  cancel: {
    decision: ({ actor, currentStatus, ticket }) =>
      getTicketTransitionCapability(
        { status: currentStatus, assignedTo: ticket.assigned_to },
        viewerFromActor(actor),
        "cancel",
      ),
    guard: ({ payload }, decision) => {
      if (decision.errorCode === "UNAUTHORIZED") {
        return { error: decision.transitionError, code: decision.errorCode };
      }

      if (!payload.reason.trim()) {
        return {
          error: "請輸入取消原因",
          code: "VALIDATION_FAILED",
        };
      }

      return transitionFailure(decision);
    },
    mutate: async ({ actor, currentStatus, payload, supabase, ticketId, ticket }) => {
      const updateFailure = await updateTicketStatus(supabase, ticketId, { status: "cancelled" }, null, {
        error: "取消單據失敗",
        code: "DATABASE_ERROR",
      });
      if (updateFailure) return updateFailure;

      return {
        newStatus: "cancelled",
        assignedTo: ticket.assigned_to,
        note: {
          authorId: staffUserId(actor),
          content: `管理者已取消此單據，原因：${payload.reason.trim()}`,
        },
      };
    },
  },
};

/**
 * Deep module: Ticket Lifecycle State Machine
 * Shares the decision, guarded mutation, audit note, revalidation, and result path across transitions.
 */
export async function transitionTicket(
  supabase: SupabaseClient<Database>,
  options: TransitionTicketOptions,
): Promise<TransitionResult> {
  const { ticketId, actor, transition, skipRevalidation } = options;

  const { data: ticket, error: ticketError } = await supabase
    .from("tickets")
    .select("id, status, assigned_to, reporter_email")
    .eq("id", ticketId)
    .maybeSingle();

  if (ticketError || !ticket) {
    return {
      success: false,
      error: "找不到該報修單據",
      code: "NOT_FOUND",
    };
  }

  const definition = transitionDefinitions[transition] as TransitionDefinition<TransitionPayload>;
  const payload: TransitionPayload = options;

  return executeSharedTransition(
    {
      actor,
      currentStatus: ticket.status as TicketStatus,
      payload,
      skipRevalidation: Boolean(skipRevalidation),
      supabase,
      ticket,
      ticketId,
    },
    definition,
  );
}
