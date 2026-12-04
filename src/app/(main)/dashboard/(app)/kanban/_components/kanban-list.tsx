"use client";

import type { TicketRecord } from "@/server/tickets/query";

import { KanbanCard } from "./kanban-card";

interface KanbanListViewProps {
  tickets: TicketRecord[];
  canViewReporter: boolean;
}

export function KanbanListView({ tickets, canViewReporter }: KanbanListViewProps) {
  if (tickets.length === 0) {
    return <p className="text-muted-foreground py-12 text-center text-sm">找不到符合條件的維修案件</p>;
  }

  return (
    <div className="grid gap-3">
      {tickets.map((ticket) => (
        <KanbanCard key={ticket.id} ticket={ticket} canViewReporter={canViewReporter} showStatus />
      ))}
    </div>
  );
}
