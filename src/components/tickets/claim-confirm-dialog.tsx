"use client";

import { type MouseEvent, useState } from "react";

import { Loader2 } from "lucide-react";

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
import { formatTicketLocation } from "@/lib/formatters";
import type { TicketRecord } from "@/server/tickets/query";

interface ClaimConfirmDialogProps {
  ticket: TicketRecord | null;
  onConfirm: (ticketId: string) => Promise<{ success: boolean; error?: string | null }>;
  onClose: () => void;
}

export function ClaimConfirmDialog({ ticket, onConfirm, onClose }: ClaimConfirmDialogProps) {
  const [isClaiming, setIsClaiming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!ticket) return null;

  const handleConfirm = async (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    if (isClaiming) return;

    setIsClaiming(true);
    setError(null);

    const result = await onConfirm(ticket.id);
    setIsClaiming(false);

    if (result.success) {
      onClose();
      return;
    }

    setError(result.error ?? "接單失敗或已被其他技師接單");
  };

  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open && !isClaiming) onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>確認接單？</AlertDialogTitle>
          <AlertDialogDescription>
            案件 #{ticket.id.slice(0, 8)}：{ticket.category.name}，
            {formatTicketLocation(ticket, { includeFloor: true })}。接單後將由你負責維修。
          </AlertDialogDescription>
        </AlertDialogHeader>

        {error && (
          <div role="alert" className="bg-destructive/10 text-destructive rounded-md p-3 text-xs">
            {error}
          </div>
        )}

        <AlertDialogFooter>
          <AlertDialogCancel disabled={isClaiming}>取消</AlertDialogCancel>
          <AlertDialogAction disabled={isClaiming} onClick={handleConfirm}>
            {isClaiming && <Loader2 data-icon="inline-start" />}
            {isClaiming ? "接單中..." : "確認接單"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
