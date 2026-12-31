/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { CatalogRecord } from "@/shared/catalog";

const listCatalogResourcePageMock = vi.hoisted(() => vi.fn());
const deleteCatalogResourceMock = vi.hoisted(() => vi.fn());
const getCatalogResourceMock = vi.hoisted(() => vi.fn());
type DeleteConfirmation = {
  content: ReactNode;
  okButtonProps: { danger: boolean };
  onOk: () => Promise<void>;
};
const confirmMock = vi.hoisted(() => vi.fn<(options: DeleteConfirmation) => void>());
const messageErrorMock = vi.hoisted(() => vi.fn());
const currentPermissions = vi.hoisted(() => ({ value: [] as string[] }));
const drawerProps = vi.hoisted(() => ({ value: null as Record<string, unknown> | null }));
const editionMock = vi.hoisted(() => ({
  value: "professional",
  licensed: true,
  known: true,
  extensions: ["enterprise"],
}));

vi.mock("@/framework/entitlement/use-entitlement", () => ({
  useEntitlement: () => ({
    edition: editionMock.value,
    licensed: editionMock.licensed && editionMock.value !== "community",
    capabilities: [],
    extensions: editionMock.extensions,
    limits: {},
    state: "valid",
  }),
  useEntitlementContext: () => ({
    snapshot: editionMock.known
      ? {
          edition: editionMock.value,
          licensed: editionMock.licensed && editionMock.value !== "community",
          capabilities: [],
          extensions: editionMock.extensions,
          limits: {},
          state: "valid",
        }
      : null,
  }),
}));

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({
    i18n: { language: "zh-CN" },
    t: (key: string, options?: { field?: string }) =>
      options?.field ? `${key}:${options.field}` : key,
  }),
}));

vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({
    message: { error: messageErrorMock, success: vi.fn() },
    modal: { confirm: confirmMock },
    runtimeConfig: { currentUser: { permissions: currentPermissions.value } },
  }),
}));

vi.mock("@/framework/permission/PermissionGate", () => ({
  PermissionGate: ({ children }: { children: ReactNode }) => children,
}));

vi.mock("@/modules/data-catalog/services/resource.service", () => ({
  listCatalogResourcePage: listCatalogResourcePageMock,
  deleteCatalogResource: deleteCatalogResourceMock,
  getCatalogResource: getCatalogResourceMock,
}));

vi.mock("@/modules/system-admin/components/ObjectAuthorizeDrawer", () => ({
  ObjectAuthorizeDrawer: (props: Record<string, unknown>) => {
    drawerProps.value = props;
    return props.open ? <div data-testid="authorize-drawer" /> : null;
  },
}));

vi.mock("@/modules/data-connect/services/data-connect.service", () => ({
  listDataConnectConnectorTypes: () =>
    Promise.resolve([
      { type: "mysql", available: true, enabled: true, supportDiscover: true },
      { type: "http", available: true, enabled: true, supportDiscover: false },
    ]),
}));

import { ResourceListPanel } from "./ResourceListPanel";

const catalog: CatalogRecord = {
  category: "database",
  connectorConfig: {},
  connectorType: "mysql",
  createTime: null,
  creatorName: "test",
  description: "",
  enabled: true,
  healthCheckResult: "",
  healthStatus: "healthy",
  id: "catalog-1",
  builtin: false,
  lastCheckTime: null,
  metadata: {},
  mode: "",
  name: "nb_test_conn",
  operations: ["view_detail"],
  status: "enabled",
  tags: [],
  type: "physical",
  updateTime: null,
  expectedUpdateTime: 0,
  updaterName: "test",
};

function LocationProbe() {
  const { pathname, search } = useLocation();
  return <output data-testid="location">{pathname + search}</output>;
}

function renderPanel(
  record: CatalogRecord,
  onOpenResource = vi.fn(),
  initialEntry = "/",
  onResourceDeleted = vi.fn(),
) {
  const view = render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <LocationProbe />
      <ResourceListPanel
        catalog={record}
        onCreateResource={vi.fn()}
        onOpenResource={onOpenResource}
        onResourceDeleted={onResourceDeleted}
      />
    </MemoryRouter>,
  );
  return { ...view, onOpenResource, onResourceDeleted };
}

function missingResource(overrides: Record<string, unknown> = {}) {
  return {
    catalogId: "catalog-1",
    category: "table",
    id: "resource-1",
    name: "archived_orders",
    schemaName: "crm",
    sourceIdentifier: "crm.archived_orders",
    status: "stale",
    lastDiscoverStatus: "missing",
    operations: ["view_detail", "delete"],
    schema: [],
    ...overrides,
  };
}

function deleteConfirmation() {
  const options = confirmMock.mock.lastCall?.[0];
  if (!options) {
    throw new Error("Expected a delete confirmation");
  }
  return options;
}

describe("ResourceListPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    editionMock.value = "professional";
    editionMock.licensed = true;
    editionMock.known = true;
    editionMock.extensions = ["enterprise"];
    currentPermissions.value = [];
    drawerProps.value = null;
    listCatalogResourcePageMock.mockResolvedValue({ items: [], total: 0 });
    deleteCatalogResourceMock.mockResolvedValue(undefined);
    getCatalogResourceMock.mockResolvedValue(missingResource());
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

  it("offers empty-state discovery for a supported connector in the connector registry", async () => {
    renderPanel({ ...catalog, operations: ["view_detail", "task_manage"] });
    const discover = await screen.findByRole("button", {
      name: "dataCatalog.catalog.goDiscoverToDiscover",
    });
    fireEvent.click(discover);
    expect(screen.getByTestId("location")).toHaveTextContent("/data-connect/catalog-1/discover");
  });

  it("offers manual API creation without discovery for an HTTP connector in the connector registry", async () => {
    renderPanel({
      ...catalog,
      category: "api",
      connectorType: "http",
      operations: ["view_detail", "task_manage", "resource_manage"],
    });
    expect(await screen.findByText("dataCatalog.apiResource.emptyCatalog")).toBeVisible();
    expect(screen.getByRole("button", { name: "dataCatalog.apiResource.create" })).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "dataCatalog.catalog.goDiscoverToDiscover" }),
    ).toBeNull();
  });

  it("opens the API resource detail, preview, and data-index tabs from its Catalog", async () => {
    listCatalogResourcePageMock.mockResolvedValue({
      items: [
        missingResource({
          category: "api",
          status: "active",
          enabled: true,
          lastDiscoverStatus: undefined,
          localIndexStatus: "available",
          name: "Orders API",
          operations: ["view_detail", "query_data"],
        }),
      ],
      total: 1,
    });
    renderPanel({
      ...catalog,
      category: "api",
      connectorType: "http",
      operations: ["view_detail", "resource_manage", "task_manage"],
    });
    expect(
      await screen.findByRole("button", { name: "dataCatalog.apiResource.create" }),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: /dataCatalog.viewEditor.create/ })).toBeNull();
    expect(screen.getByText("dataCatalog.resource.localIndexStatuses.available")).toBeVisible();
    fireEvent.click(await screen.findByRole("button", { name: "Orders API" }));
    expect(screen.getByTestId("location")).toHaveTextContent(
      "/data-catalog/api-resource/resource-1",
    );
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.actions.more" }));
    expect(
      screen.queryByRole("menuitem", {
        name: "dataCatalog.resourceWorkspace.tabSemanticUnderstanding",
      }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: "dataCatalog.actions.preview" }));
    expect(screen.getByTestId("location")).toHaveTextContent(
      "/data-catalog/api-resource/resource-1?tab=preview",
    );
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.actions.more" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "dataCatalog.actions.dataIndex" }));
    expect(screen.getByTestId("location")).toHaveTextContent(
      "/data-catalog/api-resource/resource-1?tab=index",
    );
  });

  it("routes API creation to its graphical editor", async () => {
    renderPanel({
      ...catalog,
      category: "api",
      connectorType: "http",
      operations: ["resource_manage"],
    });
    fireEvent.click(await screen.findByRole("button", { name: "dataCatalog.apiResource.create" }));
    expect(screen.getByTestId("location")).toHaveTextContent(
      "/data-catalog/catalog/catalog-1/api/new",
    );
  });

  it("offers a professional upgrade dialog for Community API Resource creation", async () => {
    editionMock.value = "community";
    editionMock.extensions = [];
    renderPanel({
      ...catalog,
      category: "api",
      connectorType: "http",
      operations: ["resource_manage"],
    });
    const create = await screen.findByRole("button", { name: /dataCatalog.apiResource.create/ });
    expect(within(create).getByText("common.entitlement.editionsShort.professional")).toBeVisible();
    expect(create).toHaveAttribute("aria-haspopup", "dialog");
    fireEvent.click(create);
    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByText("subscription.capabilities.connector_certified.name"),
    ).toBeVisible();
    expect(screen.getByTestId("location").textContent).toBe("/");
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByTestId("location").textContent).toBe("/");
  });

  it.each(["professional", "enterprise", "industry"])(
    "creates API Resources directly with a valid %s license",
    async (edition) => {
      editionMock.value = edition;
      renderPanel({
        ...catalog,
        category: "api",
        connectorType: "http",
        operations: ["resource_manage"],
      });
      const create = await screen.findByRole("button", { name: "dataCatalog.apiResource.create" });
      expect(
        within(create).queryByText("common.entitlement.editionsShort.professional"),
      ).toBeNull();
      fireEvent.click(create);
      expect(screen.getByTestId("location").textContent).toBe(
        "/data-catalog/catalog/catalog-1/api/new",
      );
      expect(screen.queryByRole("dialog")).toBeNull();
    },
  );

  it("keeps API Resource creation hidden while the entitlement is unknown", async () => {
    editionMock.known = false;
    renderPanel({
      ...catalog,
      category: "api",
      connectorType: "http",
      operations: ["resource_manage"],
    });
    await act(async () => {});
    expect(screen.queryByRole("button", { name: /dataCatalog.apiResource.create/ })).toBeNull();
  });

  it("does not open API Resource creation with an invalid Professional license", async () => {
    editionMock.licensed = false;
    renderPanel({
      ...catalog,
      category: "api",
      connectorType: "http",
      operations: ["resource_manage"],
    });
    const create = await screen.findByRole("button", { name: /dataCatalog.apiResource.create/ });
    expect(within(create).getByText("common.entitlement.editionsShort.professional")).toBeVisible();
    fireEvent.click(create);
    expect(screen.getByRole("dialog")).toBeVisible();
    expect(screen.getByTestId("location").textContent).toBe("/");
  });

  it.each(["community", "professional"])(
    "keeps API Resource creation hidden on ineligible Catalogs in %s",
    async (edition) => {
      editionMock.value = edition;
      for (const overrides of [
        { builtin: true },
        { enabled: false },
        { status: "disabled" as const },
        { operations: ["view_detail"] },
      ]) {
        const view = renderPanel({
          ...catalog,
          category: "api",
          connectorType: "http",
          operations: ["resource_manage"],
          ...overrides,
        });
        await act(async () => {});
        expect(screen.queryByRole("button", { name: /dataCatalog.apiResource.create/ })).toBeNull();
        view.unmount();
      }
    },
  );

  it.each([
    ["stale and missing with permission", {}, true],
    ["active table", { status: "active" }, false],
    ["source present", { lastDiscoverStatus: "unchanged" }, false],
    [
      "active dataset",
      { category: "dataset", status: "active", lastDiscoverStatus: undefined },
      true,
    ],
    [
      "active view",
      { category: "logical_view", status: "active", lastDiscoverStatus: undefined },
      true,
    ],
    ["without delete permission", { operations: ["view_detail"] }, false],
    [
      "dataset without delete permission",
      { category: "dataset", operations: ["view_detail"] },
      false,
    ],
  ])("shows delete for %s", async (_, overrides, visible) => {
    listCatalogResourcePageMock.mockResolvedValue({
      items: [missingResource(overrides)],
      total: 1,
    });
    renderPanel(catalog);

    fireEvent.click(await screen.findByRole("button", { name: "dataCatalog.actions.more" }));
    expect(screen.queryByRole("menuitem", { name: "common.delete" }) !== null).toBe(visible);
  });

  it.each(["dataset", "logical_view"])("deletes an active %s with permission", async (category) => {
    const resource = missingResource({ category, status: "active", lastDiscoverStatus: undefined });
    listCatalogResourcePageMock.mockResolvedValue({ items: [resource], total: 1 });
    getCatalogResourceMock.mockResolvedValue(resource);
    renderPanel(catalog);

    fireEvent.click(await screen.findByRole("button", { name: "dataCatalog.actions.more" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "common.delete" }));
    const modalContent = render(deleteConfirmation().content);
    expect(
      modalContent.getByText(
        "dataCatalog.resource.resourceStatus: dataCatalog.resourceStatuses.active",
      ),
    ).toBeInTheDocument();
    expect(modalContent.container).not.toHaveTextContent("dataCatalog.resource.discoverStatus");
    modalContent.unmount();

    await act(async () => {
      await deleteConfirmation().onOk();
    });
    expect(deleteCatalogResourceMock).toHaveBeenCalledWith("resource-1", {
      onlyIfStale: false,
      skipErrorToast: true,
    });
  });

  it("rejects an active view when its delete permission disappears", async () => {
    const resource = missingResource({ category: "logical_view", status: "active" });
    listCatalogResourcePageMock.mockResolvedValue({ items: [resource], total: 1 });
    getCatalogResourceMock.mockResolvedValue({ ...resource, operations: ["view_detail"] });
    renderPanel(catalog);

    fireEvent.click(await screen.findByRole("button", { name: "dataCatalog.actions.more" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "common.delete" }));
    await expect(deleteConfirmation().onOk()).rejects.toThrow(
      "dataCatalog.resource.deleteStateChanged",
    );
    expect(deleteCatalogResourceMock).not.toHaveBeenCalled();
  });

  it("confirms the impact and refreshes counts after deleting", async () => {
    listCatalogResourcePageMock
      .mockResolvedValueOnce({ items: [missingResource()], total: 1 })
      .mockResolvedValue({ items: [], total: 0 });
    const { onResourceDeleted } = renderPanel(catalog);

    fireEvent.click(await screen.findByRole("button", { name: "dataCatalog.actions.more" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "common.delete" }));

    expect(deleteCatalogResourceMock).not.toHaveBeenCalled();
    const options = deleteConfirmation();
    expect(options.okButtonProps).toEqual({ danger: true });
    const modalContent = render(options.content);
    expect(
      modalContent.getByText("dataCatalog.resource.name: archived_orders"),
    ).toBeInTheDocument();
    expect(modalContent.getByText("dataCatalog.resource.schemaName: crm")).toBeInTheDocument();
    expect(
      modalContent.getByText("dataCatalog.resource.catalog: nb_test_conn"),
    ).toBeInTheDocument();
    expect(
      modalContent.getByText("dataCatalog.resource.deleteUnknownReferences"),
    ).toBeInTheDocument();
    modalContent.unmount();

    await act(async () => {
      await options.onOk();
    });
    expect(deleteCatalogResourceMock).toHaveBeenCalledWith("resource-1", {
      onlyIfStale: true,
      skipErrorToast: true,
    });
    expect(getCatalogResourceMock).toHaveBeenCalledWith("resource-1");
    expect(onResourceDeleted).toHaveBeenCalledOnce();
    await waitFor(() => expect(listCatalogResourcePageMock).toHaveBeenCalledTimes(2));
  });

  it("retains the resource and shows the error when deletion fails", async () => {
    listCatalogResourcePageMock.mockResolvedValue({ items: [missingResource()], total: 1 });
    deleteCatalogResourceMock.mockRejectedValue(new Error("build task is running"));
    const { onResourceDeleted } = renderPanel(catalog);

    fireEvent.click(await screen.findByRole("button", { name: "dataCatalog.actions.more" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "common.delete" }));
    await expect(deleteConfirmation().onOk()).rejects.toThrow("build task is running");

    expect(messageErrorMock).toHaveBeenCalledWith("build task is running");
    expect(onResourceDeleted).not.toHaveBeenCalled();
    expect(screen.getByText("archived_orders")).toBeInTheDocument();
  });

  it("rejects deletion if the resource recovered before confirmation", async () => {
    listCatalogResourcePageMock.mockResolvedValue({ items: [missingResource()], total: 1 });
    getCatalogResourceMock.mockResolvedValue(missingResource({ status: "active" }));
    renderPanel(catalog);

    fireEvent.click(await screen.findByRole("button", { name: "dataCatalog.actions.more" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "common.delete" }));
    await expect(deleteConfirmation().onOk()).rejects.toThrow(
      "dataCatalog.resource.deleteStateChanged",
    );

    expect(deleteCatalogResourceMock).not.toHaveBeenCalled();
    expect(messageErrorMock).toHaveBeenCalledWith("dataCatalog.resource.deleteStateChanged");
  });

  it("can retry a failed load from the toolbar", async () => {
    listCatalogResourcePageMock
      .mockRejectedValueOnce(new Error("resources unavailable"))
      .mockResolvedValue({ items: [missingResource()], total: 1 });
    renderPanel(catalog);

    expect(await screen.findByText("resources unavailable")).toBeInTheDocument();
    expect(screen.getByText("dataCatalog.resource.loadErrorRefreshHint")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "common.refresh" }));

    expect(await screen.findByText("archived_orders")).toBeInTheDocument();
    expect(screen.queryByText("resources unavailable")).toBeNull();
  });

  it("filters resources by the selected schema", async () => {
    renderPanel(catalog, vi.fn(), "/data-catalog/catalog/catalog-1?schema=analytics");

    await waitFor(() =>
      expect(listCatalogResourcePageMock).toHaveBeenCalledWith(
        expect.objectContaining({
          catalogId: "catalog-1",
          schema: "analytics",
        }),
      ),
    );
  });

  it("can apply and clear a category filter when there are no results", async () => {
    renderPanel(catalog);
    await screen.findByText("dataCatalog.catalog.emptyResourcesPhysical");

    const category = screen.getByRole("combobox", { name: "dataCatalog.resource.category" });
    fireEvent.mouseDown(category);
    fireEvent.click(await screen.findByText("dataCatalog.categories.index"));

    expect(await screen.findByText("dataCatalog.resource.noMatch")).toBeInTheDocument();
    expect(listCatalogResourcePageMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ category: "index", offset: 0 }),
    );

    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.resource.clearFilters" }));
    expect(
      await screen.findByText("dataCatalog.catalog.emptyResourcesPhysical"),
    ).toBeInTheDocument();
    expect(listCatalogResourcePageMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ category: undefined, offset: 0 }),
    );
  });

  it("defaults to name ascending and sends the selected sort to the server", async () => {
    listCatalogResourcePageMock.mockResolvedValue({
      items: [
        missingResource({
          createTime: "2026-03-01 13:00:00",
          updateTime: "2026-03-02 14:00:00",
        }),
      ],
      total: 11,
    });
    renderPanel(catalog);

    const nameHeader = await screen.findByRole("columnheader", {
      name: "dataCatalog.resource.name",
    });
    expect(nameHeader).not.toHaveAttribute("aria-sort");
    expect(screen.getByText("2026-03-01 13:00:00")).toBeInTheDocument();
    expect(screen.getByText("2026-03-02 14:00:00")).toBeInTheDocument();
    expect(listCatalogResourcePageMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ direction: "asc", sort: "name", offset: 0 }),
    );

    fireEvent.click(screen.getByTitle("2"));
    await waitFor(() =>
      expect(listCatalogResourcePageMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ offset: 10 }),
      ),
    );

    const sort = screen.getByRole("combobox", { name: "dataCatalog.taskManagement.sort.label" });
    fireEvent.mouseDown(sort);
    fireEvent.click(
      await screen.findByText("dataCatalog.taskManagement.sort.desc:common.updateTime"),
    );

    await waitFor(() =>
      expect(listCatalogResourcePageMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ direction: "desc", sort: "update_time", offset: 0 }),
      ),
    );
    expect(listCatalogResourcePageMock).toHaveBeenCalledTimes(3);
  });

  it("retains the query and falls back to the last available page after a refresh", async () => {
    const items = [missingResource()];
    listCatalogResourcePageMock.mockResolvedValue({ items, total: 21 });
    renderPanel(catalog);

    fireEvent.change(
      screen.getByRole("textbox", { name: "dataCatalog.resource.searchPlaceholder" }),
      {
        target: { value: "crm" },
      },
    );
    fireEvent.mouseDown(
      screen.getByRole("combobox", { name: "dataCatalog.resource.discoverStatus" }),
    );
    fireEvent.click(
      await screen.findByText("dataCatalog.discoverStatuses.missing", {
        selector: ".ant-select-item-option-content",
      }),
    );

    fireEvent.click(screen.getByTitle("3"));
    const query = { keyword: "crm", lastDiscoverStatus: "missing", offset: 20 };
    await waitFor(() =>
      expect(listCatalogResourcePageMock).toHaveBeenLastCalledWith(expect.objectContaining(query)),
    );

    listCatalogResourcePageMock
      .mockResolvedValueOnce({ items, total: 21 })
      .mockResolvedValueOnce({ items: [], total: 20 })
      .mockResolvedValue({ items, total: 20 });
    const refresh = screen.getByRole("button", { name: "common.refresh" });
    fireEvent.click(refresh);
    await screen.findByText("archived_orders");
    expect(listCatalogResourcePageMock).toHaveBeenLastCalledWith(expect.objectContaining(query));

    fireEvent.click(refresh);
    await waitFor(() =>
      expect(listCatalogResourcePageMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ ...query, offset: 10 }),
      ),
    );
    expect(await screen.findByText("archived_orders")).toBeInTheDocument();
  });

  it("does not render a resize handle for the resource-name column", async () => {
    renderPanel(catalog);

    await waitFor(() =>
      expect(listCatalogResourcePageMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ direction: "asc", sort: "name" }),
      ),
    );
    expect(screen.queryByRole("separator")).toBeNull();
  });

  // The bug: the button asked for admin-authz:grant, which no network_builder holds, so the person
  // who created the data connection could not share it — while bkn-safe was already accepting the
  // grant from them on /me/object-grants.
  it("offers the drawer to the catalog owner, who holds no admin point", async () => {
    renderPanel({ ...catalog, operations: ["view_detail", "authorize"] });
    await act(async () => {});

    fireEvent.click(screen.getByText("dataCatalog.catalog.authorize"));

    expect(screen.getByTestId("authorize-drawer")).toBeTruthy();
    expect(drawerProps.value?.objType).toBe("catalog");
    expect(drawerProps.value?.objId).toBe("catalog-1");
    // Tells the drawer to run in owner mode: /me endpoints, no `authorize` chip to pass on.
    expect(drawerProps.value?.objectAuthorized).toBe(true);
  });

  it("keeps the entry for an administrator without the object operation", async () => {
    currentPermissions.value = ["admin-authz:grant"];
    renderPanel(catalog);
    await act(async () => {});

    expect(screen.getByText("dataCatalog.catalog.authorize")).toBeTruthy();
    expect(drawerProps.value?.objectAuthorized).toBe(false);
  });

  it("hides the entry when the account holds neither", async () => {
    renderPanel(catalog);
    await act(async () => {});

    expect(screen.queryByText("dataCatalog.catalog.authorize")).toBeNull();
  });

  it("does not use a global resource_manage grant for another logical catalog", async () => {
    currentPermissions.value = ["catalog:resource_manage", "catalog:view_detail"];
    renderPanel({ ...catalog, connectorType: "", type: "logical" });
    await act(async () => {});

    expect(screen.queryByText("dataCatalog.resource.create")).toBeNull();
    expect(screen.queryByText("dataCatalog.viewEditor.create")).toBeNull();
  });

  it("groups authorization and View creation above the list controls", async () => {
    renderPanel({ ...catalog, operations: ["resource_manage", "authorize"] });
    await act(async () => {});

    const actions = screen.getByRole("group", { name: "common.actions" });
    const toolbar = screen.getByRole("group", { name: "dataCatalog.catalog.resourceSection" });
    const authorization = within(actions).getByText("dataCatalog.catalog.authorize");
    const create = within(actions).getByText("dataCatalog.viewEditor.create");
    expect(
      authorization.compareDocumentPosition(create) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      actions.compareDocumentPosition(toolbar) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(within(toolbar).getByRole("button", { name: "common.refresh" })).toBeInTheDocument();
    expect(
      within(toolbar).getByRole("combobox", { name: "dataCatalog.taskManagement.sort.label" }),
    ).toBeInTheDocument();
  });

  it("omits the catalog action row when no actions are available", async () => {
    editionMock.value = "community";
    editionMock.extensions = [];
    renderPanel(catalog);

    expect(
      await screen.findByText("dataCatalog.catalog.emptyResourcesPhysical"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "common.actions" })).toBeNull();
    expect(
      screen.getByRole("group", { name: "dataCatalog.catalog.resourceSection" }),
    ).toBeVisible();
  });

  it("offers a professional upgrade dialog for Community View creation", async () => {
    editionMock.value = "community";
    editionMock.extensions = [];
    renderPanel({ ...catalog, operations: ["resource_manage"] });
    await act(async () => {});

    const create = screen.getByRole("button", { name: /dataCatalog.viewEditor.create/ });
    expect(within(create).getByText("common.entitlement.editionsShort.professional")).toBeTruthy();
    expect(create.getAttribute("aria-haspopup")).toBe("dialog");
    fireEvent.click(create);

    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("subscription.capabilities.vega_logic_view.name")).toBeTruthy();
    expect(
      within(dialog)
        .getByRole("link", { name: "common.entitlement.upgradeTo" })
        .getAttribute("href"),
    ).toBe("https://license.openbkn.ai/");
    expect(screen.getByTestId("location").textContent).toBe("/");
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByTestId("location").textContent).toBe("/");
  });

  it("offers the same upgrade action in the empty logical Catalog", async () => {
    editionMock.value = "community";
    renderPanel({
      ...catalog,
      type: "logical",
      connectorType: "",
      operations: ["resource_manage"],
    });
    await act(async () => {});

    const actions = screen.getAllByRole("button", { name: /dataCatalog.viewEditor.create/ });
    expect(actions).toHaveLength(2);
    for (const action of actions) {
      expect(
        within(action).getByText("common.entitlement.editionsShort.professional"),
      ).toBeTruthy();
    }
    fireEvent.click(actions[1]);
    const dialog = screen.getByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "common.entitlement.compareEditions" }),
    );
    expect(screen.getByTestId("location").textContent).toBe("/system/subscription");
  });

  it.each(["professional", "enterprise", "industry"])(
    "creates Views directly with a valid %s license",
    async (edition) => {
      editionMock.value = edition;
      renderPanel({ ...catalog, operations: ["resource_manage"] });
      await act(async () => {});

      const create = screen.getByRole("button", { name: "dataCatalog.viewEditor.create" });
      expect(
        within(create).queryByText("common.entitlement.editionsShort.professional"),
      ).toBeNull();
      fireEvent.click(create);
      expect(screen.getByTestId("location").textContent).toBe(
        "/data-catalog/catalog/catalog-1/views/new",
      );
      expect(screen.queryByRole("dialog")).toBeNull();
    },
  );

  it("keeps View creation hidden while the entitlement is unknown", async () => {
    editionMock.known = false;
    renderPanel({ ...catalog, operations: ["resource_manage"] });
    await act(async () => {});
    expect(screen.queryByText("dataCatalog.viewEditor.create")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it.each(["community", "professional"])(
    "does not offer View creation on ineligible Catalogs in %s",
    async (edition) => {
      editionMock.value = edition;
      for (const overrides of [
        { builtin: true },
        { enabled: false },
        { status: "disabled" as const },
        { operations: ["view_detail"] },
      ]) {
        const view = renderPanel({ ...catalog, operations: ["resource_manage"], ...overrides });
        await act(async () => {});
        expect(screen.queryByText("dataCatalog.viewEditor.create")).toBeNull();
        view.unmount();
      }
    },
  );

  // Built-in catalogs stay read-only in Studio, owner row or not.
  it("hides the entry on an internal catalog", async () => {
    currentPermissions.value = ["admin-authz:grant"];
    renderPanel({ ...catalog, builtin: true, operations: ["view_detail", "authorize"] });
    await act(async () => {});

    expect(screen.queryByText("dataCatalog.catalog.authorize")).toBeNull();
  });

  it("shows the independent resource enabled state in the list", async () => {
    listCatalogResourcePageMock.mockResolvedValue({
      items: [
        {
          catalogId: "catalog-1",
          category: "table",
          columnCount: 1,
          description: "",
          enabled: false,
          expectedUpdateTime: 0,
          id: "resource-1",
          localIndexStatus: "unavailable",
          name: "customers",
          operations: ["view_detail"],
          rowCount: 0,
          schema: [],
          sourceIdentifier: "db.customers",
          status: "stale",
          statusMessage: "source table no longer exists",
          tags: ["crm", "pii"],
          updateTime: "",
        },
      ],
      total: 1,
    });
    renderPanel(catalog);

    expect(await screen.findByText("common.disabled")).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "dataCatalog.resource.tags" })).toBeTruthy();
    expect(screen.getByText("crm")).toBeTruthy();
    expect(screen.getByText("pii")).toBeTruthy();
    expect(
      screen.getByRole("columnheader", { name: "dataCatalog.resource.resourceStatus" }),
    ).toBeTruthy();
    const resourceStatus = screen.getByText("dataCatalog.resourceStatuses.stale");
    expect(resourceStatus).toBeTruthy();
    fireEvent.mouseEnter(resourceStatus);
    expect(await screen.findByText("source table no longer exists")).toBeTruthy();
    expect(
      screen.getByRole("columnheader", { name: "dataCatalog.resource.indexState" }),
    ).toBeTruthy();
    expect(screen.getByText("dataCatalog.resource.localIndexStatuses.unavailable")).toBeTruthy();
    expect(screen.queryByText("dataCatalog.resource.fieldCount")).toBeNull();
    expect(screen.queryByText("dataCatalog.resource.rowCount")).toBeNull();
  });

  it("shows different tags for read-only and stale local indexes", async () => {
    listCatalogResourcePageMock.mockResolvedValue({
      items: [
        missingResource({
          id: "readonly-resource",
          localIndexName: "readonly-index",
          localIndexStatus: "readonly",
        }),
        missingResource({
          id: "stale-resource",
          localIndexName: "stale-index",
          localIndexStatus: "stale",
        }),
      ],
      total: 2,
    });
    renderPanel(catalog);

    expect(
      await screen.findByText("dataCatalog.resource.localIndexStatuses.readonly"),
    ).toBeInTheDocument();
    expect(screen.getByText("dataCatalog.resource.localIndexStatuses.stale")).toBeInTheDocument();
  });

  it("omits Dataset discovery and source status even when legacy values exist", async () => {
    listCatalogResourcePageMock.mockResolvedValue({
      items: [missingResource({ category: "dataset", statusMessage: "legacy source error" })],
      total: 1,
    });
    renderPanel(catalog);
    const row = (await screen.findByText("archived_orders")).closest("tr")!;
    const cells = within(row).getAllByRole("cell");
    const headers = screen.getAllByRole("columnheader");
    for (const label of ["resourceStatus", "discoverStatus"]) {
      const index = headers.findIndex((header) =>
        header.textContent?.includes(`dataCatalog.resource.${label}`),
      );
      expect(index).toBeGreaterThanOrEqual(0);
      expect(cells[index]).toHaveTextContent("—");
    }
    expect(within(row).queryByText("dataCatalog.resourceStatuses.stale")).toBeNull();
    expect(within(row).queryByText("dataCatalog.discoverStatuses.missing")).toBeNull();
    expect(screen.queryByText("legacy source error")).toBeNull();
  });

  it("shows the source identifier below the resource name", async () => {
    listCatalogResourcePageMock.mockResolvedValue({
      items: [
        {
          catalogId: "catalog-1",
          category: "table",
          columnCount: 1,
          description: "",
          expectedUpdateTime: 0,
          id: "resource-1",
          localIndexStatus: "unavailable",
          name: "客户.订单",
          operations: ["view_detail"],
          rowCount: 0,
          schema: [],
          sourceIdentifier: "crm_core.orders",
          updateTime: "",
        },
      ],
      total: 1,
    });
    renderPanel(catalog);

    expect(await screen.findByText("客户.订单")).toBeTruthy();
    expect(screen.getByText("crm_core.orders")).toBeTruthy();
  });

  it("opens preview when list summaries omit schema and scale fields", async () => {
    const onOpenResource = vi.fn();
    listCatalogResourcePageMock.mockResolvedValue({
      items: [
        {
          catalogId: "catalog-1",
          category: "table",
          columnCount: null,
          description: "",
          expectedUpdateTime: 0,
          id: "resource-1",
          localIndexStatus: "unavailable",
          name: "customers",
          operations: ["query_data", "view_detail"],
          rowCount: null,
          schema: [],
          sourceIdentifier: "db.customers",
          updateTime: "",
        },
      ],
      total: 1,
    });
    renderPanel(catalog, onOpenResource);

    fireEvent.click(await screen.findByRole("button", { name: "dataCatalog.actions.more" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "dataCatalog.actions.preview" }));

    expect(onOpenResource).toHaveBeenCalledWith("resource-1", "preview");
  });

  it("keeps the local-index status and data-index entry for datasets", async () => {
    const onOpenResource = vi.fn();
    listCatalogResourcePageMock.mockResolvedValue({
      items: [
        {
          catalogId: "catalog-1",
          category: "dataset",
          columnCount: 1,
          description: "",
          expectedUpdateTime: 0,
          id: "dataset-1",
          localIndexStatus: "available",
          name: "orders_dataset",
          operations: ["view_detail"],
          rowCount: 0,
          schema: [{ name: "order_id", type: "integer" }],
          sourceIdentifier: "orders_dataset",
          updateTime: "",
        },
      ],
      total: 1,
    });
    renderPanel(catalog, onOpenResource);

    expect(
      await screen.findByText("dataCatalog.resource.localIndexStatuses.available"),
    ).toBeVisible();
    fireEvent.click(await screen.findByRole("button", { name: "dataCatalog.actions.more" }));
    fireEvent.click(
      await screen.findByRole("menuitem", {
        name: "dataCatalog.actions.dataIndex",
      }),
    );

    expect(onOpenResource).toHaveBeenCalledWith("dataset-1", "index");
  });

  it.each(["query", "composite"])(
    "shows the local-index status and opens data index for a %s view",
    async (logicalType) => {
      listCatalogResourcePageMock.mockResolvedValue({
        items: [
          missingResource({
            id: "view-1",
            category: "logical_view",
            logicalType,
            localIndexStatus: "available",
            operations: ["view_detail"],
          }),
        ],
        total: 1,
      });
      const { onOpenResource } = renderPanel(catalog);

      expect(
        await screen.findByText("dataCatalog.resource.localIndexStatuses.available"),
      ).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: "dataCatalog.actions.more" }));
      fireEvent.click(
        await screen.findByRole("menuitem", { name: "dataCatalog.actions.dataIndex" }),
      );
      expect(onOpenResource).toHaveBeenCalledWith("view-1", "index");
    },
  );

  it.each([
    ["a derived view", "derived"],
    ["a legacy view with no subtype", undefined],
  ])("omits index status and entry for %s", async (_, logicalType) => {
    listCatalogResourcePageMock.mockResolvedValue({
      items: [
        missingResource({
          category: "logical_view",
          id: "view-1",
          logicalType,
          localIndexStatus: "available",
          name: "orders_view",
          operations: ["view_detail", "query_data"],
        }),
      ],
      total: 1,
    });
    renderPanel(catalog);

    const row = await screen.findByRole("row", { name: /orders_view/ });
    const indexHeader = screen.getByRole("columnheader", {
      name: "dataCatalog.resource.indexState",
    });
    const indexColumn = screen.getAllByRole("columnheader").indexOf(indexHeader);
    expect(within(row).getAllByRole("cell")[indexColumn]).toHaveTextContent(/^—$/);
    fireEvent.click(within(row).getByRole("button", { name: "dataCatalog.actions.more" }));
    expect(screen.queryByRole("menuitem", { name: "dataCatalog.actions.dataIndex" })).toBeNull();
  });

  it.each([
    ["view-only", ["view_detail"]],
    ["resource manager", ["resource_manage", "view_detail"]],
    ["task manager", ["task_manage", "view_detail"]],
  ])(
    "shows the data-index entry for a %s with resource view_detail",
    async (_, catalogOperations) => {
      listCatalogResourcePageMock.mockResolvedValue({
        items: [
          {
            catalogId: "catalog-1",
            category: "table",
            columnCount: 1,
            description: "",
            expectedUpdateTime: 0,
            id: "resource-1",
            localIndexStatus: "unavailable",
            name: "customers",
            operations: ["view_detail"],
            rowCount: 0,
            schema: [],
            sourceIdentifier: "db.customers",
            updateTime: "",
          },
        ],
        total: 1,
      });
      renderPanel({ ...catalog, operations: catalogOperations });

      fireEvent.click(await screen.findByRole("button", { name: "dataCatalog.actions.more" }));
      expect(
        screen.getByRole("menuitem", { name: "dataCatalog.actions.dataIndex" }),
      ).toBeInTheDocument();
    },
  );

  it.each([
    ["view-only", ["view_detail"], false],
    ["resource manager", ["resource_manage", "view_detail"], false],
    ["task manager", ["task_manage", "view_detail"], true],
  ])("shows semantic understanding only for a %s", async (_, catalogOperations, visible) => {
    listCatalogResourcePageMock.mockResolvedValue({
      items: [
        {
          catalogId: "catalog-1",
          category: "table",
          columnCount: 1,
          description: "",
          expectedUpdateTime: 0,
          id: "resource-1",
          localIndexStatus: "unavailable",
          name: "customers",
          operations: ["view_detail"],
          rowCount: 0,
          schema: [],
          sourceIdentifier: "db.customers",
          updateTime: "",
        },
      ],
      total: 1,
    });
    renderPanel({ ...catalog, operations: catalogOperations });

    fireEvent.click(await screen.findByRole("button", { name: "dataCatalog.actions.more" }));
    const semanticUnderstanding = screen.queryByRole("menuitem", {
      name: "dataCatalog.resourceWorkspace.tabSemanticUnderstanding",
    });

    if (visible) {
      expect(semanticUnderstanding).toBeInTheDocument();
    } else {
      expect(semanticUnderstanding).toBeNull();
    }
  });

  it("keeps the data-index entry when the resource omits view_detail", async () => {
    const onOpenResource = vi.fn();
    listCatalogResourcePageMock.mockResolvedValue({
      items: [
        {
          catalogId: "catalog-1",
          category: "table",
          columnCount: 1,
          description: "",
          expectedUpdateTime: 0,
          id: "resource-1",
          localIndexStatus: "unavailable",
          name: "customers",
          operations: ["query_data"],
          rowCount: 0,
          schema: [],
          sourceIdentifier: "db.customers",
          updateTime: "",
        },
      ],
      total: 1,
    });
    renderPanel(
      { ...catalog, operations: ["resource_manage", "task_manage", "view_detail"] },
      onOpenResource,
    );

    fireEvent.click(await screen.findByRole("button", { name: "dataCatalog.actions.more" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "dataCatalog.actions.dataIndex" }));
    expect(onOpenResource).toHaveBeenCalledWith("resource-1", "index");
  });

  it("keeps index configuration reachable when the resource is disabled", async () => {
    const onOpenResource = vi.fn();
    listCatalogResourcePageMock.mockResolvedValue({
      items: [
        {
          catalogId: "catalog-1",
          category: "table",
          columnCount: 1,
          description: "",
          enabled: false,
          expectedUpdateTime: 0,
          id: "resource-1",
          localIndexStatus: "unavailable",
          name: "customers",
          operations: ["view_detail"],
          rowCount: 0,
          schema: [],
          sourceIdentifier: "db.customers",
          updateTime: "",
        },
      ],
      total: 1,
    });
    renderPanel(catalog, onOpenResource);

    fireEvent.click(await screen.findByRole("button", { name: "dataCatalog.actions.more" }));
    const indexItem = screen.getByRole("menuitem", { name: "dataCatalog.actions.dataIndex" });
    expect(indexItem).not.toHaveAttribute("aria-disabled", "true");
    fireEvent.click(indexItem);
    expect(onOpenResource).toHaveBeenCalledWith("resource-1", "index");
  });

  it("hides resource preview when query_data is unavailable", async () => {
    listCatalogResourcePageMock.mockResolvedValue({
      items: [
        {
          catalogId: "catalog-1",
          category: "table",
          columnCount: 1,
          description: "",
          expectedUpdateTime: 0,
          id: "resource-1",
          localIndexStatus: "none",
          name: "customers",
          operations: ["modify", "view_detail"],
          rowCount: 0,
          schema: [],
          sourceIdentifier: "db.customers",
          updateTime: "",
        },
      ],
      total: 1,
    });
    renderPanel(catalog);

    fireEvent.click(await screen.findByRole("button", { name: "dataCatalog.actions.more" }));
    expect(
      screen.queryByRole("menuitem", {
        name: "dataCatalog.actions.preview",
      }),
    ).not.toBeInTheDocument();
  });

  it("disables resource preview with a reason when the resource is unavailable", async () => {
    listCatalogResourcePageMock.mockResolvedValue({
      items: [
        {
          catalogId: "catalog-1",
          category: "table",
          columnCount: 1,
          description: "",
          enabled: false,
          expectedUpdateTime: 0,
          id: "resource-1",
          localIndexStatus: "none",
          name: "customers",
          operations: ["query_data", "view_detail"],
          rowCount: 0,
          schema: [],
          sourceIdentifier: "db.customers",
          updateTime: "",
        },
      ],
      total: 1,
    });
    const { onOpenResource } = renderPanel(catalog);

    fireEvent.click(await screen.findByRole("button", { name: "dataCatalog.actions.more" }));
    const previewItem = await screen.findByRole("menuitem", {
      name: "dataCatalog.actions.preview",
    });

    expect(previewItem).toHaveAttribute("aria-disabled", "true");
    fireEvent.mouseEnter(screen.getByText("dataCatalog.actions.preview"));
    expect(await screen.findByText("dataCatalog.actions.previewDisabledHint")).toBeInTheDocument();
    fireEvent.click(previewItem);
    expect(onOpenResource).not.toHaveBeenCalledWith("resource-1", "preview");
  });

  it("disables resource preview with a reason when the catalog is disabled", async () => {
    listCatalogResourcePageMock.mockResolvedValue({
      items: [
        {
          catalogId: "catalog-1",
          category: "table",
          columnCount: 1,
          description: "",
          expectedUpdateTime: 0,
          id: "resource-1",
          localIndexStatus: "none",
          name: "customers",
          operations: ["query_data", "view_detail"],
          rowCount: 0,
          schema: [],
          sourceIdentifier: "db.customers",
          updateTime: "",
        },
      ],
      total: 1,
    });
    renderPanel({ ...catalog, enabled: false, status: "disabled" });

    fireEvent.click(await screen.findByRole("button", { name: "dataCatalog.actions.more" }));
    const previewItem = await screen.findByRole("menuitem", {
      name: "dataCatalog.actions.preview",
    });

    expect(previewItem).toHaveAttribute("aria-disabled", "true");
    fireEvent.mouseEnter(screen.getByText("dataCatalog.actions.preview"));
    expect(await screen.findByText("dataCatalog.gate.catalogDisabledShort")).toBeInTheDocument();
  });

  it("opens the shared authorization drawer for an individual data resource", async () => {
    currentPermissions.value = ["admin-authz:grant"];
    listCatalogResourcePageMock.mockResolvedValue({
      items: [
        {
          catalogId: "catalog-1",
          category: "table",
          columnCount: 1,
          description: "",
          expectedUpdateTime: 0,
          id: "resource-1",
          localIndexStatus: "unavailable",
          name: "customers",
          operations: ["view_detail"],
          rowCount: 0,
          schema: [],
          sourceIdentifier: "db.customers",
          updateTime: "",
        },
      ],
      total: 1,
    });
    renderPanel(catalog);

    fireEvent.click(await screen.findByRole("button", { name: "dataCatalog.actions.more" }));
    fireEvent.click(
      await screen.findByRole("menuitem", {
        name: /dataCatalog\.catalog\.authorize/,
      }),
    );

    expect(screen.getByTestId("authorize-drawer")).toBeTruthy();
    expect(drawerProps.value?.objType).toBe("resource");
    expect(drawerProps.value?.objId).toBe("resource-1");
    expect(drawerProps.value?.objName).toBe("customers");
  });
});
