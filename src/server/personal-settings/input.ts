import { z } from "zod";

import { MAX_AVATAR_DATA_URL_CHARS } from "@/lib/storage/constants";
import type { UserRole } from "@/lib/users/projection";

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
