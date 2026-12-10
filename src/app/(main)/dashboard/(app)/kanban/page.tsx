import type { Metadata } from "next";

import { fetchTechnicianQueue } from "@/app/(main)/dashboard/(app)/tickets/_actions/queue-actions";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/server/auth/session";
import { queryTickets } from "@/server/tickets/query";

import { KanbanBoard } from "./_components/kanban-board";

export const metadata: Metadata = {
  title: "維修看板 - 南臺校園維修通報系統",
  description: "技師的維修看板，檢視待處理、維修中與已完工的報修單據。",
};

export default async function Page() {
  const session = await getSession();

  if (!session?.userId || session.role !== "technician") {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <p className="text-muted-foreground">您無權限檢視維修看板。</p>
      </div>
    );
  }

  const supabase = session.supabase ?? (await createClient());

  const [queue, assignedTickets] = await Promise.all([
    fetchTechnicianQueue(),
    queryTickets(supabase, {
      status: ["in_progress", "completed"],
      assignedTo: session.userId,
      sort: { field: "created_at", ascending: false },
      viewerContext: {
        role: session.role,
        userId: session.userId,
        email: session.email,
      },
    }),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-foreground text-2xl font-bold tracking-tight">維修看板</h1>
        <p className="text-muted-foreground text-sm">檢視待處理案件與您承接的維修進度</p>
      </div>

      <KanbanBoard
        initialTickets={queue.success ? [...queue.tickets, ...assignedTickets.tickets] : assignedTickets.tickets}
        initialSubscribedCategoryIds={queue.success ? queue.subscribedCategoryIds : []}
        initialQueueError={!queue.success}
        userId={session.userId}
        canViewReporter={true}
      />
    </div>
  );
}
