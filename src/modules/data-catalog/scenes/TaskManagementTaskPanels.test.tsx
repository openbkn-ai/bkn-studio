/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  modalConfirmMock,
  listCatalogsMock,
  listDataConnectDiscoverSchedulesMock,
  listDataConnectDiscoverTasksMock,
  listSemanticUnderstandingTasksMock,
  getSemanticTaskMock,
  applySemanticTaskMock,
  getCatalogMock,
  getResourceMock,
  getDiscoverTaskMock,
} = vi.hoisted(() => ({
  modalConfirmMock: vi.fn(),
  listCatalogsMock: vi.fn(),
  listDataConnectDiscoverSchedulesMock: vi.fn(),
  listDataConnectDiscoverTasksMock: vi.fn(),
  listSemanticUnderstandingTasksMock: vi.fn(),
  getSemanticTaskMock: vi.fn(),
  applySemanticTaskMock: vi.fn(),
  getCatalogMock: vi.fn(),
  getResourceMock: vi.fn(),
  getDiscoverTaskMock: vi.fn(),
}));

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({
    message: { error: vi.fn(), success: vi.fn() },
    modal: { confirm: modalConfirmMock },
    runtimeConfig: {
      currentUser: { permissions: ["catalog:task_manage", "catalog:view_detail"] },
    },
  }),
}));

vi.mock("@/framework/permission/PermissionGate", () => ({
  PermissionGate: ({ children }: { children: React.ReactNode }) => children,
}));

vi.mock("@/modules/data-connect/services/discover.service", () => ({
  deleteDataConnectDiscoverTask: vi.fn(),
  getDataConnectDiscoverTask: getDiscoverTaskMock,
  listDataConnectDiscoverSchedules: listDataConnectDiscoverSchedulesMock,
  listDataConnectDiscoverTasks: listDataConnectDiscoverTasksMock,
}));

vi.mock("@/modules/data-catalog/services/semantic-understanding-task.service", () => ({
  deleteSemanticUnderstandingTask: vi.fn(),
  listSemanticUnderstandingTasks: listSemanticUnderstandingTasksMock,
  getSemanticUnderstandingTask: getSemanticTaskMock,
  applySemanticUnderstandingTask: applySemanticTaskMock,
}));

vi.mock("@/shared/catalog", async (original) => ({
  ...(await original<typeof import("@/shared/catalog")>()),
  listCatalogs: listCatalogsMock,
  getCatalog: getCatalogMock,
}));
vi.mock("@/modules/data-catalog/services/resource.service", async (original) => ({
  ...(await original<typeof import("@/modules/data-catalog/services/resource.service")>()),
  getCatalogResource: getResourceMock,
}));

import { deleteDataConnectDiscoverTask } from "@/modules/data-connect/services/discover.service";
import { deleteSemanticUnderstandingTask } from "@/modules/data-catalog/services/semantic-understanding-task.service";

import {
  DiscoverTaskListPanel,
  SemanticUnderstandingTaskListPanel,
} from "./TaskManagementTaskPanels";

function LocationProbe() {
  return <output data-testid="location">{useLocation().search}</output>;
}

function runningTask(kind: "discover" | "semantic") {
  return kind === "discover"
    ? {
        catalogId: "catalog-1",
        createTime: 1,
        creatorName: "User",
        id: "running-task",
        progress: 10,
        queuePriority: 20,
        status: "running",
        strategy: "full",
        triggerType: "manual",
      }
    : {
        agentId: "agent-1",
        applied: false,
        applyMode: "dry_run",
        catalogId: "catalog-1",
        confidence: 0,
        confidenceThreshold: 0.8,
        createTime: 1,
        creator: { id: "user-1", type: "user" },
        id: "running-task",
        scope: "catalog",
        status: "running",
      };
}

describe("TaskManagementTaskPanels", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });
  beforeEach(() => {
    vi.clearAllMocks();
    listCatalogsMock.mockResolvedValue({ items: [], total: 0 });
    listDataConnectDiscoverSchedulesMock.mockResolvedValue({ items: [], total: 0 });
    listDataConnectDiscoverTasksMock.mockResolvedValue({ items: [], total: 0 });
    listSemanticUnderstandingTasksMock.mockResolvedValue({ items: [], total: 0 });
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

  it.each(["discover", "semantic"] as const)(
    "confirms the selected %s task type without deleting before confirmation",
    async (kind) => {
      const listMock =
        kind === "discover" ? listDataConnectDiscoverTasksMock : listSemanticUnderstandingTasksMock;
      listMock.mockResolvedValue({
        items: [
          { ...runningTask(kind), id: "finished-task", status: "completed" },
          runningTask(kind),
        ],
        total: 2,
      });
      const Panel =
        kind === "discover" ? DiscoverTaskListPanel : SemanticUnderstandingTaskListPanel;
      render(
        <MemoryRouter>
          <Panel />
        </MemoryRouter>,
      );
      await screen.findByText("finished-task");
      const row = screen.getByText("finished-task").closest("tr")!;
      fireEvent.click(row.querySelector("input[type=checkbox]")!);
      expect(
        screen.getByText("running-task").closest("tr")!.querySelector("input[type=checkbox]"),
      ).toBeDisabled();
      fireEvent.click(screen.getByRole("button", { name: /dataCatalog.task.batchDelete \(1\)/ }));
      expect(modalConfirmMock).toHaveBeenCalledWith(
        expect.objectContaining({
          title: `dataCatalog.task.batchDelete${kind === "discover" ? "Discovery" : "Semantic"}ConfirmTitle`,
          content: "dataCatalog.task.deleteConfirmContent",
        }),
      );
      expect(deleteDataConnectDiscoverTask).not.toHaveBeenCalled();
      expect(deleteSemanticUnderstandingTask).not.toHaveBeenCalled();
      const confirmation = modalConfirmMock.mock.calls[0][0] as { onOk: () => Promise<void> };
      await act(async () => {
        await confirmation.onOk();
      });
      expect(
        kind === "discover" ? deleteDataConnectDiscoverTask : deleteSemanticUnderstandingTask,
      ).toHaveBeenCalledExactlyOnceWith("finished-task");
    },
  );

  it.each([
    ["discover", "discover", DiscoverTaskListPanel, getDiscoverTaskMock],
    ["semantic", "semantic-understanding", SemanticUnderstandingTaskListPanel, getSemanticTaskMock],
  ])(
    "opens the %s task a link points at and forgets it when the detail closes",
    async (_kind, tab, Panel, getTask) => {
      getTask.mockRejectedValue(new Error("task not found"));
      render(
        <MemoryRouter initialEntries={[`/?tab=${tab}&task_id=gone-task`]}>
          <Panel />
          <LocationProbe />
        </MemoryRouter>,
      );
      expect(await screen.findByText("task not found")).toBeVisible();
      expect(getTask).toHaveBeenCalledWith("gone-task", { skipErrorToast: true });
      fireEvent.click(screen.getByRole("button", { name: "Close" }));
      await waitFor(() => expect(screen.getByTestId("location").textContent).toBe(`?tab=${tab}`));
    },
  );

  it.each([
    ["discover", DiscoverTaskListPanel, listDataConnectDiscoverTasksMock, getDiscoverTaskMock],
    [
      "semantic",
      SemanticUnderstandingTaskListPanel,
      listSemanticUnderstandingTasksMock,
      getSemanticTaskMock,
    ],
  ])(
    "leaves the %s panel alone when the link names another tab",
    async (_kind, Panel, listTasks, getTask) => {
      render(
        <MemoryRouter initialEntries={["/?tab=index-build&task_id=build-task"]}>
          <Panel />
        </MemoryRouter>,
      );
      await waitFor(() => expect(listTasks).toHaveBeenCalled());
      expect(getTask).not.toHaveBeenCalled();
      expect(document.querySelector(".ant-drawer")).toBeNull();
    },
  );

  it("shows the discover-task empty-state title only once", async () => {
    render(
      <MemoryRouter>
        <DiscoverTaskListPanel />
      </MemoryRouter>,
    );

    await waitFor(() => expect(listDataConnectDiscoverTasksMock).toHaveBeenCalled());
    expect(screen.getAllByText("dataCatalog.taskManagement.discover.empty")).toHaveLength(1);
  });

  it("shows the semantic-task empty-state title only once", async () => {
    render(
      <MemoryRouter>
        <SemanticUnderstandingTaskListPanel />
      </MemoryRouter>,
    );

    await waitFor(() => expect(listSemanticUnderstandingTasksMock).toHaveBeenCalled());
    expect(screen.getAllByText("dataCatalog.taskManagement.semantic.empty")).toHaveLength(1);
  });

  it("refreshes application state when a pending apply succeeds after closing the drawer", async () => {
    const task = {
      ...runningTask("semantic"),
      scope: "resource",
      resourceId: "resource-1",
      id: "saved-task",
      status: "completed",
      confidence: 0.9,
      resultJson: "{}",
    };
    const applied = { ...task, applied: true };
    let complete!: (value: typeof applied) => void;
    listSemanticUnderstandingTasksMock.mockResolvedValue({ items: [task], total: 1 });
    getSemanticTaskMock.mockResolvedValue(task);
    getCatalogMock.mockResolvedValue({ operations: ["task_manage", "resource_manage"] });
    getResourceMock.mockResolvedValue({ operations: ["modify"] });
    applySemanticTaskMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    render(
      <MemoryRouter>
        <SemanticUnderstandingTaskListPanel />
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "saved-task" }));
    fireEvent.click(
      await screen.findByRole("button", {
        name: "dataCatalog.taskManagement.semantic.applyResult",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    listSemanticUnderstandingTasksMock.mockResolvedValue({ items: [applied], total: 1 });
    await act(async () => {
      complete(applied);
      await Promise.resolve();
    });
    await waitFor(() =>
      expect(screen.getByText("saved-task").closest("tr")).toHaveTextContent(
        "dataCatalog.taskManagement.applied.applied",
      ),
    );
    expect(listSemanticUnderstandingTasksMock).toHaveBeenCalledTimes(2);
  });

  it.each(["discover", "semantic"] as const)(
    "reloads the last valid %s task page after deleting its only task",
    async (kind) => {
      const discover = kind === "discover";
      const listMock = discover
        ? listDataConnectDiscoverTasksMock
        : listSemanticUnderstandingTasksMock;
      const remove = discover ? deleteDataConnectDiscoverTask : deleteSemanticUnderstandingTask;
      const Panel = discover ? DiscoverTaskListPanel : SemanticUnderstandingTaskListPanel;
      const first = runningTask(kind);
      const last = { ...first, id: "last-page-task", status: "completed" };
      const usesFirstPage = (page: number, options?: { offset: number }) =>
        discover ? page === 1 : options?.offset === 0;
      listMock.mockImplementation((query: { page: number }, options?: { offset: number }) =>
        Promise.resolve({ items: [usesFirstPage(query.page, options) ? first : last], total: 11 }),
      );
      render(
        <MemoryRouter>
          <Panel />
        </MemoryRouter>,
      );
      fireEvent.click(await screen.findByTitle("2"));
      const row = (await screen.findByText(last.id)).closest("tr")!;
      fireEvent.click(row.querySelector("input[type=checkbox]")!);
      fireEvent.click(screen.getByRole("button", { name: /dataCatalog.task.batchDelete \(1\)/ }));
      const confirmation = modalConfirmMock.mock.calls.at(-1)?.[0] as {
        onOk: () => Promise<void>;
      };
      listMock
        .mockResolvedValueOnce({ items: [], total: 10 })
        .mockResolvedValue({ items: [first], total: 10 });
      await act(async () => {
        await confirmation.onOk();
      });

      expect(remove).toHaveBeenCalledWith(last.id);
      expect(await screen.findByText(first.id)).toBeVisible();
      const lastQuery = listMock.mock.calls.at(-1);
      if (discover) expect(lastQuery?.[0]).toMatchObject({ page: 1, pageSize: 10 });
      else expect(lastQuery?.[1]).toMatchObject({ offset: 0, limit: 10 });
    },
  );

  it.each([
    ["discover", DiscoverTaskListPanel, listDataConnectDiscoverTasksMock],
    ["semantic", SemanticUnderstandingTaskListPanel, listSemanticUnderstandingTasksMock],
  ])(
    "shows a manual refresh hint without a retry button for %s task errors",
    async (_, Panel, listMock) => {
      listMock.mockRejectedValue(new Error("tasks unavailable"));
      render(
        <MemoryRouter>
          <Panel />
        </MemoryRouter>,
      );

      expect(await screen.findByText("tasks unavailable")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "common.retry" })).toBeNull();
      expect(screen.getByText("dataCatalog.loadErrorRefreshHint")).toBeInTheDocument();
    },
  );

  it.each([
    ["discover", DiscoverTaskListPanel, listDataConnectDiscoverTasksMock],
    ["semantic", SemanticUnderstandingTaskListPanel, listSemanticUnderstandingTasksMock],
  ])("ignores an outdated %s task failure after refresh", async (_, Panel, listMock) => {
    let rejectOlder!: (reason: Error) => void;
    const older = new Promise((_, reject) => {
      rejectOlder = reject;
    });
    listMock.mockReturnValueOnce(older).mockResolvedValueOnce({ items: [], total: 0 });
    render(
      <MemoryRouter>
        <Panel />
      </MemoryRouter>,
    );

    await waitFor(() => expect(listMock).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: /common\.refresh/ }));
    await waitFor(() => expect(listMock).toHaveBeenCalledTimes(2));
    await act(async () => {
      rejectOlder(new Error("outdated failure"));
      await older.catch(() => {});
    });

    await waitFor(() => expect(screen.queryByText("outdated failure")).toBeNull());
  });

  it.each(["discover", "semantic"] as const)(
    "does not schedule automatic refresh for a running %s task",
    async (kind) => {
      vi.resetModules();
      vi.stubEnv("VITE_USE_MOCK", "false");
      const setIntervalSpy = vi.spyOn(window, "setInterval");
      const {
        DiscoverTaskListPanel: LiveDiscover,
        SemanticUnderstandingTaskListPanel: LiveSemantic,
      } = await import("./TaskManagementTaskPanels");
      const listMock =
        kind === "discover" ? listDataConnectDiscoverTasksMock : listSemanticUnderstandingTasksMock;
      listMock.mockResolvedValue({ items: [runningTask(kind)], total: 1 });
      const Panel = kind === "discover" ? LiveDiscover : LiveSemantic;
      render(
        <MemoryRouter>
          <Panel />
        </MemoryRouter>,
      );

      expect(await screen.findByText("running-task")).toBeInTheDocument();
      expect(setIntervalSpy).not.toHaveBeenCalledWith(expect.any(Function), 10_000);
      expect(listMock).toHaveBeenCalledTimes(1);
    },
  );
});
