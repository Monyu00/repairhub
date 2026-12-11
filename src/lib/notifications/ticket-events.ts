// App 側 Ticket Event 單一來源：identity、in-app 子集位元、bell label。
// 純 module（無 server-only 依賴），client component 可直接 import。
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

export const TICKET_EVENT_IN_APP = {
  new_ticket: true,
  report_submitted: false,
  assigned: true,
  pending: true,
  in_progress: true,
  completed: true,
  closed: true,
  cancelled: true,
  ticket_overdue: true,
  ticket_sla_extended: true,
} as const satisfies Record<TicketNotificationEvent, boolean>;

export type InAppTicketNotificationEvent = {
  [K in TicketNotificationEvent]: (typeof TICKET_EVENT_IN_APP)[K] extends true ? K : never;
}[TicketNotificationEvent];

export const IN_APP_TICKET_EVENTS = TICKET_NOTIFICATION_EVENTS.filter(
  (event): event is InAppTicketNotificationEvent => TICKET_EVENT_IN_APP[event],
);

export const TICKET_EVENT_LABELS: Record<InAppTicketNotificationEvent, string> = {
  new_ticket: "新報修單",
  assigned: "已指派",
  pending: "退回待處理",
  in_progress: "維修中",
  completed: "已完工",
  closed: "已結案",
  cancelled: "已取消",
  ticket_overdue: "逾期通知",
  ticket_sla_extended: "維修期限延長通知",
};

export function isTicketNotificationEvent(value: string): value is TicketNotificationEvent {
  return (TICKET_NOTIFICATION_EVENTS as readonly string[]).includes(value);
}

export function isInAppTicketNotificationEvent(value: string): value is InAppTicketNotificationEvent {
  return isTicketNotificationEvent(value) && TICKET_EVENT_IN_APP[value];
}
