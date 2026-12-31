/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import type { AdminDepartment, AdminRole, AdminUser } from "@/modules/system-admin/types/admin";

const mocks = vi.hoisted(() => ({
  tableColumns: vi.fn<(columns: Array<{ key: string }>) => void>(),
  getCachedUserSync: vi.fn(),
  hydrateUserLookupDetails: vi.fn(),
}));

vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({ message: { error: vi.fn(), success: vi.fn() } }),
}));
vi.mock("@/modules/system-admin/services/admin.service", () => ({
  setRoleMember: vi.fn(),
}));
vi.mock("@/modules/system-admin/utils/audit-lookup-cache", () => ({
  getCachedUserSync: mocks.getCachedUserSync,
  hydrateUserLookupDetails: mocks.hydrateUserLookupDetails,
}));
vi.mock("./DirectoryUserPicker", () => ({ DirectoryUserPicker: () => <div /> }));
vi.mock("@/framework/ui/common/AppButton", () => ({
  AppButton: ({ children }: { children: ReactNode }) => <button type="button">{children}</button>,
}));
vi.mock("@/framework/ui/common/AppTable", () => ({
  AppTable: ({
    dataSource,
    columns,
  }: {
    dataSource: Array<{ id: string; label: string }>;
    columns: Array<{ key: string }>;
  }) => {
    mocks.tableColumns(columns);
    return (
      <div>
        {dataSource.map((member) => (
          <span key={member.id}>{member.label}</span>
        ))}
      </div>
    );
  },
}));
vi.mock("@/framework/ui/common/EmptyStatePanel", () => ({ EmptyStatePanel: () => <div /> }));
vi.mock("@/framework/ui/common/TablePaginationBar", () => ({
  TablePaginationBar: ({ total }: { total: number }) => <nav>{total}</nav>,
}));
vi.mock("antd", () => ({
  Input: () => <input />,
  Modal: ({ children, footer }: { children: ReactNode; footer: ReactNode }) => (
    <div>
      {children}
      {footer}
    </div>
  ),
  Tag: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

import i18n from "@/app/locales/i18n";
import { RoleMembersModal } from "./RoleMembersModal";

const role = (accessorIds: string[]): AdminRole => ({
  accessorIds,
  builtin: false,
  description: "",
  id: "role-readers",
  name: "Readers",
  permissions: [],
});

const noDepartments: AdminDepartment[] = [];

it("shows the member total only with pagination and omits a duplicate close button", async () => {
  mocks.hydrateUserLookupDetails.mockResolvedValue(undefined);
  const ids = Array.from({ length: 10 }, (_, index) => `user-${index}`);
  const props = { departments: noDepartments, open: true, onClose: vi.fn(), onChanged: vi.fn() };
  const view = render(<RoleMembersModal {...props} role={role(ids)} />);
  await act(async () => {});
  expect(screen.queryByText(i18n.t("common.total", { total: 10 }))).toBeNull();
  expect(screen.queryByText(i18n.t("common.close"))).toBeNull();
  expect(screen.queryByRole("navigation")).toBeNull();

  view.rerender(<RoleMembersModal {...props} role={role([...ids, "user-10"])} />);
  expect(await screen.findByRole("navigation")).toHaveTextContent("11");
  mocks.hydrateUserLookupDetails.mockClear();
});

describe("RoleMembersModal user lookup lifecycle", () => {
  it("retries a member label after a member-list update cancels its first lookup", async () => {
    let resolveFirst!: () => void;
    let resolveSecond!: () => void;
    const firstLookup = new Promise<void>((resolve) => {
      resolveFirst = resolve;
    });
    const secondLookup = new Promise<void>((resolve) => {
      resolveSecond = resolve;
    });
    mocks.hydrateUserLookupDetails
      .mockImplementationOnce(() => firstLookup)
      .mockImplementation(() => secondLookup);
    mocks.getCachedUserSync.mockImplementation((id: string): AdminUser | undefined =>
      id === "u-second"
        ? {
            account: "second",
            accountType: "local",
            email: "",
            enabled: true,
            id,
            name: "Second User",
            roleIds: [],
            telephone: "",
          }
        : undefined,
    );

    const view = render(
      <RoleMembersModal
        departments={noDepartments}
        onChanged={vi.fn()}
        onClose={vi.fn()}
        open
        role={role(["u-first"])}
      />,
    );
    await act(async () => {});
    view.rerender(
      <RoleMembersModal
        departments={noDepartments}
        onChanged={vi.fn()}
        onClose={vi.fn()}
        open
        role={role(["u-first", "u-second"])}
      />,
    );
    await act(async () => {});
    resolveFirst();
    await act(async () => {});

    expect(mocks.hydrateUserLookupDetails).toHaveBeenCalledTimes(2);
    resolveSecond();
    await act(async () => {});
    expect(screen.getByText("Second User（second）")).not.toBeNull();
  });
});

it("renders super administrator members as read-only", async () => {
  mocks.hydrateUserLookupDetails.mockResolvedValue(undefined);
  render(
    <RoleMembersModal
      departments={[]}
      role={{ ...role(["u-second"]), name: "super_admin", builtin: true }}
      open
      onClose={vi.fn()}
      onChanged={vi.fn()}
    />,
  );
  await act(async () => {});
  expect(screen.getByText(i18n.t("systemAdmin.roles.membersModal.managedMembers"))).toBeVisible();
  expect(screen.queryByText(i18n.t("systemAdmin.roles.membersModal.addMembers"))).toBeNull();
  expect(
    mocks.tableColumns.mock.lastCall?.[0].map((column: { key: string }) => column.key),
  ).toEqual(["member", "account"]);
});
