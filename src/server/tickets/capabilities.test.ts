import {
  getProgressNoteCapability,
  getReporterTransitionCapability,
  getTicketDetailCapabilities,
  getTicketTransitionCapability,
} from "./capabilities";
import type { TicketDetail } from "./detail";
import assert from "node:assert/strict";
import test from "node:test";

const statuses = ["pending", "in_progress", "completed", "closed", "cancelled"] as const;

function createDetail(status: (typeof statuses)[number], assignedTo: string): TicketDetail {
  return {
    ticket: {
      id: "ticket-1",
      status,
      categoryId: "category-1",
      category: { id: "category-1", name: "電子設備" },
      buildingId: "building-1",
      building: { id: "building-1", name: "管理大樓", code: "ADMIN" },
      spaceId: null,
      space: null,
      description: "投影機無法啟動",
      equipmentId: null,
      equipmentName: null,
      reporterName: null,
      reporterDepartment: null,
      reporterEmail: null,
      reporterPhone: null,
      assignedTo,
      assignedTechnician: { id: assignedTo, displayName: "技師" },
      technicianName: "技師",
      rating: null,
      ratedAt: null,
      notesCount: 0,
      createdAt: "2026-11-08T00:00:00.000Z",
      updatedAt: "2026-11-08T00:00:00.000Z",
      statusEnteredAt: null,
      slaExtension: null,
    },
    photos: [],
    notes: [],
  };
}

const claimOnlyAdminReason = "僅技師身分可進行接單";
const closureOnlyStatusReason = "僅維修中的單據可進行結案作業";
const noPermissionReason = "無權限為此單據新增進度備註";
const assignedClaimReason = "您已接此單據（維修中）";
const otherTechnicianClaimReason = "此案件已被其他技師接單處理中";

const expected = {
  admin: {
    pending: {
      assign: { enabled: true, disabledReason: null },
      cancel: { enabled: true, disabledReason: null },
      returnToPending: { enabled: false, disabledReason: "僅維修中的單據可退回待處理" },
      claim: { enabled: false, disabledReason: claimOnlyAdminReason },
      closure: { enabled: false, disabledReason: closureOnlyStatusReason },
      progressNote: { enabled: true, disabledReason: null },
    },
    in_progress: {
      assign: { enabled: false, disabledReason: "僅待處理的單據可指派技師" },
      cancel: { enabled: true, disabledReason: null },
      returnToPending: { enabled: true, disabledReason: null },
      claim: { enabled: false, disabledReason: claimOnlyAdminReason },
      closure: { enabled: true, disabledReason: null },
      progressNote: { enabled: true, disabledReason: null },
    },
    completed: {
      assign: { enabled: false, disabledReason: "僅待處理的單據可指派技師" },
      cancel: { enabled: false, disabledReason: "僅待處理或維修中的單據可被取消" },
      returnToPending: { enabled: false, disabledReason: "僅維修中的單據可退回待處理" },
      claim: { enabled: false, disabledReason: claimOnlyAdminReason },
      closure: { enabled: false, disabledReason: closureOnlyStatusReason },
      progressNote: { enabled: true, disabledReason: null },
    },
    closed: {
      assign: { enabled: false, disabledReason: "僅待處理的單據可指派技師" },
      cancel: { enabled: false, disabledReason: "僅待處理或維修中的單據可被取消" },
      returnToPending: { enabled: false, disabledReason: "僅維修中的單據可退回待處理" },
      claim: { enabled: false, disabledReason: claimOnlyAdminReason },
      closure: { enabled: false, disabledReason: closureOnlyStatusReason },
      progressNote: { enabled: true, disabledReason: null },
    },
    cancelled: {
      assign: { enabled: false, disabledReason: "僅待處理的單據可指派技師" },
      cancel: { enabled: false, disabledReason: "僅待處理或維修中的單據可被取消" },
      returnToPending: { enabled: false, disabledReason: "僅維修中的單據可退回待處理" },
      claim: { enabled: false, disabledReason: claimOnlyAdminReason },
      closure: { enabled: false, disabledReason: closureOnlyStatusReason },
      progressNote: { enabled: true, disabledReason: null },
    },
  },
  assignedTechnician: {
    pending: {
      assign: { enabled: false, disabledReason: "僅待處理的單據可指派技師" },
      cancel: { enabled: false, disabledReason: "僅待處理或維修中的單據可被取消" },
      returnToPending: { enabled: false, disabledReason: "僅維修中的單據可退回待處理" },
      claim: { enabled: true, disabledReason: null },
      closure: { enabled: false, disabledReason: closureOnlyStatusReason },
      progressNote: { enabled: true, disabledReason: null },
    },
    in_progress: {
      assign: { enabled: false, disabledReason: "僅待處理的單據可指派技師" },
      cancel: { enabled: false, disabledReason: "僅待處理或維修中的單據可被取消" },
      returnToPending: { enabled: false, disabledReason: "僅維修中的單據可退回待處理" },
      claim: { enabled: false, disabledReason: assignedClaimReason },
      closure: { enabled: true, disabledReason: null },
      progressNote: { enabled: true, disabledReason: null },
    },
    completed: {
      assign: { enabled: false, disabledReason: "僅待處理的單據可指派技師" },
      cancel: { enabled: false, disabledReason: "僅待處理或維修中的單據可被取消" },
      returnToPending: { enabled: false, disabledReason: "僅維修中的單據可退回待處理" },
      claim: { enabled: false, disabledReason: "此案件維修已完工" },
      closure: { enabled: false, disabledReason: closureOnlyStatusReason },
      progressNote: { enabled: true, disabledReason: null },
    },
    closed: {
      assign: { enabled: false, disabledReason: "僅待處理的單據可指派技師" },
      cancel: { enabled: false, disabledReason: "僅待處理或維修中的單據可被取消" },
      returnToPending: { enabled: false, disabledReason: "僅維修中的單據可退回待處理" },
      claim: { enabled: false, disabledReason: "此案件已結案" },
      closure: { enabled: false, disabledReason: closureOnlyStatusReason },
      progressNote: { enabled: true, disabledReason: null },
    },
    cancelled: {
      assign: { enabled: false, disabledReason: "僅待處理的單據可指派技師" },
      cancel: { enabled: false, disabledReason: "僅待處理或維修中的單據可被取消" },
      returnToPending: { enabled: false, disabledReason: "僅維修中的單據可退回待處理" },
      claim: { enabled: false, disabledReason: "此案件已取消" },
      closure: { enabled: false, disabledReason: closureOnlyStatusReason },
      progressNote: { enabled: true, disabledReason: null },
    },
  },
  unassignedTechnician: {
    pending: {
      assign: { enabled: false, disabledReason: "僅待處理的單據可指派技師" },
      cancel: { enabled: false, disabledReason: "僅待處理或維修中的單據可被取消" },
      returnToPending: { enabled: false, disabledReason: "僅維修中的單據可退回待處理" },
      claim: { enabled: true, disabledReason: null },
      closure: { enabled: false, disabledReason: closureOnlyStatusReason },
      progressNote: { enabled: false, disabledReason: noPermissionReason },
    },
    in_progress: {
      assign: { enabled: false, disabledReason: "僅待處理的單據可指派技師" },
      cancel: { enabled: false, disabledReason: "僅待處理或維修中的單據可被取消" },
      returnToPending: { enabled: false, disabledReason: "僅維修中的單據可退回待處理" },
      claim: { enabled: false, disabledReason: otherTechnicianClaimReason },
      closure: { enabled: false, disabledReason: "僅指派技師或管理者可進行結案" },
      progressNote: { enabled: false, disabledReason: noPermissionReason },
    },
    completed: {
      assign: { enabled: false, disabledReason: "僅待處理的單據可指派技師" },
      cancel: { enabled: false, disabledReason: "僅待處理或維修中的單據可被取消" },
      returnToPending: { enabled: false, disabledReason: "僅維修中的單據可退回待處理" },
      claim: { enabled: false, disabledReason: "此案件維修已完工" },
      closure: { enabled: false, disabledReason: closureOnlyStatusReason },
      progressNote: { enabled: false, disabledReason: noPermissionReason },
    },
    closed: {
      assign: { enabled: false, disabledReason: "僅待處理的單據可指派技師" },
      cancel: { enabled: false, disabledReason: "僅待處理或維修中的單據可被取消" },
      returnToPending: { enabled: false, disabledReason: "僅維修中的單據可退回待處理" },
      claim: { enabled: false, disabledReason: "此案件已結案" },
      closure: { enabled: false, disabledReason: closureOnlyStatusReason },
      progressNote: { enabled: false, disabledReason: noPermissionReason },
    },
    cancelled: {
      assign: { enabled: false, disabledReason: "僅待處理的單據可指派技師" },
      cancel: { enabled: false, disabledReason: "僅待處理或維修中的單據可被取消" },
      returnToPending: { enabled: false, disabledReason: "僅維修中的單據可退回待處理" },
      claim: { enabled: false, disabledReason: "此案件已取消" },
      closure: { enabled: false, disabledReason: closureOnlyStatusReason },
      progressNote: { enabled: false, disabledReason: noPermissionReason },
    },
  },
} as const;

const transitionViewers = [
  { viewer: { role: "admin" as const, userId: "admin-1" }, detailKey: "admin" as const },
  {
    viewer: { role: "technician" as const, userId: "technician-1" },
    detailKey: "assignedTechnician" as const,
  },
  {
    viewer: { role: "technician" as const, userId: "technician-2" },
    detailKey: "unassignedTechnician" as const,
  },
  { viewer: { role: null, userId: "user-1" }, detailKey: null },
  { viewer: { role: null, userId: null }, detailKey: null },
];

test("Capabilities derive from role, assignment, and every Ticket status", () => {
  const viewers = {
    admin: { role: "admin" as const, userId: "admin-1" },
    assignedTechnician: { role: "technician" as const, userId: "technician-1" },
    unassignedTechnician: { role: "technician" as const, userId: "technician-2" },
  };

  for (const status of statuses) {
    const detail = createDetail(status, "technician-1");
    assert.deepEqual(getTicketDetailCapabilities(detail, viewers.admin), expected.admin[status]);
    assert.deepEqual(
      getTicketDetailCapabilities(detail, viewers.assignedTechnician),
      expected.assignedTechnician[status],
    );
    assert.deepEqual(
      getTicketDetailCapabilities(detail, viewers.unassignedTechnician),
      expected.unassignedTechnician[status],
    );
  }
});

test("Claim capability shares Ticket Detail policy and preserves transition errors", () => {
  for (const status of statuses) {
    const detail = createDetail(status, "technician-1");

    for (const { viewer, detailKey } of transitionViewers) {
      const decision = getTicketTransitionCapability(detail.ticket, viewer, "claim");
      let expectedError: string | null = "僅技師身分可進行接單";
      let expectedCode: "UNAUTHORIZED" | "INVALID_PREVIOUS_STATUS" | null = "UNAUTHORIZED";
      if (viewer.role === "technician") {
        expectedError = status === "pending" ? null : "此案件已被接單或不再處於待處理狀態";
        expectedCode = status === "pending" ? null : "INVALID_PREVIOUS_STATUS";
      }

      if (detailKey) {
        assert.deepEqual(
          { enabled: decision.enabled, disabledReason: decision.disabledReason },
          expected[detailKey][status].claim,
        );
      }
      assert.equal(decision.transitionError, expectedError);
      assert.equal(decision.errorCode, expectedCode);
    }
  }
});

test("Admin transition capabilities share Ticket Detail policy and preserve transition errors", () => {
  const transitions = [
    {
      action: "assign" as const,
      allowedStatuses: ["pending"],
      unauthorized: "僅管理者可執行指派技師",
      invalidStatus: "該單據已被接單或不再處於待處理狀態",
    },
    {
      action: "cancel" as const,
      allowedStatuses: ["pending", "in_progress"],
      unauthorized: "僅管理者可取消報修單據",
      invalidStatus: "僅待處理或維修中的單據可被取消",
    },
    {
      action: "returnToPending" as const,
      allowedStatuses: ["in_progress"],
      unauthorized: "僅管理者可執行退回待處理",
      invalidStatus: "僅維修中的單據可退回待處理",
    },
  ];
  for (const { action, allowedStatuses, unauthorized, invalidStatus } of transitions) {
    for (const status of statuses) {
      const detail = createDetail(status, "technician-1");

      for (const { viewer, detailKey } of transitionViewers) {
        const decision = getTicketTransitionCapability(detail.ticket, viewer, action);
        let expectedError: string | null = unauthorized;
        let expectedCode: "UNAUTHORIZED" | "INVALID_PREVIOUS_STATUS" | null = "UNAUTHORIZED";
        if (viewer.role === "admin") {
          expectedError = allowedStatuses.includes(status) ? null : invalidStatus;
          expectedCode = allowedStatuses.includes(status) ? null : "INVALID_PREVIOUS_STATUS";
        }

        if (detailKey) {
          assert.deepEqual(
            { enabled: decision.enabled, disabledReason: decision.disabledReason },
            expected[detailKey][status][action],
          );
        }
        assert.equal(decision.transitionError, expectedError);
        assert.equal(decision.errorCode, expectedCode);
      }
    }
  }
});

test("Completion capability shares Ticket Detail policy and preserves error precedence", () => {
  for (const status of statuses) {
    const detail = createDetail(status, "technician-1");

    for (const { viewer, detailKey } of transitionViewers) {
      const decision = getTicketTransitionCapability(detail.ticket, viewer, "closure");
      let expectedError: string | null = "僅指派技師或管理者可進行結案";
      let expectedCode: "UNAUTHORIZED" | "INVALID_PREVIOUS_STATUS" | null = "UNAUTHORIZED";
      if (viewer.role) {
        if (status !== "in_progress") {
          expectedError = closureOnlyStatusReason;
          expectedCode = "INVALID_PREVIOUS_STATUS";
        } else if (viewer.role === "admin" || viewer.userId === "technician-1") {
          expectedError = null;
          expectedCode = null;
        } else {
          expectedError = "僅負責該單據的技師或管理者可進行結案";
        }
      }

      if (detailKey) {
        assert.deepEqual(
          { enabled: decision.enabled, disabledReason: decision.disabledReason },
          expected[detailKey][status].closure,
        );
      } else {
        assert.deepEqual(
          { enabled: decision.enabled, disabledReason: decision.disabledReason },
          { enabled: false, disabledReason: "僅指派技師或管理者可進行結案" },
        );
      }
      assert.equal(decision.transitionError, expectedError);
      assert.equal(decision.errorCode, expectedCode);
    }
  }
});

test("Reporter transition capabilities cover every actor and Ticket status", () => {
  const transitions = [
    {
      transition: "confirmFix" as const,
      disabledReason: "僅已完工的報修單可進行確認結案",
    },
    {
      transition: "reopen" as const,
      disabledReason: "僅已完工的報修單可重新開啟工單",
    },
  ];
  const actors = [
    { role: "reporter" as const, emailMatches: true },
    { role: "reporter" as const, emailMatches: false },
    { role: "admin" as const, userId: "admin-1" },
    { role: "technician" as const, userId: "technician-1" },
  ];

  for (const { transition, disabledReason } of transitions) {
    for (const status of statuses) {
      for (const actor of actors) {
        const isCompleted = status === "completed";
        const wrongEmail = actor.role === "reporter" && !actor.emailMatches;
        const expected =
          wrongEmail && isCompleted
            ? {
                enabled: false,
                disabledReason: "電子郵件不符，無法操作此報修單",
                transitionError: "電子郵件不符，無法操作此報修單",
                errorCode: "UNAUTHORIZED",
                identityRequired: false,
              }
            : {
                enabled: isCompleted,
                disabledReason: isCompleted ? null : disabledReason,
                transitionError: isCompleted ? null : disabledReason,
                errorCode: isCompleted ? null : "INVALID_PREVIOUS_STATUS",
                identityRequired: false,
              };

        assert.deepEqual(getReporterTransitionCapability({ status }, actor, transition), expected);
      }
    }
  }
});

test("Reporter transitions require unverified email identity only for an eligible Ticket", () => {
  const disabledReasons = [
    ["confirmFix", "僅已完工的報修單可進行確認結案"],
    ["reopen", "僅已完工的報修單可重新開啟工單"],
  ] as const;

  for (const [transition, disabledReason] of disabledReasons) {
    for (const status of statuses) {
      assert.deepEqual(
        getReporterTransitionCapability({ status }, { role: "reporter", emailMatches: null }, transition),
        {
          enabled: false,
          disabledReason: status === "completed" ? "請輸入報修時使用的電子郵件" : disabledReason,
          transitionError: status === "completed" ? "電子郵件不符，無法操作此報修單" : disabledReason,
          errorCode: status === "completed" ? "UNAUTHORIZED" : "INVALID_PREVIOUS_STATUS",
          identityRequired: status === "completed",
        },
      );
    }
  }
});

test("Progress Note policy matches the Ticket Detail capability", () => {
  const viewers = [
    { role: "admin" as const, userId: "admin-1" },
    { role: "technician" as const, userId: "technician-1" },
    { role: "technician" as const, userId: "technician-2" },
  ];

  for (const status of statuses) {
    for (const viewer of viewers) {
      const facts = { status, assignedTo: "technician-1" };

      assert.deepEqual(
        getProgressNoteCapability(facts, viewer),
        getTicketDetailCapabilities(createDetail(status, "technician-1"), viewer).progressNote,
      );
    }
  }
});
