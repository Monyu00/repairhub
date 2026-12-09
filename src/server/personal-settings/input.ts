import { z } from "zod";

import { MAX_AVATAR_DATA_URL_CHARS } from "@/lib/storage/constants";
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

const NOTIFICATION_PREFERENCE_KEYS = [
  "ownTicketStatus",
  "assignedTicketStatus",
  "subscribedNewTicket",
  "allTicketStatus",
  "overdue",
  "slaExtended",
] as const satisfies readonly NotificationPreferenceKey[];

const NOTIFICATION_PREFERENCE_STORAGE_KEYS = {
  ownTicketStatus: "own_ticket_status",
  assignedTicketStatus: "assigned_ticket_status",
  subscribedNewTicket: "subscribed_new_ticket",
  allTicketStatus: "all_ticket_status",
  overdue: "overdue",
  slaExtended: "sla_extended",
} as const satisfies Record<NotificationPreferenceKey, string>;

const notificationPreferenceChannelsSchema = z.object({
  inApp: z.boolean(),
  email: z.boolean(),
  discord: z.boolean(),
});

/** 聯絡電話 / 分機：數字與 + # * - ( ) 空白，允許空值，長度上限 30（見 #152 驗證細節）。 */
const PHONE_PATTERN = /^[0-9+#*\-()\s]{0,30}$/;

export const profileInputSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(1, "顯示名稱 (Display Name) 為必填")
    .max(50, "顯示名稱 (Display Name) 長度不可超過 50 個字元"),
  department: z.string().trim().max(100, "所屬部門 / 單位長度不可超過 100 個字元"),
  phone: z
    .string()
    .trim()
    .regex(PHONE_PATTERN, "聯絡電話 / 分機僅能使用數字與 + # * - ( ) 與空白，且長度上限為 30 個字元"),
});

export const notificationPreferencesSchema = z.object({
  items: z.object({
    ownTicketStatus: notificationPreferenceChannelsSchema.optional(),
    assignedTicketStatus: notificationPreferenceChannelsSchema.optional(),
    subscribedNewTicket: notificationPreferenceChannelsSchema.optional(),
    allTicketStatus: notificationPreferenceChannelsSchema.optional(),
    overdue: notificationPreferenceChannelsSchema.optional(),
    slaExtended: notificationPreferenceChannelsSchema.optional(),
  }),
});

export const discordWebhookInputSchema = z.object({
  webhookUrl: z.string().max(2048, "Discord Webhook URL 過長"),
});

export const socialWebhookSwitchSchema = z.object({
  enabled: z.boolean(),
});

export const avatarInputSchema = z
  .object({
    imageDataUrl: z.string().min(1).max(MAX_AVATAR_DATA_URL_CHARS).optional(),
    remove: z.boolean().default(false),
  })
  .refine(
    (data) => {
      const hasUrl = Boolean(data.imageDataUrl);
      return !(hasUrl && data.remove);
    },
    {
      path: ["imageDataUrl"],
      message: "頭像只能選擇上傳或移除其中一種",
    },
  );

/** 通知偏好依角色顯示：只有維修技師能訂閱類別並接收新報修通知（見 enqueue_ticket_ready_notification）。 */
export function visibleNotificationPreferenceKeys(role: NotificationPreferenceRole): NotificationPreferenceKey[] {
  if (role === "technician") {
    return ["ownTicketStatus", "assignedTicketStatus", "subscribedNewTicket"];
  }
  if (role === "admin") {
    return ["ownTicketStatus", "allTicketStatus", "overdue", "slaExtended"];
  }
  return ["ownTicketStatus"];
}

/** 最後一位系統管理者不能自刪帳號，否則沒有人能再建立或管理帳號。 */
export function canDeleteOwnAccount(input: { role: UserRole | null; activeAdminCount: number }): boolean {
  return input.role !== "admin" || input.activeAdminCount > 1;
}

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "請輸入目前密碼"),
  newPassword: z.string().min(8, "新密碼長度至少需要 8 個字元"),
});

/** 表單版：UI 的確認欄比對在這裡，action 只收 changePasswordSchema 的兩欄。 */
export const changePasswordFormSchema = changePasswordSchema
  .extend({
    confirmPassword: z.string().min(8, "確認新密碼長度至少需要 8 個字元"),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "兩次輸入的密碼不一致。",
    path: ["confirmPassword"],
  });

/** 舊 flat key 是遷移前的 fallback；新 nested key 才能分 role、項目與通道。 */
export function resolveNotificationPreferences(
  role: NotificationPreferenceRole,
  value: unknown,
): NotificationPreferences {
  const raw = (value ?? {}) as Record<string, unknown>;
  const legacyStatus = raw.ticket_status !== false;
  const legacyNewTicket = raw.new_ticket !== false;
  const fallback = (key: NotificationPreferenceKey): NotificationChannelPreferences => {
    let enabled = legacyStatus;
    if (key === "subscribedNewTicket") {
      enabled = legacyNewTicket;
    } else if (key === "allTicketStatus") {
      enabled = legacyStatus && legacyNewTicket;
    }

    return { inApp: enabled, email: enabled, discord: enabled };
  };
  return NOTIFICATION_PREFERENCE_KEYS.reduce((preferences, key) => {
    const storageKey = NOTIFICATION_PREFERENCE_STORAGE_KEYS[key];
    const group = notificationPreferenceStorageGroup(key, role);
    const rolePreferences = raw[group];
    const stored = (rolePreferences as Record<string, unknown> | undefined)?.[storageKey];
    // Once a role has nested preferences, that role is authoritative; missing
    // keys must not silently resurrect legacy enabled defaults.
    const nestedAuthoritative = Boolean(rolePreferences && typeof rolePreferences === "object");

    preferences[key] = {
      inApp: readStoredChannel(stored, "in_app", nestedAuthoritative ? false : fallback(key).inApp),
      email: readStoredChannel(stored, "email", nestedAuthoritative ? false : fallback(key).email),
      discord: readStoredChannel(stored, "discord", nestedAuthoritative ? false : fallback(key).discord),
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

  for (const key of visibleNotificationPreferenceKeys(role)) {
    const item = items[key];
    if (!item) continue;
    const group = notificationPreferenceStorageGroup(key, role);
    const currentGroup = next[group];
    const existingGroup = (currentGroup && typeof currentGroup === "object" ? currentGroup : {}) as Record<
      string,
      Json | undefined
    >;
    next[group] = {
      ...existingGroup,
      [NOTIFICATION_PREFERENCE_STORAGE_KEYS[key]]: {
        in_app: item.inApp,
        email: item.email,
        discord: item.discord,
      },
    };
  }

  return next;
}

function notificationPreferenceRoleKey(role: NotificationPreferenceRole): "reporter" | "technician" | "admin" {
  if (role === "technician") return "technician";
  if (role === "admin") return "admin";
  return "reporter";
}

/** Own reported Tickets follow the Reporter recipient role even for Admin/Technician Accounts. */
function notificationPreferenceStorageGroup(
  key: NotificationPreferenceKey,
  role: NotificationPreferenceRole,
): "reporter" | "technician" | "admin" {
  return key === "ownTicketStatus" ? "reporter" : notificationPreferenceRoleKey(role);
}

function readStoredChannel(item: unknown, channel: string, fallback: boolean): boolean {
  if (!item || typeof item !== "object") return fallback;
  const value = (item as Record<string, unknown>)[channel];
  return typeof value === "boolean" ? value : fallback;
}
