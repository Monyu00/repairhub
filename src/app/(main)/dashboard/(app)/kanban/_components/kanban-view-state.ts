import { formatTicketLocation } from "@/lib/formatters";
import type { TicketRecord } from "@/server/tickets/query";

import { KANBAN_COLUMNS, type KanbanColumn } from "./kanban-transitions";

export type KanbanView = "board" | "table";

export type KanbanSortField = "created_at" | "status";
export interface KanbanSort {
  field: KanbanSortField;
  ascending: boolean;
}

export type KanbanStatusFilter = "all" | KanbanColumn;

const KANBAN_STATUS_RANK = new Map<string, number>(KANBAN_COLUMNS.map((status, index) => [status, index]));

export function parseKanbanViewParam(raw: string | undefined): KanbanView {
  if (raw === "table") return raw;
  return "board";
}

export function parseKanbanSortParam(raw: string | undefined): KanbanSort {
  if (raw === "status_asc") return { field: "status", ascending: true };
  if (raw === "status_desc") return { field: "status", ascending: false };
  return { field: "created_at", ascending: raw === "created_at_asc" };
}

export function toggleKanbanSortParam(raw: string | undefined, field: KanbanSortField): string {
  const sort = parseKanbanSortParam(raw);
  if (sort.field === field && sort.ascending) return `${field}_desc`;
  return `${field}_asc`;
}

export function parseKanbanStatusFilterParam(raw: string | undefined): KanbanStatusFilter {
  return (KANBAN_COLUMNS as readonly string[]).includes(raw ?? "") ? (raw as KanbanStatusFilter) : "all";
}

export function matchesKanbanStatus(ticket: TicketRecord, statusFilter: KanbanStatusFilter): boolean {
  return statusFilter === "all" || ticket.status === statusFilter;
}

export function sortKanbanTickets(tickets: TicketRecord[], sort: KanbanSort): TicketRecord[] {
  return [...tickets].sort((left, right) => {
    if (sort.field === "status") {
      const statusDelta =
        (KANBAN_STATUS_RANK.get(left.status) ?? KANBAN_COLUMNS.length) -
        (KANBAN_STATUS_RANK.get(right.status) ?? KANBAN_COLUMNS.length);
      if (statusDelta !== 0) return sort.ascending ? statusDelta : -statusDelta;
    }

    const leftTime = left.createdAt;
    const rightTime = right.createdAt;
    return rightTime.localeCompare(leftTime);
  });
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
