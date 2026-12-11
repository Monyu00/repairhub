import { z } from "zod";

import type { Json } from "@/lib/supabase/database.types";
import type { UserRole } from "@/lib/users/projection";

export interface NotificationPreferences {
  ownTicketStatus: NotificationChannelPreferences;
  assignedTicketStatus: NotificationChannelPreferences;
  subscribedNewTicket: NotificationChannelPreferences;
  allTicketStatus: NotificationChannelPreferences;
  overdue: NotificationChannelPreferences;
  slaExtended: NotificationChannelPreferences;
}

export interface NotificationChannelPreferences {
  inApp: boolean;
  email: boolean;
  discord: boolean;
}

export interface NotificationPreferenceUpdate {
  items: Partial<Record<NotificationPreferenceKey, NotificationChannelPreferences>>;
}

export type NotificationPreferenceKey =
  | "ownTicketStatus"
  | "assignedTicketStatus"
  | "subscribedNewTicket"
  | "allTicketStatus"
  | "overdue"
  | "slaExtended";

export type NotificationPreferenceRole = UserRole | "reporter" | null;

type NotificationPreferenceGroup = "reporter" | "technician" | "admin";
type NotificationPreferenceFallback = "ticketStatus" | "newTicket" | "ticketStatusAndNewTicket";

export interface NotificationPreferenceCatalogEntry {
  readonly key: NotificationPreferenceKey;
  readonly storageKey: string;
  /** Which nested group owns the storage key. ownTicketStatus always lives in reporter. */
  readonly group: "reporter" | "currentRole";
  /** Role groups that see this item in the UI and may merge into it. */
  readonly visibleFor: readonly NotificationPreferenceGroup[];
  /** Which legacy flat key(s) back this item when no nested group exists yet. */
  readonly fallback: NotificationPreferenceFallback;
}

function catalogEntry(entry: NotificationPreferenceCatalogEntry): NotificationPreferenceCatalogEntry {
  return Object.freeze({ ...entry, visibleFor: Object.freeze([...entry.visibleFor]) });
}

/** 通知偏好的單一事實來源：role → item → storage key 與 legacy fallback 規則都從這裡推導。 */
export const NOTIFICATION_PREFERENCE_CATALOG: readonly NotificationPreferenceCatalogEntry[] = Object.freeze([
  catalogEntry({
    key: "ownTicketStatus",
    storageKey: "own_ticket_status",
    group: "reporter",
    visibleFor: ["reporter", "technician", "admin"],
    fallback: "ticketStatus",
  }),
  catalogEntry({
    key: "assignedTicketStatus",
    storageKey: "assigned_ticket_status",
    group: "currentRole",
    visibleFor: ["technician"],
    fallback: "ticketStatus",
  }),
  catalogEntry({
    key: "subscribedNewTicket",
    storageKey: "subscribed_new_ticket",
    group: "currentRole",
    visibleFor: ["technician"],
    fallback: "newTicket",
  }),
  catalogEntry({
    key: "allTicketStatus",
    storageKey: "all_ticket_status",
    group: "currentRole",
    visibleFor: ["admin"],
    fallback: "ticketStatusAndNewTicket",
  }),
  catalogEntry({
    key: "overdue",
    storageKey: "overdue",
    group: "currentRole",
    visibleFor: ["admin"],
    fallback: "ticketStatus",
  }),
  catalogEntry({
    key: "slaExtended",
    storageKey: "sla_extended",
    group: "currentRole",
    visibleFor: ["admin"],
    fallback: "ticketStatus",
  }),
]);

const notificationPreferenceChannelsSchema = z.object({
  inApp: z.boolean(),
  email: z.boolean(),
  discord: z.boolean(),
});

const notificationPreferenceItemsShape = NOTIFICATION_PREFERENCE_CATALOG.reduce(
  (shape, entry) => {
    shape[entry.key] = notificationPreferenceChannelsSchema.optional();
    return shape;
  },
  {} as Record<NotificationPreferenceKey, z.ZodOptional<typeof notificationPreferenceChannelsSchema>>,
);

export const notificationPreferencesSchema = z.object({
  items: z.object(notificationPreferenceItemsShape),
});

function notificationPreferenceRoleGroup(role: NotificationPreferenceRole): NotificationPreferenceGroup {
  if (role === "technician") return "technician";
  if (role === "admin") return "admin";
  return "reporter";
}

function storageGroupFor(entry: NotificationPreferenceCatalogEntry, role: NotificationPreferenceRole) {
  return entry.group === "reporter" ? "reporter" : notificationPreferenceRoleGroup(role);
}

const LEGACY_FALLBACKS: Record<
  NotificationPreferenceFallback,
  (legacy: { ticketStatus: boolean; newTicket: boolean }) => boolean
> = {
  ticketStatus: (legacy) => legacy.ticketStatus,
  newTicket: (legacy) => legacy.newTicket,
  ticketStatusAndNewTicket: (legacy) => legacy.ticketStatus && legacy.newTicket,
};

/** 通知偏好依角色顯示：只有維修技師能訂閱類別並接收新報修通知（見 enqueue_ticket_ready_notification）。 */
export function visibleNotificationPreferenceKeys(role: NotificationPreferenceRole): NotificationPreferenceKey[] {
  const group = notificationPreferenceRoleGroup(role);
  return NOTIFICATION_PREFERENCE_CATALOG.filter((entry) => entry.visibleFor.includes(group)).map((entry) => entry.key);
}

/** 舊 flat key 是遷移前的 fallback；新 nested key 才能分 role、項目與通道。 */
export function resolveNotificationPreferences(
  role: NotificationPreferenceRole,
  value: unknown,
): NotificationPreferences {
  const raw = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const legacy = {
    ticketStatus: raw.ticket_status !== false,
    newTicket: raw.new_ticket !== false,
  };
  return NOTIFICATION_PREFERENCE_CATALOG.reduce((preferences, entry) => {
    const group = storageGroupFor(entry, role);
    const rolePreferences = raw[group];
    const stored = (rolePreferences as Record<string, unknown> | undefined)?.[entry.storageKey];
    // Once a role has nested preferences, that role is authoritative; missing
    // keys must not silently resurrect legacy enabled defaults.
    const nestedAuthoritative = Boolean(rolePreferences && typeof rolePreferences === "object");
    const fallback = nestedAuthoritative ? false : LEGACY_FALLBACKS[entry.fallback](legacy);

    preferences[entry.key] = {
      inApp: readStoredChannel(stored, "in_app", fallback),
      email: readStoredChannel(stored, "email", fallback),
      discord: readStoredChannel(stored, "discord", fallback),
    };

    return preferences;
  }, {} as NotificationPreferences);
}

export function mergeNotificationPreferences(
  value: unknown,
  role: NotificationPreferenceRole,
  items: Partial<Record<NotificationPreferenceKey, NotificationChannelPreferences>>,
): Record<string, Json | undefined> {
  const raw = (value && typeof value === "object" ? value : {}) as Record<string, Json | undefined>;
  const next = { ...raw };
  const visibleKeys = new Set(visibleNotificationPreferenceKeys(role));

  for (const entry of NOTIFICATION_PREFERENCE_CATALOG) {
    if (!visibleKeys.has(entry.key)) continue;
    const item = items[entry.key];
    if (!item) continue;
    const group = storageGroupFor(entry, role);
    const currentGroup = next[group];
    const existingGroup = (currentGroup && typeof currentGroup === "object" ? currentGroup : {}) as Record<
      string,
      Json | undefined
    >;
    next[group] = {
      ...existingGroup,
      [entry.storageKey]: {
        in_app: item.inApp,
        email: item.email,
        discord: item.discord,
      },
    };
  }

  return next;
}

function readStoredChannel(item: unknown, channel: string, fallback: boolean): boolean {
  if (!item || typeof item !== "object") return fallback;
  const value = (item as Record<string, unknown>)[channel];
  return typeof value === "boolean" ? value : fallback;
}
