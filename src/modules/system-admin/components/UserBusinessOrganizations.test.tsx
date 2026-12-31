/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */
import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BusinessOrganizations } from "../services/business-organization.service";

const mocks = vi.hoisted(() => ({ get: vi.fn(), capability: "available" }));
vi.mock("../services/business-organization.service", () => ({
  getBusinessOrganizations: mocks.get,
}));
vi.mock("@/framework/entitlement/use-entitlement", () => ({
  useCapability: () => mocks.capability,
}));
vi.mock("react-i18next", async (original) => ({
  ...(await original<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "en-US" } }),
}));
import { UserBusinessOrganizations } from "./UserBusinessOrganizations";

function result(userId = "alice"): BusinessOrganizations {
  return {
    user_id: userId,
    providers: [
      {
        provider_id: "sso",
        provider_name: "Customer SSO",
        enabled: true,
        sync_state: "succeeded",
        last_success_at: "2026-12-14T12:00:00Z",
        last_error_code: "",
        systems: ["Feishu", "Kingdee", "Suwei"].map((name, i) => ({
          system_key: String(i),
          system_name: name,
          accounts: [
            {
              external_user_id: `${userId}-${i}`,
              account_name: userId,
              account_use: "",
              is_default: true,
            },
          ],
          departments: [
            {
              id: String(i),
              name: "Engineering",
              path: `/${name}/Engineering`,
              external_dept_id: String(i),
              parent_id: "0",
              is_primary_dept: true,
              title: "Engineer",
            },
          ],
        })),
      },
    ],
  };
}

describe("UserBusinessOrganizations", () => {
  beforeEach(() => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: vi.fn().mockImplementation((media: string) => ({
        media,
        matches: false,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
    vi.clearAllMocks();
    mocks.capability = "available";
    mocks.get.mockResolvedValue(result());
  });
  it("shows every system and distinguishes same-name departments by path", async () => {
    render(<UserBusinessOrganizations userId="alice" />);
    expect(await screen.findByText("/Feishu/Engineering")).toBeVisible();
    expect(screen.getByText("/Kingdee/Engineering")).toBeVisible();
    expect(screen.getByText("/Suwei/Engineering")).toBeVisible();
    expect(screen.getAllByText("systemAdmin.businessOrganizations.primaryDepartment")).toHaveLength(
      3,
    );
  });
  it("keeps multiple accounts at system level and aligns each department with its position", async () => {
    const data = result();
    const system = data.providers[0].systems[0];
    data.providers[0].systems = [system];
    system.accounts.push({
      ...system.accounts[0],
      external_user_id: "second",
      account_name: "Second account",
      is_default: false,
    });
    system.departments.push({
      ...system.departments[0],
      id: "second",
      name: "Operations",
      path: "/Feishu/Operations",
      is_primary_dept: false,
      title: "Manager",
    });
    mocks.get.mockResolvedValueOnce(data);
    render(<UserBusinessOrganizations userId="alice" />);
    const account = await screen.findByText("Second account");
    expect(account.closest("td")).toHaveAttribute("rowspan", "2");
    expect(screen.getByTitle("/Feishu/Operations").closest("tr")).toHaveTextContent("Manager");
    expect(screen.getByTitle("/Feishu/Engineering").closest("tr")).toHaveTextContent("Engineer");
  });
  it("does not request paid data when the capability is unavailable", () => {
    mocks.capability = "not-licensed";
    render(<UserBusinessOrganizations userId="alice" />);
    expect(mocks.get).not.toHaveBeenCalled();
  });
  it("renders business roles with separate department scopes", async () => {
    const data = result();
    data.providers[0].systems[1].roles = [
      {
        role_code: "VIEW",
        role_name: "Viewer",
        scope_unified_node_id: "0",
        scope_unified_path: "",
        scope_external_dept_id: "",
        include_descendants: false,
      },
      {
        role_code: "VIEW",
        role_name: "Viewer",
        scope_unified_node_id: "42",
        scope_unified_path: "/Kingdee/Finance",
        scope_external_dept_id: "KD-42",
        include_descendants: true,
      },
    ];
    mocks.get.mockResolvedValueOnce(data);
    render(<UserBusinessOrganizations userId="alice" />);
    expect(await screen.findAllByText("Viewer")).toHaveLength(2);
    expect(screen.getByText("/Kingdee/Finance")).toBeVisible();
    expect(screen.queryByText("0")).not.toBeInTheDocument();
    expect(
      screen.getByText("systemAdmin.businessOrganizations.includesSubdepartments"),
    ).toBeVisible();
  });
  it("distinguishes first sync and a successful empty result", async () => {
    const data = result();
    data.providers[0].systems = [];
    data.providers[0].sync_state = "never_synced";
    mocks.get.mockResolvedValueOnce(data);
    const view = render(<UserBusinessOrganizations userId="alice" />);
    expect(await screen.findByText("systemAdmin.businessOrganizations.neverSynced")).toBeVisible();
    const empty = result("bob");
    empty.providers[0].systems = [];
    mocks.get.mockResolvedValueOnce(empty);
    view.rerender(<UserBusinessOrganizations userId="bob" />);
    expect(await screen.findByText("systemAdmin.businessOrganizations.empty")).toBeVisible();
    expect(screen.queryByText("systemAdmin.businessOrganizations.neverSynced")).toBeNull();
  });
  it("keeps the last successful data visible when sync failed", async () => {
    const data = result();
    data.providers[0].sync_state = "failed";
    mocks.get.mockResolvedValueOnce(data);
    render(<UserBusinessOrganizations userId="alice" />);
    expect(await screen.findByText("systemAdmin.businessOrganizations.failed")).toBeVisible();
    expect(screen.getByTitle("/Feishu/Engineering")).toBeVisible();
  });
  it("discards a previous user's late response", async () => {
    let resolve: (data: BusinessOrganizations) => void = () => undefined;
    mocks.get.mockReturnValueOnce(
      new Promise<BusinessOrganizations>((done) => {
        resolve = done;
      }),
    );
    const view = render(<UserBusinessOrganizations userId="alice" />);
    mocks.get.mockResolvedValueOnce(result("bob"));
    view.rerender(<UserBusinessOrganizations userId="bob" />);
    await waitFor(() => expect(mocks.get).toHaveBeenCalledWith("bob"));
    act(() => {
      resolve(result("alice"));
    });
    expect(await screen.findAllByText(/bob/)).toHaveLength(3);
    expect(screen.queryByText(/alice/)).toBeNull();
  });
});
