"use client";

import { useState, useTransition } from "react";

import { toast } from "sonner";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { type MyProfile, updateNotificationPreferences } from "@/server/personal-settings/actions";
import { type NotificationPreferences, visibleNotificationPreferenceKeys } from "@/server/personal-settings/input";

interface NotificationOption {
  key: keyof NotificationPreferences;
  label: string;
  description: string;
}

const NOTIFICATION_OPTIONS: Record<keyof NotificationPreferences, NotificationOption> = {
  ticketStatus: {
    key: "ticketStatus",
    label: "我報修單據的狀態變更",
    description: "影響站內、Email 與 Discord（若已綁定）的事件通知資格。",
  },
  newTicket: {
    key: "newTicket",
    label: "我訂閱類別的新報修",
    description: "你訂閱的 Category 有新 Ticket 時才會傳送通知。",
  },
};

interface NotificationPreferencesCardProps {
  profile: MyProfile;
  onSaved: (patch: Partial<MyProfile>) => void;
}

export function NotificationPreferencesCard({ profile, onSaved }: NotificationPreferencesCardProps) {
  const [preferences, setPreferences] = useState(profile.preferences);
  const [isPending, startTransition] = useTransition();
  const categorySubscriptionText =
    profile.subscribedCategoryCount === 0
      ? "目前沒有訂閱 Category，請聯絡系統管理者設定。"
      : `你已訂閱 ${profile.subscribedCategoryCount} 個 Category。`;
  const options = visibleNotificationPreferenceKeys(profile.role).map((key) => NOTIFICATION_OPTIONS[key]);

  const toggle = (key: keyof NotificationPreferences, value: boolean) => {
    const next = { ...preferences, [key]: value };
    setPreferences(next);

    startTransition(async () => {
      const result = await updateNotificationPreferences(next);
      if (!result.success) {
        setPreferences(preferences);
        toast.error("通知偏好儲存失敗", { description: result.error });
        return;
      }
      onSaved({ preferences: next });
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
          <div className="border-border flex items-start justify-between gap-4 rounded-lg border p-3" key={option.key}>
            <div className="space-y-1">
              <label className="text-sm font-medium" htmlFor={`pref-${option.key}`}>
                {option.label}
              </label>
              <p className="text-muted-foreground text-xs" id={`pref-${option.key}-description`}>
                {option.key === "newTicket" ? `${categorySubscriptionText}${option.description}` : option.description}
              </p>
            </div>
            <Switch
              id={`pref-${option.key}`}
              checked={preferences[option.key]}
              onCheckedChange={(checked) => toggle(option.key, checked)}
              disabled={isPending}
              aria-describedby={`pref-${option.key}-description`}
            />
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
