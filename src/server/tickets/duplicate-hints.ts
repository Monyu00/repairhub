import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";
import type { TicketStatus } from "@/server/tickets/lifecycle";

import type { TicketRecord } from "./query";
import { queryTickets } from "./query";

export interface DuplicateHintInput {
  categoryId: string;
  buildingId: string;
  spaceId?: string;
  equipmentId?: string | null;
}

const DUPLICATE_HINT_STATUSES: TicketStatus[] = ["pending", "in_progress", "completed"];

export async function findDuplicateHints(
  supabase: SupabaseClient<Database>,
  input: DuplicateHintInput,
): Promise<TicketRecord[]> {
  const categoryId = input.categoryId.trim();
  const buildingId = input.buildingId.trim();
  const spaceId = input.spaceId?.trim() ?? "";
  const equipmentId = input.equipmentId?.trim() || null;

  if (!equipmentId && (!categoryId || (!spaceId && !buildingId))) {
    return [];
  }

  let matchFilter:
    | { equipmentId: string }
    | { spaceId: string; categoryId: string }
    | { buildingId: string; categoryId: string };
  if (equipmentId) {
    matchFilter = { equipmentId };
  } else if (spaceId) {
    matchFilter = { spaceId, categoryId };
  } else {
    matchFilter = { buildingId, categoryId };
  }

  return queryTickets(supabase, {
    status: DUPLICATE_HINT_STATUSES,
    ...matchFilter,
    page: 1,
    pageSize: 3,
    sort: { field: "created_at", ascending: true },
    viewerContext: { role: null },
  }).then((result) => result.tickets);
}

export function hasUnconfirmedDuplicateHints(hints: TicketRecord[], confirmedHints?: TicketRecord[]): boolean {
  if (hints.length === 0) {
    return false;
  }

  if (confirmedHints?.length !== hints.length) {
    return true;
  }

  return hints.some((hint, index) => duplicateHintSnapshot(hint) !== duplicateHintSnapshot(confirmedHints[index]));
}

function duplicateHintSnapshot(hint: TicketRecord): string {
  const space = hint.space;
  return JSON.stringify([
    hint.id,
    hint.status,
    hint.description,
    hint.category.id,
    hint.category.name,
    hint.building.id,
    hint.building.name,
    hint.building.code,
    space?.id ?? null,
    space?.name ?? null,
    space?.floor ?? null,
    space?.buildingId ?? null,
    space?.building.id ?? null,
    space?.building.name ?? null,
    space?.building.code ?? null,
  ]);
}
