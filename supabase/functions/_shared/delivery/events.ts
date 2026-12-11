export const TICKET_NOTIFICATION_EVENTS = [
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
] as const;

export type TicketNotificationEvent = (typeof TICKET_NOTIFICATION_EVENTS)[number];

export function isTicketNotificationEvent(value: string): value is TicketNotificationEvent {
  return (TICKET_NOTIFICATION_EVENTS as readonly string[]).includes(value);
}

export type EmailRecipientRole = "reporter" | "technician" | "admin";

export interface TicketDiscordPresentation {
  label: string;
  color: number;
}

export const TICKET_EVENT_DISCORD_PRESENTATION: Record<TicketNotificationEvent, TicketDiscordPresentation> = {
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
};

// Email status label; overdue/SLA events fall back to 未知狀態, matching legacy behavior.
export function ticketStatusLabel(value: string): string {
  if (isTicketNotificationEvent(value) && value !== "ticket_overdue" && value !== "ticket_sla_extended") {
    return TICKET_EVENT_DISCORD_PRESENTATION[value].label;
  }

  return "未知狀態";
}

export interface TicketEmailCopy {
  subject: (shortId: string, categoryName: string) => string;
  heading: string;
  intro: string;
  guidance?: string;
}

// `default` carries the copy shared by every supported role; `roles` lists the supported
// roles and holds only the fields that differ from `default`. An empty override means the
// role exists but shares the default copy.
interface TicketEmailEventCopy {
  default: TicketEmailCopy;
  roles: Partial<Record<EmailRecipientRole, Partial<TicketEmailCopy>>>;
}

const TICKET_EMAIL_COPY: Record<TicketNotificationEvent, TicketEmailEventCopy> = {
  new_ticket: {
    default: {
      subject: (shortId, categoryName) => `【南臺校園維修通報系統】新報修案件 #${shortId}：${categoryName}`,
      heading: "新報修案件需要處理",
      intro: "您好，有新的報修案件符合您訂閱的類別。",
    },
    roles: {
      technician: {},
      admin: {
        heading: "有新報修案件待處理",
        intro: "您好，有新的報修案件待處理。",
      },
    },
  },
  report_submitted: {
    default: {
      subject: (shortId) => `【南臺校園維修通報系統】報修已收到 #${shortId}`,
      heading: "報修已成功送出",
      intro: "您好，您的報修已成功送出，我們會盡快安排人員處理。",
    },
    roles: { reporter: {} },
  },
  assigned: {
    default: {
      subject: (shortId) => `【南臺校園維修通報系統】案件 #${shortId} 已指派給您`,
      heading: "案件已指派給您",
      intro: "您好，管理者已指派此報修案件由您處理。",
    },
    roles: { technician: {} },
  },
  pending: {
    default: {
      subject: (shortId) => `【南臺校園維修通報系統】案件 #${shortId} 已退回待處理`,
      heading: "案件已退回待處理",
      intro: "您好，此報修案件已退回待處理。",
    },
    roles: {
      reporter: { intro: "您好，您的報修案件已退回待處理，系統會重新安排處理。" },
      technician: { intro: "您好，此報修案件已退回待處理，可重新接手或等待管理員指派。" },
      admin: {},
    },
  },
  in_progress: {
    default: {
      subject: (shortId) => `【南臺校園維修通報系統】案件 #${shortId} 已開始維修`,
      heading: "案件已開始維修",
      intro: "您好，此報修案件已開始處理。",
    },
    roles: {
      reporter: { intro: "您好，您的報修案件已由維修人員開始處理。" },
      technician: {
        subject: (shortId) => `【南臺校園維修通報系統】案件 #${shortId} 已由您接手`,
        heading: "案件已由您接手",
        intro: "您好，您已接手此報修案件，目前狀態為維修中。",
      },
      admin: {},
    },
  },
  completed: {
    default: {
      subject: (shortId) => `【南臺校園維修通報系統】案件 #${shortId} 已完工`,
      heading: "案件已完工",
      intro: "您好，此報修案件已完工，等待報修人確認修復結果。",
    },
    roles: {
      reporter: {
        subject: (shortId) => `【南臺校園維修通報系統】案件 #${shortId} 已完工，請確認`,
        heading: "案件已完工，請確認修復結果",
        intro: "您好，您的報修案件已完工，請前往案件頁確認修復結果。",
        guidance: "若您在 7 天內未確認修復結果，系統將自動結案。",
      },
      technician: {},
      admin: {},
    },
  },
  closed: {
    default: {
      subject: (shortId) => `【南臺校園維修通報系統】案件 #${shortId} 已結案`,
      heading: "案件已結案",
      intro: "您好，此報修案件已完成並結案。",
    },
    roles: {
      reporter: { intro: "您好，您的報修案件已完成並結案。" },
      technician: {},
      admin: {},
    },
  },
  cancelled: {
    default: {
      subject: (shortId) => `【南臺校園維修通報系統】案件 #${shortId} 已取消`,
      heading: "案件已取消",
      intro: "您好，此報修案件已取消。",
    },
    roles: {
      reporter: { intro: "您好，您的報修案件已取消，若仍需處理請重新報修。" },
      technician: {},
      admin: {},
    },
  },
  ticket_overdue: {
    default: {
      subject: (shortId) => `【南臺校園維修通報系統】報修單 #${shortId} 已逾期`,
      heading: "報修單已逾期",
      intro: "您好，此報修單已超過有效處理期限。",
    },
    roles: { admin: {} },
  },
  ticket_sla_extended: {
    default: {
      subject: (shortId) => `【南臺校園維修通報系統】報修單 #${shortId} 維修期限已延長`,
      heading: "維修期限已延長",
      intro: "您好，此報修單的維修期限已延長。",
    },
    roles: { admin: {} },
  },
};

export function getTicketEmailCopy(
  event: TicketNotificationEvent,
  recipientRole: EmailRecipientRole,
): TicketEmailCopy {
  const entry = TICKET_EMAIL_COPY[event];
  const override = entry.roles[recipientRole];
  if (!override) {
    throw new Error(`Unsupported Email copy for ${event} and ${recipientRole}.`);
  }

  return { ...entry.default, ...override };
}
