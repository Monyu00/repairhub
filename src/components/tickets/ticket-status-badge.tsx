import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { TicketStatus } from "@/server/tickets/lifecycle";

import { getTicketStatusPresentation } from "./ticket-status";

interface TicketStatusBadgeProps {
  status: TicketStatus;
  overdueDays?: number | null;
  className?: string;
}

export function TicketStatusBadge({ status, overdueDays, className }: TicketStatusBadgeProps) {
  const presentation = getTicketStatusPresentation(status);

  return (
    <>
      <Badge variant={presentation.badgeVariant} className={className}>
        <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", presentation.dotClass)} />
        <span>{presentation.label}</span>
      </Badge>
      {overdueDays && overdueDays > 0 && <Badge variant="destructive">逾期 {overdueDays} 天</Badge>}
    </>
  );
}
