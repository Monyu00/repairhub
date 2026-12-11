import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  getTicketEmailCopy,
  isTicketNotificationEvent,
  TICKET_EVENT_DISCORD_PRESENTATION,
  TICKET_NOTIFICATION_EVENTS,
  ticketStatusLabel,
} from "../_shared/delivery/events.ts";

// Shared with the app suite (src/lib/notifications/ticket-events.test.ts); both read this one file.
// Requires deno's --allow-read.
const fixture = JSON.parse(
  readFileSync(fileURLToPath(new URL("../../../tests/fixtures/ticket-events.fixture.json", import.meta.url)), "utf8"),
) as { events: { id: string; inApp: boolean }[] };

test("exposes exactly the ten Ticket Notification Events", () => {
  assert.deepEqual([...TICKET_NOTIFICATION_EVENTS], [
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
});

test("edge catalog matches the shared Ticket Event fixture", () => {
  const fixtureIds = fixture.events.map((event) => event.id);
  assert.deepEqual(
    [...TICKET_NOTIFICATION_EVENTS],
    fixtureIds,
    "edge TICKET_NOTIFICATION_EVENTS drifted from tests/fixtures/ticket-events.fixture.json",
  );
});

test("guards Ticket Notification Event identity", () => {
  for (const event of TICKET_NOTIFICATION_EVENTS) {
    assert.equal(isTicketNotificationEvent(event), true);
  }

  for (const value of ["", "ticket_overdue ", "TICKET_OVERDUE", "unknown"]) {
    assert.equal(isTicketNotificationEvent(value), false);
  }
});

test("provides Discord presentation for every Ticket Notification Event", () => {
  assert.deepEqual(Object.keys(TICKET_EVENT_DISCORD_PRESENTATION).sort(), [...TICKET_NOTIFICATION_EVENTS].sort());
  assert.deepEqual(TICKET_EVENT_DISCORD_PRESENTATION, {
    new_ticket: { label: "待處理", color: 0xf59e0b },
    report_submitted: { label: "待處理", color: 0xf59e0b },
    assigned: { label: "已指派", color: 0x3b82f6 },
    pending: { label: "退回待處理", color: 0xf97316 },
    in_progress: { label: "維修中", color: 0x14b8a6 },
    completed: { label: "已完工", color: 0x22c55e },
    closed: { label: "已結案", color: 0x6b7280 },
    cancelled: { label: "已取消", color: 0xef4444 },
    ticket_overdue: { label: "逾期報修", color: 0xdc2626 },
    ticket_sla_extended: { label: "維修期限延長", color: 0x8b5cf6 },
  });
});

test("labels Ticket status for Email with an unknown-status fallback", () => {
  assert.deepEqual(
    Object.fromEntries(TICKET_NOTIFICATION_EVENTS.map((event) => [event, ticketStatusLabel(event)])),
    {
      new_ticket: "待處理",
      report_submitted: "待處理",
      assigned: "已指派",
      pending: "退回待處理",
      in_progress: "維修中",
      completed: "已完工",
      closed: "已結案",
      cancelled: "已取消",
      ticket_overdue: "未知狀態",
      ticket_sla_extended: "未知狀態",
    },
  );
  assert.equal(ticketStatusLabel(""), "未知狀態");
  assert.equal(ticketStatusLabel("garbage"), "未知狀態");
});

test("resolves role-aware Email subjects for every supported combination", () => {
  type EmailCopyTarget = Parameters<typeof getTicketEmailCopy>;
  const cases: readonly [EmailCopyTarget[0], EmailCopyTarget[1], string][] = [
    ["new_ticket", "technician", "【南臺校園維修通報系統】新報修案件 #12345678：空調"],
    ["new_ticket", "admin", "【南臺校園維修通報系統】新報修案件 #12345678：空調"],
    ["report_submitted", "reporter", "【南臺校園維修通報系統】報修已收到 #12345678"],
    ["assigned", "technician", "【南臺校園維修通報系統】案件 #12345678 已指派給您"],
    ["pending", "reporter", "【南臺校園維修通報系統】案件 #12345678 已退回待處理"],
    ["pending", "technician", "【南臺校園維修通報系統】案件 #12345678 已退回待處理"],
    ["pending", "admin", "【南臺校園維修通報系統】案件 #12345678 已退回待處理"],
    ["in_progress", "reporter", "【南臺校園維修通報系統】案件 #12345678 已開始維修"],
    ["in_progress", "technician", "【南臺校園維修通報系統】案件 #12345678 已由您接手"],
    ["in_progress", "admin", "【南臺校園維修通報系統】案件 #12345678 已開始維修"],
    ["completed", "reporter", "【南臺校園維修通報系統】案件 #12345678 已完工，請確認"],
    ["completed", "technician", "【南臺校園維修通報系統】案件 #12345678 已完工"],
    ["completed", "admin", "【南臺校園維修通報系統】案件 #12345678 已完工"],
    ["closed", "reporter", "【南臺校園維修通報系統】案件 #12345678 已結案"],
    ["closed", "technician", "【南臺校園維修通報系統】案件 #12345678 已結案"],
    ["closed", "admin", "【南臺校園維修通報系統】案件 #12345678 已結案"],
    ["cancelled", "reporter", "【南臺校園維修通報系統】案件 #12345678 已取消"],
    ["cancelled", "technician", "【南臺校園維修通報系統】案件 #12345678 已取消"],
    ["cancelled", "admin", "【南臺校園維修通報系統】案件 #12345678 已取消"],
    ["ticket_overdue", "admin", "【南臺校園維修通報系統】報修單 #12345678 已逾期"],
    ["ticket_sla_extended", "admin", "【南臺校園維修通報系統】報修單 #12345678 維修期限已延長"],
  ];

  for (const [event, role, subject] of cases) {
    assert.equal(getTicketEmailCopy(event, role).subject("12345678", "空調"), subject);
  }
});

test("keeps the completion guidance only for the Reporter", () => {
  assert.match(getTicketEmailCopy("completed", "reporter").guidance ?? "", /7 天內未確認/);
  assert.equal(getTicketEmailCopy("completed", "technician").guidance, undefined);
  assert.equal(getTicketEmailCopy("completed", "admin").guidance, undefined);
});

test("fails closed for unsupported event and recipient-role combinations", () => {
  type EmailCopyTarget = Parameters<typeof getTicketEmailCopy>;
  const unsupported: readonly [EmailCopyTarget[0], EmailCopyTarget[1]][] = [
    ["new_ticket", "reporter"],
    ["report_submitted", "technician"],
    ["report_submitted", "admin"],
    ["assigned", "reporter"],
    ["assigned", "admin"],
    ["ticket_overdue", "reporter"],
    ["ticket_overdue", "technician"],
    ["ticket_sla_extended", "reporter"],
    ["ticket_sla_extended", "technician"],
  ];

  for (const [event, role] of unsupported) {
    assert.throws(() => getTicketEmailCopy(event, role), /Unsupported Email copy/);
  }
});
