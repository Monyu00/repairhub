import assert from "node:assert/strict";
import test from "node:test";

import type { TicketNotificationEvent } from "../_shared/delivery/events.ts";
import {
  type ClaimedEmailDelivery,
  createEmailChannel,
  type TicketEmailDisplayData,
} from "../send-ticket-email/channel.ts";
import { type EmailRecipientRole, renderTicketEmail, ticketStatusLabel } from "../send-ticket-email/templates.ts";

const TICKET_ID = "12345678-1234-1234-1234-123456789abc";
const TRACKING_URL = `https://repairhub.monyu.dev/track/${TICKET_ID}`;
const OVERDUE_EVENT_AT = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
const SLA_EXTENSION = {
  deadline: "2026-12-20T23:59:00.000+08:00",
  reason: "等待零件",
  handler: "技師 A",
};

function createDelivery(overrides: Partial<ClaimedEmailDelivery> = {}): ClaimedEmailDelivery {
  return {
    id: "delivery-1",
    ticketId: TICKET_ID,
    eventType: "in_progress",
    eventKey: `ticket:${TICKET_ID}:in_progress:1761208200`,
    recipientEmail: "reporter@example.com",
    recipientRole: "reporter",
    eventAt: "2026-10-23T08:30:00.000Z",
    attemptCount: 1,
    ...overrides,
  };
}

test("renders in-progress copy by recipient role", () => {
  const cases: readonly [EmailRecipientRole, string, RegExp][] = [
    ["reporter", "案件 #12345678 已開始維修", /您的報修案件已由維修人員開始處理/],
    ["technician", "案件 #12345678 已由您接手", /您已接手此報修案件/],
    ["admin", "案件 #12345678 已開始維修", /此報修案件已開始處理/],
  ];

  for (const [role, subject, intro] of cases) {
    const message = buildMessage("in_progress", { recipientRole: role });
    assert.equal(message.subject, `【南臺校園維修通報系統】${subject}`);
    assert.match(message.text, intro);
    assert.match(message.html, intro);
  }
});

test("renders every approved event and recipient-role combination", () => {
  const cases: readonly [TicketNotificationEvent, EmailRecipientRole, string, RegExp][] = [
    ["new_ticket", "technician", "新報修案件 #12345678：空調", /符合您訂閱的類別/],
    ["new_ticket", "admin", "新報修案件 #12345678：空調", /有新的報修案件待處理/],
    ["report_submitted", "reporter", "報修已收到 #12345678", /報修已成功送出/],
    ["assigned", "technician", "案件 #12345678 已指派給您", /管理者已指派此報修案件由您處理/],
    ["pending", "reporter", "案件 #12345678 已退回待處理", /您的報修案件已退回待處理/],
    ["pending", "technician", "案件 #12345678 已退回待處理", /可重新接手或等待管理員指派/],
    ["pending", "admin", "案件 #12345678 已退回待處理", /此報修案件已退回待處理/],
    ["in_progress", "reporter", "案件 #12345678 已開始維修", /您的報修案件已由維修人員開始處理/],
    ["in_progress", "technician", "案件 #12345678 已由您接手", /您已接手此報修案件/],
    ["in_progress", "admin", "案件 #12345678 已開始維修", /此報修案件已開始處理/],
    ["completed", "reporter", "案件 #12345678 已完工，請確認", /您的報修案件已完工/],
    ["completed", "technician", "案件 #12345678 已完工", /等待報修人確認修復結果/],
    ["completed", "admin", "案件 #12345678 已完工", /等待報修人確認修復結果/],
    ["closed", "reporter", "案件 #12345678 已結案", /您的報修案件已完成並結案/],
    ["closed", "technician", "案件 #12345678 已結案", /此報修案件已完成並結案/],
    ["closed", "admin", "案件 #12345678 已結案", /此報修案件已完成並結案/],
    ["cancelled", "reporter", "案件 #12345678 已取消", /您的報修案件已取消/],
    ["cancelled", "technician", "案件 #12345678 已取消", /此報修案件已取消/],
    ["cancelled", "admin", "案件 #12345678 已取消", /此報修案件已取消/],
    ["ticket_overdue", "admin", "報修單 #12345678 已逾期", /已超過有效處理期限/],
    ["ticket_sla_extended", "admin", "報修單 #12345678 維修期限已延長", /維修期限已延長/],
  ];

  for (const [eventType, role, subject, intro] of cases) {
    const message = buildMessage(eventType, { recipientRole: role });
    assert.equal(message.subject, `【南臺校園維修通報系統】${subject}`);
    assert.match(message.text, intro);
    assert.match(message.html, intro);
  }
});

test("fails closed for an unsupported event and recipient-role combination", () => {
  assert.throws(
    () => renderTicketEmail({ ...createTicketData(), trackingUrl: TRACKING_URL }, "assigned", "reporter"),
    /Unsupported Email copy/,
  );
});

function createTicketData(overrides: Partial<TicketEmailDisplayData> = {}): TicketEmailDisplayData {
  return {
    ticketId: TICKET_ID,
    statusLabel: "維修中",
    categoryName: "空調",
    description: "三樓會議室冷氣無法啟動，需要儘速檢查。",
    location: "行政大樓 3F 301",
    updatedAt: "2026-10-23T08:30:00.000Z",
    ...overrides,
  };
}

function buildMessage(
  eventType: TicketNotificationEvent = "in_progress",
  deliveryOverrides: Partial<ClaimedEmailDelivery> = {},
  ticketOverrides: Partial<TicketEmailDisplayData> = {},
) {
  const channel = createEmailChannel({
    from: "南臺校園維修通報系統 <no-reply@notify.monyu.dev>",
    replyTo: "support@example.com",
  });
  return channel.buildMessage(
    createDelivery({ eventType, ...deliveryOverrides }),
    createTicketData({ statusLabel: ticketStatusLabel(eventType), ...ticketOverrides }),
    TRACKING_URL,
    eventType,
  );
}

test("validates the Email recipient before Ticket data is read", () => {
  const channel = createEmailChannel({ from: "from@example.com", replyTo: "reply@example.com" });

  assert.equal(channel.validateTarget(createDelivery()), null);
  assert.deepEqual(channel.validateTarget(createDelivery({ recipientEmail: "not-an-email" })), {
    status: 422,
    error: "Invalid recipient Email",
  });
});

test("renders the in-progress Email with sender, tracking URL, and stable idempotency", () => {
  const message = buildMessage();

  assert.equal(message.from, "南臺校園維修通報系統 <no-reply@notify.monyu.dev>");
  assert.equal(message.replyTo, "support@example.com");
  assert.equal(message.to, "reporter@example.com");
  assert.equal(message.subject, "【南臺校園維修通報系統】案件 #12345678 已開始維修");
  assert.equal(message.idempotencyKey, "repairhub:delivery:delivery-1");
  assert.match(message.html, /#12345678/);
  assert.match(message.html, /維修中/);
  assert.match(message.html, /空調/);
  assert.match(message.html, /行政大樓 3F 301/);
  assert.match(message.html, /https:\/\/repairhub\.monyu\.dev\/track\/12345678-1234-1234-1234-123456789abc/);
  assert.match(message.text, /查看報修單進度：https:\/\//);
});

test("bounds the new-ticket description and excludes Reporter contact details", () => {
  const message = buildMessage("new_ticket", {
    eventKey: `ticket:${TICKET_ID}:new_ticket:1761208200`,
    recipientEmail: "technician@example.com",
    recipientRole: "technician",
  });

  assert.equal(message.to, "technician@example.com");
  assert.equal(message.subject, "【南臺校園維修通報系統】新報修案件 #12345678：空調");
  assert.match(message.html, /待處理/);
  assert.match(message.html, /<strong>問題描述：<\/strong>三樓會議室冷氣無法啟動/);
  assert.doesNotMatch(message.html, /reporter@example\.com/);
  assert.doesNotMatch(message.html, /reporter-phone/);
  assert.match(message.text, /問題描述：三樓會議室冷氣無法啟動/);
  assert.equal(message.idempotencyKey, "repairhub:delivery:delivery-1");
});

test("renders submission confirmation with the Reporter idempotency key", () => {
  const message = buildMessage("report_submitted", {
    eventKey: `ticket:${TICKET_ID}:report_submitted`,
  });

  assert.equal(message.subject, "【南臺校園維修通報系統】報修已收到 #12345678");
  assert.match(message.html, /您的報修已成功送出/);
  assert.match(message.text, /您的報修已成功送出，我們會盡快安排人員處理。/);
  assert.equal(message.idempotencyKey, "repairhub:delivery:delivery-1");
});

test("keeps completion, closure, and cancellation Email copy unchanged", () => {
  const cases = [
    ["completed", "【南臺校園維修通報系統】案件 #12345678 已完工，請確認", /7 天內未確認/],
    ["closed", "【南臺校園維修通報系統】案件 #12345678 已結案", /案件已結案/],
    ["cancelled", "【南臺校園維修通報系統】案件 #12345678 已取消", /案件已取消/],
  ] as const;

  for (const [eventType, subject, copy] of cases) {
    const message = buildMessage(eventType);
    assert.equal(message.subject, subject);
    assert.match(message.text, copy);
    assert.match(message.html, copy);
  }
});

test("renders assignment and return-to-pending Email copy", () => {
  const cases = [
    ["assigned", "已指派", /管理者已指派此報修案件由您處理/],
    ["pending", "退回待處理", /您的報修案件已退回待處理/],
  ] as const;

  for (const [eventType, status, copy] of cases) {
    const message = buildMessage(eventType, {
      recipientRole: eventType === "assigned" ? "technician" : "reporter",
    });
    assert.equal(message.subject.includes(status), true);
    assert.match(message.text, copy);
    assert.match(message.html, copy);
  }
});

test("renders overdue Email with current status and overdue days", () => {
  const message = buildMessage("ticket_overdue", {
    eventAt: OVERDUE_EVENT_AT,
    recipientRole: "admin",
  }, {
    statusLabel: "待處理",
    updatedAt: OVERDUE_EVENT_AT,
  });

  assert.equal(message.subject, "【南臺校園維修通報系統】報修單 #12345678 已逾期");
  assert.match(message.html, /<strong>目前狀態：<\/strong>待處理/);
  assert.match(message.html, /<strong>逾期天數：<\/strong>2 天/);
  assert.match(message.text, /目前狀態：待處理/);
  assert.match(message.text, /逾期天數：2 天/);
});

test("renders SLA extension details for Admin", () => {
  const message = buildMessage("ticket_sla_extended", { recipientRole: "admin" }, {
    slaExtension: SLA_EXTENSION,
  });

  assert.equal(message.subject, "【南臺校園維修通報系統】報修單 #12345678 維修期限已延長");
  assert.match(message.html, /<strong>新期限：<\/strong>2026\/12\/20 23:59/);
  assert.match(message.html, /<strong>原因：<\/strong>等待零件/);
  assert.match(message.html, /<strong>處理者：<\/strong>技師 A/);
  assert.match(message.text, /新期限：2026\/12\/20 23:59/);
  assert.match(message.text, /原因：等待零件/);
  assert.match(message.text, /處理者：技師 A/);
});

test("keys retries by delivery while keeping recipient deliveries independent", () => {
  const first = buildMessage("completed", {
    id: "delivery-1",
  });
  const second = buildMessage("completed", {
    id: "delivery-2",
  });

  assert.equal(first.idempotencyKey, "repairhub:delivery:delivery-1");
  assert.notEqual(first.idempotencyKey, second.idempotencyKey);
});

test("renders accessible HTML and an equivalent plain-text alternative", () => {
  const rendered = renderTicketEmail({ ...createTicketData(), trackingUrl: TRACKING_URL }, "in_progress");

  assert.match(rendered.html, /<html lang="zh-Hant-TW" dir="ltr">/);
  assert.match(rendered.html, /<div lang="zh-Hant-TW" dir="ltr"/);
  assert.match(rendered.html, /<title>【南臺校園維修通報系統】案件 #12345678 已開始維修<\/title>/);
  assert.equal((rendered.html.match(/<h1/g) ?? []).length, 1);
  assert.match(rendered.html, />查看報修單進度<\/a>/);
  assert.match(rendered.text, /報修單編號：#12345678/);
  assert.match(rendered.text, /地點：行政大樓 3F 301/);
});

test("caps the new-ticket description summary at 160 characters", () => {
  const rendered = renderTicketEmail(
    { ...createTicketData({ description: "冷".repeat(200) }), trackingUrl: TRACKING_URL },
    "new_ticket",
    "technician",
  );

  const expectedSummary = `${"冷".repeat(157)}...`;
  assert.equal(rendered.html.includes(`<strong>問題描述：</strong>${expectedSummary}`), true);
  assert.equal(rendered.text.includes(`問題描述：${expectedSummary}`), true);
  assert.equal(rendered.html.includes(`<strong>問題描述：</strong>${"冷".repeat(158)}`), false);
});
