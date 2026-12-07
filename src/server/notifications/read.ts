import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";

export type NotificationReadAdapter = SupabaseClient<Database>;

const EVENT_TYPES = [
  "new_ticket",
  "assigned",
  "pending",
  "in_progress",
  "completed",
  "closed",
  "cancelled",
  "ticket_overdue",
  "ticket_sla_extended",
] as const;

export type NotificationEventType = (typeof EVENT_TYPES)[number];

export interface NotificationTicketSummary {
  category: string;
  building: string;
  space: string | null;
  description: string;
}

export interface NotificationItem {
  id: string;
  ticketId: string;
  eventType: NotificationEventType;
  isRead: boolean;
  createdAt: string;
  ticket: NotificationTicketSummary | null;
}

export interface NotificationsResult {
  notifications: NotificationItem[];
  unreadCount: number;
}

export interface MarkNotificationResult {
  success: boolean;
  ticketId?: string;
}

const MAX_NOTIFICATIONS = 20;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function parseNotification(row: unknown): NotificationItem | null {
  if (typeof row !== "object" || row === null) return null;
  const value = row as Record<string, unknown>;
  if (
    typeof value.id !== "string" ||
    typeof value.ticket_id !== "string" ||
    typeof value.event_type !== "string" ||
    !EVENT_TYPES.includes(value.event_type as NotificationEventType) ||
    typeof value.is_read !== "boolean" ||
    typeof value.created_at !== "string"
  ) {
    return null;
  }

  return {
    id: value.id,
    ticketId: value.ticket_id,
    eventType: value.event_type as NotificationEventType,
    isRead: value.is_read,
    createdAt: value.created_at,
    ticket: parseTicketSummary(value.ticket),
  };
}

function parseTicketSummary(row: unknown): NotificationTicketSummary | null {
  if (typeof row !== "object" || row === null) return null;
  const value = row as Record<string, unknown>;
  if (typeof value.category !== "object" || value.category === null) return null;

  const category = value.category as Record<string, unknown>;
  const space = value.space as Record<string, unknown> | null;
  const building = value.building as Record<string, unknown> | null;
  const spaceBuilding =
    space && typeof space.building === "object" && space.building !== null
      ? (space.building as Record<string, unknown>)
      : null;
  let buildingName: string | null = null;
  if (building && typeof building.name === "string") {
    buildingName = building.name;
  } else if (spaceBuilding && typeof spaceBuilding.name === "string") {
    buildingName = spaceBuilding.name;
  }

  if (typeof category.name !== "string" || buildingName === null || typeof value.description !== "string") {
    return null;
  }

  const spaceName = space && typeof space.name === "string" ? space.name : null;

  return {
    category: category.name,
    building: buildingName,
    space: spaceName,
    description: value.description,
  };
}

export async function getNotifications(adapter: NotificationReadAdapter, userId: string): Promise<NotificationsResult> {
  const empty = { notifications: [], unreadCount: 0 };
  if (!UUID_PATTERN.test(userId)) return empty;

  const [listResult, unreadResult] = await Promise.all([
    adapter
      .from("notifications")
      .select(
        "id,ticket_id,event_type,is_read,created_at,ticket:tickets!notifications_ticket_id_fkey(description,category:categories!tickets_category_id_fkey(name),building:buildings!tickets_building_id_fkey(name),space:spaces!tickets_space_id_fkey(name,building:buildings(name)))",
      )
      .eq("recipient_id", userId)
      .order("created_at", { ascending: false })
      .range(0, MAX_NOTIFICATIONS - 1),
    adapter
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("recipient_id", userId)
      .eq("is_read", false),
  ]);

  if (listResult.error || unreadResult.error) {
    console.error("getNotifications error:", listResult.error ?? unreadResult.error);
    return empty;
  }

  const notifications = (listResult.data ?? []).map(parseNotification);
  if (notifications.some((notification) => notification === null) || typeof unreadResult.count !== "number") {
    console.error("getNotifications received malformed data");
    return empty;
  }

  return {
    notifications: notifications as NotificationItem[],
    unreadCount: unreadResult.count,
  };
}

export async function markNotificationReadForUser(
  adapter: NotificationReadAdapter,
  userId: string,
  notificationId: string,
): Promise<MarkNotificationResult> {
  if (!UUID_PATTERN.test(userId) || !UUID_PATTERN.test(notificationId)) return { success: false };

  const { data, error } = await adapter
    .from("notifications")
    .update({ is_read: true })
    .eq("id", notificationId)
    .eq("recipient_id", userId)
    .select("ticket_id")
    .single();

  if (error || !data || typeof data !== "object" || !UUID_PATTERN.test(data.ticket_id)) {
    console.error("markNotificationReadForUser failed:", error ?? new Error("Malformed notification data"));
    return { success: false };
  }

  return { success: true, ticketId: data.ticket_id };
}

export async function markAllNotificationsReadForUser(
  adapter: NotificationReadAdapter,
  userId: string,
): Promise<MarkNotificationResult> {
  if (!UUID_PATTERN.test(userId)) return { success: false };

  const { error } = await adapter
    .from("notifications")
    .update({ is_read: true })
    .eq("recipient_id", userId)
    .eq("is_read", false);

  if (error) {
    console.error("markAllNotificationsReadForUser failed:", error);
    return { success: false };
  }

  return { success: true };
}
