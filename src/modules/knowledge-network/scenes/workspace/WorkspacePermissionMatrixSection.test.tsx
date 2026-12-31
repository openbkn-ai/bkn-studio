/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { registerExtension, resetExtensionsForTesting } from "@/framework/extension/registry";
import type { PermissionSourceDecision } from "@/modules/system-admin/services/authz.service";

import { WorkspacePermissionMatrixSection } from "./WorkspacePermissionMatrixSection";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  locationState: vi.fn<() => unknown>(),
  effective: vi.fn<(...args: unknown[]) => Promise<Record<string, unknown>[]>>(),
  roles: vi.fn<(...args: unknown[]) => Promise<unknown[]>>(),
  users: vi.fn<(...args: unknown[]) => Promise<unknown[]>>(),
  objectTypes: vi.fn<(...args: unknown[]) => Promise<unknown[]>>(),
  row: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  property: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  sources: vi.fn<(...args: unknown[]) => Promise<PermissionSourceDecision[]>>(),
  actionTypes: vi.fn<(...args: unknown[]) => Promise<unknown[]>>(),
  conceptGroups: vi.fn(),
  riskTypes: vi.fn(),
  metrics: vi.fn<(...args: unknown[]) => Promise<unknown[]>>(),
}));
vi.mock("react-router-dom", () => ({
  useNavigate: () => mocks.navigate,
  useLocation: () => ({
    pathname: "/knowledge-network/workspace/network-1/permissions",
    search: "",
    state: mocks.locationState(),
  }),
}));
vi.mock("@/modules/system-admin", () => ({
  PermissionDirectoryPicker: ({
    onChange,
  }: {
    onChange: (value: string, name: string) => void;
  }) => (
    <button type="button" onClick={() => onChange("dept", "Sales department")}>
      Sales department
    </button>
  ),
}));
vi.mock("@/modules/knowledge-network/services/data-permission.service", () => ({
  getDataPermissionModel: (ref: string) =>
    Promise.resolve({
      object_type_ref: ref,
      properties: { owner_id: { display_name: "Owner ID" } },
    }),
  getPublishedDataPermissions: () =>
    Promise.resolve({
      configuration: { bindings: [], objects: [], templates: [] },
    }),
}));
vi.mock("@/modules/knowledge-network/services/network-schema.service", () => ({
  loadNetworkSchema: () => Promise.resolve({ objectTypes: [], relationTypes: [] }),
}));
vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      values ? `${key}:${JSON.stringify(values)}` : key,
  }),
}));
vi.mock("@/modules/system-admin/services/authz.service", () => ({
  listGrantableRolesForObject: (...args: unknown[]) => mocks.roles(...args),
  listGrantableUsersForObject: (...args: unknown[]) => mocks.users(...args),
  projectNetworkPermissions: (...args: unknown[]) => mocks.effective(...args),
  getNetworkPermissionSources: (...args: unknown[]) => mocks.sources(...args),
}));
vi.mock("@/modules/system-admin/components/ObjectAuthorizeDrawer", () => ({
  ObjectAuthorizeDrawer: ({
    objName,
    objId,
    objectAuthorized,
  }: {
    objName: string;
    objId: string;
    objectAuthorized: boolean;
  }) => (
    <div data-testid="authorization-target">
      {objName}|{objId}|{String(objectAuthorized)}
    </div>
  ),
}));
vi.mock("@/modules/system-admin/services/authorization-registry.service", () => ({
  getAuthorizationRegistry: () => Promise.resolve({ resourceTypes: [] }),
}));
vi.mock("@/modules/knowledge-network/services/object-type.service", () => ({
  listKnowledgeNetworkObjectTypes: (...args: unknown[]) => mocks.objectTypes(...args),
}));
vi.mock("@/modules/knowledge-network/services/relation-type.service", () => ({
  listKnowledgeNetworkRelationTypes: () => Promise.resolve([]),
}));
vi.mock("@/modules/knowledge-network/services/risk-type.service", () => ({
  listKnowledgeNetworkRiskTypes: mocks.riskTypes,
}));
vi.mock("@/modules/knowledge-network/services/concept-group.service", () => ({
  listKnowledgeNetworkConceptGroups: mocks.conceptGroups,
}));
vi.mock("@/modules/knowledge-network/services/row-filter-authorization.service", () => ({
  explainRowFilter: async (...args: unknown[]) => ({
    snapshot: await mocks.row(...args),
    rolePolicies: [],
  }),
}));
vi.mock("@/modules/knowledge-network/services/property-authorization.service", () => ({
  getEffectivePropertySnapshot: (...args: unknown[]) => mocks.property(...args),
}));

beforeEach(() => {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.sources.mockResolvedValue([]);
  mocks.conceptGroups.mockResolvedValue([]);
  mocks.riskTypes.mockResolvedValue([]);
  mocks.metrics.mockResolvedValue([]);
  mocks.actionTypes.mockResolvedValue([]);
  resetExtensionsForTesting();
  registerExtension({
    capability: "kn_action_modeling",
    id: "dynamic-model-test",
    slots: {
      workspacePermissionResourceLoaders: {
        action_type: (...args) => mocks.actionTypes(...args) as never,
        metric: (...args) => mocks.metrics(...args) as never,
      },
    },
  });
  mocks.roles.mockResolvedValue([{ id: "sales", name: "Sales", description: "" }]);
  mocks.users.mockResolvedValue([{ id: "user-1", name: "Awei Zhu", account: "awei" }]);
  mocks.objectTypes.mockResolvedValue([
    { id: "orders", name: "Orders", operations: ["view_detail"] },
    { id: "stock", name: "Stock", operations: ["view_detail"] },
  ]);
  mocks.effective.mockResolvedValue([
    {
      accessorId: "sales",
      accessorType: "role",
      objId: "network-1/orders",
      objType: "object_type",
      objName: "Orders",
      operations: ["view_detail"],
      deniedOperations: [],
      effectiveDecisions: [
        { operation: "view_detail", decision: "allow", basis: "inherited", requires: [] },
      ],
      grants: [
        {
          active: true,
          accessorId: "sales",
          authoritySource: "admin_authz",
          effect: "allow",
          grantId: "grant-1",
          inherited: true,
          operation: "view_detail",
          policySource: "role_permission",
        },
      ],
    },
  ]);
  mocks.row.mockResolvedValue({
    revision: "1",
    availableFields: [{ name: "status", displayName: "Order status", type: "string" }],
    policy: {
      relation: "and",
      conditions: [{ propertyName: "status", operator: "in", values: ["active"] }],
    },
  });
  mocks.property.mockResolvedValue({
    entries: [{ propertyName: "customer_id", level: "masked", source: "manual" }],
  });
});

function renderMatrix(
  fineGrainedAvailable = true,
  fineGrainedStatus?: "not-licensed" | "not-installed" | "unknown",
  metricsAvailable = true,
) {
  render(
    <WorkspacePermissionMatrixSection
      networkId="network-1"
      networkName="Network"
      canAuthorize
      fineGrainedAvailable={fineGrainedAvailable}
      fineGrainedStatus={fineGrainedStatus}
      metricsAvailable={metricsAvailable}
    />,
  );
}
function openObjects() {
  fireEvent.click(screen.getByRole("tab", { name: /objectsTabBase/ }));
}
async function selectRole() {
  fireEvent.click(screen.getByText("knowledgeNetwork.permissionMatrix.subjectTypes.role"));
  fireEvent.click(await screen.findByText("Sales"));
}

describe("WorkspacePermissionMatrixSection", () => {
  it("limits department selection and the department prompt to object types", async () => {
    renderMatrix();
    expect(screen.getByRole("tab", { name: /networkTabBase/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    openObjects();
    const department = "knowledgeNetwork.dataPermissionSubjects.department";
    const prompt = "knowledgeNetwork.permissionMatrix.chooseSubject";
    expect(
      screen.getByText("knowledgeNetwork.permissionMatrix.chooseObjectSubject"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByText(department));
    fireEvent.click(await screen.findByText("Sales department"));
    fireEvent.click(screen.getByRole("tab", { name: /networkTabBase/ }));
    expect(screen.queryByText(department)).not.toBeInTheDocument();
    expect(screen.queryByText("Sales department")).not.toBeInTheDocument();
    expect(screen.getByText(prompt)).toBeInTheDocument();
    expect(await screen.findByText("Awei Zhu")).toBeInTheDocument();
    openObjects();
    expect(screen.getByText(department)).toBeInTheDocument();
  });
  it("restores the object tab when returning from object authorization", () => {
    mocks.locationState.mockReturnValue({
      matrixReturn: {
        networkId: "network-1",
        subject: { type: "department", id: "dept", name: "Sales department" },
        resourcePage: 1,
        resourcePageSize: 10,
        subjectPage: 1,
        search: "",
        subjectSearch: "",
      },
    });
    renderMatrix();
    expect(screen.getByRole("tab", { name: /objectsTabBase/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByText("Sales department")).toBeInTheDocument();
  });
  it("keeps department scopes separate when opening object permissions", async () => {
    const [grant] = await mocks.effective();
    mocks.effective.mockResolvedValue([
      {
        ...grant,
        accessorId: "dept",
        accessorType: "department",
        departmentGrants: [
          { include_descendants: true, operations: ["view_detail"], denied_operations: [] },
        ],
      },
    ]);
    renderMatrix();
    openObjects();
    fireEvent.click(screen.getByText("knowledgeNetwork.dataPermissionSubjects.department"));
    fireEvent.click(await screen.findByText("Sales department"));
    const row = within((await screen.findByText("Orders")).closest("tr")!);
    const buttons = await row.findAllByText("knowledgeNetwork.permissionMatrix.editRows");
    fireEvent.click(buttons[1]);
    expect(mocks.navigate).toHaveBeenCalledWith(
      expect.stringContaining("orders/authorization"),
      expect.objectContaining<Record<string, unknown>>({
        state: expect.objectContaining<Record<string, unknown>>({
          matrixTarget: expect.objectContaining<Record<string, unknown>>({
            descendants: true,
            tab: "row-filter",
            subject: expect.objectContaining<Record<string, unknown>>({
              id: "dept",
              type: "department",
            }),
          }),
        }),
      }),
    );
    expect(mocks.row).not.toHaveBeenCalled();
  });

  it("reads inherited identity rules on demand and opens their department source", async () => {
    const [grant] = await mocks.effective();
    const rule = {
      subject_type: "department",
      subject_id: "dept",
      subject_name: "Sales department",
      include_descendants: true,
      has_rows: true,
      row_scope: "current_user",
      field_count: 1,
      masked_count: 1,
      hidden_count: 0,
    };
    const summary = { row_conditions: 0, field_rules: 0, masked_rules: 0, hidden_rules: 0 };
    mocks.effective
      .mockResolvedValueOnce([
        { ...grant, configurationSummary: { ...summary, automatic: [rule] } },
      ])
      .mockResolvedValueOnce([
        {
          ...grant,
          configurationSummary: {
            ...summary,
            automatic: [
              {
                ...rule,
                groups: [[{ property: "owner_id", identity: "user_id", scope: "current_user" }]],
              },
            ],
          },
        },
      ]);
    mocks.row.mockResolvedValue({ availableFields: [] });
    renderMatrix();
    openObjects();
    fireEvent.click(await screen.findByText("Awei Zhu"));
    const row = within((await screen.findByText("Orders")).closest("tr")!);
    expect(await row.findAllByText(/Sales department/)).toHaveLength(2);
    expect(mocks.row).not.toHaveBeenCalled();
    fireEvent.click(row.getAllByText("knowledgeNetwork.permissionMatrix.viewDetails")[0]);
    expect(await screen.findByText("Owner ID")).toBeInTheDocument();
    expect(
      screen.queryByText("knowledgeNetwork.permissionMatrix.fixedConditions"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("knowledgeNetwork.permissionMatrix.noRowRule"),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("knowledgeNetwork.permissionMatrix.allRows")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("knowledgeNetwork.permissionMatrix.openDepartment"));
    expect(mocks.navigate).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining<Record<string, unknown>>({
        state: expect.objectContaining<Record<string, unknown>>({
          matrixTarget: expect.objectContaining<Record<string, unknown>>({
            descendants: true,
            tab: "row-filter",
          }),
          matrixReturn: expect.objectContaining<Record<string, unknown>>({
            subject: expect.objectContaining<Record<string, unknown>>({ id: "user-1" }),
          }),
        }),
      }),
    );
  });
  it.each(["user", "role"] as const)(
    "keeps the selected %s in its original position",
    async (type) => {
      const subjects = [
        { id: "first", name: "First subject" },
        { id: "second", name: "Second subject" },
      ];
      mocks.users.mockResolvedValue(subjects);
      mocks.roles.mockResolvedValue(subjects);
      mocks.effective.mockResolvedValue([
        {
          accessorId: "second",
          accessorType: type,
          accessorName: "Second subject",
          objId: "network-1/orders",
          objType: "object_type",
          operations: ["view_detail"],
          deniedOperations: [],
          effectiveDecisions: [],
          grants: [],
        },
      ]);

      renderMatrix();
      if (type === "role") {
        fireEvent.click(screen.getByText("knowledgeNetwork.permissionMatrix.subjectTypes.role"));
      }
      const first = await screen.findByRole("button", { name: "First subject" });
      const second = screen.getByRole("button", { name: "Second subject" });
      fireEvent.click(second);
      await waitFor(() => expect(mocks.effective).toHaveBeenCalled());

      expect(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    },
  );
  it.each([
    ["workspaceConceptGroups", "concept_group", "conceptGroups"],
    ["permissionMatrix.riskTypesTabBase", "risk_type", "riskTypes"],
  ] as const)("projects %s by its canonical child ID", async (label, type, loader) => {
    mocks[loader].mockResolvedValue([
      { id: "resource", name: "Model resource", operations: ["view_detail"] },
    ]);
    renderMatrix();
    await selectRole();
    fireEvent.click(screen.getByRole("tab", { name: `knowledgeNetwork.${label}` }));

    await waitFor(() =>
      expect(mocks.effective).toHaveBeenCalledWith(
        "network-1",
        expect.objectContaining<Record<string, unknown>>({ id: "sales", type: "role" }),
        [{ type, id: "network-1/resource" }],
        expect.any(AbortSignal),
      ),
    );
  });

  it("lets delegates open visible resources when platform projection is forbidden", async () => {
    mocks.riskTypes.mockResolvedValue([
      { id: "delay", name: "Delivery delay", operations: ["view_detail"] },
      { id: "hidden", name: "Hidden risk", operations: [] },
    ]);
    mocks.effective.mockRejectedValue(
      Object.assign(new Error("Forbidden"), {
        isAxiosError: true,
        response: { status: 403 },
      }),
    );
    renderMatrix();
    await selectRole();
    fireEvent.click(
      screen.getByRole("tab", { name: "knowledgeNetwork.permissionMatrix.riskTypesTabBase" }),
    );

    expect(
      await screen.findByText("knowledgeNetwork.permissionMatrix.delegatedResourceAccess"),
    ).toBeVisible();
    expect(screen.queryByText("Hidden risk")).not.toBeInTheDocument();
    const row = screen.getByText("Delivery delay").closest("tr")!;
    fireEvent.click(
      within(row).getByRole("button", {
        name: "knowledgeNetwork.permissionMatrix.managePermissions",
      }),
    );
    expect(await screen.findByTestId("authorization-target")).toHaveTextContent(
      "Delivery delay|network-1/delay|true",
    );
    expect(mocks.sources).not.toHaveBeenCalled();
  });

  it("does not request or display metrics when the capability is unavailable", async () => {
    renderMatrix(true, undefined, false);
    await selectRole();
    expect(mocks.metrics).not.toHaveBeenCalled();
    expect(screen.queryByRole("tab", { name: /metricsTabBase/ })).not.toBeInTheDocument();
  });
  it.each(["network-1", "missing-network"])(
    "manages the actual parent source, or hides unknown targets (%s)",
    async (resourceId) => {
      mocks.objectTypes.mockResolvedValue([{ id: "orders", name: "Orders", operations: [] }]);
      mocks.sources.mockResolvedValue([
        {
          operation: "view_detail",
          decision: "allow",
          basis: "inherited",
          steps: [
            {
              resource_type: "knowledge_network",
              resource_id: resourceId,
              matched_grants: [
                {
                  grant_id: "parent-grant",
                  subject_id: "sales",
                  subject_kind: "role",
                  subject_name: "Sales",
                  effect: "allow",
                  operation: "view_detail",
                  object: `knowledge_network:${resourceId}`,
                  management: {
                    kind: "object_grants",
                    can_manage: true,
                    resource_type: "knowledge_network",
                    resource_id: resourceId,
                  },
                },
              ],
            },
          ],
        },
      ]);
      renderMatrix();
      openObjects();
      await selectRole();
      fireEvent.click(
        (await screen.findAllByText("knowledgeNetwork.permissionMatrix.viewSources"))[0],
      );
      await waitFor(() => expect(mocks.sources).toHaveBeenCalled());
      if (resourceId === "network-1") {
        fireEvent.click(await screen.findByText("knowledgeNetwork.permissionMatrix.manageSource"));
        expect(await screen.findByTestId("authorization-target")).toHaveTextContent(
          "Network|network-1|true",
        );
      } else {
        expect(
          screen.queryByText("knowledgeNetwork.permissionMatrix.manageSource"),
        ).not.toBeInTheDocument();
      }
    },
  );
  it.each(["not-licensed", "not-installed"] as const)(
    "labels unavailable fine-grained permissions as Enterprise features (%s)",
    async (status) => {
      renderMatrix(false, status);
      openObjects();
      await selectRole();
      expect(
        (await screen.findAllByText("knowledgeNetwork.permissionMatrix.enterpriseCapability"))
          .length,
      ).toBeGreaterThan(0);
      expect(
        screen.queryByText("knowledgeNetwork.permissionMatrix.viewDetails"),
      ).not.toBeInTheDocument();
      expect(mocks.row).not.toHaveBeenCalled();
      expect(mocks.property).not.toHaveBeenCalled();
    },
  );
  it("shows a single empty message without the fixed conditions table", async () => {
    mocks.row.mockResolvedValue({ availableFields: [] });
    renderMatrix();
    openObjects();
    await selectRole();
    fireEvent.click(
      (await screen.findAllByText("knowledgeNetwork.permissionMatrix.viewDetails"))[0],
    );
    expect(
      await screen.findByText("knowledgeNetwork.permissionMatrix.noRowRule"),
    ).toBeInTheDocument();
    expect(within(screen.getByRole("dialog")).queryByRole("table")).not.toBeInTheDocument();
    expect(
      screen.queryByText("knowledgeNetwork.permissionMatrix.fixedConditions"),
    ).not.toBeInTheDocument();
  });
  it.each([false, true])(
    "summarizes inherited fields and only lists overrides when present (%s)",
    async (override) => {
      mocks.property.mockResolvedValue({
        entries: [],
        decisions: [
          { name: "number", level: "full", source: "object_type" },
          { name: "title", level: "full", source: "object_type" },
          ...(override ? [{ name: "phone", level: "masked", source: "property" }] : []),
        ],
      });
      renderMatrix();
      openObjects();
      await selectRole();
      fireEvent.click(
        (await screen.findAllByText("knowledgeNetwork.permissionMatrix.viewDetails"))[1],
      );
      expect(
        await screen.findByText(
          /inheritedFieldSummary.*"count":2.*propertyAuthorizationLevel.full/,
        ),
      ).toBeInTheDocument();
      const dialog = within(screen.getByRole("dialog"));
      expect(dialog.queryByText("title")).not.toBeInTheDocument();
      if (override) {
        expect(dialog.getByText("phone")).toBeInTheDocument();
      } else {
        expect(dialog.queryByRole("table")).not.toBeInTheDocument();
        expect(
          dialog.queryByPlaceholderText("knowledgeNetwork.permissionMatrix.searchField"),
        ).not.toBeInTheDocument();
      }
    },
  );
  it("stops showing loading text after row detail fails and allows retry", async () => {
    mocks.row.mockRejectedValueOnce(new Error("bad request"));
    renderMatrix();
    openObjects();
    await selectRole();
    fireEvent.click(
      (await screen.findAllByText("knowledgeNetwork.permissionMatrix.viewDetails"))[0],
    );
    await screen.findAllByText("knowledgeNetwork.permissionMatrix.detailFailed");
    expect(
      screen.queryByText("knowledgeNetwork.permissionMatrix.detailLoading"),
    ).not.toBeInTheDocument();
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "knowledgeNetwork.permissionMatrix.retry",
      }),
    );
    expect(await screen.findByText("Order status")).toBeInTheDocument();
  });
  it.each([true, false])(
    "shows each configured field once and keeps the department source (effective result: %s)",
    async (available) => {
      const [grant] = await mocks.effective();
      const rule = {
        subject_type: "department",
        subject_id: "dept",
        subject_name: "Sales department",
        has_rows: false,
        field_count: 1,
        masked_count: 1,
        hidden_count: 0,
        columns: { owner_id: "masked" },
      };
      mocks.effective.mockResolvedValue([
        {
          ...grant,
          configurationSummary: {
            row_conditions: 0,
            field_rules: 0,
            masked_rules: 0,
            hidden_rules: 0,
            automatic: [rule],
          },
        },
      ]);
      if (available) {
        mocks.property.mockResolvedValue({
          entries: [],
          decisions: [
            {
              name: "owner_id",
              displayName: "Owner ID",
              level: "none",
              source: "property",
              origins: [{ kind: "department", subject_id: "dept" }],
            },
          ],
        });
      } else {
        mocks.property.mockRejectedValue(new Error("Unavailable"));
      }
      renderMatrix();
      openObjects();
      fireEvent.click(await screen.findByText("Awei Zhu"));
      const row = within((await screen.findByText("Orders")).closest("tr")!);
      fireEvent.click(
        (await row.findAllByText("knowledgeNetwork.permissionMatrix.viewDetails"))[1],
      );
      const dialog = within(screen.getByRole("dialog"));
      expect(await dialog.findByText("Owner ID")).toBeInTheDocument();
      expect(
        dialog.getByText("knowledgeNetwork.permissionMatrix.openDepartment"),
      ).toBeInTheDocument();
      expect(
        dialog.getByText(
          available
            ? "knowledgeNetwork.propertyAuthorizationLevel.none"
            : "knowledgeNetwork.propertyAuthorizationLevel.masked",
        ),
      ).toBeInTheDocument();
    },
  );

  it("loads effective fields independently of row rules and displays business names", async () => {
    mocks.row.mockImplementation(() => new Promise(() => {}));
    mocks.property.mockResolvedValue({
      entries: [],
      decisions: [
        {
          name: "phone",
          displayName: "Contact phone",
          level: "masked",
          source: "property",
          origins: [{ kind: "department", subject_id: "dept" }],
        },
      ],
    });
    renderMatrix();
    openObjects();
    await selectRole();
    fireEvent.click(
      (await screen.findAllByText("knowledgeNetwork.permissionMatrix.viewDetails"))[1],
    );
    expect(await screen.findByText("Contact phone")).toBeInTheDocument();
    const field = within(screen.getByText("Contact phone").closest("tr")!);
    expect(
      field.getByText("knowledgeNetwork.propertyAuthorizationLevel.masked"),
    ).toBeInTheDocument();
    expect(
      field.getByText(/knowledgeNetwork\.propertyAuthorizationSource\.department/),
    ).toBeInTheDocument();
    fireEvent.mouseDown(within(screen.getByRole("dialog")).getByRole("combobox"));
    expect(
      await screen.findByText("knowledgeNetwork.propertyAuthorizationLevel.schema"),
    ).toBeInTheDocument();
    expect(mocks.row).not.toHaveBeenCalled();
    expect(mocks.property).toHaveBeenCalledWith(
      expect.objectContaining<Record<string, unknown>>({ id: "sales", type: "role" }),
      "network-1/orders",
      expect.objectContaining<Record<string, unknown>>({ skipErrorToast: true }),
    );
  });
  it("shows page configuration counts without fetching full row or field details", async () => {
    const [grant] = await mocks.effective();
    mocks.effective.mockResolvedValue([
      {
        ...grant,
        configurationSummary: {
          row_policies: 1,
          row_conditions: 2,
          field_rules: 3,
          masked_rules: 1,
          hidden_rules: 2,
        },
      },
    ]);
    renderMatrix();
    openObjects();
    await selectRole();
    expect(await screen.findByText(/permissionMatrix.rowRuleCount.*"count":2/)).toBeInTheDocument();
    expect(
      await screen.findByText(/permissionMatrix.fieldSummary.*"masked":1/),
    ).toBeInTheDocument();
    expect(mocks.row).not.toHaveBeenCalled();
    expect(mocks.property).not.toHaveBeenCalled();
  });
  it("keeps row and field columns visible when the capability is unavailable", async () => {
    renderMatrix(false);
    openObjects();
    await selectRole();
    expect(
      screen.getByRole("columnheader", { name: "knowledgeNetwork.permissionMatrix.rowScope" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("columnheader", { name: "knowledgeNetwork.permissionMatrix.fieldScope" }),
    ).toBeInTheDocument();
    expect(
      (await screen.findAllByText("knowledgeNetwork.permissionMatrix.capabilityUnavailable"))
        .length,
    ).toBeGreaterThan(0);
    expect(mocks.row).not.toHaveBeenCalled();
  });
  it("bounds projection to ten resources and aborts it when switching tabs", async () => {
    mocks.objectTypes.mockResolvedValue(
      Array.from({ length: 21 }, (_value, index) => ({
        id: `object-${index}`,
        name: `Object ${index}`,
        operations: ["view_detail"],
      })),
    );
    renderMatrix();
    openObjects();
    await selectRole();
    await waitFor(() => expect(mocks.effective).toHaveBeenCalled());
    const call = mocks.effective.mock.calls.at(-1)!;
    expect(call[2]).toHaveLength(10);
    expect(mocks.row).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("tab", { name: /networkTab/ }));
    await waitFor(() => expect((call[3] as AbortSignal).aborted).toBe(true));
  });
  it("shows object operations, row scope and field scope in one object-permission table", async () => {
    renderMatrix();
    openObjects();
    await selectRole();
    expect(await screen.findByText("Orders")).toBeInTheDocument();
    expect(screen.getByText("Stock")).toBeInTheDocument();
    expect(mocks.row).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByText("knowledgeNetwork.permissionMatrix.viewDetails")[0]);
    expect(await screen.findByText("Order status")).toBeInTheDocument();
    expect(await screen.findByText("active")).toBeInTheDocument();
  });
  it("uses the selected subject to request server-computed effective permissions", async () => {
    renderMatrix();
    openObjects();
    await selectRole();
    await waitFor(() =>
      expect(mocks.effective).toHaveBeenCalledWith(
        "network-1",
        expect.objectContaining<Record<string, unknown>>({ id: "sales", type: "role" }),
        [
          { type: "object_type", id: "network-1/orders" },
          { type: "object_type", id: "network-1/stock" },
        ],
        expect.any(AbortSignal),
      ),
    );
  });
  it("keeps network, action type, and metric permissions in separate resource tabs", () => {
    renderMatrix();
    expect(screen.getByRole("tab", { name: /networkTabBase/ })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /actionsTabBase/ })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /metricsTabBase/ })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: /rowsTab/ })).not.toBeInTheDocument();
  });
});

describe("WorkspacePermissionMatrixSection without the Dynamic Model", () => {
  it("offers no action type or metric tab and reads neither", async () => {
    resetExtensionsForTesting();
    renderMatrix();

    await waitFor(() => expect(mocks.objectTypes).toHaveBeenCalled());
    expect(screen.queryByRole("tab", { name: /actionsTabBase/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: /metricsTabBase/ })).not.toBeInTheDocument();
    expect(mocks.actionTypes).not.toHaveBeenCalled();
    expect(mocks.metrics).not.toHaveBeenCalled();
  });

  it("with it, reads action types and lists their rows as authorizable by their operations", async () => {
    mocks.actionTypes.mockResolvedValue([
      { id: "notify", name: "Notify", operations: ["view_detail"] },
    ]);
    renderMatrix();

    await waitFor(() => expect(mocks.actionTypes).toHaveBeenCalledWith("network-1"));
    expect(screen.getByRole("tab", { name: /actionsTabBase/ })).toBeInTheDocument();
  });
});
