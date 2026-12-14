import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";
import type { TicketStatus } from "@/server/tickets/lifecycle";

import { normalizeTicketRow, queryTickets, queryTicketsByStatusFilter, type ViewerContext } from "./query";
import assert from "node:assert/strict";
import test from "node:test";

const viewer = { role: null };

function jsonResponse(rows: unknown[], count: number): Response {
  return new Response(JSON.stringify(rows), {
    headers: {
      "content-range": `${rows.length === 0 ? "*" : `0-${rows.length - 1}`}/${count}`,
      "content-type": "application/json",
    },
  });
}

test("queryTickets counts only progress notes via the embedded type filter", async () => {
  const requests: string[] = [];
  const supabase = createClient("http://localhost", "test-key", {
    global: {
      fetch: async (input) => {
        requests.push(input.toString());
        return new Response("[]", {
          headers: { "content-range": "*/0", "content-type": "application/json" },
        });
      },
    },
  }) as unknown as SupabaseClient<Database>;

  await queryTickets(supabase, { viewerContext: viewer });

  assert.equal(requests.length, 1);
  const params = new URL(requests[0]).searchParams;
  assert.equal(params.get("ticket_notes.type"), "eq.note");
});

test("normalizeTicketRow maps the embedded ticket_notes count", () => {
  const record = normalizeTicketRow(
    {
      id: "00000000-0000-4000-8000-000000000001",
      status: "in_progress",
      ticket_notes: [{ count: 3 }],
    },
    viewer,
  );

  assert.equal(record.notesCount, 3);
});

test("normalizeTicketRow defaults notesCount to zero without notes", () => {
  const record = normalizeTicketRow(
    {
      id: "00000000-0000-4000-8000-000000000002",
      status: "pending",
    },
    viewer,
  );

  assert.equal(record.notesCount, 0);
});

test("normalizeTicketRow exposes status timing and SLA Extension only to privileged viewers", () => {
  const raw = {
    id: "00000000-0000-4000-8000-000000000001",
    status: "pending",
    overdue_state: [
      {
        status_entered_at: "2026-12-02T15:59:00.000Z",
        sla_extension_deadline: "2026-12-09",
        sla_extension_reason: "等待零件",
        sla_extension_handler: "00000000-0000-4000-8000-000000000003",
        sla_extension_updated_at: "2026-12-03T00:00:00.000Z",
      },
    ],
  };
  const publicViewer: ViewerContext = { role: null };
  const technicianViewer: ViewerContext = {
    role: "technician",
    userId: "00000000-0000-4000-8000-000000000002",
  };

  assert.deepEqual(normalizeTicketRow(raw, publicViewer).statusEnteredAt, null);
  assert.deepEqual(normalizeTicketRow(raw, publicViewer).slaExtension, null);
  assert.deepEqual(normalizeTicketRow(raw, technicianViewer), {
    ...normalizeTicketRow(raw, technicianViewer),
    statusEnteredAt: "2026-12-02T15:59:00.000Z",
    slaExtension: {
      deadline: "2026-12-09",
      reason: "等待零件",
      handlerName: "00000000-0000-4000-8000-000000000003",
      updatedAt: "2026-12-03T00:00:00.000Z",
    },
  });
});

test("queryTickets rejects invalid external identifiers without querying", async () => {
  const supabase = {
    from: () => {
      throw new Error("Unexpected database lookup");
    },
  } as unknown as SupabaseClient<Database>;

  const result = await queryTickets(supabase, {
    id: "not-a-ticket",
    categoryId: "not-a-category",
    spaceId: "not-a-space",
    buildingId: "not-a-building",
    assignedTo: "not-a-technician",
    viewerContext: viewer,
  });

  assert.deepEqual(result, { tickets: [], totalCount: 0 });
});

test("queryTickets rejects unknown Ticket statuses without querying", async () => {
  const supabase = {
    from: () => ({
      select: () => ({
        in: (column: string, values: string[]) => {
          if (column === "status" && values.includes("invalid")) {
            throw new Error("Unexpected invalid status query");
          }

          throw new Error("Unexpected status query");
        },
      }),
    }),
  } as unknown as SupabaseClient<Database>;

  const result = await queryTickets(supabase, {
    status: ["invalid"] as unknown as TicketStatus[],
    viewerContext: viewer,
  });

  assert.deepEqual(result, { tickets: [], totalCount: 0 });
});

test("queryTickets filters by building without unsupported embedded OR", async () => {
  const buildingId = "00000000-0000-4000-8000-000000000001";
  const requests: string[] = [];
  const supabase = createClient("http://localhost", "test-key", {
    global: {
      fetch: async (input) => {
        requests.push(input.toString());
        return new Response("[]", {
          headers: { "content-range": "*/0", "content-type": "application/json" },
        });
      },
    },
  }) as unknown as SupabaseClient<Database>;

  const result = await queryTickets(supabase, { buildingId, viewerContext: viewer });

  assert.deepEqual(result, { tickets: [], totalCount: 0 });
  assert.equal(requests.length, 1);
  const params = new URL(requests[0]).searchParams;
  assert.equal(params.get("building.id"), `eq.${buildingId}`);
  assert.equal(params.get("space.building_id"), `eq.${buildingId}`);
  assert.equal(params.get("or"), "(building.not.is.null,space.not.is.null)");
});

test("queryTickets filters by Equipment", async () => {
  const equipmentId = "00000000-0000-4000-8000-000000000002";
  const requests: string[] = [];
  const supabase = createClient("http://localhost", "test-key", {
    global: {
      fetch: async (input) => {
        requests.push(input.toString());
        return new Response("[]", {
          headers: { "content-range": "*/0", "content-type": "application/json" },
        });
      },
    },
  }) as unknown as SupabaseClient<Database>;

  const result = await queryTickets(supabase, { equipmentId, viewerContext: viewer });

  assert.deepEqual(result, { tickets: [], totalCount: 0 });
  assert.equal(requests.length, 1);
  const params = new URL(requests[0]).searchParams;
  assert.equal(params.get("equipment_id"), `eq.${equipmentId}`);
});

test("queryTickets applies overdue-only logic to the embedded overdue state", async () => {
  const requests: string[] = [];
  const supabase = createClient("http://localhost", "test-key", {
    global: {
      fetch: async (input) => {
        requests.push(input.toString());
        return new Response("[]", {
          headers: { "content-range": "*/0", "content-type": "application/json" },
        });
      },
    },
  }) as unknown as SupabaseClient<Database>;

  const result = await queryTickets(supabase, {
    status: "pending",
    overdueOnly: true,
    viewerContext: { role: "admin" },
  });

  assert.deepEqual(result, { tickets: [], totalCount: 0 });
  const params = new URL(requests[0]).searchParams;
  assert.equal(params.get("or"), null);
  const embeddedOr = params.get("ticket_overdue_state.or");
  assert.ok(embeddedOr);
  assert.match(embeddedOr, /^\(sla_extension_deadline\.lt\./);
  assert.match(embeddedOr, /and\(sla_extension_deadline\.is\.null,status_entered_at\.lt\./);
  assert.match(params.get("select") ?? "", /overdue_state:ticket_overdue_state!inner\(/);
});

test("queryTicketsByStatusFilter unions overdue Pending and In Progress tickets", async () => {
  const requests = new Map<string, URL>();
  const supabase = createClient("http://localhost", "test-key", {
    global: {
      fetch: async (input) => {
        const url = new URL(input.toString());
        requests.set(url.searchParams.get("status") ?? "", url);
        if (url.searchParams.get("status") === "eq.pending") {
          return jsonResponse(
            [{ id: "00000000-0000-4000-8000-000000000001", status: "pending", created_at: "2026-12-13T00:00:00.000Z" }],
            2,
          );
        }
        return jsonResponse(
          [
            {
              id: "00000000-0000-4000-8000-000000000002",
              status: "in_progress",
              created_at: "2026-12-12T00:00:00.000Z",
            },
          ],
          1,
        );
      },
    },
  }) as unknown as SupabaseClient<Database>;

  const result = await queryTicketsByStatusFilter(supabase, {
    status: ["overdue"],
    page: 1,
    pageSize: 1,
    viewerContext: { role: "admin" },
  });

  assert.deepEqual(result, {
    tickets: [
      {
        ...normalizeTicketRow(
          { id: "00000000-0000-4000-8000-000000000001", status: "pending", created_at: "2026-12-13T00:00:00.000Z" },
          { role: "admin" },
        ),
      },
    ],
    totalCount: 3,
  });
  assert.equal(requests.size, 2);
  for (const url of requests.values()) {
    assert.match(url.searchParams.get("select") ?? "", /overdue_state:ticket_overdue_state!inner\(/);
    assert.ok(url.searchParams.get("ticket_overdue_state.or"));
  }
});

test("queryTicketsByStatusFilter queries all tickets without a status filter", async () => {
  const requests: string[] = [];
  const supabase = createClient("http://localhost", "test-key", {
    global: {
      fetch: async (input) => {
        requests.push(input.toString());
        return jsonResponse(
          [{ id: "00000000-0000-4000-8000-000000000003", status: "completed", created_at: "2026-12-11T00:00:00.000Z" }],
          1,
        );
      },
    },
  }) as unknown as SupabaseClient<Database>;

  const result = await queryTicketsByStatusFilter(supabase, {
    viewerContext: viewer,
  });

  assert.equal(result.tickets[0]?.id, "00000000-0000-4000-8000-000000000003");
  assert.equal(result.totalCount, 1);
  assert.equal(requests.length, 1);
});
