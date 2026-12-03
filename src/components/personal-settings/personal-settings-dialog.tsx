"use client";

import { type ReactNode, useEffect, useState, useTransition } from "react";

import { X } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fetchMyProfile, type MyProfile } from "@/server/personal-settings/actions";

import { AccountSecurityCard } from "./account-security-card";
import { CurrentLoginInfoCard } from "./current-login-info-card";
import { DeleteAccountCard } from "./delete-account-card";
import { DiscordWebhookCard } from "./discord-webhook-card";
import { NotificationPreferencesCard } from "./notification-preferences-card";
import { PasskeyManagementCard } from "./passkey-management-card";
import { PersonalProfileForm } from "./personal-profile-form";

const PROFILE_TABS = [
  { value: "profile", label: "個人資料" },
  { value: "notifications", label: "通知偏好" },
  { value: "security", label: "帳號安全" },
] as const;

type ProfileTab = (typeof PROFILE_TABS)[number]["value"];

interface PersonalSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function PersonalSettingsDialog({ open, onOpenChange }: PersonalSettingsDialogProps) {
  const [profile, setProfile] = useState<MyProfile | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const [activeTab, setActiveTab] = useState<ProfileTab>("profile");
  const [hasUnsavedProfileChanges, setHasUnsavedProfileChanges] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [saveRequestCount, setSaveRequestCount] = useState(0);

  // 分頁切換會 unmount 子元件，子元件的 useState 只在 mount 時讀 profile；
  // 儲存後回寫快照，切走再切回才不會看到存檔前的舊值。
  const handleSaved = (patch: Partial<MyProfile>) => {
    setProfile((previous) => (previous ? { ...previous, ...patch } : previous));
  };

  useEffect(() => {
    if (!open) return;

    setActiveTab("profile");
    setHasUnsavedProfileChanges(false);
    setConfirmDiscard(false);
    setSaveRequestCount(0);
    startTransition(async () => {
      const result = await fetchMyProfile();
      setProfile(result.profile);
      // session 過期時 fetchMyProfile 只回 profile: null，不能讓對話框一直卡在骨架畫面。
      setLoadError(result.loadError ?? (result.profile ? null : "無法載入個人資料，請重新登入後再試"));
    });
  }, [open]);

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && hasUnsavedProfileChanges) {
      setConfirmDiscard(true);
      return;
    }

    onOpenChange(nextOpen);
  };

  const handleSaveAndClose = () => {
    onOpenChange(false);
  };

  let content: ReactNode;

  if (loadError) {
    content = (
      <Alert variant="destructive">
        <AlertTitle>無法載入個人設定</AlertTitle>
        <AlertDescription>{loadError}</AlertDescription>
      </Alert>
    );
  } else if (!profile) {
    content = (
      <div aria-live="polite" className="flex flex-col gap-3" role="status">
        <span className="sr-only">載入中…</span>
        <Skeleton className="h-9 w-full max-w-64" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  } else {
    content = (
      <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as ProfileTab)} className="gap-4">
        <TabsList className="h-9 p-1">
          {PROFILE_TABS.map((tab) => (
            <TabsTrigger className="px-3 text-xs" key={tab.value} value={tab.value}>
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent className="mt-0" value="profile">
          <PersonalProfileForm
            onDirtyChange={setHasUnsavedProfileChanges}
            onSaved={handleSaved}
            onSavedAndClosed={handleSaveAndClose}
            profile={profile}
            saveRequestCount={saveRequestCount}
          />
        </TabsContent>

        <TabsContent className="mt-0" value="notifications">
          <div className="flex flex-col gap-4">
            <NotificationPreferencesCard profile={profile} onSaved={handleSaved} />
            <DiscordWebhookCard profile={profile} onSaved={handleSaved} />
          </div>
        </TabsContent>

        <TabsContent className="mt-0" value="security">
          <div className="flex flex-col gap-4">
            <CurrentLoginInfoCard profile={profile} />
            <AccountSecurityCard mustChangePassword={profile.mustChangePassword} onSaved={handleSaved} />
            <PasskeyManagementCard />
            <DeleteAccountCard
              email={profile.email}
              disabled={profile.mustChangePassword || profile.isLastAdmin === true}
              disabledReason={
                profile.isLastAdmin ? "請先指派另一位啟用中的系統管理者，再刪除此帳號。" : "請先完成密碼變更。"
              }
            />
          </div>
        </TabsContent>
      </Tabs>
    );
  }

  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent
          aria-busy={!loadError && !profile}
          className="max-h-[calc(100dvh-2rem)] gap-0 overflow-y-auto sm:max-w-[680px]"
          showCloseButton={false}
        >
          <DialogClose asChild>
            <Button aria-label="關閉" className="absolute top-2 right-2" size="icon-sm" type="button" variant="ghost">
              <X />
            </Button>
          </DialogClose>
          <DialogHeader>
            <DialogTitle>個人設定</DialogTitle>
            <DialogDescription>管理你的個人資料、通知偏好與帳號安全。</DialogDescription>
          </DialogHeader>

          {content}
        </DialogContent>
      </Dialog>

      <AlertDialog onOpenChange={setConfirmDiscard} open={confirmDiscard}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>要放棄未儲存變更嗎？</AlertDialogTitle>
            <AlertDialogDescription>離開個人設定會丟失尚未儲存的資料。</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>繼續編輯</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                setConfirmDiscard(false);
                setSaveRequestCount((count) => count + 1);
              }}
            >
              儲存後離開
            </AlertDialogAction>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                setHasUnsavedProfileChanges(false);
                setConfirmDiscard(false);
                onOpenChange(false);
              }}
            >
              放棄變更並離開
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
