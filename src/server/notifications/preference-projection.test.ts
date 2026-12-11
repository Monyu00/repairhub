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

// 對拍契約案例（TS 側）：與 SQL 側 notification_preference_enabled 的行為必須一致；
// SQL 對應案例由 #296 補入 supabase/tests/ 的 preference smoke，屆時兩邊互相註明對方路徑。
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
  assert.deepEqual(newTicketOff.allTicketStatus, disabled);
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
