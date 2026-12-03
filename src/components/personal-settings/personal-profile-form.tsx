"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";

import { Loader2, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { MAX_RAW_PHOTO_SIZE_BYTES } from "@/lib/storage/constants";
import { compressImage } from "@/lib/utils/compress-image";
import { type MyProfile, updateMyAvatar, updateMyProfile } from "@/server/personal-settings/actions";
import { profileInputSchema } from "@/server/personal-settings/input";

const ALLOWED_AVATAR_FILE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

type ProfileFormErrors = Partial<Record<"displayName" | "department" | "phone", string>>;

interface PersonalProfileFormProps {
  profile: MyProfile;
  onSaved: (patch: Partial<MyProfile>) => void;
  onDirtyChange?: (dirty: boolean) => void;
  onSavedAndClosed?: () => void;
  saveRequestCount?: number;
}

export function PersonalProfileForm({
  profile,
  onSaved,
  onDirtyChange,
  onSavedAndClosed,
  saveRequestCount = 0,
}: PersonalProfileFormProps) {
  const [values, setValues] = useState({
    displayName: profile.displayName ?? "",
    department: profile.department ?? "",
    phone: profile.phone ?? "",
  });
  const [errors, setErrors] = useState<ProfileFormErrors>({});
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [avatarPending, setAvatarPending] = useState(false);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const lastSaveRequestRef = useRef(0);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    if (!avatarFile) {
      setAvatarPreview(null);
      return;
    }

    const objectUrl = URL.createObjectURL(avatarFile);
    setAvatarPreview(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [avatarFile]);

  const profileDirty =
    values.displayName !== (profile.displayName ?? "") ||
    values.department !== (profile.department ?? "") ||
    values.phone !== (profile.phone ?? "") ||
    Boolean(avatarFile);

  useEffect(() => {
    onDirtyChange?.(profileDirty);
  }, [onDirtyChange, profileDirty]);

  const saveProfile = useCallback(
    ({ closeAfterSave }: { closeAfterSave: boolean }) => {
      const parsed = profileInputSchema.safeParse(values);
      if (!parsed.success) {
        const nextErrors: ProfileFormErrors = {};
        for (const issue of parsed.error.issues) {
          const field = issue.path[0];
          if (typeof field === "string" && !nextErrors[field as keyof ProfileFormErrors]) {
            nextErrors[field as keyof ProfileFormErrors] = issue.message;
          }
        }
        setErrors(nextErrors);
        return;
      }

      setErrors({});

      startTransition(async () => {
        const result = await updateMyProfile(parsed.data);
        if (!result.success) {
          toast.error("個人資料儲存失敗", { description: result.error });
          return;
        }

        // 空字串在 server 端會存成 NULL，快照跟著正規化，切換分頁回來才與 DB 一致。
        onSaved({
          ...parsed.data,
          department: parsed.data.department || null,
          phone: parsed.data.phone || null,
        });

        if (avatarFile) {
          try {
            const compressedAvatar = await compressImage(avatarFile, 256, 0.85);
            const avatarResult = await updateMyAvatar({ imageDataUrl: compressedAvatar.base64 });
            if (!avatarResult.success) {
              setAvatarError(avatarResult.error ?? "頭像更新失敗");
              toast.error("頭像更新失敗", { description: avatarResult.error });
              return;
            }
            setAvatarFile(null);
            if (avatarInputRef.current) avatarInputRef.current.value = "";
            onSaved({ avatarUrl: avatarResult.avatarUrl ?? null });
          } catch (error) {
            console.error("Failed to compress selected avatar:", error);
            setAvatarError("無法讀取選擇的圖片，請換一張試試");
            return;
          }
        }

        toast.success("個人資料已儲存");
        if (closeAfterSave) onSavedAndClosed?.();
      });
    },
    [avatarFile, onSaved, onSavedAndClosed, values],
  );

  useEffect(() => {
    if (saveRequestCount !== lastSaveRequestRef.current) {
      lastSaveRequestRef.current = saveRequestCount;
      saveProfile({ closeAfterSave: true });
    }
  }, [saveProfile, saveRequestCount]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    saveProfile({ closeAfterSave: false });
  };

  const updateAvatar = async () => {
    if (!avatarFile) return;

    setAvatarPending(true);
    setAvatarError(null);

    try {
      const compressedAvatar = await compressImage(avatarFile, 256, 0.85);
      const result = await updateMyAvatar({ imageDataUrl: compressedAvatar.base64 });

      if (!result.success) {
        setAvatarError(result.error ?? "頭像更新失敗");
        toast.error("頭像更新失敗", { description: result.error });
        return;
      }

      setAvatarFile(null);
      if (avatarInputRef.current) avatarInputRef.current.value = "";
      onSaved({ avatarUrl: result.avatarUrl ?? null });
      toast.success("頭像已儲存");
    } catch (error) {
      console.error("Failed to compress selected avatar:", error);
      setAvatarError("無法讀取選擇的圖片，請換一張試試");
    } finally {
      setAvatarPending(false);
    }
  };

  const removeAvatar = async () => {
    if (!profile.avatarUrl) return;

    setAvatarPending(true);
    setAvatarError(null);

    const result = await updateMyAvatar({ remove: true });
    setAvatarPending(false);

    if (!result.success) {
      setAvatarError(result.error ?? "頭像移除失敗");
      toast.error("頭像移除失敗", { description: result.error });
      return;
    }

    setAvatarFile(null);
    if (avatarInputRef.current) avatarInputRef.current.value = "";
    onSaved({ avatarUrl: null });
    toast.success("頭像已移除");
  };

  const handleAvatarFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    setAvatarError(null);

    if (!file) {
      setAvatarFile(null);
      return;
    }

    if (!ALLOWED_AVATAR_FILE_TYPES.has(file.type)) {
      setAvatarError("頭像只支援 JPG、PNG 或 WebP");
      setAvatarFile(null);
      event.target.value = "";
      return;
    }

    if (file.size > MAX_RAW_PHOTO_SIZE_BYTES) {
      setAvatarError("頭像大小不可超過 5MB");
      setAvatarFile(null);
      event.target.value = "";
      return;
    }

    setAvatarFile(file);
  };

  const avatarSrc = avatarPreview ?? profile.avatarUrl ?? undefined;
  const displayName = values.displayName.trim() || profile.displayName?.trim() || profile.email;
  const initials = displayName.trim().slice(0, 2).toUpperCase();

  return (
    <Card>
      <CardHeader>
        <CardTitle>個人資料</CardTitle>
        <CardDescription>這些資訊會顯示在你的報修單據與聯絡資訊中。</CardDescription>
      </CardHeader>
      <CardContent>
        <form noValidate className="flex flex-col gap-4" onSubmit={handleSubmit}>
          <FieldGroup className="gap-4">
            <Field data-invalid={Boolean(errors.displayName)}>
              <FieldLabel htmlFor="profile-display-name">顯示名稱 (Display Name)</FieldLabel>
              <Input
                id="profile-display-name"
                value={values.displayName}
                maxLength={50}
                onChange={(event) => setValues((prev) => ({ ...prev, displayName: event.target.value }))}
                placeholder="例如：張小明"
                disabled={isPending}
                aria-invalid={Boolean(errors.displayName)}
                aria-describedby={errors.displayName ? "profile-display-name-error" : undefined}
              />
              {errors.displayName && <FieldError id="profile-display-name-error">{errors.displayName}</FieldError>}
            </Field>

            <Field data-invalid={Boolean(errors.department)}>
              <FieldLabel htmlFor="profile-department">所屬部門 / 單位</FieldLabel>
              <Input
                id="profile-department"
                value={values.department}
                maxLength={100}
                onChange={(event) => setValues((prev) => ({ ...prev, department: event.target.value }))}
                placeholder="例如：總務處 事務組"
                disabled={isPending}
                aria-invalid={Boolean(errors.department)}
                aria-describedby={errors.department ? "profile-department-error" : undefined}
              />
              {errors.department && <FieldError id="profile-department-error">{errors.department}</FieldError>}
            </Field>

            <Field data-invalid={Boolean(errors.phone)}>
              <FieldLabel htmlFor="profile-phone">
                聯絡電話 / 分機 <span className="text-muted-foreground text-xs font-normal">（選填）</span>
              </FieldLabel>
              <Input
                id="profile-phone"
                value={values.phone}
                maxLength={30}
                onChange={(event) => setValues((prev) => ({ ...prev, phone: event.target.value }))}
                placeholder="例如：0912-345-678 或 #1234"
                disabled={isPending}
                aria-invalid={Boolean(errors.phone)}
                aria-describedby={["profile-phone-description", errors.phone ? "profile-phone-error" : null]
                  .filter(Boolean)
                  .join(" ")}
              />
              <FieldDescription id="profile-phone-description">
                僅能包含數字與 + - * # ( ) 字元，長度上限 30 字元。
              </FieldDescription>
              {errors.phone && <FieldError id="profile-phone-error">{errors.phone}</FieldError>}
            </Field>
          </FieldGroup>

          <Field data-invalid={Boolean(avatarError)} data-disabled={isPending}>
            <FieldLabel htmlFor="profile-avatar">頭像</FieldLabel>
            <div className="flex flex-wrap items-center gap-3">
              <Avatar size="lg">
                <AvatarImage src={avatarSrc} alt={displayName} />
                <AvatarFallback>{initials}</AvatarFallback>
              </Avatar>
              <div className="flex min-w-56 flex-1 flex-col gap-2 sm:min-w-64">
                <Input
                  id="profile-avatar"
                  ref={avatarInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleAvatarFileChange}
                  disabled={isPending}
                  aria-describedby={avatarError ? "profile-avatar-error" : undefined}
                  aria-invalid={Boolean(avatarError)}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void removeAvatar()}
                    disabled={avatarPending || !profile.avatarUrl}
                  >
                    <Trash2 data-icon="inline-start" />
                    移除頭像
                  </Button>
                  <Button
                    onClick={() => void updateAvatar()}
                    size="sm"
                    type="button"
                    disabled={avatarPending || !avatarFile}
                  >
                    更新頭像
                  </Button>
                  {avatarFile && <span className="text-muted-foreground text-xs">已選擇：{avatarFile.name}</span>}
                </div>
              </div>
            </div>
            <FieldDescription>
              支援 JPG、PNG、WebP，上限 5MB。頭像會在按下「更新頭像」時立即儲存並調整為 256px。
            </FieldDescription>
            {avatarError && <FieldError id="profile-avatar-error">{avatarError}</FieldError>}
          </Field>

          <div className="border-border bg-card sticky bottom-0 z-10 -mx-4 -mb-4 flex justify-end border-t p-4">
            <Button type="submit" disabled={isPending}>
              {isPending ? (
                <Loader2 data-icon="inline-start" className="animate-spin" />
              ) : (
                <Save data-icon="inline-start" />
              )}
              儲存個人資料
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
