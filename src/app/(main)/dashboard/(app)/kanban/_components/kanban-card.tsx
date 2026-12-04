import { useState } from "react";

import Link from "next/link";

import { Calendar, CheckCircle2, Hand, Mail, MapPin, MessageSquare, Phone, User } from "lucide-react";

import { TicketStatusBadge } from "@/components/tickets/ticket-status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { formatTicketDate, formatTicketLocation } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import type { TicketRecord } from "@/server/tickets/query";

interface KanbanCardProps {
  ticket: TicketRecord;
  canViewReporter: boolean;
  showStatus?: boolean;
  showHandleSpace?: boolean;
  returnTo?: string;
  onClaim?: (ticket: TicketRecord) => void | Promise<void>;
  onSendCompletion?: (ticket: TicketRecord) => void;
  hideActionsOnDesktop?: boolean;
}

export function KanbanCard({
  ticket,
  canViewReporter,
  showStatus = false,
  showHandleSpace = false,
  returnTo,
  onClaim,
  onSendCompletion,
  hideActionsOnDesktop = false,
}: KanbanCardProps) {
  const formattedDate = ticket.createdAt ? formatTicketDate(ticket.createdAt) : "-";
  const returnToSuffix = returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : "";
  const detailHref = `/dashboard/tickets/${ticket.id}${returnToSuffix}`;

  return (
    <Card className="group hover:border-primary/40 focus-within:border-primary/40 relative shadow-2xs transition-colors">
      <Link
        href={detailHref}
        aria-hidden="true"
        tabIndex={-1}
        className="focus-visible:ring-ring absolute inset-0 z-0 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-inset"
      />
      <CardContent className={cn("space-y-3 p-4", showHandleSpace && "pl-9")}>
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-1">
            <Link
              href={detailHref}
              aria-label={`查看報修單 ${ticket.id.slice(0, 8)}`}
              className="focus-visible:ring-ring text-muted-foreground group-hover:text-primary relative z-10 rounded-sm font-mono text-xs font-semibold transition-colors outline-none focus-visible:ring-2"
            >
              #{ticket.id.slice(0, 8)}
            </Link>
            <span className="text-foreground block text-xs font-medium">{ticket.category.name}</span>
          </div>

          <div className="relative z-10 flex flex-col items-end gap-1.5">
            {showStatus && <TicketStatusBadge status={ticket.status} />}
            {(onClaim ?? onSendCompletion) && (
              <div className={cn("flex flex-col items-end gap-1.5", hideActionsOnDesktop && "sm:hidden")}>
                {onClaim && ticket.status === "pending" && <KanbanClaimButton ticket={ticket} onClaim={onClaim} />}
                {onSendCompletion && ticket.status === "in_progress" && (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    className="h-6 gap-1 px-2 text-xs"
                    onClick={() => onSendCompletion(ticket)}
                  >
                    <CheckCircle2 className="size-3" />
                    <span>送出完工</span>
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="space-y-1 text-xs">
          <div className="text-foreground flex items-center gap-1.5 font-medium">
            <MapPin className="text-muted-foreground size-3.5 shrink-0" />
            <span>{formatTicketLocation(ticket, { includeFloor: true })}</span>
          </div>

          <p className="text-muted-foreground line-clamp-2 pl-5 leading-relaxed">{ticket.description}</p>
        </div>

        <div className="border-border/40 text-muted-foreground flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-xs">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1">
              <Calendar className="size-3 shrink-0" />
              <span>{formattedDate}</span>
            </div>
            <div className="flex items-center gap-1">
              <MessageSquare className="size-3 shrink-0" aria-hidden="true" />
              <span>{ticket.notesCount}</span>
              <span className="sr-only">則備註</span>
            </div>
          </div>

          {canViewReporter ? (
            <div className="flex flex-wrap items-center gap-2">
              {ticket.reporterName && (
                <span className="text-foreground flex items-center gap-1 font-medium">
                  <User className="size-3" />
                  <span className="max-w-[100px] truncate">{ticket.reporterName}</span>
                </span>
              )}
              {ticket.reporterEmail && (
                <span className="flex items-center gap-1">
                  <Mail className="size-3" />
                  <span className="max-w-[120px] truncate">{ticket.reporterEmail}</span>
                </span>
              )}
              {ticket.reporterPhone && (
                <span className="flex items-center gap-1">
                  <Phone className="size-3" />
                  <span>{ticket.reporterPhone}</span>
                </span>
              )}
            </div>
          ) : (
            <span className="text-muted-foreground/60 italic">通報人資訊受保護</span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

export function KanbanClaimButton({
  ticket,
  onClaim,
}: {
  ticket: TicketRecord;
  onClaim: (ticket: TicketRecord) => void | Promise<void>;
}) {
  const [isClaiming, setIsClaiming] = useState(false);

  return (
    <Button
      type="button"
      size="xs"
      variant="default"
      className="h-6 gap-1 px-2 text-xs"
      disabled={isClaiming}
      onClick={async () => {
        setIsClaiming(true);
        try {
          await onClaim(ticket);
        } finally {
          setIsClaiming(false);
        }
      }}
    >
      {isClaiming ? <Spinner className="size-3" /> : <Hand className="size-3" />}
      <span>{isClaiming ? "接單中..." : "接單"}</span>
    </Button>
  );
}
