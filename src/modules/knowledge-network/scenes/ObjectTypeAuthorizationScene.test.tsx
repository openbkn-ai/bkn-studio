/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useEffect, type PropsWithChildren, type ReactNode } from "react";
import type { PublishedPermissionModel } from "../services/data-permission.service";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  appServices: {
    message: { error: vi.fn(), success: vi.fn() },
    modal: { confirm: vi.fn() },
    runtimeConfig: { currentUser: { id: "u-owner", permissions: [] as string[] } },
  },
  getDetail: vi.fn(),
  getMask: vi.fn(),
  getEffectivePropertySnapshot: vi.fn(),
  updateMask: vi.fn(),
  listGrantableUsersForObject: vi.fn(),
  listGrantableRolesForObject: vi.fn(),
  listObjectGrantsForObject: vi.fn(),
  listPropertyGrantSnapshot: vi.fn(),
  navigate: vi.fn(),
  locationSearch: "",
  departmentScopes: new Map<string, Set<boolean>>(),
  columnModel: undefined as PublishedPermissionModel | undefined,
  networkAuthorized: true,
  propertyCapability: "available",
  revokeObjectGrantForObject: vi.fn(),
  revokeObjectGrantsForObject: vi.fn(),
  snapshot: {
    capabilities: ["perm_fine_grained", "perm_object_level"],
    edition: "enterprise",
    extensions: ["perm_fine_grained", "perm_object_level"],
    features: ["perm_fine_grained", "perm_object_level"],
    licensed: true,
    limits: {},
    state: "valid",
  },
  upsertObjectGrantForObject: vi.fn(),
}));
const translation = vi.hoisted(() => ({
  i18n: { exists: () => false, language: "zh-CN" },
  t: (key: string, options?: { count?: number }) =>
    key.endsWith("PropertyCount") ? `${key}:${options?.count}` : key,
}));

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => translation,
}));

vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router-dom")>()),
  useLocation: () => ({ state: null, search: mocks.locationSearch, pathname: "/authorization" }),
  useNavigate: () => mocks.navigate,
  useParams: () => ({ networkId: "network-1", objectTypeId: "object-1" }),
}));

vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => mocks.appServices,
}));

vi.mock("@/framework/entitlement/use-entitlement", () => ({
  useCapability: () => mocks.propertyCapability,
  useEntitlementContext: () => ({ loading: false, snapshot: mocks.snapshot }),
}));

vi.mock("@/framework/entitlement/EditionBadge", () => ({
  EditionBadge: ({ edition }: { edition: string }) => (
    <span data-testid={`edition-badge-${edition}`}>{edition}</span>
  ),
}));

vi.mock("@/modules/knowledge-network/hooks/useKnowledgeNetworkCanModify", () => ({
  useKnowledgeNetworkCanOperate: () => mocks.networkAuthorized,
}));

vi.mock("@/modules/knowledge-network/services/object-type.service", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/modules/knowledge-network/services/object-type.service")
  >()),
  getKnowledgeNetworkObjectTypeDetail: mocks.getDetail,
  getObjectTypePropertyMask: mocks.getMask,
  updateObjectTypePropertyMask: mocks.updateMask,
}));

vi.mock("@/modules/knowledge-network/services/property-authorization.service", () => ({
  getEffectivePropertySnapshot: mocks.getEffectivePropertySnapshot,
  listPropertyGrantSnapshot: mocks.listPropertyGrantSnapshot,
  patchPropertyGrants: vi.fn(),
}));

vi.mock("@/modules/system-admin/services/authz.service", () => ({
  listGrantableDepartmentsForObject: () =>
    Promise.resolve({
      departments: [{ id: "dept-1", name: "Sales", type: "department", parentId: null }],
    }),
  listGrantableRolesForObject: mocks.listGrantableRolesForObject,
  listGrantableUsersForObject: mocks.listGrantableUsersForObject,
  listObjectGrantsForObject: mocks.listObjectGrantsForObject,
  projectNetworkPermissions: vi.fn().mockResolvedValue([]),
  getNetworkPermissionSources: vi.fn().mockResolvedValue([]),
  revokeObjectGrantForObject: mocks.revokeObjectGrantForObject,
  revokeObjectGrantsForObject: mocks.revokeObjectGrantsForObject,
  upsertObjectGrantForObject: mocks.upsertObjectGrantForObject,
}));

vi.mock(
  "@/modules/knowledge-network/components/object-type/data-permission/DataPermissionPanel",
  () => ({
    DataPermissionPanel: ({
      onDirtyChange,
      onAddManual,
      grantEditorRequest,
      grantTitle,
      manualData,
      onColumnModelChange,
      onColumnDepartmentScopesChange,
      workspace,
    }: {
      onColumnModelChange?: (model: PublishedPermissionModel | undefined) => void;
      onColumnDepartmentScopesChange?: (scopes: Map<string, Set<boolean>>) => void;
      workspace?: {
        recipient?: { id: string; type: string };
        editing: boolean;
        onEdit: () => void;
        departmentScope?: ReactNode;
        renderLayout: (grants: ReactNode, content: ReactNode) => ReactNode;
      };
      manualData?: {
        controls: (name?: string, resultOnly?: boolean) => ReactNode;
      };
      grantEditorRequest?: string;
      grantTitle?: string;
      onDirtyChange: (dirty: boolean) => void;
      onAddManual: () => void;
    }) => {
      useEffect(() => {
        onColumnModelChange?.(mocks.columnModel);
        onColumnDepartmentScopesChange?.(mocks.departmentScopes);
      }, [onColumnModelChange, onColumnDepartmentScopesChange]);
      const content = (
        <>
          {grantEditorRequest && <div>{grantTitle}</div>}
          {workspace?.recipient && (
            <>
              <span data-testid="recipient">{workspace.recipient.id}</span>
              <button type="button" onClick={workspace.onEdit}>
                Edit permissions
              </button>
              {manualData?.controls(undefined, true)}
              {workspace.editing && (
                <div role="dialog">
                  {workspace.departmentScope}
                  {manualData?.controls(undefined, false)}
                </div>
              )}
            </>
          )}
          <button type="button" onClick={() => onDirtyChange(true)}>
            Edit automatic permission
          </button>
          <button type="button" onClick={onAddManual}>
            Add manual permission
          </button>
        </>
      );
      return workspace ? workspace.renderLayout(null, content) : content;
    },
  }),
);

vi.mock(
  "@/modules/knowledge-network/components/object-type/data-attribute/ObjectTypeDataAttributeFormDrawer",
  () => ({
    ObjectTypeDataAttributeFormDrawer: ({
      property,
      onSubmit,
    }: {
      property?: { name: string; maskRule?: { kind: string } };
      onSubmit: (property: unknown) => Promise<void>;
    }) =>
      property ? (
        <button type="button" onClick={() => void onSubmit(property)}>
          {property.name} / {property.maskRule?.kind}
        </button>
      ) : null,
  }),
);

vi.mock(
  "@/modules/knowledge-network/components/shared/KnowledgeNetworkResourceConfigShell",
  () => ({
    KnowledgeNetworkResourceConfigShell: ({
      children,
      loading = false,
      onBack,
      subtitle,
      title,
    }: PropsWithChildren<{
      loading?: boolean;
      onBack: () => void;
      subtitle?: ReactNode;
      title: ReactNode;
    }>) => (
      <div data-loading={String(loading)} data-testid="authorization-shell">
        <button type="button" onClick={onBack}>
          common.back
        </button>
        <div>{title}</div>
        <div>{subtitle}</div>
        {children}
      </div>
    ),
  }),
);

import { ObjectTypeAuthorizationScene } from "./ObjectTypeAuthorizationScene";

const originalMatchMedia = window.matchMedia;

describe("ObjectTypeAuthorizationScene", () => {
  beforeAll(() => {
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

  afterAll(() => {
    window.matchMedia = originalMatchMedia;
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.appServices.runtimeConfig.currentUser.permissions = [];
    mocks.locationSearch = "";
    mocks.departmentScopes = new Map();
    mocks.columnModel = undefined;
    mocks.networkAuthorized = true;
    mocks.propertyCapability = "available";
    mocks.snapshot = {
      capabilities: ["perm_fine_grained", "perm_object_level"],
      edition: "enterprise",
      extensions: ["perm_fine_grained", "perm_object_level"],
      features: ["perm_fine_grained", "perm_object_level"],
      licensed: true,
      limits: {},
      state: "valid",
    };
    mocks.getDetail.mockImplementation(() => new Promise(() => undefined));
    mocks.getEffectivePropertySnapshot.mockResolvedValue({
      decisions: [{ name: "email", level: "none", source: "property" }],
    });
    mocks.listObjectGrantsForObject.mockResolvedValue({ accounts: [], grants: [] });
    mocks.listGrantableUsersForObject.mockResolvedValue([]);
    mocks.listGrantableRolesForObject.mockResolvedValue([]);
    mocks.listPropertyGrantSnapshot.mockResolvedValue({
      accessor: { id: "user-1", type: "user" },
      entries: [],
      objectTypeRef: "network-1/object-1",
    });
  });

  it("uses the standard page loading indicator while the initial detail is loading", () => {
    render(<ObjectTypeAuthorizationScene />);

    expect(screen.getByTestId("authorization-shell").dataset.loading).toBe("true");
    expect(screen.getByText("knowledgeNetwork.propertyAuthorizationAction")).not.toBeNull();
    expect(screen.getByText("network-1 / object-1")).not.toBeNull();
  });

  it("uses the automatic permission discard confirmation for a dirty template draft", async () => {
    mocks.appServices.runtimeConfig.currentUser.permissions = [
      "admin-authz:view",
      "admin-authz:grant",
      "admin-authz:revoke",
    ];
    mocks.getDetail.mockResolvedValue({
      id: "object-1",
      name: "Customer",
      operations: ["view_detail"],
      dataProperties: [],
      logicProperties: [],
      primaryKeys: [],
      tags: [],
      conceptGroupIds: [],
      conceptGroupNames: [],
    });
    render(<ObjectTypeAuthorizationScene />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit automatic permission" }));
    fireEvent.click(screen.getByRole("button", { name: "Add manual permission" }));
    const drawer = await screen.findByRole("dialog");
    expect(
      within(drawer).getByText(/knowledgeNetwork.dataPermissionAddAuthorization/),
    ).toBeTruthy();
    expect(screen.getByRole("tab", { name: /knowledgeNetwork.rowFilterTab/ })).toBeTruthy();
    fireEvent.click(within(drawer).getByRole("button", { name: /close/i }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(mocks.appServices.modal.confirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("tab", { name: /knowledgeNetwork.rowFilterTab/ }));
    expect(mocks.appServices.modal.confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "knowledgeNetwork.dataPermissionDiscardTitle",
        content: "knowledgeNetwork.dataPermissionDiscard",
      }),
    );
  });

  it.each([
    ["base_grant", "knowledgeNetwork.propertyAuthorizationTabBase"],
    ["row_grant", "knowledgeNetwork.rowFilterTab"],
    ["column_grant", "knowledgeNetwork.propertyAuthorizationTabProperty"],
  ])("keeps the permission tabs when opening %s directly", async (param, title) => {
    mocks.locationSearch = `?${param}=new`;
    mocks.appServices.runtimeConfig.currentUser.permissions = [
      "admin-authz:view",
      "admin-authz:grant",
      "admin-authz:revoke",
    ];
    mocks.getDetail.mockResolvedValue({
      id: "object-1",
      name: "Customer",
      operations: ["view_detail"],
      dataProperties: [],
      logicProperties: [],
      primaryKeys: [],
      tags: [],
      conceptGroupIds: [],
      conceptGroupNames: [],
    });
    render(<ObjectTypeAuthorizationScene />);
    await screen.findByText("knowledgeNetwork.propertyAuthorizationSubjectTitle");
    expect(screen.getByRole("tab", { name: new RegExp(title) })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "common.back" }));
    expect(mocks.navigate).toHaveBeenCalledWith(
      expect.objectContaining({ search: "" }),
      expect.objectContaining({ replace: true }),
    );
  });

  // This integration path mounts the directory picker and the authorization
  // editor together. It completes in about four seconds alone, but can exceed
  // the global ten-second limit while the full jsdom suite runs in parallel.
  it.each([
    ["allow", false],
    ["deny", false],
    ["deny", true],
  ] as const)(
    "saves %s in the page-owned base editor (retry after load failure: %s)",
    async (effect, loadFails) => {
      mocks.getDetail.mockResolvedValue({
        color: "#356af6",
        conceptGroupIds: [],
        conceptGroupNames: [],
        dataProperties: [],
        description: "",
        displayKey: "",
        hasIndex: false,
        id: "object-1",
        incrementalKey: "",
        logicProperties: [],
        name: "Customer",
        operations: ["view_detail"],
        primaryKeys: [],
        tags: [],
        updateTime: "",
        updaterName: "",
      });
      const alice = {
        account: "alice",
        accountType: "local",
        email: "alice@example.com",
        enabled: true,
        id: "user-1",
        name: "Alice",
        roleIds: [],
        telephone: "",
      };
      mocks.listObjectGrantsForObject.mockResolvedValue({ accounts: [alice], grants: [] });
      if (loadFails) {
        mocks.listObjectGrantsForObject.mockRejectedValueOnce(new Error("grants unavailable"));
      }

      render(<ObjectTypeAuthorizationScene />);

      expect(await screen.findByText("systemAdmin.objectGrants.newGrantTitle")).not.toBeNull();
      if (loadFails) {
        expect(
          screen.getByRole("combobox", { name: "systemAdmin.objectGrants.grantUserLabel" }),
        ).toBeDisabled();
        expect(screen.getByRole("button", { name: "view_detail" })).toBeDisabled();
        expect(
          screen.getByRole("button", { name: /systemAdmin\.objectGrants\.saveGrant/ }),
        ).toBeDisabled();
        expect(mocks.upsertObjectGrantForObject).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: "common.retry" }));
        await waitFor(() =>
          expect(screen.getByRole("button", { name: "view_detail" })).toBeEnabled(),
        );
      }
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(screen.getByText("systemAdmin.objectGrants.grantDetails")).not.toBeNull();
      expect(screen.getByText("knowledgeNetwork.rowFilterTab")).not.toBeNull();
      expect(mocks.listGrantableRolesForObject).toHaveBeenCalledWith(
        "object_type",
        "network-1/object-1",
      );
      fireEvent.mouseDown(
        screen.getByRole("combobox", {
          name: "systemAdmin.objectGrants.grantUserLabel",
        }),
      );
      fireEvent.click(await screen.findByRole("option", { name: /Alice/ }));
      if (effect === "deny") {
        fireEvent.click(screen.getByText("systemAdmin.objectGrants.effectDeny"));
      }
      expect(
        screen.getByRole("group", {
          name:
            effect === "deny"
              ? /systemAdmin\.objectGrants\.grantDeniedOperationsLabel/
              : /systemAdmin\.objectGrants\.grantOperationsLabel/,
        }),
      ).toBeVisible();
      expect(
        screen.getByText(
          effect === "deny"
            ? "systemAdmin.objectGrants.grantNeedsDeniedOperation"
            : "systemAdmin.objectGrants.grantNeedsOperation",
        ),
      ).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: "view_detail" }));
      fireEvent.click(
        screen.getByRole("button", {
          name: /systemAdmin\.objectGrants\.saveGrant/,
        }),
      );

      await waitFor(() =>
        expect(mocks.upsertObjectGrantForObject).toHaveBeenCalledWith({
          accessorId: "user-1",
          accessorType: "user",
          effect,
          objId: "network-1/object-1",
          objName: "Customer",
          objSub: "network-1",
          objType: "object_type",
          operations: ["view_detail"],
        }),
      );
    },
    20_000,
  );

  it("does not expose role subjects when role write exists without role read", async () => {
    mocks.networkAuthorized = false;
    mocks.appServices.runtimeConfig.currentUser.permissions = ["admin-role:permissions"];
    mocks.getDetail.mockResolvedValue({
      color: "#356af6",
      conceptGroupIds: [],
      conceptGroupNames: [],
      dataProperties: [],
      description: "",
      displayKey: "",
      hasIndex: false,
      id: "object-1",
      incrementalKey: "",
      logicProperties: [],
      name: "Customer",
      operations: ["view_detail"],
      primaryKeys: [],
      tags: [],
      updateTime: "",
      updaterName: "",
    });

    render(<ObjectTypeAuthorizationScene />);

    fireEvent.click(await screen.findByText("knowledgeNetwork.propertyAuthorizationTabProperty"));
    expect(screen.getAllByText("knowledgeNetwork.propertyAuthorizationRole")).toHaveLength(1);
    expect(mocks.listGrantableRolesForObject).toHaveBeenCalled();
  });

  it("uses the public subject label in the source drawer", async () => {
    mocks.getDetail.mockResolvedValue({
      color: "#356af6",
      conceptGroupIds: [],
      conceptGroupNames: [],
      dataProperties: [],
      description: "",
      displayKey: "",
      hasIndex: false,
      id: "object-1",
      incrementalKey: "",
      logicProperties: [],
      name: "Customer",
      operations: ["view_detail"],
      primaryKeys: [],
      tags: [],
      updateTime: "",
      updaterName: "",
    });
    const publicAccessorId = "00000000-0000-0000-0000-000000000000";
    mocks.listObjectGrantsForObject.mockResolvedValue({
      accounts: [],
      grants: [
        {
          accessorId: publicAccessorId,
          accessorType: "public",
          grants: [
            {
              accessorId: publicAccessorId,
              active: true,
              authoritySource: "admin_authz",
              effect: "allow",
              grantId: "grant-public-view",
              inherited: false,
              operation: "view_detail",
              policySource: "professional_rule",
            },
          ],
          objId: "network-1/object-1",
          objName: "Customer",
          objSub: "network-1",
          objType: "object_type",
          operations: ["view_detail"],
        },
      ],
    });

    render(<ObjectTypeAuthorizationScene />);

    const row = (await screen.findByText("systemAdmin.objectGrants.publicSubject")).closest("tr");
    fireEvent.click(within(row as HTMLElement).getByText("common.viewDetails"));
    const sourceDrawer = await screen.findByRole("dialog");
    expect(
      within(sourceDrawer).getByText(
        /systemAdmin\.objectGrants\.publicSubject \/ systemAdmin\.objectGrants\.grantSource/,
      ),
    ).not.toBeNull();
    expect(within(sourceDrawer).queryByText(publicAccessorId)).toBeNull();
  });

  it("allows an owner to revoke one duplicate prerequisite source", async () => {
    mocks.getDetail.mockResolvedValue({
      color: "#356af6",
      conceptGroupIds: [],
      conceptGroupNames: [],
      dataProperties: [],
      description: "",
      displayKey: "",
      hasIndex: false,
      id: "object-1",
      incrementalKey: "",
      logicProperties: [],
      name: "Customer",
      operations: ["view_detail", "modify"],
      primaryKeys: [],
      tags: [],
      updateTime: "",
      updaterName: "",
    });
    const owner = {
      account: "owner.b",
      accountType: "local",
      email: "",
      enabled: true,
      id: "u-owner",
      name: "Owner B",
      roleIds: [],
      telephone: "",
    };
    mocks.listObjectGrantsForObject.mockResolvedValue({
      accounts: [owner],
      grants: [
        {
          accessorId: "u-owner",
          grants: [
            {
              accessorId: "u-owner",
              active: true,
              authoritySource: "owner_delegate",
              createdBy: "u-owner",
              effect: "allow",
              grantId: "grant-view-owner",
              inherited: false,
              operation: "view_detail",
              policySource: "professional_rule",
            },
            {
              accessorId: "u-owner",
              active: true,
              authoritySource: "owner_delegate",
              createdBy: "u-other",
              createdByName: "Other Grantor",
              createdByAccount: "other.account",
              effect: "allow",
              grantId: "grant-view-other",
              inherited: false,
              operation: "view_detail",
              policySource: "professional_rule",
            },
            {
              accessorId: "u-owner",
              active: true,
              authoritySource: "owner_delegate",
              createdBy: "u-owner",
              effect: "allow",
              grantId: "grant-modify-owner",
              inherited: false,
              operation: "modify",
              policySource: "professional_rule",
            },
          ],
          objId: "network-1/object-1",
          objName: "Customer",
          objSub: "network-1",
          objType: "object_type",
          operations: ["view_detail", "modify"],
        },
      ],
    });

    render(<ObjectTypeAuthorizationScene />);

    const row = (await screen.findByText("Owner B")).closest("tr");
    fireEvent.click(within(row as HTMLElement).getByText("common.viewDetails"));
    const sourceDrawer = await screen.findByRole("dialog");
    expect(within(sourceDrawer).getByText("Other Grantor")).toBeInTheDocument();
    expect(within(sourceDrawer).queryByText("other.account")).toBeNull();
    expect(within(sourceDrawer).queryByText("u-other")).not.toBeInTheDocument();
    const deleteActions = within(sourceDrawer).getAllByText("systemAdmin.objectGrants.deleteGrant");
    expect((deleteActions[0].closest("button") as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(deleteActions[0]);
    const confirm = mocks.appServices.modal.confirm.mock.calls[0]?.[0] as {
      onOk: () => Promise<void>;
    };
    await act(async () => confirm.onOk());

    expect(mocks.revokeObjectGrantsForObject).toHaveBeenCalledWith(["grant-view-owner"]);
  });

  // This exercise uses the real Ant Design directory picker and its portal options.
  // It is consistently close to the global 10-second unit-test limit under CI load,
  // so keep a bounded per-test allowance instead of making the suite-wide limit lax.
  it("replaces the managed source with the full edited operation set", async () => {
    mocks.getDetail.mockResolvedValue({
      color: "#356af6",
      conceptGroupIds: [],
      conceptGroupNames: [],
      dataProperties: [],
      description: "",
      displayKey: "",
      hasIndex: false,
      id: "object-1",
      incrementalKey: "",
      logicProperties: [],
      name: "Customer",
      operations: ["view_detail"],
      primaryKeys: [],
      tags: [],
      updateTime: "",
      updaterName: "",
    });
    const alice = {
      account: "alice",
      accountType: "local",
      email: "alice@example.com",
      enabled: true,
      id: "user-1",
      name: "Alice",
      roleIds: [],
      telephone: "",
    };
    mocks.listObjectGrantsForObject.mockResolvedValue({
      accounts: [alice],
      grants: [
        {
          accessorId: "user-1",
          grants: [
            {
              accessorId: "user-1",
              active: true,
              authoritySource: "owner_delegate",
              createdBy: "u-owner",
              effect: "allow",
              grantId: "grant-view",
              inherited: false,
              operation: "view_detail",
              policySource: "professional_rule",
            },
            {
              accessorId: "user-1",
              active: true,
              authoritySource: "owner_delegate",
              createdBy: "u-owner",
              effect: "allow",
              grantId: "grant-modify",
              inherited: false,
              operation: "modify",
              policySource: "professional_rule",
            },
            {
              accessorId: "user-1",
              active: true,
              authoritySource: "admin_authz",
              effect: "allow",
              grantId: "grant-admin-delete",
              inherited: false,
              operation: "delete",
              policySource: "professional_rule",
            },
          ],
          objId: "network-1/object-1",
          objName: "Customer",
          objSub: "network-1",
          objType: "object_type",
          operations: ["view_detail", "modify", "delete"],
        },
      ],
    });

    const { unmount } = render(<ObjectTypeAuthorizationScene />);

    await screen.findByText("systemAdmin.objectGrants.newGrantTitle");
    fireEvent.mouseDown(
      screen.getByRole("combobox", {
        name: "systemAdmin.objectGrants.grantUserLabel",
      }),
    );
    fireEvent.click(await screen.findByRole("option", { name: /Alice/ }));
    fireEvent.click(screen.getByRole("button", { name: "query_data" }));
    expect(screen.getByRole("button", { name: "query_data" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    const saveButton = screen.getByRole("button", {
      name: /systemAdmin\.objectGrants\.saveGrant/,
    });
    expect((saveButton as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(saveButton);

    expect(mocks.upsertObjectGrantForObject).toHaveBeenCalledWith({
      accessorId: "user-1",
      accessorType: "user",
      effect: "allow",
      objId: "network-1/object-1",
      objName: "Customer",
      objSub: "network-1",
      objType: "object_type",
      operations: ["view_detail", "modify", "query_data"],
    });
    expect(mocks.revokeObjectGrantForObject).not.toHaveBeenCalled();
    unmount();
  }, 20_000);

  it("does not copy administrator operations into an owner grant", async () => {
    mocks.getDetail.mockResolvedValue({
      color: "#356af6",
      conceptGroupIds: [],
      conceptGroupNames: [],
      dataProperties: [],
      description: "",
      displayKey: "",
      hasIndex: false,
      id: "object-1",
      incrementalKey: "",
      logicProperties: [],
      name: "Customer",
      operations: ["view_detail"],
      primaryKeys: [],
      tags: [],
      updateTime: "",
      updaterName: "",
    });
    const alice = {
      account: "alice",
      accountType: "local",
      email: "alice@example.com",
      enabled: true,
      id: "user-1",
      name: "Alice",
      roleIds: [],
      telephone: "",
    };
    mocks.listObjectGrantsForObject.mockResolvedValue({
      accounts: [alice],
      grants: [
        {
          accessorId: "user-1",
          grants: [
            {
              accessorId: "user-1",
              active: true,
              authoritySource: "admin_authz",
              effect: "allow",
              grantId: "grant-admin-view",
              inherited: false,
              operation: "view_detail",
              policySource: "professional_rule",
            },
          ],
          objId: "network-1/object-1",
          objName: "Customer",
          objSub: "network-1",
          objType: "object_type",
          operations: ["view_detail"],
        },
      ],
    });

    render(<ObjectTypeAuthorizationScene />);

    await screen.findByText("systemAdmin.objectGrants.newGrantTitle");
    fireEvent.mouseDown(
      screen.getByRole("combobox", {
        name: "systemAdmin.objectGrants.grantUserLabel",
      }),
    );
    fireEvent.click(await screen.findByRole("option", { name: /Alice/ }));

    expect(screen.getByRole("button", { name: "view_detail" }).getAttribute("aria-pressed")).toBe(
      "false",
    );
    expect(
      screen.getByRole("button", {
        name: /systemAdmin\.objectGrants\.saveGrant/,
      }),
    ).toBeDisabled();
  });

  it("disables deletion when a legacy grant has no stable revocable source id", async () => {
    mocks.getDetail.mockResolvedValue({
      color: "#356af6",
      conceptGroupIds: [],
      conceptGroupNames: [],
      dataProperties: [],
      description: "",
      displayKey: "",
      hasIndex: false,
      id: "object-1",
      incrementalKey: "",
      logicProperties: [],
      name: "Customer",
      operations: ["view_detail"],
      primaryKeys: [],
      tags: [],
      updateTime: "",
      updaterName: "",
    });
    const alice = {
      account: "alice",
      accountType: "local",
      email: "alice@example.com",
      enabled: true,
      id: "user-1",
      name: "Alice",
      roleIds: [],
      telephone: "",
    };
    mocks.listObjectGrantsForObject.mockResolvedValue({
      accounts: [alice],
      grants: [
        {
          accessorId: "user-1",
          grants: [],
          objId: "network-1/object-1",
          objName: "Customer",
          objSub: "network-1",
          objType: "object_type",
          operations: ["view_detail"],
        },
      ],
    });

    render(<ObjectTypeAuthorizationScene />);

    const row = (await screen.findByText("Alice")).closest("tr");
    const deleteButton = within(row as HTMLElement)
      .getByText("systemAdmin.objectGrants.deleteGrant")
      .closest("button") as HTMLButtonElement;
    expect(deleteButton.hasAttribute("disabled")).toBe(true);
    fireEvent.click(deleteButton);

    expect(mocks.appServices.modal.confirm).not.toHaveBeenCalled();
    expect(mocks.revokeObjectGrantForObject).not.toHaveBeenCalled();
    expect(mocks.upsertObjectGrantForObject).not.toHaveBeenCalled();
  });

  // This integration path opens and closes the source drawer, updates the grant, then revokes it.
  // It takes about seven seconds alone and can exceed the global limit under CI shard contention.
  it("allows a built-in administrator's ordinary object permission to be changed", async () => {
    mocks.appServices.runtimeConfig.currentUser.permissions = [
      "admin-authz:grant",
      "admin-authz:revoke",
    ];
    mocks.getDetail.mockResolvedValue({
      color: "#356af6",
      conceptGroupIds: [],
      conceptGroupNames: [],
      dataProperties: [],
      description: "",
      displayKey: "",
      hasIndex: false,
      id: "object-1",
      incrementalKey: "",
      logicProperties: [],
      name: "Customer",
      operations: ["view_detail"],
      primaryKeys: [],
      tags: [],
      updateTime: "",
      updaterName: "",
    });
    const alice = {
      account: "alice",
      accountType: "local",
      builtin: true,
      email: "alice@example.com",
      enabled: true,
      id: "user-1",
      name: "Alice",
      roleIds: [],
      telephone: "",
    };
    mocks.listObjectGrantsForObject.mockResolvedValue({
      accounts: [alice],
      grants: [
        {
          accessorId: "user-1",
          grants: [
            {
              accessorId: "user-1",
              active: true,
              authoritySource: "admin_authz",
              createdBy: "u-owner",
              effect: "allow",
              grantId: "grant-view",
              inherited: false,
              operation: "view_detail",
              policySource: "professional_rule",
            },
            {
              accessorId: "user-1",
              active: true,
              authoritySource: "admin_authz",
              createdBy: "u-owner",
              effect: "allow",
              grantId: "grant-modify",
              inherited: false,
              operation: "modify",
              policySource: "professional_rule",
            },
            {
              accessorId: "user-1",
              active: true,
              authoritySource: "admin_authz",
              createdBy: "u-owner",
              effect: "allow",
              grantId: "grant-view-duplicate",
              inherited: false,
              operation: "view_detail",
              policySource: "professional_rule",
            },
            {
              accessorId: "user-1",
              active: true,
              authoritySource: "admin_authz",
              effect: "allow",
              grantId: "grant-inherited",
              inherited: true,
              operation: "query_data",
              policySource: "role_permission",
            },
          ],
          objId: "network-1/object-1",
          objName: "Customer",
          objSub: "network-1",
          objType: "object_type",
          operations: ["view_detail", "modify", "query_data"],
        },
      ],
    });

    render(<ObjectTypeAuthorizationScene />);

    const row = (await screen.findByText("Alice")).closest("tr");
    expect(row).not.toBeNull();
    expect(
      within((row as HTMLElement).closest("table") as HTMLElement).getByText(
        "systemAdmin.objectGrants.effectivePermissions",
      ),
    ).not.toBeNull();
    fireEvent.click(within(row as HTMLElement).getByText("common.viewDetails"));
    const sourceDrawer = await screen.findByRole("dialog");
    expect(within(sourceDrawer).getByText("grant-view")).not.toBeNull();
    expect(within(sourceDrawer).getByText("grant-modify")).not.toBeNull();
    expect(within(sourceDrawer).getAllByText("view_detail")).toHaveLength(1);
    expect(
      within(sourceDrawer).getAllByText("systemAdmin.objectGrants.actualGrantor"),
    ).not.toHaveLength(0);
    expect(within(sourceDrawer).queryByText("u-owner")).toBeNull();
    expect(
      within(sourceDrawer).getAllByText("knowledgeNetwork.dataPermissionGrantorNameUnavailable"),
    ).not.toHaveLength(0);
    expect(
      within(sourceDrawer).getByText("systemAdmin.objectGrants.collapsedSourceCount"),
    ).not.toBeNull();
    fireEvent.click(within(sourceDrawer).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    fireEvent.mouseDown(
      screen.getByRole("combobox", {
        name: "systemAdmin.objectGrants.grantUserLabel",
      }),
    );
    fireEvent.click(await screen.findByRole("option", { name: /Alice/ }));
    fireEvent.click(
      screen.getByRole("button", {
        name: /systemAdmin\.objectGrants\.saveGrant/,
      }),
    );
    await waitFor(() =>
      expect(mocks.upsertObjectGrantForObject).toHaveBeenCalledWith({
        accessorId: "user-1",
        accessorType: "user",
        effect: "allow",
        objId: "network-1/object-1",
        objName: "Customer",
        objSub: "network-1",
        objType: "object_type",
        operations: ["view_detail", "modify"],
      }),
    );
    expect(mocks.revokeObjectGrantForObject).not.toHaveBeenCalled();

    const refreshedRow = (await screen.findAllByText("Alice"))
      .map((element) => element.closest("tr"))
      .find((element): element is HTMLTableRowElement => Boolean(element));
    const deleteButton = within(refreshedRow as HTMLElement)
      .getByText("systemAdmin.objectGrants.deleteGrant")
      .closest("button") as HTMLButtonElement;
    expect(deleteButton.disabled).toBe(false);
    fireEvent.click(deleteButton);
    const confirm = mocks.appServices.modal.confirm.mock.calls[0]?.[0] as {
      onOk: () => Promise<void>;
    };
    await act(async () => confirm.onOk());

    expect(mocks.revokeObjectGrantsForObject).toHaveBeenCalledWith([
      "grant-view",
      "grant-modify",
      "grant-view-duplicate",
    ]);
  }, 20_000);

  it("opens the published descendant scope when it is the only department column grant", async () => {
    mocks.locationSearch = "?column_grant=new";
    mocks.departmentScopes = new Map([["dept-1", new Set([true])]]);
    mocks.appServices.runtimeConfig.currentUser.permissions = [
      "admin-authz:view",
      "admin-authz:grant",
    ];
    mocks.getDetail.mockResolvedValue({
      id: "object-1",
      name: "Customer",
      operations: ["modify"],
      dataProperties: [],
      logicProperties: [],
      primaryKeys: [],
      tags: [],
      conceptGroupIds: [],
      conceptGroupNames: [],
    });
    render(<ObjectTypeAuthorizationScene />);
    fireEvent.click(await screen.findByText("knowledgeNetwork.dataPermissionSubjects.department"));
    fireEvent.click(await screen.findByText("Sales"));
    fireEvent.click(screen.getByRole("button", { name: "Edit permissions" }));
    const scope = screen.getByRole("checkbox", {
      name: "knowledgeNetwork.dataPermissionDescendants",
    });
    expect(scope).toBeChecked();
    fireEvent.click(scope);
    expect(scope).not.toBeChecked();
  });

  it("retains the selected department across the three permission tabs", async () => {
    mocks.appServices.runtimeConfig.currentUser.permissions = [
      "admin-authz:view",
      "admin-authz:grant",
    ];
    mocks.getDetail.mockResolvedValue({
      id: "object-1",
      name: "Customer",
      operations: ["modify"],
      dataProperties: [],
      logicProperties: [],
      primaryKeys: [],
      tags: [],
      conceptGroupIds: [],
      conceptGroupNames: [],
    });
    render(<ObjectTypeAuthorizationScene />);
    fireEvent.click(await screen.findByText("knowledgeNetwork.dataPermissionSubjects.department"));
    const department = await screen.findByText("Sales");
    const rail = department.closest("aside");
    fireEvent.click(department);
    expect(screen.getByTestId("recipient").textContent).toBe("dept-1");
    expect(rail).toBeInTheDocument();
    expect(
      screen.queryByRole("checkbox", { name: "knowledgeNetwork.dataPermissionDescendants" }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Edit permissions" }));
    const scope = screen.getByRole("checkbox", {
      name: "knowledgeNetwork.dataPermissionDescendants",
    });
    expect(scope.closest("aside")).toBeNull();
    expect(scope.closest("section")).not.toBeNull();
    const drawer = scope.closest('[role="dialog"]');
    fireEvent.click(scope);
    expect(scope.closest('[role="dialog"]')).toBe(drawer);
    expect(scope).toBeChecked();
    for (const tab of [
      "rowFilterTab",
      "propertyAuthorizationTabProperty",
      "propertyAuthorizationTabBase",
    ]) {
      fireEvent.click(screen.getByRole("tab", { name: new RegExp(tab) }));
      expect(screen.getByTestId("recipient").textContent).toBe("dept-1");
      fireEvent.click(screen.getByRole("button", { name: "Edit permissions" }));
      expect(
        screen.getByRole("checkbox", { name: "knowledgeNetwork.dataPermissionDescendants" }),
      ).toBeChecked();
    }
  });

  it("shows role settings separately from member access when another column rule is active", async () => {
    mocks.locationSearch = "?column_grant=new";
    mocks.appServices.runtimeConfig.currentUser.permissions = [
      "admin-authz:view",
      "admin-authz:grant",
    ];
    mocks.getDetail.mockResolvedValue({
      id: "object-1",
      name: "Customer",
      operations: ["modify"],
      dataProperties: [
        { name: "email", displayName: "Email", type: "string" },
        { name: "state", displayName: "Status", type: "string" },
      ],
      logicProperties: [],
      primaryKeys: [],
      tags: [],
      conceptGroupIds: [],
      conceptGroupNames: [],
    });
    mocks.listGrantableRolesForObject.mockResolvedValue([{ id: "role-1", name: "Sales team" }]);
    mocks.listPropertyGrantSnapshot.mockResolvedValue({
      accessor: { id: "role-1", type: "role" },
      objectTypeRef: "network-1/object-1",
      entries: [{ propertyName: "state", level: "full" }],
    });
    render(<ObjectTypeAuthorizationScene />);
    fireEvent.click(await screen.findByText("knowledgeNetwork.dataPermissionSubjects.role"));
    fireEvent.click(await screen.findByRole("option", { name: /Sales team/ }));
    const inherited = (await screen.findByText("Email")).closest("tr")!;
    const direct = screen.getByText("Status").closest("tr")!;
    expect(
      within(inherited).getByText("knowledgeNetwork.propertyAuthorizationSource.no_direct"),
    ).toBeVisible();
    expect(
      within(direct).getByText("knowledgeNetwork.propertyAuthorizationSource.property"),
    ).toBeVisible();
    expect(screen.getAllByText("knowledgeNetwork.dataPermissionPerMember")).toHaveLength(2);
  });

  it("shows published fields when the viewer cannot read any properties in object details", async () => {
    mocks.locationSearch = "?column_grant=new";
    mocks.appServices.runtimeConfig.currentUser.permissions = [
      "admin-authz:view",
      "admin-authz:grant",
    ];
    mocks.columnModel = {
      object_type_ref: "network-1/object-1",
      published: true,
      properties: {},
      all_properties: {
        state: { display_name: "Status", type: "string", maskable: false },
        email: { display_name: "Email", type: "string", maskable: true },
      },
    };
    mocks.getDetail.mockResolvedValue({
      id: "object-1",
      name: "Customer",
      operations: ["modify"],
      dataProperties: [],
      logicProperties: [],
      primaryKeys: [],
      tags: [],
      conceptGroupIds: [],
      conceptGroupNames: [],
    });
    mocks.listGrantableUsersForObject.mockResolvedValue([
      { id: "user-1", name: "Alice", account: "alice" },
    ]);
    render(<ObjectTypeAuthorizationScene />);
    fireEvent.click(await screen.findByRole("option", { name: /Alice/ }));
    expect(await screen.findByText("Status")).toBeVisible();
    expect(screen.getByText("knowledgeNetwork.propertyAuthorizationPropertyCount:2")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Edit permissions" }));
    const drawer = within(screen.getByRole("dialog"));
    const row = (await drawer.findByText("Email")).closest("tr")!;
    expect(
      within(row).getByText("knowledgeNetwork.propertyAuthorizationMaskState.configured"),
    ).toBeVisible();
    mocks.getMask.mockResolvedValueOnce({
      type: "string",
      maskRule: { kind: "fixed", replacement: "*" },
      revision: "rev-1",
    });
    fireEvent.click(
      within(row).getByRole("button", {
        name: "knowledgeNetwork.propertyAuthorizationConfigureMask",
      }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "email / fixed" }));
    expect(mocks.updateMask).toHaveBeenCalledWith(
      "network-1",
      "object-1",
      expect.objectContaining({ name: "email", maskRule: { kind: "fixed", replacement: "*" } }),
      expect.objectContaining({ revision: "rev-1" }),
    );
    fireEvent.mouseDown(within(row).getByRole("combobox"));
    fireEvent.click(await screen.findByText("knowledgeNetwork.propertyAuthorizationLevel.masked"));
    expect(
      within(row).getAllByText("knowledgeNetwork.propertyAuthorizationLevel.none"),
    ).toHaveLength(2);
  });

  it.each([false, true])(
    "shows one column matrix with a matching column restriction: %s",
    async (restricted) => {
      if (restricted) {
        mocks.getEffectivePropertySnapshot.mockResolvedValue({
          decisions: [
            {
              name: "email",
              level: "none",
              source: "property",
              origins: [{ kind: "department", binding_id: "dept-1" }],
            },
          ],
        });
      }
      mocks.locationSearch = "?column_grant=new";
      mocks.columnModel = {
        object_type_ref: "network-1/object-1",
        published: true,
        properties: {},
        all_properties: {
          email: { display_name: "Email", type: "string", maskable: false },
          state: { display_name: "Status", type: "string", maskable: false },
        },
      };
      mocks.appServices.runtimeConfig.currentUser.permissions = [
        "admin-authz:view",
        "admin-authz:grant",
      ];
      mocks.getDetail.mockResolvedValue({
        id: "object-1",
        name: "Customer",
        operations: ["modify"],
        dataProperties: [{ name: "email", displayName: "Email", type: "string" }],
        logicProperties: [],
        primaryKeys: [],
        tags: [],
        conceptGroupIds: [],
        conceptGroupNames: [],
      });
      mocks.listGrantableUsersForObject.mockResolvedValue([
        { id: "user-1", name: "Alice", account: "alice" },
      ]);
      render(<ObjectTypeAuthorizationScene />);
      fireEvent.click(await screen.findByRole("option", { name: /Alice/ }));
      const viewRow = (await screen.findByText("Email")).closest("tr")!;
      expect(within(viewRow).queryByRole("checkbox")).toBeNull();
      expect(within(viewRow).queryByRole("combobox")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Edit permissions" }));
      const drawer = within(screen.getByRole("dialog"));
      const row = (await drawer.findByText("Email")).closest("tr")!;
      expect(drawer.queryByRole("radio")).toBeNull();
      expect(drawer.queryByText("knowledgeNetwork.dataPermissionAutomaticProperties")).toBeNull();
      const key = "knowledgeNetwork.propertyAuthorization";
      expect(drawer.getAllByRole("columnheader").map((header) => header.textContent)).toEqual([
        "",
        ...[
          "ColumnProperty",
          "ColumnType",
          "BasePermission",
          "ColumnExplicit",
          "ColumnEffective",
          "ColumnSource",
          "ColumnMaskRule",
        ].map((suffix) => key + suffix),
      ]);
      expect(within(row).getByRole("checkbox")).toBeTruthy();
      expect(
        within(row).getByText(key + (restricted ? "Source.department" : "Source.column")),
      ).toBeTruthy();
      mocks.getMask.mockResolvedValueOnce({ type: "string", revision: "rev-2" });
      fireEvent.click(within(row).getByRole("button", { name: key + "ConfigureMask" }));
      expect(await screen.findByRole("button", { name: "email /" })).toBeVisible();
      expect(mocks.getMask).toHaveBeenCalledWith("network-1", "object-1", "email");
      const hidden = drawer.getByText("Status").closest("tr")!;
      expect(within(hidden).getByRole("button", { name: key + "ConfigureMask" })).toBeEnabled();
      fireEvent.mouseDown(within(row).getByRole("combobox"));
      fireEvent.click(await screen.findByText(key + "Level.full"));
      if (restricted) {
        expect(within(row).getByText(key + "CheckAfterSave")).toBeVisible();
        expect(within(row).getByText(key + "Source.property")).toBeVisible();
      } else {
        expect(within(row).getAllByText(key + "Level.none")).toHaveLength(2);
        expect(within(row).getByText(key + "Source.property")).toBeTruthy();
      }
      expect(
        within(viewRow).getByText(key + (restricted ? "Source.department" : "Source.column")),
      ).toBeTruthy();
      expect(within(viewRow).queryByRole("combobox")).toBeNull();
    },
  );

  it("renders clamped effective access when server decisions are unavailable", async () => {
    mocks.getDetail.mockResolvedValue({
      color: "#356af6",
      conceptGroupIds: [],
      conceptGroupNames: [],
      dataProperties: [
        {
          displayKey: false,
          displayName: "Email",
          incrementalKey: false,
          name: "email",
          primaryKey: false,
          type: "string",
        },
      ],
      description: "",
      displayKey: "",
      hasIndex: false,
      id: "object-1",
      incrementalKey: "",
      logicProperties: [],
      name: "Customer",
      operations: ["modify"],
      primaryKeys: [],
      tags: [],
      updateTime: "",
      updaterName: "",
    });
    mocks.listGrantableUsersForObject.mockResolvedValue([
      {
        account: "alice",
        accountType: "local",
        email: "alice@example.com",
        enabled: true,
        id: "user-1",
        name: "Alice",
        roleIds: [],
        telephone: "",
      },
    ]);

    render(<ObjectTypeAuthorizationScene />);

    fireEvent.click(await screen.findByText("knowledgeNetwork.propertyAuthorizationTabProperty"));
    fireEvent.change(
      await screen.findByRole("textbox", {
        name: "systemAdmin.userPicker.searchAllUsers",
      }),
      { target: { value: "alice" } },
    );
    fireEvent.click(await screen.findByRole("option", { name: /Alice/ }));
    await waitFor(() => expect(mocks.listPropertyGrantSnapshot).toHaveBeenCalled());
    expect(
      (await screen.findAllByText("knowledgeNetwork.propertyAuthorizationLevel.none")).length,
    ).toBeGreaterThanOrEqual(2);
  });

  it("uses the object-scoped candidate endpoint when choosing a property-permission user", async () => {
    mocks.getDetail.mockResolvedValue({
      color: "#356af6",
      conceptGroupIds: [],
      conceptGroupNames: [],
      dataProperties: [],
      description: "",
      displayKey: "",
      hasIndex: false,
      id: "object-1",
      incrementalKey: "",
      logicProperties: [],
      name: "Customer",
      operations: ["view_detail"],
      primaryKeys: [],
      tags: [],
      updateTime: "",
      updaterName: "",
    });

    render(<ObjectTypeAuthorizationScene />);

    fireEvent.click(await screen.findByText("knowledgeNetwork.propertyAuthorizationTabProperty"));
    expect(
      await screen.findByRole("group", {
        name: "knowledgeNetwork.propertyAuthorizationSelectUser",
      }),
    ).not.toBeNull();
    expect(screen.getAllByText("knowledgeNetwork.propertyAuthorizationRole")).toHaveLength(2);

    const search = await screen.findByRole("textbox", {
      name: "systemAdmin.userPicker.searchAllUsers",
    });
    await waitFor(() =>
      expect(mocks.listGrantableUsersForObject).toHaveBeenCalledWith(
        "object_type",
        "network-1/object-1",
        "",
      ),
    );
    fireEvent.change(search, { target: { value: "alice" } });
    await waitFor(() =>
      expect(mocks.listGrantableUsersForObject).toHaveBeenCalledWith(
        "object_type",
        "network-1/object-1",
        "alice",
      ),
    );
  });

  it("keeps the Enterprise property tab visible and shows the standard upgrade gate", async () => {
    mocks.propertyCapability = "not-licensed";
    mocks.snapshot = {
      capabilities: [],
      edition: "professional",
      extensions: ["perm_object_level"],
      features: [],
      licensed: true,
      limits: {},
      state: "valid",
    };
    mocks.getDetail.mockResolvedValue({
      color: "#356af6",
      conceptGroupIds: [],
      conceptGroupNames: [],
      dataProperties: [],
      description: "",
      displayKey: "",
      hasIndex: false,
      id: "object-1",
      incrementalKey: "",
      logicProperties: [],
      name: "Customer",
      operations: ["view_detail"],
      primaryKeys: [],
      tags: [],
      updateTime: "",
      updaterName: "",
    });

    render(<ObjectTypeAuthorizationScene />);

    const propertyTab = await screen.findByText(
      "knowledgeNetwork.propertyAuthorizationTabProperty",
    );
    expect(within(propertyTab).getByTestId("edition-badge-enterprise")).not.toBeNull();
    fireEvent.click(propertyTab);

    expect((await screen.findAllByText("common.entitlement.unlockTitle")).length).toBeGreaterThan(
      0,
    );
    expect(screen.getAllByText("common.entitlement.compareEditions").length).toBeGreaterThan(0);
  });

  it("gates object-type base authorization in Community edition", async () => {
    mocks.propertyCapability = "not-licensed";
    mocks.snapshot = {
      capabilities: [],
      edition: "community",
      extensions: [],
      features: [],
      licensed: false,
      limits: {},
      state: "unlicensed",
    };
    mocks.getDetail.mockResolvedValue({
      color: "#356af6",
      conceptGroupIds: [],
      conceptGroupNames: [],
      dataProperties: [],
      description: "",
      displayKey: "",
      hasIndex: false,
      id: "object-1",
      incrementalKey: "",
      logicProperties: [],
      name: "Customer",
      operations: ["view_detail"],
      primaryKeys: [],
      tags: [],
      updateTime: "",
      updaterName: "",
    });

    render(<ObjectTypeAuthorizationScene />);

    expect(
      await screen.findByText("subscription.capabilities.perm_fine_grained.name"),
    ).not.toBeNull();
    expect(screen.queryByText("systemAdmin.objectGrants.newGrantTitle")).toBeNull();
    expect(screen.getAllByTestId("edition-badge-professional").length).toBeGreaterThan(0);
  });

  it("keeps the latest subject snapshot when an earlier request finishes late", async () => {
    mocks.getDetail.mockResolvedValue({
      color: "#356af6",
      conceptGroupIds: [],
      conceptGroupNames: [],
      dataProperties: [
        {
          displayKey: false,
          displayName: "Email",
          incrementalKey: false,
          name: "email",
          primaryKey: false,
          type: "string",
        },
      ],
      description: "",
      displayKey: "",
      hasIndex: false,
      id: "object-1",
      incrementalKey: "",
      logicProperties: [],
      name: "Customer",
      operations: ["modify"],
      primaryKeys: [],
      tags: [],
      updateTime: "",
      updaterName: "",
    });
    mocks.listGrantableUsersForObject.mockResolvedValue([
      {
        account: "alice",
        accountType: "local",
        email: "alice@example.com",
        enabled: true,
        id: "user-a",
        name: "Alice",
        roleIds: [],
        telephone: "",
      },
      {
        account: "bob",
        accountType: "local",
        email: "bob@example.com",
        enabled: true,
        id: "user-b",
        name: "Bob",
        roleIds: [],
        telephone: "",
      },
    ]);
    let resolveAlice!: (value: unknown) => void;
    let resolveBob!: (value: unknown) => void;
    const aliceSnapshot = new Promise((resolve) => {
      resolveAlice = resolve;
    });
    const bobSnapshot = new Promise((resolve) => {
      resolveBob = resolve;
    });
    mocks.listPropertyGrantSnapshot
      .mockImplementationOnce(() => aliceSnapshot)
      .mockImplementationOnce(() => bobSnapshot);

    render(<ObjectTypeAuthorizationScene />);

    fireEvent.click(await screen.findByText("knowledgeNetwork.propertyAuthorizationTabProperty"));
    fireEvent.change(
      await screen.findByRole("textbox", {
        name: "systemAdmin.userPicker.searchAllUsers",
      }),
      { target: { value: "user" } },
    );
    fireEvent.click(await screen.findByRole("option", { name: /Alice/ }));
    await waitFor(() => expect(mocks.listPropertyGrantSnapshot).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.getByRole("option", { name: /Alice/ }).getAttribute("aria-selected")).toBe(
        "true",
      ),
    );
    fireEvent.click(await screen.findByRole("option", { name: /Bob/ }));
    await waitFor(() => expect(mocks.listPropertyGrantSnapshot).toHaveBeenCalledTimes(2));

    await act(async () => {
      resolveBob({
        accessor: { id: "user-b", type: "user" },
        entries: [{ level: "none", propertyName: "email" }],
        objectTypeRef: "network-1/object-1",
      });
      await bobSnapshot;
    });
    await waitFor(() =>
      expect(
        screen.getAllByText("knowledgeNetwork.propertyAuthorizationLevel.none").length,
      ).toBeGreaterThanOrEqual(3),
    );

    await act(async () => {
      resolveAlice({
        accessor: { id: "user-a", type: "user" },
        entries: [{ level: "full", propertyName: "email" }],
        objectTypeRef: "network-1/object-1",
      });
      await aliceSnapshot;
    });
    expect(screen.queryByText("knowledgeNetwork.propertyAuthorizationLevel.full")).toBeNull();
  });
});
