/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

// Copyright openbkn.ai
// Licensed under the OpenBKN License. See LICENSE for the full text.

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PermissionRuleList, type PermissionListRow } from "./PermissionRuleList";
const mocks = vi.hoisted(() => ({ listRows: vi.fn(), patchRows: vi.fn(), confirm: vi.fn() }));
vi.mock("../../../services/row-filter-authorization.service", () => ({
  listObjectRowPolicies: mocks.listRows,
  patchRowFilterPolicy: mocks.patchRows,
}));
vi.mock("../../../services/property-authorization.service", () => ({
  listObjectPropertyGrants: vi.fn(),
  patchPropertyGrants: vi.fn(),
}));
vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({ modal: { confirm: mocks.confirm } }),
}));
vi.mock("@/modules/system-admin", () => ({
  PermissionRecipientLabel: ({ subject }: { subject: { id: string } }) => <span>{subject.id}</span>,
  GrantableUserPicker: () => null,
  GrantableRolePicker: () => null,
}));
const t = (key: string) => key;
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t }) }));
const automatic: PermissionListRow = {
  id: "auto",
  subjectType: "department",
  subjectId: "dept",
  subject: "Warehouse team",
  rule: "Current department",
  matching: "warehouse_code",
  mode: "automatic",
  actions: null,
};
describe("PermissionRuleList", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      addEventListener: vi.fn(),
      addListener: vi.fn(),
      dispatchEvent: vi.fn(),
      matches: false,
      media: query,
      onchange: null,
      removeEventListener: vi.fn(),
      removeListener: vi.fn(),
    }));
    mocks.listRows.mockResolvedValue({
      total: 1,
      entries: [
        {
          subject: { type: "user", id: "manual-user" },
          objectTypeRef: "kn/obj",
          revision: "3",
          availableFields: [],
          policy: {
            relation: "and",
            conditions: [{ propertyName: "region", operator: "in", values: ["East"] }],
          },
        },
      ],
    });
  });
  it("renders explicit and template grants together, and edits the direct recipient", async () => {
    const edit = vi.fn();
    render(
      <PermissionRuleList
        section="row"
        objectTypeRef="kn/obj"
        automaticRows={[automatic]}
        baseRows={[]}
        manualRevision={0}
        onEditManual={edit}
        canWriteUser
        canWriteRole
        propertyName={(name) => name}
      />,
    );
    expect(screen.getByText("Warehouse team")).toBeVisible();
    expect(await screen.findByText("manual-user")).toBeVisible();
    expect(mocks.listRows).toHaveBeenCalledWith(
      "kn/obj",
      expect.objectContaining({ offset: 0, limit: 9 }),
    );
    fireEvent.click(screen.getByRole("button", { name: "common.edit" }));
    expect(edit).toHaveBeenCalledWith({ type: "user", id: "manual-user" });
    fireEvent.mouseDown(
      screen.getByRole("combobox", { name: "knowledgeNetwork.dataPermissionGrantMethod" }),
    );
    fireEvent.click(
      await screen.findByText("knowledgeNetwork.dataPermissionTab", {
        selector: ".ant-select-item-option-content",
      }),
    );
    await waitFor(() => expect(screen.queryByText("manual-user")).toBeNull());
    expect(screen.getByText("Warehouse team")).toBeVisible();
  });
});
