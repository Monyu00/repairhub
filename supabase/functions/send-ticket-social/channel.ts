import type { TicketNotificationEvent } from "../_shared/delivery/events.ts";
import {
  type ClaimedDelivery,
  type DeliveryChannel,
  type DeliveryRepository,
  type DeliverySender,
  DeliverySendError,
} from "../_shared/delivery/execution.ts";
import { getOverdueDays } from "../_shared/delivery/overdue-days.ts";

const STATUS_PRESENTATIONS: Record<TicketNotificationEvent, { label: string; color: number }> = {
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

export interface ClaimedSocialDelivery extends ClaimedDelivery {
  targetFingerprint: string;
}

export interface TicketSocialDisplayData {
  ticketId: string;
  webhookUrl: string;
  statusLabel?: string;
  categoryName: string;
  location: string;
  updatedAt: string;
  slaExtension?: { deadline: string; reason: string; handler: string };
}

export interface DiscordMessage {
  webhookUrl: string;
  embeds: {
    title: string;
    url: string;
    color: number;
    fields: { name: string; value: string; inline?: boolean }[];
  }[];
  allowedMentions: { parse: [] };
}

export type SocialRepository = DeliveryRepository<ClaimedSocialDelivery, TicketSocialDisplayData>;
export type DiscordSender = DeliverySender<DiscordMessage>;

export class DiscordSendError extends DeliverySendError {
  constructor(message: string, options: { retryable: boolean }) {
    super(message, options);
    this.name = "DiscordSendError";
  }
}

export class MissingSocialTargetError extends Error {
  constructor() {
    super("No active social target");
    this.name = "MissingSocialTargetError";
  }
}

function formatTaipeiDateTime(value: string): string {
  return new Intl.DateTimeFormat("zh-TW", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "Asia/Taipei",
  }).format(new Date(value));
}

function renderDiscordEmbed(
  eventType: TicketNotificationEvent,
  ticket: TicketSocialDisplayData,
  trackingUrl: string,
): DiscordMessage["embeds"][number] {
  const overdueDays = eventType === "ticket_overdue"
    ? getOverdueDays(ticket.updatedAt, new Date(), !!ticket.slaExtension)
    : null;
  const presentation = STATUS_PRESENTATIONS[eventType];

  return {
    title: `${presentation.label} · #${ticket.ticketId.slice(0, 8)}`,
    url: trackingUrl,
    color: presentation.color,
    fields: [
      { name: "類別", value: ticket.categoryName, inline: true },
      { name: "地點", value: ticket.location, inline: true },
      ...(eventType === "ticket_overdue" || eventType === "ticket_sla_extended"
        ? [{ name: "目前狀態", value: ticket.statusLabel ?? "未知狀態", inline: true }]
        : []),
      ...(overdueDays ? [{ name: "逾期天數", value: `${overdueDays} 天`, inline: true }] : []),
      ...(ticket.slaExtension
        ? [
          { name: "新期限", value: formatTaipeiDateTime(ticket.slaExtension.deadline), inline: true },
          { name: "原因", value: ticket.slaExtension.reason, inline: true },
          { name: "處理者", value: ticket.slaExtension.handler, inline: true },
        ]
        : []),
      { name: "更新時間", value: formatTaipeiDateTime(ticket.updatedAt) },
    ],
  };
}

export const socialChannel: DeliveryChannel<ClaimedSocialDelivery, TicketSocialDisplayData, DiscordMessage> = {
  name: "Discord",
  renderError: "Failed to render Discord message",
  validateTarget: () => null,
  readFailure: (error) =>
    error instanceof MissingSocialTargetError
      ? { status: 422, error: "Missing social target", logError: error.message }
      : null,
  buildMessage: (_delivery, ticketData, trackingUrl, eventType) => ({
    webhookUrl: ticketData.webhookUrl,
    embeds: [renderDiscordEmbed(eventType, ticketData, trackingUrl)],
    allowedMentions: { parse: [] },
  }),
};
