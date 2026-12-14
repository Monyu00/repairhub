import { Suspense } from "react";

import type { Metadata } from "next";

import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/server/auth/session";
import { queryTicketsByStatusFilter } from "@/server/tickets/query";

import type { FilterOptions } from "./_components/ticket-types";
import {
  parseTicketPageSizeParam,
  parseTicketSortParam,
  parseTicketStatusFilterParam,
} from "./_components/ticket-url-state";
import { TicketsDataTable } from "./_components/tickets-data-table";
import { TicketsLoadingSkeleton } from "./_components/tickets-loading-skeleton";

export const metadata: Metadata = {
  title: "報修單管理 - 南臺校園維修通報系統",
  description: "全校報修單據管理列表，支援狀態、類別、地點與日期等多維度篩選。",
};

interface PageProps {
  searchParams: Promise<{
    q?: string;
    status?: string;
    category?: string;
    building?: string;
    from?: string;
    to?: string;
    page?: string;
    pageSize?: string;
    sort?: string;
  }>;
}

export default async function Page({ searchParams }: PageProps) {
  const params = await searchParams;
  const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1);
  const pageSize = parseTicketPageSizeParam(params.pageSize);

  const search = params.q?.trim() || undefined;
  const statusArray = parseTicketStatusFilterParam(params.status);
  const categoryId = params.category && params.category !== "all" ? params.category : undefined;
  const buildingId = params.building && params.building !== "all" ? params.building : undefined;
  const fromDate = params.from ?? undefined;
  const toDate = params.to ?? undefined;
  const sort = parseTicketSortParam(params.sort);

  // 1. Get cached session (deduplicated from layout)
  const session = await getSession();
  const supabase = session?.supabase ?? (await createClient());

  // 2. Fetch categories, buildings, and tickets concurrently
  const categoriesPromise = supabase.from("categories").select("id, name").eq("is_active", true).order("sort_order");
  const buildingsPromise = supabase.from("buildings").select("id, name, code").order("code");

  const userRole = session?.role ?? null;
  const canViewReporter = userRole === "admin" || userRole === "technician";

  const ticketsPromise = queryTicketsByStatusFilter(supabase, {
    search,
    status: statusArray.length > 0 ? statusArray : undefined,
    categoryId,
    buildingId,
    fromDate,
    toDate,
    page,
    pageSize,
    sort: { field: sort.field, ascending: sort.ascending },
    viewerContext: {
      role: userRole,
      userId: session?.userId,
      email: session?.email,
    },
  });

  const [categoriesRes, buildingsRes, { tickets, totalCount }] = await Promise.all([
    categoriesPromise,
    buildingsPromise,
    ticketsPromise,
  ]);

  const filterOptions: FilterOptions = {
    categories: categoriesRes.data ?? [],
    buildings: buildingsRes.data ?? [],
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-foreground text-2xl font-bold tracking-tight">報修單管理</h1>
          <p className="text-muted-foreground text-sm">檢視並管理全校設施設備通報單據</p>
        </div>
      </div>

      {/* Main Data Table */}
      <Suspense fallback={<TicketsLoadingSkeleton />}>
        <TicketsDataTable
          tickets={tickets}
          totalCount={totalCount}
          currentPage={page}
          pageSize={pageSize}
          filterOptions={filterOptions}
          canViewReporter={canViewReporter}
        />
      </Suspense>
    </div>
  );
}
