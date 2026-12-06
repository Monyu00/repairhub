"use client";

import { useState } from "react";

import { CalendarClock, Loader2, Pencil } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatTicketDate, getApplicationDateKey } from "@/lib/formatters";
import type { UserRole } from "@/lib/users/projection";
import { getSlaExtensionCapability } from "@/server/tickets/capabilities";
import type { TicketRecord } from "@/server/tickets/query";

import { clearSlaExtension, setSlaExtension } from "../_actions/ticket-actions";

interface SlaExtensionSectionProps {
  ticket: TicketRecord;
  userId: string | null;
  userRole: UserRole;
}

export function SlaExtensionSection({ ticket, userId, userRole }: SlaExtensionSectionProps) {
  const extension = ticket.slaExtension;
  const canManage = getSlaExtensionCapability(ticket, { role: userRole, userId }, "set").enabled;
  const canClear = getSlaExtensionCapability(ticket, { role: userRole, userId }, "clear").enabled;
  const [open, setOpen] = useState(false);
  const [deadline, setDeadline] = useState("");
  const [reason, setReason] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const openForm = () => {
    setDeadline(extension ? getApplicationDateKey(extension.deadline) : "");
    setReason(extension?.reason ?? "");
    setError(null);
    setOpen(true);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSubmitting) return;

    setIsSubmitting(true);
    setError(null);
    try {
      const result = await setSlaExtension(ticket.id, deadline, reason);
      if (result.success) {
        toast.success("已更新維修期限延長");
        setOpen(false);
      } else {
        setError(result.error ?? "更新維修期限延長失敗");
      }
    } catch (err) {
      console.error("Set SLA extension error:", err);
      setError("更新維修期限延長時發生網路錯誤");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleClear = async () => {
    if (isSubmitting) return;

    setIsSubmitting(true);
    setError(null);
    try {
      const result = await clearSlaExtension(ticket.id);
      if (result.success) {
        toast.success("已清除維修期限延長");
      } else {
        toast.error(result.error ?? "清除維修期限延長失敗");
      }
    } catch (err) {
      console.error("Clear SLA extension error:", err);
      toast.error("清除維修期限延長時發生網路錯誤");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Card className="shadow-2xs">
      <CardHeader className="border-border/50 border-b pb-3">
        <CardTitle className="flex items-center justify-between gap-2 text-base font-semibold">
          <span className="flex items-center gap-2">
            <CalendarClock className="text-warning-text size-4" />
            維修期限延長
          </span>
          {canManage && (
            <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={openForm}>
              <Pencil className="size-3.5" />
              {extension ? "更新" : "設定"}
            </Button>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 pt-4">
        {extension ? (
          <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground font-medium">新期限</dt>
              <dd className="text-foreground mt-1">{formatTicketDate(extension.deadline)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground font-medium">處理者</dt>
              <dd className="text-foreground mt-1">{extension.handler}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground font-medium">更新時間</dt>
              <dd className="text-foreground mt-1">{formatTicketDate(extension.updatedAt)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground font-medium">原因</dt>
              <dd className="text-foreground mt-1 whitespace-pre-wrap">{extension.reason}</dd>
            </div>
          </dl>
        ) : (
          <p className="bg-muted/20 text-muted-foreground rounded p-3 text-center text-xs italic">目前無維修期限延長</p>
        )}

        {canClear && extension && (
          <Button
            type="button"
            variant="destructive"
            size="sm"
            className="gap-1.5 text-xs"
            onClick={() => void handleClear()}
            disabled={isSubmitting}
          >
            {isSubmitting ? <Loader2 className="size-3.5 animate-spin" /> : null}
            清除延長
          </Button>
        )}

        {open && canManage && (
          <form onSubmit={handleSubmit} className="border-border/40 space-y-3 border-t pt-3">
            <div className="space-y-1.5">
              <label htmlFor="sla-extension-deadline" className="text-foreground text-xs font-semibold">
                新期限（Asia/Taipei 23:59）
              </label>
              <Input
                id="sla-extension-deadline"
                type="date"
                value={deadline}
                min={getApplicationDateKey(new Date(Date.now() + 86_400_000))}
                onChange={(event) => setDeadline(event.target.value)}
                disabled={isSubmitting}
                required
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="sla-extension-reason" className="text-foreground text-xs font-semibold">
                延長原因
              </label>
              <Textarea
                id="sla-extension-reason"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                rows={3}
                className="resize-none text-xs sm:text-sm"
                disabled={isSubmitting}
                required
              />
            </div>
            {error && (
              <p role="alert" className="text-destructive text-xs font-semibold">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)} disabled={isSubmitting}>
                取消
              </Button>
              <Button type="submit" size="sm" disabled={isSubmitting || !deadline || !reason.trim()}>
                {isSubmitting ? <Loader2 className="size-3.5 animate-spin" /> : null}
                儲存
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
