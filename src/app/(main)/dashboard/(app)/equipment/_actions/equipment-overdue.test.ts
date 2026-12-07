import { getCurrentRepairOverdue } from "./equipment-overdue";
import assert from "node:assert/strict";
import test from "node:test";

const currentTicket = {
  status: "in_progress" as const,
  overdue_state: {
    status_entered_at: "2026-11-01T00:00:00.000Z",
    sla_extension_deadline: "2026-12-09",
    sla_extension_reason: "等待零件",
    sla_extension_handler: "00000000-0000-4000-8000-000000000003",
    sla_extension_updated_at: "2026-12-03T00:00:00.000Z",
  },
};
const reference = new Date("2026-12-10T20:00:00+08:00");

test("Equipment current repair projection unwraps object or first relation element", () => {
  assert.deepEqual(getCurrentRepairOverdue(currentTicket, reference), {
    status: "in_progress",
    overdueDays: 1,
  });
  assert.deepEqual(
    getCurrentRepairOverdue({ ...currentTicket, overdue_state: [currentTicket.overdue_state] }, reference),
    {
      status: "in_progress",
      overdueDays: 1,
    },
  );
});

test("Equipment current repair projection falls back to status timing without a complete SLA Extension", () => {
  const { overdue_state: incompleteState, ...ticket } = currentTicket;

  assert.deepEqual(
    getCurrentRepairOverdue({ ...ticket, overdue_state: { ...incompleteState, sla_extension_reason: " " } }, reference),
    {
      status: "in_progress",
      overdueDays: 32,
    },
  );
});

test("Equipment current repair projection fails closed for malformed state and null current Ticket", () => {
  assert.deepEqual(getCurrentRepairOverdue({ ...currentTicket, overdue_state: "invalid" }, reference), {
    status: "in_progress",
    overdueDays: null,
  });
  assert.equal(getCurrentRepairOverdue(null, reference), null);
});
