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
import {
  PermissionDirectoryPicker,
  PermissionExternalIdentityFields,
} from "./PermissionConfigurationControls";
import { PermissionSubjectPicker } from "./PermissionSubjectPicker";

const { readDirectory, getDepartments, getGrantableDepartments } = vi.hoisted(() => ({
  getGrantableDepartments: vi.fn(),
  readDirectory: vi.fn(),
  getDepartments: vi.fn(),
}));
vi.mock("../services/business-organization.service", () => ({
  readBusinessDirectory: readDirectory,
}));
vi.mock("../utils/audit-lookup-cache", () => ({
  getCachedDepartments: getDepartments,
  getCachedUser: vi.fn(),
}));
vi.mock("../services/admin.service", () => ({ getRole: vi.fn() }));
vi.mock("../services/authz.service", () => ({
  listGrantableDepartmentsForObject: getGrantableDepartments,
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const provider = {
  provider_id: "sso",
  provider_name: "Business directory",
  organization: "tenant",
  systems: [{ system_key: "source_2", system_name: "ERP" }],
};
const namespace = {
  source: "sso" as const,
  provider_id: "sso",
  organization: "tenant",
  system_key: "source_2",
};
describe("automatic permission identity controls", () => {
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
    getDepartments.mockResolvedValue([]);
    readDirectory.mockResolvedValue({
      providers: [provider],
      departments: [
        {
          id: "681",
          name: "Warehouse",
          path: "/ERP/Warehouse",
          system_key: "source_2",
          external_dept_id: "warehouse",
        },
      ],
      total: 1,
    });
  });

  it("selects an actual synchronized business system instead of entering an identifier", async () => {
    const onChange = vi.fn();
    render(
      <PermissionExternalIdentityFields
        namespace={{ ...namespace, system_key: undefined }}
        onChange={onChange}
      />,
    );
    await waitFor(() => expect(readDirectory).toHaveBeenCalled());
    const select = screen.getByRole("combobox", {
      name: "knowledgeNetwork.dataPermissionSystemKey",
    });
    fireEvent.mouseDown(select);
    fireEvent.click(await screen.findByText("ERP (source_2)"));
    expect(onChange).toHaveBeenCalledWith(namespace);
  });

  it("selects the department by its business path and returns the unified identifier", async () => {
    const onChange = vi.fn();
    render(
      <PermissionDirectoryPicker
        namespace={namespace}
        kind="department"
        value=""
        onChange={onChange}
      />,
    );
    await waitFor(() =>
      expect(readDirectory).toHaveBeenCalledWith(
        "sso",
        "source_2",
        expect.objectContaining({ permission: true }),
      ),
    );
    fireEvent.mouseDown(
      screen.getByRole("combobox", { name: "knowledgeNetwork.dataPermissionChooseDepartment" }),
    );
    fireEvent.click(await screen.findByText("/ERP/Warehouse"));
    expect(onChange).toHaveBeenCalledWith("681");
  });

  it("uses the object-scoped department tree for base grants", async () => {
    getGrantableDepartments.mockResolvedValue({
      departments: [{ id: "warehouse", name: "Warehouse", type: "dept", parentId: null }],
    });
    const onChange = vi.fn();
    render(
      <PermissionDirectoryPicker
        kind="department"
        namespace={{ source: "local" }}
        grantObjectTypeRef="kn/order"
        departmentOnly
        platformTree
        value=""
        onChange={onChange}
      />,
    );
    const picker = screen.getByRole("combobox", {
      name: "knowledgeNetwork.dataPermissionChooseDepartment",
    });
    await waitFor(() => expect(picker).toBeEnabled());
    fireEvent.mouseDown(picker);
    fireEvent.click(await screen.findByText("Warehouse"));
    expect(onChange).toHaveBeenCalledWith("warehouse");
    expect(getGrantableDepartments).toHaveBeenCalledWith("kn/order", expect.any(AbortSignal));
    expect(getDepartments).not.toHaveBeenCalled();
    expect(readDirectory).not.toHaveBeenCalled();
  });

  it("shows the platform hierarchy and synced departments without loading business directories", async () => {
    getDepartments.mockResolvedValue([
      { id: "root", name: "Head office", parentId: null, type: "org" },
      { id: "child", name: "Warehouse", parentId: "root", type: "dept", source: "sso" },
    ]);
    const onChange = vi.fn();
    render(
      <PermissionDirectoryPicker
        kind="department"
        namespace={{ source: "local" }}
        platformTree
        departmentOnly
        value=""
        onChange={onChange}
      />,
    );
    fireEvent.mouseDown(
      screen.getByRole("combobox", { name: "knowledgeNetwork.dataPermissionChooseDepartment" }),
    );
    const root = await screen.findByText("Head office · systemAdmin.users.deptDrawer.typeOrg");
    fireEvent.click(root);
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByText("knowledgeNetwork.dataPermissionSso")).not.toBeInTheDocument();
    fireEvent.click(
      root.closest(".ant-select-tree-treenode")!.querySelector(".ant-select-tree-switcher")!,
    );
    fireEvent.click(await screen.findByText("Warehouse · systemAdmin.users.identitySources.sso"));
    expect(onChange).toHaveBeenCalledWith("child");
    expect(readDirectory).not.toHaveBeenCalled();
  });

  it("loads external departments only when their system is expanded and returns the complete namespace", async () => {
    const onChange = vi.fn();
    render(
      <PermissionSubjectPicker
        kind="department"
        namespace={{ source: "local" }}
        value=""
        onChange={onChange}
      />,
    );
    await waitFor(() =>
      expect(readDirectory).toHaveBeenCalledWith(
        undefined,
        undefined,
        expect.objectContaining({ permission: true }),
      ),
    );
    expect(readDirectory).toHaveBeenCalledTimes(1);
    fireEvent.mouseDown(
      screen.getByRole("combobox", { name: "knowledgeNetwork.dataPermissionChooseDepartment" }),
    );
    const system = await screen.findByText("ERP", { exact: true });
    const switcher = system
      .closest(".ant-select-tree-treenode")
      ?.querySelector(".ant-select-tree-switcher");
    expect(switcher).not.toBeNull();
    fireEvent.click(switcher!);
    fireEvent.click(await screen.findByText("Warehouse", { exact: true }));
    expect(readDirectory).toHaveBeenCalledWith(
      namespace.provider_id,
      namespace.system_key,
      expect.objectContaining({ permission: true }),
    );
    expect(onChange).toHaveBeenCalledWith({ namespace, id: "681" });
  });

  it("only offers organizations already mapped to the selected source", async () => {
    getDepartments.mockResolvedValue([{ id: "root", name: "Warehouse", parentId: null }]);
    const onChange = vi.fn();
    render(
      <PermissionSubjectPicker
        kind="organization"
        namespace={{ source: "local", organization_roots: { root: "org-1" } }}
        value=""
        onChange={onChange}
      />,
    );
    fireEvent.mouseDown(
      screen.getByRole("combobox", { name: "knowledgeNetwork.dataPermissionChooseOrganization" }),
    );
    fireEvent.click(await screen.findByText("Warehouse (org-1)", { exact: true }));
    expect(onChange).toHaveBeenCalledWith({ namespace: { source: "local" }, id: "org-1" });
    fireEvent.mouseDown(
      screen.getByRole("combobox", { name: "knowledgeNetwork.dataPermissionChooseOrganization" }),
    );
    expect(screen.queryByText("ERP", { exact: true })).toBeNull();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(readDirectory).toHaveBeenCalledTimes(1);
  });

  it("selects synchronized positions by exact title", async () => {
    readDirectory.mockResolvedValueOnce({
      providers: [provider],
      departments: [],
      total: 0,
      positions: ["Manager", "Engineer"],
    });
    const onChange = vi.fn();
    render(
      <PermissionDirectoryPicker
        namespace={namespace}
        kind="position"
        value=""
        onChange={onChange}
      />,
    );
    await waitFor(() =>
      expect(readDirectory).toHaveBeenCalledWith(
        "sso",
        "source_2",
        expect.objectContaining({ includePositions: true }),
      ),
    );
    fireEvent.mouseDown(
      screen.getByRole("combobox", { name: "knowledgeNetwork.dataPermissionChoosePosition" }),
    );
    fireEvent.click(
      await screen.findByText("Manager", { selector: ".ant-select-item-option-content" }),
    );
    expect(onChange).toHaveBeenCalledWith("Manager");
  });
  it("surfaces a directory failure without accepting an arbitrary identifier", async () => {
    readDirectory.mockRejectedValueOnce(new Error("directory unavailable"));
    render(
      <PermissionDirectoryPicker
        namespace={namespace}
        kind="department"
        value=""
        onChange={vi.fn()}
      />,
    );
    expect(
      await screen.findByText("knowledgeNetwork.dataPermissionDirectoryLookupFailed"),
    ).toBeVisible();
    expect(
      screen.getByRole("combobox", { name: "knowledgeNetwork.dataPermissionChooseDepartment" }),
    ).toBeDisabled();
  });
});
