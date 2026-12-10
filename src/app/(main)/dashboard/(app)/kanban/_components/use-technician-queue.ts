import { useCallback, useEffect, useState } from "react";

import { fetchEligibleTechnicianQueueTicket } from "@/app/(main)/dashboard/(app)/tickets/_actions/queue-actions";
import { claimTicket } from "@/app/(main)/dashboard/(app)/tickets/[id]/_actions/ticket-actions";
import { createClient } from "@/lib/supabase/client";
import type { TicketRecord } from "@/server/tickets/query";

import {
  claimQueueTicket,
  completeQueueTicket,
  mergeEligibleQueueTicket,
  type QueueRealtimeEvent,
} from "./technician-queue-state";

interface UseTechnicianQueueOptions {
  initialTickets: TicketRecord[];
  userId: string;
  initialSubscribedCategoryIds?: string[];
  initialQueueError?: boolean;
}

export function useTechnicianQueue({
  initialTickets,
  userId,
  initialSubscribedCategoryIds = [],
  initialQueueError = false,
}: UseTechnicianQueueOptions) {
  const [tickets, setTickets] = useState<TicketRecord[]>(initialTickets);
  const [subscribedCategoryIds] = useState<string[]>(initialSubscribedCategoryIds);
  const [queueError] = useState(initialQueueError);
  const supabase = createClient();

  const applyTicketChange = useCallback(async (ticketId: string, event: QueueRealtimeEvent) => {
    const result = await fetchEligibleTechnicianQueueTicket(ticketId);
    if (!result.success) {
      console.error("Error fetching ticket eligibility:", result.error);
      return;
    }

    setTickets((prev) => mergeEligibleQueueTicket(prev, event, ticketId, result.ticket));
  }, []);

  useEffect(() => {
    if (subscribedCategoryIds.length === 0) return;

    const channelName = `technician-kanban-pending-${userId}`;
    const channel = supabase.channel(channelName);

    channel
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "tickets",
          filter: "status=eq.pending",
        },
        async (payload) => {
          const newRecord = payload.new as { id: string };
          await applyTicketChange(newRecord.id, "INSERT");
        },
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "tickets",
        },
        async (payload) => {
          const updatedRecord = payload.new as { id: string };
          await applyTicketChange(updatedRecord.id, "UPDATE");
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [applyTicketChange, userId, subscribedCategoryIds, supabase]);

  const confirmClaim = useCallback(async (ticket: TicketRecord) => {
    const result = await claimTicket(ticket.id);
    if (result.success) {
      setTickets((prev) => claimQueueTicket(prev, ticket));
    }
    return result;
  }, []);

  const complete = useCallback((ticketId: string) => {
    setTickets((prev) => completeQueueTicket(prev, ticketId));
  }, []);

  return { tickets, subscribedCategoryIds, queueError, confirmClaim, complete };
}
