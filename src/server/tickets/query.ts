import type { SupabaseClient } from "@supabase/supabase-js";

import { getApplicationDateKey } from "@/lib/formatters";
import { OVERDUE_THRESHOLDS } from "@/lib/overdue-days";
import type { Database } from "@/lib/supabase/database.types";
import type { UserRole } from "@/lib/users/projection";
import type { TicketStatus } from "@/server/tickets/lifecycle";

import {
  getOverdueTicketProjection,
  isPrivilegedTicketViewer,
  TICKET_OVERDUE_STATE_SELECT_FIELDS,
  type TicketSlaExtension,
} from "./overdue-projection";

export interface TicketCategory {
  id: string;
  name: string;
}

export interface TicketBuilding {
  id: string;
  name: string;
  code: string;
}

export interface TicketSpace {
  id: string;
  name: string;
  floor: number;
  buildingId: string;
  building: TicketBuilding;
}

export interface TicketTechnician {
  id: string;
  displayName: string;
}

export type { TicketSlaExtension } from "./overdue-projection";

export interface TicketRecord {
  id: string;
  status: TicketStatus;
  categoryId: string;
  category: TicketCategory;
  buildingId: string;
  building: TicketBuilding;
  spaceId: string | null;
  space: TicketSpace | null;
  description: string;
  equipmentId: string | null;
  equipmentName: string | null;
  reporterName: string | null;
  reporterDepartment: string | null;
  reporterEmail: string | null;
  reporterPhone: string | null;
  assignedTo: string | null;
  assignedTechnician: TicketTechnician | null;
  technicianName: string | null;
  rating: number | null;
  ratedAt: string | null;
  notesCount: number;
  createdAt: string;
  updatedAt: string;
  statusEnteredAt: string | null;
  slaExtension: TicketSlaExtension | null;
}

export interface ViewerContext {
  role: UserRole | null;
  userId?: string | null;
  email?: string | null;
}

export interface QueryTicketsOptions {
  id?: string;
  search?: string;
  status?: TicketStatus | TicketStatus[];
  categoryId?: string | string[];
  spaceId?: string;
  equipmentId?: string;
  buildingId?: string;
  assignedTo?: string;
  reporterEmail?: string;
  fromDate?: string;
  toDate?: string;
  unassignedOnly?: boolean;
  overdueOnly?: boolean;
  page?: number;
  pageSize?: number;
  sort?: {
    field?: "created_at" | "updated_at";
    ascending?: boolean;
  };
  viewerContext: ViewerContext;
}

export type TicketStatusFilter = TicketStatus | "overdue";

export interface QueryTicketsByStatusFilterOptions extends Omit<QueryTicketsOptions, "status" | "overdueOnly"> {
  status?: TicketStatusFilter | TicketStatusFilter[];
}

export interface QueryTicketsResult {
  tickets: TicketRecord[];
  totalCount: number;
}

type RawRecord = Record<string, unknown>;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TICKET_STATUSES: TicketStatus[] = ["pending", "in_progress", "completed", "closed", "cancelled"];
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

function isIsoDate(value: string): boolean {
  return DATE_PATTERN.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00.000Z`));
}

function toTicketBuilding(value: unknown): TicketBuilding | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const obj = raw as RawRecord;
  return {
    id: String(obj.id ?? ""),
    name: String(obj.name ?? "未知地點"),
    code: String(obj.code ?? ""),
  };
}

/**
 * Normalizes raw PostgREST ticket rows and enforces privacy redaction.
 */
export function normalizeTicketRow(raw: unknown, viewer: ViewerContext): TicketRecord {
  const t = (raw ?? {}) as RawRecord;

  // 1. Unnest space and building relations; Tickets with a Space store no building_id, so the Building is on the Space
  const spaceRaw = Array.isArray(t.space) ? t.space[0] : t.space;
  const spaceData = (spaceRaw ?? {}) as RawRecord;
  const buildingData = toTicketBuilding(t.building) ?? toTicketBuilding(spaceData.building);

  const space: TicketSpace | null =
    spaceRaw || t.space_id
      ? {
          id: String(spaceData.id ?? t.space_id ?? ""),
          name: String(spaceData.name ?? "未知空間"),
          floor: Number(spaceData.floor ?? 0),
          buildingId: String(spaceData.building_id ?? buildingData?.id ?? ""),
          building: buildingData ?? {
            id: "",
            name: "未知地點",
            code: "",
          },
        }
      : null;

  const building: TicketBuilding = buildingData ?? {
    id: "",
    name: "未知地點",
    code: "",
  };

  // 2. Unnest category relation
  const catRaw = Array.isArray(t.category) ? t.category[0] : t.category;
  const categoryData = (catRaw ?? {}) as RawRecord;
  const category: TicketCategory = {
    id: String(categoryData.id ?? t.category_id ?? ""),
    name: String(categoryData.name ?? "未分類"),
  };

  // 3. Unnest assigned technician relation
  let assignedTechnician: TicketTechnician | null = null;
  const techRaw = Array.isArray(t.assigned_technician) ? t.assigned_technician[0] : t.assigned_technician;
  const assignedToId = (t.assigned_to as string | null) ?? null;

  if (techRaw && typeof techRaw === "object") {
    const techObj = techRaw as RawRecord;
    const techId = String(techObj.id ?? assignedToId ?? "");
    const techName = (techObj.display_name as string | null) ?? (techId ? `技師 (${techId.slice(0, 8)})` : "技師");
    assignedTechnician = {
      id: techId,
      displayName: techName,
    };
  } else if (assignedToId) {
    assignedTechnician = {
      id: assignedToId,
      displayName: `技師 (${assignedToId.slice(0, 8)})`,
    };
  }

  // 4. Privacy redaction
  const isPrivileged = isPrivilegedTicketViewer(viewer);
  const isSelfReporter =
    Boolean(viewer.email && t.reporter_email) &&
    String(viewer.email).trim().toLowerCase() === String(t.reporter_email).trim().toLowerCase();
  const canViewReporter = isPrivileged || isSelfReporter;

  const rawReporterName = (t.reporter_name as string | null) ?? null;
  const rawReporterDepartment = (t.reporter_department as string | null) ?? null;
  const rawReporterEmail = (t.reporter_email as string | null) ?? null;
  const rawReporterPhone = (t.reporter_phone as string | null) ?? null;
  const overdue = getOverdueTicketProjection(t.overdue_state, (t.status ?? "pending") as TicketStatus, isPrivileged);

  return {
    id: String(t.id ?? ""),
    status: overdue.status,
    categoryId: String(t.category_id ?? category.id),
    category,
    buildingId: building.id,
    building,
    spaceId: space?.id ?? null,
    space,
    description: String(t.description ?? ""),
    equipmentId: (t.equipment_id as string | null) ?? null,
    equipmentName: (t.equipment_name as string | null) ?? null,
    reporterName: canViewReporter ? rawReporterName : null,
    reporterDepartment: canViewReporter ? rawReporterDepartment : null,
    reporterEmail: canViewReporter ? rawReporterEmail : null,
    reporterPhone: canViewReporter ? rawReporterPhone : null,
    assignedTo: assignedToId,
    assignedTechnician,
    technicianName: assignedTechnician?.displayName ?? null,
    rating: typeof t.rating === "number" ? t.rating : null,
    ratedAt: typeof t.rated_at === "string" ? t.rated_at : null,
    notesCount: normalizeNotesCount(t.ticket_notes),
    createdAt: String(t.created_at ?? ""),
    updatedAt: String(t.updated_at ?? ""),
    statusEnteredAt: overdue.statusEnteredAt,
    slaExtension: overdue.slaExtension,
  };
}

function normalizeNotesCount(raw: unknown): number {
  const first = Array.isArray(raw) ? raw[0] : null;
  if (!first || typeof first !== "object") return 0;
  const count = (first as RawRecord).count;
  return typeof count === "number" ? count : 0;
}

function compareTickets(
  left: TicketRecord,
  right: TicketRecord,
  field: "created_at" | "updated_at",
  ascending: boolean,
) {
  const leftValue = Date.parse(field === "updated_at" ? left.updatedAt : left.createdAt) || 0;
  const rightValue = Date.parse(field === "updated_at" ? right.updatedAt : right.createdAt) || 0;
  return ascending ? leftValue - rightValue : rightValue - leftValue;
}

/**
 * Deep module: Query tickets with standardized PostgREST joins, filtering, pagination, and privacy redaction.
 */
export async function queryTickets(
  supabase: SupabaseClient<Database>,
  options: QueryTicketsOptions,
): Promise<QueryTicketsResult> {
  const {
    id,
    search,
    status,
    categoryId,
    spaceId,
    equipmentId,
    buildingId,
    assignedTo,
    reporterEmail,
    fromDate,
    toDate,
    unassignedOnly,
    overdueOnly,
    page,
    pageSize,
    sort,
    viewerContext,
  } = options;

  const hasInvalidIdentifier =
    (id ? !isUuid(id) : false) ||
    (spaceId ? !isUuid(spaceId) : false) ||
    (equipmentId ? !isUuid(equipmentId) : false) ||
    (assignedTo && assignedTo !== "all" ? !isUuid(assignedTo) : false) ||
    (buildingId && buildingId !== "all" ? !isUuid(buildingId) : false);

  if (
    hasInvalidIdentifier ||
    (Array.isArray(status)
      ? status.length === 0 || status.some((value) => !TICKET_STATUSES.includes(value))
      : Boolean(status && !TICKET_STATUSES.includes(status))) ||
    (Array.isArray(categoryId)
      ? categoryId.length === 0 || categoryId.some((value) => !isUuid(value))
      : Boolean(categoryId && categoryId !== "all" && !isUuid(categoryId))) ||
    (fromDate ? !isIsoDate(fromDate) : false) ||
    (toDate ? !isIsoDate(toDate) : false) ||
    (page !== undefined && (!Number.isInteger(page) || page < 1)) ||
    (pageSize !== undefined && (!Number.isInteger(pageSize) || pageSize < 1))
  ) {
    return { tickets: [], totalCount: 0 };
  }

  const overdueStateSelect = overdueOnly
    ? TICKET_OVERDUE_STATE_SELECT_FIELDS.replace("ticket_overdue_state(", "ticket_overdue_state!inner(")
    : TICKET_OVERDUE_STATE_SELECT_FIELDS;

  const selectQuery = `
    id,
    status,
    category_id,
    building_id,
    space_id,
    description,
    equipment_id,
    equipment_name,
    reporter_name,
    reporter_department,
    reporter_email,
    reporter_phone,
    assigned_to,
    rating,
    rated_at,
    ticket_notes(count),
    created_at,
    updated_at,
    category:categories(id, name),
    building:buildings(id, name, code),
    space:spaces(
      id,
      name,
      floor,
      building_id,
      building:buildings(id, name, code)
    ),
    assigned_technician:profiles!tickets_assigned_to_fkey(
      id,
      display_name
    )${isPrivilegedTicketViewer(viewerContext) ? `,${overdueStateSelect}` : ""}
  `;

  let query = supabase.from("tickets").select(selectQuery, { count: "exact" });

  // Notes count mirrors the detail page's progress notes (type "note"), excluding system status_change trail.
  query = query.filter("ticket_notes.type", "eq", "note");

  if (id) {
    query = query.eq("id", id);
  }

  if (search?.trim()) {
    const cleanSearch = search
      .trim()
      .replace(/^#/, "")
      .replace(/[,()"\\]/g, "")
      .replace(/[%_]/g, "\\$&");
    if (cleanSearch) {
      query = query.or(
        `description.ilike.%${cleanSearch}%,ticket_number.ilike.%${cleanSearch}%,reporter_name.ilike.%${cleanSearch}%`,
      );
    }
  }

  if (status) {
    if (Array.isArray(status)) {
      if (status.length > 0) {
        query = query.in("status", status);
      }
    } else {
      query = query.eq("status", status);
    }
  }

  if (categoryId) {
    if (Array.isArray(categoryId)) {
      if (categoryId.length > 0) {
        query = query.in("category_id", categoryId);
      }
    } else if (categoryId !== "all") {
      query = query.eq("category_id", categoryId);
    }
  }

  if (spaceId) {
    query = query.eq("space_id", spaceId);
  }

  if (equipmentId) {
    query = query.eq("equipment_id", equipmentId);
  }

  if (buildingId && buildingId !== "all") {
    // PostgREST cannot mix root and foreign columns in one .or() string.
    query = query
      .filter("building.id", "eq", buildingId)
      .filter("space.building_id", "eq", buildingId)
      .or("building.not.is.null,space.not.is.null");
  }

  if (assignedTo && assignedTo !== "all") {
    query = query.eq("assigned_to", assignedTo);
  }

  if (unassignedOnly) {
    query = query.is("assigned_to", null);
  }

  if (overdueOnly) {
    const statusList = Array.isArray(status) ? status : [];
    if (!Array.isArray(status) && status) {
      statusList.push(status);
    }

    if (statusList.length !== 1) {
      return { tickets: [], totalCount: 0 };
    }

    const overdueStatus = statusList[0];
    if (overdueStatus !== "pending" && overdueStatus !== "in_progress") {
      return { tickets: [], totalCount: 0 };
    }

    const applicationDate = getApplicationDateKey();
    const thresholdDays = OVERDUE_THRESHOLDS[overdueStatus];
    const thresholdDate = getApplicationDateKey(new Date(Date.now() - thresholdDays * 86_400_000));
    query = query.or(
      `sla_extension_deadline.lt.${applicationDate},and(sla_extension_deadline.is.null,status_entered_at.lt.${thresholdDate}T00:00:00.000+08:00)`,
      { referencedTable: "ticket_overdue_state" },
    );
  }

  if (reporterEmail) {
    query = query.ilike("reporter_email", reporterEmail);
  }

  if (fromDate) {
    query = query.gte("created_at", `${fromDate}T00:00:00.000Z`);
  }

  if (toDate) {
    query = query.lte("created_at", `${toDate}T23:59:59.999Z`);
  }

  const sortField = sort?.field ?? "created_at";
  const ascending = sort?.ascending ?? false;
  query = query.order(sortField, { ascending });

  if (page && pageSize) {
    const fromIndex = (page - 1) * pageSize;
    const toIndex = fromIndex + pageSize - 1;
    query = query.range(fromIndex, toIndex);
  }

  const { data, count, error } = await query;

  if (error) {
    console.error("queryTickets error:", JSON.stringify(error));
    return { tickets: [], totalCount: 0 };
  }

  const tickets = (data ?? []).map((row) => normalizeTicketRow(row, viewerContext));
  const totalCount = count ?? tickets.length;

  return { tickets, totalCount };
}

/**
 * Deep module: Query the Overdue State Filter as a union with regular Ticket statuses.
 */
export async function queryTicketsByStatusFilter(
  supabase: SupabaseClient<Database>,
  options: QueryTicketsByStatusFilterOptions,
): Promise<QueryTicketsResult> {
  const rawStatuses: TicketStatusFilter[] = Array.isArray(options.status) ? [...options.status] : [];
  if (options.status && !Array.isArray(options.status)) {
    rawStatuses.push(options.status);
  }
  const statuses = rawStatuses.filter((status): status is TicketStatus => status !== "overdue");
  const overdueOnly = rawStatuses.includes("overdue");

  const prefetchSize = options.page && options.pageSize ? options.page * options.pageSize : options.pageSize;
  const baseOptions = {
    ...options,
    page: 1,
    pageSize: prefetchSize,
  };
  const results = await Promise.all([
    statuses.length > 0 || !overdueOnly
      ? queryTickets(supabase, {
          ...baseOptions,
          status: statuses.length > 0 ? statuses : undefined,
          overdueOnly: undefined,
        })
      : Promise.resolve({ tickets: [], totalCount: 0 } satisfies QueryTicketsResult),
    ...(overdueOnly
      ? (["pending", "in_progress"] as const)
          .filter((status) => !statuses.includes(status))
          .map((status) => queryTickets(supabase, { ...baseOptions, status, overdueOnly: true }))
      : []),
  ]);

  const sortField = options.sort?.field ?? "created_at";
  const ascending = options.sort?.ascending ?? false;
  const tickets = results
    .flatMap((result) => result.tickets)
    .sort((left, right) => compareTickets(left, right, sortField, ascending))
    .slice(
      options.page && options.pageSize ? (options.page - 1) * options.pageSize : 0,
      options.page && options.pageSize ? options.page * options.pageSize : undefined,
    );

  return {
    tickets,
    totalCount: results.reduce((count, result) => count + result.totalCount, 0),
  };
}

/**
 * Deep module: Fetch a single ticket by ID with normalized relations and privacy redaction.
 */
export async function getTicketById(
  supabase: SupabaseClient<Database>,
  ticketId: string,
  viewerContext: ViewerContext,
): Promise<TicketRecord | null> {
  const result = await queryTickets(supabase, {
    id: ticketId,
    page: 1,
    pageSize: 1,
    viewerContext,
  });

  return result.tickets[0] ?? null;
}
