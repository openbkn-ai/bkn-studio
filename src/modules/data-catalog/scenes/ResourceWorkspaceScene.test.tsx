/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { BuildTask, CatalogResource } from "@/modules/data-catalog/types/data-catalog";

const getCatalogResourceMock = vi.hoisted(() => vi.fn());
const getCatalogMock = vi.hoisted(() => vi.fn());
const listBuildTaskPageMock = vi.hoisted(() => vi.fn());
const subscribeMockDbMock = vi.hoisted(() => vi.fn());
const discoverCatalogResourceMock = vi.hoisted(() => vi.fn());
const deleteCatalogResourceMock = vi.hoisted(() => vi.fn());
const setCatalogResourceEnabledMock = vi.hoisted(() => vi.fn());
const modalConfirmMock = vi.hoisted(() => vi.fn());
const messageSuccessMock = vi.hoisted(() => vi.fn());
const writeTextToClipboardMock = vi.hoisted(() => vi.fn());
const navigateMock = vi.hoisted(() => vi.fn());
const currentPermissions = vi.hoisted(() => ({ value: [] as string[] }));
const drawerProps = vi.hoisted(() => ({ value: null as Record<string, unknown> | null }));
const indexPanelProps = vi.hoisted(() => ({ value: null as Record<string, unknown> | null }));

vi.mock("antd", () => ({
  Alert: ({
    action,
    description,
    message,
    type,
  }: {
    action?: React.ReactNode;
    description?: React.ReactNode;
    message: React.ReactNode;
    type?: string;
  }) => (
    <div>
      <div data-alert-type={type}>{message}</div>
      {description ? <div>{description}</div> : null}
      {action}
    </div>
  ),
  Space: ({ children, wrap }: { children?: React.ReactNode; wrap?: boolean }) => (
    <div data-wrap={wrap ? "true" : undefined}>{children}</div>
  ),
  Spin: ({ children }: { children?: React.ReactNode }) => (
    <div data-testid="workspace-spin">{children}</div>
  ),
  Tabs: ({
    activeKey,
    items,
    onChange,
  }: {
    activeKey: string;
    items: Array<{ children: React.ReactNode; key: string; label: React.ReactNode }>;
    onChange?: (key: string) => void;
  }) => (
    <div data-testid="workspace-tabs" data-tab-keys={items.map((item) => item.key).join(",")}>
      {items.map((item) => (
        <button key={item.key} onClick={() => onChange?.(item.key)} type="button">
          {item.label}
        </button>
      ))}
      {items.find((item) => item.key === activeKey)?.children}
    </div>
  ),
}));

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({
    t: (key: string, options?: { message?: string }) =>
      key === "dataCatalog.resourceWorkspace.statusMessageDetail" && options?.message !== undefined
        ? `${key}: ${options.message}`
        : key,
  }),
}));

vi.mock("@/framework/compat/clipboard", () => ({
  writeTextToClipboard: writeTextToClipboardMock,
}));

vi.mock("react-router-dom", () => ({
  useLocation: () => ({ pathname: "/data-catalog/resource/resource-1", search: "" }),
  useNavigate: () => navigateMock,
}));

vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({
    message: { error: vi.fn(), success: messageSuccessMock },
    modal: { confirm: modalConfirmMock },
    runtimeConfig: { currentUser: { permissions: currentPermissions.value } },
  }),
}));

vi.mock("@/framework/permission/PermissionGate", () => ({
  PermissionGate: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock("@/framework/ui/common/AppButton", () => ({
  AppButton: ({
    children,
    onClick,
    disabled,
  }: {
    children?: React.ReactNode;
    onClick?: () => void;
    disabled?: boolean;
  }) => (
    <button disabled={disabled} onClick={onClick} type="button">
      {children}
    </button>
  ),
}));

vi.mock("@/framework/ui/common/EmptyStatePanel", () => ({
  EmptyStatePanel: () => <div />,
}));

vi.mock("@/framework/ui/common/SceneBackButton", () => ({
  SceneBackButton: () => <button type="button" />,
}));

vi.mock("@/framework/entitlement/EditionBadge", () => ({ EditionBadge: () => null }));
vi.mock("@/framework/entitlement/RequireEdition", () => ({
  RequireEdition: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock("@/modules/data-catalog/components/ResourceDetailPanel", () => ({
  ResourceDetailPanel: ({ resource }: { resource: CatalogResource }) => (
    <div data-testid="detail-schema-name">{resource.schema[0]?.displayName ?? "-"}</div>
  ),
}));
vi.mock("@/modules/data-catalog/components/ResourceIndexPanel", () => ({
  ResourceIndexPanel: (props: Record<string, unknown>) => {
    indexPanelProps.value = props;
    return (
      <output data-testid="index-task-status-unavailable">
        {String(props.taskStatusUnavailable)}
      </output>
    );
  },
}));
vi.mock("@/modules/data-catalog/components/ResourcePreviewPanel", () => ({
  ResourcePreviewPanel: () => <div />,
}));
vi.mock("@/modules/data-catalog/components/TableDescriptionsAgent", () => ({
  TableDescriptionsAgent: () => null,
}));
vi.mock("@/modules/data-catalog/components/ResourceSemanticUnderstandingPanel", () => ({
  ResourceSemanticUnderstandingPanel: () => <div data-testid="semantic-panel" />,
}));
vi.mock("@/modules/system-admin/components/ObjectAuthorizeDrawer", () => ({
  ObjectAuthorizeDrawer: (props: Record<string, unknown>) => {
    drawerProps.value = props;
    return props.open ? <div data-testid="authorize-drawer" /> : null;
  },
}));

vi.mock("@/modules/data-catalog/services/resource.service", () => ({
  deleteCatalogResource: deleteCatalogResourceMock,
  discoverCatalogResource: discoverCatalogResourceMock,
  getCatalogResource: getCatalogResourceMock,
  setCatalogResourceEnabled: setCatalogResourceEnabledMock,
}));
vi.mock("@/modules/data-catalog/services/build-task.service", () => ({
  listBuildTaskPage: listBuildTaskPageMock,
}));
vi.mock("@/modules/data-catalog/services/mock-db", () => ({
  subscribeMockDb: subscribeMockDbMock,
}));
vi.mock("@/modules/data-connect", () => ({
  useCatalogDiscoverySupport: (catalog: unknown, enabled: boolean) => Boolean(catalog && enabled),
}));
vi.mock("@/shared/catalog", () => ({
  getCatalog: getCatalogMock,
  hasCatalogOperation: (catalog: { operations?: string[] } | null, operation: string) =>
    Boolean(catalog?.operations?.includes("*") || catalog?.operations?.includes(operation)),
}));

import { ResourceWorkspaceScene } from "./ResourceWorkspaceScene";

const staleResource: CatalogResource = {
  catalogId: "catalog-1",
  localIndexStatus: "unavailable",
  category: "table",
  columnCount: 1,
  description: "",
  id: "resource-1",
  name: "orders",
  operations: ["modify", "query_data", "view_detail"],
  rowCount: 1,
  schema: [{ name: "order_id", type: "string" }],
  sourceIdentifier: "orders",
  updateTime: "2026-08-20T00:00:00Z",
  expectedUpdateTime: 1,
};

const runningTask: BuildTask = {
  primaryKeyFields: [],
  incrementalFields: [],
  createTime: 100,
  embeddingFields: [],
  embeddingModel: "",
  error: null,
  finishTime: null,
  fulltextAnalyzer: "",
  fulltextFields: [],
  id: "task-1",
  lastProgressTime: null,
  mode: "batch",
  modelDimensions: 0,
  resourceId: staleResource.id,
  startTime: null,
  status: "running",
  syncedCount: 0,
  totalCount: 0,
};

describe("ResourceWorkspaceScene", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentPermissions.value = [];
    drawerProps.value = null;
    indexPanelProps.value = null;
    getCatalogMock.mockResolvedValue({
      id: "catalog-1",
      name: "Catalog",
      operations: ["authorize", "resource_manage", "task_manage", "view_detail"],
    });
    listBuildTaskPageMock.mockResolvedValue({ items: [], total: 0 });
    subscribeMockDbMock.mockImplementation(() => () => {});
    discoverCatalogResourceMock.mockReset();
    deleteCatalogResourceMock.mockReset();
    deleteCatalogResourceMock.mockResolvedValue(undefined);
    setCatalogResourceEnabledMock.mockReset();
    modalConfirmMock.mockReset();
  });

  it.each([
    ["detail", ""],
    ["preview", "?tab=preview"],
    ["index", "?tab=index"],
  ] as const)(
    "preserves the supported tab when redirecting an API %s link",
    async (tab, search) => {
      getCatalogResourceMock.mockResolvedValue({ ...staleResource, category: "api" });
      render(
        <ResourceWorkspaceScene
          indexView="config"
          onIndexViewChange={vi.fn()}
          onTabChange={vi.fn()}
          resourceId={staleResource.id}
          tab={tab}
        />,
      );
      await waitFor(() =>
        expect(navigateMock).toHaveBeenCalledWith(
          "/data-catalog/api-resource/resource-1" + search,
          {
            replace: true,
          },
        ),
      );
    },
  );

  it.each([
    ["missing table", { category: "table", status: "stale", lastDiscoverStatus: "missing" }, true],
    ["active table", { category: "table", status: "active" }, false],
    ["dataset", { category: "dataset", status: "active" }, true],
    ["view", { category: "logical_view", status: "active" }, true],
    [
      "without permission",
      { category: "dataset", status: "active", operations: ["view_detail"] },
      false,
    ],
  ])("shows detail delete for %s when eligible", async (_, overrides, visible) => {
    getCatalogResourceMock.mockResolvedValue({
      ...staleResource,
      operations: ["view_detail", "delete"],
      ...overrides,
    });

    render(
      <ResourceWorkspaceScene
        indexView="config"
        onIndexViewChange={vi.fn()}
        onTabChange={vi.fn()}
        resourceId={staleResource.id}
        tab="detail"
      />,
    );

    await screen.findByText("orders");
    expect(screen.queryByRole("button", { name: "common.delete" }) !== null).toBe(visible);
  });

  it("deletes an eligible resource and returns to its catalog", async () => {
    getCatalogResourceMock.mockResolvedValue({
      ...staleResource,
      category: "logical_view",
      operations: ["view_detail", "delete"],
      status: "active",
    });
    render(
      <ResourceWorkspaceScene
        indexView="config"
        onIndexViewChange={vi.fn()}
        onTabChange={vi.fn()}
        resourceId={staleResource.id}
        tab="detail"
      />,
    );

    const deleteButton = await screen.findByRole("button", { name: "common.delete" });
    expect(deleteButton.parentElement).toHaveAttribute("data-wrap", "true");
    fireEvent.click(deleteButton);
    expect(deleteCatalogResourceMock).not.toHaveBeenCalled();
    const options = modalConfirmMock.mock.lastCall?.[0] as { onOk: () => Promise<void> };
    await act(async () => {
      await options.onOk();
    });

    expect(deleteCatalogResourceMock).toHaveBeenCalledWith("resource-1", {
      onlyIfStale: false,
      skipErrorToast: true,
    });
    expect(navigateMock).toHaveBeenCalledWith("/data-catalog/catalog/catalog-1");
  });

  it("loads only the latest build task for the resource status", async () => {
    getCatalogResourceMock.mockResolvedValue(staleResource);

    render(
      <ResourceWorkspaceScene
        indexView="config"
        onIndexViewChange={vi.fn()}
        onTabChange={vi.fn()}
        resourceId={staleResource.id}
        tab="detail"
      />,
    );

    await waitFor(() =>
      expect(listBuildTaskPageMock).toHaveBeenCalledWith(
        {
          direction: "desc",
          limit: 1,
          resourceId: staleResource.id,
          sort: "create_time",
        },
        { skipErrorToast: true },
      ),
    );
  });

  it("refreshes index context without remounting the workspace or rechecking catalog permissions", async () => {
    getCatalogResourceMock.mockResolvedValue(staleResource);

    render(
      <ResourceWorkspaceScene
        indexView="tasks"
        onIndexViewChange={vi.fn()}
        onTabChange={vi.fn()}
        resourceId={staleResource.id}
        tab="index"
      />,
    );

    await waitFor(() =>
      expect(screen.getByTestId("index-task-status-unavailable")).toBeInTheDocument(),
    );
    const refresh = indexPanelProps.value?.onRefresh as (() => Promise<void>) | undefined;
    expect(refresh).toBeTypeOf("function");
    await act(async () => {
      await refresh?.();
    });

    expect(getCatalogResourceMock).toHaveBeenCalledTimes(2);
    expect(getCatalogMock).toHaveBeenCalledTimes(1);
    expect(listBuildTaskPageMock).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("index-task-status-unavailable")).toBeInTheDocument();
  });

  it.each([403, 500])(
    "keeps resource details when task status loading fails with %s",
    async (status) => {
      getCatalogResourceMock.mockResolvedValue(staleResource);
      listBuildTaskPageMock.mockRejectedValue(
        new AxiosError("Task status unavailable", undefined, undefined, undefined, {
          status,
          statusText: status === 403 ? "Forbidden" : "Internal Server Error",
          headers: new AxiosHeaders(),
          config: { headers: new AxiosHeaders() },
          data: {},
        }),
      );

      render(
        <ResourceWorkspaceScene
          indexView="config"
          onIndexViewChange={vi.fn()}
          onTabChange={vi.fn()}
          resourceId={staleResource.id}
          tab="detail"
        />,
      );

      expect(await screen.findByTestId("detail-schema-name")).toBeTruthy();
      expect(screen.getByTestId("workspace-tabs")).toBeTruthy();
      expect(
        screen.getByText("dataCatalog.resourceWorkspace.taskStatusUnavailable"),
      ).toHaveAttribute("data-alert-type", "warning");
      expect(
        screen.getByText(/dataCatalog\.resourceWorkspace\.indexStatusUnavailable/),
      ).toBeTruthy();
      expect(screen.queryByText("common.retry")).toBeNull();
      expect(screen.queryByText("dataCatalog.permissionRequired")).toBeNull();
    },
  );

  it("passes the unknown task status into the index panel", async () => {
    getCatalogResourceMock.mockResolvedValue(staleResource);
    listBuildTaskPageMock.mockRejectedValue(new Error("Task status unavailable"));

    render(
      <ResourceWorkspaceScene
        indexView="tasks"
        onIndexViewChange={vi.fn()}
        onTabChange={vi.fn()}
        resourceId={staleResource.id}
        tab="index"
      />,
    );

    expect(await screen.findByTestId("index-task-status-unavailable")).toHaveTextContent("true");
  });

  it("uses a successful latest history page to recover the task status", async () => {
    getCatalogResourceMock.mockResolvedValue(staleResource);
    listBuildTaskPageMock.mockRejectedValue(new Error("Task status unavailable"));

    render(
      <ResourceWorkspaceScene
        indexView="tasks"
        onIndexViewChange={vi.fn()}
        onTabChange={vi.fn()}
        resourceId={staleResource.id}
        tab="index"
      />,
    );

    expect(await screen.findByTestId("index-task-status-unavailable")).toHaveTextContent("true");
    expect(
      screen.getByText(/dataCatalog\.resourceWorkspace\.indexStatusUnavailable/),
    ).toBeInTheDocument();

    act(() => {
      (
        indexPanelProps.value?.onLatestTaskLoaded as
          ((resourceId: string, task: BuildTask | null) => void) | undefined
      )?.(staleResource.id, runningTask);
    });

    expect(screen.getByTestId("index-task-status-unavailable")).toHaveTextContent("false");
    expect(screen.getByText(/dataCatalog\.indexState\.building/)).toBeInTheDocument();
    expect(screen.queryByText("dataCatalog.resourceWorkspace.taskStatusUnavailable")).toBeNull();
  });

  it("keeps a directly granted resource available when the parent catalog is forbidden", async () => {
    getCatalogResourceMock.mockResolvedValue(staleResource);
    getCatalogMock.mockRejectedValue(
      new AxiosError("Forbidden", undefined, undefined, undefined, {
        status: 403,
        statusText: "Forbidden",
        headers: new AxiosHeaders(),
        config: { headers: new AxiosHeaders() },
        data: {},
      }),
    );

    render(
      <ResourceWorkspaceScene
        indexView="config"
        onIndexViewChange={vi.fn()}
        onTabChange={vi.fn()}
        resourceId={staleResource.id}
        tab="detail"
      />,
    );

    await waitFor(() => expect(screen.getByTestId("detail-schema-name")).toBeTruthy());
    expect(screen.queryByText("Forbidden")).toBeNull();
    expect(getCatalogMock).toHaveBeenCalledWith(staleResource.catalogId, { skipErrorToast: true });
    expect(listBuildTaskPageMock).not.toHaveBeenCalled();
  });

  it("keeps the detail tab reachable but hides resource details without view_detail", async () => {
    getCatalogResourceMock.mockResolvedValue({ ...staleResource, operations: ["query_data"] });

    render(
      <ResourceWorkspaceScene
        indexView="config"
        onIndexViewChange={vi.fn()}
        onTabChange={vi.fn()}
        resourceId={staleResource.id}
        tab="detail"
      />,
    );

    expect(await screen.findByText("dataCatalog.permissionRequired")).toHaveAttribute(
      "data-alert-type",
      "warning",
    );
    expect(screen.queryByTestId("detail-schema-name")).toBeNull();
  });

  it("keeps tab navigation and a warning visible when the resource read is forbidden", async () => {
    getCatalogResourceMock.mockRejectedValue(
      new AxiosError("Forbidden", undefined, undefined, undefined, {
        status: 403,
        statusText: "Forbidden",
        headers: new AxiosHeaders(),
        config: { headers: new AxiosHeaders() },
        data: {},
      }),
    );

    const onTabChange = vi.fn();
    render(
      <ResourceWorkspaceScene
        indexView="config"
        onIndexViewChange={vi.fn()}
        onTabChange={onTabChange}
        resourceId={staleResource.id}
        tab="index"
      />,
    );

    expect(await screen.findByText("dataCatalog.permissionRequired")).toHaveAttribute(
      "data-alert-type",
      "warning",
    );
    expect(screen.getByText("dataCatalog.resourceWorkspace.permissionRefreshHint")).toBeTruthy();
    expect(screen.queryByText("common.retry")).toBeNull();
    expect(screen.getByTestId("workspace-tabs")).toHaveAttribute(
      "data-tab-keys",
      "detail,preview,index,semantic-understanding",
    );
    fireEvent.click(screen.getByText("dataCatalog.resourceWorkspace.tabDetail"));
    expect(onTabChange).toHaveBeenCalledWith("detail");
    expect(screen.queryByText("orders")).toBeNull();
    expect(screen.queryByTestId("detail-schema-name")).toBeNull();
    expect(getCatalogMock).not.toHaveBeenCalled();
    expect(listBuildTaskPageMock).not.toHaveBeenCalled();
  });

  it("keeps server failures as errors rather than permission warnings", async () => {
    getCatalogResourceMock.mockRejectedValue(
      new AxiosError("Unavailable", undefined, undefined, undefined, {
        status: 500,
        statusText: "Internal Server Error",
        headers: new AxiosHeaders(),
        config: { headers: new AxiosHeaders() },
        data: {},
      }),
    );

    render(
      <ResourceWorkspaceScene
        indexView="config"
        onIndexViewChange={vi.fn()}
        onTabChange={vi.fn()}
        resourceId={staleResource.id}
        tab="detail"
      />,
    );

    expect(await screen.findByText("Unavailable")).toHaveAttribute("data-alert-type", "error");
    expect(screen.getByText("dataCatalog.resourceWorkspace.loadErrorRefreshHint")).toBeTruthy();
    expect(screen.queryByText("common.retry")).toBeNull();
    expect(screen.queryByTestId("workspace-tabs")).toBeNull();
  });

  it("does not load build tasks without task_manage on the parent catalog", async () => {
    getCatalogResourceMock.mockResolvedValue(staleResource);
    getCatalogMock.mockResolvedValue({
      id: "catalog-1",
      builtin: false,
      name: "Catalog",
      operations: ["view_detail"],
    });

    render(
      <ResourceWorkspaceScene
        indexView="config"
        onIndexViewChange={vi.fn()}
        onTabChange={vi.fn()}
        resourceId={staleResource.id}
        tab="detail"
      />,
    );

    await waitFor(() => expect(screen.getByTestId("detail-schema-name")).toBeTruthy());
    expect(listBuildTaskPageMock).not.toHaveBeenCalled();
  });

  it("keeps semantic understanding reachable without task_manage", async () => {
    getCatalogResourceMock.mockResolvedValue(staleResource);
    getCatalogMock.mockResolvedValue({
      id: "catalog-1",
      builtin: false,
      name: "Catalog",
      operations: ["view_detail"],
    });
    const onTabChange = vi.fn();

    render(
      <ResourceWorkspaceScene
        indexView="config"
        onIndexViewChange={vi.fn()}
        onTabChange={onTabChange}
        resourceId={staleResource.id}
        tab="semantic-understanding"
      />,
    );

    expect(await screen.findByTestId("semantic-panel")).toBeTruthy();
    expect(onTabChange).not.toHaveBeenCalledWith("detail");
    expect(listBuildTaskPageMock).not.toHaveBeenCalled();
  });

  it("keeps semantic understanding unavailable for internal catalogs", async () => {
    getCatalogResourceMock.mockResolvedValue(staleResource);
    getCatalogMock.mockResolvedValue({
      id: "catalog-1",
      builtin: true,
      name: "Internal Catalog",
      operations: ["task_manage", "view_detail"],
    });
    const onTabChange = vi.fn();

    render(
      <ResourceWorkspaceScene
        indexView="config"
        onIndexViewChange={vi.fn()}
        onTabChange={onTabChange}
        resourceId={staleResource.id}
        tab="semantic-understanding"
      />,
    );

    await waitFor(() => expect(onTabChange).toHaveBeenCalledWith("detail"));
    expect(screen.queryByTestId("semantic-panel")).toBeNull();
  });

  it("does not use global catalog grants for management actions on the current catalog", async () => {
    currentPermissions.value = [
      "catalog:resource_manage",
      "catalog:task_manage",
      "catalog:view_detail",
    ];
    getCatalogResourceMock.mockResolvedValue(staleResource);
    getCatalogMock.mockResolvedValue({
      id: "catalog-1",
      name: "Catalog",
      operations: ["view_detail"],
    });

    render(
      <ResourceWorkspaceScene
        indexView="config"
        onIndexViewChange={vi.fn()}
        onTabChange={vi.fn()}
        resourceId={staleResource.id}
        tab="detail"
      />,
    );

    await waitFor(() => expect(screen.getByTestId("detail-schema-name")).toBeTruthy());
    expect(screen.queryByText("dataCatalog.resourceWorkspace.refreshMetadata")).toBeNull();
    expect(screen.queryByText("dataCatalog.resourceWorkspace.refreshCount")).toBeNull();
    expect(screen.queryByText("common.disable")).toBeNull();
  });

  it.each(["logical_view", "dataset"] as const)(
    "does not offer metadata discovery for %s",
    async (category) => {
      getCatalogResourceMock.mockResolvedValue({
        ...staleResource,
        category,
        lastDiscoverStatus: "error",
      });

      render(
        <ResourceWorkspaceScene
          indexView="config"
          onIndexViewChange={vi.fn()}
          onTabChange={vi.fn()}
          resourceId={staleResource.id}
          tab="detail"
        />,
      );

      await waitFor(() => expect(screen.getByTestId("detail-schema-name")).toBeTruthy());
      expect(screen.queryByText("dataCatalog.resourceWorkspace.refreshMetadata")).toBeNull();
      if (category === "logical_view") {
        expect(screen.getByText("dataCatalog.resourceWorkspace.refreshCount")).toBeTruthy();
      } else {
        expect(screen.queryByText("dataCatalog.resourceWorkspace.refreshCount")).toBeNull();
      }
      expect(screen.queryByText("dataCatalog.resourceWorkspace.openDiscovery")).toBeNull();
      expect(discoverCatalogResourceMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    { enabled: true, emptySchema: false, title: null },
    { enabled: false, emptySchema: false, title: "resourceDisabledTitle" },
    { enabled: true, emptySchema: true, title: "metadataUnavailableTitle" },
  ])(
    "ignores Dataset discovery failures while preserving query restrictions: %j",
    async ({ enabled, emptySchema, title }) => {
      getCatalogResourceMock.mockResolvedValue({
        ...staleResource,
        category: "dataset",
        enabled,
        status: "active",
        lastDiscoverStatus: "error",
        statusMessage: "legacy source error",
        schema: emptySchema ? [] : staleResource.schema,
      });
      render(
        <ResourceWorkspaceScene
          indexView="config"
          onIndexViewChange={vi.fn()}
          onTabChange={vi.fn()}
          resourceId={staleResource.id}
          tab="detail"
        />,
      );
      await screen.findByTestId("detail-schema-name");
      expect(screen.queryByText("dataCatalog.resourceWorkspace.discoveryFailedTitle")).toBeNull();
      expect(screen.queryByText("dataCatalog.resourceWorkspace.statusMessageDetail")).toBeNull();
      if (title) expect(screen.getByText(`dataCatalog.resourceWorkspace.${title}`)).toBeTruthy();
    },
  );

  it("retains source discovery failure details for a table", async () => {
    getCatalogResourceMock.mockResolvedValue({
      ...staleResource,
      status: "active",
      lastDiscoverStatus: "error",
      statusMessage: "source error",
    });
    render(
      <ResourceWorkspaceScene
        indexView="config"
        onIndexViewChange={vi.fn()}
        onTabChange={vi.fn()}
        resourceId={staleResource.id}
        tab="detail"
      />,
    );
    await screen.findByTestId("detail-schema-name");
    expect(screen.getByText("dataCatalog.resourceWorkspace.discoveryFailedTitle")).toBeTruthy();
    expect(
      screen.getByText("dataCatalog.resourceWorkspace.statusMessageDetail: source error"),
    ).toBeVisible();
    expect(screen.queryByText("dataCatalog.resourceWorkspace.showFullStatusMessage")).toBeNull();
  });

  it("discloses and copies the original discovery error when the preview is shortened", async () => {
    const error = `  Error 1105 (HY000): failed to read column metadata\n${"模拟堆栈".repeat(1500)}\n \n`;
    writeTextToClipboardMock.mockResolvedValue(undefined);
    getCatalogResourceMock.mockResolvedValue({
      ...staleResource,
      enabled: true,
      status: "active",
      lastDiscoverStatus: "error",
      statusMessage: error,
    });

    render(
      <ResourceWorkspaceScene
        indexView="config"
        onIndexViewChange={vi.fn()}
        onTabChange={vi.fn()}
        resourceId={staleResource.id}
        tab="detail"
      />,
    );
    const toggle = await screen.findByText("dataCatalog.resourceWorkspace.showFullStatusMessage");
    const details = toggle.closest("details");
    expect(details).not.toHaveAttribute("open");
    expect(screen.getByText("dataCatalog.resourceWorkspace.openDiscovery")).toBeVisible();
    expect(screen.getByTestId("detail-schema-name")).toBeVisible();
    const preview = screen.getByText(
      /^dataCatalog\.resourceWorkspace\.statusMessageDetail: Error 1105.*…$/,
    );
    expect(preview).toBeVisible();
    expect(preview.textContent?.length).toBeLessThan(300);

    fireEvent.click(toggle);
    expect(details).toHaveAttribute("open");
    const rawError = screen.getByRole("region", {
      name: "dataCatalog.resourceWorkspace.showFullStatusMessage",
    });
    expect(rawError).toBeVisible();
    expect(rawError.textContent).toBe(error);
    fireEvent.click(screen.getByRole("button", { name: "common.copy" }));
    await waitFor(() => expect(messageSuccessMock).toHaveBeenCalledWith("common.copySuccess"));
    expect(writeTextToClipboardMock).toHaveBeenCalledExactlyOnceWith(error);

    fireEvent.click(toggle);
    expect(details).not.toHaveAttribute("open");
  });

  it("adds and removes the full error control as a short preview starts and stops overflowing", async () => {
    const statusMessage = "Column metadata could not be loaded.";
    const toggleLabel = "dataCatalog.resourceWorkspace.showFullStatusMessage";
    const observe = vi.fn();
    const disconnect = vi.fn();
    let notifyResize: (() => void) | undefined;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe = observe;
        disconnect = disconnect;
        constructor(callback: () => void) {
          notifyResize = callback;
        }
      },
    );
    getCatalogResourceMock.mockResolvedValue({
      ...staleResource,
      status: "active",
      lastDiscoverStatus: "error",
      statusMessage,
    });

    try {
      const { unmount } = render(
        <ResourceWorkspaceScene
          indexView="config"
          onIndexViewChange={vi.fn()}
          onTabChange={vi.fn()}
          resourceId={staleResource.id}
          tab="detail"
        />,
      );
      const preview = await screen.findByText(
        `dataCatalog.resourceWorkspace.statusMessageDetail: ${statusMessage}`,
      );
      expect(observe).toHaveBeenCalledWith(preview);
      expect(notifyResize).toBeDefined();
      expect(screen.queryByText(toggleLabel)).toBeNull();

      let scrollHeight = 66;
      Object.defineProperties(preview, {
        clientHeight: { value: 44 },
        scrollHeight: { get: () => scrollHeight },
      });
      act(notifyResize!);
      const toggle = screen.getByText(toggleLabel);
      expect(toggle.closest("details")).not.toHaveAttribute("open");
      fireEvent.click(toggle);
      expect(screen.getByRole("region", { name: toggleLabel }).textContent).toBe(statusMessage);

      scrollHeight = 44;
      act(notifyResize!);
      expect(screen.queryByText(toggleLabel)).toBeNull();

      unmount();
      expect(disconnect).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each(["query", "composite"] as const)(
    "loads index tasks for a %s view",
    async (logicalType) => {
      getCatalogResourceMock.mockResolvedValue({
        ...staleResource,
        category: "logical_view",
        logicalType,
      });
      const onTabChange = vi.fn();

      render(
        <ResourceWorkspaceScene
          indexView="tasks"
          indexViewExplicit
          onIndexViewChange={vi.fn()}
          onTabChange={onTabChange}
          resourceId={staleResource.id}
          tab="index"
        />,
      );

      expect(await screen.findByTestId("index-task-status-unavailable")).toHaveTextContent("false");
      expect(listBuildTaskPageMock).toHaveBeenCalledWith(
        { direction: "desc", limit: 1, resourceId: staleResource.id, sort: "create_time" },
        { skipErrorToast: true },
      );
      expect(onTabChange).not.toHaveBeenCalled();
    },
  );

  it("keeps a derived view out of index tasks, including a direct index tab link", async () => {
    getCatalogResourceMock.mockResolvedValue({
      ...staleResource,
      category: "logical_view",
      logicalType: "derived",
    });
    const onTabChange = vi.fn();

    render(
      <ResourceWorkspaceScene
        indexView="config"
        onIndexViewChange={vi.fn()}
        onTabChange={onTabChange}
        resourceId={staleResource.id}
        tab="index"
      />,
    );

    await waitFor(() => expect(onTabChange).toHaveBeenCalledWith("detail"));
    expect(screen.getByTestId("workspace-tabs")).not.toHaveAttribute(
      "data-tab-keys",
      expect.stringContaining("index"),
    );
    expect(screen.queryByTestId("index-task-status-unavailable")).toBeNull();
    expect(listBuildTaskPageMock).not.toHaveBeenCalled();
  });

  it("opens the shared authorization drawer from the resource workspace", async () => {
    currentPermissions.value = ["admin-authz:grant"];
    getCatalogResourceMock.mockResolvedValue(staleResource);

    render(
      <ResourceWorkspaceScene
        indexView="config"
        onIndexViewChange={vi.fn()}
        onTabChange={vi.fn()}
        resourceId={staleResource.id}
        tab="detail"
      />,
    );

    fireEvent.click(await screen.findByText("dataCatalog.catalog.authorize"));

    expect(screen.getByTestId("authorize-drawer")).toBeTruthy();
    expect(drawerProps.value?.objType).toBe("resource");
    expect(drawerProps.value?.objId).toBe("resource-1");
    expect(drawerProps.value?.objName).toBe("orders");
  });

  it("confirms metadata refresh and resource availability changes before creating requests", async () => {
    getCatalogResourceMock.mockResolvedValue(staleResource);

    render(
      <ResourceWorkspaceScene
        indexView="config"
        onIndexViewChange={vi.fn()}
        onTabChange={vi.fn()}
        resourceId={staleResource.id}
        tab="detail"
      />,
    );

    await screen.findByText("dataCatalog.resourceWorkspace.refreshMetadata");
    fireEvent.click(screen.getByText("dataCatalog.resourceWorkspace.refreshMetadata"));
    fireEvent.click(screen.getByText("common.disable"));

    expect(discoverCatalogResourceMock).not.toHaveBeenCalled();
    expect(setCatalogResourceEnabledMock).not.toHaveBeenCalled();
    expect(modalConfirmMock).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        title: "dataCatalog.resourceWorkspace.refreshMetadataConfirmTitle",
      }),
    );
    expect(modalConfirmMock).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        okButtonProps: { danger: true },
        title: "dataCatalog.resourceWorkspace.disableConfirmTitle",
      }),
    );
  });

  it.each([
    "dataCatalog.resourceWorkspace.refreshCount",
    "dataCatalog.resourceWorkspace.refreshMetadata",
    "common.disable",
  ])("disables all resource actions while %s is pending", async (actionLabel) => {
    getCatalogResourceMock.mockResolvedValue(staleResource);
    let resolveRequest!: () => void;
    const pending = new Promise<void>((resolve) => {
      resolveRequest = resolve;
    });
    discoverCatalogResourceMock.mockReturnValue(pending);
    setCatalogResourceEnabledMock.mockReturnValue(pending);
    render(
      <ResourceWorkspaceScene
        indexView="config"
        onIndexViewChange={vi.fn()}
        onTabChange={vi.fn()}
        resourceId={staleResource.id}
        tab="detail"
      />,
    );
    fireEvent.click(await screen.findByText(actionLabel));
    const options = modalConfirmMock.mock.calls[0]?.[0] as { onOk: () => Promise<void> };
    let request!: Promise<void>;
    act(() => {
      request = options.onOk();
    });
    for (const label of [
      "dataCatalog.resourceWorkspace.refreshCount",
      "dataCatalog.resourceWorkspace.refreshMetadata",
      "common.disable",
    ]) {
      const button = screen.getByRole("button", { name: label });
      expect(button).toBeDisabled();
      fireEvent.click(button);
    }
    expect(modalConfirmMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolveRequest();
      await request;
    });
    expect(
      screen.getByRole("button", { name: "dataCatalog.resourceWorkspace.refreshCount" }),
    ).toBeEnabled();
    expect(
      screen.getByRole("button", { name: "dataCatalog.resourceWorkspace.refreshMetadata" }),
    ).toBeEnabled();
  });

  it("keeps the metadata discovery success message", async () => {
    render(
      <ResourceWorkspaceScene
        indexView="config"
        onIndexViewChange={vi.fn()}
        onTabChange={vi.fn()}
        resourceId={staleResource.id}
        tab="detail"
      />,
    );
    fireEvent.click(await screen.findByText("dataCatalog.resourceWorkspace.refreshMetadata"));
    const options = modalConfirmMock.mock.calls[0]?.[0] as { onOk: () => Promise<void> };
    await act(async () => {
      await options.onOk();
    });
    expect(discoverCatalogResourceMock).toHaveBeenCalledWith(staleResource.id);
    expect(messageSuccessMock).toHaveBeenCalledWith(
      "dataCatalog.resourceWorkspace.discoveryQueued",
    );
  });

  it.each([false, true])("shows a stale index after rescan (retry: %s)", async (retry) => {
    const resource: CatalogResource = {
      ...staleResource,
      localIndexStatus: "available",
      lastDiscoverTime: 10,
    };
    getCatalogResourceMock.mockResolvedValue(resource);
    discoverCatalogResourceMock.mockResolvedValue({ id: "discover-1" });
    render(
      <ResourceWorkspaceScene
        indexView="config"
        onIndexViewChange={vi.fn()}
        onTabChange={vi.fn()}
        resourceId={resource.id}
        tab="detail"
      />,
    );
    fireEvent.click(await screen.findByText("dataCatalog.resourceWorkspace.refreshMetadata"));
    const discovery = modalConfirmMock.mock.calls[0]?.[0] as { onOk: () => Promise<void> };
    vi.useFakeTimers();
    try {
      await act(async () => discovery.onOk());
      expect(
        screen.queryByText("dataCatalog.resource.localIndexStaleHint"),
      ).not.toBeInTheDocument();
      if (retry) {
        getCatalogResourceMock.mockRejectedValueOnce(
          new AxiosError("Temporary failure", "ERR_NETWORK"),
        );
      }
      getCatalogResourceMock.mockResolvedValue({
        ...resource,
        lastDiscoverTime: 20,
        localIndexStatus: "stale",
      });
      await act(async () => vi.advanceTimersByTimeAsync(2_000));
      if (retry) {
        expect(
          screen.queryByText("dataCatalog.resource.localIndexStaleHint"),
        ).not.toBeInTheDocument();
        await act(async () => vi.advanceTimersByTimeAsync(2_000));
      }
      expect(screen.getByText("dataCatalog.resource.localIndexStaleHint")).toHaveAttribute(
        "data-alert-type",
        "warning",
      );
      await act(async () => vi.advanceTimersByTimeAsync(2_000));
      expect(getCatalogResourceMock).toHaveBeenCalledTimes(retry ? 3 : 2);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    { category: "table", sourceMetadata: { objectType: "BASE TABLE" } },
    { category: "table", sourceMetadata: { objectType: "VIEW" } },
    { category: "index" },
    { category: "logical_view" },
  ] as const)("creates an exact count task only after confirmation for %j", async (source) => {
    getCatalogResourceMock.mockResolvedValue({ ...staleResource, ...source });
    render(
      <ResourceWorkspaceScene
        indexView="config"
        onIndexViewChange={vi.fn()}
        onTabChange={vi.fn()}
        resourceId={staleResource.id}
        tab="detail"
      />,
    );
    fireEvent.click(await screen.findByText("dataCatalog.resourceWorkspace.refreshCount"));
    expect(discoverCatalogResourceMock).not.toHaveBeenCalled();
    const options = modalConfirmMock.mock.calls[0]?.[0] as { onOk: () => Promise<void> };
    await act(async () => {
      await options.onOk();
    });
    expect(discoverCatalogResourceMock).toHaveBeenCalledWith(staleResource.id, "count_only");
    expect(messageSuccessMock).toHaveBeenCalledWith("dataCatalog.resourceWorkspace.countQueued");
  });

  it("confirms enabling a disabled resource before issuing the request", async () => {
    getCatalogResourceMock.mockResolvedValue({ ...staleResource, enabled: false });

    render(
      <ResourceWorkspaceScene
        indexView="config"
        onIndexViewChange={vi.fn()}
        onTabChange={vi.fn()}
        resourceId={staleResource.id}
        tab="detail"
      />,
    );

    await screen.findByText("common.enable");
    fireEvent.click(screen.getByText("common.enable"));

    expect(setCatalogResourceEnabledMock).not.toHaveBeenCalled();
    expect(modalConfirmMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "dataCatalog.resourceWorkspace.enableConfirmTitle",
      }),
    );
  });

  it("finishes an in-flight workspace load after a tab refresh", async () => {
    let onMockDbChange: (() => void) | undefined;
    let resolveLoad: (resource: CatalogResource) => void;
    const semanticResource: CatalogResource = {
      ...staleResource,
      expectedUpdateTime: 2,
      schema: [{ ...staleResource.schema[0], displayName: "订单编号" }],
    };
    subscribeMockDbMock.mockImplementation((listener: () => void) => {
      onMockDbChange = listener;
      return () => {};
    });
    getCatalogResourceMock
      .mockResolvedValueOnce(staleResource)
      .mockImplementationOnce(
        () =>
          new Promise<CatalogResource>((resolve) => {
            resolveLoad = resolve;
          }),
      )
      .mockResolvedValueOnce(semanticResource);

    const props = {
      indexView: "config" as const,
      onIndexViewChange: vi.fn(),
      onTabChange: vi.fn(),
      resourceId: staleResource.id,
      tab: "semantic-understanding" as const,
    };
    const { rerender } = render(<ResourceWorkspaceScene {...props} />);

    await screen.findByTestId("semantic-panel");
    onMockDbChange?.();
    await screen.findByTestId("workspace-spin");
    rerender(<ResourceWorkspaceScene {...props} tab="detail" />);
    await waitFor(() => expect(getCatalogResourceMock).toHaveBeenCalledTimes(3));
    resolveLoad!(staleResource);

    expect((await screen.findByTestId("detail-schema-name")).textContent).toBe("订单编号");
    expect(screen.queryByTestId("workspace-spin")).toBeNull();
  });

  it("removes cached resource details when a tab refresh loses read permission", async () => {
    getCatalogResourceMock.mockResolvedValueOnce(staleResource).mockRejectedValueOnce(
      new AxiosError("Forbidden", undefined, undefined, undefined, {
        status: 403,
        statusText: "Forbidden",
        headers: new AxiosHeaders(),
        config: { headers: new AxiosHeaders() },
        data: {},
      }),
    );

    const props = {
      indexView: "config" as const,
      onIndexViewChange: vi.fn(),
      onTabChange: vi.fn(),
      resourceId: staleResource.id,
      tab: "detail" as const,
    };
    const { rerender } = render(<ResourceWorkspaceScene {...props} />);
    await screen.findByTestId("detail-schema-name");

    rerender(<ResourceWorkspaceScene {...props} tab="preview" />);

    expect(await screen.findByText("dataCatalog.permissionRequired")).toHaveAttribute(
      "data-alert-type",
      "warning",
    );
    expect(screen.queryByText("orders")).toBeNull();
    expect(screen.queryByTestId("detail-schema-name")).toBeNull();
  });

  it("refreshes the resource once when entering detail after semantic understanding", async () => {
    const semanticResource: CatalogResource = {
      ...staleResource,
      expectedUpdateTime: 2,
      schema: [
        { ...staleResource.schema[0], description: "Order identifier", displayName: "订单编号" },
      ],
    };
    getCatalogResourceMock
      .mockResolvedValueOnce(staleResource)
      .mockResolvedValueOnce(semanticResource);

    const props = {
      indexView: "config" as const,
      onIndexViewChange: vi.fn(),
      onTabChange: vi.fn(),
      resourceId: staleResource.id,
      tab: "semantic-understanding" as const,
    };
    const { rerender } = render(<ResourceWorkspaceScene {...props} />);

    await screen.findByTestId("semantic-panel");
    rerender(<ResourceWorkspaceScene {...props} tab="detail" />);

    await waitFor(() => expect(getCatalogResourceMock).toHaveBeenCalledTimes(2));
    expect((await screen.findByTestId("detail-schema-name")).textContent).toBe("订单编号");
  });
});
