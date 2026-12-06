import assert from "node:assert/strict";
import test from "node:test";

import { getOverdueDays } from "../_shared/delivery/overdue-days.ts";

test("overdue day counts match internal badge rules across schedule delays", () => {
  const delayed = new Date("2026-12-12T01:00:00+08:00");
  const normalBoundary = "2026-12-04T00:00:00+08:00";
  const extensionBoundary = "2026-12-10T00:00:00+08:00";

  assert.equal(getOverdueDays(normalBoundary, delayed), 8);
  assert.equal(getOverdueDays(extensionBoundary, delayed, true), 3);
});
