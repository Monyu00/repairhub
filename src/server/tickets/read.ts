import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";
import type { TicketStatus } from "@/server/tickets/lifecycle";
import {
  type QueryTicketsOptions,
  type QueryTicketsResult,
  queryTickets,
  type TicketRecord,
  type ViewerContext,
} from "@/server/tickets/query";

export type TicketReadAdapter = SupabaseClient<Database>;

export interface PublicTicketListOptions {
  page: number;
  pageSize: number;
  status?: TicketStatus;
  buildingId?: string;
  categoryId?: string;
  search?: string;
}

export interface MyTicketsOptions {
  reporterEmail: string;
  page: number;
  pageSize: number;
  viewerContext: QueryTicketsOptions["viewerContext"];
}

export interface TechnicianQueueOptions {
  viewerContext: QueryTicketsOptions["viewerContext"];
}

export interface TechnicianSubscribedCategoriesOptions {
  viewerContext: QueryTicketsOptions["viewerContext"];
}

export interface TechnicianQueueResult extends QueryTicketsResult {
  subscribedCategoryIds: string[];
}

export interface TechnicianCategory {
  id: string;
  name: string;
}

export interface AssignableTechnician {
  id: string;
  displayName: string;
  categories: TechnicianCategory[];
}

export type AssignableTechniciansResult =
  | {
      success: true;
      technicians: AssignableTechnician[];
    }
  | {
      success: false;
      error: string;
      technicians: AssignableTechnician[];
    };

export interface RepairRecordsOptions {
  search?: string;
  technicianId?: string;
  page?: string;
  viewer: ViewerContext;
}

export interface RepairRecordsResult extends QueryTicketsResult {
  page: number;
  pageSize: number;
}

const PUBLIC_TICKET_STATUSES: TicketStatus[] = ["pending", "in_progress", "completed"];
const REPAIR_RECORDS_PAGE_SIZE = 10;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function readTechnicianCategoryIds(
  adapter: TicketReadAdapter,
  technicianId: string,
  logContext: string,
): Promise<string[] | null> {
  const { data, error } = await adapter
    .from("technician_categories")
    .select("category_id")
    .eq("technician_id", technicianId);

  if (error) {
    console.error(`${logContext} category error:`, error);
    return null;
  }

  return (data ?? []).map((row) => row.category_id);
}

export async function getPublicTickets(
  adapter: TicketReadAdapter,
  options: PublicTicketListOptions,
): Promise<QueryTicketsResult> {
  return queryTickets(adapter, {
    status: options.status ?? PUBLIC_TICKET_STATUSES,
    buildingId: options.buildingId,
    categoryId: options.categoryId,
    search: options.search,
    page: options.page,
    pageSize: options.pageSize,
    sort: { field: "created_at", ascending: false },
    viewerContext: { role: null },
  });
}

export async function getMyTickets(adapter: TicketReadAdapter, options: MyTicketsOptions): Promise<QueryTicketsResult> {
  return queryTickets(adapter, {
    reporterEmail: options.reporterEmail,
    page: options.page,
    pageSize: options.pageSize,
    sort: { field: "created_at", ascending: false },
    viewerContext: options.viewerContext,
  });
}

export async function getTechnicianQueueTickets(
  adapter: TicketReadAdapter,
  options: TechnicianQueueOptions,
): Promise<TechnicianQueueResult> {
  const { userId } = options.viewerContext;
  if (!userId || !UUID_PATTERN.test(userId)) {
    return { tickets: [], totalCount: 0, subscribedCategoryIds: [] };
  }

  const subscribedCategoryIds = await getTechnicianSubscribedCategoryIds(adapter, {
    viewerContext: options.viewerContext,
  });
  if (subscribedCategoryIds.length === 0) {
    return { tickets: [], totalCount: 0, subscribedCategoryIds };
  }

  const result = await queryTickets(adapter, {
    status: "pending",
    categoryId: subscribedCategoryIds,
    viewerContext: options.viewerContext,
  });

  return { ...result, subscribedCategoryIds };
}

export async function getTechnicianSubscribedCategoryIds(
  adapter: TicketReadAdapter,
  { viewerContext }: TechnicianSubscribedCategoriesOptions,
): Promise<string[]> {
  const { userId } = viewerContext;
  if (!userId || !UUID_PATTERN.test(userId)) {
    return [];
  }

  return (await readTechnicianCategoryIds(adapter, userId, "getTechnicianSubscribedCategoryIds")) ?? [];
}

export async function getEligibleTechnicianQueueTicket(
  adapter: TicketReadAdapter,
  ticketId: string,
  options: TechnicianQueueOptions,
): Promise<TicketRecord | null> {
  const { viewerContext } = options;
  if (
    !UUID_PATTERN.test(ticketId) ||
    viewerContext.role !== "technician" ||
    !viewerContext.userId ||
    !UUID_PATTERN.test(viewerContext.userId)
  ) {
    return null;
  }

  const subscribedCategoryIds = await getTechnicianSubscribedCategoryIds(adapter, { viewerContext });
  if (subscribedCategoryIds.length === 0) {
    return null;
  }

  const result = await queryTickets(adapter, {
    id: ticketId,
    status: "pending",
    categoryId: subscribedCategoryIds,
    page: 1,
    pageSize: 1,
    viewerContext,
  });

  return result.tickets[0] ?? null;
}

export async function getAssignableTechnicians(adapter: TicketReadAdapter): Promise<AssignableTechniciansResult> {
  const [profilesRes, categoriesRes] = await Promise.all([
    adapter
      .from("profiles")
      .select("id, display_name")
      .eq("user_role", "technician")
      .eq("is_active", true)
      .order("display_name", { ascending: true, nullsFirst: false }),
    adapter.from("technician_categories").select("technician_id, category:categories(id, name)"),
  ]);

  if (profilesRes.error || categoriesRes.error) {
    if (profilesRes.error) console.error("getAssignableTechnicians profile error:", profilesRes.error);
    if (categoriesRes.error) console.error("getAssignableTechnicians category error:", categoriesRes.error);
    return { success: false, error: "無法取得技師列表", technicians: [] };
  }

  const categoriesByTechnician = new Map<string, TechnicianCategory[]>();
  for (const row of categoriesRes.data ?? []) {
    if (!row.category) continue;
    const categories = categoriesByTechnician.get(row.technician_id) ?? [];
    categories.push(row.category);
    categoriesByTechnician.set(row.technician_id, categories);
  }

  const technicians = (profilesRes.data ?? []).map((technician) => ({
    id: technician.id,
    displayName: technician.display_name || `技師 (${technician.id.slice(0, 8)})`,
    categories: categoriesByTechnician.get(technician.id) ?? [],
  }));

  return { success: true, technicians };
}

export async function getRepairRecords(
  adapter: TicketReadAdapter,
  options: RepairRecordsOptions,
): Promise<RepairRecordsResult> {
  const { viewer } = options;
  const page = Math.max(1, Number.parseInt(options.page ?? "1", 10) || 1);
  const isPrivileged = viewer.role === "admin" || viewer.role === "technician";
  if (!isPrivileged || !viewer.userId) {
    return { tickets: [], totalCount: 0, page, pageSize: REPAIR_RECORDS_PAGE_SIZE };
  }

  const status: TicketStatus[] = ["closed"];

  const assignedTo =
    viewer.role === "technician"
      ? viewer.userId
      : options.technicianId && options.technicianId !== "all"
        ? options.technicianId
        : undefined;

  const result = await queryTickets(adapter, {
    search: options.search?.trim() || undefined,
    status,
    assignedTo,
    page,
    pageSize: REPAIR_RECORDS_PAGE_SIZE,
    sort: { field: "created_at", ascending: false },
    viewerContext: viewer,
  });

  return { ...result, page, pageSize: REPAIR_RECORDS_PAGE_SIZE };
}
