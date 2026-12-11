import {
  mergeNotificationPreferences,
  NOTIFICATION_PREFERENCE_CATALOG,
  notificationPreferencesSchema,
  resolveNotificationPreferences,
  visibleNotificationPreferenceKeys,
} from "./preference-projection";
import assert from "node:assert/strict";
import test from "node:test";

test("notificationPreferences 需要 channel boolean", () => {
  assert.equal(
    notificationPreferencesSchema.safeParse({
      items: { ownTicketStatus: { inApp: true, email: false, discord: true } },
    }).success,
    true,
  );
  assert.equal(
    notificationPreferencesSchema.safeParse({
      items: { ownTicketStatus: { inApp: "false", email: false, discord: true } },
    }).success,
    false,
  );
});

test("resolveNotificationPreferences 用角色巢狀資料並保留舊 flat fallback", () => {
  const disabled = { inApp: false, email: false, discord: false };
  assert.deepEqual(resolveNotificationPreferences(null, null), {
    assignedTicketStatus: { inApp: true, email: true, discord: true },
    allTicketStatus: { inApp: true, email: true, discord: true },
    overdue: { inApp: true, email: true, discord: true },
    ownTicketStatus: { inApp: true, email: true, discord: true },
    slaExtended: { inApp: true, email: true, discord: true },
    subscribedNewTicket: { inApp: true, email: true, discord: true },
  });
  assert.deepEqual(
    resolveNotificationPreferences("reporter", {
      reporter: { own_ticket_status: { in_app: false, email: true, discord: false } },
    }),
    {
      assignedTicketStatus: { inApp: false, email: false, discord: false },
      allTicketStatus: { inApp: false, email: false, discord: false },
      overdue: { inApp: false, email: false, discord: false },
      ownTicketStatus: { inApp: false, email: true, discord: false },
      slaExtended: { inApp: false, email: false, discord: false },
      subscribedNewTicket: { inApp: false, email: false, discord: false },
    },
  );
  assert.deepEqual(
    resolveNotificationPreferences("technician", {
      reporter: { own_ticket_status: { in_app: false, email: true, discord: false } },
      technician: {
        assigned_ticket_status: { in_app: true, email: false, discord: true },
        subscribed_new_ticket: { in_app: true, email: true, discord: false },
      },
    }),
    {
      assignedTicketStatus: { inApp: true, email: false, discord: true },
      allTicketStatus: { inApp: false, email: false, discord: false },
      overdue: { inApp: false, email: false, discord: false },
      ownTicketStatus: { inApp: false, email: true, discord: false },
      slaExtended: { inApp: false, email: false, discord: false },
      subscribedNewTicket: { inApp: true, email: true, discord: false },
    },
  );
  assert.deepEqual(resolveNotificationPreferences("admin", { ticket_status: false, new_ticket: true }), {
    assignedTicketStatus: disabled,
    allTicketStatus: disabled,
    overdue: disabled,
    ownTicketStatus: disabled,
    slaExtended: disabled,
    subscribedNewTicket: { inApp: true, email: true, discord: true },
  });
});

test("mergeNotificationPreferences 只更新目前角色並保留其他角色", () => {
  const existing = {
    admin: { overdue: { in_app: false, email: false, discord: false } },
    ticket_status: false,
  };
  const merged = mergeNotificationPreferences(existing, "technician", {
    ownTicketStatus: { inApp: false, email: true, discord: true },
  });

  assert.deepEqual(merged, {
    admin: { overdue: { in_app: false, email: false, discord: false } },
    reporter: { own_ticket_status: { in_app: false, email: true, discord: true } },
    ticket_status: false,
  });
});

test("resolveNotificationPreferences 已存在角色資料時缺 key 視為關閉", () => {
  assert.deepEqual(
    resolveNotificationPreferences("admin", {
      ticket_status: true,
      new_ticket: true,
      admin: { overdue: { in_app: false, email: false, discord: false } },
    }),
    {
      assignedTicketStatus: { inApp: false, email: false, discord: false },
      allTicketStatus: { inApp: false, email: false, discord: false },
      overdue: { inApp: false, email: false, discord: false },
      ownTicketStatus: { inApp: true, email: true, discord: true },
      slaExtended: { inApp: false, email: false, discord: false },
      subscribedNewTicket: { inApp: false, email: false, discord: false },
    },
  );
});

test("Admin 的所有報修狀態與逾期通知可獨立關閉", () => {
  const enabled = { inApp: true, email: true, discord: true };
  const disabled = { inApp: false, email: false, discord: false };
  const existing = {
    ticket_status: true,
    new_ticket: true,
    reporter: { own_ticket_status: { in_app: true, email: true, discord: true } },
    admin: { sla_extended: { in_app: true, email: true, discord: true } },
  };

  const reopened = resolveNotificationPreferences("admin", existing);
  assert.deepEqual(reopened.allTicketStatus, disabled);
  assert.deepEqual(reopened.overdue, disabled);
  assert.deepEqual(reopened.slaExtended, enabled);
  assert.deepEqual(reopened.ownTicketStatus, enabled);

  const saved = mergeNotificationPreferences(existing, "admin", {
    ownTicketStatus: enabled,
    allTicketStatus: disabled,
    overdue: disabled,
    slaExtended: enabled,
  });

  assert.deepEqual(saved.admin, {
    all_ticket_status: { in_app: false, email: false, discord: false },
    overdue: { in_app: false, email: false, discord: false },
    sla_extended: { in_app: true, email: true, discord: true },
  });
  assert.deepEqual(resolveNotificationPreferences("admin", saved), {
    assignedTicketStatus: { inApp: false, email: false, discord: false },
    allTicketStatus: disabled,
    overdue: disabled,
    ownTicketStatus: enabled,
    slaExtended: enabled,
    subscribedNewTicket: { inApp: false, email: false, discord: false },
  });
});

test("visibleNotificationPreferenceKeys 依角色決定要顯示的項目", () => {
  assert.deepEqual(visibleNotificationPreferenceKeys("technician"), [
    "ownTicketStatus",
    "assignedTicketStatus",
    "subscribedNewTicket",
  ]);
  assert.deepEqual(visibleNotificationPreferenceKeys("admin"), [
    "ownTicketStatus",
    "allTicketStatus",
    "overdue",
    "slaExtended",
  ]);
  assert.deepEqual(visibleNotificationPreferenceKeys(null), ["ownTicketStatus"]);
  assert.deepEqual(visibleNotificationPreferenceKeys("reporter"), ["ownTicketStatus"]);
});

// 對拍契約案例（TS 側）：與 SQL 側 notification_preference_enabled(TEXT, TEXT, TEXT, TEXT) 的行為必須一致；
// SQL 對應案例：supabase/tests/notification_preference_smoke.sql，兩邊互相註明對方路徑。
// 契約只涵蓋 notify_ticket_preference_item() 產出的 production (role, item) 組合；
// 此模組對非 production 組合（例如 technician × all_ticket_status）的 fallback 不屬於契約範圍。
// 已知分歧邊界：stored 資料畸形（nested group 非 object、channel 值非 boolean）時 TS 與 SQL 可能分歧，
// 該情況刻意不納入契約範圍。
test("契約：legacy flat-key fallback 依項目對映 ticket_status / new_ticket", () => {
  const disabled = { inApp: false, email: false, discord: false };
  const ticketOnly = { inApp: true, email: true, discord: true };

  const ticketStatusOff = resolveNotificationPreferences("technician", { ticket_status: false, new_ticket: true });
  assert.deepEqual(ticketStatusOff.ownTicketStatus, disabled);
  assert.deepEqual(ticketStatusOff.assignedTicketStatus, disabled);
  assert.deepEqual(ticketStatusOff.subscribedNewTicket, ticketOnly);
  assert.deepEqual(ticketStatusOff.allTicketStatus, disabled);
  assert.deepEqual(ticketStatusOff.overdue, disabled);
  assert.deepEqual(ticketStatusOff.slaExtended, disabled);

  const newTicketOff = resolveNotificationPreferences("technician", { ticket_status: true, new_ticket: false });
  assert.deepEqual(newTicketOff.ownTicketStatus, ticketOnly);
  assert.deepEqual(newTicketOff.assignedTicketStatus, ticketOnly);
  assert.deepEqual(newTicketOff.subscribedNewTicket, disabled);
  assert.deepEqual(newTicketOff.overdue, ticketOnly);
  assert.deepEqual(newTicketOff.slaExtended, ticketOnly);
});

test("契約：ownTicketStatus 的 merge 一律寫入 reporter group，即使角色是 admin / technician", () => {
  for (const role of ["technician", "admin"] as const) {
    const merged = mergeNotificationPreferences({}, role, {
      ownTicketStatus: { inApp: false, email: true, discord: false },
    });
    assert.deepEqual(merged, {
      reporter: { own_ticket_status: { in_app: false, email: true, discord: false } },
    });
  }
});

test("契約：merge 只寫入目前角色可見的項目，其餘項目被忽略", () => {
  const items = {
    ownTicketStatus: { inApp: false, email: false, discord: false },
    assignedTicketStatus: { inApp: false, email: false, discord: false },
    subscribedNewTicket: { inApp: false, email: false, discord: false },
    allTicketStatus: { inApp: false, email: false, discord: false },
    overdue: { inApp: false, email: false, discord: false },
    slaExtended: { inApp: false, email: false, discord: false },
  };

  // technician 看不到 allTicketStatus / overdue / slaExtended，這些不可被寫入。
  const asTechnician = mergeNotificationPreferences({}, "technician", items);
  assert.deepEqual(Object.keys(asTechnician).sort(), ["reporter", "technician"]);
  assert.deepEqual(Object.keys(asTechnician.technician as object).sort(), [
    "assigned_ticket_status",
    "subscribed_new_ticket",
  ]);

  // admin 看不到 assignedTicketStatus / subscribedNewTicket，這些不可被寫入。
  const asAdmin = mergeNotificationPreferences({}, "admin", items);
  assert.deepEqual(Object.keys(asAdmin).sort(), ["admin", "reporter"]);
  assert.deepEqual(Object.keys(asAdmin.admin as object).sort(), ["all_ticket_status", "overdue", "sla_extended"]);
});

test("契約：nested key 缺漏時即使 legacy flat key 為 true 仍視為關閉", () => {
  const resolved = resolveNotificationPreferences("technician", {
    ticket_status: true,
    new_ticket: true,
    technician: { assigned_ticket_status: { in_app: true, email: true, discord: true } },
  });
  assert.deepEqual(resolved.subscribedNewTicket, { inApp: false, email: false, discord: false });
  assert.deepEqual(resolved.assignedTicketStatus, { inApp: true, email: true, discord: true });
});

test("契約：nested item 存在但 channel 缺漏時，該 channel 視為關閉", () => {
  const resolved = resolveNotificationPreferences("technician", {
    technician: { assigned_ticket_status: { in_app: true } },
  });
  assert.deepEqual(resolved.assignedTicketStatus, { inApp: true, email: false, discord: false });
});

test("契約：ownTicketStatus 由 reporter group 解析，與當前角色無關", () => {
  // SQL 側一律以 role = 'reporter' 查詢 own_ticket_status（notify_ticket_preference_item）。
  for (const role of ["reporter", "technician", "admin"] as const) {
    const resolved = resolveNotificationPreferences(role, {
      ticket_status: true,
      reporter: { own_ticket_status: { in_app: false, email: true, discord: false } },
    });
    assert.deepEqual(resolved.ownTicketStatus, { inApp: false, email: true, discord: false });
  }

  // 非 reporter group 的 own_ticket_status 不影響 resolve：own item 只讀 reporter group。
  for (const role of ["technician", "admin"] as const) {
    const resolved = resolveNotificationPreferences(role, {
      ticket_status: true,
      [role]: { own_ticket_status: { in_app: false, email: false, discord: false } },
    });
    assert.deepEqual(resolved.ownTicketStatus, { inApp: true, email: true, discord: true });
  }
});

test("契約：admin 的 all_ticket_status 需同時具備 ticket_status 與 new_ticket，overdue / sla_extended 只跟 ticket_status", () => {
  const matrix = [
    { ticket_status: true, new_ticket: true, expected: true },
    { ticket_status: true, new_ticket: false, expected: false },
    { ticket_status: false, new_ticket: true, expected: false },
    { ticket_status: false, new_ticket: false, expected: false },
  ];
  for (const { expected, ...legacy } of matrix) {
    const resolved = resolveNotificationPreferences("admin", legacy);
    assert.deepEqual(resolved.allTicketStatus, {
      inApp: expected,
      email: expected,
      discord: expected,
    });
  }

  const statusOff = resolveNotificationPreferences("admin", { ticket_status: false, new_ticket: true });
  assert.deepEqual(statusOff.overdue, { inApp: false, email: false, discord: false });
  assert.deepEqual(statusOff.slaExtended, { inApp: false, email: false, discord: false });

  const newTicketOff = resolveNotificationPreferences("admin", { ticket_status: true, new_ticket: false });
  assert.deepEqual(newTicketOff.overdue, { inApp: true, email: true, discord: true });
  assert.deepEqual(newTicketOff.slaExtended, { inApp: true, email: true, discord: true });
});

test("契約：technician 的 subscribed_new_ticket 跟 new_ticket、assigned_ticket_status 跟 ticket_status", () => {
  const newTicketOff = resolveNotificationPreferences("technician", { ticket_status: true, new_ticket: false });
  assert.deepEqual(newTicketOff.subscribedNewTicket, { inApp: false, email: false, discord: false });
  assert.deepEqual(newTicketOff.assignedTicketStatus, { inApp: true, email: true, discord: true });

  const statusOff = resolveNotificationPreferences("technician", { ticket_status: false, new_ticket: true });
  assert.deepEqual(statusOff.subscribedNewTicket, { inApp: true, email: true, discord: true });
  assert.deepEqual(statusOff.assignedTicketStatus, { inApp: false, email: false, discord: false });
});

test("契約：偏好為空或缺席時全部 key 啟用（對應 SQL 'unknown account defaults enabled'）", () => {
  // 對應 supabase/tests/notification_preference_smoke.sql 的
  // 'unknown account / reporter own_ticket_status defaults enabled' 案例（無 profile 的帳號維持啟用）。
  const allEnabled = { inApp: true, email: true, discord: true };
  for (const role of ["reporter", "technician", "admin"] as const) {
    for (const value of [{}, null, undefined] as const) {
      const resolved = resolveNotificationPreferences(role, value);
      for (const channels of Object.values(resolved)) {
        assert.deepEqual(channels, allEnabled);
      }
    }
  }
});

test("catalog 是凍結的單一來源，key 與 storageKey 不重複", () => {
  assert.equal(Object.isFrozen(NOTIFICATION_PREFERENCE_CATALOG), true);
  for (const entry of NOTIFICATION_PREFERENCE_CATALOG) {
    assert.equal(Object.isFrozen(entry), true);
    assert.equal(Object.isFrozen(entry.visibleFor), true);
  }

  const keys = NOTIFICATION_PREFERENCE_CATALOG.map((entry) => entry.key);
  const storageKeys = NOTIFICATION_PREFERENCE_CATALOG.map((entry) => entry.storageKey);
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(new Set(storageKeys).size, storageKeys.length);
});
