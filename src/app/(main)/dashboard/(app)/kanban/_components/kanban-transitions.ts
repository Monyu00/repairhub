import type { TicketStatus } from "@/server/tickets/lifecycle";

export const KANBAN_COLUMNS = ["pending", "in_progress", "completed"] as const;

export type KanbanColumn = (typeof KANBAN_COLUMNS)[number];

export type KanbanAction = "claim" | "complete";

export function getKanbanAction(from: KanbanColumn, to: KanbanColumn): KanbanAction | null {
  if (from === "pending" && to === "in_progress") return "claim";
  if (from === "in_progress" && to === "completed") return "complete";
  return null;
}

export function isKanbanColumn(status: TicketStatus): status is KanbanColumn {
  return (KANBAN_COLUMNS as readonly string[]).includes(status);
}
