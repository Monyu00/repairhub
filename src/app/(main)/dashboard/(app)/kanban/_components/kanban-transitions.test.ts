import { getKanbanAction } from "./kanban-transitions";
import assert from "node:assert/strict";
import test from "node:test";

test("getKanbanAction allows claim from pending to in progress", () => {
  assert.equal(getKanbanAction("pending", "in_progress"), "claim");
});

test("getKanbanAction allows completion from in progress to completed", () => {
  assert.equal(getKanbanAction("in_progress", "completed"), "complete");
});

test("getKanbanAction rejects every other drag target", () => {
  assert.equal(getKanbanAction("pending", "completed"), null);
  assert.equal(getKanbanAction("in_progress", "pending"), null);
  assert.equal(getKanbanAction("completed", "in_progress"), null);
  assert.equal(getKanbanAction("completed", "pending"), null);
  assert.equal(getKanbanAction("pending", "pending"), null);
  assert.equal(getKanbanAction("in_progress", "in_progress"), null);
  assert.equal(getKanbanAction("completed", "completed"), null);
});
