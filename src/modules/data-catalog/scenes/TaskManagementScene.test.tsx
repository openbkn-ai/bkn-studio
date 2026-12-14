/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock("antd", () => ({
  Tabs: ({
    activeKey,
    items,
    onChange,
  }: {
    activeKey: string;
    items: Array<{ children: ReactNode; key: string; label: ReactNode }>;
    onChange: (key: string) => void;
  }) => (
    <div>
      <output data-testid="active-tab">{activeKey}</output>
      {items.map((item) => (
        <button key={item.key} onClick={() => onChange(item.key)} type="button">
          {item.label}
        </button>
      ))}
      {items.find((item) => item.key === activeKey)?.children}
    </div>
  ),
}));

vi.mock("@/modules/data-catalog/scenes/IndexBuildListScene", () => ({
  IndexBuildListScene: () => <div>index build panel</div>,
}));

vi.mock("@/modules/data-catalog/components/BuildSchedulePanel", () => ({
  BuildSchedulePanel: () => <div>build schedule panel</div>,
}));

vi.mock("./TaskManagementTaskPanels", () => ({
  DiscoverTaskListPanel: () => <div>discover panel</div>,
  SemanticUnderstandingTaskListPanel: () => <div>semantic panel</div>,
}));

import { TaskManagementScene } from "./TaskManagementScene";

function LocationState() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

describe("TaskManagementScene", () => {
  it("does not expose build schedules and normalizes the removed tab", () => {
    render(
      <MemoryRouter initialEntries={["/task-management?tab=build-schedules&keep=1"]}>
        <TaskManagementScene />
        <LocationState />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("active-tab")).toHaveTextContent("discover");
    expect(screen.getByText("discover panel")).toBeInTheDocument();
    expect(screen.queryByText("build schedule panel")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "dataCatalog.buildSchedule.title" }),
    ).not.toBeInTheDocument();
    expect(screen.getAllByRole("button")).toHaveLength(3);
    expect(screen.getByTestId("location")).toHaveTextContent("tab=discover&keep=1");
  });
  it("restores the active tab from the URL and updates it when switching tabs", () => {
    render(
      <MemoryRouter initialEntries={["/task-management?tab=semantic-understanding"]}>
        <TaskManagementScene />
        <LocationState />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("active-tab").textContent).toBe("semantic-understanding");
    expect(screen.getByText("semantic panel")).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: "dataCatalog.taskManagement.tabs.indexBuild" }),
    );
    expect(screen.getByTestId("location").textContent).toBe("/task-management?tab=index-build");
    expect(screen.getByTestId("active-tab").textContent).toBe("index-build");

    fireEvent.click(
      screen.getByRole("button", { name: "dataCatalog.taskManagement.tabs.discover" }),
    );
    expect(screen.getByTestId("location").textContent).toBe("/task-management?tab=discover");
    expect(screen.getByTestId("active-tab").textContent).toBe("discover");
  });

  it("drops a linked task when switching tabs", () => {
    render(
      <MemoryRouter initialEntries={["/task-management?tab=index-build&task_id=task-1"]}>
        <TaskManagementScene />
        <LocationState />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("location").textContent).toBe(
      "/task-management?tab=index-build&task_id=task-1",
    );
    fireEvent.click(
      screen.getByRole("button", { name: "dataCatalog.taskManagement.tabs.discover" }),
    );
    expect(screen.getByTestId("location").textContent).toBe("/task-management?tab=discover");
  });

  it("normalizes a missing tab parameter to discover", async () => {
    render(
      <MemoryRouter initialEntries={["/task-management"]}>
        <TaskManagementScene />
        <LocationState />
      </MemoryRouter>,
    );

    expect(await screen.findByText("/task-management?tab=discover")).toBeTruthy();
    expect(screen.getByTestId("active-tab").textContent).toBe("discover");
  });
});
