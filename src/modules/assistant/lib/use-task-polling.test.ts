/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  listTasks: vi.fn(),
  listPendingApprovals: vi.fn(() => Promise.resolve({ entries: [] })),
  getTaskSummary: vi.fn(() => Promise.resolve(undefined)),
}));
const announce = vi.hoisted(() => vi.fn());

vi.mock("@/modules/assistant/services/assistant.service", () => api);
vi.mock("@/shared/assistant", () => ({ announceChanges: announce }));

import { panelStore } from "./panel-store";
import { tasksStore } from "./tasks-store";
import { useTaskPolling } from "./use-task-polling";

const running = { task_id: "1", type: "agent.run", status: "running", changed_resources: [] };
const finished = {
  ...running,
  status: "succeeded",
  changed_resources: [{ seq: 1, type: "schedule", kn_id: null, id: "s1" }],
};
const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe("useTaskPolling", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    panelStore.reset();
    tasksStore.reset();
  });
  afterEach(() => vi.useRealTimers());

  it("reads in the conversation while work is unfinished, and passes on what finished", async () => {
    api.listTasks.mockResolvedValueOnce({ entries: [running] });
    api.listTasks.mockResolvedValue({ entries: [finished] });
    renderHook(() => useTaskPolling(true));
    await tick(0);
    expect(api.listTasks).toHaveBeenCalledTimes(1);

    await tick(5_000);
    expect(announce).toHaveBeenLastCalledWith([{ type: "schedule", kn_id: null, id: "s1" }]);
    await tick(60_000);
    expect(api.listTasks).toHaveBeenCalledTimes(2);
  });

  it("finds the server again by itself after it was away", async () => {
    api.listTasks.mockRejectedValueOnce(new Error("away"));
    api.listTasks.mockResolvedValue({ entries: [] });
    renderHook(() => useTaskPolling(true));
    await tick(0);
    expect(tasksStore.get().error).toBeDefined();

    await tick(5_000);
    expect(tasksStore.get().error).toBeUndefined();
    await tick(60_000);
    expect(api.listTasks).toHaveBeenCalledTimes(2);
  });

  it("reads again on opening, in another view and on a new link, not while closed", async () => {
    api.listTasks.mockResolvedValue({ entries: [] });
    const { rerender } = renderHook(({ open }) => useTaskPolling(open), {
      initialProps: { open: false },
    });
    await tick(0);
    expect(api.listTasks).not.toHaveBeenCalled();

    rerender({ open: true });
    await tick(0);
    act(() => panelStore.set({ view: "activity" }));
    await tick(0);
    act(() => panelStore.set({ focus: { kind: "task", id: "2" } }));
    await tick(0);

    expect(api.listTasks).toHaveBeenCalledTimes(3);
  });
});
