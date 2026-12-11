"use client";

import { useRef, useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import {
  CheckCircle2Icon,
  Loader2Icon,
  MailIcon,
  MessageSquareWarningIcon,
  RotateCcwIcon,
  StarIcon,
} from "lucide-react";

import { TurnstileWidget, type TurnstileWidgetHandle } from "@/components/turnstile/turnstile-widget";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { TURNSTILE_ERROR_MESSAGE } from "@/lib/turnstile";
import { cn } from "@/lib/utils";

import { confirmFix, reopenTicket } from "../_actions/track-actions";

type ActionType = "confirm" | "reopen";

interface ReporterActionsProps {
  ticketId: string;
  canConfirmFix: boolean;
  canReopen: boolean;
}

const RATING_LABELS: Record<number, string> = {
  1: "非常不滿意",
  2: "不滿意",
  3: "普通",
  4: "滿意",
  5: "非常滿意",
};

export function ReporterActions({ ticketId, canConfirmFix, canReopen }: ReporterActionsProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [actionType, setActionType] = useState<ActionType>("confirm");
  const [email, setEmail] = useState("");
  const [feedback, setFeedback] = useState("");
  const [rating, setRating] = useState<number | null>(null);
  const [hoverRating, setHoverRating] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const turnstileRef = useRef<TurnstileWidgetHandle | null>(null);

  function openDialog(type: ActionType) {
    setActionType(type);
    setEmail("");
    setFeedback("");
    setError(null);
    setSuccess(false);
    setCaptchaToken(null);
    setDialogOpen(true);
  }

  function handleSubmit() {
    if (!captchaToken) {
      setError(TURNSTILE_ERROR_MESSAGE);
      return;
    }

    setError(null);

    startTransition(async () => {
      try {
        let result: { success: boolean; error?: string };

        if (actionType === "confirm") {
          result = await confirmFix(ticketId, email, captchaToken, rating ?? undefined);
        } else {
          result = await reopenTicket(ticketId, email, captchaToken, feedback);
        }

        if (result.success) {
          setSuccess(true);
          // Refresh the page data after a brief delay so user sees success state
          setTimeout(() => {
            setDialogOpen(false);
            router.refresh();
          }, 1500);
        } else {
          setError(result.error ?? "操作失敗，請稍後再試");
        }
      } catch {
        setError("操作失敗，請稍後再試");
      } finally {
        setCaptchaToken(null);
        turnstileRef.current?.reset();
      }
    });
  }

  const isConfirm = actionType === "confirm";
  const activeRating = hoverRating ?? rating;

  return (
    <>
      <div className="space-y-4">
        <div>
          <h2 className="text-foreground text-sm font-semibold">維修驗收</h2>
          <p className="text-muted-foreground mt-0.5 text-xs">技師已完成維修，請確認問題是否已解決。</p>
        </div>

        {/* 5-star Rating selector (Optional) */}
        <div className="border-border/60 bg-muted/30 space-y-2 rounded-lg border p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-foreground text-xs font-medium">維修服務評分（選填）</span>
            <span className="text-muted-foreground text-xs transition-colors">
              {activeRating ? `${activeRating} 星 - ${RATING_LABELS[activeRating]}` : "點選星星評分"}
            </span>
          </div>

          <fieldset className="m-0 flex items-center gap-1.5 border-0 p-0" aria-label="服務評分星等選擇">
            {[1, 2, 3, 4, 5].map((star) => {
              const isFilled = (activeRating ?? 0) >= star;
              return (
                <button
                  key={star}
                  type="button"
                  onClick={() => setRating((prev) => (prev === star ? null : star))}
                  onMouseEnter={() => setHoverRating(star)}
                  onMouseLeave={() => setHoverRating(null)}
                  className="group focus-visible:ring-ring rounded p-1 transition-transform hover:scale-110 focus-visible:ring-1 focus-visible:outline-hidden"
                  aria-label={`${star} 星 - ${RATING_LABELS[star]}`}
                  aria-pressed={rating === star}
                >
                  <StarIcon
                    className={cn(
                      "size-6 transition-colors",
                      isFilled
                        ? "fill-warning text-warning"
                        : "text-muted-foreground/30 group-hover:text-warning-text fill-transparent",
                    )}
                  />
                </button>
              );
            })}
            {rating !== null && (
              <button
                type="button"
                onClick={() => setRating(null)}
                className="text-muted-foreground hover:text-foreground ml-2 text-xs underline"
              >
                清除
              </button>
            )}
          </fieldset>
        </div>

        <div className="flex gap-3">
          <Button className="flex-1" onClick={() => openDialog("confirm")} disabled={!canConfirmFix}>
            <CheckCircle2Icon className="mr-1.5 size-4" />
            確認修復
          </Button>
          <Button className="flex-1" variant="outline" onClick={() => openDialog("reopen")} disabled={!canReopen}>
            <RotateCcwIcon className="mr-1.5 size-4" />
            問題仍在
          </Button>
        </div>
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{isConfirm ? "確認修復" : "問題仍在"}</DialogTitle>
            <DialogDescription>
              {isConfirm ? "確認後此報修單將結案，無法再次開啟。" : "回報問題仍在，工單將退回維修中，技師會繼續處理。"}
            </DialogDescription>
          </DialogHeader>

          {success ? (
            <div className="flex flex-col items-center gap-2 py-4 text-center">
              <CheckCircle2Icon className="text-success-text size-10" />
              <p className="text-foreground font-medium">
                {isConfirm ? "已確認修復，報修單已結案" : "已回報問題，工單已退回維修中"}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Rating reminder in confirmation dialog */}
              {isConfirm && (
                <div className="border-border/60 bg-muted/40 flex items-center justify-between rounded-md border px-3 py-2 text-xs">
                  <span className="text-muted-foreground">服務評分</span>
                  {rating ? (
                    <span className="text-foreground flex items-center gap-1 font-medium">
                      <StarIcon className="fill-warning text-warning size-3.5" />
                      {rating} 星（{RATING_LABELS[rating]}）
                    </span>
                  ) : (
                    <span className="text-muted-foreground/70 italic">未評分（選填）</span>
                  )}
                </div>
              )}

              {/* Email verification */}
              <div className="space-y-2">
                <label htmlFor="reporter-email" className="text-foreground text-sm font-medium">
                  <MailIcon className="text-muted-foreground mr-1.5 inline-block size-4" />
                  驗證身分
                </label>
                <Input
                  id="reporter-email"
                  type="email"
                  spellCheck={false}
                  placeholder="請輸入報修時使用的電子郵件"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={isPending}
                />
                <p className="text-muted-foreground text-xs">請輸入您提交報修時使用的 Email 以驗證身分。</p>
              </div>

              {/* Feedback for reopen only */}
              {!isConfirm && (
                <div className="space-y-2">
                  <label htmlFor="reopen-feedback" className="text-foreground text-sm font-medium">
                    <MessageSquareWarningIcon className="text-muted-foreground mr-1.5 inline-block size-4" />
                    反饋說明
                  </label>
                  <Textarea
                    id="reopen-feedback"
                    placeholder="請描述問題仍在的情況，例如：「仍會漏水」"
                    value={feedback}
                    onChange={(e) => setFeedback(e.target.value)}
                    disabled={isPending}
                    rows={3}
                  />
                </div>
              )}

              <TurnstileWidget ref={turnstileRef} onSuccess={setCaptchaToken} onExpire={() => setCaptchaToken(null)} />

              {/* Error display */}
              {error && (
                <div
                  role="alert"
                  className="border-destructive/30 bg-destructive/5 text-foreground rounded-lg border px-3 py-2 text-sm"
                >
                  {error}
                </div>
              )}
            </div>
          )}

          {!success && (
            <DialogFooter>
              <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={isPending}>
                取消
              </Button>
              <Button onClick={handleSubmit} disabled={isPending} variant={isConfirm ? "default" : "destructive"}>
                {isPending && (
                  <>
                    <Loader2Icon className="mr-1.5 size-4 animate-spin" />
                    處理中…
                  </>
                )}
                {!isPending && isConfirm && "確認修復"}
                {!isPending && !isConfirm && "回報問題仍在"}
              </Button>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
