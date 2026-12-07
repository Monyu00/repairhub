import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";

import { getSlaExtensionCapability } from "./capabilities";
import { updateSlaExtension } from "./sla-extension";
import assert from "node:assert/strict";
import test from "node:test";

type SlaExtensionActor = Parameters<typeof updateSlaExtension>[1]["actor"];

function createRpcSupabase(
  calls: Array<{ name: string; args: Record<string, unknown> }>,
  error: { message: string } | null = null,
) {
  return {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: { id: "ticket-1", status: "pending", assigned_to: null },
            error: null,
          }),
        }),
      }),
    }),
    rpc: async (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args });
      return { data: null, error };
    },
  } as unknown as SupabaseClient<Database>;
}

test("SLA Extension capability is Admin or assigned Technician only", () => {
  const admin = { role: "admin" as const, userId: "admin-1" };
  const assignedTechnician = { role: "technician" as const, userId: "technician-1" };
  const unassignedTechnician = { role: "technician" as const, userId: "technician-2" };

  assert.equal(getSlaExtensionCapability({ status: "pending", assignedTo: null }, admin, "set").enabled, true);
  assert.equal(
    getSlaExtensionCapability({ status: "in_progress", assignedTo: "technician-1" }, assignedTechnician, "set").enabled,
    true,
  );
  assert.equal(
    getSlaExtensionCapability({ status: "pending", assignedTo: null }, unassignedTechnician, "set").enabled,
    false,
  );
  assert.equal(
    getSlaExtensionCapability({ status: "in_progress", assignedTo: "technician-1" }, assignedTechnician, "clear")
      .enabled,
    false,
  );
  assert.equal(
    getSlaExtensionCapability({ status: "completed", assignedTo: "technician-1" }, admin, "clear").enabled,
    false,
  );
});

test("setSlaExtension validates reason and future Asia/Taipei date before RPC", async () => {
  const rpcCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const actor: SlaExtensionActor = { type: "admin", userId: "admin-1" };

  const missingReason = await updateSlaExtension(createRpcSupabase(rpcCalls), {
    ticketId: "ticket-1",
    actor,
    operation: "set",
    deadline: "2026-12-20",
    reason: "   ",
  });

  assert.deepEqual(missingReason, { success: false, error: "請輸入延長原因", code: "VALIDATION_FAILED" });

  const pastDate = await updateSlaExtension(createRpcSupabase(rpcCalls), {
    ticketId: "ticket-1",
    actor,
    operation: "set",
    deadline: "2020-01-01",
    reason: "等待零件",
  });

  assert.deepEqual(pastDate, { success: false, error: "請選擇未來日期", code: "VALIDATION_FAILED" });
  assert.equal(rpcCalls.length, 0);
});

test("setSlaExtension enforces assigned-Technician permission before RPC", async () => {
  const rpcCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const result = await updateSlaExtension(createRpcSupabase(rpcCalls), {
    ticketId: "ticket-1",
    actor: { type: "technician", userId: "technician-2" },
    operation: "set",
    deadline: "2026-12-20",
    reason: "等待零件",
  });

  assert.deepEqual(result, { success: false, error: "僅管理者或負責技師可延長維修期限", code: "UNAUTHORIZED" });
  assert.equal(rpcCalls.length, 0);
});

test("setSlaExtension denies authenticated users without a privileged role before RPC", async () => {
  const rpcCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const actor: SlaExtensionActor = { type: null, userId: "user-1" };

  const result = await updateSlaExtension(createRpcSupabase(rpcCalls), {
    ticketId: "ticket-1",
    actor,
    operation: "set",
    deadline: "2026-12-20",
    reason: "等待零件",
  });

  assert.deepEqual(result, { success: false, error: "僅管理者或負責技師可延長維修期限", code: "UNAUTHORIZED" });
  assert.equal(rpcCalls.length, 0);
});

test("setSlaExtension sends date, reason, and latest-wins contract to the atomic RPC", async () => {
  const rpcCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const supabase = createRpcSupabase(rpcCalls);

  await updateSlaExtension(supabase, {
    ticketId: "ticket-1",
    actor: { type: "admin", userId: "admin-1" },
    operation: "set",
    deadline: " 2026-12-20 ",
    reason: "  等待零件  ",
  });

  const result = await updateSlaExtension(supabase, {
    ticketId: "ticket-1",
    actor: { type: "admin", userId: "admin-1" },
    operation: "set",
    deadline: " 2026-12-25 ",
    reason: "  廠商支援  ",
  });

  assert.deepEqual(result, { success: true });
  assert.deepEqual(rpcCalls, [
    {
      name: "set_ticket_sla_extension",
      args: {
        p_clear: false,
        p_deadline: "2026-12-20",
        p_reason: "等待零件",
        p_ticket_id: "ticket-1",
      },
    },
    {
      name: "set_ticket_sla_extension",
      args: {
        p_clear: false,
        p_deadline: "2026-12-25",
        p_reason: "廠商支援",
        p_ticket_id: "ticket-1",
      },
    },
  ]);
});

test("clearSlaExtension is Admin only and calls the atomic RPC", async () => {
  const rpcCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const denied = await updateSlaExtension(createRpcSupabase(rpcCalls), {
    ticketId: "ticket-1",
    actor: { type: "technician", userId: "technician-1" },
    operation: "clear",
  });

  assert.deepEqual(denied, { success: false, error: "僅管理者可清除維修期限延長", code: "UNAUTHORIZED" });

  const result = await updateSlaExtension(createRpcSupabase(rpcCalls), {
    ticketId: "ticket-1",
    actor: { type: "admin", userId: "admin-1" },
    operation: "clear",
  });

  assert.deepEqual(result, { success: true });
  assert.deepEqual(rpcCalls, [
    {
      name: "set_ticket_sla_extension",
      args: {
        p_clear: true,
        p_deadline: null,
        p_reason: null,
        p_ticket_id: "ticket-1",
      },
    },
  ]);
});

test("setSlaExtension maps RPC database errors", async () => {
  const result = await updateSlaExtension(createRpcSupabase([], { message: "RPC failed" }), {
    ticketId: "ticket-1",
    actor: { type: "admin", userId: "admin-1" },
    operation: "set",
    deadline: "2026-12-20",
    reason: "等待零件",
  });

  assert.deepEqual(result, { success: false, error: "RPC failed", code: "DATABASE_ERROR" });
});
