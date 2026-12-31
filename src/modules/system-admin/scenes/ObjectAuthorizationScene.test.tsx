/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const capability = vi.hoisted((): { current: string } => ({ current: "available" }));
const access = vi.hoisted(() => ({
  permissions: ["admin-authz:grant", "admin-authz:revoke"],
}));
vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("react-router-dom", () => ({
  useNavigate: () => vi.fn(),
}));
vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({
    runtimeConfig: {
      currentUser: { id: "u-admin", permissions: access.permissions },
    },
  }),
}));
vi.mock("@/framework/entitlement/use-entitlement", () => ({
  useCapability: () => capability.current,
}));
vi.mock("@/modules/system-admin/components/TopResourceAuthorizationPanel", () => ({
  TopResourceAuthorizationPanel: ({
    toolbarLeading,
    toolbarActions,
  }: {
    toolbarLeading?: ReactNode;
    toolbarActions?: ReactNode;
  }) => (
    <div>
      {toolbarLeading}
      {toolbarActions}
      <div>top-resource-workbench</div>
    </div>
  ),
}));
vi.mock("@/modules/system-admin/components/MemberAuthorizationPanel", () => ({
  MemberAuthorizationPanel: () => <div>member-authorization-workbench</div>,
}));
vi.mock("@/modules/system-admin/utils/audit-lookup-cache", () => ({
  getCachedDepartments: vi.fn(() => Promise.resolve([])),
  getCachedUserSync: vi.fn(() => undefined),
  hydrateUserLookup: vi.fn(() => Promise.resolve(undefined)),
}));
vi.mock("@/modules/system-admin/components/ObjectAuthorizeDrawer", () => ({
  ObjectAuthorizeDrawer: () => null,
}));

import { ObjectAuthorizationScene } from "./ObjectAuthorizationScene";

describe("ObjectAuthorizationScene", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    capability.current = "available";
    access.permissions = ["admin-authz:grant", "admin-authz:revoke"];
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
  });

  it("switches directly between resource and user permissions", async () => {
    render(<ObjectAuthorizationScene />);
    await act(async () => {});

    expect(screen.queryByRole("tab")).toBeNull();
    expect(screen.getByText("top-resource-workbench")).toBeVisible();
    expect(
      screen.getByRole("radio", { name: "systemAdmin.objectGrants.tabResource" }),
    ).toBeChecked();
    const byUser = screen.getByRole("radio", { name: "systemAdmin.objectGrants.tabUser" });
    expect(byUser).toBeVisible();
    expect(screen.queryByRole("tab", { name: "systemAdmin.objectGrants.tabUser" })).toBeNull();
    fireEvent.click(byUser);
    expect(screen.getByText("member-authorization-workbench")).toBeVisible();
    expect(screen.getByText("top-resource-workbench")).not.toBeVisible();
    expect(screen.queryByText("systemAdmin.objectGrants.tabAll")).toBeNull();
    expect(screen.queryByText("systemAdmin.objectGrants.permissionHelp")).toBeNull();
  });
  it("refreshes the current user view without switching back to resources", async () => {
    access.permissions.push("admin-authz:view");
    render(<ObjectAuthorizationScene />);
    await act(async () => {});
    fireEvent.click(screen.getByRole("radio", { name: "systemAdmin.objectGrants.tabUser" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /common.refresh/ }));
    });
    expect(screen.getByText("member-authorization-workbench")).toBeVisible();
    expect(screen.getByText("top-resource-workbench")).not.toBeVisible();
  });
});
