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

const { readDirectory } = vi.hoisted(() => ({ readDirectory: vi.fn() }));
vi.mock("../services/business-organization.service", () => ({
  readBusinessDirectory: readDirectory,
}));
vi.mock("../utils/audit-lookup-cache", () => ({
  getCachedDepartments: vi.fn(),
  getCachedUser: vi.fn(),
}));
vi.mock("../services/admin.service", () => ({ getRole: vi.fn() }));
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
