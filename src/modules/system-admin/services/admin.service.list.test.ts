/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getMock = vi.hoisted(() => vi.fn());

vi.mock("@/framework/request/http", () => ({
  http: { get: getMock },
}));

describe("admin.service complete lookups", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "false");
    getMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("preserves user and department identity sources from the API", async () => {
    getMock
      .mockResolvedValueOnce({
        data: { total: 1, users: [{ id: "external", name: "External", source: "sso" }] },
      })
      .mockResolvedValueOnce({
        data: { total: 1, departments: [{ id: "synced", name: "Synced", source: "sso" }] },
      });
    const { listUsersPage, listDepartments } =
      await import("@/modules/system-admin/services/admin.service");
    expect((await listUsersPage()).users[0]?.source).toBe("sso");
    expect((await listDepartments())[0]?.source).toBe("sso");
  });

  it("passes the optional application account filter to every preload page", async () => {
    getMock
      .mockResolvedValueOnce({ data: { total: 2, users: [{ id: "user-1" }] } })
      .mockResolvedValueOnce({ data: { total: 2, users: [{ id: "user-2" }] } });
    const { listUsers } = await import("@/modules/system-admin/services/admin.service");

    await expect(listUsers({ excludeAppAccounts: true })).resolves.toHaveLength(2);
    for (const offset of [0, 1]) {
      expect(getMock).toHaveBeenNthCalledWith(offset + 1, "/safe/v1/admin/users", {
        params: {
          department_id: undefined,
          enabled: undefined,
          exclude_app_accounts: "true",
          include_subtree: undefined,
          limit: 500,
          offset,
          role_id: undefined,
          search: undefined,
        },
        skipErrorToast: undefined,
      });
    }
  });

  it("collects every user page", async () => {
    getMock
      .mockResolvedValueOnce({
        data: {
          total: 501,
          users: Array.from({ length: 500 }, (_, index) => ({ id: `user-${index}` })),
        },
      })
      .mockResolvedValueOnce({ data: { total: 501, users: [{ id: "user-500" }] } });
    const { listUsers } = await import("@/modules/system-admin/services/admin.service");

    await expect(listUsers()).resolves.toHaveLength(501);
    expect(getMock).toHaveBeenNthCalledWith(2, "/safe/v1/admin/users", {
      params: {
        department_id: undefined,
        enabled: undefined,
        exclude_app_accounts: undefined,
        include_subtree: undefined,
        limit: 500,
        offset: 500,
        role_id: undefined,
        search: undefined,
      },
      skipErrorToast: undefined,
    });
  });

  it("collects every department page using the endpoint's total contract", async () => {
    getMock
      .mockResolvedValueOnce({
        data: {
          total: 1001,
          departments: Array.from({ length: 1000 }, (_, index) => ({ ID: `department-${index}` })),
        },
      })
      .mockResolvedValueOnce({
        data: { total: 1001, departments: [{ ID: "department-1000" }] },
      });
    const { listDepartments } = await import("@/modules/system-admin/services/admin.service");

    await expect(listDepartments()).resolves.toHaveLength(1001);
    expect(getMock).toHaveBeenNthCalledWith(2, "/safe/v1/admin/departments", {
      params: { limit: 1000, offset: 1000 },
      skipErrorToast: undefined,
    });
  });
});
