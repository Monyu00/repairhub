"use client";

import { useState } from "react";

import { CalendarClock, Loader2, Pencil } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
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
  const isPrivileged = userRole !== null;
  const canManage = getSlaExtensionCapability(ticket, { role: userRole, userId }, "set").enabled;
  const canClear = getSlaExtensionCapability(ticket, { role: userRole, userId }, "clear").enabled;
  const [open, setOpen] = useState(false);
  const [deadline, setDeadline] = useState("");
  const [reason, setReason] = useState("");
  const [wasSubmitted, setWasSubmitted] = useState(false);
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
    if (!deadline || !reason.trim()) {
      setWasSubmitted(true);
      return;
    }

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

  if (!isPrivileged) return null;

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
              <Pencil data-icon="inline-start" />
              {extension ? "更新" : "設定"}
            </Button>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 pt-4">
        {extension ? (
          <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground font-medium">新期限</dt>
              <dd className="text-foreground mt-1">{formatTicketDate(extension.deadline)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground font-medium">處理者</dt>
              <dd className="text-foreground mt-1">{extension.handlerName}</dd>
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
            {isSubmitting ? <Loader2 data-icon="inline-start" className="animate-spin" /> : null}
            清除延長
          </Button>
        )}

        {open && canManage && (
          <form onSubmit={handleSubmit} className="border-border/40 border-t pt-3">
            <FieldGroup className="gap-3">
              <Field className="gap-1.5" data-invalid={wasSubmitted && !deadline}>
                <FieldLabel htmlFor="sla-extension-deadline" className="text-xs font-semibold">
                  新期限（Asia/Taipei 23:59）
                </FieldLabel>
                <Input
                  id="sla-extension-deadline"
                  type="date"
                  value={deadline}
                  min={getApplicationDateKey(new Date(Date.now() + 86_400_000))}
                  onChange={(event) => setDeadline(event.target.value)}
                  disabled={isSubmitting}
                  required
                  aria-invalid={wasSubmitted && !deadline}
                  aria-describedby={wasSubmitted && !deadline ? "sla-extension-deadline-error" : undefined}
                />
                {wasSubmitted && !deadline && <FieldError id="sla-extension-deadline-error">請選擇未來日期</FieldError>}
              </Field>
              <Field className="gap-1.5" data-invalid={wasSubmitted && !reason.trim()}>
                <FieldLabel htmlFor="sla-extension-reason" className="text-xs font-semibold">
                  延長原因
                </FieldLabel>
                <Textarea
                  id="sla-extension-reason"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  rows={3}
                  className="resize-none text-xs sm:text-sm"
                  disabled={isSubmitting}
                  required
                  aria-invalid={wasSubmitted && !reason.trim()}
                  aria-describedby={wasSubmitted && !reason.trim() ? "sla-extension-reason-error" : undefined}
                />
                {wasSubmitted && !reason.trim() && (
                  <FieldError id="sla-extension-reason-error">請輸入延長原因</FieldError>
                )}
              </Field>
            </FieldGroup>
            {error && (
              <p role="alert" className="text-destructive mt-3 text-xs font-semibold">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)} disabled={isSubmitting}>
                取消
              </Button>
              <Button type="submit" size="sm" disabled={isSubmitting}>
                {isSubmitting ? <Loader2 data-icon="inline-start" className="animate-spin" /> : null}
                儲存
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
