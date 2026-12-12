"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { usePathname, useSearchParams } from "next/navigation";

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
import { GripVertical } from "lucide-react";
import { toast } from "sonner";

import { ClaimConfirmDialog } from "@/components/tickets/claim-confirm-dialog";
import { getTicketStatusPresentation } from "@/components/tickets/ticket-status";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import type { TicketRecord } from "@/server/tickets/query";

import { CompletionDialog } from "./completion-dialog";
import { KanbanCard } from "./kanban-card";
import { KanbanTableView } from "./kanban-table";
import { KanbanToolbar } from "./kanban-toolbar";
import { getKanbanAction, isKanbanColumn, KANBAN_COLUMNS, type KanbanColumn } from "./kanban-transitions";
import {
  matchesKanbanSearch,
  matchesKanbanStatus,
  parseKanbanSortParam,
  parseKanbanStatusFilterParam,
  parseKanbanViewParam,
  sortKanbanTickets,
} from "./kanban-view-state";
import type { InitialTechnicianQueueInput } from "./use-technician-queue";
import { useTechnicianQueue } from "./use-technician-queue";

interface KanbanBoardProps {
  initialQueue: InitialTechnicianQueueInput;
  userId: string;
  canViewReporter: boolean;
}

const COLUMN_EMPTY_HINTS: Record<KanbanColumn, string> = {
  pending: "目前無待處理案件",
  in_progress: "目前無維修中案件",
  completed: "目前無已完工案件",
};

export function KanbanBoard({ initialQueue, userId, canViewReporter }: KanbanBoardProps) {
  const { tickets, technicianCategoryIds, queueError, confirmClaim, completeTicket } = useTechnicianQueue({
    initialQueue,
    userId,
  });
  const [dragOverlayTicket, setDragOverlayTicket] = useState<TicketRecord | null>(null);
  const [completionTicket, setCompletionTicket] = useState<TicketRecord | null>(null);
  const [claimCandidate, setClaimCandidate] = useState<TicketRecord | null>(null);
  const [isMounted, setIsMounted] = useState(false);

  // dnd-kit generates element ids from a counter that diverges between SSR and client hydration.
  useEffect(() => {
    setIsMounted(true);
  }, []);

  const searchParams = useSearchParams();
  const pathname = usePathname();
  const view = parseKanbanViewParam(searchParams.get("view") ?? undefined);
  const query = searchParams.get("q") ?? "";
  const sort = parseKanbanSortParam(searchParams.get("sort") ?? undefined);
  const statusFilter = parseKanbanStatusFilterParam(searchParams.get("status") ?? undefined);
  const returnTo = searchParams.size > 0 ? `${pathname}?${searchParams.toString()}` : pathname;

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const filteredTickets = useMemo(() => {
    if (!query.trim()) return tickets;
    return tickets.filter((ticket) => matchesKanbanSearch(ticket, query));
  }, [tickets, query]);

  const tableTickets = useMemo(() => {
    return filteredTickets.filter((ticket) => matchesKanbanStatus(ticket, statusFilter));
  }, [filteredTickets, statusFilter]);

  const sortedTickets = useMemo(() => {
    return sortKanbanTickets(tableTickets, sort);
  }, [tableTickets, sort]);

  const clearDragOverlay = (ticketId: string) => {
    setDragOverlayTicket((current) => (current?.id === ticketId ? null : current));
  };

  const handleConfirmClaim = async (ticketId: string) => {
    try {
      const ticket = claimCandidate?.id === ticketId ? claimCandidate : null;
      if (!ticket) return { success: false, error: "找不到要接單的報修單" };

      const result = await confirmClaim(ticket);
      if (result.success) {
        toast.success("已成功接單");
        clearDragOverlay(ticketId);
      }
      return result;
    } catch (err) {
      console.error("Failed to claim ticket:", err);
      return { success: false, error: "無法執行搶單，請檢查網路連線" };
    }
  };

  const openClaimDialog = useCallback((ticket: TicketRecord) => {
    setClaimCandidate(ticket);
  }, []);

  const handleDragStart = (event: DragStartEvent) => {
    setDragOverlayTicket((event.active.data.current?.ticket as TicketRecord | undefined) ?? null);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const ticket = (event.active.data.current?.ticket as TicketRecord | undefined) ?? null;

    const targetColumn = KANBAN_COLUMNS.find((column) => column === event.over?.id);
    if (!ticket || !targetColumn || !isKanbanColumn(ticket.status)) {
      setDragOverlayTicket(null);
      return;
    }

    const action = getKanbanAction(ticket.status, targetColumn);
    if (!action) {
      setDragOverlayTicket(null);
      return;
    }

    // Keep the overlay mounted while confirmation is open so the source card does not snap back.
    if (action === "claim") {
      setClaimCandidate(ticket);
    } else {
      setCompletionTicket(ticket);
    }
  };

  const closeCompletion = () => {
    if (completionTicket) clearDragOverlay(completionTicket.id);
    setCompletionTicket(null);
  };

  const handleCompletion = (ticketId: string) => {
    completeTicket(ticketId);
    clearDragOverlay(ticketId);
  };

  const closeClaim = () => {
    if (claimCandidate) clearDragOverlay(claimCandidate.id);
    setClaimCandidate(null);
  };

  const ticketsByColumn = (column: KanbanColumn): TicketRecord[] =>
    column === "pending"
      ? filteredTickets.filter((t) => t.status === "pending")
      : filteredTickets.filter((t) => t.status === column);

  const pendingEmptyHint = getPendingEmptyHint(queueError, technicianCategoryIds.length, Boolean(query.trim()));

  const renderActiveView = () => {
    if (view === "board") {
      return (
        <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
          <div className="-mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:h-[calc(100vh-14rem)] sm:grid-cols-3 sm:overflow-visible sm:px-0 sm:pb-0">
            {KANBAN_COLUMNS.map((column) => (
              <KanbanColumnPanel
                key={column}
                column={column}
                tickets={ticketsByColumn(column)}
                canViewReporter={canViewReporter}
                returnTo={returnTo}
                actions={{ onClaim: openClaimDialog, onSendCompletion: setCompletionTicket }}
                emptyHint={column === "pending" ? pendingEmptyHint : COLUMN_EMPTY_HINTS[column]}
              />
            ))}
          </div>

          <DragOverlay>
            {dragOverlayTicket ? (
              <div className="w-72">
                <KanbanCard
                  ticket={dragOverlayTicket}
                  canViewReporter={canViewReporter}
                  showHandleSpace
                  returnTo={returnTo}
                />
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      );
    }

    return (
      <KanbanTableView
        tickets={sortedTickets}
        canViewReporter={canViewReporter}
        returnTo={returnTo}
        onClaim={openClaimDialog}
        onSendCompletion={setCompletionTicket}
      />
    );
  };

  return (
    <div className="space-y-4">
      <KanbanToolbar view={view} />

      {isMounted ? (
        renderActiveView()
      ) : (
        <div className="text-muted-foreground flex min-h-64 items-center justify-center rounded-xl border border-dashed text-sm">
          載入維修看板中…
        </div>
      )}

      <CompletionDialog ticket={completionTicket} onClose={closeCompletion} onCompleted={handleCompletion} />

      <ClaimConfirmDialog
        key={claimCandidate?.id ?? "none"}
        ticket={claimCandidate}
        onConfirm={handleConfirmClaim}
        onClose={closeClaim}
      />
    </div>
  );
}

interface KanbanColumnPanelProps {
  column: KanbanColumn;
  tickets: TicketRecord[];
  canViewReporter: boolean;
  returnTo?: string;
  actions: KanbanCardActions;
  emptyHint: string;
}

interface KanbanCardActions {
  onClaim: (ticket: TicketRecord) => void | Promise<void>;
  onSendCompletion: (ticket: TicketRecord) => void;
}

function KanbanColumnPanel({ column, tickets, canViewReporter, returnTo, actions, emptyHint }: KanbanColumnPanelProps) {
  const { setNodeRef, isOver } = useDroppable({ id: column });
  const presentation = getTicketStatusPresentation(column);

  return (
    <section className="bg-muted/30 flex min-h-64 w-[85vw] shrink-0 snap-start flex-col rounded-xl border p-3 sm:h-full sm:w-auto sm:shrink">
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
          "min-h-0 flex-1 rounded-lg p-1 transition-colors",
          isOver && "bg-primary/5 ring-primary/30 ring-1",
        )}
      >
        <ScrollArea className="h-full">
          <div className="flex flex-col gap-3 pr-1">
            {tickets.length === 0 && <p className="text-muted-foreground py-8 text-center text-xs">{emptyHint}</p>}
            {tickets.map((ticket) => (
              <DraggableKanbanCard
                key={ticket.id}
                ticket={ticket}
                canViewReporter={canViewReporter}
                returnTo={returnTo}
                actions={actions}
              />
            ))}
          </div>
        </ScrollArea>
      </div>
    </section>
  );
}

function getPendingEmptyHint(queueError: boolean, subscribedCategoryCount: number, hasQuery: boolean): string {
  if (hasQuery) return "找不到符合搜尋條件的案件。";
  if (queueError) return "待處理案件載入失敗，請重新整理頁面。";
  if (subscribedCategoryCount === 0) return "未訂閱任何報修類別，請聯絡管理者設定您的專業類別。";
  return COLUMN_EMPTY_HINTS.pending;
}

function DraggableKanbanCard({
  ticket,
  canViewReporter,
  returnTo,
  actions,
}: {
  ticket: TicketRecord;
  canViewReporter: boolean;
  returnTo?: string;
  actions: KanbanCardActions;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: ticket.id,
    data: { ticket },
  });

  return (
    <div ref={setNodeRef} className={cn("relative", isDragging && "opacity-40")}>
      <KanbanCard
        ticket={ticket}
        canViewReporter={canViewReporter}
        showHandleSpace
        returnTo={returnTo}
        onClaim={actions.onClaim}
        onSendCompletion={actions.onSendCompletion}
      />
      <button
        type="button"
        {...listeners}
        {...attributes}
        aria-label={`拖曳以移動報修單 ${ticket.id.slice(0, 8)}`}
        className="focus-visible:ring-ring bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground absolute top-1/2 left-0 z-20 flex h-12 w-6 -translate-y-1/2 cursor-grab touch-none items-center justify-center rounded-r-md outline-none focus-visible:ring-2 active:cursor-grabbing"
      >
        <GripVertical className="size-3.5" />
      </button>
    </div>
  );
}
