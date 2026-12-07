"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { Bell } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import { formatShortDateTime } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { markAllNotificationsRead, markNotificationRead } from "@/server/notifications/actions";
import type { NotificationEventType, NotificationItem, NotificationsResult } from "@/server/notifications/read";

interface NotificationBellProps {
  result: NotificationsResult;
}

const NOTIFICATION_LABELS: Record<NotificationEventType, string> = {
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

export function NotificationBell({ result }: NotificationBellProps) {
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();
  const badge = result.unreadCount > 9 ? "9+" : String(result.unreadCount);

  function handleNotificationClick(notification: NotificationItem, event: Event) {
    event.preventDefault();
    setError(null);
    if (notification.isRead) {
      router.push(`/dashboard/tickets/${notification.ticketId}`);
      return;
    }

    startTransition(async () => {
      const actionResult = await markNotificationRead(notification.id);
      if (!actionResult.success) {
        setError(actionResult.error);
        return;
      }
      router.push(`/dashboard/tickets/${actionResult.ticketId}`);
    });
  }

  function handleMarkAllClick(event: Event) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const actionResult = await markAllNotificationsRead();
      if (!actionResult.success) {
        setError(actionResult.error);
        return;
      }
    });
  }

  return (
    <div className="flex justify-center">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={`通知，${result.unreadCount} 則未讀`} className="relative">
            <Bell aria-hidden="true" className="size-4" />
            {result.unreadCount > 0 ? (
              <span
                aria-hidden="true"
                className="bg-destructive text-destructive-foreground absolute -top-1 -right-1 flex size-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-medium"
              >
                {badge}
              </span>
            ) : null}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="h-80 w-[calc(100vw-1.5rem)] max-w-80 p-0">
          <ScrollArea className="h-full p-1">
            <DropdownMenuLabel>通知</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {result.unreadCount > 0 ? (
              <DropdownMenuItem disabled={isPending} onSelect={handleMarkAllClick}>
                全部已讀
              </DropdownMenuItem>
            ) : null}
            {error ? (
              <DropdownMenuLabel role="alert" className="text-destructive">
                {error}
              </DropdownMenuLabel>
            ) : null}
            {result.notifications.length === 0 ? (
              <DropdownMenuLabel className="text-muted-foreground font-normal">目前沒有通知</DropdownMenuLabel>
            ) : (
              result.notifications.map((notification) => (
                <DropdownMenuItem
                  key={notification.id}
                  className="block rounded-md px-1.5 py-2"
                  disabled={isPending}
                  onSelect={(event) => handleNotificationClick(notification, event)}
                >
                  <span className="flex flex-col gap-1">
                    <span className="flex w-full items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          aria-hidden="true"
                          className={cn(
                            "size-1.5 shrink-0 rounded-full",
                            notification.isRead ? "bg-transparent" : "bg-primary",
                          )}
                        />
                        <span className="min-w-0 truncate font-medium">
                          {NOTIFICATION_LABELS[notification.eventType]}
                          {notification.ticket ? ` #${notification.ticketId.slice(0, 8)}` : ""}
                        </span>
                      </span>
                      <span className="text-muted-foreground block shrink-0 font-mono text-xs">
                        {formatShortDateTime(notification.createdAt)}
                      </span>
                    </span>
                    {notification.ticket ? (
                      <span className="text-muted-foreground block text-xs">
                        {notification.ticket.category}・
                        {notification.ticket.space
                          ? `${notification.ticket.building} - ${notification.ticket.space}`
                          : notification.ticket.building}
                      </span>
                    ) : null}
                  </span>
                  {notification.ticket ? (
                    <span className="text-muted-foreground mt-1 line-clamp-2 block w-full text-xs leading-relaxed">
                      {notification.ticket.description}
                    </span>
                  ) : null}
                </DropdownMenuItem>
              ))
            )}
          </ScrollArea>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
