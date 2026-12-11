import {
  IN_APP_TICKET_EVENTS,
  isInAppTicketNotificationEvent,
  isTicketNotificationEvent,
  TICKET_EVENT_IN_APP,
  TICKET_EVENT_LABELS,
  TICKET_NOTIFICATION_EVENTS,
} from "./ticket-events";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

// Shared with the edge suite (supabase/functions/tests/event-catalog-test.ts); both read this one file.
const fixture = JSON.parse(
  readFileSync(fileURLToPath(new URL("../../../tests/fixtures/ticket-events.fixture.json", import.meta.url)), "utf8"),
) as { events: { id: string; inApp: boolean }[] };

test("catalog lists every ticket event exactly once", () => {
  assert.deepEqual(TICKET_NOTIFICATION_EVENTS, [
    "new_ticket",
    "report_submitted",
    "assigned",
    "pending",
    "in_progress",
    "completed",
    "closed",
    "cancelled",
    "ticket_overdue",
    "ticket_sla_extended",
  ]);
  assert.equal(new Set(TICKET_NOTIFICATION_EVENTS).size, TICKET_NOTIFICATION_EVENTS.length);
});

test("only report_submitted is excluded from the in-app set", () => {
  assert.deepEqual(IN_APP_TICKET_EVENTS, [
    "new_ticket",
    "assigned",
    "pending",
    "in_progress",
    "completed",
    "closed",
    "cancelled",
    "ticket_overdue",
    "ticket_sla_extended",
  ]);
  assert.equal(TICKET_EVENT_IN_APP.report_submitted, false);
});

test("parse guards accept known events and reject unknown ones", () => {
  for (const event of TICKET_NOTIFICATION_EVENTS) {
    assert.equal(isTicketNotificationEvent(event), true);
  }
  assert.equal(isTicketNotificationEvent("unknown"), false);
  assert.equal(isTicketNotificationEvent(""), false);

  for (const event of IN_APP_TICKET_EVENTS) {
    assert.equal(isInAppTicketNotificationEvent(event), true);
  }
  assert.equal(isInAppTicketNotificationEvent("report_submitted"), false);
  assert.equal(isInAppTicketNotificationEvent("unknown"), false);
});

test("every in-app event has the frozen bell label", () => {
  assert.deepEqual(TICKET_EVENT_LABELS, {
    new_ticket: "新報修單",
    assigned: "已指派",
    pending: "退回待處理",
    in_progress: "維修中",
    completed: "已完工",
    closed: "已結案",
    cancelled: "已取消",
    ticket_overdue: "逾期通知",
    ticket_sla_extended: "維修期限延長通知",
  });
  assert.deepEqual(Object.keys(TICKET_EVENT_LABELS).sort(), [...IN_APP_TICKET_EVENTS].sort());
});

test("app catalog matches the shared Ticket Event fixture", () => {
  const fixtureIds = fixture.events.map((event) => event.id);
  assert.deepEqual(
    [...TICKET_NOTIFICATION_EVENTS],
    fixtureIds,
    "app TICKET_NOTIFICATION_EVENTS drifted from tests/fixtures/ticket-events.fixture.json",
  );

  const fixtureInApp = fixture.events.filter((event) => event.inApp).map((event) => event.id);
  assert.deepEqual(
    [...IN_APP_TICKET_EVENTS],
    fixtureInApp,
    "app in-app subset drifted from the fixture inApp bits; edge does not carry inApp bits",
  );

  for (const event of fixture.events) {
    assert.equal(
      TICKET_EVENT_IN_APP[event.id as keyof typeof TICKET_EVENT_IN_APP],
      event.inApp,
      `app TICKET_EVENT_IN_APP.${event.id} drifted from the fixture inApp bit`,
    );
  }

  assert.deepEqual(
    Object.keys(TICKET_EVENT_LABELS).sort(),
    [...fixtureInApp].sort(),
    "app bell labels must cover exactly the fixture inApp set",
  );
});
