"use client";

import { useCallback, useState } from "react";

import { toast } from "sonner";

import { submitClosure } from "@/app/(main)/dashboard/(app)/tickets/[id]/_actions/ticket-actions";

export function useCompletionForm(onSuccess?: (ticketId: string) => void) {
  const [photos, setPhotos] = useState<string[]>([]);
  const [summary, setSummary] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const updatePhotos = useCallback((updated: string[]) => {
    setPhotos(updated);
    if (updated.length > 0) setErrorMsg(null);
  }, []);

  const handleSubmit = async (ticketId: string, e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (photos.length === 0) {
      setErrorMsg("結案需上傳完工證明照片");
      toast.error("結案需上傳完工證明照片");
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await submitClosure(ticketId, summary, photos);
      if (result.success) {
        toast.success("已成功完成結案");
        onSuccess?.(ticketId);
      } else {
        setErrorMsg(result.error ?? "提交結案失敗");
        toast.error(result.error ?? "提交結案失敗");
      }
    } catch (err) {
      console.error("Closure error:", err);
      toast.error("提交結案時發生錯誤，請稍後再試");
    } finally {
      setIsSubmitting(false);
    }
  };

  const reset = useCallback(() => {
    setPhotos([]);
    setSummary("");
    setErrorMsg(null);
  }, []);

  return { photos, updatePhotos, summary, setSummary, isSubmitting, errorMsg, handleSubmit, reset };
}
