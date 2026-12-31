/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { tasksStore } from "./tasks-store";
import { useLoaded } from "./use-loaded";

describe("useLoaded", () => {
  beforeEach(() => tasksStore.reset());

  it("repeats a failed read when the server is found again, and only a failed one", async () => {
    const failing = vi.fn().mockRejectedValueOnce(new Error("away")).mockResolvedValue("list");
    const fine = vi.fn().mockResolvedValue("list");
    const first = renderHook(() => useLoaded<string>(failing));
    renderHook(() => useLoaded<string>(fine));
    await waitFor(() => expect(first.result.current.error).toBeDefined());

    act(() => tasksStore.set({ error: new Error("away") }));
    expect(failing).toHaveBeenCalledTimes(1);
    act(() => tasksStore.set({ error: undefined }));

    await waitFor(() => expect(first.result.current.data).toBe("list"));
    expect(first.result.current.error).toBeUndefined();
    expect(failing).toHaveBeenCalledTimes(2);
    expect(fine).toHaveBeenCalledTimes(1);
  });

  it("does not render again with every read of the task list", async () => {
    const renders = vi.fn();
    const loader = vi.fn().mockResolvedValue("list");
    const { result } = renderHook(() => {
      renders();
      return useLoaded<string>(loader);
    });
    await waitFor(() => expect(result.current.data).toBe("list"));
    renders.mockClear();

    act(() => tasksStore.set({ loading: true }));
    act(() => tasksStore.set({ tasks: [], error: undefined }));
    act(() => tasksStore.set({ loading: false }));
    expect(renders).not.toHaveBeenCalled();
  });
});
