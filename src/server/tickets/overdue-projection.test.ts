import type { TicketStatus } from "@/server/tickets/lifecycle";

import { getOverdueTicketProjection, isPrivilegedTicketViewer } from "./overdue-projection";
import assert from "node:assert/strict";
import test from "node:test";

const status: TicketStatus = "in_progress";
const completeState = {
  status_entered_at: "2026-12-02T15:59:00.000Z",
  sla_extension_deadline: "2026-12-09",
  sla_extension_reason: "等待零件",
  sla_extension_handler: "00000000-0000-4000-8000-000000000003",
  sla_extension_updated_at: "2026-12-03T00:00:00.000Z",
};
const expectedExtension = {
  deadline: "2026-12-09",
  reason: "等待零件",
  handlerName: "00000000-0000-4000-8000-000000000003",
  updatedAt: "2026-12-03T00:00:00.000Z",
};

test("Overdue Ticket Projection unwraps the first relation element for privileged viewers", () => {
  assert.deepEqual(getOverdueTicketProjection(completeState, status, true), {
    status,
    statusEnteredAt: completeState.status_entered_at,
    slaExtension: expectedExtension,
  });
  assert.deepEqual(getOverdueTicketProjection([completeState, { status_entered_at: "earlier" }], status, true), {
    status,
    statusEnteredAt: completeState.status_entered_at,
    slaExtension: expectedExtension,
  });
});

test("Overdue Ticket Projection exposes no SLA Extension when required data is empty or missing", () => {
  const requiredFields = [
    "sla_extension_deadline",
    "sla_extension_reason",
    "sla_extension_handler",
    "sla_extension_updated_at",
  ] as const;

  for (const field of requiredFields) {
    assert.deepEqual(getOverdueTicketProjection({ ...completeState, [field]: undefined }, status, true), {
      status,
      statusEnteredAt: completeState.status_entered_at,
      slaExtension: null,
    });
  }
});

test("Overdue Ticket Projection normalizes Equipment relation facts and fails closed", () => {
  assert.deepEqual(getOverdueTicketProjection([completeState], status, true), {
    status,
    statusEnteredAt: completeState.status_entered_at,
    slaExtension: expectedExtension,
  });
  assert.deepEqual(getOverdueTicketProjection([{ ...completeState, sla_extension_reason: " " }], status, true), {
    status,
    statusEnteredAt: completeState.status_entered_at,
    slaExtension: null,
  });
});

test("Overdue Ticket Projection redacts unprivileged facts and fails closed on malformed state", () => {
  assert.deepEqual(getOverdueTicketProjection(completeState, status, false), {
    status,
    statusEnteredAt: null,
    slaExtension: null,
  });
  assert.deepEqual(getOverdueTicketProjection(null, status, true), {
    status,
    statusEnteredAt: null,
    slaExtension: null,
  });
  assert.deepEqual(getOverdueTicketProjection("invalid", status, true), {
    status,
    statusEnteredAt: null,
    slaExtension: null,
  });
  assert.deepEqual(getOverdueTicketProjection([], status, true), {
    status,
    statusEnteredAt: null,
    slaExtension: null,
  });
});

test("Overdue Ticket Projection treats only Admin and Technician as privileged viewers", () => {
  assert.equal(isPrivilegedTicketViewer({ role: "admin" }), true);
  assert.equal(isPrivilegedTicketViewer({ role: "technician" }), true);
  assert.equal(isPrivilegedTicketViewer({ role: null }), false);
});
