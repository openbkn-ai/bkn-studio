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
  query: "",
}));
vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("react-router-dom", () => ({
  useNavigate: () => vi.fn(),
  useSearchParams: () => [new URLSearchParams(access.query)],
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
vi.mock("@/modules/system-admin/components/PermissionTemplateManager", () => ({
  PermissionTemplateManager: () => <div>global-template-workbench</div>,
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
    access.query = "";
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

  it("groups the resource and user workbenches under permission configuration", async () => {
    render(<ObjectAuthorizationScene />);
    await act(async () => {});

    expect(
      screen.getByRole("tab", { name: "systemAdmin.objectGrants.tabConfiguration" }),
    ).toBeVisible();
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
    expect(screen.queryByText("knowledgeNetwork.dataPermissionGlobalTemplates")).toBeNull();
  });
  it("preserves the selected configuration view while switching to and from templates", async () => {
    access.permissions.push("admin-authz:view");
    render(<ObjectAuthorizationScene />);
    await act(async () => {});
    fireEvent.click(screen.getByRole("radio", { name: "systemAdmin.objectGrants.tabUser" }));
    fireEvent.click(
      screen.getByRole("tab", { name: /knowledgeNetwork.dataPermissionGlobalTemplates/ }),
    );
    expect(screen.getByText("global-template-workbench")).toBeVisible();
    expect(screen.getByText("member-authorization-workbench")).not.toBeVisible();
    fireEvent.click(screen.getByRole("tab", { name: "systemAdmin.objectGrants.tabConfiguration" }));
    expect(screen.getByRole("radio", { name: "systemAdmin.objectGrants.tabUser" })).toBeChecked();
    expect(screen.getByText("member-authorization-workbench")).toBeVisible();
  });

  it("opens a global template workbench for an authorized Enterprise user", async () => {
    access.permissions.push("admin-authz:view");
    access.query = "tab=templates";
    render(<ObjectAuthorizationScene />);
    await act(async () => {});
    expect(screen.getByText("global-template-workbench")).not.toBeNull();
    expect(screen.queryByText("knowledgeNetwork.dataPermissionGlobalHint")).toBeNull();
    const help = screen.getByLabelText("knowledgeNetwork.dataPermissionGlobalHelp");
    fireEvent.mouseEnter(help);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "knowledgeNetwork.dataPermissionGlobalHint",
    );
  });
});
