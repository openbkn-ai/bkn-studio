/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createRef } from "react";

import type {
  RowFilterExplain,
  RowFilterSnapshot,
} from "@/modules/knowledge-network/types/row-filter-authorization";

const mocks = vi.hoisted(() => ({
  explain: vi.fn(),
  getSnapshot: vi.fn(),
  patch: vi.fn(),
}));

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({
    t: (key: string, values?: { name?: string; conditions?: string }) => {
      if (key === "knowledgeNetwork.rowFilterSourceCurrentUser") return `User: ${values?.name}`;
      if (key === "knowledgeNetwork.rowFilterDraftSummary")
        return `${values?.name}: ${values?.conditions}`;
      return key;
    },
  }),
}));

vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({
    message: { error: vi.fn(), warning: vi.fn() },
    modal: { confirm: vi.fn() },
  }),
}));

vi.mock("@/modules/system-admin", () => ({
  GrantableRolePicker: () => <div data-testid="role-picker" />,
  GrantableUserPicker: ({
    onChange,
    onUsersChange,
    resourceId,
    resourceType,
  }: {
    onChange: (id: string) => void;
    onUsersChange?: (users: Array<{ id: string; name: string }>) => void;
    resourceId: string;
    resourceType: string;
  }) => (
    <div data-resource-id={resourceId} data-resource-type={resourceType} data-testid="user-picker">
      <button
        onClick={() => {
          onUsersChange?.([{ id: "user-a", name: "Selected user A" }]);
          onChange("user-a");
        }}
        type="button"
      >
        select-user-a
      </button>
      <button
        onClick={() => {
          onUsersChange?.([{ id: "user-b", name: "Selected user B" }]);
          onChange("user-b");
        }}
        type="button"
      >
        select-user-b
      </button>
    </div>
  ),
}));

vi.mock("@/modules/knowledge-network/services/row-filter-authorization.service", () => ({
  explainRowFilter: mocks.explain,
  getRowFilterSnapshot: mocks.getSnapshot,
  patchRowFilterPolicy: mocks.patch,
}));

import { RowFilterAuthorizationPanel } from "./RowFilterAuthorizationPanel";
import {
  parseRowFilterValues,
  rowFilterFieldBusinessLabel,
  rowFilterFieldOptionLabel,
} from "./row-filter.utils";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, reject, resolve };
}

function snapshot(subjectId: string): RowFilterSnapshot {
  return {
    availableFields: [{ name: "region", type: "string" }],
    objectTypeRef: "network-1/object-1",
    policy: {
      conditions: [{ operator: "in", propertyName: "region", values: ["east"] }],
      relation: "and",
    },
    revision: `${subjectId}-revision`,
    subject: { id: subjectId, type: "user" },
  };
}

function emptySnapshot(subjectId: string): RowFilterSnapshot {
  return {
    availableFields: [{ name: "region", type: "string" }],
    objectTypeRef: "network-1/object-1",
    policy: null,
    revision: null,
    subject: { id: subjectId, type: "user" },
  };
}

function explain(value: RowFilterSnapshot): RowFilterExplain {
  return {
    directPolicy: value.policy ?? undefined,
    effectiveRowFilterDigest: `${value.subject.id}-digest`,
    rolePolicies: [],
    rolePolicyOnly: false,
    snapshot: value,
  };
}

function renderPanel(
  access: Partial<{
    allowRoleSubjects: boolean;
    allowUserSubjects: boolean;
    canWriteRole: boolean;
    canWriteUser: boolean;
    embedded: boolean;
    resultOnly: boolean;
    initialSubjectId: string;
  }> = {},
) {
  return render(
    <RowFilterAuthorizationPanel
      allowRoleSubjects={access.allowRoleSubjects ?? true}
      allowUserSubjects={access.allowUserSubjects ?? true}
      canWriteRole={access.canWriteRole ?? true}
      canWriteUser={access.canWriteUser ?? true}
      discardNonce={0}
      embedded={access.embedded}
      resultOnly={access.resultOnly}
      emptyState={<span>No configured rules</span>}
      initialSubjectId={access.initialSubjectId}
      objectTypeRef="network-1/object-1"
      onBeforeSubjectChange={(next) => next()}
      onDirtyChange={vi.fn()}
      roles={[]}
      users={[]}
    />,
  );
}

describe("RowFilterAuthorizationPanel", () => {
  beforeEach(() => vi.clearAllMocks());

  it("reads only the saved fixed conditions for the configuration summary", async () => {
    mocks.getSnapshot.mockResolvedValue(snapshot("user-a"));
    renderPanel({ embedded: true, resultOnly: true, initialSubjectId: "user-a" });
    expect(await screen.findByText("region = east")).toBeVisible();
    expect(screen.queryByText("No configured rules")).toBeNull();
    expect(mocks.explain).not.toHaveBeenCalled();
  });

  it("shows the empty configuration only after loading the saved conditions", async () => {
    mocks.getSnapshot.mockResolvedValue(emptySnapshot("user-a"));
    renderPanel({ embedded: true, resultOnly: true, initialSubjectId: "user-a" });
    expect(await screen.findByText("No configured rules")).toBeVisible();
    expect(mocks.explain).not.toHaveBeenCalled();
  });

  it("hides the fixed rule effect in embedded mode when no rule applies", async () => {
    const value = emptySnapshot("user-a");
    mocks.getSnapshot.mockResolvedValue(value);
    mocks.explain.mockResolvedValue(explain({ ...value, availableFields: [] }));

    renderPanel({ embedded: true, initialSubjectId: "user-a" });

    await screen.findByRole("button", { name: /rowFilterAddCondition/ });
    expect(mocks.getSnapshot).toHaveBeenCalledWith(
      { type: "user", id: "user-a" },
      "network-1/object-1",
    );
    expect(screen.getByText("knowledgeNetwork.rowFilterChooseField")).toBeInTheDocument();
    expect(
      screen.getByRole("combobox", { name: "knowledgeNetwork.rowFilterFieldPlaceholder" }),
    ).toBeInTheDocument();
  });

  it("updates the fixed condition preview with the selected name and the unsaved value", async () => {
    const value = snapshot("user-a");
    value.availableFields = [{ name: "region", displayName: "外部部门ID", type: "string" }];
    mocks.getSnapshot.mockResolvedValue(value);
    const canSubmit = vi.fn();
    render(
      <RowFilterAuthorizationPanel
        allowRoleSubjects
        allowUserSubjects
        canWriteRole
        canWriteUser
        discardNonce={0}
        objectTypeRef="network-1/object-1"
        initialSubjectId="user-a"
        recipientName="billy"
        embedded
        onCanSubmitChange={canSubmit}
        onBeforeSubjectChange={(next) => next()}
        onDirtyChange={vi.fn()}
        roles={[]}
        users={[]}
      />,
    );
    const valueInput = await screen.findByRole("textbox", {
      name: "knowledgeNetwork.rowFilterValuePlaceholder",
    });
    expect(screen.getByText("billy: 外部部门ID = east")).toBeInTheDocument();
    expect(screen.getByText("knowledgeNetwork.rowFilterUnchanged")).toBeInTheDocument();
    expect(canSubmit).toHaveBeenLastCalledWith(false);
    fireEvent.change(valueInput, { target: { value: "111" } });
    expect(screen.getByText("billy: 外部部门ID = 111")).toBeInTheDocument();
    expect(screen.queryByText("billy: 外部部门ID = east")).toBeNull();
    expect(screen.queryByText(/user-a/)).toBeNull();
    expect(canSubmit).toHaveBeenLastCalledWith(true);
    fireEvent.change(valueInput, { target: { value: "" } });
    expect(valueInput).toHaveAttribute(
      "placeholder",
      "knowledgeNetwork.rowFilterValuesPlaceholder",
    );
    expect(screen.queryByText("knowledgeNetwork.rowFilterEnterValue")).toBeNull();
    expect(canSubmit).toHaveBeenLastCalledWith(false);
  });

  it("uses the selected recipient and the enclosing page's confirm action in embedded mode", async () => {
    const value = snapshot("user-a");
    mocks.getSnapshot.mockResolvedValue(value);
    mocks.explain.mockResolvedValue(explain(value));
    mocks.patch.mockResolvedValue(emptySnapshot("user-a"));
    const submitRef = createRef<{ submit: () => Promise<void> }>();
    const canSubmit = vi.fn();
    const saved = vi.fn();
    render(
      <RowFilterAuthorizationPanel
        allowRoleSubjects
        allowUserSubjects
        canWriteRole
        canWriteUser
        discardNonce={0}
        objectTypeRef="network-1/object-1"
        initialSubjectId="user-a"
        embedded
        submitRef={submitRef}
        onCanSubmitChange={canSubmit}
        onSaved={saved}
        onBeforeSubjectChange={(next) => next()}
        onDirtyChange={vi.fn()}
        roles={[]}
        users={[]}
      />,
    );
    const remove = await screen.findByRole("button", {
      name: "knowledgeNetwork.rowFilterRemoveCondition",
    });
    expect(
      screen.getByText("knowledgeNetwork.dataPermissionRowRecipients_single: region = east"),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("user-picker")).toBeNull();
    expect(screen.queryByText("knowledgeNetwork.rowFilterSave")).toBeNull();
    fireEvent.click(remove);
    await waitFor(() => expect(canSubmit).toHaveBeenLastCalledWith(true));
    await act(async () => {
      await submitRef.current?.submit();
    });
    expect(mocks.patch).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: { id: "user-a", type: "user" },
        expectedRevision: value.revision,
        policy: null,
      }),
    );
    expect(saved).toHaveBeenCalledTimes(1);
  });

  it("keeps the business field label next to its persisted technical name", () => {
    const field = {
      displayName: "Sales order number",
      name: "sales_order_id",
      type: "string" as const,
    };
    expect(rowFilterFieldBusinessLabel(field)).toBe("Sales order number (sales_order_id)");
    expect(rowFilterFieldOptionLabel(field)).toBe("Sales order number (sales_order_id) · string");
    expect(rowFilterFieldOptionLabel({ name: "sales_order_id", type: "string" })).toBe(
      "sales_order_id · string",
    );
  });

  it("accepts Chinese and English commas when parsing condition values", () => {
    expect(parseRowFilterValues("aa,bb，cc\ndd,", "string")).toEqual(["aa", "bb", "cc", "dd"]);
  });

  it("uses the object-scoped candidate picker for user row-filter subjects", () => {
    renderPanel({ allowRoleSubjects: false });

    const picker = screen.getByTestId("user-picker");
    expect(picker).toHaveAttribute("data-resource-id", "network-1/object-1");
    expect(picker).toHaveAttribute("data-resource-type", "object_type");
  });

  it("configures only fixed conditions and does not expose automatic matching", async () => {
    const value = emptySnapshot("user-a");
    mocks.getSnapshot.mockResolvedValue(value);
    mocks.explain.mockResolvedValue(explain(value));
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: "select-user-a" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "knowledgeNetwork.rowFilterConfigure" }),
    );

    expect(screen.getByText("knowledgeNetwork.rowFilterAddCondition")).not.toBeNull();
    expect(screen.queryByText("knowledgeNetwork.rowFilterAutomaticStrategy")).toBeNull();
    expect(screen.queryByText("knowledgeNetwork.rowFilterAutomaticScopeLabel")).toBeNull();
    expect(screen.queryByText("knowledgeNetwork.rowFilterUserIDFieldLabel")).toBeNull();
    expect(screen.queryByText("knowledgeNetwork.rowFilterFixedConditionsLabel")).toBeNull();
  });

  it("uses the selected user's display name in the effective policy source", async () => {
    const value = snapshot("user-a");
    mocks.getSnapshot.mockResolvedValue(value);
    mocks.explain.mockResolvedValue(explain(value));
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: "select-user-a" }));

    expect(await screen.findByText("User: Selected user A")).not.toBeNull();
  });

  it("keeps an administrator review-only user policy non-editable", async () => {
    const value = snapshot("user-a");
    mocks.getSnapshot.mockResolvedValue(value);
    mocks.explain.mockResolvedValue(explain(value));
    renderPanel({ allowRoleSubjects: false, canWriteUser: false });

    fireEvent.click(screen.getByRole("button", { name: "select-user-a" }));

    const addCondition = await screen.findByText("knowledgeNetwork.rowFilterAddCondition");
    expect(addCondition.closest("button")).toBeDisabled();
    expect(screen.queryByText("knowledgeNetwork.propertyAuthorizationRole")).toBeNull();
    expect(mocks.patch).not.toHaveBeenCalled();
  });

  it("shows a retryable error instead of spinning forever when loading fails", async () => {
    mocks.getSnapshot.mockRejectedValue(new Error("backend unavailable"));
    mocks.explain.mockRejectedValue(new Error("backend unavailable"));
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: "select-user-a" }));

    expect(await screen.findByText("knowledgeNetwork.rowFilterLoadFailed")).not.toBeNull();
    expect(screen.getByText("backend unavailable")).not.toBeNull();
    expect(screen.getByRole("button", { name: "common.retry" })).not.toBeNull();
  });

  it("ignores a stale response after the selected subject changes", async () => {
    const aSnapshot = deferred<RowFilterSnapshot>();
    const aExplain = deferred<RowFilterExplain>();
    const bSnapshot = deferred<RowFilterSnapshot>();
    const bExplain = deferred<RowFilterExplain>();
    mocks.getSnapshot.mockImplementation(({ id }: { id: string }) =>
      id === "user-a" ? aSnapshot.promise : bSnapshot.promise,
    );
    mocks.explain.mockImplementation(({ id }: { id: string }) =>
      id === "user-a" ? aExplain.promise : bExplain.promise,
    );
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: "select-user-a" }));
    fireEvent.click(screen.getByRole("button", { name: "select-user-b" }));

    const selectedB = snapshot("user-b");
    bSnapshot.resolve(selectedB);
    bExplain.resolve(explain(selectedB));
    expect(
      (await screen.findAllByText("knowledgeNetwork.rowFilterEffectFixedConditions")).length,
    ).toBeGreaterThan(0);

    const staleA = snapshot("user-a");
    aSnapshot.resolve(staleA);
    aExplain.resolve(explain(staleA));
    await waitFor(() =>
      expect(screen.queryAllByText("knowledgeNetwork.rowFilterEffectBasePermission")).toHaveLength(
        0,
      ),
    );
    expect(
      screen.getAllByText("knowledgeNetwork.rowFilterEffectFixedConditions").length,
    ).toBeGreaterThan(0);
  });
});
