/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createInstance } from "i18next";
import { dataConnectEnUS } from "@/modules/data-connect/locales/en-US";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CatalogDeletionImpact } from "@/shared/catalog";
import type { DataConnectRecord } from "@/modules/data-connect/types/data-connect";

const deletionI18n = createInstance();
void deletionI18n.init({
  lng: "en-US",
  resources: { "en-US": { translation: dataConnectEnUS } },
  initAsync: false,
});

const previewCatalogDeletionMock = vi.hoisted(() => vi.fn());
const dangerOpenMock = vi.hoisted(() => vi.fn());
const warningMock = vi.hoisted(() => vi.fn());
const currentPermissions = vi.hoisted(() => ({ value: ["catalog:create"] }));

beforeEach(() => {
  currentPermissions.value = ["catalog:create"];
  vi.stubGlobal("matchMedia", (media: string) => ({
    media,
    matches: false,
    addListener: vi.fn(),
    removeListener: vi.fn(),
  }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

vi.mock("@/shared/catalog", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/catalog")>()),
  previewCatalogDeletion: previewCatalogDeletionMock,
}));

const listDataConnectConnectorTypesMock = vi.hoisted(() => vi.fn());
const listDataConnectRecordsMock = vi.hoisted(() => vi.fn());

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      key.startsWith("dataConnect.dangerDelete.") ? deletionI18n.t(key, values ?? {}) : key,
  }),
}));

vi.mock("antd", async (importOriginal) => {
  const actual = await importOriginal<typeof import("antd")>();
  return {
    ...actual,
    Dropdown: ({
      children,
      menu,
    }: {
      children: ReactNode;
      menu: {
        items?: Array<{ key?: string | number; label?: ReactNode } | null>;
        onClick?: (info: { domEvent: { stopPropagation: () => void }; key: string }) => void;
      };
    }) => (
      <div>
        {children}
        {menu.items?.map((item) =>
          item ? (
            <button
              key={item.key}
              onClick={() =>
                menu.onClick?.({
                  domEvent: { stopPropagation: vi.fn() },
                  key: String(item.key),
                })
              }
              type="button"
            >
              {item.label}
            </button>
          ) : null,
        )}
      </div>
    ),
  };
});

vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({
    runtimeConfig: { currentUser: { permissions: currentPermissions.value } },
    message: { error: vi.fn(), success: vi.fn() },
    modal: { confirm: vi.fn(), warning: warningMock },
  }),
}));

vi.mock("@/framework/safety/DangerDeleteModal", () => ({
  DeleteImpactAlert: ({ detail, warning }: { detail: ReactNode; warning?: ReactNode }) => (
    <div>
      {detail}
      {warning}
    </div>
  ),
  useDangerDelete: () => ({ node: null, open: dangerOpenMock }),
}));

vi.mock("@/framework/ui/common/AppTable", () => ({
  AppTable: ({
    columns,
    dataSource,
  }: {
    columns: Array<{
      key?: string;
      render?: (value: unknown, record: DataConnectRecord) => ReactNode;
    }>;
    dataSource: DataConnectRecord[];
  }) => {
    const actionColumn = columns.find((column) => column.key === "actions");
    return (
      <div>
        {dataSource.map((record) => (
          <section data-testid={`record-${record.id}`} key={record.id}>
            {actionColumn?.render?.(undefined, record)}
          </section>
        ))}
      </div>
    );
  },
}));

vi.mock("@/framework/ui/common/TableSurface", () => ({
  TableSurface: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/modules/data-connect/components/DataConnectDetailDrawer", () => ({
  DataConnectDetailDrawer: () => null,
}));

vi.mock("@/modules/data-connect/services/data-connect.service", () => ({
  deleteDataConnectRecord: vi.fn(),
  listDataConnectConnectorTypes: listDataConnectConnectorTypesMock,
  listDataConnectRecords: listDataConnectRecordsMock,
  setDataConnectRecordEnabled: vi.fn(),
  testDataConnectRecord: vi.fn(),
}));

import { formatCatalogTime } from "../utils/format-catalog-time";
import { DataConnectListScene } from "./DataConnectListScene";

function record(id: string, operations: string[]): DataConnectRecord {
  return {
    category: "table",
    connectorConfig: {},
    connectorType: "postgresql",
    createTime: null,
    creatorName: "test",
    description: "",
    enabled: true,
    expectedUpdateTime: 1,
    healthCheckResult: "",
    healthStatus: "healthy",
    id,
    builtin: false,
    lastCheckTime: null,
    metadata: {},
    mode: "direct",
    name: id,
    operations,
    status: "enabled",
    tags: [],
    type: "physical",
    updateTime: null,
    updaterName: "test",
  };
}

describe("DataConnectListScene object permissions", () => {
  const onEdit = vi.fn();
  const onOpenDiscovers = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    listDataConnectConnectorTypesMock.mockResolvedValue([
      { type: "postgresql", available: true, enabled: true, supportDiscover: true },
    ]);
    listDataConnectRecordsMock.mockResolvedValue({
      items: [
        record("catalog-view-only", ["view_detail"]),
        record("catalog-summary-only", ["view_summary"]),
        record("catalog-manager", ["delete", "modify", "task_manage", "view_detail"]),
      ],
      total: 2,
    });
  });

  it("isolates discover and mutation actions to each catalog's effective operations", async () => {
    render(
      <MemoryRouter>
        <DataConnectListScene onEdit={onEdit} onOpenDiscovers={onOpenDiscovers} />
      </MemoryRouter>,
    );

    const viewOnlyRow = await screen.findByTestId("record-catalog-view-only");
    const summaryOnlyRow = await screen.findByTestId("record-catalog-summary-only");
    const managerRow = await screen.findByTestId("record-catalog-manager");

    expect(within(viewOnlyRow).getByRole("button", { name: "common.detail" })).toBeTruthy();
    expect(
      within(viewOnlyRow).queryByRole("button", {
        name: "dataConnect.discoverManage",
      }),
    ).toBeNull();
    expect(within(summaryOnlyRow).queryByRole("button", { name: "common.detail" })).toBeNull();
    expect(
      within(summaryOnlyRow).queryByRole("button", {
        name: "dataConnect.moreActions",
      }),
    ).toBeNull();
    for (const action of [
      "common.edit",
      "common.testConnection",
      "common.disabled",
      "common.delete",
    ]) {
      expect(within(viewOnlyRow).queryByRole("button", { name: action })).toBeNull();
    }

    fireEvent.click(
      within(managerRow).getByRole("button", {
        name: "dataConnect.discoverManage",
      }),
    );
    fireEvent.click(within(managerRow).getByRole("button", { name: "common.edit" }));

    await waitFor(() => {
      expect(onOpenDiscovers).toHaveBeenCalledWith("catalog-manager");
      expect(onEdit).toHaveBeenCalledWith("catalog-manager");
    });
  });

  it("switches layouts without refetching or resetting the filtered page", async () => {
    listDataConnectRecordsMock.mockImplementation(({ page }: { page: number }) =>
      Promise.resolve({
        items: [record(`catalog-page-${page}`, ["view_detail"])],
        total: 30,
      }),
    );
    render(
      <MemoryRouter>
        <DataConnectListScene defaultConnectorType="postgresql" />
      </MemoryRouter>,
    );

    const listOption = screen.getByRole("radio", { name: "dataConnect.view.list" });
    const cardsOption = screen.getByRole("radio", { name: "dataConnect.view.cards" });
    expect(listOption).toBeChecked();

    const search = screen.getByPlaceholderText("dataConnect.searchPlaceholder");
    fireEvent.change(search, { target: { value: "orders" } });
    await waitFor(() =>
      expect(listDataConnectRecordsMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ connectorType: "postgresql", keyword: "orders", page: 1 }),
        { skipErrorToast: true },
      ),
    );
    fireEvent.click(screen.getByTitle("2"));
    expect(await screen.findByTestId("record-catalog-page-2")).toBeInTheDocument();
    listDataConnectRecordsMock.mockClear();

    fireEvent.click(cardsOption);

    const cards = screen.getByRole("list", { name: "dataConnect.title" });
    expect(cardsOption).toBeChecked();
    expect(within(cards).getByRole("button", { name: "catalog-page-2" })).toBeInTheDocument();
    expect(screen.queryByTestId("record-catalog-page-2")).not.toBeInTheDocument();

    fireEvent.click(listOption);

    expect(listOption).toBeChecked();
    expect(screen.queryByRole("list", { name: "dataConnect.title" })).not.toBeInTheDocument();
    expect(screen.getByTestId("record-catalog-page-2")).toBeInTheDocument();
    expect(search).toHaveValue("orders");
    expect(listDataConnectRecordsMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTitle("3"));
    expect(await screen.findByTestId("record-catalog-page-3")).toBeInTheDocument();
    expect(listDataConnectRecordsMock).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        connectorType: "postgresql",
        keyword: "orders",
        page: 3,
        pageSize: 10,
      }),
      { skipErrorToast: true },
    );
  });

  it("requests the selected sort from page one and shows that time in the card view", async () => {
    const createTime = Date.UTC(2026, 0, 10, 12);
    const updateTime = Date.UTC(2026, 4, 20, 9);
    listDataConnectRecordsMock.mockImplementation(({ page }: { page: number }) =>
      Promise.resolve({
        items: [{ ...record(`catalog-page-${page}`, ["view_detail"]), createTime, updateTime }],
        total: 30,
      }),
    );

    const { container } = render(
      <MemoryRouter>
        <DataConnectListScene />
      </MemoryRouter>,
    );
    await screen.findByTestId("record-catalog-page-1");
    expect(listDataConnectRecordsMock).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ direction: "asc", sort: "name" }),
      { skipErrorToast: true },
    );

    const cardsOption = screen.getByRole("radio", { name: "dataConnect.view.cards" });
    fireEvent.click(cardsOption);
    const cards = screen.getByRole("list", { name: "dataConnect.title" });
    expect(within(cards).getByText("dataConnect.updateTime")).toBeInTheDocument();
    expect(within(cards).getByText(formatCatalogTime(updateTime))).toBeInTheDocument();

    fireEvent.click(screen.getByTitle("2"));
    expect(
      await within(cards).findByRole("button", { name: "catalog-page-2" }),
    ).toBeInTheDocument();
    listDataConnectRecordsMock.mockClear();

    const sort = screen.getByRole("combobox", { name: "dataConnect.sort.label" });
    fireEvent.mouseDown(sort);
    fireEvent.click(await screen.findByRole("option", { name: "dataConnect.sort.createOldest" }));

    expect(
      await within(cards).findByRole("button", { name: "catalog-page-1" }),
    ).toBeInTheDocument();
    expect(listDataConnectRecordsMock).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ direction: "asc", page: 1, sort: "create_time" }),
      { skipErrorToast: true },
    );
    expect(within(cards).getByText("dataConnect.createTime")).toBeInTheDocument();
    expect(within(cards).getByText(formatCatalogTime(createTime))).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: "dataConnect.view.list" }));
    expect(screen.getByTestId("record-catalog-page-1")).toBeInTheDocument();
    expect(within(container).getByText("dataConnect.sort.createOldest")).toBeInTheDocument();
    expect(listDataConnectRecordsMock).toHaveBeenCalledTimes(1);
  });

  it("restores the chosen card view when the scene is opened again", async () => {
    const scene = (
      <MemoryRouter>
        <DataConnectListScene />
      </MemoryRouter>
    );
    const firstView = render(scene);
    await screen.findByTestId("record-catalog-view-only");
    fireEvent.click(screen.getByRole("radio", { name: "dataConnect.view.cards" }));
    firstView.unmount();

    render(scene);
    expect(screen.getByRole("radio", { name: "dataConnect.view.cards" })).toBeChecked();
    expect(await screen.findByRole("list", { name: "dataConnect.title" })).toBeInTheDocument();
  });

  it("keeps details and actions gated by record permissions in the card view", async () => {
    const onOpenDetail = vi.fn();
    render(
      <MemoryRouter>
        <DataConnectListScene onEdit={onEdit} onOpenDetail={onOpenDetail} />
      </MemoryRouter>,
    );
    await screen.findByTestId("record-catalog-summary-only");
    fireEvent.click(screen.getByRole("radio", { name: "dataConnect.view.cards" }));

    const cards = screen.getByRole("list", { name: "dataConnect.title" });
    const [viewOnly, summaryOnly, manager] = within(cards).getAllByRole("listitem");
    expect(within(summaryOnly).getByText("catalog-summary-only")).toBeInTheDocument();
    expect(within(summaryOnly).queryByRole("button")).not.toBeInTheDocument();
    expect(within(viewOnly).queryByRole("button", { name: "common.edit" })).not.toBeInTheDocument();
    fireEvent.click(within(viewOnly).getByRole("button", { name: "catalog-view-only" }));
    expect(onOpenDetail).toHaveBeenCalledExactlyOnceWith("catalog-view-only");
    fireEvent.click(within(manager).getByRole("button", { name: "common.edit" }));
    expect(onEdit).toHaveBeenCalledExactlyOnceWith("catalog-manager");
  });

  it.each([
    ["task_manage", false, true, true, false],
    ["*", false, true, true, false],
    ["task_manage", undefined, true, true, false],
    ["task_manage", true, false, true, false],
    ["task_manage", true, true, false, false],
    ["task_manage", true, true, true, true],
  ])(
    "uses connector capability and availability for API discovery (%s, %s, %s, %s)",
    async (operation, supportDiscover, available, enabled, showDiscover) => {
      listDataConnectConnectorTypesMock.mockResolvedValue([
        { type: "http", supportDiscover, available, enabled },
        { type: "postgresql", available: true, enabled: true, supportDiscover: true },
      ]);
      listDataConnectRecordsMock.mockResolvedValue({
        items: [
          {
            ...record("api-catalog", ["view_detail", "modify", operation]),
            category: "api",
            connectorType: "http",
          },
          record("database-catalog", ["view_detail", operation]),
        ],
        total: 2,
      });
      render(
        <MemoryRouter>
          <DataConnectListScene onEdit={onEdit} onOpenDiscovers={onOpenDiscovers} />
        </MemoryRouter>,
      );
      const api = await screen.findByTestId("record-api-catalog");
      const database = await screen.findByTestId("record-database-catalog");
      const databaseDiscover = await within(database).findByRole("button", {
        name: "dataConnect.discoverManage",
      });
      expect(
        Boolean(within(api).queryByRole("button", { name: "dataConnect.discoverManage" })),
      ).toBe(showDiscover);
      expect(within(api).getByRole("button", { name: "common.detail" })).toBeVisible();
      expect(within(api).getByRole("button", { name: "common.edit" })).toBeVisible();
      expect(within(api).getByRole("button", { name: "common.testConnection" })).toBeVisible();
      fireEvent.click(databaseDiscover);
      expect(onOpenDiscovers).toHaveBeenCalledExactlyOnceWith("database-catalog");
    },
  );

  it("denies write menus on actual catalog responses selected for the mock viewer", async () => {
    vi.stubEnv("DEV", true);
    vi.stubEnv("VITE_USE_MOCK", "true");
    vi.stubEnv("VITE_MOCK_USER", "viewer");
    vi.resetModules();
    const { listCatalogs } = await import("@/shared/catalog/catalog.service");
    const { getDevRuntimeUser } = await import("@/framework/runtime/dev-profile");
    currentPermissions.value = getDevRuntimeUser().permissions;
    const result = await listCatalogs({ keyword: "", page: 1, pageSize: 50, type: "physical" });
    listDataConnectRecordsMock.mockResolvedValue(result);

    render(
      <MemoryRouter>
        <DataConnectListScene onEdit={onEdit} onOpenDiscovers={onOpenDiscovers} />
      </MemoryRouter>,
    );

    const row = await screen.findByTestId("record-cat-001");
    const summaryOnlyRow = await screen.findByTestId("record-cat-009");
    expect(within(row).getByRole("button", { name: "common.detail" })).toBeInTheDocument();
    for (const action of [
      "dataConnect.discoverManage",
      "common.edit",
      "common.testConnection",
      "common.disable",
      "common.delete",
    ]) {
      expect(within(row).queryByRole("button", { name: action })).toBeNull();
    }
    expect(within(summaryOnlyRow).queryByRole("button", { name: "common.detail" })).toBeNull();
    expect(screen.queryByRole("button", { name: "common.create" })).toBeNull();
    expect(onEdit).not.toHaveBeenCalled();
    expect(onOpenDiscovers).not.toHaveBeenCalled();
  });

  it.each(["viewer", "admin"] as const)(
    "gates creation on an empty result for the mock %s",
    async (role) => {
      vi.stubEnv("DEV", true);
      vi.stubEnv("VITE_USE_MOCK", "true");
      vi.stubEnv("VITE_MOCK_USER", role);
      const { getDevRuntimeUser } = await import("@/framework/runtime/dev-profile");
      currentPermissions.value = getDevRuntimeUser().permissions;
      listDataConnectRecordsMock.mockResolvedValue({ items: [], total: 0 });
      const onCreate = vi.fn();
      render(
        <MemoryRouter>
          <DataConnectListScene onCreate={onCreate} />
        </MemoryRouter>,
      );
      await screen.findByText("dataConnect.empty");
      const createButtons = screen.queryAllByRole("button", { name: "common.create" });
      if (role === "viewer") {
        expect(createButtons).toHaveLength(0);
      } else {
        expect(createButtons).toHaveLength(2);
        fireEvent.click(createButtons[0]);
        expect(onCreate).toHaveBeenCalledTimes(1);
      }
    },
  );

  it("shows a manual refresh hint without a retry button when connections fail to load", async () => {
    listDataConnectRecordsMock.mockRejectedValue(new Error("connections unavailable"));
    render(
      <MemoryRouter>
        <DataConnectListScene onEdit={onEdit} onOpenDiscovers={onOpenDiscovers} />
      </MemoryRouter>,
    );

    expect(await screen.findByText("connections unavailable")).toBeInTheDocument();
    expect(listDataConnectRecordsMock).toHaveBeenCalledWith(expect.anything(), {
      skipErrorToast: true,
    });
    expect(screen.queryByRole("button", { name: "common.retry" })).toBeNull();
    expect(screen.getByText("dataConnect.loadErrorRefreshHint")).toBeInTheDocument();
  });

  it("keeps connection records visible when connector types fail to load", async () => {
    listDataConnectConnectorTypesMock.mockRejectedValue(new Error("connector types unavailable"));
    render(
      <MemoryRouter>
        <DataConnectListScene onEdit={onEdit} onOpenDiscovers={onOpenDiscovers} />
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("record-catalog-view-only")).toBeInTheDocument();
    expect(screen.getByTestId("record-catalog-manager")).toBeInTheDocument();
    expect(screen.queryByText("connector types unavailable")).toBeNull();
    expect(screen.queryByText("dataConnect.loadErrorRefreshHint")).toBeNull();
  });

  it("shows connection records without waiting for connector types", async () => {
    listDataConnectConnectorTypesMock.mockImplementation(() => new Promise(() => {}));
    render(
      <MemoryRouter>
        <DataConnectListScene onEdit={onEdit} onOpenDiscovers={onOpenDiscovers} />
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("record-catalog-view-only")).toBeInTheDocument();
    expect(screen.getByTestId("record-catalog-manager")).toBeInTheDocument();
    expect(screen.queryByText("dataConnect.loadErrorRefreshHint")).toBeNull();
  });

  it("reloads connection records when refreshing with unchanged filters", async () => {
    render(
      <MemoryRouter>
        <DataConnectListScene onEdit={onEdit} onOpenDiscovers={onOpenDiscovers} />
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("record-catalog-view-only")).toBeInTheDocument();
    listDataConnectRecordsMock.mockResolvedValue({
      items: [record("catalog-refreshed", ["view_detail"])],
      total: 1,
    });
    fireEvent.click(screen.getByRole("button", { name: /common\.refresh$/ }));

    expect(await screen.findByTestId("record-catalog-refreshed")).toBeInTheDocument();
    expect(listDataConnectRecordsMock).toHaveBeenCalledTimes(2);
  });

  it("reloads the last valid connection page after the total shrinks", async () => {
    const first = record("first-page-connection", ["view_detail"]);
    const last = record("last-page-connection", ["view_detail"]);
    listDataConnectRecordsMock.mockImplementation(({ page }: { page: number }) =>
      Promise.resolve({ items: [page === 1 ? first : last], total: 11 }),
    );
    render(
      <MemoryRouter>
        <DataConnectListScene defaultConnectorType="postgresql" />
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByTitle("2"));
    await screen.findByTestId("record-last-page-connection");
    listDataConnectRecordsMock
      .mockResolvedValueOnce({ items: [], total: 10 })
      .mockResolvedValue({ items: [first], total: 10 });

    fireEvent.click(screen.getByRole("button", { name: /common\.refresh$/ }));

    expect(await screen.findByTestId("record-first-page-connection")).toBeVisible();
    expect(listDataConnectRecordsMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ connectorType: "postgresql", page: 1, pageSize: 10 }),
      { skipErrorToast: true },
    );
  });

  it("keeps the active search and connector filter when refreshing connections", async () => {
    render(
      <MemoryRouter>
        <DataConnectListScene
          defaultConnectorType="postgresql"
          onEdit={onEdit}
          onOpenDiscovers={onOpenDiscovers}
        />
      </MemoryRouter>,
    );

    const search = screen.getByPlaceholderText("dataConnect.searchPlaceholder");
    fireEvent.change(search, { target: { value: "orders" } });
    await waitFor(() =>
      expect(listDataConnectRecordsMock).toHaveBeenCalledWith(
        expect.objectContaining({ connectorType: "postgresql", keyword: "orders" }),
        { skipErrorToast: true },
      ),
    );
    const beforeRefresh = listDataConnectRecordsMock.mock.calls.length;

    fireEvent.click(screen.getByRole("button", { name: /common\.refresh$/ }));

    expect(search).toHaveValue("orders");
    await waitFor(() =>
      expect(listDataConnectRecordsMock).toHaveBeenCalledTimes(beforeRefresh + 1),
    );
    expect(listDataConnectRecordsMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        connectorType: "postgresql",
        keyword: "orders",
      }),
      { skipErrorToast: true },
    );
  });

  it("does not let an older search result replace the latest connection records", async () => {
    let resolveSlow: (value: { items: DataConnectRecord[]; total: number }) => void = () =>
      undefined;
    const slowResult = new Promise<{ items: DataConnectRecord[]; total: number }>((resolve) => {
      resolveSlow = resolve;
    });
    listDataConnectRecordsMock.mockImplementation(({ keyword }: { keyword: string }) => {
      if (keyword === "slow") return slowResult;
      if (keyword === "fast")
        return Promise.resolve({
          items: [record("catalog-fast", ["view_detail"])],
          total: 1,
        });
      return Promise.resolve({
        items: [record("catalog-initial", ["view_detail"])],
        total: 1,
      });
    });

    render(
      <MemoryRouter>
        <DataConnectListScene onEdit={onEdit} onOpenDiscovers={onOpenDiscovers} />
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("record-catalog-initial")).toBeInTheDocument();
    const search = screen.getByPlaceholderText("dataConnect.searchPlaceholder");
    fireEvent.change(search, { target: { value: "slow" } });
    await waitFor(() =>
      expect(listDataConnectRecordsMock).toHaveBeenCalledWith(
        expect.objectContaining({ keyword: "slow" }),
        { skipErrorToast: true },
      ),
    );
    fireEvent.change(search, { target: { value: "fast" } });
    expect(await screen.findByTestId("record-catalog-fast")).toBeInTheDocument();

    await act(async () => {
      resolveSlow({ items: [record("catalog-slow", ["view_detail"])], total: 1 });
      await slowResult;
    });
    expect(screen.getByTestId("record-catalog-fast")).toBeInTheDocument();
    expect(screen.queryByTestId("record-catalog-slow")).toBeNull();
  });

  it("does not show an older load error after a newer refresh succeeds", async () => {
    let rejectFirst: (error: Error) => void = () => undefined;
    const firstResult = new Promise<{ items: DataConnectRecord[]; total: number }>(
      (_resolve, reject) => {
        rejectFirst = reject;
      },
    );
    listDataConnectRecordsMock.mockImplementationOnce(() => firstResult);
    listDataConnectRecordsMock.mockResolvedValue({
      items: [record("catalog-current", ["view_detail"])],
      total: 1,
    });

    render(
      <MemoryRouter>
        <DataConnectListScene onEdit={onEdit} onOpenDiscovers={onOpenDiscovers} />
      </MemoryRouter>,
    );

    await waitFor(() => expect(listDataConnectRecordsMock).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: /common\.refresh$/ }));
    expect(await screen.findByTestId("record-catalog-current")).toBeInTheDocument();

    await act(async () => {
      rejectFirst(new Error("outdated request failed"));
      await firstResult.catch(() => undefined);
    });
    expect(screen.getByTestId("record-catalog-current")).toBeInTheDocument();
    expect(screen.queryByText("outdated request failed")).toBeNull();
  });
});

describe("DataConnectListScene deletion preflight", () => {
  function impact(): CatalogDeletionImpact {
    return {
      catalogId: "catalog-1",
      canDelete: true,
      blockers: [],
      resources: 0,
      protectedResources: 0,
      discoverSchedules: 0,
      buildSchedules: 0,
      catalogHealthCheckSchedules: 0,
      buildTasks: { willDelete: 0, blocking: 0 },
      discoverTasks: { willDelete: 0, blocking: 0 },
      semanticUnderstandingTasks: { willDelete: 0, blocking: 0 },
    };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    listDataConnectConnectorTypesMock.mockResolvedValue([]);
    listDataConnectRecordsMock.mockResolvedValue({
      items: [record("catalog-1", ["delete"])],
      total: 1,
    });
  });

  async function requestDeletion(report: CatalogDeletionImpact) {
    previewCatalogDeletionMock.mockResolvedValue(report);
    render(
      <MemoryRouter>
        <DataConnectListScene />
      </MemoryRouter>,
    );
    const row = await screen.findByTestId("record-catalog-1");
    fireEvent.click(within(row).getByRole("button", { name: "common.delete" }));
    await waitFor(() => expect(previewCatalogDeletionMock).toHaveBeenCalledWith("catalog-1"));
  }

  it.each(
    (["buildTasks", "discoverTasks", "semanticUnderstandingTasks"] as const).flatMap((taskType) =>
      [1, 3].map((count) => ({ taskType, count })),
    ),
  )(
    "requires name confirmation and formats $count $taskType record(s)",
    async ({ taskType, count }) => {
      const report = impact();
      report[taskType].willDelete = count;
      await requestDeletion(report);
      await waitFor(() => expect(dangerOpenMock).toHaveBeenCalled());
      const options = dangerOpenMock.mock.calls[0][0] as {
        requireTypeName: boolean;
        impact: ReactNode;
      };
      expect(options.requireTypeName).toBe(true);
      render(<>{options.impact}</>);
      expect(
        screen.getByText(
          `${taskType === "buildTasks" ? "Build" : taskType === "discoverTasks" ? "Discovery" : "Semantic"} tasks: delete ${count} task ${count === 1 ? "record" : "records"}, 0 blocking`,
        ),
      ).toBeTruthy();
      expect(screen.getByText(/all associated task records.*will be deleted/)).toBeTruthy();
      expect(warningMock).not.toHaveBeenCalled();
    },
  );

  it("includes build schedules in the cascade warning and name confirmation", async () => {
    const report = impact();
    report.buildSchedules = 2;
    await requestDeletion(report);
    await waitFor(() => expect(dangerOpenMock).toHaveBeenCalled());
    const options = dangerOpenMock.mock.calls[0][0] as {
      requireTypeName: boolean;
      impact: ReactNode;
    };
    expect(options.requireTypeName).toBe(true);
    render(<>{options.impact}</>);
    expect(screen.getByText("Schedules: 0 discovery, 0 health check, 2 build")).toBeInTheDocument();
  });

  it("omits a missing build schedule count without claiming the catalog is empty", async () => {
    const report = { ...impact(), buildSchedules: undefined };
    await requestDeletion(report);
    await waitFor(() => expect(dangerOpenMock).toHaveBeenCalled());
    const options = dangerOpenMock.mock.calls[0][0] as {
      requireTypeName: boolean;
      impact: ReactNode;
    };
    expect(options.requireTypeName).toBe(true);
    render(<>{options.impact}</>);
    expect(screen.getByText("Schedules: 0 discovery, 0 health check")).toBeInTheDocument();
    expect(screen.queryByText(/0 build/)).not.toBeInTheDocument();
    expect(screen.queryByText(/has no cascading objects/)).not.toBeInTheDocument();
  });

  it("uses the empty catalog confirmation when all counts are zero", async () => {
    await requestDeletion(impact());
    await waitFor(() => expect(dangerOpenMock).toHaveBeenCalled());
    expect(dangerOpenMock.mock.calls[0][0]).toMatchObject({ requireTypeName: false });
    const options = dangerOpenMock.mock.calls[0][0] as { impact: ReactNode };
    render(<>{options.impact}</>);
    expect(
      screen.getByText(
        'Connection "catalog-1" has no cascading objects. Deletion still cannot be undone.',
      ),
    ).toBeTruthy();
  });

  it("shows blockers without opening deletion confirmation", async () => {
    const report = impact();
    report.canDelete = false;
    report.blockers = ["discover_tasks_running"];
    report.discoverTasks = { willDelete: 4, blocking: 1 };
    await requestDeletion(report);
    await waitFor(() => expect(warningMock).toHaveBeenCalled());
    expect(dangerOpenMock).not.toHaveBeenCalled();
    const options = warningMock.mock.calls[0][0] as { content: ReactNode };
    render(<>{options.content}</>);
    expect(screen.getByText("Discovery tasks: delete 4 task records, 1 blocking")).toBeTruthy();
  });
});
