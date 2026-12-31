/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Namespace } from "@/modules/system-admin/services/data-permission.service";
import { DepartmentMatchValues } from "./DepartmentMatchValues";
import { useDepartmentMatchValues } from "./useDepartmentMatchValues";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  getCachedDepartments: vi.fn(),
  getBusinessOrganizations: vi.fn(),
  readBusinessDirectory: vi.fn(),
}));

vi.mock("@/modules/system-admin/services/admin.service", () => ({ getUser: mocks.getUser }));
vi.mock("@/modules/system-admin/utils/audit-lookup-cache", () => ({
  getCachedDepartments: mocks.getCachedDepartments,
}));
vi.mock("@/modules/system-admin/services/business-organization.service", () => ({
  getBusinessOrganizations: mocks.getBusinessOrganizations,
  readBusinessDirectory: mocks.readBusinessDirectory,
}));
vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

const namespace: Namespace = {
  source: "sso",
  provider_id: "casdoor",
  system_key: "feishu",
  organization: "company",
};

function Values({
  userId,
  namespace,
  identity,
  ...props
}: Omit<React.ComponentProps<typeof DepartmentMatchValues>, "result"> & {
  userId: string;
  namespace: Namespace;
  identity: NonNullable<Parameters<typeof useDepartmentMatchValues>[2]>;
}) {
  const result = useDepartmentMatchValues(userId, namespace, identity);
  return <DepartmentMatchValues result={result} {...props} />;
}

describe("DepartmentMatchValues", () => {
  beforeEach(() => vi.resetAllMocks());

  it("keeps only the configured directory's departments and clears them on user change", async () => {
    mocks.getBusinessOrganizations
      .mockResolvedValueOnce({
        providers: [
          {
            provider_id: "casdoor",
            enabled: true,
            sync_state: "succeeded",
            systems: [
              { system_key: "feishu", departments: [{ id: "1", name: "采购部" }] },
              { system_key: "erp", departments: [{ id: "2", name: "销售部" }] },
            ],
          },
        ],
      })
      .mockResolvedValueOnce({ providers: [] });
    const props = {
      namespace,
      identity: "department_id" as const,
      sourceName: "Feishu",
      includeDescendants: false,
    };
    const view = render(<Values {...props} userId="first" />);
    expect(await screen.findByText("采购部")).toBeInTheDocument();
    expect(screen.queryByText("销售部")).toBeNull();
    view.rerender(<Values {...props} userId="second" />);
    expect(screen.queryByText("采购部")).toBeNull();
    expect(
      await screen.findByText("knowledgeNetwork.dataPermissionDepartmentValuesEmpty"),
    ).toBeInTheDocument();
  });

  it("shows both direct departments from the selected system and switches their ID type locally", async () => {
    mocks.getBusinessOrganizations.mockResolvedValue({
      providers: [
        {
          provider_id: "casdoor",
          enabled: true,
          sync_state: "succeeded",
          systems: [
            {
              system_key: "feishu",
              departments: [
                { id: "681", name: "采购部", external_dept_id: "D023" },
                { id: "682", name: "仓储部", external_dept_id: "D051" },
              ],
            },
            {
              system_key: "erp",
              departments: [{ id: "88", name: "其他系统", external_dept_id: "X" }],
            },
          ],
        },
      ],
    });
    const props = { userId: "billy", namespace, includeDescendants: false, sourceName: "飞书" };
    const view = render(<Values {...props} identity="external_department_id" />);
    const status = screen.getByRole("status");
    const tag = await within(status).findByText("采购部");
    expect(within(status).getByText("仓储部")).toBeInTheDocument();
    expect(status).not.toHaveTextContent("D023");
    fireEvent.click(tag);
    expect(await screen.findByText("D023")).toBeInTheDocument();
    expect(within(status).queryByText(/其他系统/)).not.toBeInTheDocument();
    expect(mocks.getBusinessOrganizations).toHaveBeenCalledWith(
      "billy",
      expect.objectContaining({ providerId: "casdoor", systemKey: "feishu" }),
    );

    view.rerender(<Values {...props} identity="department_id" />);
    expect(await screen.findByText("681")).toBeInTheDocument();
    expect(status).not.toHaveTextContent("682");
    expect(mocks.getBusinessOrganizations).toHaveBeenCalledTimes(1);
  });

  it("can check organization membership before the organization scope is selected", async () => {
    mocks.getUser.mockResolvedValue({ enabled: true, departmentIds: ["child"] });
    mocks.getCachedDepartments.mockResolvedValue([
      { id: "root", name: "苏州公司" },
      { id: "child", name: "采购部", parentId: "root" },
    ]);
    const props = {
      userId: "billy",
      sourceName: "平台用户管理",
      includeDescendants: false,
      namespace: { source: "local" as const, organization_roots: { root: "SZ" } },
    };
    function Preview({ organization }: { organization: boolean }) {
      const result = useDepartmentMatchValues(
        props.userId,
        props.namespace,
        organization ? "organization_id" : "department_id",
        true,
      );
      return <DepartmentMatchValues {...props} result={result} byOrganization={organization} />;
    }
    const view = render(<Preview organization={false} />);
    expect(await screen.findByText("采购部")).toBeInTheDocument();
    view.rerender(<Preview organization />);
    expect(screen.getByText("苏州公司")).toBeInTheDocument();
    expect(mocks.getUser).toHaveBeenCalledTimes(1);
  });

  it("matches the nearest configured organization and reports unmapped memberships", async () => {
    mocks.getUser.mockResolvedValue({ enabled: true, departmentIds: ["child", "another"] });
    mocks.getCachedDepartments.mockResolvedValue([
      { id: "root", name: "集团" },
      { id: "branch", name: "苏州公司", parentId: "root" },
      { id: "child", name: "采购部", parentId: "branch" },
      { id: "another", name: "仓储部" },
    ]);
    render(
      <Values
        sourceName="平台用户管理"
        userId="billy"
        byOrganization
        identity="organization_id"
        includeDescendants={false}
        namespace={{ source: "local", organization_roots: { root: "GROUP", branch: "SZ" } }}
      />,
    );
    expect(await screen.findByText("苏州公司")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("SZ");
    expect(screen.getByRole("status")).not.toHaveTextContent("GROUP");
    expect(
      screen.getByText("knowledgeNetwork.dataPermissionUnmappedDepartments"),
    ).toBeInTheDocument();
  });

  it("uses the external directory hierarchy and the configured organization ID", async () => {
    mocks.getBusinessOrganizations.mockResolvedValue({
      providers: [
        {
          provider_id: "casdoor",
          enabled: true,
          sync_state: "succeeded",
          systems: [
            {
              system_key: "feishu",
              departments: [{ id: "child", name: "采购部", external_dept_id: "D01" }],
            },
          ],
        },
      ],
    });
    mocks.readBusinessDirectory.mockResolvedValue({
      providers: [{ provider_id: "casdoor", organization: "company" }],
      departments: [
        { id: "child", name: "采购部", parent_id: "company" },
        { id: "company", name: "华东公司" },
      ],
    });
    render(
      <Values
        sourceName="飞书"
        userId="billy"
        byOrganization
        identity="organization_id"
        includeDescendants={false}
        namespace={{ ...namespace, organization_roots: { company: "ORG-1" } }}
      />,
    );
    expect(await screen.findByText("华东公司")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("ORG-1");
    expect(screen.getByRole("status")).not.toHaveTextContent("D01");
  });

  it("shows platform departments and switches between ID and code", async () => {
    mocks.getUser.mockResolvedValue({ enabled: true, departmentIds: ["platform-1"] });
    mocks.getCachedDepartments.mockResolvedValue([
      { id: "platform-1", name: "采购部", code: "CG" },
    ]);
    const props = {
      sourceName: "平台用户管理",
      userId: "billy",
      namespace: { source: "local" } as const,
      includeDescendants: true,
    };
    const view = render(<Values {...props} identity="department_id" />);
    const tag = await screen.findByText("采购部");
    fireEvent.focus(tag);
    expect(await screen.findByText("platform-1")).toBeInTheDocument();
    view.rerender(<Values {...props} identity="department_code" />);
    expect(await screen.findByText("CG")).toBeInTheDocument();
    expect(
      screen.getByText("knowledgeNetwork.dataPermissionDepartmentValuesDescendants"),
    ).toBeInTheDocument();
  });

  it("combines the missing field and department hints only while both apply", async () => {
    mocks.getBusinessOrganizations.mockResolvedValue({ providers: [] });
    const props = {
      userId: "billy",
      namespace,
      sourceName: "飞书",
      identity: "external_department_id" as const,
      includeDescendants: false,
    };
    const view = render(
      <Values {...props} fieldHint="knowledgeNetwork.dataPermissionNoDirectField" />,
    );
    expect(
      await screen.findByText("knowledgeNetwork.dataPermissionDepartmentAndFieldMissing"),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("knowledgeNetwork.dataPermissionNoDirectField"),
    ).not.toBeInTheDocument();
    view.rerender(<Values {...props} />);
    expect(
      screen.getByText("knowledgeNetwork.dataPermissionDepartmentValuesEmpty"),
    ).toBeInTheDocument();
    expect(mocks.getBusinessOrganizations).toHaveBeenCalledTimes(1);
  });

  it("distinguishes an empty directory result from a failed request", async () => {
    mocks.getBusinessOrganizations
      .mockResolvedValueOnce({ providers: [] })
      .mockRejectedValueOnce(new Error("unavailable"));
    const view = render(
      <Values
        userId="billy"
        namespace={namespace}
        sourceName="飞书"
        identity="department_id"
        includeDescendants={false}
      />,
    );
    expect(
      await screen.findByText("knowledgeNetwork.dataPermissionDepartmentValuesEmpty"),
    ).toBeInTheDocument();
    view.rerender(
      <Values
        key="another-user"
        userId="another-user"
        namespace={namespace}
        sourceName="飞书"
        identity="department_id"
        includeDescendants={false}
      />,
    );
    expect(
      await screen.findByText("knowledgeNetwork.dataPermissionDepartmentValuesUnavailable"),
    ).toBeInTheDocument();
  });
});
