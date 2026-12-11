import type { TicketStatus } from "@/server/tickets/lifecycle";

import { getOverdueTicketProjection, isPrivilegedTicketViewer } from "./overdue-projection";
// Fixture is shared with the edge suite; keep in sync with supabase/functions/tests/overdue-projection.fixture.json.
import fixture from "./overdue-projection.fixture.json" with { type: "json" };
import assert from "node:assert/strict";
import test from "node:test";

const status = fixture.status as TicketStatus;
const completeState = fixture.completeState;
const expectedExtension = fixture.expectedSlaExtension;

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
  for (const field of fixture.slaExtensionRequiredFields) {
    assert.deepEqual(getOverdueTicketProjection({ ...completeState, [field]: undefined }, status, true), {
      status,
      statusEnteredAt: completeState.status_entered_at,
      slaExtension: null,
    });
  }
});

test("Overdue Ticket Projection reports statusEnteredAt on the app side only", () => {
  // status_entered_at is app-side only; the edge copy never selects it (see edge test).
  const projection = getOverdueTicketProjection(completeState, status, true);
  assert.equal(projection.statusEnteredAt, completeState.status_entered_at);
  assert.equal(getOverdueTicketProjection(completeState, status, false).statusEnteredAt, null);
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
  for (const raw of fixture.malformedRawStates) {
    assert.deepEqual(getOverdueTicketProjection(raw, status, true), {
      status,
      statusEnteredAt: null,
      slaExtension: null,
    });
  }
});

test("Overdue Ticket Projection treats only Admin and Technician as privileged viewers", () => {
  assert.equal(isPrivilegedTicketViewer({ role: "admin" }), true);
  assert.equal(isPrivilegedTicketViewer({ role: "technician" }), true);
  assert.equal(isPrivilegedTicketViewer({ role: null }), false);
});
