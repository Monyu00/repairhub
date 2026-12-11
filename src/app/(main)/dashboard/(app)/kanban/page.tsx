import type { Metadata } from "next";

import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/server/auth/session";
import { queryTickets } from "@/server/tickets/query";
import { getTechnicianQueueTickets } from "@/server/tickets/read";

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

  const initialQueue = await Promise.all([
    getTechnicianQueueTickets(supabase, {
      viewerContext: {
        role: session.role,
        userId: session.userId,
        email: session.email,
      },
    }),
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
  ])
    .then(([queue, assignedTickets]) => ({
      tickets: [...queue.tickets, ...assignedTickets.tickets],
      technicianCategoryIds: queue.technicianCategoryIds,
      queueError: false,
    }))
    .catch((error) => {
      console.error("Kanban initial queue failed:", error);
      return { tickets: [], technicianCategoryIds: [], queueError: true };
    });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-foreground text-2xl font-bold tracking-tight">維修看板</h1>
        <p className="text-muted-foreground text-sm">檢視待處理案件與您承接的維修進度</p>
      </div>

      <KanbanBoard initialQueue={initialQueue} userId={session.userId} canViewReporter={true} />
    </div>
  );
}
