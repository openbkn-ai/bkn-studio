/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, cleanup, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RoleManagementScene } from "@/modules/system-admin/scenes/RoleManagementScene";
import { UserManagementScene } from "@/modules/system-admin/scenes/UserManagementScene";
import { runClientAction } from "@/shared/assistant/registry";
import { renderWithoutAntdStyles } from "@/test/render-without-antd-styles";

// One object: the scenes load again when `t` changes.
const translation = vi.hoisted(() => ({ t: (key: string) => key, i18n: { language: "en-US" } }));
vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => translation,
}));
const services = vi.hoisted(() => ({
  message: { error: vi.fn(), success: vi.fn() },
  modal: { confirm: vi.fn() },
  runtimeConfig: { currentUser: { id: "u", isSuperAdmin: true, permissions: ["admin-user:edit"] } },
}));
vi.mock("@/framework/context/use-app-services", () => ({ useAppServices: () => services }));
const admin = vi.hoisted(() => ({
  listDepartments: vi.fn().mockResolvedValue([]),
  listRoles: vi.fn().mockResolvedValue([]),
  listUsersPage: vi.fn().mockResolvedValue({ users: [], total: 0 }),
}));
vi.mock("@/modules/system-admin/services/admin.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules/system-admin/services/admin.service")>()),
  ...admin,
}));

vi.stubGlobal("matchMedia", () => ({
  addEventListener: vi.fn(),
  addListener: vi.fn(),
  matches: false,
  removeEventListener: vi.fn(),
  removeListener: vi.fn(),
}));
function runPageAction(actionId: string, params: Record<string, unknown>) {
  return runClientAction(
    { kind: "page_action", action_id: actionId, params },
    {
      threadId: "t",
      files: [],
      signal: new AbortController().signal,
      emit: () => undefined,
      keep: () => undefined,
    },
  );
}

afterEach(cleanup);

describe("system management pages for the assistant", () => {
  it("searches the users and refuses to open one that is not listed", async () => {
    renderWithoutAntdStyles(
      <MemoryRouter>
        <UserManagementScene />
      </MemoryRouter>,
    );

    await act(() => runPageAction("filter_by_name", { name: "lee" }));

    expect(screen.getByDisplayValue("lee")).not.toBeNull();
    expect((await runPageAction("open_detail", { id: "nobody" })).error).toBe(
      "No such user in the list.",
    );
  });

  it("searches the roles and refuses to open one that is not listed", async () => {
    renderWithoutAntdStyles(
      <MemoryRouter>
        <RoleManagementScene />
      </MemoryRouter>,
    );

    await act(() => runPageAction("filter_by_name", { name: "auditor" }));

    expect(screen.getByDisplayValue("auditor")).not.toBeNull();
    expect((await runPageAction("open_detail", { id: "nothing" })).error).toBe(
      "No such role in the list.",
    );
  });
});
