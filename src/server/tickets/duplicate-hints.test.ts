import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";

import { findDuplicateHints, hasUnconfirmedDuplicateHints } from "./duplicate-hints";
import assert from "node:assert/strict";
import test from "node:test";

test("finds up to three oldest Equipment Duplicate Hints", async () => {
  const equipmentId = "00000000-0000-4000-8000-000000000001";
  const requests: string[] = [];
  const rows = Array.from({ length: 3 }, (_, index) => ({
    id: `ticket-${index + 1}`,
    status: "pending",
    category_id: "category-1",
    space_id: "space-1",
    equipment_id: equipmentId,
    description: "Projector cannot start",
    created_at: "2026-01-01T00:00:00.000Z",
  }));
  const supabase = createClient("http://localhost", "test-key", {
    global: {
      fetch: async (input) => {
        requests.push(input.toString());
        return new Response(JSON.stringify(rows), {
          headers: { "content-range": "0-2/3", "content-type": "application/json" },
        });
      },
    },
  }) as unknown as SupabaseClient<Database>;

  const hints = await findDuplicateHints(supabase, {
    categoryId: "00000000-0000-4000-8000-000000000002",
    buildingId: "00000000-0000-4000-8000-000000000003",
    spaceId: "00000000-0000-4000-8000-000000000004",
    equipmentId,
  });

  assert.deepEqual(
    hints.map((hint) => hint.id),
    ["ticket-1", "ticket-2", "ticket-3"],
  );
  assert.equal(requests.length, 1);
  const params = new URL(requests[0]).searchParams;
  assert.equal(params.get("equipment_id"), `eq.${equipmentId}`);
  assert.equal(params.get("status"), "in.(pending,in_progress,completed)");
  assert.equal(params.get("order"), "created_at.asc");
  assert.equal(params.get("limit"), "3");
});

test("finds Space Duplicate Hints when no Equipment is selected", async () => {
  const categoryId = "00000000-0000-4000-8000-000000000002";
  const spaceId = "00000000-0000-4000-8000-000000000004";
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

  const hints = await findDuplicateHints(supabase, {
    categoryId,
    buildingId: "00000000-0000-4000-8000-000000000003",
    spaceId,
  });

  assert.deepEqual(hints, []);
  const params = new URL(requests[0]).searchParams;
  assert.equal(params.get("category_id"), `eq.${categoryId}`);
  assert.equal(params.get("space_id"), `eq.${spaceId}`);
  assert.equal(params.has("equipment_id"), false);
});

test("finds Building Duplicate Hints when no Space is selected", async () => {
  const buildingId = "00000000-0000-4000-8000-000000000003";
  const categoryId = "00000000-0000-4000-8000-000000000002";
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

  const hints = await findDuplicateHints(supabase, { categoryId, buildingId });

  assert.deepEqual(hints, []);
  const params = new URL(requests[0]).searchParams;
  assert.equal(params.get("category_id"), `eq.${categoryId}`);
  assert.equal(params.get("building.id"), `eq.${buildingId}`);
  assert.equal(params.get("space.building_id"), `eq.${buildingId}`);
  assert.equal(params.has("equipment_id"), false);
});

test("requires confirmation again when Duplicate Hints change", () => {
  const hint = (id: string, status: string, description: string) =>
    ({
      id,
      status,
      description,
      category: { id: "category-1", name: "Equipment" },
      building: { id: "building-1", name: "Building", code: "B" },
      space: null,
    }) as unknown as Parameters<typeof hasUnconfirmedDuplicateHints>[0][number];
  const hints = [hint("ticket-1", "pending", "Projector cannot start"), hint("ticket-2", "in_progress", "Sink leaks")];
  const changedHints = [
    hint("ticket-1", "in_progress", "Projector cannot start"),
    hint("ticket-2", "in_progress", "Sink leaks"),
  ];

  assert.equal(hasUnconfirmedDuplicateHints([], []), false);
  assert.equal(hasUnconfirmedDuplicateHints(hints, hints), false);
  assert.equal(hasUnconfirmedDuplicateHints(hints, undefined), true);
  assert.equal(hasUnconfirmedDuplicateHints(hints, changedHints), true);
  assert.equal(hasUnconfirmedDuplicateHints(hints, hints.slice(0, 1)), true);
});
