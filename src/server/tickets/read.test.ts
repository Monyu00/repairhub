import {
  getAssignableTechnicians,
  getEligibleTechnicianQueueTicket,
  getMyTickets,
  getPublicTickets,
  getRepairRecords,
  getTechnicianQueueTickets,
  getTechnicianSubscribedCategoryIds,
  type TechnicianQueueOptions,
  type TicketReadAdapter,
} from "./read";
import assert from "node:assert/strict";
import test from "node:test";

type QueueEligibilityResult = Awaited<ReturnType<typeof getEligibleTechnicianQueueTicket>>;

type CapturedOperation = {
  method: string;
  args: unknown[];
};

type Row = Record<string, unknown>;

function createRowAdapter({ rows = [], error = null }: { rows?: Row[]; error?: Record<string, unknown> | null } = {}) {
  let filtered = [...rows];
  let lookups = 0;
  const builder = {
    select: () => builder,
    in: (column: string, values: string[]) => {
      filtered = filtered.filter((row) => values.includes(String(row[column])));
      return builder;
    },
    eq: (column: string, value: string) => {
      filtered = filtered.filter((row) => row[column] === value);
      return builder;
    },
    filter: () => builder,
    or: () => builder,
    order: (column: string, { ascending }: { ascending: boolean }) => {
      filtered.sort((left, right) => {
        const compare = String(left[column]).localeCompare(String(right[column]));
        return ascending ? compare : -compare;
      });
      return builder;
    },
    range: (from: number, to: number) => {
      const count = filtered.length;
      return Promise.resolve({
        data: filtered.slice(from, to + 1),
        count,
        error,
      });
    },
  };
  const adapter = {
    from: () => {
      lookups += 1;
      return builder;
    },
  };

  return { adapter: adapter as unknown as TicketReadAdapter, lookups: () => lookups };
}

function createInMemoryAdapter({
  data = [],
  count = data.length,
  error = null,
}: {
  data?: unknown[];
  count?: number;
  error?: Record<string, unknown> | null;
} = {}) {
  const operations: CapturedOperation[] = [];
  const builder = {
    select: (...args: unknown[]) => {
      operations.push({ method: "select", args });
      return builder;
    },
    in: (...args: unknown[]) => {
      operations.push({ method: "in", args });
      return builder;
    },
    eq: (...args: unknown[]) => {
      operations.push({ method: "eq", args });
      return builder;
    },
    filter: (...args: unknown[]) => {
      operations.push({ method: "filter", args });
      return builder;
    },
    or: (...args: unknown[]) => {
      operations.push({ method: "or", args });
      return builder;
    },
    ilike: (...args: unknown[]) => {
      operations.push({ method: "ilike", args });
      return builder;
    },
    order: (...args: unknown[]) => {
      operations.push({ method: "order", args });
      return builder;
    },
    range: (...args: unknown[]) => {
      operations.push({ method: "range", args });
      return Promise.resolve({ data, count, error });
    },
  };
  const adapter = { from: () => builder };

  return { adapter: adapter as unknown as TicketReadAdapter, operations };
}

function createTechnicianQueueAdapter({
  categoryIds = [],
  categoryError = null,
  data = [],
  count = data.length,
  error = null,
}: {
  categoryIds?: string[];
  categoryError?: Record<string, unknown> | null;
  data?: unknown[];
  count?: number;
  error?: Record<string, unknown> | null;
} = {}) {
  const operations: CapturedOperation[] = [];

  const createBuilder = (result: { data: unknown[]; count: number; error: Record<string, unknown> | null }) => {
    const builder = {
      select: (...args: unknown[]) => {
        operations.push({ method: "select", args });
        return builder;
      },
      eq: (...args: unknown[]) => {
        operations.push({ method: "eq", args });
        return builder;
      },
      in: (...args: unknown[]) => {
        operations.push({ method: "in", args });
        return builder;
      },
      filter: (...args: unknown[]) => {
        operations.push({ method: "filter", args });
        return builder;
      },
      order: (...args: unknown[]) => {
        operations.push({ method: "order", args });
        return builder;
      },
      range: (...args: unknown[]) => {
        operations.push({ method: "range", args });
        return Promise.resolve(result);
      },
      // biome-ignore lint/suspicious/noThenProperty: Supabase query builders are thenable.
      then: (resolve: (value: unknown) => unknown, reject: (reason?: unknown) => unknown) =>
        Promise.resolve(result).then(resolve, reject),
    };
    return builder;
  };

  const ticketBuilder = createBuilder({ data, count, error });
  const categoryBuilder = createBuilder({
    data: categoryIds.map((id) => ({ category_id: id })),
    count: categoryIds.length,
    error: categoryError,
  });
  const adapter = {
    from: (table: string) => (table === "technician_categories" ? categoryBuilder : ticketBuilder),
  };

  return { adapter: adapter as unknown as TicketReadAdapter, operations };
}

function createAssignableTechniciansAdapter({
  profiles = [],
  categories = [],
  profileError = null,
  categoryError = null,
}: {
  profiles?: Array<Record<string, unknown>>;
  categories?: Array<Record<string, unknown>>;
  profileError?: Record<string, unknown> | null;
  categoryError?: Record<string, unknown> | null;
} = {}) {
  const operations: CapturedOperation[] = [];
  const createBuilder = (result: { data: unknown[]; error: Record<string, unknown> | null }) => {
    const builder = {
      select: (...args: unknown[]) => {
        operations.push({ method: "select", args });
        return builder;
      },
      eq: (...args: unknown[]) => {
        operations.push({ method: "eq", args });
        return builder;
      },
      order: (...args: unknown[]) => {
        operations.push({ method: "order", args });
        return builder;
      },
      // biome-ignore lint/suspicious/noThenProperty: Supabase query builders are thenable.
      then: (resolve: (value: unknown) => unknown, reject: (reason?: unknown) => unknown) =>
        Promise.resolve(result).then(resolve, reject),
    };
    return builder;
  };

  const adapter = {
    from: (table: string) =>
      table === "profiles"
        ? createBuilder({ data: profiles, error: profileError })
        : createBuilder({ data: categories, error: categoryError }),
  };

  return { adapter: adapter as unknown as TicketReadAdapter, operations };
}

test("getPublicTickets applies default active statuses, public filters, pagination, and sorting", async () => {
  const buildingId = "00000000-0000-4000-8000-000000000001";
  const categoryId = "00000000-0000-4000-8000-000000000002";
  const { adapter, operations } = createInMemoryAdapter({
    data: [{ id: "ticket-1", reporter_email: "reporter@example.com" }],
    count: 12,
  });

  const result = await getPublicTickets(adapter, {
    page: 2,
    pageSize: 5,
    buildingId,
    categoryId,
    search: "projector",
  });

  assert.deepEqual(operations.find(({ method }) => method === "in")?.args, [
    "status",
    ["pending", "in_progress", "completed"],
  ]);
  assert.deepEqual(operations.find(({ method }) => method === "eq")?.args, ["category_id", categoryId]);
  assert.deepEqual(
    operations.filter(({ method }) => method === "filter").map(({ args }) => args),
    [
      ["ticket_notes.type", "eq", "note"],
      ["building.id", "eq", buildingId],
      ["space.building_id", "eq", buildingId],
    ],
  );
  assert.equal(operations.filter(({ method }) => method === "or").length, 2);
  assert.deepEqual(operations.find(({ method }) => method === "order")?.args, ["created_at", { ascending: false }]);
  assert.deepEqual(operations.find(({ method }) => method === "range")?.args, [5, 9]);
  assert.equal(result.totalCount, 12);
  assert.equal(result.tickets[0]?.id, "ticket-1");
  assert.equal(result.tickets[0]?.reporterEmail, null);
});

test("getMyTickets filters by reporter email with default pagination and sorting", async () => {
  const { adapter, operations } = createInMemoryAdapter({
    data: [{ id: "ticket-1", reporter_email: "reporter@example.com" }],
    count: 18,
  });

  const result = await getMyTickets(adapter, {
    reporterEmail: "reporter@example.com",
    page: 2,
    pageSize: 5,
    viewerContext: { role: null, email: "reporter@example.com" },
  });

  assert.deepEqual(operations.find(({ method }) => method === "ilike")?.args, [
    "reporter_email",
    "reporter@example.com",
  ]);
  assert.deepEqual(operations.find(({ method }) => method === "order")?.args, ["created_at", { ascending: false }]);
  assert.deepEqual(operations.find(({ method }) => method === "range")?.args, [5, 9]);
  assert.equal(result.totalCount, 18);
  assert.equal(result.tickets[0]?.reporterEmail, "reporter@example.com");
});

test("getMyTickets fails closed for invalid input", async () => {
  const { adapter, operations } = createInMemoryAdapter();

  const result = await getMyTickets(adapter, {
    reporterEmail: "reporter@example.com",
    page: 0,
    pageSize: 0,
    viewerContext: { role: null, email: "reporter@example.com" },
  });

  assert.deepEqual(result, { tickets: [], totalCount: 0 });
  assert.equal(operations.length, 0);
});

test("getMyTickets fails closed when the read fails", async () => {
  const originalConsoleError = console.error;
  console.error = () => undefined;
  const { adapter, operations } = createInMemoryAdapter({ error: { message: "read failed" } });

  try {
    const result = await getMyTickets(adapter, {
      reporterEmail: "reporter@example.com",
      page: 1,
      pageSize: 5,
      viewerContext: { role: null, email: "reporter@example.com" },
    });

    assert.deepEqual(result, { tickets: [], totalCount: 0 });
    assert.equal(operations.length, 5);
  } finally {
    console.error = originalConsoleError;
  }
});

test("getPublicTickets fails closed for invalid public list input", async () => {
  const { adapter, operations } = createInMemoryAdapter();

  const result = await getPublicTickets(adapter, { page: 0, pageSize: 0 });

  assert.deepEqual(result, { tickets: [], totalCount: 0 });
  assert.equal(operations.length, 0);
});

test("getPublicTickets fails closed for malformed building and category filters", async () => {
  const { adapter, operations } = createInMemoryAdapter();

  const buildingResult = await getPublicTickets(adapter, {
    page: 1,
    pageSize: 10,
    buildingId: "not-a-building",
  });
  const categoryResult = await getPublicTickets(adapter, {
    page: 1,
    pageSize: 10,
    categoryId: "not-a-category",
  });

  assert.deepEqual(buildingResult, { tickets: [], totalCount: 0 });
  assert.deepEqual(categoryResult, { tickets: [], totalCount: 0 });
  assert.equal(operations.length, 0);
});

test("getPublicTickets fails closed when the read fails", async () => {
  const originalConsoleError = console.error;
  console.error = () => undefined;
  const { adapter, operations } = createInMemoryAdapter({ error: { message: "read failed" } });

  try {
    const result = await getPublicTickets(adapter, { page: 1, pageSize: 5 });

    assert.deepEqual(result, { tickets: [], totalCount: 0 });
    assert.equal(operations.length, 5);
  } finally {
    console.error = originalConsoleError;
  }
});

test("getTechnicianQueueTickets applies pending status, subscribed categories, default ordering, and redaction", async () => {
  const categoryIds = ["00000000-0000-4000-8000-000000000002", "00000000-0000-4000-8000-000000000003"];
  const { adapter, operations } = createTechnicianQueueAdapter({
    categoryIds,
    data: [{ id: "ticket-1", reporter_email: "reporter@example.com" }],
    count: 1,
  });

  const result = await getTechnicianQueueTickets(adapter, {
    viewerContext: { role: "technician", userId: "00000000-0000-4000-8000-000000000001" },
  });

  assert.deepEqual(
    operations.filter(({ method }) => method === "eq").map(({ args }) => args),
    [
      ["technician_id", "00000000-0000-4000-8000-000000000001"],
      ["status", "pending"],
    ],
  );
  assert.deepEqual(operations.find(({ method }) => method === "in")?.args, ["category_id", categoryIds]);
  assert.deepEqual(operations.find(({ method }) => method === "order")?.args, ["created_at", { ascending: false }]);
  assert.equal(
    operations.find(({ method }) => method === "range"),
    undefined,
  );
  assert.deepEqual(result.subscribedCategoryIds, categoryIds);
  assert.equal(result.totalCount, 1);
  assert.equal(result.tickets[0]?.reporterEmail, "reporter@example.com");
});

test("getTechnicianSubscribedCategoryIds reads subscribed categories for the technician", async () => {
  const technicianId = "00000000-0000-4000-8000-000000000001";
  const categoryIds = ["00000000-0000-4000-8000-000000000002", "00000000-0000-4000-8000-000000000003"];
  const { adapter, operations } = createTechnicianQueueAdapter({ categoryIds });

  const result = await getTechnicianSubscribedCategoryIds(adapter, {
    viewerContext: { role: "technician", userId: technicianId },
  });

  assert.deepEqual(result, categoryIds);
  assert.deepEqual(operations.filter(({ method }) => method === "eq").map(({ args }) => args), [
    ["technician_id", technicianId],
  ]);
});

test("getTechnicianSubscribedCategoryIds fails closed when the subscription read fails", async () => {
  const originalConsoleError = console.error;
  console.error = () => undefined;
  const { adapter, operations } = createTechnicianQueueAdapter({
    categoryError: { message: "read failed" },
  });

  try {
    const result = await getTechnicianSubscribedCategoryIds(adapter, {
      viewerContext: { role: "technician", userId: "00000000-0000-4000-8000-000000000001" },
    });

    assert.deepEqual(result, []);
    assert.deepEqual(operations.filter(({ method }) => method === "eq").map(({ args }) => args), [
      ["technician_id", "00000000-0000-4000-8000-000000000001"],
    ]);
  } finally {
    console.error = originalConsoleError;
  }
});

test("getTechnicianSubscribedCategoryIds fails closed for malformed or missing identity", async () => {
  const { adapter, operations } = createTechnicianQueueAdapter({
    categoryIds: ["00000000-0000-4000-8000-000000000002"],
  });

  const malformedResult = await getTechnicianSubscribedCategoryIds(adapter, {
    viewerContext: { role: "technician", userId: "not-a-technician" },
  });
  const missingResult = await getTechnicianSubscribedCategoryIds(adapter, {
    viewerContext: { role: "technician" },
  });

  assert.deepEqual(malformedResult, []);
  assert.deepEqual(missingResult, []);
  assert.equal(operations.length, 0);
});

test("getEligibleTechnicianQueueTicket returns exact queue semantics and fails closed", async () => {
  const technicianId = "00000000-0000-4000-8000-000000000001";
  const ticketId = "00000000-0000-4000-8000-000000000004";
  const categoryId = "00000000-0000-4000-8000-000000000002";
  const technicianViewer: TechnicianQueueOptions["viewerContext"] = {
    role: "technician",
    userId: technicianId,
    email: "technician@example.com",
  };
  const eligibleRow = {
    id: ticketId,
    status: "pending",
    category_id: categoryId,
    category: { id: categoryId, name: "水電" },
    building_id: "00000000-0000-4000-8000-000000000003",
    building: {
      id: "00000000-0000-4000-8000-000000000003",
      name: "大樓",
      code: "B1",
    },
    description: "description",
    reporter_email: "reporter@example.com",
    ticket_notes: [{ count: 2 }],
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
  };
  const eligibleTicket: NonNullable<QueueEligibilityResult> = {
    id: ticketId,
    status: "pending",
    categoryId,
    category: { id: categoryId, name: "水電" },
    buildingId: "00000000-0000-4000-8000-000000000003",
    building: {
      id: "00000000-0000-4000-8000-000000000003",
      name: "大樓",
      code: "B1",
    },
    spaceId: null,
    space: null,
    description: "description",
    equipmentId: null,
    equipmentName: null,
    reporterName: null,
    reporterDepartment: null,
    reporterEmail: "reporter@example.com",
    reporterPhone: null,
    assignedTo: null,
    assignedTechnician: null,
    technicianName: null,
    rating: null,
    ratedAt: null,
    notesCount: 2,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    statusEnteredAt: null,
    slaExtension: null,
  };
  const cases: Array<{
    name: string;
    setup: () => ReturnType<typeof createTechnicianQueueAdapter>;
    ticketId?: string;
    viewerContext?: TechnicianQueueOptions["viewerContext"];
    expected: QueueEligibilityResult;
    expectedOperations: number;
    expectedFilters?: unknown[];
  }> = [
    {
      name: "returns an eligible pending ticket",
      setup: () =>
        createTechnicianQueueAdapter({
          categoryIds: [categoryId],
          data: [eligibleRow],
        }),
      expected: eligibleTicket,
      expectedOperations: 9,
      expectedFilters: [
        ["id", ticketId],
        ["status", "pending"],
        ["category_id", [categoryId]],
      ],
    },
    {
      name: "returns null for a non-pending ticket",
      setup: () => createTechnicianQueueAdapter({ categoryIds: [categoryId], data: [] }),
      expected: null,
      expectedOperations: 9,
    },
    {
      name: "returns null for a ticket outside the technician's categories",
      setup: () => createTechnicianQueueAdapter({ categoryIds: [categoryId], data: [] }),
      expected: null,
      expectedOperations: 9,
      expectedFilters: [
        ["id", ticketId],
        ["status", "pending"],
        ["category_id", [categoryId]],
      ],
    },
    {
      name: "returns null for empty subscriptions",
      setup: () => createTechnicianQueueAdapter(),
      expected: null,
      expectedOperations: 2,
    },
    {
      name: "returns null for a malformed ticket ID",
      setup: () => createTechnicianQueueAdapter({ categoryIds: [categoryId], data: [eligibleRow] }),
      ticketId: "not-a-ticket",
      expected: null,
      expectedOperations: 0,
    },
    {
      name: "returns null for a missing ticket ID",
      setup: () => createTechnicianQueueAdapter({ categoryIds: [categoryId], data: [eligibleRow] }),
      ticketId: "",
      expected: null,
      expectedOperations: 0,
    },
    {
      name: "returns null for a malformed technician identity",
      setup: () => createTechnicianQueueAdapter({ categoryIds: [categoryId], data: [eligibleRow] }),
      viewerContext: { role: "technician", userId: "not-a-technician" },
      expected: null,
      expectedOperations: 0,
    },
    {
      name: "returns null for a missing technician identity",
      setup: () => createTechnicianQueueAdapter({ categoryIds: [categoryId], data: [eligibleRow] }),
      viewerContext: { role: "technician" },
      expected: null,
      expectedOperations: 0,
    },
    {
      name: "returns null for a non-technician viewer",
      setup: () => createTechnicianQueueAdapter({ categoryIds: [categoryId], data: [eligibleRow] }),
      viewerContext: { role: "admin", userId: technicianId },
      expected: null,
      expectedOperations: 0,
    },
    {
      name: "returns null when subscriptions cannot be read",
      setup: () => createTechnicianQueueAdapter({ categoryError: { message: "read failed" } }),
      expected: null,
      expectedOperations: 2,
    },
    {
      name: "returns null when the ticket cannot be read",
      setup: () =>
        createTechnicianQueueAdapter({
          categoryIds: [categoryId],
          data: [eligibleRow],
          error: { message: "read failed" },
        }),
      expected: null,
      expectedOperations: 9,
    },
  ];

  const originalConsoleError = console.error;
  console.error = () => undefined;

  try {
    for (const {
      name,
      setup,
      ticketId: caseTicketId,
      viewerContext,
      expected,
      expectedOperations,
      expectedFilters,
    } of cases) {
      const { adapter, operations } = setup();
      const result = await getEligibleTechnicianQueueTicket(adapter, caseTicketId ?? ticketId, {
        viewerContext: viewerContext ?? technicianViewer,
      });

      assert.deepEqual(result, expected, name);
      assert.equal(operations.length, expectedOperations, name);
      if (expectedFilters) {
        assert.deepEqual(
          operations
            .slice(2)
            .filter(({ method }) => method === "eq" || method === "in")
            .map(({ args }) => args),
          expectedFilters,
          name,
        );
      }
    }
  } finally {
    console.error = originalConsoleError;
  }
});

test("getAssignableTechnicians returns active technicians with their responsible categories", async () => {
  const technicianId = "00000000-0000-4000-8000-000000000001";
  const { adapter, operations } = createAssignableTechniciansAdapter({
    profiles: [
      { id: technicianId, display_name: "技師 A" },
      { id: "00000000-0000-4000-8000-000000000002", display_name: null },
    ],
    categories: [
      {
        technician_id: technicianId,
        category: { id: "category-1", name: "水電" },
      },
      {
        technician_id: technicianId,
        category: { id: "category-2", name: "冷氣" },
      },
      { technician_id: "00000000-0000-4000-8000-000000000002", category: null },
    ],
  });

  const result = await getAssignableTechnicians(adapter);

  assert.deepEqual(
    operations.filter(({ method }) => method === "eq").map(({ args }) => args),
    [
      ["user_role", "technician"],
      ["is_active", true],
    ],
  );
  assert.deepEqual(result, {
    success: true,
    technicians: [
      {
        id: technicianId,
        displayName: "技師 A",
        categories: [
          { id: "category-1", name: "水電" },
          { id: "category-2", name: "冷氣" },
        ],
      },
      {
        id: "00000000-0000-4000-8000-000000000002",
        displayName: "技師 (00000000)",
        categories: [],
      },
    ],
  });
});

test("getAssignableTechnicians fails closed when either read fails", async () => {
  const categoryFailure = createAssignableTechniciansAdapter({
    profiles: [{ id: "technician-1", display_name: "技師" }],
    categoryError: { message: "category read failed" },
  });
  const profileFailure = createAssignableTechniciansAdapter({
    profileError: { message: "profile read failed" },
  });

  assert.deepEqual(await getAssignableTechnicians(categoryFailure.adapter), {
    success: false,
    error: "無法取得技師列表",
    technicians: [],
  });
  assert.deepEqual(await getAssignableTechnicians(profileFailure.adapter), {
    success: false,
    error: "無法取得技師列表",
    technicians: [],
  });
});

test("getTechnicianQueueTickets fails closed when category subscription cannot be read", async () => {
  const { adapter, operations } = createTechnicianQueueAdapter({ categoryError: { message: "read failed" } });

  const result = await getTechnicianQueueTickets(adapter, {
    viewerContext: { role: "technician", userId: "00000000-0000-4000-8000-000000000001" },
  });

  assert.deepEqual(result, { tickets: [], totalCount: 0, subscribedCategoryIds: [] });
  assert.equal(operations.length, 2);
});

test("getTechnicianQueueTickets fails closed when the ticket read fails", async () => {
  const originalConsoleError = console.error;
  console.error = () => undefined;
  const categoryId = "00000000-0000-4000-8000-000000000002";
  const { adapter, operations } = createTechnicianQueueAdapter({
    categoryIds: [categoryId],
    error: { message: "ticket read failed" },
  });

  try {
    const result = await getTechnicianQueueTickets(adapter, {
      viewerContext: { role: "technician", userId: "00000000-0000-4000-8000-000000000001" },
    });

    assert.deepEqual(result, { tickets: [], totalCount: 0, subscribedCategoryIds: [categoryId] });
    assert.equal(operations.length, 7);
  } finally {
    console.error = originalConsoleError;
  }
});

test("getTechnicianQueueTickets fails closed for malformed or missing identity", async () => {
  const { adapter, operations } = createTechnicianQueueAdapter({
    categoryIds: ["00000000-0000-4000-8000-000000000002"],
  });

  const malformedResult = await getTechnicianQueueTickets(adapter, {
    viewerContext: { role: "technician", userId: "not-a-technician" },
  });
  const missingResult = await getTechnicianQueueTickets(adapter, {
    viewerContext: { role: "technician" },
  });

  assert.deepEqual(malformedResult, { tickets: [], totalCount: 0, subscribedCategoryIds: [] });
  assert.deepEqual(missingResult, { tickets: [], totalCount: 0, subscribedCategoryIds: [] });
  assert.equal(operations.length, 0);
});

test("getRepairRecords limits technicians to their assigned tickets", async () => {
  const rows = [
    {
      id: "own",
      status: "closed",
      assigned_to: "00000000-0000-4000-8000-000000000003",
      description: "own ticket",
      created_at: "2026-01-02T00:00:00.000Z",
      updated_at: "2026-01-02T00:00:00.000Z",
    },
    {
      id: "other",
      status: "closed",
      assigned_to: "00000000-0000-4000-8000-000000000004",
      description: "other ticket",
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    },
  ];
  const { adapter } = createRowAdapter({ rows });

  const result = await getRepairRecords(adapter, {
    page: "1",
    viewer: {
      role: "technician",
      userId: "00000000-0000-4000-8000-000000000003",
      email: null,
    },
  });

  assert.deepEqual(
    result.tickets.map(({ id }) => id),
    ["own"],
  );
  assert.equal(result.totalCount, 1);
});

test("getRepairRecords scopes admin records by the selected technician", async () => {
  const rows = [
    {
      id: "first-technician",
      status: "closed",
      assigned_to: "00000000-0000-4000-8000-000000000003",
      created_at: "2026-01-02T00:00:00.000Z",
      updated_at: "2026-01-02T00:00:00.000Z",
    },
    {
      id: "second-technician",
      status: "closed",
      assigned_to: "00000000-0000-4000-8000-000000000004",
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    },
  ];
  const allAdapter = createRowAdapter({ rows });
  const allRecords = await getRepairRecords(allAdapter.adapter, {
    page: "1",
    viewer: {
      role: "admin",
      userId: "00000000-0000-4000-8000-000000000002",
      email: null,
    },
  });

  assert.deepEqual(
    allRecords.tickets.map(({ id }) => id),
    ["first-technician", "second-technician"],
  );

  const selectedAdapter = createRowAdapter({ rows });
  const selectedRecords = await getRepairRecords(selectedAdapter.adapter, {
    technicianId: "00000000-0000-4000-8000-000000000004",
    page: "1",
    viewer: {
      role: "admin",
      userId: "00000000-0000-4000-8000-000000000002",
      email: null,
    },
  });

  assert.deepEqual(
    selectedRecords.tickets.map(({ id }) => id),
    ["second-technician"],
  );
});

test("getRepairRecords returns only closed tickets by default", async () => {
  const rows = [
    {
      id: "pending",
      status: "pending",
      created_at: "2026-01-05T00:00:00.000Z",
      updated_at: "2026-01-05T00:00:00.000Z",
    },
    {
      id: "in-progress",
      status: "in_progress",
      created_at: "2026-01-04T00:00:00.000Z",
      updated_at: "2026-01-04T00:00:00.000Z",
    },
    {
      id: "completed",
      status: "completed",
      created_at: "2026-01-03T00:00:00.000Z",
      updated_at: "2026-01-03T00:00:00.000Z",
    },
    {
      id: "closed",
      status: "closed",
      created_at: "2026-01-02T00:00:00.000Z",
      updated_at: "2026-01-02T00:00:00.000Z",
    },
    {
      id: "cancelled",
      status: "cancelled",
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    },
  ];
  const { adapter } = createRowAdapter({ rows });

  const result = await getRepairRecords(adapter, {
    page: "1",
    viewer: {
      role: "admin",
      userId: "00000000-0000-4000-8000-000000000002",
      email: null,
    },
  });

  assert.deepEqual(
    result.tickets.map(({ id }) => id),
    ["closed"],
  );
});

test("getRepairRecords sorts by newest first and paginates by page", async () => {
  const rows = Array.from({ length: 12 }, (_, index) => ({
    id: `ticket-${index + 1}`,
    status: "closed",
    created_at: `2026-01-${String(index + 1).padStart(2, "0")}T00:00:00.000Z`,
    updated_at: `2026-01-${String(index + 1).padStart(2, "0")}T00:00:00.000Z`,
  }));
  const { adapter } = createRowAdapter({ rows });

  const result = await getRepairRecords(adapter, {
    page: "2",
    viewer: {
      role: "admin",
      userId: "00000000-0000-4000-8000-000000000002",
      email: null,
    },
  });

  assert.deepEqual(
    result.tickets.map(({ id }) => id),
    ["ticket-2", "ticket-1"],
  );
  assert.equal(result.totalCount, 12);
  assert.equal(result.page, 2);
  assert.equal(result.pageSize, 10);
});

test("getRepairRecords fails closed for a malformed technician filter", async () => {
  const { adapter, lookups } = createRowAdapter({
    rows: [{ id: "ticket", status: "closed" }],
  });

  const result = await getRepairRecords(adapter, {
    technicianId: "not-a-technician",
    page: "1",
    viewer: {
      role: "admin",
      userId: "00000000-0000-4000-8000-000000000002",
      email: null,
    },
  });

  assert.deepEqual(result.tickets, []);
  assert.equal(result.totalCount, 0);
  assert.equal(lookups(), 0);
});

test("getRepairRecords fails closed when the read fails", async () => {
  const originalConsoleError = console.error;
  console.error = () => undefined;
  const { adapter } = createRowAdapter({
    rows: [{ id: "ticket", status: "closed" }],
    error: { message: "read failed" },
  });

  try {
    const result = await getRepairRecords(adapter, {
      page: "1",
      viewer: {
        role: "admin",
        userId: "00000000-0000-4000-8000-000000000002",
        email: null,
      },
    });

    assert.deepEqual(result.tickets, []);
    assert.equal(result.totalCount, 0);
  } finally {
    console.error = originalConsoleError;
  }
});
