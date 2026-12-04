"use client";

import { useEffect } from "react";

import { CheckCircle2 } from "lucide-react";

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
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useCompletionForm } from "@/hooks/use-completion-form";
import type { TicketRecord } from "@/server/tickets/query";

interface CompletionDialogProps {
  ticket: TicketRecord | null;
  onClose: () => void;
  onCompleted: (ticketId: string) => void;
}

export function CompletionDialog({ ticket, onClose, onCompleted }: CompletionDialogProps) {
  const { photos, updatePhotos, summary, setSummary, isSubmitting, errorMsg, handleSubmit, reset } = useCompletionForm(
    (ticketId) => {
      onCompleted(ticketId);
      onClose();
    },
  );

  useEffect(() => {
    if (!ticket) reset();
  }, [ticket, reset]);

  return (
    <Dialog
      open={!!ticket}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>送出完工</DialogTitle>
          <DialogDescription>
            {ticket ? `報修單 #${ticket.id.slice(0, 8)}` : null}：請上傳完工證明照片後送出。
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            if (ticket) void handleSubmit(ticket.id, e);
          }}
          className="flex flex-col gap-4"
        >
          <FieldGroup className="gap-4">
            <Field>
              <PhotoUpload photos={photos} onChange={updatePhotos} maxPhotos={3} disabled={isSubmitting} />
            </Field>

            <Field>
              <FieldLabel htmlFor="kanban-completion-summary">完工說明與備註 (選填)</FieldLabel>
              <Textarea
                id="kanban-completion-summary"
                placeholder="說明維修方式、更換零件或建議事項..."
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                rows={3}
                className="resize-none text-xs sm:text-sm"
                disabled={isSubmitting}
              />
            </Field>
          </FieldGroup>

          {errorMsg && (
            <p role="alert" className="text-destructive text-xs font-semibold">
              {errorMsg}
            </p>
          )}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={isSubmitting}>
              取消
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Spinner data-icon="inline-start" /> : <CheckCircle2 data-icon="inline-start" />}
              <span>{isSubmitting ? "送出中..." : "送出完工"}</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
