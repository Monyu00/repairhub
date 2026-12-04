import type { TicketRecord } from "@/server/tickets/query";

import { matchesKanbanSearch, parseKanbanSortParam, parseKanbanViewParam } from "./kanban-view-state";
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

test("parseKanbanSortParam only honors the created_at_asc toggle value", () => {
  assert.equal(parseKanbanSortParam("created_at_asc").ascending, true);
  assert.equal(parseKanbanSortParam("created_at_desc").ascending, false);
  assert.equal(parseKanbanSortParam("updated_at_asc").ascending, false);
  assert.equal(parseKanbanSortParam(undefined).ascending, false);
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
