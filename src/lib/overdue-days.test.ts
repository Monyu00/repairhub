import { getTicketOverdueDays } from "./overdue-days";
import assert from "node:assert/strict";
import test from "node:test";

test("getTicketOverdueDays uses Asia/Taipei calendar thresholds", () => {
  const ticket = {
    status: "pending" as const,
    statusEnteredAt: "2026-12-02T23:59:00+08:00",
    slaExtension: null,
  };

  assert.equal(getTicketOverdueDays(ticket, new Date("2026-12-05T20:00:00+08:00")), null);
  assert.equal(getTicketOverdueDays(ticket, new Date("2026-12-06T00:00:00+08:00")), 1);
});

test("getTicketOverdueDays uses seven calendar days for In Progress", () => {
  const ticket = {
    status: "in_progress" as const,
    statusEnteredAt: "2026-12-01T23:59:00+08:00",
    slaExtension: null,
  };

  assert.equal(getTicketOverdueDays(ticket, new Date("2026-12-08T20:00:00+08:00")), null);
  assert.equal(getTicketOverdueDays(ticket, new Date("2026-12-09T00:00:00+08:00")), 1);
});

test("getTicketOverdueDays prefers an unexpired SLA Extension over the status window", () => {
  const ticket = {
    status: "pending" as const,
    statusEnteredAt: "2026-12-01T00:00:00+08:00",
    slaExtension: {
      deadline: "2026-12-09",
      reason: "等待零件",
      handlerName: "00000000-0000-4000-8000-000000000003",
      updatedAt: "2026-12-03T00:00:00+08:00",
    },
  };

  assert.equal(getTicketOverdueDays(ticket, new Date("2026-12-09T23:59:00+08:00")), null);
  assert.equal(getTicketOverdueDays(ticket, new Date("2026-12-10T00:00:00+08:00")), 1);
});

test("getTicketOverdueDays is null for resolved and cancelled Tickets", () => {
  const reference = new Date("2026-12-20T00:00:00+08:00");

  for (const status of ["completed", "closed", "cancelled"] as const) {
    assert.equal(
      getTicketOverdueDays({ status, statusEnteredAt: "2026-12-01T00:00:00+08:00", slaExtension: null }, reference),
      null,
    );
  }
});

test("getTicketOverdueDays is null for missing or malformed timing inputs", () => {
  const reference = new Date("2026-12-06T00:00:00+08:00");

  assert.equal(getTicketOverdueDays({ status: "pending", statusEnteredAt: null, slaExtension: null }, reference), null);
  assert.equal(
    getTicketOverdueDays({ status: "pending", statusEnteredAt: "not-a-timestamp", slaExtension: null }, reference),
    null,
  );
  assert.equal(
    getTicketOverdueDays(
      {
        status: "pending",
        statusEnteredAt: "not-a-timestamp",
        slaExtension: {
          deadline: "not-a-date",
          reason: "等待零件",
          handlerName: "00000000-0000-4000-8000-000000000003",
          updatedAt: "2026-12-03T00:00:00+08:00",
        },
      },
      reference,
    ),
    null,
  );
});

test("getTicketOverdueDays fails closed when an SLA Extension deadline is unparseable", () => {
  const ticket = {
    status: "in_progress" as const,
    statusEnteredAt: "2026-11-01T00:00:00+08:00",
    slaExtension: {
      deadline: "not-a-date",
      reason: "等待零件",
      handlerName: "00000000-0000-4000-8000-000000000003",
      updatedAt: "2026-12-03T00:00:00+08:00",
    },
  };

  assert.equal(getTicketOverdueDays(ticket, new Date("2026-12-20T00:00:00+08:00")), null);
});
