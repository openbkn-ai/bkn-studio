/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { startPoller } from "./poller";
import type { PollOutcome } from "./poller";

function setVisibility(state: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", { configurable: true, value: state });
  document.dispatchEvent(new Event("visibilitychange"));
}

async function flush() {
  await vi.advanceTimersByTimeAsync(0);
}

describe("startPoller", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setVisibility("visible");
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("waits a random part of 10 seconds first, then 60 seconds give or take 10", async () => {
    const run = vi.fn<() => Promise<PollOutcome>>().mockResolvedValue("continue");
    const poller = startPoller({ random: () => 0.5, run });
    await vi.advanceTimersByTimeAsync(4_999);
    expect(run).toHaveBeenCalledTimes(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(59_999);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(2);
    poller.stop();
  });

  it("spreads the interval by up to 10 seconds either way", async () => {
    const run = vi.fn<() => Promise<PollOutcome>>().mockResolvedValue("continue");
    const poller = startPoller({ random: () => 0, run });
    await flush();
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(50_000);
    expect(run).toHaveBeenCalledTimes(2);
    poller.stop();
  });

  it("backs off after failures up to 5 minutes and recovers after a success", async () => {
    const run = vi.fn<() => Promise<PollOutcome>>().mockRejectedValue(new Error("down"));
    const poller = startPoller({ jitterMs: 0, random: () => 0, run });
    await flush();
    const gaps = [120_000, 240_000, 300_000, 300_000];
    for (const gap of gaps) {
      const before = run.mock.calls.length;
      await vi.advanceTimersByTimeAsync(gap - 1);
      expect(run.mock.calls.length).toBe(before);
      await vi.advanceTimersByTimeAsync(1);
      expect(run.mock.calls.length).toBe(before + 1);
    }
    run.mockResolvedValue("continue");
    await vi.advanceTimersByTimeAsync(300_000);
    const before = run.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(run.mock.calls.length).toBe(before + 1);
    poller.stop();
  });

  it("never polls again once a poll says stop", async () => {
    const run = vi.fn<() => Promise<PollOutcome>>().mockResolvedValue("stop");
    const poller = startPoller({ random: () => 0, run });
    await flush();
    await vi.advanceTimersByTimeAsync(600_000);
    setVisibility("hidden");
    setVisibility("visible");
    poller.refresh();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("does not poll in the background and polls on return, at most once in 30 seconds", async () => {
    const run = vi.fn<() => Promise<PollOutcome>>().mockResolvedValue("continue");
    const poller = startPoller({ random: () => 0.5, run });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(run).toHaveBeenCalledTimes(1);

    // Back within 30 seconds of the last poll: nothing.
    setVisibility("hidden");
    await vi.advanceTimersByTimeAsync(10_000);
    setVisibility("visible");
    await flush();
    expect(run).toHaveBeenCalledTimes(1);

    // Hidden when the timer fires: the poll waits for the tab to come back.
    setVisibility("hidden");
    await vi.advanceTimersByTimeAsync(120_000);
    expect(run).toHaveBeenCalledTimes(1);
    setVisibility("visible");
    await flush();
    expect(run).toHaveBeenCalledTimes(2);
    poller.stop();
  });
});
