/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createInstance } from "i18next";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { systemAdminEnUS } from "@/modules/system-admin/locales/en-US";
import { systemAdminZhCN } from "@/modules/system-admin/locales/zh-CN";
import type { AdminUser } from "@/modules/system-admin/types/admin";
import type { GrantRecord, ObjectGrant } from "@/modules/system-admin/types/authz";
import { PUBLIC_ACCESSOR_ID } from "@/modules/system-admin/utils/object-grant-guards";

const mocks = vi.hoisted(() => ({
  listGrantableRolesForObject: vi.fn(),
  listGrantableUsersForObject: vi.fn(),
  listObjectGrantsForObject: vi.fn(),
  revokeObjectGrantForObject: vi.fn(),
  revokeObjectGrantsForObject: vi.fn(),
  upsertObjectGrantForObject: vi.fn(),
  useCapability: vi.fn(),
  translateGrantCopy:
    vi.fn<(key: string, options?: Record<string, unknown>) => string | undefined>(),
}));
const appServices = vi.hoisted(() => ({
  message: { error: vi.fn(), success: vi.fn() },
  modal: { confirm: vi.fn() },
  runtimeConfig: {
    currentUser: { id: "u-admin", permissions: ["admin-authz:grant", "admin-authz:revoke"] },
  },
}));
const authorizationRegistry = vi.hoisted(() => ({
  operationsForType: (type: string) =>
    ({
      action_type: [
        { key: "view_detail", label: "view_detail", requires: [] },
        { key: "modify", label: "modify", requires: ["view_detail"] },
        { key: "delete", label: "delete", requires: ["view_detail"] },
        { key: "execute", label: "execute", requires: [] },
      ],
      catalog: [
        { key: "view_detail", label: "view_detail", requires: [] },
        { key: "create", label: "create", requires: [] },
        { key: "modify", label: "modify", requires: [] },
        { key: "delete", label: "delete", requires: [] },
        { key: "authorize", label: "authorize", requires: [] },
        { key: "task_manage", label: "task_manage", requires: ["resource_manage", "view_detail"] },
        { key: "resource_manage", label: "resource_manage", requires: ["view_detail"] },
        { key: "query_data", label: "query_data", requires: [] },
      ],
      resource: [
        { key: "view_detail", label: "view_detail", requires: [] },
        { key: "query_data", label: "query_data", requires: [] },
      ],
    })[type] ?? [],
}));

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) =>
      mocks.translateGrantCopy(key, options) ??
      (key === "systemAdmin.objectGrants.selectedOperationCount"
        ? `${key}:${String(options?.selected)}/${String(options?.total)}`
        : key),
  }),
}));
vi.mock("@/framework/context/use-app-services", () => ({ useAppServices: () => appServices }));
vi.mock("@/framework/entitlement/use-entitlement", () => ({
  useCapability: mocks.useCapability,
}));
vi.mock("@/framework/entitlement/RequireEdition", () => ({
  RequireEdition: ({ children }: { children: ReactNode }) =>
    mocks.useCapability() === "available" ? children : <div>professional-edition-gate</div>,
}));
vi.mock("@/modules/system-admin/services/authz.service", () => ({
  listGrantableRolesForObject: mocks.listGrantableRolesForObject,
  listGrantableUsersForObject: mocks.listGrantableUsersForObject,
  listObjectGrantsForObject: mocks.listObjectGrantsForObject,
  revokeObjectGrantForObject: mocks.revokeObjectGrantForObject,
  revokeObjectGrantsForObject: mocks.revokeObjectGrantsForObject,
  upsertObjectGrantForObject: mocks.upsertObjectGrantForObject,
}));
vi.mock("@/modules/system-admin/hooks/use-authorization-registry", () => ({
  useAuthorizationRegistry: () => ({
    catalogError: undefined,
    catalogLoading: false,
    operationsForType: authorizationRegistry.operationsForType,
    retryAuthorizationRegistry: vi.fn(),
  }),
}));

import { ObjectAuthorizeDrawer } from "./ObjectAuthorizeDrawer";

function source(overrides: Partial<GrantRecord>): GrantRecord {
  return {
    active: true,
    accessorId: "u-mate",
    authoritySource: "admin_authz",
    effect: "allow",
    grantId: "grant-direct-view",
    inherited: false,
    operation: "view_detail",
    policySource: "professional_rule",
    ...overrides,
  };
}

function grant(records: GrantRecord[], overrides: Partial<ObjectGrant> = {}): ObjectGrant {
  const operations = [
    ...new Set(
      records
        .filter((record) => record.active && record.effect === "allow")
        .map((record) => record.operation),
    ),
  ];
  return {
    accessorId: "u-mate",
    effectiveDecisions: operations.map((operation) => ({
      basis: "direct",
      decision: "allow",
      operation,
      requires: [],
    })),
    grants: records,
    objId: "catalog-1",
    objName: "Customer catalog",
    objType: "catalog",
    operations,
    ...overrides,
  };
}

function directoryUser(id: string, name: string, account: string): AdminUser {
  return {
    account,
    accountType: "local",
    email: `${account}@example.com`,
    enabled: true,
    id,
    name,
    roleIds: [],
    telephone: "",
  };
}

function deferred<T>() {
  let reject!: (reason?: unknown) => void;
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, reject, resolve };
}

function rowDeleteButton(accessorId: string) {
  const row = screen
    .getAllByText(accessorId)
    .map((element) => element.closest("tr"))
    .find((element): element is HTMLTableRowElement => element !== null);
  if (!row) {
    throw new Error(`Unable to find the grant row for ${accessorId}`);
  }
  return within(row)
    .getByText("systemAdmin.objectGrants.deleteGrant")
    .closest("button") as HTMLButtonElement;
}

describe("ObjectAuthorizeDrawer source records", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.translateGrantCopy.mockReset();
    mocks.useCapability.mockReturnValue("available");
    mocks.listGrantableUsersForObject.mockResolvedValue([]);
    mocks.listGrantableRolesForObject.mockResolvedValue([]);
    appServices.runtimeConfig.currentUser.id = "u-admin";
    appServices.runtimeConfig.currentUser.permissions = ["admin-authz:grant", "admin-authz:revoke"];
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

  it.each([
    ["en-US", "catalog"],
    ["en-US", "resource"],
    ["zh-CN", "catalog"],
    ["zh-CN", "resource"],
  ])("uses subject-neutral grant copy for %s %s authorization", async (language, objType) => {
    const i18n = createInstance();
    await i18n.init({
      lng: language,
      resources: {
        "en-US": { translation: systemAdminEnUS },
        "zh-CN": { translation: systemAdminZhCN },
      },
    });
    const copyKeys = ["drawerEmpty", "drawerEmptyHelp", "deleteGrantTitle"].map(
      (key) => `systemAdmin.objectGrants.${key}`,
    );
    mocks.translateGrantCopy.mockImplementation((key) =>
      copyKeys.includes(key) ? i18n.t(key) : undefined,
    );
    const empty = language === "en-US" ? "No grants configured yet" : "尚未配置任何授权";
    const help =
      language === "en-US"
        ? "Select a user or role and allowed operations above to add authorization"
        : "请先在上方选择用户或角色并配置允许操作";
    mocks.listObjectGrantsForObject.mockResolvedValue({ accounts: [], grants: [] });
    const props = {
      objId: `${objType}-1`,
      objType,
      objName: "Test object",
      onClose: vi.fn(),
      open: true,
    };
    const view = render(<ObjectAuthorizeDrawer {...props} />);
    expect(await screen.findByText(empty)).toBeInTheDocument();
    expect(screen.getByText(help)).toBeInTheDocument();
    fireEvent.click(screen.getByText("knowledgeNetwork.propertyAuthorizationRole"));
    expect(screen.getByText(empty)).toBeInTheDocument();
    expect(screen.getByText(help)).toBeInTheDocument();
    expect(mocks.upsertObjectGrantForObject).not.toHaveBeenCalled();
    view.unmount();

    mocks.listObjectGrantsForObject.mockResolvedValue({
      accounts: [],
      grants: [
        ...(["user", "role"] as const).map((accessorType) =>
          grant(
            [source({ accessorId: `${accessorType}-subject`, grantId: `${accessorType}-grant` })],
            {
              accessorId: `${accessorType}-subject`,
              accessorName: `${accessorType}-subject`,
              accessorType,
              objId: props.objId,
              objType,
            },
          ),
        ),
      ],
    });
    render(<ObjectAuthorizeDrawer {...props} />);
    await screen.findByText("role-subject");
    for (const subject of ["user", "role"]) {
      // The composer selection must not affect the grant row being revoked.
      fireEvent.click(screen.getByText("knowledgeNetwork.propertyAuthorizationUser"));
      fireEvent.click(rowDeleteButton(`${subject}-subject`));
      expect(appServices.modal.confirm).toHaveBeenLastCalledWith(
        expect.objectContaining({
          title: language === "en-US" ? "Delete grant" : "删除授权",
        }),
      );
      expect(mocks.revokeObjectGrantsForObject).toHaveBeenCalledTimes(subject === "user" ? 0 : 1);
      const confirmation = appServices.modal.confirm.mock.calls.at(-1)![0] as {
        onOk: () => Promise<void>;
      };
      await act(async () => {
        await confirmation.onOk();
      });
      expect(mocks.revokeObjectGrantsForObject).toHaveBeenLastCalledWith([`${subject}-grant`]);
    }
    const roleRow = screen.getByText("role-subject").closest("tr")!;
    fireEvent.click(within(roleRow).getByText("common.viewDetails"));
    expect(await screen.findByText("role-grant")).toBeInTheDocument();
    expect(mocks.revokeObjectGrantsForObject).toHaveBeenCalledTimes(2);
  });

  it("shows allow and deny counts before revoking a mixed grant in bulk", async () => {
    const i18n = createInstance();
    await i18n.init({ lng: "en-US", resources: { "en-US": { translation: systemAdminEnUS } } });
    const confirmationKey = "systemAdmin.objectGrants.deleteGrantWithDenyConfirm";
    mocks.translateGrantCopy.mockImplementation((key, options) =>
      key === confirmationKey ? i18n.t(key, options ?? {}) : undefined,
    );
    mocks.listObjectGrantsForObject.mockResolvedValue({
      accounts: [],
      grants: [
        grant(
          [
            source({ grantId: "allow-view" }),
            source({ effect: "deny", grantId: "deny-execute", operation: "execute" }),
          ],
          { accessorName: "Alice", objType: "action_type", objId: "kn/action-1" },
        ),
      ],
    });

    render(
      <ObjectAuthorizeDrawer
        objId="kn/action-1"
        objName="Approve order"
        objType="action_type"
        onClose={vi.fn()}
        open
      />,
    );
    await screen.findByText("Alice");
    fireEvent.click(rowDeleteButton("Alice"));
    expect(appServices.modal.confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        content:
          "Remove direct rules for Alice (1 allow, 1 deny). " +
          "Removing deny rules may restore access through existing grants or inheritance.",
      }),
    );
    expect(mocks.revokeObjectGrantsForObject).not.toHaveBeenCalled();
  });

  it("shows a retryable main error when object grants fail to load", async () => {
    mocks.listObjectGrantsForObject
      .mockRejectedValueOnce(new Error("object grants unavailable"))
      .mockResolvedValueOnce({ accounts: [], grants: [] });

    render(
      <ObjectAuthorizeDrawer
        objId="catalog-1"
        objName="Customer catalog"
        objType="catalog"
        onClose={vi.fn()}
        open
      />,
    );

    expect(await screen.findByText("object grants unavailable")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "common.retry" }));
    await waitFor(() => expect(mocks.listObjectGrantsForObject).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText("object grants unavailable")).toBeNull());
  });

  it("never exposes grants from the previous resource while the next resource is loading or fails", async () => {
    const nextResource = deferred<{ accounts: []; grants: [] }>();
    mocks.listObjectGrantsForObject
      .mockResolvedValueOnce({
        accounts: [],
        grants: [
          grant([source({ accessorId: "old-user" })], {
            accessorId: "old-user",
            objId: "catalog-old",
            objName: "Old catalog",
          }),
        ],
      })
      .mockImplementationOnce(() => nextResource.promise);

    const onClose = vi.fn();
    const { rerender } = render(
      <ObjectAuthorizeDrawer
        objId="catalog-old"
        objName="Old catalog"
        objType="catalog"
        onClose={onClose}
        open
      />,
    );
    expect(await screen.findByText("old-user")).not.toBeNull();

    rerender(
      <ObjectAuthorizeDrawer
        objId="catalog-new"
        objName="New catalog"
        objType="catalog"
        onClose={onClose}
        open
      />,
    );
    await waitFor(() => expect(mocks.listObjectGrantsForObject).toHaveBeenCalledTimes(2));
    expect(screen.queryByText("old-user")).toBeNull();

    act(() => nextResource.reject(new Error("new resource unavailable")));
    expect(await screen.findByText("new resource unavailable")).not.toBeNull();
    expect(screen.queryByText("old-user")).toBeNull();
    expect(mocks.revokeObjectGrantsForObject).not.toHaveBeenCalled();
  });

  it("refills and replaces the current administrator source with the full edited operation set", async () => {
    const alice = directoryUser("user-1", "Alice", "alice");
    const initialGrant = grant(
      [
        source({ accessorId: alice.id, createdBy: "u-admin" }),
        source({
          accessorId: alice.id,
          createdBy: "u-other",
          grantId: "grant-other-modify",
          operation: "modify",
        }),
        source({
          accessorId: alice.id,
          authoritySource: "owner_delegate",
          createdBy: "u-owner",
          grantId: "grant-owner-delete",
          operation: "delete",
        }),
        source({
          accessorId: alice.id,
          createdBy: "u-admin",
          grantId: "grant-inherited-execute",
          inherited: true,
          operation: "execute",
        }),
      ],
      {
        accessorId: alice.id,
        accessorName: alice.name,
        accessorType: "user",
        objType: "action_type",
      },
    );
    const updatedGrant = grant(
      [
        source({ accessorId: alice.id, createdBy: "u-admin" }),
        source({
          accessorId: alice.id,
          createdBy: "u-admin",
          grantId: "grant-admin-execute",
          operation: "execute",
        }),
      ],
      {
        accessorId: alice.id,
        accessorName: alice.name,
        accessorType: "user",
        objType: "action_type",
      },
    );
    mocks.listObjectGrantsForObject
      .mockResolvedValueOnce({ accounts: [alice], grants: [initialGrant] })
      .mockResolvedValue({ accounts: [alice], grants: [updatedGrant] });

    render(
      <ObjectAuthorizeDrawer
        objId="action-1"
        objName="Approve order"
        objType="action_type"
        onClose={vi.fn()}
        open
      />,
    );
    await screen.findByText("Alice");
    fireEvent.mouseDown(
      screen.getByRole("combobox", { name: "systemAdmin.objectGrants.grantUserLabel" }),
    );
    fireEvent.click(await screen.findByRole("option", { name: /Alice/ }));

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /view_detail/ })).toHaveAttribute(
        "aria-pressed",
        "true",
      ),
    );
    expect(screen.getByRole("button", { name: /modify/ })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "delete (delete)" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(screen.getByRole("button", { name: /execute/ })).toHaveAttribute(
      "aria-pressed",
      "false",
    );

    fireEvent.click(screen.getByRole("button", { name: /execute/ }));
    fireEvent.click(
      screen.getByRole("button", { name: /systemAdmin\.objectGrants\.(addGrant|saveGrant)/ }),
    );
    await waitFor(() =>
      expect(mocks.upsertObjectGrantForObject).toHaveBeenCalledWith({
        accessorId: alice.id,
        accessorType: "user",
        effect: "allow",
        objId: "action-1",
        objName: "Approve order",
        objSub: undefined,
        objType: "action_type",
        operations: ["view_detail", "execute"],
      }),
    );
    await waitFor(() => expect(mocks.listObjectGrantsForObject).toHaveBeenCalledTimes(2));

    fireEvent.mouseDown(
      screen.getByRole("combobox", { name: "systemAdmin.objectGrants.grantUserLabel" }),
    );
    fireEvent.click(await screen.findByRole("option", { name: /Alice/ }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /view_detail/ })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      expect(screen.getByRole("button", { name: /execute/ })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
    });
  }, 20_000);

  it("clears the permission draft when the selected subject or subject type changes", async () => {
    const alice = directoryUser("user-1", "Alice", "alice");
    const bob = directoryUser("user-2", "Bob", "bob");
    mocks.listGrantableRolesForObject.mockResolvedValue([
      { description: "Executes actions", id: "role-executors", name: "Executors" },
    ]);
    mocks.listObjectGrantsForObject.mockResolvedValue({
      accounts: [alice, bob],
      grants: [
        grant([source({ accessorId: alice.id, createdBy: "u-admin" })], {
          accessorId: alice.id,
          accessorName: alice.name,
          accessorType: "user",
          objType: "action_type",
        }),
        grant(
          [
            source({
              accessorId: "role-executors",
              createdBy: "u-admin",
              grantId: "grant-role-view",
            }),
            source({
              accessorId: "role-executors",
              createdBy: "u-admin",
              grantId: "grant-role-execute",
              operation: "execute",
            }),
          ],
          {
            accessorId: "role-executors",
            accessorName: "Executors",
            accessorType: "role",
            objType: "action_type",
          },
        ),
      ],
    });

    render(
      <ObjectAuthorizeDrawer
        objId="action-1"
        objName="Approve order"
        objType="action_type"
        onClose={vi.fn()}
        open
      />,
    );
    await screen.findByText("Alice");
    const userPicker = screen.getByRole("combobox", {
      name: "systemAdmin.objectGrants.grantUserLabel",
    });
    fireEvent.mouseDown(userPicker);
    fireEvent.click(await screen.findByRole("option", { name: /Alice/ }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /view_detail/ })).toHaveAttribute(
        "aria-pressed",
        "true",
      ),
    );

    fireEvent.mouseDown(userPicker);
    fireEvent.click(await screen.findByRole("option", { name: /Bob/ }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /view_detail/ })).toHaveAttribute(
        "aria-pressed",
        "false",
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: /execute/ }));
    fireEvent.click(screen.getByText("knowledgeNetwork.propertyAuthorizationRole"));
    expect(screen.getByRole("button", { name: /execute/ })).toHaveAttribute(
      "aria-pressed",
      "false",
    );

    fireEvent.mouseDown(
      screen.getByRole("combobox", {
        name: "knowledgeNetwork.propertyAuthorizationSearchRole",
      }),
    );
    fireEvent.click(await screen.findByRole("option", { name: /Executors/ }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /view_detail/ })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      expect(screen.getByRole("button", { name: /execute/ })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
    });
  }, 20_000);

  it("keeps an unsaved draft when another grant is revoked and the snapshot reloads", async () => {
    const alice = directoryUser("user-1", "Alice", "alice");
    const bob = directoryUser("user-2", "Bob", "bob");
    const aliceGrant = () =>
      grant([source({ accessorId: alice.id, createdBy: "u-admin" })], {
        accessorId: alice.id,
        accessorName: alice.name,
        accessorType: "user",
        objType: "action_type",
      });
    const bobGrant = grant([source({ accessorId: bob.id, createdBy: "u-admin" })], {
      accessorId: bob.id,
      accessorName: bob.name,
      accessorType: "user",
      objType: "action_type",
    });
    mocks.listObjectGrantsForObject
      .mockResolvedValueOnce({ accounts: [alice, bob], grants: [aliceGrant(), bobGrant] })
      .mockResolvedValue({ accounts: [alice], grants: [aliceGrant()] });

    render(
      <ObjectAuthorizeDrawer
        objId="action-1"
        objName="Approve order"
        objType="action_type"
        onClose={vi.fn()}
        open
      />,
    );
    await screen.findByText("Alice");
    fireEvent.mouseDown(
      screen.getByRole("combobox", { name: "systemAdmin.objectGrants.grantUserLabel" }),
    );
    fireEvent.click(await screen.findByRole("option", { name: /Alice/ }));
    fireEvent.click(screen.getByRole("button", { name: /execute/ }));
    expect(screen.getByRole("button", { name: /execute/ })).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(rowDeleteButton("Bob"));
    const confirmation = appServices.modal.confirm.mock.calls.at(-1)?.[0] as {
      onOk: () => Promise<void>;
    };
    await act(async () => confirmation.onOk());
    await waitFor(() => expect(mocks.listObjectGrantsForObject).toHaveBeenCalledTimes(2));

    expect(screen.getByRole("button", { name: /execute/ })).toHaveAttribute("aria-pressed", "true");
  }, 20_000);

  it("rehydrates the current subject after one of its sources is revoked", async () => {
    const alice = directoryUser("user-1", "Alice", "alice");
    const aliceGrant = grant(
      [source({ accessorId: alice.id, createdBy: "u-admin", operation: "execute" })],
      {
        accessorId: alice.id,
        accessorName: alice.name,
        accessorType: "user",
        objType: "action_type",
      },
    );
    mocks.listObjectGrantsForObject
      .mockResolvedValueOnce({ accounts: [alice], grants: [aliceGrant] })
      .mockResolvedValue({ accounts: [alice], grants: [] });

    render(
      <ObjectAuthorizeDrawer
        objId="action-1"
        objName="Approve order"
        objType="action_type"
        onClose={vi.fn()}
        open
      />,
    );
    await screen.findByText("Alice");
    fireEvent.mouseDown(
      screen.getByRole("combobox", { name: "systemAdmin.objectGrants.grantUserLabel" }),
    );
    fireEvent.click(await screen.findByRole("option", { name: /Alice/ }));
    expect(screen.getByRole("button", { name: /execute/ })).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByText("common.viewDetails"));
    fireEvent.click(
      screen.getAllByText("systemAdmin.objectGrants.deleteGrant").at(-1) as HTMLElement,
    );
    const confirmation = appServices.modal.confirm.mock.calls.at(-1)?.[0] as {
      onOk: () => Promise<void>;
    };
    await act(async () => confirmation.onOk());

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /execute/ })).toHaveAttribute(
        "aria-pressed",
        "false",
      ),
    );
  }, 20_000);

  it("edits delegated knowledge-network denies separately and clears only their own sources", async () => {
    appServices.runtimeConfig.currentUser.id = "u-owner";
    appServices.runtimeConfig.currentUser.permissions = [];
    const savedDeny = source({
      authoritySource: "owner_delegate",
      createdBy: "u-owner",
      effect: "deny",
      grantId: "owner-deny",
      operation: "execute",
    });
    mocks.listObjectGrantsForObject.mockResolvedValue({
      accounts: [],
      grants: [
        grant(
          [
            source({ authoritySource: "owner_delegate", createdBy: "u-owner" }),
            savedDeny,
            source({
              ...savedDeny,
              createdBy: "other-owner",
              grantId: "other-deny",
              operation: "delete",
            }),
          ],
          { objId: "kn/action-1", objType: "action_type" },
        ),
      ],
    });
    const { rerender } = render(
      <ObjectAuthorizeDrawer
        objectAuthorized
        objId="kn/action-1"
        objName="Approve order"
        objType="action_type"
        onClose={vi.fn()}
        open
        prefillGranteeId="u-mate"
      />,
    );
    const view = () => screen.getByRole("button", { name: /view_detail/ });
    const execute = screen.getByRole("button", { name: /execute/ });
    const modify = screen.getByRole("button", { name: /modify/ });
    const save = () => screen.getByRole("button", { name: /systemAdmin\.objectGrants\.saveGrant/ });
    await waitFor(() => expect(view()).toHaveAttribute("aria-pressed", "true"));
    fireEvent.click(screen.getByText("systemAdmin.objectGrants.effectDeny"));
    expect(screen.getByText("systemAdmin.objectGrants.grantDeniedOperationsLabel")).toBeVisible();
    expect(
      screen.getByRole("group", { name: "systemAdmin.objectGrants.grantDeniedOperationsLabel" }),
    ).toBeVisible();
    expect(view()).toHaveAttribute("aria-pressed", "false");
    expect(execute).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /delete \(delete\)/ })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    fireEvent.click(modify);
    expect(view()).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(save());
    await waitFor(() =>
      expect(mocks.upsertObjectGrantForObject).toHaveBeenCalledWith(
        expect.objectContaining({ effect: "deny", operations: ["execute", "modify"] }),
      ),
    );
    expect(mocks.revokeObjectGrantsForObject).not.toHaveBeenCalled();
    await waitFor(() => expect(save()).toBeDisabled());

    rerender(
      <ObjectAuthorizeDrawer
        objectAuthorized
        objId="kn/action-1"
        objName="Approve order"
        objType="action_type"
        onClose={vi.fn()}
        open={false}
        prefillGranteeId="u-mate"
      />,
    );
    rerender(
      <ObjectAuthorizeDrawer
        objectAuthorized
        objId="kn/action-1"
        objName="Approve order"
        objType="action_type"
        onClose={vi.fn()}
        open
        prefillGranteeId="u-mate"
      />,
    );
    await waitFor(() => expect(view()).toHaveAttribute("aria-pressed", "true"));
    fireEvent.click(screen.getByText("systemAdmin.objectGrants.effectDeny"));
    fireEvent.click(
      screen.getByRole("button", { name: "systemAdmin.objectGrants.clearOperations" }),
    );
    fireEvent.click(save());
    await waitFor(() =>
      expect(mocks.revokeObjectGrantsForObject).toHaveBeenCalledWith(["owner-deny"]),
    );
  });

  it("waits for the current resource grants before hydrating a prefilled subject", async () => {
    const response = deferred<{ accounts: AdminUser[]; grants: ObjectGrant[] }>();
    const alice = directoryUser("user-1", "Alice", "alice");
    mocks.listObjectGrantsForObject.mockImplementationOnce(() => response.promise);

    render(
      <ObjectAuthorizeDrawer
        objId="action-1"
        objName="Approve order"
        objType="action_type"
        onClose={vi.fn()}
        open
        prefillGranteeId={alice.id}
      />,
    );
    const addButton = screen.getByRole("button", {
      name: /systemAdmin\.objectGrants\.(addGrant|saveGrant)/,
    });
    expect(addButton).toBeDisabled();
    expect(screen.getByRole("button", { name: /view_detail/ })).toHaveAttribute(
      "aria-pressed",
      "false",
    );

    act(() =>
      response.resolve({
        accounts: [alice],
        grants: [
          grant([source({ accessorId: alice.id, createdBy: "u-admin" })], {
            accessorId: alice.id,
            accessorName: alice.name,
            accessorType: "user",
            objType: "action_type",
          }),
        ],
      }),
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /view_detail/ })).toHaveAttribute(
        "aria-pressed",
        "true",
      ),
    );
    expect(addButton).toBeDisabled();
    expect(mocks.upsertObjectGrantForObject).not.toHaveBeenCalled();
  });

  it("renders the backend effective decision instead of merging source operations", async () => {
    mocks.listObjectGrantsForObject.mockResolvedValue({
      accounts: [],
      grants: [
        grant(
          [
            source({}),
            source({ grantId: "role-view", inherited: true, policySource: "role_permission" }),
          ],
          {
            effectiveDecisions: [
              {
                basis: "direct",
                decision: "deny",
                deniedRequirement: "view_detail",
                operation: "modify",
                requires: ["view_detail"],
              },
            ],
          },
        ),
      ],
    });

    render(
      <ObjectAuthorizeDrawer
        objId="catalog-1"
        objName="Customer catalog"
        objType="catalog"
        onClose={vi.fn()}
        open
      />,
    );
    await act(async () => {});

    expect(screen.getByLabelText(/systemAdmin\.objectGrants\.permissionDenied/)).not.toBeNull();
    fireEvent.click(screen.getByText("common.viewDetails"));
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.getAllByText("systemAdmin.objectGrants.readOnlySource")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "common.back" }));
    expect(screen.getByText("systemAdmin.objectGrants.grantDetails")).not.toBeNull();
  });

  it("renders the object-scoped response name without waiting for the user cache", async () => {
    mocks.listObjectGrantsForObject.mockResolvedValue({
      accounts: [],
      grants: [
        grant([source({})], {
          accessorAccount: "b",
          accessorName: "普通用户 B",
        }),
      ],
    });

    render(
      <ObjectAuthorizeDrawer
        objId="catalog-1"
        objName="Customer catalog"
        objType="catalog"
        onClose={vi.fn()}
        open
      />,
    );
    await act(async () => {});

    expect(screen.getByText("普通用户 B")).not.toBeNull();
    expect(screen.getByText("b")).not.toBeNull();
    expect(screen.queryByText("u-mate")).toBeNull();
  });

  it("shows a grantor name when it is present in the object-scoped response", async () => {
    const grantor = {
      account: "grantor.account",
      accountType: "local",
      email: "",
      enabled: true,
      id: "u-grantor",
      name: "Grantor B",
      roleIds: [],
      telephone: "",
    };
    mocks.listObjectGrantsForObject.mockResolvedValue({
      accounts: [grantor],
      grants: [
        grant([source({ createdBy: "u-grantor" })], {
          accessorName: "Grantee C",
        }),
      ],
    });

    render(
      <ObjectAuthorizeDrawer
        objId="catalog-1"
        objName="Customer catalog"
        objType="catalog"
        onClose={vi.fn()}
        open
      />,
    );
    await act(async () => {});
    fireEvent.click(screen.getByText("common.viewDetails"));

    expect(screen.getAllByText("systemAdmin.objectGrants.actualGrantor")).not.toHaveLength(0);
    expect(screen.getByText("Grantor B")).not.toBeNull();
    expect(screen.getByText("grantor.account")).not.toBeNull();
  });

  it.each(["user", "role"] as const)(
    "shows a %s grant creator absent from the grantee cache",
    async (accessorType) => {
      mocks.listObjectGrantsForObject.mockResolvedValue({
        accounts: [],
        grants: [
          grant(
            [
              source({
                createdBy: "u-grantor",
                createdByName: "Administrator",
                createdByAccount: "admin",
              }),
            ],
            { accessorName: "Readers", accessorType },
          ),
        ],
      });
      render(
        <ObjectAuthorizeDrawer
          objId="catalog-1"
          objName="Catalog"
          objType="catalog"
          onClose={vi.fn()}
          open
        />,
      );
      await act(async () => {});
      fireEvent.click(screen.getByText("common.viewDetails"));
      expect(screen.getByText("Administrator")).toBeInTheDocument();
      expect(screen.getByText("admin")).toBeInTheDocument();
      expect(screen.queryByText("u-grantor")).not.toBeInTheDocument();
    },
  );

  it("falls back to the raw grantee id without querying the administrator directory", async () => {
    mocks.listObjectGrantsForObject.mockResolvedValue({
      accounts: [],
      grants: [grant([source({})])],
    });

    render(
      <ObjectAuthorizeDrawer
        objId="catalog-1"
        objName="Customer catalog"
        objType="catalog"
        onClose={vi.fn()}
        open
      />,
    );
    await act(async () => {});

    expect(screen.getByText("u-mate")).not.toBeNull();
    expect(screen.queryByText("systemAdmin.objectGrants.retryGranteeLookup")).toBeNull();
  });

  it("renders a role subject from the object-scoped response", async () => {
    mocks.listObjectGrantsForObject.mockResolvedValue({
      accounts: [],
      grants: [
        grant([source({ accessorId: "role-readers" })], {
          accessorId: "role-readers",
          accessorName: "Readers",
          accessorType: "role",
        }),
      ],
    });

    render(
      <ObjectAuthorizeDrawer
        objId="catalog-1"
        objName="Customer catalog"
        objType="catalog"
        onClose={vi.fn()}
        open
      />,
    );
    await act(async () => {});

    expect(screen.getByText("Readers")).not.toBeNull();
    expect(screen.queryByText("systemAdmin.objectGrants.deletedUser")).toBeNull();
  });

  it("renders the public subject from the object-scoped response", async () => {
    mocks.listObjectGrantsForObject.mockResolvedValue({
      accounts: [],
      grants: [
        grant([source({ accessorId: PUBLIC_ACCESSOR_ID })], {
          accessorId: PUBLIC_ACCESSOR_ID,
          accessorType: "public",
        }),
      ],
    });

    render(
      <ObjectAuthorizeDrawer
        objId="catalog-1"
        objName="Customer catalog"
        objType="catalog"
        onClose={vi.fn()}
        open
      />,
    );
    await act(async () => {});

    expect(screen.getByText("systemAdmin.objectGrants.publicSubject")).not.toBeNull();
    expect(screen.queryByText("systemAdmin.objectGrants.deletedUser")).toBeNull();
  });

  it("revokes one direct source by stable grant_id", async () => {
    mocks.listObjectGrantsForObject.mockResolvedValue({
      accounts: [],
      grants: [grant([source({})])],
    });
    render(
      <ObjectAuthorizeDrawer
        objId="catalog-1"
        objName="Customer catalog"
        objType="catalog"
        onClose={vi.fn()}
        open
      />,
    );
    await act(async () => {});

    fireEvent.click(screen.getByText("common.viewDetails"));
    const deleteActions = screen.getAllByText("systemAdmin.objectGrants.deleteGrant");
    fireEvent.click(deleteActions.at(-1) as HTMLElement);
    const config = appServices.modal.confirm.mock.calls[0]?.[0] as { onOk: () => Promise<void> };
    await config.onOk();

    expect(mocks.revokeObjectGrantForObject).toHaveBeenCalledWith("grant-direct-view");
  });

  it("allows ordinary direct grants for a built-in administrator to be revoked", async () => {
    const administrator = {
      account: "local-admin",
      accountType: "local",
      builtin: true,
      email: "",
      enabled: true,
      id: "u-admin",
      name: "Local Admin",
      roleIds: [],
      telephone: "",
    };
    mocks.listObjectGrantsForObject.mockResolvedValue({
      accounts: [administrator],
      grants: [
        grant([source({ accessorId: "u-admin", grantId: "grant-admin-view" })], {
          accessorId: "u-admin",
        }),
      ],
    });
    render(
      <ObjectAuthorizeDrawer
        objId="catalog-1"
        objName="Customer catalog"
        objType="catalog"
        onClose={vi.fn()}
        open
      />,
    );
    await act(async () => {});

    const deleteButton = rowDeleteButton("Local Admin");
    expect(deleteButton.disabled).toBe(false);
    fireEvent.click(deleteButton);
    const config = appServices.modal.confirm.mock.calls[0]?.[0] as {
      onOk: () => Promise<void>;
    };
    await config.onOk();

    expect(mocks.revokeObjectGrantsForObject).toHaveBeenCalledWith(["grant-admin-view"]);
  });

  it("keeps prerequisites selected in the explicit operation picker", async () => {
    mocks.listObjectGrantsForObject.mockResolvedValue({ accounts: [], grants: [] });
    render(
      <ObjectAuthorizeDrawer
        objId="catalog-1"
        objName="Customer catalog"
        objType="catalog"
        onClose={vi.fn()}
        open
      />,
    );
    await act(async () => {});

    const viewOperation = screen.getByRole("button", { name: /view_detail/ });
    fireEvent.click(screen.getByRole("button", { name: /resource_manage/ }));

    expect(viewOperation.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(viewOperation);
    expect(viewOperation.getAttribute("aria-pressed")).toBe("true");
  });

  it("selects and protects the full task-management dependency chain", async () => {
    mocks.listObjectGrantsForObject.mockResolvedValue({ accounts: [], grants: [] });
    render(
      <ObjectAuthorizeDrawer
        objId="catalog-1"
        objName="Customer catalog"
        objType="catalog"
        onClose={vi.fn()}
        open
      />,
    );
    await act(async () => {});

    const task = screen.getByRole("button", { name: /task_manage/ });
    const manage = screen.getByRole("button", { name: /resource_manage/ });
    const view = screen.getByRole("button", { name: /view_detail/ });
    fireEvent.click(task);
    for (const operation of [task, manage, view]) {
      expect(operation).toHaveAttribute("aria-pressed", "true");
    }
    fireEvent.click(manage);
    fireEvent.click(view);
    expect(manage).toHaveAttribute("aria-pressed", "true");
    expect(view).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(task);
    expect(task).toHaveAttribute("aria-pressed", "false");
    expect(manage).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(manage);
    fireEvent.click(view);
    expect(manage).toHaveAttribute("aria-pressed", "false");
    expect(view).toHaveAttribute("aria-pressed", "false");
  });

  it("renders a stable permission summary and a dedicated empty state", async () => {
    mocks.listObjectGrantsForObject.mockResolvedValue({ accounts: [], grants: [] });
    render(
      <ObjectAuthorizeDrawer
        objId="resource-1"
        objName="Orders"
        objType="resource"
        onClose={vi.fn()}
        open
      />,
    );
    await act(async () => {});

    expect(screen.getByText("systemAdmin.objectGrants.newGrantTitle")).not.toBeNull();
    expect(screen.getByText("systemAdmin.objectGrants.drawerEmptyHelp")).not.toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("requires explicit full business access selection in community mode", async () => {
    mocks.useCapability.mockReturnValue("not-licensed");
    mocks.listObjectGrantsForObject.mockResolvedValue({
      accounts: [],
      grants: [
        grant([], { accessorId: "empty-admin", operations: [] }),
        grant(
          [
            source({
              accessorId: "u-community",
              grantId: "community-bundle-1",
              operation: "full_business_access",
              policySource: "community_bundle",
            }),
          ],
          {
            accessorId: "u-community",
            bundle: "full_business_access",
            operations: ["full_business_access"],
          },
        ),
      ],
    });
    render(
      <ObjectAuthorizeDrawer
        objId="catalog-1"
        objName="Customer catalog"
        objType="catalog"
        onClose={vi.fn()}
        open
        prefillGranteeId="u-new"
      />,
    );
    await act(async () => {});

    const bundleButton = screen.getByRole("button", { name: /full_business_access/ });
    const addButton = screen.getByRole("button", {
      name: /systemAdmin\.objectGrants\.(addGrant|saveGrant)/,
    });
    expect(bundleButton.getAttribute("aria-pressed")).toBe("false");
    expect(addButton.hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("systemAdmin.objectGrants.grantNeedsBundle")).not.toBeNull();
    expect(screen.getByText("systemAdmin.objectGrants.selectedOperationCount:0/1")).not.toBeNull();
    expect(screen.queryByText("empty-admin")).toBeNull();
    expect(
      screen.getByRole("columnheader", { name: "systemAdmin.objectGrants.effectivePermissions" }),
    ).toBeInTheDocument();

    fireEvent.click(bundleButton);

    expect(bundleButton.getAttribute("aria-pressed")).toBe("true");
    expect(addButton.hasAttribute("disabled")).toBe(false);
    expect(screen.getByText("systemAdmin.objectGrants.grantBundleReady")).not.toBeNull();
    fireEvent.click(addButton);
    await act(async () => {});

    expect(mocks.upsertObjectGrantForObject).toHaveBeenCalledWith({
      accessorId: "u-new",
      accessorType: "user",
      bundle: "full_business_access",
      objId: "catalog-1",
      objName: "Customer catalog",
      objSub: undefined,
      objType: "catalog",
    });
  });

  it("preserves a selected Community bundle when the grantee is picked afterward", async () => {
    const alice = directoryUser("user-1", "Alice", "alice");
    mocks.useCapability.mockReturnValue("not-licensed");
    mocks.listObjectGrantsForObject.mockResolvedValue({ accounts: [alice], grants: [] });

    render(
      <ObjectAuthorizeDrawer
        objId="catalog-1"
        objName="Customer catalog"
        objType="catalog"
        onClose={vi.fn()}
        open
      />,
    );
    await screen.findByText("systemAdmin.objectGrants.newGrantTitle");
    const bundleButton = screen.getByRole("button", { name: /full_business_access/ });
    // The form heading renders before the grant list resolves, and the bundle button stays
    // disabled until it does; a click on a disabled button is silently dropped.
    await waitFor(() => expect(bundleButton).toBeEnabled());
    fireEvent.click(bundleButton);
    await waitFor(() => expect(bundleButton).toHaveAttribute("aria-pressed", "true"), {
      timeout: 5_000,
    });

    fireEvent.mouseDown(
      screen.getByRole("combobox", { name: "systemAdmin.objectGrants.grantUserLabel" }),
    );
    fireEvent.click(await screen.findByRole("option", { name: /Alice/ }));

    await waitFor(() => {
      expect(bundleButton).toHaveAttribute("aria-pressed", "true");
      expect(
        screen.getByRole("button", { name: /systemAdmin\.objectGrants\.(addGrant|saveGrant)/ }),
      ).toBeEnabled();
    });
  }, 20_000);

  it("opens on a prefilled role when launched from a role view", async () => {
    mocks.listObjectGrantsForObject.mockResolvedValue({ accounts: [], grants: [] });
    mocks.listGrantableRolesForObject.mockResolvedValue([
      { description: "", id: "role-sales", name: "Sales" },
    ]);
    render(
      <ObjectAuthorizeDrawer
        objId="action-1"
        objName="Approve order"
        objType="action_type"
        onClose={vi.fn()}
        open
        prefillGranteeId="role-sales"
        prefillGranteeType="role"
      />,
    );
    await waitFor(() =>
      expect(
        screen
          .getByText("knowledgeNetwork.propertyAuthorizationRole")
          .closest("label")
          ?.querySelector("input"),
      ).toBeChecked(),
    );
  });

  it("grants the current resource to an existing role without loading role members", async () => {
    mocks.listObjectGrantsForObject.mockResolvedValue({ accounts: [], grants: [] });
    mocks.listGrantableRolesForObject.mockResolvedValue([
      { description: "Reads catalogs", id: "role-readers", name: "Readers" },
    ]);
    render(
      <ObjectAuthorizeDrawer
        objId="catalog-1"
        objName="Customer catalog"
        objType="catalog"
        onClose={vi.fn()}
        open
      />,
    );
    await screen.findByText("systemAdmin.objectGrants.newGrantTitle");

    fireEvent.click(screen.getByText("knowledgeNetwork.propertyAuthorizationRole"));
    fireEvent.mouseDown(
      screen.getByRole("combobox", {
        name: "knowledgeNetwork.propertyAuthorizationSearchRole",
      }),
    );
    fireEvent.click(await screen.findByRole("option", { name: /Readers/ }));
    fireEvent.click(screen.getByRole("button", { name: /view_detail/ }));
    expect(screen.getByText("systemAdmin.objectGrants.grantRoleReady")).not.toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: /systemAdmin\.objectGrants\.(addGrant|saveGrant)/ }),
    );

    await waitFor(() =>
      expect(mocks.upsertObjectGrantForObject).toHaveBeenCalledWith({
        accessorId: "role-readers",
        accessorType: "role",
        effect: "allow",
        objId: "catalog-1",
        objName: "Customer catalog",
        objSub: undefined,
        objType: "catalog",
        operations: ["view_detail"],
      }),
    );
  });

  it("describes a full business access grant as applying to the selected role", async () => {
    mocks.useCapability.mockReturnValue("not-licensed");
    mocks.listObjectGrantsForObject.mockResolvedValue({ accounts: [], grants: [] });
    mocks.listGrantableRolesForObject.mockResolvedValue([
      { description: "Reads catalogs", id: "role-readers", name: "Readers" },
    ]);
    render(
      <ObjectAuthorizeDrawer
        objId="catalog-1"
        objName="Customer catalog"
        objType="catalog"
        onClose={vi.fn()}
        open
      />,
    );
    await screen.findByText("systemAdmin.objectGrants.newGrantTitle");

    fireEvent.click(screen.getByText("knowledgeNetwork.propertyAuthorizationRole"));
    fireEvent.mouseDown(
      screen.getByRole("combobox", {
        name: "knowledgeNetwork.propertyAuthorizationSearchRole",
      }),
    );
    fireEvent.click(await screen.findByRole("option", { name: /Readers/ }));
    fireEvent.click(screen.getByRole("button", { name: /full_business_access/ }));

    expect(screen.getByText("systemAdmin.objectGrants.grantRoleBundleReady")).not.toBeNull();
  });

  it("does not downgrade an unknown capability snapshot to the Community bundle", async () => {
    mocks.useCapability.mockReturnValue("unknown");
    mocks.listObjectGrantsForObject.mockResolvedValue({
      accounts: [],
      grants: [grant([source({})])],
    });

    render(
      <ObjectAuthorizeDrawer
        objId="catalog-1"
        objName="Customer catalog"
        objType="catalog"
        onClose={vi.fn()}
        open
        prefillGranteeId="u-new"
      />,
    );
    await act(async () => {});

    expect(screen.getByText("professional-edition-gate")).not.toBeNull();
    expect(screen.queryByRole("button", { name: /full_business_access/ })).toBeNull();
    expect(screen.queryByText("systemAdmin.objectGrants.newGrantTitle")).toBeNull();
    expect(mocks.upsertObjectGrantForObject).not.toHaveBeenCalled();
  });

  it("gates child-resource authorization instead of offering the Community bundle", async () => {
    mocks.useCapability.mockReturnValue("not-licensed");
    mocks.listObjectGrantsForObject.mockResolvedValue({ accounts: [], grants: [] });

    render(
      <ObjectAuthorizeDrawer
        objId="network-1/action-1"
        objName="Submit order"
        objType="action_type"
        onClose={vi.fn()}
        open
      />,
    );
    await act(async () => {});

    expect(screen.getByText("professional-edition-gate")).not.toBeNull();
    expect(screen.queryByRole("button", { name: /full_business_access/ })).toBeNull();
  });

  it("blocks deleting a prerequisite source while an allowed operation depends on it", async () => {
    const dependentGrant = grant([
      source({}),
      source({ grantId: "grant-direct-resource-manage", operation: "resource_manage" }),
    ]);
    dependentGrant.effectiveDecisions = [
      { basis: "direct", decision: "allow", operation: "view_detail", requires: [] },
      {
        basis: "direct",
        decision: "allow",
        operation: "resource_manage",
        requires: ["view_detail"],
      },
    ];
    mocks.listObjectGrantsForObject.mockResolvedValue({ accounts: [], grants: [dependentGrant] });
    render(
      <ObjectAuthorizeDrawer
        objId="catalog-1"
        objName="Customer catalog"
        objType="catalog"
        onClose={vi.fn()}
        open
      />,
    );
    await act(async () => {});

    fireEvent.click(screen.getByText("common.viewDetails"));
    const deleteActions = screen.getAllByText("systemAdmin.objectGrants.deleteGrant");
    expect((deleteActions[0].closest("button") as HTMLButtonElement).disabled).toBe(true);
    expect((deleteActions[1].closest("button") as HTMLButtonElement).disabled).toBe(false);
  });

  it("allows one duplicate prerequisite source to be revoked", async () => {
    const duplicateGrant = grant([
      source({ grantId: "grant-view-a" }),
      source({ createdBy: "u-other", grantId: "grant-view-b" }),
      source({ grantId: "grant-resource-manage", operation: "resource_manage" }),
    ]);
    duplicateGrant.effectiveDecisions = [
      { basis: "direct", decision: "allow", operation: "view_detail", requires: [] },
      {
        basis: "direct",
        decision: "allow",
        operation: "resource_manage",
        requires: ["view_detail"],
      },
    ];
    mocks.listObjectGrantsForObject.mockResolvedValue({ accounts: [], grants: [duplicateGrant] });
    render(
      <ObjectAuthorizeDrawer
        objId="catalog-1"
        objName="Customer catalog"
        objType="catalog"
        onClose={vi.fn()}
        open
      />,
    );
    await act(async () => {});

    fireEvent.click(screen.getByText("common.viewDetails"));
    const deleteActions = screen.getAllByText("systemAdmin.objectGrants.deleteGrant");
    expect((deleteActions[0].closest("button") as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(deleteActions[0]);
    const confirm = appServices.modal.confirm.mock.calls[0]?.[0] as { onOk: () => Promise<void> };
    await confirm.onOk();

    expect(mocks.revokeObjectGrantForObject).toHaveBeenCalledWith("grant-view-a");
  });

  it("keeps a grant-only owner scoped to its own sources beside authorize", async () => {
    const publicAccessorId = "00000000-0000-0000-0000-000000000000";
    appServices.runtimeConfig.currentUser.id = "u-owner";
    appServices.runtimeConfig.currentUser.permissions = ["admin-authz:grant"];
    mocks.listObjectGrantsForObject.mockResolvedValue({
      accounts: [],
      grants: [
        grant(
          [
            source({ accessorId: "u-owner", grantId: "owner-authorize", operation: "authorize" }),
            source({
              accessorId: "u-owner",
              authoritySource: "owner_delegate",
              createdBy: "u-owner",
              grantId: "owner-view",
            }),
          ],
          { accessorId: "u-owner" },
        ),
        grant([source({ accessorId: publicAccessorId, grantId: "public-view" })], {
          accessorId: publicAccessorId,
        }),
        grant([source({ authoritySource: "owner_delegate", createdBy: "u-owner" })]),
        grant(
          [
            source({
              accessorId: "u-other",
              authoritySource: "owner_delegate",
              createdBy: "u-another",
            }),
          ],
          { accessorId: "u-other" },
        ),
      ],
    });

    render(
      <ObjectAuthorizeDrawer
        objectAuthorized
        objId="catalog-1"
        objName="Customer catalog"
        objType="catalog"
        onClose={vi.fn()}
        open
      />,
    );
    await act(async () => {});

    expect(rowDeleteButton("u-owner").disabled).toBe(false);
    expect(rowDeleteButton("systemAdmin.objectGrants.publicSubject").disabled).toBe(true);
    expect(rowDeleteButton("u-mate").disabled).toBe(false);
    expect(rowDeleteButton("u-other").disabled).toBe(true);
  });

  it("prevents a revoke-only administrator from deleting their own authorize row", async () => {
    appServices.runtimeConfig.currentUser.id = "u-owner";
    appServices.runtimeConfig.currentUser.permissions = ["admin-authz:revoke"];
    mocks.listObjectGrantsForObject.mockResolvedValue({
      accounts: [],
      grants: [
        grant(
          [source({ accessorId: "u-owner", grantId: "owner-authorize", operation: "authorize" })],
          { accessorId: "u-owner" },
        ),
        grant([source({ grantId: "mate-authorize", operation: "authorize" })], {
          accessorId: "u-mate",
        }),
      ],
    });

    render(
      <ObjectAuthorizeDrawer
        objId="catalog-1"
        objName="Customer catalog"
        objType="catalog"
        onClose={vi.fn()}
        open
      />,
    );
    await act(async () => {});

    expect(rowDeleteButton("u-owner").disabled).toBe(true);
    expect(rowDeleteButton("u-mate").disabled).toBe(false);
  });
});
