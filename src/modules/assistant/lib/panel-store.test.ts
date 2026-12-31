/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

import { openAssistantLink } from "./open-link";
import { goBack, openView, panelStore } from "./panel-store";

const getThread = vi.hoisted(() =>
  vi.fn((thread_id: string) =>
    Promise.resolve({
      thread_id,
      title: "Orders",
      messages: [],
      runs: {},
      approvals: [],
    }),
  ),
);
vi.mock("@/modules/assistant/services/assistant.service", () => ({ getThread }));

describe("panel store", () => {
  beforeEach(() => panelStore.reset());

  it("opens at the item of an assistant link and leaves other links alone", () => {
    expect(openAssistantLink("/home")).toBe(false);
    expect(openAssistantLink("/account/assistant")).toBe(false);
    expect(panelStore.get().open).toBe(false);

    expect(openAssistantLink("/account/assistant?message=m1")).toBe(true);
    expect(panelStore.get()).toMatchObject({
      open: true,
      view: "activity",
      focus: { kind: "message", id: "m1" },
    });
  });

  it("focuses a schedule link again when only its time differs", () => {
    openAssistantLink("/account/assistant?schedule=s1&at=1");
    const first = panelStore.get().focus;
    openAssistantLink("/account/assistant?schedule=s1&at=2");

    expect(panelStore.get().focus).toEqual({ kind: "schedule", id: "s1" });
    expect(panelStore.get().focus).not.toBe(first);
  });

  it("goes back the way it came, and ends at the conversation", () => {
    openView("activity");
    openView("task", { kind: "task", id: "1" });
    openView("task", { kind: "task", id: "2" });

    goBack();
    expect(panelStore.get()).toMatchObject({ view: "task", focus: { id: "1" } });
    goBack();
    expect(panelStore.get().view).toBe("activity");
    goBack();
    expect(panelStore.get()).toMatchObject({ view: "chat", trail: [] });
    goBack();
    expect(panelStore.get().view).toBe("chat");
  });

  it("opens the conversation a link names", async () => {
    openView("activity");
    expect(openAssistantLink("/account/assistant?thread=t1")).toBe(true);

    await vi.waitFor(() => expect(panelStore.get()).toMatchObject({ open: true, view: "chat" }));
    expect(getThread).toHaveBeenCalledExactlyOnceWith("t1", false);
  });
});
