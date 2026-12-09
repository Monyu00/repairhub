import type { TicketNotificationEvent } from "../_shared/delivery/events.ts";
import { getOverdueDays } from "../_shared/delivery/overdue-days.ts";

export type EmailRecipientRole = "reporter" | "technician" | "admin";

export interface TicketEmailData {
  ticketId: string;
  statusLabel: string;
  categoryName: string;
  description: string;
  location: string;
  updatedAt: string;
  overdueDays?: number | null;
  slaExtension?: { deadline: string; reason: string; handler: string };
  trackingUrl: string;
}

export function ticketStatusLabel(eventType: string): string {
  switch (eventType) {
    case "new_ticket":
      return "待處理";
    case "report_submitted":
      return "待處理";
    case "assigned":
      return "已指派";
    case "pending":
      return "退回待處理";
    case "in_progress":
      return "維修中";
    case "completed":
      return "已完工";
    case "closed":
      return "已結案";
    case "cancelled":
      return "已取消";
    default:
      return "未知狀態";
  }
}

interface TicketEmailCopy {
  subject: (shortId: string, categoryName: string) => string;
  heading: string;
  intro: string;
  guidance?: string;
}

const TICKET_EMAIL_COPY: Record<
  TicketNotificationEvent,
  Partial<Record<EmailRecipientRole, TicketEmailCopy>>
> = {
  new_ticket: {
    technician: {
      subject: (shortId, categoryName) => `【南臺校園維修通報系統】新報修案件 #${shortId}：${categoryName}`,
      heading: "新報修案件需要處理",
      intro: "您好，有新的報修案件符合您訂閱的類別。",
    },
    admin: {
      subject: (shortId, categoryName) => `【南臺校園維修通報系統】新報修案件 #${shortId}：${categoryName}`,
      heading: "有新報修案件待處理",
      intro: "您好，有新的報修案件待處理。",
    },
  },
  report_submitted: {
    reporter: {
      subject: (shortId) => `【南臺校園維修通報系統】報修已收到 #${shortId}`,
      heading: "報修已成功送出",
      intro: "您好，您的報修已成功送出，我們會盡快安排人員處理。",
    },
  },
  assigned: {
    technician: {
      subject: (shortId) => `【南臺校園維修通報系統】案件 #${shortId} 已指派給您`,
      heading: "案件已指派給您",
      intro: "您好，管理者已指派此報修案件由您處理。",
    },
  },
  pending: {
    reporter: {
      subject: (shortId) => `【南臺校園維修通報系統】案件 #${shortId} 已退回待處理`,
      heading: "案件已退回待處理",
      intro: "您好，您的報修案件已退回待處理，系統會重新安排處理。",
    },
    technician: {
      subject: (shortId) => `【南臺校園維修通報系統】案件 #${shortId} 已退回待處理`,
      heading: "案件已退回待處理",
      intro: "您好，此報修案件已退回待處理，可重新接手或等待管理員指派。",
    },
    admin: {
      subject: (shortId) => `【南臺校園維修通報系統】案件 #${shortId} 已退回待處理`,
      heading: "案件已退回待處理",
      intro: "您好，此報修案件已退回待處理。",
    },
  },
  in_progress: {
    reporter: {
      subject: (shortId) => `【南臺校園維修通報系統】案件 #${shortId} 已開始維修`,
      heading: "案件已開始維修",
      intro: "您好，您的報修案件已由維修人員開始處理。",
    },
    technician: {
      subject: (shortId) => `【南臺校園維修通報系統】案件 #${shortId} 已由您接手`,
      heading: "案件已由您接手",
      intro: "您好，您已接手此報修案件，目前狀態為維修中。",
    },
    admin: {
      subject: (shortId) => `【南臺校園維修通報系統】案件 #${shortId} 已開始維修`,
      heading: "案件已開始維修",
      intro: "您好，此報修案件已開始處理。",
    },
  },
  completed: {
    reporter: {
      subject: (shortId) => `【南臺校園維修通報系統】案件 #${shortId} 已完工，請確認`,
      heading: "案件已完工，請確認修復結果",
      intro: "您好，您的報修案件已完工，請前往案件頁確認修復結果。",
      guidance: "若您在 7 天內未確認修復結果，系統將自動結案。",
    },
    technician: {
      subject: (shortId) => `【南臺校園維修通報系統】案件 #${shortId} 已完工`,
      heading: "案件已完工",
      intro: "您好，此報修案件已完工，等待報修人確認修復結果。",
    },
    admin: {
      subject: (shortId) => `【南臺校園維修通報系統】案件 #${shortId} 已完工`,
      heading: "案件已完工",
      intro: "您好，此報修案件已完工，等待報修人確認修復結果。",
    },
  },
  closed: {
    reporter: {
      subject: (shortId) => `【南臺校園維修通報系統】案件 #${shortId} 已結案`,
      heading: "案件已結案",
      intro: "您好，您的報修案件已完成並結案。",
    },
    technician: {
      subject: (shortId) => `【南臺校園維修通報系統】案件 #${shortId} 已結案`,
      heading: "案件已結案",
      intro: "您好，此報修案件已完成並結案。",
    },
    admin: {
      subject: (shortId) => `【南臺校園維修通報系統】案件 #${shortId} 已結案`,
      heading: "案件已結案",
      intro: "您好，此報修案件已完成並結案。",
    },
  },
  cancelled: {
    reporter: {
      subject: (shortId) => `【南臺校園維修通報系統】案件 #${shortId} 已取消`,
      heading: "案件已取消",
      intro: "您好，您的報修案件已取消，若仍需處理請重新報修。",
    },
    technician: {
      subject: (shortId) => `【南臺校園維修通報系統】案件 #${shortId} 已取消`,
      heading: "案件已取消",
      intro: "您好，此報修案件已取消。",
    },
    admin: {
      subject: (shortId) => `【南臺校園維修通報系統】案件 #${shortId} 已取消`,
      heading: "案件已取消",
      intro: "您好，此報修案件已取消。",
    },
  },
  ticket_overdue: {
    admin: {
      subject: (shortId) => `【南臺校園維修通報系統】報修單 #${shortId} 已逾期`,
      heading: "報修單已逾期",
      intro: "您好，此報修單已超過有效處理期限。",
    },
  },
  ticket_sla_extended: {
    admin: {
      subject: (shortId) => `【南臺校園維修通報系統】報修單 #${shortId} 維修期限已延長`,
      heading: "維修期限已延長",
      intro: "您好，此報修單的維修期限已延長。",
    },
  },
};

function getEmailCopy(
  eventType: TicketNotificationEvent,
  recipientRole: EmailRecipientRole,
): TicketEmailCopy {
  const copy = TICKET_EMAIL_COPY[eventType][recipientRole];
  if (!copy) {
    throw new Error(`Unsupported Email copy for ${eventType} and ${recipientRole}.`);
  }

  return copy;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formatUpdatedAt(value: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat("zh-TW", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function formatSlaDeadline(value: string): string {
  return new Intl.DateTimeFormat("zh-TW", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Taipei",
  }).format(new Date(value));
}

function summarizeDescription(value: string): string {
  const characters = Array.from(value.trim());
  if (characters.length <= 160) {
    return characters.join("");
  }

  return `${characters.slice(0, 157).join("")}...`;
}

export function renderTicketEmail(
  data: TicketEmailData,
  eventType: TicketNotificationEvent,
  recipientRole: EmailRecipientRole = "reporter",
): { subject: string; html: string; text: string } {
  const shortId = data.ticketId.slice(0, 8);
  const updatedAt = formatUpdatedAt(data.updatedAt);
  const overdueDays = eventType === "ticket_overdue"
    ? getOverdueDays(data.updatedAt, new Date(), !!data.slaExtension)
    : null;
  const copy = getEmailCopy(eventType, recipientRole);
  const subject = copy.subject(shortId, data.categoryName);
  const categoryName = escapeHtml(data.categoryName);
  const descriptionSummary = eventType === "new_ticket" ? summarizeDescription(data.description) : "";
  const descriptionHtml = descriptionSummary
    ? `<p style="margin:0 0 12px;font-size:16px;line-height:1.7;"><strong>問題描述：</strong>${
      escapeHtml(descriptionSummary)
    }</p>`
    : "";
  const location = escapeHtml(data.location);
  const escapedUpdatedAt = escapeHtml(updatedAt);
  const overdueDaysHtml = overdueDays
    ? `<p style="margin:0 0 12px;font-size:16px;line-height:1.7;"><strong>逾期天數：</strong>${overdueDays} 天</p>`
    : "";
  const overdueDaysText = overdueDays ? `逾期天數：${overdueDays} 天\n` : "";
  const slaExtension = eventType === "ticket_sla_extended" ? data.slaExtension : undefined;
  const slaDeadline = slaExtension ? formatSlaDeadline(slaExtension.deadline) : "";
  const slaHtml = slaExtension
    ? `<p style="margin:0 0 12px;font-size:16px;line-height:1.7;"><strong>新期限：</strong>${
      escapeHtml(slaDeadline)
    }</p>
      <p style="margin:0 0 12px;font-size:16px;line-height:1.7;"><strong>原因：</strong>${
      escapeHtml(slaExtension.reason)
    }</p>
      <p style="margin:0 0 12px;font-size:16px;line-height:1.7;"><strong>處理者：</strong>${
      escapeHtml(slaExtension.handler)
    }</p>`
    : "";
  const slaText = slaExtension
    ? `新期限：${slaDeadline}\n原因：${slaExtension.reason}\n處理者：${slaExtension.handler}\n`
    : "";
  const trackingUrl = escapeHtml(data.trackingUrl);
  const guidance = copy.guidance
    ? `<p style="margin:0 0 24px;font-size:16px;line-height:1.7;"><strong>${escapeHtml(copy.guidance)}</strong></p>`
    : "";

  const html = `<!doctype html>
<html lang="zh-Hant-TW" dir="ltr">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin:0;padding:24px;background:#f8fafc;color:#1f2937;font-family:Arial,sans-serif;">
    <div lang="zh-Hant-TW" dir="ltr" style="max-width:600px;margin:0 auto;padding:32px;background:#ffffff;border:1px solid #e2e8f0;border-radius:8px;">
      <h1 style="margin:0 0 20px;font-size:24px;line-height:1.35;color:#111827;">${escapeHtml(copy.heading)}</h1>
      <p style="margin:0 0 20px;font-size:16px;line-height:1.7;">${escapeHtml(copy.intro)}</p>
      <p style="margin:0 0 12px;font-size:16px;line-height:1.7;"><strong>報修單編號：</strong>#${
    escapeHtml(shortId)
  }</p>
      <p style="margin:0 0 12px;font-size:16px;line-height:1.7;"><strong>目前狀態：</strong>${
    escapeHtml(data.statusLabel)
  }</p>
      <p style="margin:0 0 12px;font-size:16px;line-height:1.7;"><strong>報修類別：</strong>${categoryName}</p>
      ${descriptionHtml}
      <p style="margin:0 0 12px;font-size:16px;line-height:1.7;"><strong>地點：</strong>${location}</p>
      ${overdueDaysHtml}
      ${slaHtml}
      <p style="margin:0 0 12px;font-size:16px;line-height:1.7;"><strong>更新時間：</strong>${escapedUpdatedAt}</p>
      ${guidance}
      <a href="${trackingUrl}" style="display:inline-block;min-height:20px;padding:14px 24px;background:#1d4ed8;color:#ffffff;font-size:16px;font-weight:700;line-height:20px;text-decoration:none;border-radius:6px;">查看報修單進度</a>
      <p style="margin:28px 0 0;color:#475569;font-size:14px;line-height:1.6;">此為系統自動發出的通知信，請勿直接回覆。</p>
    </div>
  </body>
</html>`;

  const text = `南臺校園維修通報系統 報修通知

${copy.heading}

${copy.intro}
${copy.guidance ?? ""}

報修單編號：#${shortId}
目前狀態：${data.statusLabel}
報修類別：${data.categoryName}
${descriptionSummary ? `問題描述：${descriptionSummary}\n` : ""}地點：${data.location}
${overdueDaysText}${slaText}更新時間：${updatedAt}

查看報修單進度：${data.trackingUrl}

此為系統自動發出的通知信，請勿直接回覆。`;

  return { subject, html, text };
}
