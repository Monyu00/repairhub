import type { TicketRecord } from "@/server/tickets/query";

import { claimQueueTicket, completeQueueTicket, mergeEligibleQueueTicket } from "./technician-queue-state";
import assert from "node:assert/strict";
import test from "node:test";

const pendingTicket = {
  id: "00000000-0000-4000-8000-000000000001",
  status: "pending",
} as unknown as TicketRecord;

test("mergeEligibleQueueTicket inserts an eligible realtime ticket without duplicates", () => {
  const eligible = { ...pendingTicket };

  assert.deepEqual(mergeEligibleQueueTicket([], "INSERT", eligible.id, eligible), [eligible]);
  assert.deepEqual(
    mergeEligibleQueueTicket([eligible], "INSERT", eligible.id, { ...eligible, description: "updated" }),
    [eligible],
  );
});

test("mergeEligibleQueueTicket moves an eligible updated ticket into the queue", () => {
  const ticketId = "00000000-0000-4000-8000-000000000001";
  const inProgress = { ...pendingTicket, status: "in_progress" } as unknown as TicketRecord;
  const eligible = { ...pendingTicket };

  assert.deepEqual(mergeEligibleQueueTicket([inProgress], "UPDATE", ticketId, eligible), [eligible]);
  assert.deepEqual(mergeEligibleQueueTicket([eligible], "UPDATE", ticketId, eligible), [eligible]);
});

test("mergeEligibleQueueTicket removes only non-queue pending tickets on UPDATE", () => {
  const ticketId = "00000000-0000-4000-8000-000000000001";
  const pending = { ...pendingTicket } as unknown as TicketRecord;
  const inProgress = { ...pendingTicket, status: "in_progress" } as unknown as TicketRecord;

  assert.deepEqual(mergeEligibleQueueTicket([pending], "UPDATE", ticketId, null), []);
  assert.deepEqual(mergeEligibleQueueTicket([inProgress], "UPDATE", ticketId, null), [inProgress]);
});

test("claimQueueTicket optimistically moves a pending ticket to in progress", () => {
  const inProgress = { ...pendingTicket, status: "in_progress" } as unknown as TicketRecord;

  assert.deepEqual(claimQueueTicket([pendingTicket], pendingTicket), [inProgress]);
  assert.deepEqual(claimQueueTicket([], pendingTicket), [inProgress]);
});

test("completeQueueTicket updates an existing ticket to completed", () => {
  const ticketId = "00000000-0000-4000-8000-000000000001";
  const inProgress = { ...pendingTicket, status: "in_progress" } as unknown as TicketRecord;
  const completed = { ...inProgress, status: "completed" } as unknown as TicketRecord;

  assert.deepEqual(completeQueueTicket([inProgress], ticketId), [completed]);
  assert.deepEqual(completeQueueTicket([], ticketId), []);
});
