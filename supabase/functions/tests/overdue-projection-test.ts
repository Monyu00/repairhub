import assert from "node:assert/strict";
import test from "node:test";

// Fixture is shared with the app suite; keep in sync with src/server/tickets/overdue-projection.fixture.json.
import fixture from "./overdue-projection.fixture.json" with { type: "json" };
import {
  parseOverdueTicketProjection,
  TICKET_OVERDUE_STATE_SELECT_FIELDS,
} from "../_shared/delivery/overdue-projection.ts";

const completeState = fixture.completeState;
const expectedExtension = fixture.expectedSlaExtension;

test("Delivery-side projection unwraps object or first relation element", () => {
  const expected = {
    slaExtension: {
      ...expectedExtension,
    },
  };

  assert.deepEqual(parseOverdueTicketProjection(completeState), expected);
  assert.deepEqual(parseOverdueTicketProjection([completeState, { status_entered_at: "earlier" }]), expected);
});

test("Delivery-side projection requires every SLA Extension field", () => {
  for (const field of fixture.slaExtensionRequiredFields) {
    assert.deepEqual(parseOverdueTicketProjection({ ...completeState, [field]: undefined }), {
      slaExtension: null,
    });
  }
});

test("Delivery-side projection excludes status-entry timing from select and display data", () => {
  assert.match(TICKET_OVERDUE_STATE_SELECT_FIELDS, /sla_extension_deadline/);
  assert.doesNotMatch(TICKET_OVERDUE_STATE_SELECT_FIELDS, /status_entered_at/);
  assert.deepEqual(parseOverdueTicketProjection(completeState), {
    slaExtension: {
      ...expectedExtension,
    },
  });
});

test("Delivery-side projection fails closed for malformed raw state", () => {
  for (const raw of [...fixture.malformedRawStates, undefined]) {
    assert.deepEqual(parseOverdueTicketProjection(raw), { slaExtension: null });
  }
});
