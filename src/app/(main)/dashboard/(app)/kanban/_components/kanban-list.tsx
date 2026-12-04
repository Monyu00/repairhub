"use client";

import { ClipboardX } from "lucide-react";

import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import type { TicketRecord } from "@/server/tickets/query";

import { KanbanCard } from "./kanban-card";

interface KanbanListViewProps {
  tickets: TicketRecord[];
  canViewReporter: boolean;
}

export function KanbanListView({ tickets, canViewReporter }: KanbanListViewProps) {
  if (tickets.length === 0) {
    return (
      <Empty className="bg-card/40 my-8 border border-dashed py-12">
        <EmptyMedia variant="icon">
          <ClipboardX className="text-muted-foreground size-6" />
        </EmptyMedia>
        <EmptyHeader>
          <EmptyTitle>目前無維修案件</EmptyTitle>
          <EmptyDescription>找不到符合條件的維修案件，請調整搜尋條件。</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <div className="grid gap-3">
      {tickets.map((ticket) => (
        <KanbanCard key={ticket.id} ticket={ticket} canViewReporter={canViewReporter} showStatus />
      ))}
    </div>
  );
}
