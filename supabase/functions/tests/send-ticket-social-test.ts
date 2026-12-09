import assert from "node:assert/strict";
import test from "node:test";

import type { TicketNotificationEvent } from "../_shared/delivery/events.ts";
import {
  type ClaimedSocialDelivery,
  MissingSocialTargetError,
  socialChannel,
  type TicketSocialDisplayData,
} from "../send-ticket-social/channel.ts";

const TICKET_ID = "12345678-1234-1234-1234-123456789abc";
const TRACKING_URL = `https://repairhub.monyu.dev/track/${TICKET_ID}`;
const OVERDUE_EVENT_AT = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
const SLA_EXTENSION = {
  deadline: "2026-12-20T23:59:00.000+08:00",
  reason: "等待零件",
  handler: "技師 A",
};

function createDelivery(overrides: Partial<ClaimedSocialDelivery> = {}): ClaimedSocialDelivery {
  return {
    id: "delivery-1",
    ticketId: TICKET_ID,
    eventType: "report_submitted",
    eventKey: `ticket:${TICKET_ID}:report_submitted`,
    targetFingerprint: "target-fingerprint",
    eventAt: "2026-11-23T08:30:00.000Z",
    attemptCount: 1,
    ...overrides,
  };
}

function createTicketData(overrides: Partial<TicketSocialDisplayData> = {}): TicketSocialDisplayData {
  return {
    ticketId: TICKET_ID,
    webhookUrl: "https://discord.com/api/webhooks/123/fake-token",
    categoryName: "空調",
    location: "行政大樓 3F 301",
    updatedAt: "2026-11-23T08:30:00.000Z",
    ...overrides,
  };
}

function buildMessage(
  eventType: TicketNotificationEvent = "report_submitted",
  ticketOverrides: Partial<TicketSocialDisplayData> = {},
) {
  return socialChannel.buildMessage(
    createDelivery({ eventType }),
    createTicketData(ticketOverrides),
    TRACKING_URL,
    eventType,
  );
}

test("posts a status-colored Discord embed with mentions disabled and no Reporter contact", () => {
  const message = buildMessage();

  assert.equal(message.webhookUrl, "https://discord.com/api/webhooks/123/fake-token");
  assert.deepEqual(message.allowedMentions, { parse: [] });
  assert.deepEqual(message.embeds, [{
    title: "待處理 · #12345678",
    url: TRACKING_URL,
    color: 0xf59e0b,
    fields: [
      { name: "類別", value: "空調", inline: true },
      { name: "地點", value: "行政大樓 3F 301", inline: true },
      { name: "更新時間", value: "2026/11/23 16:30" },
    ],
  }]);
});

test("renders every Ticket lifecycle label", () => {
  const cases = [
    ["new_ticket", "待處理"],
    ["report_submitted", "待處理"],
    ["assigned", "已指派"],
    ["pending", "退回待處理"],
    ["in_progress", "維修中"],
    ["completed", "已完工"],
    ["closed", "已結案"],
    ["cancelled", "已取消"],
  ] as const;

  for (const [eventType, label] of cases) {
    assert.equal(buildMessage(eventType).embeds[0].title, `${label} · #12345678`);
  }
});

test("renders overdue Social content with current status and overdue days", () => {
  const message = buildMessage("ticket_overdue", {
    statusLabel: "待處理",
    updatedAt: OVERDUE_EVENT_AT,
  });

  assert.equal(message.embeds[0].title, "逾期報修 · #12345678");
  assert.deepEqual(message.embeds[0].fields, [
    { name: "類別", value: "空調", inline: true },
    { name: "地點", value: "行政大樓 3F 301", inline: true },
    { name: "目前狀態", value: "待處理", inline: true },
    { name: "逾期天數", value: "2 天", inline: true },
    { name: "更新時間", value: message.embeds[0].fields.at(-1)?.value },
  ]);
});

test("renders technician SLA extension details for Admin", () => {
  const message = buildMessage("ticket_sla_extended", {
    slaExtension: SLA_EXTENSION,
  });

  const fieldNames = message.embeds[0].fields.map((field) => field.name);
  assert.equal(message.embeds[0].title, "維修期限延長 · #12345678");
  assert.deepEqual(fieldNames, ["類別", "地點", "目前狀態", "新期限", "原因", "處理者", "更新時間"]);
  assert.equal(message.embeds[0].fields.find((field) => field.name === "新期限")?.value, "2026/12/20 23:59");
  assert.equal(message.embeds[0].fields.find((field) => field.name === "原因")?.value, "等待零件");
  assert.equal(message.embeds[0].fields.find((field) => field.name === "處理者")?.value, "技師 A");
});

test("maps a missing active target to a permanent channel failure", () => {
  assert.deepEqual(socialChannel.readFailure(new MissingSocialTargetError()), {
    status: 422,
    error: "Missing social target",
    logError: "No active social target",
  });
  assert.equal(socialChannel.readFailure(new Error("database unavailable")), null);
  assert.equal(socialChannel.validateTarget(createDelivery()), null);
});
