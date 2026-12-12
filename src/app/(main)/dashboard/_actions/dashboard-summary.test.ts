import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";

import { fetchDashboardSummary } from "./dashboard-summary-loader";
import assert from "node:assert/strict";
import test from "node:test";

const rawTicket = {
  id: "00000000-0000-4000-8000-000000000001",
  status: "pending",
  category_id: "00000000-0000-4000-8000-000000000002",
  building_id: "00000000-0000-4000-8000-000000000003",
  space_id: null,
  description: "走廊燈具閃爍",
  equipment_id: null,
  equipment_name: null,
  reporter_name: "王小明",
  reporter_department: "總務處",
  reporter_email: "reporter@example.com",
  reporter_phone: "0912345678",
  assigned_to: "00000000-0000-4000-8000-000000000004",
  rating: null,
  rated_at: null,
  created_at: "2026-11-04T01:00:00.000Z",
  updated_at: "2026-11-04T02:00:00.000Z",
  category: { id: "00000000-0000-4000-8000-000000000002", name: "水電" },
  building: { id: "00000000-0000-4000-8000-000000000003", name: "行政大樓", code: "ADM" },
  space: null,
  assigned_technician: null,
};

const overdueRawTickets = [
  {
    ...rawTicket,
    id: "00000000-0000-4000-8000-000000000011",
    status: "in_progress",
    overdue_state: [
      {
        status_entered_at: "2026-11-01T01:00:00.000Z",
        sla_extension_deadline: null,
        sla_extension_reason: null,
        sla_extension_handler: null,
        sla_extension_updated_at: null,
      },
    ],
  },
  {
    ...rawTicket,
    id: "00000000-0000-4000-8000-000000000012",
    status: "pending",
    overdue_state: [
      {
        status_entered_at: "2026-11-02T01:00:00.000Z",
        sla_extension_deadline: null,
        sla_extension_reason: null,
        sla_extension_handler: null,
        sla_extension_updated_at: null,
      },
    ],
  },
  {
    ...rawTicket,
    id: "00000000-0000-4000-8000-000000000013",
    status: "in_progress",
    assigned_to: null,
    overdue_state: [
      {
        status_entered_at: "2026-11-03T01:00:00.000Z",
        sla_extension_deadline: "2099-01-01",
        sla_extension_reason: "等待零件",
        sla_extension_handler: "王技師",
        sla_extension_updated_at: "2026-11-04T01:00:00.000Z",
      },
    ],
  },
];

function response(body: unknown, status = 200, total?: number) {
  const headers = new Headers({ "content-type": "application/json" });
  if (total !== undefined) {
    headers.set("content-range", `*/${total}`);
  }

  return new Response(body === null ? null : JSON.stringify(body), { status, headers });
}

function createTestSupabase(respond: (request: Request) => Response | Promise<Response>) {
  const requests: Request[] = [];
  const supabase = createClient("http://localhost", "test-key", {
    global: {
      fetch: async (input, init) => {
        const request = input instanceof Request ? input : new Request(input, init);
        requests.push(request);
        return respond(request);
      },
    },
  }) as unknown as SupabaseClient<Database>;

  return { requests, supabase };
}

test("Dashboard summary returns Admin counts, 90-day average, and the open queue from count-only queries", async () => {
  const { requests, supabase } = createTestSupabase((request) => {
    const url = new URL(request.url);
    const params = url.searchParams;

    if (request.method === "HEAD") {
      const status = params.get("status");
      let total = 3;
      if (status?.includes("pending")) {
        total = 7;
      } else if (status?.includes("in_progress")) {
        total = 2;
      }

      return response(null, 200, total);
    }

    if (params.get("select") === "created_at,updated_at") {
      return response([
        { created_at: "2026-11-01T00:00:00.000Z", updated_at: "2026-11-03T00:00:00.000Z" },
        { created_at: "2026-11-02T00:00:00.000Z", updated_at: "2026-11-02T00:00:00.000Z" },
      ]);
    }

    if (params.get("select")?.includes("category:categories")) {
      return response([rawTicket], 200, 1);
    }

    throw new Error(`Unexpected request: ${request.method} ${url}`);
  });

  const summary = await fetchDashboardSummary(supabase, { role: "admin" });

  assert.equal(summary.pendingCount, 7);
  assert.equal(summary.todayCount, 3);
  assert.equal(summary.inProgressCount, 2);
  assert.equal(summary.avgResolutionDays, 2);
  assert.equal(summary.openTickets.length, 1);

  const countRequests = requests.filter((request) => request.method === "HEAD");
  assert.equal(countRequests.length, 3);
  assert.ok(countRequests.every((request) => new URL(request.url).searchParams.get("select") === "id"));
});

test("Dashboard summary counts Technician subscriptions separately from assigned work", async () => {
  const technicianId = "00000000-0000-4000-8000-000000000004";
  const categoryId = "00000000-0000-4000-8000-000000000002";
  const { requests, supabase } = createTestSupabase((request) => {
    const url = new URL(request.url);
    const params = url.searchParams;

    if (url.pathname.endsWith("/technician_categories")) {
      return response([{ category_id: categoryId }]);
    }

    if (request.method === "HEAD") {
      const status = params.get("status");
      if (status?.includes("pending")) return response(null, 200, 1);
      if (status?.includes("in_progress")) return response(null, 200, 2);
      return response(null, 200, params.get("assigned_to") ? 1 : 3);
    }

    if (params.get("select") === "created_at,updated_at") {
      return response([{ created_at: "2026-11-01T00:00:00.000Z", updated_at: "2026-11-02T00:00:00.000Z" }]);
    }

    if (params.get("select")?.includes("category:categories")) {
      return response([rawTicket], 200, 1);
    }

    throw new Error(`Unexpected request: ${request.method} ${url}`);
  });

  const summary = await fetchDashboardSummary(supabase, { role: "technician", userId: technicianId });

  assert.equal(summary.pendingCount, 1);
  assert.equal(summary.todayCount, 3);
  assert.equal(summary.inProgressCount, 2);
  assert.equal(summary.avgResolutionDays, 1);
  assert.equal(summary.openTickets.length, 1);

  const headRequests = requests.filter((request) => request.method === "HEAD");
  const param = (request: Request, key: string) => new URL(request.url).searchParams.get(key);
  const pendingRequest = headRequests.find((request) => param(request, "status")?.includes("pending"));
  const todayRequest = headRequests.find((request) => param(request, "created_at"));
  const inProgressRequest = headRequests.find((request) => param(request, "status")?.includes("in_progress"));
  const resolvedRequest = requests.find((request) => param(request, "select") === "created_at,updated_at");

  assert.ok(pendingRequest && todayRequest && inProgressRequest && resolvedRequest);
  assert.equal(param(pendingRequest, "assigned_to"), null);
  assert.equal(param(todayRequest, "assigned_to"), null);
  assert.equal(param(inProgressRequest, "assigned_to"), `eq.${technicianId}`);
  assert.equal(param(inProgressRequest, "category_id"), null);
  assert.equal(param(resolvedRequest, "assigned_to"), `eq.${technicianId}`);
  assert.equal(param(resolvedRequest, "status"), "in.(completed,closed)");
  assert.ok(param(resolvedRequest, "updated_at")?.startsWith("gte."));
  assert.ok([pendingRequest, todayRequest].every((request) => param(request, "category_id") === `in.(${categoryId})`));
});

test("Dashboard summary fails closed when a Technician profile or Category lookup is unavailable", async () => {
  const { requests, supabase } = createTestSupabase(() => response({ message: "denied" }, 500));

  const summary = await fetchDashboardSummary(supabase, {
    role: "technician",
    userId: "00000000-0000-4000-8000-000000000004",
  });

  assert.deepEqual(summary, {
    pendingCount: 0,
    todayCount: 0,
    inProgressCount: 0,
    avgResolutionDays: 0,
    openTickets: [],
    overdueTickets: [],
    overdueCount: 0,
    claimableTickets: [],
    claimableCount: 0,
  });
  assert.equal(requests.length, 1);
});

test("Dashboard summary returns the Admin overdue queue ordered by overdue days", async () => {
  const { supabase } = createTestSupabase((request) => {
    const url = new URL(request.url);
    const params = url.searchParams;

    if (request.method === "HEAD") {
      return response(null, 200, 0);
    }

    if (params.get("select") === "created_at,updated_at") {
      return response([]);
    }

    if (params.get("select")?.includes("category:categories")) {
      const status = params.get("status");
      if (status === "eq.pending") return response([overdueRawTickets[1]]);
      if (status === "eq.in_progress") return response([overdueRawTickets[0], overdueRawTickets[2]]);
      return response([rawTicket]);
    }

    throw new Error(`Unexpected request: ${request.method} ${url}`);
  });

  const summary = await fetchDashboardSummary(supabase, { role: "admin" });

  assert.equal(summary.overdueCount, 2);
  assert.deepEqual(
    summary.overdueTickets.map((ticket) => ticket.id),
    ["00000000-0000-4000-8000-000000000012", "00000000-0000-4000-8000-000000000011"],
  );
});

test("Dashboard summary returns only unassigned Claimable Tickets for a Technician", async () => {
  const technicianId = "00000000-0000-4000-8000-000000000004";
  const categoryId = "00000000-0000-4000-8000-000000000002";
  const claimableRawTickets = [
    { ...rawTicket, id: "00000000-0000-4000-8000-000000000021", assigned_to: null },
    { ...rawTicket, id: "00000000-0000-4000-8000-000000000022", assigned_to: null },
    { ...rawTicket, id: "00000000-0000-4000-8000-000000000023", assigned_to: null },
    { ...rawTicket, id: "00000000-0000-4000-8000-000000000024", assigned_to: null },
  ];
  const { requests, supabase } = createTestSupabase((request) => {
    const url = new URL(request.url);
    const params = url.searchParams;

    if (url.pathname.endsWith("/technician_categories")) {
      return response([{ category_id: categoryId }]);
    }

    if (request.method === "HEAD") {
      return response(null, 200, 0);
    }

    if (params.get("select") === "created_at,updated_at") {
      return response([]);
    }

    if (params.get("select")?.includes("category:categories")) {
      if (params.get("assigned_to") === "is.null") {
        const range = request.headers.get("range") ?? "0-2";
        const [start, end] = range.split("-").map(Number);
        return response(claimableRawTickets.slice(start, end + 1), 200, 4);
      }
      return response([rawTicket]);
    }

    throw new Error(`Unexpected request: ${request.method} ${url}`);
  });

  const summary = await fetchDashboardSummary(supabase, { role: "technician", userId: technicianId });

  assert.equal(summary.claimableCount, 4);
  assert.deepEqual(
    summary.claimableTickets.map((ticket) => ticket.id),
    [
      "00000000-0000-4000-8000-000000000021",
      "00000000-0000-4000-8000-000000000022",
      "00000000-0000-4000-8000-000000000023",
    ],
  );
  assert.ok(
    requests.some((request) => {
      const params = new URL(request.url).searchParams;
      return params.get("assigned_to") === "is.null" && params.get("status") === "eq.pending";
    }),
  );
});
