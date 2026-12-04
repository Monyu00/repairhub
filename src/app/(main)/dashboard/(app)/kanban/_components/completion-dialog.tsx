"use client";

import { useState } from "react";

import { CheckCircle2, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { PhotoUpload } from "@/components/photo-upload";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import type { TicketRecord } from "@/server/tickets/query";

import { submitClosure } from "../../tickets/[id]/_actions/ticket-actions";

interface CompletionDialogProps {
  ticket: TicketRecord | null;
  onClose: () => void;
  onCompleted: (ticketId: string) => void;
}

export function CompletionDialog({ ticket, onClose, onCompleted }: CompletionDialogProps) {
  const [photos, setPhotos] = useState<string[]>([]);
  const [summary, setSummary] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const close = () => {
    setPhotos([]);
    setSummary("");
    setErrorMsg(null);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticket) return;

    if (photos.length === 0) {
      setErrorMsg("完工需上傳至少 1 張照片");
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await submitClosure(ticket.id, summary, photos);
      if (result.success) {
        toast.success("已送出完工");
        onCompleted(ticket.id);
        close();
      } else {
        setErrorMsg(result.error ?? "送出完工失敗");
        toast.error(result.error ?? "送出完工失敗");
      }
    } catch (err) {
      console.error("Completion error:", err);
      toast.error("送出完工時發生錯誤，請稍後再試");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog
      open={!!ticket}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>送出完工</DialogTitle>
          <DialogDescription>
            {ticket ? `報修單 #${ticket.id.slice(0, 8)}` : null}：請上傳完工證明照片後送出。
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <PhotoUpload
            photos={photos}
            onChange={(updated) => {
              setPhotos(updated);
              if (updated.length > 0) setErrorMsg(null);
            }}
            maxPhotos={3}
            disabled={isSubmitting}
          />

          <div className="space-y-1.5">
            <label htmlFor="kanban-completion-summary" className="text-foreground text-xs font-semibold">
              完工說明與備註 (選填)
            </label>
            <Textarea
              id="kanban-completion-summary"
              placeholder="說明維修方式、更換零件或建議事項..."
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              rows={3}
              className="resize-none text-xs sm:text-sm"
              disabled={isSubmitting}
            />
          </div>

          {errorMsg && (
            <p role="alert" className="text-destructive text-xs font-semibold">
              {errorMsg}
            </p>
          )}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={close} disabled={isSubmitting}>
              取消
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />}
              <span>{isSubmitting ? "送出中..." : "送出完工"}</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
