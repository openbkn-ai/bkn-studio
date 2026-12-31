/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

// Copyright openbkn.ai
// Licensed under the OpenBKN License. See LICENSE in the repository root.

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AdminRole, AdminUser } from "../types/admin";
import { UserRolesDrawer } from "./UserRolesDrawer";

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), sync: vi.fn() }));
vi.mock("@/modules/system-admin/services/admin.service", () => ({
  getUser: mocks.getUser,
  syncUserRoleBindings: mocks.sync,
}));
vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({ message: { success: vi.fn(), error: vi.fn() } }),
}));
vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));
const user: AdminUser = {
  id: "u",
  account: "user",
  name: "User",
  source: "local",
  enabled: true,
  email: "",
  telephone: "",
  accountType: "other",
  departmentIds: [],
  roleIds: ["reader"],
};
const roles: AdminRole[] = ["reader", "writer", "other"].map((name) => ({
  id: name,
  name,
  description: name,
  builtin: false,
  accessorIds: name === "reader" ? ["u"] : [],
  permissions: [],
  identitySource: "local",
}));
beforeEach(() => {
  vi.clearAllMocks();
  mocks.getUser.mockResolvedValue(user);
  mocks.sync.mockResolvedValue(undefined);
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
});
afterEach(cleanup);
it("keeps selected roles when filtering and submits all selections", async () => {
  render(<UserRolesDrawer user={user} roles={roles} open onClose={vi.fn()} onSaved={vi.fn()} />);
  await waitFor(() => expect(screen.getByRole("checkbox", { name: "reader" })).toBeChecked());
  fireEvent.click(screen.getByRole("checkbox", { name: "writer" }));
  fireEvent.click(
    screen.getByRole("checkbox", { name: "systemAdmin.users.drawer.onlySelectedRoles" }),
  );
  expect(screen.queryByRole("checkbox", { name: "other" })).toBeNull();
  fireEvent.change(screen.getByPlaceholderText("systemAdmin.users.drawer.roleSearchPlaceholder"), {
    target: { value: "writer" },
  });
  expect(screen.queryByRole("checkbox", { name: "reader" })).toBeNull();
  expect(screen.getByRole("checkbox", { name: "writer" })).toBeChecked();
  fireEvent.click(screen.getByRole("button", { name: "common.save" }));
  await waitFor(() => expect(mocks.sync).toHaveBeenCalledWith("u", ["reader", "writer"]));
});

it("replaces system roles, allows clearing them and keeps business roles", async () => {
  const system: AdminRole[] = ["admin", "security", "audit"].map((name) => ({
    id: name,
    name,
    builtin: true,
    source: "system",
    description: "",
    accessorIds: [],
    permissions: [],
  }));
  render(
    <UserRolesDrawer
      user={user}
      roles={[...roles, ...system]}
      open
      onClose={vi.fn()}
      onSaved={vi.fn()}
    />,
  );
  await waitFor(() => expect(screen.getByRole("checkbox", { name: "reader" })).toBeChecked());
  fireEvent.click(screen.getByRole("radio", { name: /\(admin\)$/ }));
  fireEvent.click(screen.getByRole("radio", { name: /\(security\)$/ }));
  expect(screen.getByRole("radio", { name: /\(admin\)$/ })).not.toBeChecked();
  expect(screen.getByRole("radio", { name: /\(security\)$/ })).toBeChecked();
  expect(screen.queryByText("systemAdmin.users.drawer.threeAdminConflictTitle")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "common.save" }));
  await waitFor(() => expect(mocks.sync).toHaveBeenCalledWith("u", ["reader", "security"]));
  fireEvent.click(screen.getByRole("radio", { name: "systemAdmin.users.drawer.noSystemRole" }));
  fireEvent.click(screen.getByRole("button", { name: "common.save" }));
  await waitFor(() => expect(mocks.sync).toHaveBeenLastCalledWith("u", ["reader"]));
});
it("groups roles by returned origin rather than by name", async () => {
  const external: AdminRole = { ...roles[1], identitySource: "sso", name: "Analyst" };
  const local: AdminRole = { ...roles[2], identitySource: "local", name: "Casdoor role" };
  render(
    <UserRolesDrawer
      user={user}
      roles={[roles[0], external, local]}
      open
      onClose={vi.fn()}
      onSaved={vi.fn()}
    />,
  );
  expect(await screen.findByText("systemAdmin.users.drawer.externalBusinessRoles")).toBeVisible();
  expect(
    screen.getByRole("checkbox", { name: "Analyst" }).closest("label")?.parentElement?.parentElement
      ?.parentElement,
  ).toHaveTextContent("systemAdmin.users.drawer.externalBusinessRoles");
  expect(
    screen.getByRole("checkbox", { name: "Casdoor role" }).closest("label")?.parentElement
      ?.parentElement?.parentElement,
  ).toHaveTextContent("systemAdmin.users.drawer.platformBusinessRoles");
});

it("uses a single business group when the service omits role origins", async () => {
  const legacyRoles = roles.map((role) => ({ ...role, identitySource: undefined }));
  render(
    <UserRolesDrawer user={user} roles={legacyRoles} open onClose={vi.fn()} onSaved={vi.fn()} />,
  );
  expect(await screen.findByText("systemAdmin.users.drawer.businessRoles")).toBeVisible();
  expect(screen.queryByText("systemAdmin.users.drawer.platformBusinessRoles")).toBeNull();
  expect(screen.queryByText("systemAdmin.users.drawer.unknownBusinessRoles")).toBeNull();
  expect(screen.getByRole("checkbox", { name: "reader" })).toBeVisible();
});

it("shows a simple read-only summary for the super administrator", async () => {
  const superUser = { ...user, roleIds: ["super"] };
  const superRole: AdminRole = {
    id: "super",
    name: "super_admin",
    description: "",
    builtin: true,
    source: "system",
    accessorIds: ["u"],
    permissions: [],
  };
  mocks.getUser.mockResolvedValue(superUser);
  render(
    <UserRolesDrawer
      user={superUser}
      roles={[superRole]}
      open
      onClose={vi.fn()}
      onSaved={vi.fn()}
    />,
  );
  expect(
    await screen.findByText("systemAdmin.users.drawer.superAdminManagedDescription"),
  ).toBeVisible();
  expect(screen.getByText("systemAdmin.users.drawer.systemBuiltin")).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByRole("button", { name: "common.save" })).toBeNull();
  expect(screen.getByRole("button", { name: "common.close" })).toBeVisible();
});
