import {
  avatarInputSchema,
  canDeleteOwnAccount,
  changePasswordFormSchema,
  changePasswordSchema,
  mergeNotificationPreferences,
  notificationPreferencesSchema,
  profileInputSchema,
  resolveNotificationPreferences,
  visibleNotificationPreferenceKeys,
} from "./input";
import assert from "node:assert/strict";
import test from "node:test";

const LONG_50 = "顯".repeat(50);
const LONG_51 = "顯".repeat(51);

test("displayName 空白或只有空白會被擋下", () => {
  for (const displayName of ["", "   "]) {
    const result = profileInputSchema.safeParse({ displayName, department: "", phone: "" });
    assert.equal(result.success, false);
  }
});

test("displayName 超過 50 字元會被擋下，未超過可通過", () => {
  assert.equal(profileInputSchema.safeParse({ displayName: LONG_51, department: "", phone: "" }).success, false);

  const ok = profileInputSchema.safeParse({ displayName: `  ${LONG_50}  `, department: "", phone: "" });
  assert.equal(ok.success, true);
  if (ok.success) {
    assert.equal(ok.data.displayName, LONG_50);
  }
});

test("phone 合法樣式可通過且 trim", () => {
  for (const phone of ["", "0912-345-678", "#1234", "+886-2-1234-5678", "(02) 2345 6789"]) {
    const result = profileInputSchema.safeParse({ displayName: "張小明", department: "", phone });
    assert.equal(result.success, true, phone);
  }

  const trimmed = profileInputSchema.safeParse({ displayName: "張小明", department: "", phone: "  #1234  " });
  assert.equal(trimmed.success, true);
  if (trimmed.success) {
    assert.equal(trimmed.data.phone, "#1234");
  }
});

test("phone 含非白名單字元會被擋下", () => {
  for (const phone of ["0912中文", "0912abc", "0900-0000轉123", "09123456789012345678901234567890x"]) {
    const result = profileInputSchema.safeParse({ displayName: "張小明", department: "", phone });
    assert.equal(result.success, false, phone);
  }
});

test("phone 超過 30 字元會被擋下", () => {
  const result = profileInputSchema.safeParse({ displayName: "張小明", department: "", phone: "0".repeat(31) });
  assert.equal(result.success, false);
  assert.match(String(result.error?.issues[0]?.message), /30/);
});

test("department 上限 100，空白視為空字串", () => {
  const ok = profileInputSchema.safeParse({ displayName: "張小明", department: "總務處 事務組", phone: "" });
  assert.equal(ok.success, true);
  if (ok.success) {
    assert.equal(ok.data.department, "總務處 事務組");
  }

  const tooLong = profileInputSchema.safeParse({ displayName: "張小明", department: "處".repeat(101), phone: "" });
  assert.equal(tooLong.success, false);
  assert.match(String(tooLong.error?.issues[0]?.message), /100/);
});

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

test("changePassword 新密碼少於 8 字元或未填目前密碼會被擋下", () => {
  assert.equal(
    changePasswordSchema.safeParse({ currentPassword: "old-pass-1", newPassword: "1234567" }).success,
    false,
  );
  assert.equal(changePasswordSchema.safeParse({ currentPassword: "", newPassword: "new-pass-123" }).success, false);
  assert.equal(
    changePasswordSchema.safeParse({ currentPassword: "old-pass-1", newPassword: "new-pass-123" }).success,
    true,
  );
});

test("changePasswordFormSchema 兩欄不一致會被擋下", () => {
  const mismatch = changePasswordFormSchema.safeParse({
    currentPassword: "old-pass-1",
    newPassword: "new-pass-123",
    confirmPassword: "new-pass-124",
  });
  assert.equal(mismatch.success, false);
  assert.equal(mismatch.success === false && mismatch.error.issues[0]?.path[0], "confirmPassword");

  const match = changePasswordFormSchema.safeParse({
    currentPassword: "old-pass-1",
    newPassword: "new-pass-123",
    confirmPassword: "new-pass-123",
  });
  assert.equal(match.success, true);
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
});

test("canDeleteOwnAccount 只擋下最後一位系統管理者", () => {
  assert.equal(canDeleteOwnAccount({ role: "admin", activeAdminCount: 1 }), false);
  assert.equal(canDeleteOwnAccount({ role: "admin", activeAdminCount: 2 }), true);
  assert.equal(canDeleteOwnAccount({ role: "technician", activeAdminCount: 1 }), true);
  assert.equal(canDeleteOwnAccount({ role: null, activeAdminCount: 0 }), true);
});

test("avatarInputSchema accepts keep, remove or one data URL", () => {
  const keep = avatarInputSchema.safeParse({});
  assert.equal(keep.success, true);
  if (keep.success) {
    assert.deepEqual(keep.data, { remove: false });
  }

  assert.equal(avatarInputSchema.safeParse({ remove: true }).success, true);
  assert.equal(avatarInputSchema.safeParse({ imageDataUrl: "data:image/webp;base64,aGk=" }).success, true);

  assert.equal(
    avatarInputSchema.safeParse({ remove: true, imageDataUrl: "data:image/webp;base64,aGk=" }).success,
    false,
  );
});
