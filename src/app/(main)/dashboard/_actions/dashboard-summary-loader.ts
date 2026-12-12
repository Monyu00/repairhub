import type { SupabaseClient } from "@supabase/supabase-js";

import { getApplicationDateKey } from "@/lib/formatters";
import { getTicketOverdueDays } from "@/lib/overdue-days";
import type { Database } from "@/lib/supabase/database.types";
import type { TicketStatus } from "@/server/tickets/lifecycle";
import { queryTickets, type TicketRecord, type ViewerContext } from "@/server/tickets/query";
import { getTechnicianCategoryIds } from "@/server/tickets/read";

export interface DashboardSummary {
  pendingCount: number;
  todayCount: number;
  inProgressCount: number;
  avgResolutionDays: number;
  openTickets: TicketRecord[];
  overdueTickets: TicketRecord[];
  overdueCount: number;
  claimableTickets: TicketRecord[];
  claimableCount: number;
}

interface TicketCountFilter {
  status?: TicketStatus[];
  assignedTo?: string;
  categoryIds?: string[];
  fromDate?: string;
}

const EMPTY_DASHBOARD_SUMMARY: DashboardSummary = {
  pendingCount: 0,
  todayCount: 0,
  inProgressCount: 0,
  avgResolutionDays: 0,
  openTickets: [],
  overdueTickets: [],
  overdueCount: 0,
  claimableTickets: [],
  claimableCount: 0,
};

async function countTickets(
  supabase: SupabaseClient<Database>,
  { status, assignedTo, categoryIds, fromDate }: TicketCountFilter,
): Promise<number> {
  if (categoryIds && categoryIds.length === 0) {
    return 0;
  }

  let query = supabase.from("tickets").select("id", { count: "exact", head: true });

  if (status?.length) {
    query = query.in("status", status);
  }
  if (assignedTo) {
    query = query.eq("assigned_to", assignedTo);
  }
  if (categoryIds?.length) {
    query = query.in("category_id", categoryIds);
  }
  if (fromDate) {
    query = query.gte("created_at", fromDate);
  }

  const { count, error } = await query;

  if (error) {
    console.error("Dashboard ticket count failed:", error);
    return 0;
  }

  return count ?? 0;
}

async function fetchDashboardSummary(
  supabase: SupabaseClient<Database>,
  viewerContext: ViewerContext,
): Promise<DashboardSummary> {
  const isAdmin = viewerContext.role === "admin";

  if (!isAdmin && !viewerContext.userId) {
    return EMPTY_DASHBOARD_SUMMARY;
  }

  const applicationDate = getApplicationDateKey();
  const startOfToday = `${applicationDate}T00:00:00+08:00`;
  const startOfWindow = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();

  let categoryIds: string[] | undefined;
  if (!isAdmin) {
    const technicianCategoryIds = await getTechnicianCategoryIds(supabase, { viewerContext });
    if (!technicianCategoryIds) {
      return EMPTY_DASHBOARD_SUMMARY;
    }

    categoryIds = technicianCategoryIds;
  }

  const assignedTo = isAdmin ? undefined : (viewerContext.userId ?? undefined);

  let resolvedQuery = supabase
    .from("tickets")
    .select("created_at, updated_at")
    .in("status", ["completed", "closed"])
    .gte("updated_at", startOfWindow);

  if (assignedTo) {
    resolvedQuery = resolvedQuery.eq("assigned_to", assignedTo);
  }

  const [pendingCount, todayCount, inProgressCount, resolvedRes, openQueue] = await Promise.all([
    countTickets(supabase, { categoryIds, status: ["pending"] }),
    countTickets(supabase, { categoryIds, fromDate: startOfToday }),
    countTickets(supabase, { assignedTo, status: ["in_progress"] }),
    resolvedQuery,
    queryTickets(supabase, {
      status: ["pending", "in_progress"],
      assignedTo,
      categoryId: categoryIds,
      page: 1,
      pageSize: 5,
      sort: { field: "created_at", ascending: false },
      viewerContext,
    }),
  ]);

  let overdueTickets: TicketRecord[] = [];
  let overdueCount = 0;
  let claimableTickets: TicketRecord[] = [];
  let claimableCount = 0;

  if (isAdmin) {
    const [pendingOverdue, progressOverdue] = await Promise.all([
      queryTickets(supabase, { status: "pending", overdueOnly: true, viewerContext }),
      queryTickets(supabase, { status: "in_progress", overdueOnly: true, viewerContext }),
    ]);
    const overdueCandidates = [...pendingOverdue.tickets, ...progressOverdue.tickets];
    const overdueResults = overdueCandidates
      .filter((ticket) => getTicketOverdueDays(ticket) !== null)
      .sort((left, right) => (getTicketOverdueDays(right) ?? 0) - (getTicketOverdueDays(left) ?? 0));
    overdueTickets = overdueResults.slice(0, 3);
    overdueCount = overdueResults.length;
  } else {
    const claimableResult = await queryTickets(supabase, {
      status: "pending",
      categoryId: categoryIds,
      unassignedOnly: true,
      page: 1,
      pageSize: 3,
      sort: { field: "created_at", ascending: false },
      viewerContext,
    });

    claimableTickets = claimableResult.tickets;
    claimableCount = claimableResult.totalCount;
  }

  let totalHours = 0;
  let resolvedCount = 0;
  for (const row of resolvedRes.data ?? []) {
    const createdAt = new Date(row.created_at).getTime();
    const updatedAt = new Date(row.updated_at).getTime();
    if (updatedAt > createdAt) {
      totalHours += (updatedAt - createdAt) / (1000 * 60 * 60);
      resolvedCount++;
    }
  }

  return {
    pendingCount,
    todayCount,
    inProgressCount,
    avgResolutionDays: resolvedCount > 0 ? Number((totalHours / resolvedCount / 24).toFixed(1)) : 0,
    openTickets: openQueue.tickets,
    overdueTickets,
    overdueCount,
    claimableTickets,
    claimableCount,
  };
}

export { fetchDashboardSummary };
