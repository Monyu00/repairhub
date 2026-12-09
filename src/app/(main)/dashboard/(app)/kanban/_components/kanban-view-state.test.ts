import type { TicketRecord } from "@/server/tickets/query";

import {
  matchesKanbanSearch,
  matchesKanbanStatus,
  parseKanbanSortParam,
  parseKanbanStatusFilterParam,
  parseKanbanViewParam,
  sortKanbanTickets,
  toggleKanbanSortParam,
} from "./kanban-view-state";
import assert from "node:assert/strict";
import test from "node:test";

const ticket = {
  id: "00000000-0000-4000-8000-000000000001",
  description: "走廊燈具閃爍 AC 面板異常",
  category: { id: "c", name: "水電" },
  building: { id: "b", name: "行政大樓", code: "ADM" },
  space: null,
  reporterName: "王小明",
} as unknown as TicketRecord;

test("parseKanbanViewParam accepts board and table", () => {
  assert.equal(parseKanbanViewParam("board"), "board");
  assert.equal(parseKanbanViewParam("table"), "table");
});

test("parseKanbanViewParam defaults to board for anything else including list", () => {
  assert.equal(parseKanbanViewParam(undefined), "board");
  assert.equal(parseKanbanViewParam("list"), "board");
  assert.equal(parseKanbanViewParam("kanban"), "board");
  assert.equal(parseKanbanViewParam("../evil"), "board");
});

test("parseKanbanSortParam honors status and created_at directions", () => {
  assert.deepEqual(parseKanbanSortParam("created_at_asc"), { field: "created_at", ascending: true });
  assert.deepEqual(parseKanbanSortParam("created_at_desc"), { field: "created_at", ascending: false });
  assert.deepEqual(parseKanbanSortParam("status_asc"), { field: "status", ascending: true });
  assert.deepEqual(parseKanbanSortParam("status_desc"), { field: "status", ascending: false });
  assert.deepEqual(parseKanbanSortParam("updated_at_asc"), { field: "created_at", ascending: false });
  assert.deepEqual(parseKanbanSortParam(undefined), { field: "created_at", ascending: false });
});

test("toggleKanbanSortParam switches the selected field and defaults other fields to ascending", () => {
  assert.equal(toggleKanbanSortParam("created_at_asc", "created_at"), "created_at_desc");
  assert.equal(toggleKanbanSortParam("created_at_desc", "created_at"), "created_at_asc");
  assert.equal(toggleKanbanSortParam("status_desc", "created_at"), "created_at_asc");
  assert.equal(toggleKanbanSortParam("status_asc", "status"), "status_desc");
  assert.equal(toggleKanbanSortParam("status_desc", "status"), "status_asc");
  assert.equal(toggleKanbanSortParam("created_at_desc", "status"), "status_asc");
  assert.equal(toggleKanbanSortParam(undefined, "status"), "status_asc");
});

test("parseKanbanStatusFilterParam accepts kanban statuses and defaults to all", () => {
  assert.equal(parseKanbanStatusFilterParam("pending"), "pending");
  assert.equal(parseKanbanStatusFilterParam("in_progress"), "in_progress");
  assert.equal(parseKanbanStatusFilterParam("completed"), "completed");
  assert.equal(parseKanbanStatusFilterParam(undefined), "all");
  assert.equal(parseKanbanStatusFilterParam("closed"), "all");
  assert.equal(parseKanbanStatusFilterParam("../evil"), "all");
});

test("matchesKanbanStatus matches all and individual kanban statuses", () => {
  const pendingTicket = { status: "pending" } as unknown as TicketRecord;
  const completedTicket = { status: "completed" } as unknown as TicketRecord;

  assert.equal(matchesKanbanStatus(pendingTicket, "all"), true);
  assert.equal(matchesKanbanStatus(pendingTicket, "pending"), true);
  assert.equal(matchesKanbanStatus(pendingTicket, "completed"), false);
  assert.equal(matchesKanbanStatus(completedTicket, "completed"), true);
});

test("sortKanbanTickets orders statuses ascending and uses newest tickets first for ties", () => {
  const tickets = [
    { id: "completed", status: "completed", createdAt: "2026-12-01" },
    { id: "older-pending", status: "pending", createdAt: "2026-12-01" },
    { id: "in-progress", status: "in_progress", createdAt: "2026-12-02" },
    { id: "newer-pending", status: "pending", createdAt: "2026-12-03" },
  ] as unknown as TicketRecord[];

  const ascending = sortKanbanTickets(tickets, { field: "status", ascending: true });
  assert.deepEqual(
    ascending.map((ticket) => ticket.id),
    ["newer-pending", "older-pending", "in-progress", "completed"],
  );

  const descending = sortKanbanTickets(tickets, { field: "status", ascending: false });
  assert.deepEqual(
    descending.map((ticket) => ticket.id),
    ["completed", "in-progress", "newer-pending", "older-pending"],
  );
});

test("matchesKanbanSearch matches id, description, category, location and reporter", () => {
  assert.equal(matchesKanbanSearch(ticket, "00000001"), true);
  assert.equal(matchesKanbanSearch(ticket, "燈具"), true);
  assert.equal(matchesKanbanSearch(ticket, "水電"), true);
  assert.equal(matchesKanbanSearch(ticket, "行政"), true);
  assert.equal(matchesKanbanSearch(ticket, "王小明"), true);
});

test("matchesKanbanSearch is case-insensitive and rejects misses", () => {
  assert.equal(matchesKanbanSearch(ticket, "ac"), true);
  assert.equal(matchesKanbanSearch(ticket, "行政大樓"), true);
  assert.equal(matchesKanbanSearch(ticket, "投影機"), false);
});

test("matchesKanbanSearch with empty query matches everything", () => {
  assert.equal(matchesKanbanSearch(ticket, ""), true);
  assert.equal(matchesKanbanSearch(ticket, "   "), true);
});
