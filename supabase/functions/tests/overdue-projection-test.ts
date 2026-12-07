import assert from "node:assert/strict";
import test from "node:test";

import {
  parseOverdueTicketProjection,
  TICKET_OVERDUE_STATE_SELECT_FIELDS,
} from "../_shared/delivery/overdue-projection.ts";

const completeState = {
  status_entered_at: "2026-12-02T15:59:00.000Z",
  sla_extension_deadline: "2026-12-20T23:59:00.000+08:00",
  sla_extension_reason: "等待零件",
  sla_extension_handler: "技師 A",
  sla_extension_updated_at: "2026-12-03T00:00:00.000Z",
};

test("Delivery-side projection unwraps object or first relation element", () => {
  const expected = {
    slaExtension: {
      deadline: completeState.sla_extension_deadline,
      reason: completeState.sla_extension_reason,
      handlerName: completeState.sla_extension_handler,
      updatedAt: completeState.sla_extension_updated_at,
    },
  };

  assert.deepEqual(parseOverdueTicketProjection(completeState), expected);
  assert.deepEqual(parseOverdueTicketProjection([completeState, { status_entered_at: "earlier" }]), expected);
});

test("Delivery-side projection requires every SLA Extension field", () => {
  const requiredFields = [
    "sla_extension_deadline",
    "sla_extension_reason",
    "sla_extension_handler",
    "sla_extension_updated_at",
  ] as const;

  for (const field of requiredFields) {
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
      deadline: completeState.sla_extension_deadline,
      reason: completeState.sla_extension_reason,
      handlerName: completeState.sla_extension_handler,
      updatedAt: completeState.sla_extension_updated_at,
    },
  });
});

test("Delivery-side projection fails closed for malformed raw state", () => {
  for (const raw of [null, undefined, "invalid", [], [null]]) {
    assert.deepEqual(parseOverdueTicketProjection(raw), { slaExtension: null });
  }
});
