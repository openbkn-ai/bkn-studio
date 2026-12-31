/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminUser } from "@/modules/system-admin/types/admin";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  updateUser: vi.fn(),
  createUser: vi.fn(),
  error: vi.fn(),
  success: vi.fn(),
  validityField: false,
}));
vi.mock("@/framework/extension/registry", () => ({
  extensionSlot: (key: string) =>
    key === "userAccountValidityField" && mocks.validityField
      ? ({ onChange }: { onChange?: (value: { expiresAt: string }) => void }) => (
          <button type="button" onClick={() => onChange?.({ expiresAt: "2000-01-01T00:00:00Z" })}>
            select expired time
          </button>
        )
      : undefined,
}));
vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "en-US" } }),
}));
vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({ message: { error: mocks.error, success: mocks.success } }),
}));
vi.mock("@/modules/system-admin/services/admin.service", () => ({
  getUser: mocks.getUser,
  updateUser: mocks.updateUser,
  createUser: mocks.createUser,
}));
vi.mock("./UserBusinessOrganizations", () => ({ UserBusinessOrganizations: () => null }));
import { UserFormDrawer } from "./UserFormDrawer";
const user: AdminUser = {
  id: "external",
  account: "external-account",
  name: "External",
  source: "sso",
  email: "external@example.com",
  telephone: "1234",
  accountType: "other",
  enabled: true,
  roleIds: [],
  departmentIds: [],
};

describe("UserFormDrawer external profiles", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.validityField = false;
    mocks.getUser.mockResolvedValue(user);
    mocks.updateUser.mockResolvedValue(undefined);
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
  });
  it("keeps source profile read-only while allowing a department-only update", async () => {
    render(
      <UserFormDrawer user={user} departments={[]} onClose={vi.fn()} onSaved={vi.fn()} open />,
    );
    await waitFor(() => expect(mocks.getUser).toHaveBeenCalled());
    expect(screen.getByLabelText("systemAdmin.users.drawer.displayName")).toBeDisabled();
    expect(screen.getByDisplayValue(user.email)).toBeDisabled();
    expect(screen.getByDisplayValue(user.telephone)).toBeDisabled();
    expect(screen.getByText("systemAdmin.users.externalProfileHint")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "common.save" }));
    await waitFor(() =>
      expect(mocks.updateUser).toHaveBeenCalledWith(
        user.id,
        { departmentIds: [] },
        { skipErrorToast: true },
      ),
    );
  });
  it("preserves synced memberships when local selections are cleared", async () => {
    const current = { ...user, departmentIds: ["sso", "local"] };
    mocks.getUser.mockResolvedValue(current);
    render(
      <UserFormDrawer
        user={current}
        departments={[
          { id: "sso", name: "Synced", parentId: null, type: "dept", source: "sso" },
          { id: "local", name: "Local", parentId: null, type: "dept", source: "local" },
        ]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
        open
      />,
    );
    expect(await screen.findByText("Synced")).toBeVisible();
    fireEvent.mouseDown(document.querySelector(".ant-select-clear")!);
    fireEvent.click(screen.getByRole("button", { name: "common.save" }));
    await waitFor(() =>
      expect(mocks.updateUser).toHaveBeenCalledWith(
        user.id,
        { departmentIds: ["sso"] },
        { skipErrorToast: true },
      ),
    );
  });
  it("keeps local profile fields editable", () => {
    const local = { ...user, source: "local" };
    mocks.getUser.mockResolvedValue(local);
    render(
      <UserFormDrawer user={local} departments={[]} onClose={vi.fn()} onSaved={vi.fn()} open />,
    );
    expect(screen.getByLabelText("systemAdmin.users.drawer.displayName")).toBeEnabled();
    expect(screen.getByDisplayValue(local.email)).toBeEnabled();
    expect(screen.queryByText("systemAdmin.users.externalProfileHint")).not.toBeInTheDocument();
  });
  it("shows the login once and saves editable fields from the compact form", async () => {
    const local = { ...user, source: "local" };
    mocks.getUser.mockResolvedValue(local);
    render(
      <UserFormDrawer user={local} departments={[]} onClose={vi.fn()} onSaved={vi.fn()} open />,
    );
    await waitFor(() => expect(mocks.getUser).toHaveBeenCalled());
    expect(screen.getByLabelText("systemAdmin.users.drawer.account")).not.toBeVisible();
    fireEvent.change(screen.getByLabelText("systemAdmin.users.drawer.displayName"), {
      target: { value: "New name" },
    });
    fireEvent.click(screen.getByRole("button", { name: "common.save" }));
    await waitFor(() =>
      expect(mocks.updateUser).toHaveBeenCalledWith(
        local.id,
        {
          name: "New name",
          email: local.email,
          telephone: local.telephone,
          departmentIds: [],
        },
        { skipErrorToast: true },
      ),
    );
  });
  it("does not allow profile edits when the identity source is missing", () => {
    const unknown = { ...user, source: undefined };
    mocks.getUser.mockResolvedValue(unknown);
    render(
      <UserFormDrawer user={unknown} departments={[]} onClose={vi.fn()} onSaved={vi.fn()} open />,
    );
    expect(screen.getByLabelText("systemAdmin.users.drawer.displayName")).toBeDisabled();
  });
  it("rejects a custom expiry in the past before submitting", async () => {
    mocks.validityField = true;
    const local = { ...user, source: "local" };
    mocks.getUser.mockResolvedValue(local);
    render(
      <UserFormDrawer user={local} departments={[]} onClose={vi.fn()} onSaved={vi.fn()} open />,
    );
    await waitFor(() => expect(mocks.getUser).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "select expired time" }));
    fireEvent.click(screen.getByRole("button", { name: "common.save" }));
    expect(
      await screen.findByText("systemAdmin.users.drawer.expiryMustBeFuture"),
    ).toBeInTheDocument();
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });
});
