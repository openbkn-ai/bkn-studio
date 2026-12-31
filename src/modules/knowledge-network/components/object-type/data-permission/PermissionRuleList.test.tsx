/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

// Copyright openbkn.ai
// Licensed under the OpenBKN License. See LICENSE for the full text.

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BaseAuthorizationChange } from "../../../services/data-permission.service";
import { DataPermissionPanel } from "./DataPermissionPanel";
import { PermissionRuleList, type PermissionListRow } from "./PermissionRuleList";
import { RowRelationPathPreview } from "./RowRelationRecommendationList";

const mocks = vi.hoisted(() => ({
  listRows: vi.fn(),
  patchRows: vi.fn(),
  confirm: vi.fn<(options: { title: string; onOk: () => void }) => void>(),
  applyAuthorization: vi.fn<(change: BaseAuthorizationChange) => Promise<unknown>>(),
  rowScope: vi.fn(),
  published: vi.fn<() => unknown>(),
  maskable: false,
  failModel: false,
  existingColumns: undefined as { properties: { code: string } } | undefined,
  departments: vi.fn(),
  recommendations: vi.fn(),
  existingRow: false,
}));
vi.mock("../../../services/data-permission.service", () => {
  const configuration = () =>
    mocks.existingRow
      ? {
          objects: [
            {
              object_type_ref: "kn/obj",
              model_version: "v1",
              namespace: { source: "local" },
              dimensions: {
                owner: {
                  property: "code",
                  type: "string",
                  identity: "user_id",
                  relation_path: {
                    start_object_type_id: "supplier",
                    start_property: "user_id",
                    start_type: "string",
                    version: "verified",
                    edges: [{ relation_type_id: "link", direction: "forward" }],
                  },
                },
              },
            },
          ],
          templates: [
            {
              id: "prior",
              name: "Prior",
              rows: { groups: [[{ dimension: "owner", scope: "current_user" }]] },
            },
          ],
          bindings: [
            {
              id: "existing-user",
              template_id: "prior",
              object_type_refs: ["kn/obj"],
              subject: { type: "user", id: "user" },
            },
          ],
        }
      : {
          objects: [
            {
              object_type_ref: "kn/obj",
              model_version: "v1",
              namespace: { source: "local", organization_roots: { dept: "org" } },
              dimensions: {},
            },
          ],
          templates: mocks.existingColumns
            ? [{ id: "prior", name: "Prior", columns: mocks.existingColumns }]
            : [],
          bindings: mocks.existingColumns
            ? [
                {
                  id: "existing-dept",
                  template_id: "prior",
                  object_type_refs: ["kn/obj"],
                  subject: { type: "department", id: "dept", descendants: true },
                  namespace: { source: "local" },
                },
              ]
            : [],
        };
  return {
    getDataPermissionDraft: () =>
      Promise.resolve({
        draft_revision: 1,
        published_revision: 1,
        configuration: configuration(),
      }),
    applyBaseAuthorization: mocks.applyAuthorization,
    getEffectiveRowScope: mocks.rowScope,
    getPublishedDataPermissions: () =>
      mocks.published() ?? { published_revision: 1, configuration: configuration() },
    getDataPermissionModel: (ref: string) => {
      if (mocks.failModel) return Promise.reject(new Error("Model unavailable"));
      return Promise.resolve({
        object_type_ref: ref,
        published: true,
        model_version: "v1",
        properties:
          ref === "kn/supplier"
            ? {
                user_id: {
                  display_name: "Supplier owner ID",
                  type: "string",
                  exact_filterable: true,
                },
              }
            : {},
        all_properties: {
          code: { display_name: "Code", type: "string", maskable: mocks.maskable },
          name: { display_name: "Name", type: "string", maskable: false },
        },
      });
    },
  };
});
vi.mock("./useDepartmentMatchValues", () => ({ useDepartmentMatchValues: mocks.departments }));
vi.mock("./row-permission-recommendations", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./row-permission-recommendations")>()),
  findRowRelationRecommendations: mocks.recommendations,
}));
vi.mock("../../../services/network-schema.service", () => ({
  loadNetworkSchema: () => Promise.resolve({ objectTypes: [], relationTypes: [] }),
}));
vi.mock("../../../services/row-filter-authorization.service", () => ({
  listObjectRowPolicies: mocks.listRows,
  patchRowFilterPolicy: mocks.patchRows,
}));
vi.mock("../../../services/property-authorization.service", () => ({
  listObjectPropertyGrants: vi.fn().mockResolvedValue({ entries: [], total: 0 }),
  patchPropertyGrants: vi.fn(),
}));
vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({
    runtimeConfig: { currentUser: { id: "admin", name: "Administrator" } },
    modal: { confirm: mocks.confirm },
  }),
}));
vi.mock("@/modules/system-admin", () => ({
  useBaseOperationChoices: () => [],
  PermissionRecipientLabel: ({ subject }: { subject: { id: string } }) => <span>{subject.id}</span>,
  GrantableUserPicker: () => null,
  GrantableRolePicker: () => null,
}));
const t = (key: string) => key;
vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t }),
}));
const automatic: PermissionListRow = {
  id: "auto",
  subjectType: "department",
  subjectId: "dept",
  subject: "Warehouse team",
  rule: "Current department",
  dataRules: [
    {
      label: "warehouse_code",
      result: "Allow",
      source: "Department",
      actor: "admin",
      grantId: "binding-1",
    },
  ],
  actions: null,
};
describe("PermissionRuleList", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.existingColumns = undefined;
    mocks.existingRow = false;
    mocks.failModel = false;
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
    mocks.listRows.mockResolvedValue({
      total: 1,
      entries: [
        {
          subject: { type: "user", id: "manual-user" },
          objectTypeRef: "kn/obj",
          revision: "3",
          availableFields: [],
          policy: {
            relation: "and",
            conditions: [{ propertyName: "region", operator: "in", values: ["East"] }],
          },
        },
      ],
    });
  });
  it("reports unsaved direct department grants before the member scope changes", async () => {
    const onDirtyChange = vi.fn();
    const beforeChange = vi.fn();
    const selectSubject = vi.fn();
    const departmentPanel = (descendants: boolean) => (
      <DataPermissionPanel
        section="base"
        objectTypeRef="kn/obj"
        canWrite
        users={[]}
        roles={[]}
        manualRows={[]}
        manualRevision={0}
        canWriteManualUser
        canWriteManualRole
        onEditManual={vi.fn()}
        onAddManual={vi.fn()}
        onDirtyChange={onDirtyChange}
        discardNonce={0}
        workspace={{
          recipient: { type: "department", id: "dept", descendants },
          subjectKind: "department",
          onlyGranted: false,
          editing: true,
          onEdit: vi.fn(),
          onFinish: vi.fn(),
          renderLayout: (_, content) => content,
          beforeChange,
          baseLevel: "none",
          decisions: new Map(),
          onReset: vi.fn(),
          onBaseSaved: vi.fn(),
          onColumnSaved: vi.fn(),
        }}
        manualBase={{
          ready: true,
          dirty: true,
          operationLabel: (key) => key,
          viewBinding: vi.fn(),
          selectSubject,
          results: <span>Current permissions</span>,
          controls: <span>Department operations</span>,
          canSubmit: true,
          busy: false,
          submit: vi.fn(),
        }}
      />
    );
    const view = render(departmentPanel(false));
    const drawer = await screen.findByRole("dialog");
    expect(await within(drawer).findByText("Department operations")).toBeVisible();
    expect(within(drawer).queryByText("Current permissions")).toBeNull();
    expect(screen.getByText("Current permissions").closest('[role="dialog"]')).toBeNull();
    await waitFor(() => expect(onDirtyChange).toHaveBeenLastCalledWith(true));
    view.rerender(departmentPanel(true));
    await waitFor(() =>
      expect(selectSubject).toHaveBeenLastCalledWith({
        type: "department",
        id: "dept",
        descendants: true,
      }),
    );
    expect(screen.getByRole("dialog")).toBe(drawer);
    fireEvent.click(within(drawer).getByRole("button", { name: "common.cancel" }));
    expect(beforeChange).toHaveBeenCalledWith(expect.any(Function));
  });

  const rowPanel = (editing: boolean, manualRevision = 0) => (
    <DataPermissionPanel
      section="row"
      objectTypeRef="kn/obj"
      canWrite
      users={[]}
      roles={[]}
      manualRows={[]}
      manualRevision={manualRevision}
      canWriteManualUser
      canWriteManualRole
      onEditManual={vi.fn()}
      onAddManual={vi.fn()}
      onDirtyChange={vi.fn()}
      discardNonce={0}
      workspace={{
        recipient: { type: "user", id: "user" },
        subjectKind: "user",
        onlyGranted: false,
        editing,
        onEdit: vi.fn(),
        onFinish: vi.fn(),
        renderLayout: (_, content) => content,
        beforeChange: (next) => next(),
        baseLevel: "full",
        decisions: new Map(),
        onReset: vi.fn(),
        onBaseSaved: vi.fn(),
        onColumnSaved: vi.fn(),
      }}
      manualData={{
        canEdit: true,
        selectSubject: vi.fn(),
        beforeChange: vi.fn(),
        controls: (_, resultOnly, emptyState) => (resultOnly ? emptyState : null),
        canSubmit: false,
        busy: false,
        submit: vi.fn(),
      }}
    />
  );

  it("shows the empty configuration without previewing records on selection or editing", async () => {
    const view = render(rowPanel(false));
    const empty = "knowledgeNetwork.rowFilterNoRuleSources";
    expect(await screen.findByText(empty)).toBeVisible();
    expect(screen.getByText("knowledgeNetwork.dataPermissionConfiguredRowRules")).toBeVisible();
    view.rerender(rowPanel(true));
    expect(await screen.findByRole("dialog")).toBeVisible();
    view.rerender(rowPanel(false, 1));
    expect(screen.getByText(empty)).toBeVisible();
    expect(mocks.rowScope).not.toHaveBeenCalled();
  });

  it("shows the selected subject's saved matching rule without previewing records", async () => {
    mocks.existingRow = true;
    render(rowPanel(false));
    expect(await screen.findByText("Supplier owner ID")).toBeVisible();
    expect(screen.getByText("supplier")).toBeVisible();
    expect(screen.getByText("knowledgeNetwork.dataPermissionMatchEquals")).toBeVisible();
    expect(screen.getByText("knowledgeNetwork.dataPermissionViewer")).toBeVisible();
    expect(
      screen.getByText("knowledgeNetwork.dataPermissionViewerFieldNames.userId"),
    ).toBeVisible();
    expect(screen.queryByText("knowledgeNetwork.rowFilterNoRuleSources")).toBeNull();
    expect(mocks.rowScope).not.toHaveBeenCalled();
  });

  const openRowMatch = async () => {
    mocks.departments.mockReturnValue([]);
    const path = {
      reason: "savedPath",
      sourceLabel: "Owner",
      steps: [
        {
          id: "link",
          name: "Link",
          from: "supplier",
          to: "obj",
          fromProperty: "id",
          toProperty: "code",
        },
      ],
      dimension: {
        property: "code",
        type: "string",
        identity: "user_id",
        relation_path: {
          start_object_type_id: "supplier",
          start_property: "user_id",
          start_type: "string",
          version: "verified",
          edges: [{ relation_type_id: "link", direction: "forward" }],
        },
      },
    };
    mocks.recommendations.mockResolvedValue({ recommendations: [path] });
    render(rowPanel(true));
    const drawer = within(await screen.findByRole("dialog"));
    const key = "knowledgeNetwork.dataPermission";
    const mode = await drawer.findByRole("radio", { name: key + "IdentityConditions" });
    const save = drawer.getByRole("button", { name: key + "ConfirmAuthorization" });
    if (mocks.existingRow) {
      expect(await drawer.findByText(key + "PermissionMatch")).toBeVisible();
      return { drawer, key, save, path };
    }
    fireEvent.click(mode);
    expect(await drawer.findByText(key + "NoDepartmentEffect")).toBeVisible();
    expect(save).toBeDisabled();
    expect(drawer.queryByText(key + "UseRecommendedPath")).toBeNull();
    fireEvent.click(drawer.getByText(key + "SwitchToSelf"));
    return { drawer, key, save, path };
  };

  it("reopens a user's saved identity rule with the related object's field label", async () => {
    mocks.existingRow = true;
    const { drawer, save } = await openRowMatch();
    expect(await drawer.findByText("Supplier owner ID")).toBeVisible();
    expect(save).toBeDisabled();
    expect(mocks.recommendations).not.toHaveBeenCalled();
  });

  it("waits for the lookup before displaying the matching form and ignores a late result after a scope change", async () => {
    let resolveSearch!: (value: { recommendations: unknown[] }) => void;
    const search = new Promise<{ recommendations: unknown[] }>((resolve) => {
      resolveSearch = resolve;
    });
    mocks.recommendations.mockReturnValueOnce(search);
    const { drawer, key, path } = await openRowMatch();
    expect(await drawer.findByText(key + "PathSearchLoading")).toBeVisible();
    expect(drawer.queryByText(key + "PermissionMatch")).toBeNull();
    expect(drawer.queryByText(key + "RecordFieldPlaceholder")).toBeNull();
    fireEvent.click(drawer.getByRole("radio", { name: key + "RowScopes.direct_departments" }));
    await act(() => {
      resolveSearch({ recommendations: [path] });
      return search;
    });
    expect(drawer.getByText(key + "NoDepartmentEffect")).toBeVisible();
    expect(drawer.queryByText(key + "Viewer")).toBeNull();
  });

  it("leaves the form empty until a match is chosen when results are missing or ambiguous", async () => {
    mocks.recommendations.mockResolvedValueOnce({ recommendations: [], emptyReason: "noField" });
    const { drawer, key, save, path } = await openRowMatch();
    expect(await drawer.findByText(key + "NoMatchHint")).toBeVisible();
    expect(drawer.getByText(key + "RecordFieldPlaceholder")).toBeVisible();
    expect(save).toBeDisabled();
    mocks.recommendations.mockResolvedValueOnce({
      recommendations: [
        path,
        {
          ...path,
          sourceLabel: "Creator",
          dimension: {
            ...path.dimension,
            relation_path: { ...path.dimension.relation_path, start_property: "creator_id" },
          },
        },
      ],
    });
    fireEvent.click(drawer.getByRole("radio", { name: key + "RowScopes.direct_departments" }));
    fireEvent.click(drawer.getByText(key + "SwitchToSelf"));
    const select = await drawer.findByRole("combobox", { name: key + "SelectSuggestion" });
    expect(save).toBeDisabled();
    fireEvent.mouseDown(select);
    fireEvent.click(await screen.findByText(/Link · supplier · Creator/));
    expect(drawer.getByText(key + "Viewer")).toBeVisible();
    expect(save).toBeEnabled();
  });

  it("restores the first match after removing a blank condition", async () => {
    const { drawer, key, save } = await openRowMatch();
    await drawer.findByText(key + "Viewer");
    fireEvent.click(drawer.getByText(key + "AddMatchingCondition"));
    expect(drawer.getByText(key + "MatchAll")).toBeVisible();
    expect(drawer.getByText(key + "ChooseRecordField")).toBeVisible();
    expect(drawer.queryByText(key + "FinishConditions")).toBeNull();
    expect(drawer.getByRole("button", { name: "common.collapse" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(save).toBeDisabled();
    fireEvent.click(drawer.getAllByRole("button", { name: "common.delete" })[1]);
    expect(drawer.getByText(key + "Viewer")).toBeVisible();
    expect(save).toBeEnabled();
  });

  it("edits a second condition inline and saves both matches together", async () => {
    const { drawer, key, save, path } = await openRowMatch();
    await drawer.findByText(key + "Viewer");
    fireEvent.click(drawer.getByText(key + "AddMatchingCondition"));
    expect(drawer.queryByText(key + "AddRuleGroup")).toBeNull();
    expect(drawer.queryByText(key + "ConfigureDimension")).toBeNull();
    expect(drawer.getByText(key + "RecordFieldPlaceholder")).toBeVisible();
    expect(save).toBeDisabled();
    mocks.departments.mockReturnValue([{ name: "Sales", value: "dept" }]);
    mocks.recommendations.mockResolvedValueOnce({
      recommendations: [
        {
          ...path,
          sourceLabel: "Department",
          dimension: {
            ...path.dimension,
            identity: "department_id",
            relation_path: {
              ...path.dimension.relation_path,
              start_property: "dept_id",
              version: "dept-v1",
            },
          },
        },
      ],
    });
    fireEvent.mouseDown(drawer.getByRole("combobox", { name: key + "ConditionScope" }));
    fireEvent.click(await screen.findByText(key + "RowScopes.direct_departments"));
    expect(await drawer.findByText(key + "Viewer")).toBeVisible();
    expect(save).toBeEnabled();
    expect(drawer.getAllByText("Link")).toHaveLength(2);
    expect(drawer.getByText("Owner")).toBeVisible();
    expect(drawer.getByText(key + "ViewerFieldNames.userId")).toBeVisible();
    fireEvent.click(drawer.getByRole("button", { name: "common.edit" }));
    expect(await drawer.findByText("Supplier owner ID")).toBeVisible();
    expect(drawer.getByText("Department")).toBeVisible();
    expect(drawer.getByText(key + "ViewerFieldNames.departmentId")).toBeVisible();
    fireEvent.click(drawer.getByRole("button", { name: "common.collapse" }));
    expect(drawer.queryByText(key + "ViewerIdentity")).toBeNull();
    expect(drawer.getAllByText(key + "Viewer")).toHaveLength(2);
    expect(drawer.getAllByRole("button", { name: "common.edit" })).toHaveLength(2);
    expect(save).toBeEnabled();
    mocks.applyAuthorization.mockReturnValueOnce(new Promise(() => {}));
    fireEvent.click(save);
    const change = mocks.applyAuthorization.mock.calls[0][0];
    const groups = change.template!.rows!.groups!;
    expect(groups).toHaveLength(1);
    expect(groups[0].map((item: { scope: string }) => item.scope)).toEqual([
      "current_user",
      "direct_departments",
    ]);
    expect(
      groups[0].map(
        (item: { dimension: string }) =>
          change.mapping!.dimensions[item.dimension].relation_path!.start_property,
      ),
    ).toEqual(["user_id", "dept_id"]);
  });

  it("shows each hop in lookup order and keeps a single pair of matching fields", () => {
    render(
      <RowRelationPathPreview
        steps={[
          {
            id: "a",
            name: "Supplies",
            from: "Supplier",
            to: "Contract",
            fromProperty: "id",
            toProperty: "supplier_id",
          },
          {
            id: "b",
            name: "Generates",
            from: "Contract",
            to: "Order",
            fromProperty: "id",
            toProperty: "contract_id",
          },
          {
            id: "c",
            name: "Contains",
            from: "Order",
            to: "Line",
            fromProperty: "id",
            toProperty: "order_id",
          },
        ]}
        objectName={(id) => id}
        fieldName={(_, property) => property}
        recordField={<span>Owner ID</span>}
        viewer="User"
        identityField={<span>User ID</span>}
        operator="="
      />,
    );
    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(4);
    expect(rows[0]).toHaveTextContent("Line");
    expect(rows[1]).toHaveTextContent("Containsorder_id = idOrder");
    expect(rows[2]).toHaveTextContent("Generatescontract_id = idContract");
    expect(rows[3]).toHaveTextContent("Suppliessupplier_id = idSupplier");
    expect(screen.getByText("Owner ID")).toBeVisible();
    expect(screen.getByText("User ID")).toBeVisible();
  });

  it("fills a unique path and protects edits when changing scope", async () => {
    const { drawer, key, save } = await openRowMatch();
    expect(await drawer.findByText(key + "Viewer")).toBeVisible();
    expect(drawer.getByText(key + "ActualEffect")).toBeVisible();
    expect(drawer.queryByText(key + "ConfigurationMode")).toBeNull();
    expect(drawer.queryByText(key + "UseRecommendedPath")).toBeNull();
    expect(save).toBeEnabled();
    const department = drawer.getByRole("radio", { name: key + "RowScopes.direct_departments" });
    fireEvent.click(department);
    expect(drawer.queryByText(key + "Viewer")).toBeNull();
    expect(save).toBeDisabled();
    fireEvent.click(drawer.getByText(key + "SwitchToSelf"));
    await drawer.findByText(key + "Viewer");
    expect(drawer.getByText("Link")).toBeVisible();
    expect(drawer.getByText("obj")).toBeVisible();
    expect(drawer.getByText("supplier")).toBeVisible();
    expect(drawer.getByText("Code = id")).toBeVisible();
    expect(drawer.getByText(key + "ViewerIdentity")).toBeVisible();
    expect(drawer.getByText(key + "ViewerFields.userId")).toBeVisible();
    expect(drawer.getByText(key + "MatchEquals")).toBeVisible();
    expect(drawer.getByText(key + "Viewer")).toBeVisible();
    expect(drawer.queryByText(key + "FieldObject")).toBeNull();
    fireEvent.click(drawer.getByText(key + "ChangePath"));
    expect(drawer.getByText(key + "FieldObject")).toBeVisible();
    fireEvent.mouseDown(drawer.getByRole("combobox", { name: key + "FieldObject" }));
    fireEvent.click(await screen.findByText("obj（" + key + "CurrentObject）"));
    expect(save).toBeDisabled();
    fireEvent.click(drawer.getByRole("radio", { name: key + "RowScopes.direct_departments" }));
    expect(mocks.confirm).toHaveBeenCalledWith(
      expect.objectContaining({ title: key + "ScopeChangeTitle" }),
    );
    expect(save).toBeDisabled();
    act(() => mocks.confirm.mock.calls[0][0].onOk());
    expect(save).toBeDisabled();
    expect(drawer.getByText(key + "NoDepartmentEffect")).toBeVisible();
  });

  it.each(["user", "role"] as const)(
    "edits %s column permissions without a notice about another role's rules",
    async (type) => {
      const submit = vi.fn();
      const controls = vi.fn(() => <span>Direct property access</span>);
      mocks.published.mockReturnValueOnce({
        published_revision: 1,
        configuration: {
          objects: [],
          templates: [{ id: "existing", columns: { properties: { code: "full" } } }],
          bindings: [
            {
              id: "bound",
              template_id: "existing",
              object_type_refs: ["kn/obj"],
              subject: { type: "role", id: "another-role" },
            },
          ],
        },
      });
      render(
        <DataPermissionPanel
          section="column"
          objectTypeRef="kn/obj"
          canWrite
          users={[]}
          roles={[]}
          manualRows={[]}
          manualRevision={0}
          canWriteManualUser
          canWriteManualRole
          onEditManual={vi.fn()}
          onAddManual={vi.fn()}
          onDirtyChange={vi.fn()}
          discardNonce={0}
          workspace={{
            recipient: { type, id: "subject" },
            subjectKind: type,
            onlyGranted: false,
            editing: true,
            onEdit: vi.fn(),
            onFinish: vi.fn(),
            renderLayout: (_, content) => content,
            beforeChange: vi.fn(),
            baseLevel: "full",
            decisions: new Map(),
            onReset: vi.fn(),
            onBaseSaved: vi.fn(),
            onColumnSaved: vi.fn(),
          }}
          manualData={{
            canEdit: true,
            selectSubject: vi.fn(),
            beforeChange: vi.fn(),
            controls,
            canSubmit: true,
            busy: false,
            submit,
          }}
        />,
      );
      const drawer = within(await screen.findByRole("dialog"));
      expect(await drawer.findByText("Direct property access")).toBeVisible();
      expect(drawer.queryByRole("radio")).toBeNull();
      expect(drawer.queryByRole("alert")).toBeNull();
      expect(
        drawer.queryByRole("button", { name: "knowledgeNetwork.dataPermissionViewGrants" }),
      ).toBeNull();
      expect(controls).toHaveBeenCalledWith(undefined, false);
      fireEvent.click(
        drawer.getByRole("button", { name: "knowledgeNetwork.dataPermissionConfirmAuthorization" }),
      );
      expect(submit).toHaveBeenCalledOnce();
      expect(mocks.applyAuthorization).not.toHaveBeenCalled();
    },
  );

  it.each(["new", "other role", "existing", "clear"])(
    "handles department column permissions: %s",
    async (scenario) => {
      if (scenario === "existing" || scenario === "clear") {
        mocks.existingColumns = { properties: { code: "full" } };
      }
      if (scenario === "other role") {
        mocks.published.mockReturnValueOnce({
          published_revision: 1,
          configuration: {
            objects: [],
            templates: [
              { id: "other-template", name: "Other", columns: { properties: { code: "full" } } },
            ],
            bindings: [
              {
                id: "other-binding",
                template_id: "other-template",
                object_type_refs: ["kn/obj"],
                subject: { type: "role", id: "other-role" },
              },
            ],
          },
        });
      }
      mocks.applyAuthorization.mockReturnValueOnce(new Promise(() => {}));
      mocks.maskable = false;
      const panel = (maskRevision: number) => (
        <DataPermissionPanel
          section="column"
          maskRevision={maskRevision}
          objectTypeRef="kn/obj"
          canWrite
          users={[]}
          roles={[]}
          manualRows={[]}
          manualRevision={0}
          canWriteManualUser
          canWriteManualRole
          onEditManual={vi.fn()}
          onAddManual={vi.fn()}
          onDirtyChange={vi.fn()}
          discardNonce={0}
          workspace={{
            recipient: { type: "department", id: "dept", descendants: true },
            subjectKind: "department",
            onlyGranted: false,
            editing: true,
            onEdit: vi.fn(),
            onFinish: vi.fn(),
            renderLayout: (_, content) => content,
            beforeChange: vi.fn(),
            baseLevel: "full",
            decisions: new Map(),
            onReset: vi.fn(),
            onBaseSaved: vi.fn(),
            onColumnSaved: vi.fn(),
          }}
        />
      );
      const view = render(panel(0));
      const drawer = within(await screen.findByRole("dialog"));
      const level = await drawer.findByRole("combobox", { name: /Code · .*dataPermissionLevel/ });
      const row = within(level.closest("tr")!);
      if (!mocks.existingColumns)
        expect(
          row.getByText("knowledgeNetwork.propertyAuthorizationSource.no_direct"),
        ).toBeVisible();
      expect(row.getByText("knowledgeNetwork.dataPermissionPerMember")).toBeVisible();
      expect(
        row.getByText("knowledgeNetwork.propertyAuthorizationMaskState.missing"),
      ).toBeVisible();
      mocks.maskable = true;
      mocks.failModel = true;
      view.rerender(panel(1));
      expect(
        await drawer.findByText("knowledgeNetwork.propertyAuthorizationMaskRefreshFailed"),
      ).toBeVisible();
      mocks.failModel = false;
      fireEvent.click(drawer.getByRole("button", { name: "common.retry" }));
      expect(
        await row.findByText("knowledgeNetwork.propertyAuthorizationMaskState.configured"),
      ).toBeVisible();
      expect(drawer.queryByText("knowledgeNetwork.dataPermissionColumnUnsetHelp")).toBeNull();
      const save = drawer.getByRole("button", {
        name: "knowledgeNetwork.dataPermissionConfirmAuthorization",
      });
      expect(drawer.getAllByRole("checkbox")).toHaveLength(3);
      fireEvent.mouseDown(level);
      const value = scenario === "clear" ? "no_grant" : scenario === "existing" ? "schema" : "full";
      fireEvent.click(
        await screen.findByText("knowledgeNetwork.dataPermissionLevels." + value, {
          selector: ".ant-select-item-option-content",
        }),
      );
      if (scenario !== "clear")
        expect(
          row.getByText("knowledgeNetwork.propertyAuthorizationSource.property"),
        ).toBeVisible();
      await waitFor(() => expect(save).toBeEnabled());
      fireEvent.click(save);
      if (scenario === "clear") {
        expect(mocks.applyAuthorization).not.toHaveBeenCalled();
        const confirmation = mocks.confirm.mock.calls[0][0];
        expect(confirmation.title).toBe("knowledgeNetwork.dataPermissionDeleteAuthorization");
        void confirmation.onOk();
      } else {
        expect(mocks.confirm).not.toHaveBeenCalled();
      }
      expect(mocks.applyAuthorization).toHaveBeenCalledTimes(1);
      if (scenario === "clear") {
        expect(mocks.applyAuthorization.mock.calls[0][0]).toMatchObject({
          original_binding_id: "existing-dept",
          section: "column",
        });
        expect(mocks.applyAuthorization.mock.calls[0][0].binding).toBeUndefined();
        return;
      }
      expect(mocks.applyAuthorization.mock.calls[0][0].template!.columns).toEqual({
        properties: { code: scenario === "existing" ? "schema" : "full" },
      });
    },
  );

  it("updates the empty workspace prompt when the subject tab changes", async () => {
    const panel = (subjectKind: "user" | "department" | "role") => (
      <DataPermissionPanel
        section="base"
        objectTypeRef="kn/obj"
        canWrite
        users={[]}
        roles={[]}
        manualRows={[]}
        manualRevision={0}
        canWriteManualUser
        canWriteManualRole
        onEditManual={vi.fn()}
        onAddManual={vi.fn()}
        onDirtyChange={vi.fn()}
        discardNonce={0}
        workspace={{
          subjectKind,
          onlyGranted: false,
          editing: false,
          onEdit: vi.fn(),
          onFinish: vi.fn(),
          renderLayout: (_, content) => content,
          beforeChange: vi.fn(),
          baseLevel: "none",
          decisions: new Map(),
          onReset: vi.fn(),
          onBaseSaved: vi.fn(),
          onColumnSaved: vi.fn(),
        }}
      />
    );
    const view = render(panel("user"));
    await screen.findByRole("heading", {
      name: "knowledgeNetwork.dataPermissionSelectSubject.user",
    });
    for (const kind of ["role", "department"] as const) {
      view.rerender(panel(kind));
      expect(
        screen.getByRole("heading", {
          name: `knowledgeNetwork.dataPermissionSelectSubject.${kind}`,
        }),
      ).toBeVisible();
    }
  });

  it("only offers grant creation and recipient filters on the row toolbar with multiple sources supported", async () => {
    render(
      <DataPermissionPanel
        section="row"
        objectTypeRef="kn/obj"
        canWrite
        users={[]}
        roles={[]}
        manualRows={[]}
        manualRevision={0}
        canWriteManualUser
        canWriteManualRole
        onEditManual={vi.fn()}
        onAddManual={vi.fn()}
        onDirtyChange={vi.fn()}
        discardNonce={0}
      />,
    );
    const add = await screen.findByText("knowledgeNetwork.dataPermissionAddAuthorization");
    expect(add.closest("button")).toBeEnabled();
    const toolbar = add.closest(".ant-space")!;
    expect(toolbar.querySelectorAll("button")).toHaveLength(1);
    expect(toolbar).toContainElement(
      screen.getByRole("combobox", { name: "knowledgeNetwork.dataPermissionSubjectType" }),
    );
  });

  it("renders explicit and template grants together, and edits the direct recipient", async () => {
    const edit = vi.fn();
    render(
      <PermissionRuleList
        toolbarActions={<button type="button">Add grant</button>}
        section="row"
        objectTypeRef="kn/obj"
        automaticRows={[automatic]}
        baseRows={[]}
        manualRevision={0}
        onEditManual={edit}
        canWriteUser
        canWriteRole
        propertyName={(name) => name}
      />,
    );
    expect(screen.getByText("Warehouse team")).toBeVisible();
    expect(await screen.findAllByText("manual-user")).toHaveLength(2);
    expect(mocks.listRows).toHaveBeenCalledWith(
      "kn/obj",
      expect.objectContaining({ offset: 0, limit: 9 }),
    );
    fireEvent.click(screen.getByRole("button", { name: "common.edit" }));
    expect(edit).toHaveBeenCalledWith({ type: "user", id: "manual-user" });
    const filter = screen.getByRole("combobox", {
      name: "knowledgeNetwork.dataPermissionSubjectType",
    });
    expect(screen.getAllByRole("combobox")).toHaveLength(1);
    expect(
      screen.getByRole("button", { name: "Add grant" }).closest(".ant-space"),
    ).toContainElement(filter);
    expect(screen.queryByText("knowledgeNetwork.dataPermissionGrantMethod")).toBeNull();
    expect(screen.queryByText("knowledgeNetwork.dataPermissionMatchingProperty")).toBeNull();
    expect(screen.getByText("warehouse_code · Allow")).toBeVisible();
    expect(screen.getAllByRole("columnheader")).toHaveLength(3);
    expect(screen.queryByText("common.status")).toBeNull();
    fireEvent.mouseDown(filter);
    fireEvent.click(
      await screen.findByText("knowledgeNetwork.dataPermissionSubjects.department", {
        selector: ".ant-select-item-option-content",
      }),
    );
    await waitFor(() => expect(screen.queryByText("manual-user")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "common.viewDetails" }));
    expect(
      await screen.findByText("knowledgeNetwork.dataPermissionMatchingProperty", {
        selector: "th",
      }),
    ).toBeVisible();
    expect(await screen.findByText("Administrator")).toBeVisible();
    expect(screen.queryByText("admin")).toBeNull();
    expect(screen.getByText("binding-1")).toBeVisible();
  });

  it("renders the same operation and decision tags for department and user grants", () => {
    const baseRules = [
      { operation: "view_detail", effect: "allow" as const },
      { operation: "query_data", effect: "deny" as const },
    ];
    render(
      <PermissionRuleList
        section="base"
        objectTypeRef="kn/obj"
        automaticRows={[{ ...automatic, rule: undefined, baseRules }]}
        baseRows={[{ ...automatic, id: "user", subjectType: "user", rule: undefined, baseRules }]}
        manualRevision={0}
        onEditManual={vi.fn()}
        canWriteUser
        canWriteRole
        propertyName={(name) => name}
        operationLabel={(operation) => (operation === "view_detail" ? "View" : "Query")}
      />,
    );
    expect(screen.getAllByText("View · systemAdmin.objectGrants.effect.allow")).toHaveLength(2);
    expect(screen.getAllByText("Query · systemAdmin.objectGrants.effect.deny")).toHaveLength(2);
  });

  it.each(["base", "column"] as const)(
    "lists %s grants without a method or status column",
    (section) => {
      render(
        <PermissionRuleList
          section={section}
          objectTypeRef="kn/obj"
          automaticRows={[automatic]}
          baseRows={[]}
          manualRevision={0}
          onEditManual={vi.fn()}
          canWriteUser
          canWriteRole
          propertyName={(name) => name}
        />,
      );
      expect(screen.getAllByRole("columnheader")).toHaveLength(3);
      expect(screen.getAllByRole("combobox")).toHaveLength(1);
      expect(screen.getByText("Warehouse team")).toBeVisible();
    },
  );
});
