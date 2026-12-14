/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { listBuildTaskPageMock } = vi.hoisted(() => ({ listBuildTaskPageMock: vi.fn() }));

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({
    t: (key: string, values?: { field?: string; id?: string }) => {
      const value = values?.id ?? values?.field;
      return value ? `${key}: ${value}` : key;
    },
  }),
}));
vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({
    message: { error: vi.fn(), success: vi.fn() },
    modal: { confirm: vi.fn() },
    runtimeConfig: { currentUser: { permissions: ["catalog:task_manage"] } },
  }),
}));
vi.mock("@/framework/permission/PermissionGate", () => ({
  PermissionGate: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("@/modules/data-catalog/services/build-task.service", () => ({
  buildTaskStatusLabelKey: (status: string) => status,
  deleteBuildTask: vi.fn(),
  getBuildTask: vi.fn(),
  listBuildTaskPage: listBuildTaskPageMock,
}));
vi.mock("@/modules/data-catalog/services/mock-db", () => ({
  subscribeMockDb: () => () => {},
}));
vi.mock("@/modules/data-catalog/hooks/use-build-task-actions", () => ({
  useBuildTaskActions: () => ({ pauseOrResume: vi.fn(), remove: vi.fn(), retry: vi.fn() }),
}));

import { getBuildTask } from "@/modules/data-catalog/services/build-task.service";

import { IndexBuildListScene } from "./IndexBuildListScene";

function LocationProbe() {
  return <output data-testid="location">{useLocation().search}</output>;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

const runningTask = {
  createTime: 1,
  embeddingFields: [],
  embeddingModel: "",
  error: null,
  finishTime: null,
  fulltextAnalyzer: "",
  fulltextFields: [],
  id: "running-task",
  incrementalFields: [],
  lastProgressTime: null,
  mode: "batch",
  modelDimensions: 0,
  primaryKeyFields: [],
  resourceId: "resource-1",
  startTime: 1,
  status: "running",
  syncedCount: 0,
  totalCount: 1,
};

describe("IndexBuildListScene", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });
  beforeEach(() => {
    vi.clearAllMocks();
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      addEventListener: vi.fn(),
      addListener: vi.fn(),
      dispatchEvent: vi.fn(),
      matches: false,
      media: query,
      onchange: null,
      removeEventListener: vi.fn(),
    }));
  });

  it("keeps task status and progress ahead of schedule metadata", async () => {
    listBuildTaskPageMock.mockResolvedValue({ items: [runningTask], total: 1 });
    render(
      <MemoryRouter>
        <IndexBuildListScene />
      </MemoryRouter>,
    );
    await screen.findByText("running-task");
    const headers = screen.getAllByRole("columnheader").map((header) => header.textContent ?? "");
    const status = headers.findIndex((text) =>
      text.includes("dataCatalog.task.detailSections.status"),
    );
    const progress = headers.findIndex((text) => text.includes("dataCatalog.task.progress"));
    const source = headers.findIndex((text) =>
      text.includes("dataCatalog.buildSchedule.taskSource"),
    );
    expect(status).toBeGreaterThan(-1);
    expect(progress).toBeGreaterThan(-1);
    expect(source).toBeGreaterThan(-1);
    expect(status).toBeLessThan(source);
    expect(progress).toBeLessThan(source);
    expect(headers).not.toContain("dataCatalog.buildSchedule.scheduleId");
  });

  it("shows the linked schedule scope even when no tasks have been created", async () => {
    listBuildTaskPageMock.mockResolvedValue({ items: [], total: 0 });
    render(
      <MemoryRouter initialEntries={["/?tab=index-build&schedule_id=deleted-schedule"]}>
        <IndexBuildListScene />
      </MemoryRouter>,
    );
    expect(
      await screen.findByText("dataCatalog.buildSchedule.taskScope: deleted-schedule"),
    ).toBeVisible();
    await waitFor(() =>
      expect(listBuildTaskPageMock).toHaveBeenCalledWith(
        expect.objectContaining({ scheduleId: "deleted-schedule" }),
        expect.anything(),
      ),
    );
  });

  it("opens the task a link points at and forgets it when the detail closes", async () => {
    listBuildTaskPageMock.mockResolvedValue({ items: [], total: 0 });
    vi.mocked(getBuildTask).mockRejectedValue(new Error("task not found"));
    render(
      <MemoryRouter initialEntries={["/?tab=index-build&task_id=gone-task"]}>
        <IndexBuildListScene />
        <LocationProbe />
      </MemoryRouter>,
    );
    expect(await screen.findByText("task not found")).toBeVisible();
    expect(getBuildTask).toHaveBeenCalledWith("gone-task", { skipErrorToast: true });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() =>
      expect(screen.getByTestId("location")).toHaveTextContent(/^\?tab=index-build$/),
    );
    expect(screen.queryByText("task not found")).not.toBeInTheDocument();
  });

  it("leaves the index build list alone when the link names another tab", async () => {
    listBuildTaskPageMock.mockResolvedValue({ items: [], total: 0 });
    render(
      <MemoryRouter initialEntries={["/?tab=discover&task_id=discover-task"]}>
        <IndexBuildListScene />
      </MemoryRouter>,
    );
    await waitFor(() => expect(listBuildTaskPageMock).toHaveBeenCalled());
    expect(getBuildTask).not.toHaveBeenCalled();
  });

  it("displays and forwards a key-scoped task filter", async () => {
    listBuildTaskPageMock.mockResolvedValue({
      items: [{ ...runningTask, executeType: "keys", status: "pending" }],
      total: 1,
    });
    render(
      <MemoryRouter initialEntries={["/?execute_type=keys"]}>
        <IndexBuildListScene />
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole("cell", { name: "dataCatalog.build.executeKeys" }),
    ).toBeVisible();
    expect(listBuildTaskPageMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ executeType: "keys" }),
      expect.anything(),
    );
  });

  it("restores task origin filters from the URL and preserves a deleted schedule ID", async () => {
    listBuildTaskPageMock.mockResolvedValue({
      items: [
        {
          ...runningTask,
          id: "scheduled-task",
          status: "failed",
          triggerType: "scheduled",
          scheduleId: "deleted-schedule",
        },
        { ...runningTask, id: "manual-task", triggerType: "manual" },
      ],
      total: 2,
    });
    render(
      <MemoryRouter
        initialEntries={[
          "/?tab=build&trigger_type=scheduled&schedule_id=deleted-schedule&mode=batch&status=failed",
        ]}
      >
        <IndexBuildListScene />
      </MemoryRouter>,
    );

    await screen.findByText("scheduled-task");
    expect(listBuildTaskPageMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        scheduleId: "deleted-schedule",
        triggerType: "scheduled",
        mode: "batch",
        statuses: ["failed"],
      }),
      { skipErrorToast: true },
    );
    const scheduledRow = screen.getByRole("row", { name: /scheduled-task/ });
    expect(
      within(scheduledRow).getByText("dataCatalog.buildSchedule.scheduled"),
    ).toBeInTheDocument();
    expect(within(scheduledRow).queryByText("deleted-schedule")).not.toBeInTheDocument();
    expect(within(scheduledRow).getByText("dataCatalog.task.statuses.failed")).toBeInTheDocument();
    expect(
      within(screen.getByRole("row", { name: /manual-task/ })).getByText(
        "dataCatalog.buildSchedule.manual",
      ),
    ).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("combobox", { name: "dataCatalog.build.executeType" }));
    fireEvent.click(await screen.findByRole("option", { name: "dataCatalog.build.executeFull" }));
    await waitFor(() =>
      expect(listBuildTaskPageMock).toHaveBeenLastCalledWith(
        expect.objectContaining({
          executeType: "full",
          scheduleId: "deleted-schedule",
          triggerType: "scheduled",
          statuses: ["failed"],
        }),
        expect.anything(),
      ),
    );
  });

  it("filters source from the toolbar, resets pagination and keeps the linked plan scope", async () => {
    listBuildTaskPageMock.mockResolvedValue({ items: [runningTask], total: 25 });
    render(
      <MemoryRouter
        initialEntries={[
          "/?tab=build&trigger_type=scheduled&schedule_id=deleted-schedule&mode=batch&execute_type=full&status=running",
        ]}
      >
        <IndexBuildListScene />
        <LocationProbe />
      </MemoryRouter>,
    );
    await screen.findByText("running-task");
    const toolbarSource = screen.getByRole("combobox", {
      name: "dataCatalog.buildSchedule.taskSource",
    });
    expect(toolbarSource.closest(".ant-select")).toHaveTextContent(
      "dataCatalog.buildSchedule.scheduled",
    );
    expect(
      screen.queryByRole("textbox", { name: "dataCatalog.buildSchedule.scheduleId" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "dataCatalog.buildSchedule.clearScheduleFilter" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByTitle("2"));
    await waitFor(() =>
      expect(listBuildTaskPageMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 2 }),
        expect.anything(),
      ),
    );
    fireEvent.mouseDown(toolbarSource);
    fireEvent.click(
      await screen.findByRole("option", { name: "dataCatalog.buildSchedule.manual" }),
    );
    await waitFor(() =>
      expect(listBuildTaskPageMock).toHaveBeenLastCalledWith(
        expect.objectContaining({
          page: 1,
          scheduleId: "deleted-schedule",
          triggerType: "manual",
          mode: "batch",
          executeType: "full",
          statuses: ["running"],
        }),
        expect.anything(),
      ),
    );
    const params = new URLSearchParams(screen.getByTestId("location").textContent ?? "");
    expect(params.get("schedule_id")).toBe("deleted-schedule");
    expect(params.get("trigger_type")).toBe("manual");
    expect(params.get("tab")).toBe("build");
    expect(toolbarSource.closest(".ant-select")).toHaveTextContent(
      "dataCatalog.buildSchedule.manual",
    );
  });

  it("updates server filters and sorting from the toolbar while keeping the plan scope", async () => {
    listBuildTaskPageMock.mockResolvedValue({ items: [runningTask], total: 25 });
    render(
      <MemoryRouter initialEntries={["/?schedule_id=deleted-schedule"]}>
        <IndexBuildListScene />
      </MemoryRouter>,
    );
    await screen.findByText("running-task");

    const table = screen.getByRole("table");
    expect(within(table).queryAllByRole("button", { name: "filter" })).toHaveLength(0);
    const createdAt = within(table).getByRole("columnheader", { name: "dataConnect.createTime" });
    expect(createdAt).not.toHaveAttribute("tabindex");
    expect(createdAt).toHaveAttribute("aria-sort", "descending");

    const source = screen.getByRole("combobox", { name: "dataCatalog.buildSchedule.taskSource" });
    fireEvent.mouseDown(source);
    fireEvent.click(
      await screen.findByRole("option", { name: "dataCatalog.buildSchedule.scheduled" }),
    );
    await waitFor(() =>
      expect(listBuildTaskPageMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ scheduleId: "deleted-schedule", triggerType: "scheduled" }),
        expect.anything(),
      ),
    );

    fireEvent.click(screen.getByTitle("2"));
    await waitFor(() =>
      expect(listBuildTaskPageMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 2 }),
        expect.anything(),
      ),
    );
    fireEvent.mouseDown(
      screen.getByRole("combobox", { name: "dataCatalog.taskManagement.sort.label" }),
    );
    fireEvent.click(
      await screen.findByRole("option", {
        name: "dataCatalog.taskManagement.sort.asc: dataCatalog.task.fields.lastProgressTime",
      }),
    );
    await waitFor(() =>
      expect(listBuildTaskPageMock).toHaveBeenLastCalledWith(
        expect.objectContaining({
          direction: "asc",
          page: 1,
          scheduleId: "deleted-schedule",
          sort: "last_progress_time",
          triggerType: "scheduled",
        }),
        expect.anything(),
      ),
    );
  });

  it("selects and clears the source toolbar filter without changing the linked plan", async () => {
    listBuildTaskPageMock.mockResolvedValue({ items: [], total: 0 });
    render(
      <MemoryRouter initialEntries={["/?schedule_id=deleted-schedule"]}>
        <IndexBuildListScene />
        <LocationProbe />
      </MemoryRouter>,
    );
    await screen.findByText("dataCatalog.task.empty");
    const source = screen.getByRole("combobox", { name: "dataCatalog.buildSchedule.taskSource" });
    fireEvent.mouseDown(source);
    fireEvent.click(
      await screen.findByRole("option", { name: "dataCatalog.buildSchedule.scheduled" }),
    );
    await waitFor(() =>
      expect(listBuildTaskPageMock).toHaveBeenLastCalledWith(
        expect.objectContaining({
          triggerType: "scheduled",
          scheduleId: "deleted-schedule",
          page: 1,
        }),
        expect.anything(),
      ),
    );
    fireEvent.mouseDown(source);
    fireEvent.click(await screen.findByRole("option", { name: "common.all" }));
    await waitFor(() =>
      expect(listBuildTaskPageMock).toHaveBeenLastCalledWith(
        expect.objectContaining({
          triggerType: undefined,
          scheduleId: "deleted-schedule",
          page: 1,
        }),
        expect.anything(),
      ),
    );
    const params = new URLSearchParams(screen.getByTestId("location").textContent ?? "");
    expect(params.has("trigger_type")).toBe(false);
    expect(params.get("schedule_id")).toBe("deleted-schedule");
  });

  it("reloads the last valid build task page and preserves the schedule scope", async () => {
    const lastTask = { ...runningTask, id: "last-page-task" };
    listBuildTaskPageMock.mockImplementation(({ page }: { page: number }) =>
      Promise.resolve({ items: [page === 1 ? runningTask : lastTask], total: 11 }),
    );
    render(
      <MemoryRouter initialEntries={["/?schedule_id=review-schedule"]}>
        <IndexBuildListScene />
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByTitle("2"));
    await screen.findByText(lastTask.id);
    listBuildTaskPageMock
      .mockResolvedValueOnce({ items: [], total: 10 })
      .mockResolvedValue({ items: [runningTask], total: 10 });

    fireEvent.click(screen.getByRole("button", { name: /common\.refresh/ }));

    expect(await screen.findByText(runningTask.id)).toBeVisible();
    expect(listBuildTaskPageMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 1, pageSize: 10, scheduleId: "review-schedule" }),
      { skipErrorToast: true },
    );
  });

  it("ignores an older failed request after a successful refresh", async () => {
    const older = deferred<{ items: []; total: number }>();
    listBuildTaskPageMock
      .mockReturnValueOnce(older.promise)
      .mockResolvedValueOnce({ items: [], total: 0 });
    render(
      <MemoryRouter>
        <IndexBuildListScene />
      </MemoryRouter>,
    );

    await waitFor(() => expect(listBuildTaskPageMock).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: /common\.refresh/ }));
    await waitFor(() => expect(listBuildTaskPageMock).toHaveBeenCalledTimes(2));
    expect(listBuildTaskPageMock).toHaveBeenLastCalledWith(expect.any(Object), {
      skipErrorToast: true,
    });
    await act(async () => {
      older.reject(new Error("outdated failure"));
      await older.promise.catch(() => {});
    });

    await waitFor(() => expect(screen.queryByText("outdated failure")).toBeNull());
    expect(screen.getByText("dataCatalog.task.empty")).toBeInTheDocument();
  });

  it("does not schedule automatic refresh for a running task", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "false");
    const setIntervalSpy = vi.spyOn(window, "setInterval");
    const { IndexBuildListScene: LiveScene } = await import("./IndexBuildListScene");
    listBuildTaskPageMock.mockResolvedValue({ items: [runningTask], total: 1 });
    render(
      <MemoryRouter>
        <LiveScene />
      </MemoryRouter>,
    );

    expect(await screen.findByText("running-task")).toBeInTheDocument();
    expect(setIntervalSpy).not.toHaveBeenCalledWith(expect.any(Function), 10_000);
    expect(listBuildTaskPageMock).toHaveBeenCalledTimes(1);
  });
});
