"use client";

import { useCallback, useEffect, useState } from "react";

import type { DragEndEvent, DragStartEvent } from "@dnd-kit/core";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { fetchTechnicianQueue } from "@/app/(main)/dashboard/(app)/tickets/_actions/queue-actions";
import { claimTicket } from "@/app/(main)/dashboard/(app)/tickets/[id]/_actions/ticket-actions";
import { getTicketStatusPresentation } from "@/components/tickets/ticket-status";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { getTicketById, type TicketRecord } from "@/server/tickets/query";

import { CompletionDialog } from "./completion-dialog";
import { KanbanCard } from "./kanban-card";
import { getKanbanAction, isKanbanColumn, KANBAN_COLUMNS, type KanbanColumn } from "./kanban-transitions";

interface KanbanBoardProps {
  initialTickets: TicketRecord[];
  userId: string;
  canViewReporter: boolean;
}

const COLUMN_EMPTY_HINTS: Record<KanbanColumn, string> = {
  pending: "目前無待處理案件",
  in_progress: "目前無維修中案件",
  completed: "目前無已完工案件",
};

export function KanbanBoard({ initialTickets, userId, canViewReporter }: KanbanBoardProps) {
  const [tickets, setTickets] = useState<TicketRecord[]>(initialTickets);
  const [pendingTickets, setPendingTickets] = useState<TicketRecord[]>([]);
  const [subscribedCategoryIds, setSubscribedCategoryIds] = useState<string[]>([]);
  const [isLoadingQueue, setIsLoadingQueue] = useState(true);
  const [queueError, setQueueError] = useState(false);
  const [activeTicket, setActiveTicket] = useState<TicketRecord | null>(null);
  const [completionTicket, setCompletionTicket] = useState<TicketRecord | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const supabase = createClient();

  const fetchSingleTicket = useCallback(
    async (ticketId: string): Promise<TicketRecord | null> => {
      return getTicketById(supabase, ticketId, {
        role: canViewReporter ? "technician" : null,
        userId,
      });
    },
    [supabase, canViewReporter, userId],
  );

  useEffect(() => {
    let isMounted = true;

    async function loadQueue() {
      setIsLoadingQueue(true);

      const result = await fetchTechnicianQueue();

      if (isMounted) {
        if (!result.success) {
          console.error("Error fetching technician queue:", result.error);
          setPendingTickets([]);
          setSubscribedCategoryIds([]);
          setQueueError(true);
        } else {
          setPendingTickets(result.tickets);
          setSubscribedCategoryIds(result.subscribedCategoryIds);
          setQueueError(false);
        }
        setIsLoadingQueue(false);
      }
    }

    void loadQueue();

    return () => {
      isMounted = false;
    };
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
          const newRecord = payload.new as { id: string; category_id: string; status: string };
          if (newRecord.status === "pending" && subscribedCategoryIds.includes(newRecord.category_id)) {
            const fetched = await fetchSingleTicket(newRecord.id);
            if (fetched && fetched.status === "pending") {
              setPendingTickets((prev) => {
                if (prev.some((t) => t.id === fetched.id)) return prev;
                return [fetched, ...prev];
              });
            }
          }
        },
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "tickets",
        },
        (payload) => {
          const updatedRecord = payload.new as { id: string; status: string };
          if (updatedRecord.status !== "pending") {
            setPendingTickets((prev) => prev.filter((t) => t.id !== updatedRecord.id));
          }
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [userId, subscribedCategoryIds, supabase, fetchSingleTicket]);

  const updateTicketStatus = useCallback((ticketId: string, status: TicketRecord["status"]) => {
    setTickets((prev) => prev.map((t) => (t.id === ticketId ? { ...t, status } : t)));
  }, []);

  const handleClaim = useCallback(async (ticket: TicketRecord) => {
    try {
      const res = await claimTicket(ticket.id);

      if (!res.success) {
        toast.error(res.error ?? "此案件已在處理中或接單失敗");
        return;
      }

      toast.success("已成功接單");
      setPendingTickets((prev) => prev.filter((t) => t.id !== ticket.id));
      setTickets((prev) =>
        prev.some((t) => t.id === ticket.id) ? prev : [{ ...ticket, status: "in_progress" }, ...prev],
      );
    } catch (err) {
      console.error("Failed to claim ticket:", err);
      toast.error("無法執行搶單，請檢查網路連線");
    }
  }, []);

  const handleDragStart = (event: DragStartEvent) => {
    setActiveTicket((event.active.data.current?.ticket as TicketRecord | undefined) ?? null);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const ticket = (event.active.data.current?.ticket as TicketRecord | undefined) ?? null;
    setActiveTicket(null);

    const targetColumn = KANBAN_COLUMNS.find((column) => column === event.over?.id);
    if (!ticket || !targetColumn || !isKanbanColumn(ticket.status)) return;

    const action = getKanbanAction(ticket.status, targetColumn);
    if (!action) return;

    if (action === "claim") {
      void handleClaim(ticket);
    } else {
      setCompletionTicket(ticket);
    }
  };

  const ticketsByColumn = (column: KanbanColumn): TicketRecord[] =>
    column === "pending" ? pendingTickets : tickets.filter((t) => t.status === column);

  const pendingEmptyHint = getPendingEmptyHint(queueError, subscribedCategoryIds.length);

  return (
    <div className="space-y-4">
      <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {KANBAN_COLUMNS.map((column) => (
            <KanbanColumnPanel
              key={column}
              column={column}
              tickets={ticketsByColumn(column)}
              canViewReporter={canViewReporter}
              isLoading={column === "pending" && isLoadingQueue}
              emptyHint={column === "pending" ? pendingEmptyHint : COLUMN_EMPTY_HINTS[column]}
            />
          ))}
        </div>

        <DragOverlay>
          {activeTicket ? (
            <div className="w-72">
              <KanbanCard ticket={activeTicket} canViewReporter={canViewReporter} />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      <CompletionDialog
        ticket={completionTicket}
        onClose={() => setCompletionTicket(null)}
        onCompleted={(ticketId) => updateTicketStatus(ticketId, "completed")}
      />
    </div>
  );
}

interface KanbanColumnPanelProps {
  column: KanbanColumn;
  tickets: TicketRecord[];
  canViewReporter: boolean;
  isLoading: boolean;
  emptyHint: string;
}

function KanbanColumnPanel({ column, tickets, canViewReporter, isLoading, emptyHint }: KanbanColumnPanelProps) {
  const { setNodeRef, isOver } = useDroppable({ id: column });
  const presentation = getTicketStatusPresentation(column);

  return (
    <section className="bg-muted/30 flex min-h-64 flex-col rounded-xl border p-3">
      <header className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className={cn("size-2 shrink-0 rounded-full", presentation.dotClass)} aria-hidden="true" />
          <h2 className="text-foreground text-sm font-semibold">{presentation.label}</h2>
        </div>
        <span className="text-muted-foreground text-xs font-medium">{tickets.length}</span>
      </header>

      <div
        ref={setNodeRef}
        className={cn(
          "flex-1 space-y-3 rounded-lg p-1 transition-colors",
          isOver && "bg-primary/5 ring-primary/30 ring-1",
        )}
      >
        {isLoading && (
          <div className="text-muted-foreground flex items-center justify-center gap-2 py-8 text-xs">
            <Loader2 className="text-primary size-4 animate-spin" />
            <span>載入待處理案件中...</span>
          </div>
        )}
        {!isLoading && tickets.length === 0 && (
          <p className="text-muted-foreground py-8 text-center text-xs">{emptyHint}</p>
        )}
        {!isLoading &&
          tickets.map((ticket) => (
            <DraggableKanbanCard key={ticket.id} ticket={ticket} canViewReporter={canViewReporter} />
          ))}
      </div>
    </section>
  );
}

function getPendingEmptyHint(queueError: boolean, subscribedCategoryCount: number): string {
  if (queueError) return "待處理案件載入失敗，請重新整理頁面。";
  if (subscribedCategoryCount === 0) return "未訂閱任何報修類別，請聯絡管理者設定您的專業類別。";
  return COLUMN_EMPTY_HINTS.pending;
}

function DraggableKanbanCard({ ticket, canViewReporter }: { ticket: TicketRecord; canViewReporter: boolean }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: ticket.id,
    data: { ticket },
  });

  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      className={cn("cursor-grab touch-none active:cursor-grabbing", isDragging && "opacity-40")}
    >
      <KanbanCard ticket={ticket} canViewReporter={canViewReporter} />
    </div>
  );
}
