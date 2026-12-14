import type { TicketStatusFilter } from "@/server/tickets/query";

export type TicketSortField = "created_at" | "updated_at";

export interface TicketSort {
  field: TicketSortField;
  ascending: boolean;
}

export const TICKET_PAGE_SIZE_OPTIONS = [10, 15, 20, 50] as const;
export type TicketPageSize = (typeof TICKET_PAGE_SIZE_OPTIONS)[number];

export const TICKET_STATUS_FILTERS: readonly TicketStatusFilter[] = [
  "overdue",
  "pending",
  "in_progress",
  "completed",
  "closed",
  "cancelled",
];

function isTicketStatusFilter(value: string): value is TicketStatusFilter {
  return TICKET_STATUS_FILTERS.some((status) => status === value);
}

export function parseTicketPageSizeParam(raw: string | undefined): TicketPageSize {
  const value = Number.parseInt(raw ?? "", 10);
  return (TICKET_PAGE_SIZE_OPTIONS as readonly number[]).includes(value) ? (value as TicketPageSize) : 10;
}

export function parseTicketStatusFilterParam(raw: string | undefined): TicketStatusFilter[] {
  return [...new Set((raw ?? "").split(",").filter(isTicketStatusFilter))];
}

export function parseTicketSortParam(raw: string | undefined): TicketSort {
  if (raw === "created_at_asc") {
    return { field: "created_at", ascending: true };
  }
  if (raw === "updated_at_asc") {
    return { field: "updated_at", ascending: true };
  }
  if (raw === "updated_at_desc") {
    return { field: "updated_at", ascending: false };
  }
  return { field: "created_at", ascending: false };
}

export function toggleTicketSortParam(raw: string | undefined): string {
  const sort = parseTicketSortParam(raw);
  if (sort.field === "created_at" && sort.ascending) {
    return "created_at_desc";
  }
  return "created_at_asc";
}
