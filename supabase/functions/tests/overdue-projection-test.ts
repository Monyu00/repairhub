import assert from "node:assert/strict";
import test from "node:test";

import { parseOverdueTicketProjection } from "../_shared/delivery/overdue-projection.ts";

const completeState = {
  status_entered_at: "2026-12-02T15:59:00.000Z",
  sla_extension_deadline: "2026-12-20T23:59:00.000+08:00",
  sla_extension_reason: "等待零件",
  sla_extension_handler: "技師 A",
  sla_extension_updated_at: "2026-12-03T00:00:00.000Z",
};

test("Delivery-side projection unwraps object or first relation element", () => {
  const expected = {
    statusEnteredAt: completeState.status_entered_at,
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
      statusEnteredAt: completeState.status_entered_at,
      slaExtension: null,
    });
  }
});

test("Delivery-side projection fails closed for malformed raw state", () => {
  for (const raw of [null, undefined, "invalid", [], [null]]) {
    assert.deepEqual(parseOverdueTicketProjection(raw), { statusEnteredAt: null, slaExtension: null });
  }
});
