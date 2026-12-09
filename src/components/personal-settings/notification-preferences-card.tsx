"use client";

import { useState, useTransition } from "react";

import { toast } from "sonner";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { type MyProfile, updateNotificationPreferences } from "@/server/personal-settings/actions";
import {
  type NotificationChannelPreferences,
  type NotificationPreferenceKey,
  type NotificationPreferences,
  visibleNotificationPreferenceKeys,
} from "@/server/personal-settings/input";

interface NotificationOption {
  key: NotificationPreferenceKey;
  label: string;
  description: string;
}

const NOTIFICATION_OPTIONS: Record<NotificationPreferenceKey, NotificationOption> = {
  ownTicketStatus: {
    key: "ownTicketStatus",
    label: "我報修單據的狀態變更",
    description: "包含報修成功確認與你提出單據的後續狀態變更。",
  },
  assignedTicketStatus: {
    key: "assignedTicketStatus",
    label: "我負責的報修單據狀態變更",
    description: "包含被指派時與負責單據的後續狀態變更。",
  },
  subscribedNewTicket: {
    key: "subscribedNewTicket",
    label: "我訂閱類別的新報修",
    description: "你訂閱的 Category 有新 Ticket 時才會傳送通知。",
  },
  allTicketStatus: {
    key: "allTicketStatus",
    label: "所有報修單據狀態變更",
    description: "包含所有新報修與全部單據的狀態變更。",
  },
  overdue: {
    key: "overdue",
    label: "報修單逾期通知",
    description: "未完成單據超過維修期限時通知。",
  },
  slaExtended: {
    key: "slaExtended",
    label: "延長報修通知",
    description: "負責技師設定維修期限延長時通知。",
  },
};

const NOTIFICATION_CHANNELS: Array<{ key: keyof NotificationChannelPreferences; label: string }> = [
  { key: "inApp", label: "站內" },
  { key: "email", label: "Email" },
  { key: "discord", label: "Discord" },
];

interface NotificationPreferencesCardProps {
  profile: MyProfile;
  onSaved: (patch: Partial<MyProfile>) => void;
}

export function NotificationPreferencesCard({ profile, onSaved }: NotificationPreferencesCardProps) {
  const [preferences, setPreferences] = useState(profile.preferences);
  const [isPending, startTransition] = useTransition();
  const discordEnabled = profile.socialWebhook?.enabled === true;
  const categorySubscriptionText =
    profile.subscribedCategoryCount === 0
      ? "目前沒有訂閱 Category，請聯絡系統管理者設定。"
      : `你已訂閱 ${profile.subscribedCategoryCount} 個 Category。`;
  const visibleKeys = visibleNotificationPreferenceKeys(profile.role);
  const options = visibleKeys.map((key) => NOTIFICATION_OPTIONS[key]);

  const toggle = (key: NotificationPreferenceKey, channel: keyof NotificationChannelPreferences, value: boolean) => {
    const next: NotificationPreferences = {
      ...preferences,
      [key]: { ...preferences[key], [channel]: value },
    };
    setPreferences(next);

    startTransition(async () => {
      const result = await updateNotificationPreferences({
        items: Object.fromEntries(visibleKeys.map((itemKey) => [itemKey, next[itemKey]])),
      });
      if (!result.success) {
        setPreferences(preferences);
        toast.error("通知偏好儲存失敗", { description: result.error });
        return;
      }
      const saved = result.preferences ?? next;
      setPreferences(saved);
      onSaved({ preferences: saved });
      toast.success("通知偏好已儲存");
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>通知偏好</CardTitle>
        <CardDescription>選擇要啟用的事件通知，實際傳送會依站內、Email 與 Discord 的通道狀態進行。</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {options.map((option) => (
          <div
            className="border-border flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-end sm:justify-between sm:gap-4"
            key={option.key}
          >
            <div className="space-y-1">
              <p className="text-sm font-medium">{option.label}</p>
              <p className="text-muted-foreground text-xs" id={`pref-${option.key}-description`}>
                {option.key === "subscribedNewTicket"
                  ? `${categorySubscriptionText}${option.description}`
                  : option.description}
              </p>
            </div>
            <div className="grid grid-cols-3 gap-3 sm:w-56">
              {NOTIFICATION_CHANNELS.map((channel) => (
                <div className="flex flex-col items-center gap-2" key={channel.key}>
                  <Switch
                    id={`pref-${option.key}-${channel.key}`}
                    checked={
                      channel.key === "discord"
                        ? discordEnabled && preferences[option.key].discord
                        : preferences[option.key][channel.key]
                    }
                    onCheckedChange={(checked) => toggle(option.key, channel.key, checked)}
                    disabled={isPending || (channel.key === "discord" && !discordEnabled)}
                    aria-describedby={`pref-${option.key}-description`}
                  />
                  <label
                    className="text-muted-foreground text-xs font-medium"
                    htmlFor={`pref-${option.key}-${channel.key}`}
                  >
                    {channel.label}
                  </label>
                </div>
              ))}
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
