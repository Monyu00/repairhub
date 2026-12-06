import { createElement } from "react";

import { renderToStaticMarkup } from "react-dom/server";

import { getTicketOverdueDays, getTicketStatusPresentation } from "./ticket-status";
import { TicketStatusBadge } from "./ticket-status-badge";
import assert from "node:assert/strict";
import test from "node:test";

const statuses = ["pending", "in_progress", "completed", "closed", "cancelled"] as const;

test("getTicketStatusPresentation maps every Ticket status", () => {
  const labels = new Set<string>();

  for (const status of statuses) {
    const presentation = getTicketStatusPresentation(status);

    assert.ok(presentation.label.length > 0);
    assert.ok(presentation.icon);
    assert.ok(presentation.dotClass.length > 0);
    assert.ok(presentation.badgeVariant);
    labels.add(presentation.label);
  }

  assert.equal(labels.size, statuses.length);
});

test("getTicketStatusPresentation uses canonical Ticket status labels", () => {
  assert.equal(getTicketStatusPresentation("pending").label, "待處理");
  assert.equal(getTicketStatusPresentation("in_progress").label, "維修中");
  assert.equal(getTicketStatusPresentation("completed").label, "已完工");
  assert.equal(getTicketStatusPresentation("closed").label, "已結案");
  assert.equal(getTicketStatusPresentation("cancelled").label, "已取消");
});

test("getTicketStatusPresentation uses semantic theme tokens", () => {
  const rawPaletteClass =
    /\b(?:bg|text|border)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink)-\d{2,3}\b/;

  for (const status of statuses) {
    assert.doesNotMatch(getTicketStatusPresentation(status).dotClass, rawPaletteClass);
  }
});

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

test("getTicketOverdueDays replaces the window with an unexpired SLA Extension", () => {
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

test("getTicketOverdueDays is null for resolved and malformed timing", () => {
  assert.equal(
    getTicketOverdueDays(
      { status: "completed", statusEnteredAt: "2026-12-01T00:00:00+08:00", slaExtension: null },
      new Date("2026-12-20T00:00:00+08:00"),
    ),
    null,
  );
  assert.equal(
    getTicketOverdueDays({ status: "pending", statusEnteredAt: null, slaExtension: null }, new Date()),
    null,
  );
  assert.equal(
    getTicketOverdueDays(
      { status: "pending", statusEnteredAt: "not-a-timestamp", slaExtension: null },
      new Date("2026-12-06T00:00:00+08:00"),
    ),
    null,
  );
});

test("TicketStatusBadge renders the internal overdue marker", () => {
  const html = renderToStaticMarkup(createElement(TicketStatusBadge, { status: "pending", overdueDays: 2 }));

  assert.match(html, /逾期 2 天/);
});
