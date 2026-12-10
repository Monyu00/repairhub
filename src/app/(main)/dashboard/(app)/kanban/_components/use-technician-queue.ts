import { useCallback, useEffect, useState } from "react";

import { fetchEligibleTechnicianQueueTicket } from "@/app/(main)/dashboard/(app)/tickets/_actions/queue-actions";
import { claimTicket } from "@/app/(main)/dashboard/(app)/tickets/[id]/_actions/ticket-actions";
import { createClient } from "@/lib/supabase/client";
import type { TicketRecord } from "@/server/tickets/query";

import {
  claimQueueTicket,
  completeTicket as completeTicketState,
  mergeEligibleQueueTicket,
  type QueueRealtimeEvent,
  rollbackClaimQueueTicket,
} from "./technician-queue-state";

export interface InitialTechnicianQueueInput {
  tickets: TicketRecord[];
  technicianCategoryIds: string[];
  queueError?: boolean;
}

interface UseTechnicianQueueOptions {
  initialQueue: InitialTechnicianQueueInput;
  userId: string;
}

export function useTechnicianQueue({ initialQueue, userId }: UseTechnicianQueueOptions) {
  const [tickets, setTickets] = useState<TicketRecord[]>(initialQueue.tickets);
  const [technicianCategoryIds] = useState<string[]>(initialQueue.technicianCategoryIds);
  const [queueError] = useState(Boolean(initialQueue.queueError));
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
    if (technicianCategoryIds.length === 0) return;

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
  }, [applyTicketChange, userId, technicianCategoryIds, supabase]);

  const confirmClaim = useCallback(async (ticket: TicketRecord) => {
    setTickets((prev) => claimQueueTicket(prev, ticket));
    const result = await claimTicket(ticket.id);
    if (!result.success) {
      setTickets((prev) => rollbackClaimQueueTicket(prev, ticket));
    }
    return result;
  }, []);

  const completeTicket = useCallback((ticketId: string) => {
    setTickets((prev) => completeTicketState(prev, ticketId));
  }, []);

  return { tickets, technicianCategoryIds, queueError, confirmClaim, completeTicket };
}
