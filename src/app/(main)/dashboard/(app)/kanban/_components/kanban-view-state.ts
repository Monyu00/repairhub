import { formatTicketLocation } from "@/lib/formatters";
import type { TicketRecord } from "@/server/tickets/query";

export type KanbanView = "board" | "list" | "table";

export interface KanbanSort {
  ascending: boolean;
}

export function parseKanbanViewParam(raw: string | undefined): KanbanView {
  if (raw === "list" || raw === "table") return raw;
  return "board";
}

export function parseKanbanSortParam(raw: string | undefined): KanbanSort {
  return { ascending: raw === "created_at_asc" };
}

export function matchesKanbanSearch(ticket: TicketRecord, rawQuery: string): boolean {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return true;

  const haystack = [
    ticket.id,
    ticket.description,
    ticket.category.name,
    formatTicketLocation(ticket, { includeFloor: true }),
    ticket.reporterName ?? "",
  ]
    .join(" ")
    .toLowerCase();

  return haystack.includes(query);
}
