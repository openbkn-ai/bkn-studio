/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import "@/app/locales/i18n";

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { settingsStore } from "@/modules/assistant/lib/settings-store";

import { Settings } from "./Settings";
import { Usage } from "./Usage";

const settings = {
  follow_navigation: false,
  auto_memory: true,
  show_usage: true,
  unasked: [] as string[],
  can_be_unasked: ["remember", "send_message"],
  instructions: "",
  summarize: "default" as const,
  summarize_after_tokens: { earlier: 30_000, default: 60_000, later: 120_000 },
};
const api = vi.hoisted(() => ({
  changeSettings: vi.fn(),
  getUsage: vi.fn(),
  listSchedules: vi.fn(() => Promise.resolve({ entries: [] })),
}));
vi.mock("@/modules/assistant/services/assistant.service", () => api);
vi.mock("./Memories", () => ({ Memories: () => null }));
vi.mock("@/modules/notification/components/NotificationChannels", () => ({
  NotificationChannels: () => null,
}));

beforeEach(() => {
  // What the table of antd asks for and jsdom does not have.
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
  }));
  settingsStore.set({ settings });
  api.changeSettings.mockReset();
  api.changeSettings.mockImplementation((changes) => Promise.resolve({ ...settings, ...changes }));
  api.getUsage.mockResolvedValue({
    from: "2026-11-29",
    to: "2026-12-28",
    entries: [],
    total: {
      input_tokens: 25_926_595,
      cached_tokens: 24_852_992,
      output_tokens: 498_136,
      cache_hit_rate: 0.9586,
    },
    daily_limit: null,
  });
});

it("asks before every change until the user lets one run", async () => {
  render(<Settings />);
  fireEvent.click(screen.getByRole("button", { name: "偏好" }));
  expect(screen.getByText("无，全部需要确认")).toBeInTheDocument();
  fireEvent.mouseDown(screen.getByRole("combobox", { name: "可直接执行的操作" }));
  fireEvent.click(await screen.findByText("记录记忆"));
  await waitFor(() => expect(settingsStore.get().settings?.unasked).toEqual(["remember"]));
  expect(api.changeSettings).toHaveBeenCalledWith({ unasked: ["remember"] });
});

it("takes instructions of the user's own, saved once they are written", async () => {
  render(<Settings />);
  fireEvent.click(screen.getByRole("button", { name: "偏好" }));
  expect(screen.queryByRole("button", { name: "保存" })).toBeNull();
  const field = screen.getByRole("textbox", { name: "个性化要求" });
  fireEvent.change(field, { target: { value: "先给出结论。 " } });
  api.changeSettings.mockRejectedValueOnce(new Error("refused"));
  fireEvent.click(screen.getByRole("button", { name: "保存" }));
  await waitFor(() => expect(api.changeSettings).toHaveBeenCalledTimes(1));
  // Refused: the text stays, to be put right.
  expect(field).toHaveValue("先给出结论。 ");
  fireEvent.click(screen.getByRole("button", { name: "保存" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "保存" })).toBeNull());
  expect(api.changeSettings).toHaveBeenLastCalledWith({ instructions: "先给出结论。" });
  // Changed in a conversation meanwhile: shown as it is now, not offered to be put back.
  act(() => settingsStore.set({ settings: { ...settings, instructions: "金额用万元。" } }));
  expect(screen.getByRole("textbox", { name: "个性化要求" })).toHaveValue("金额用万元。");
  expect(screen.queryByRole("button", { name: "保存" })).toBeNull();
});

it("summarizes long conversations as everyone's until the user chooses", async () => {
  render(<Settings />);
  fireEvent.click(screen.getByRole("button", { name: "偏好" }));
  expect(screen.getByText("跟随全局（60K）")).toBeInTheDocument();
  fireEvent.mouseDown(screen.getByRole("combobox", { name: "长对话压缩" }));
  fireEvent.click(await screen.findByText("较晚（120K）"));
  await waitFor(() => expect(api.changeSettings).toHaveBeenCalledWith({ summarize: "later" }));
});

it("tells tokens in K and M", async () => {
  render(<Usage />);
  expect(await screen.findByText(/输入 25\.9M（缓存 24\.9M），输出 498\.1K/)).toHaveTextContent(
    "缓存命中率 96%",
  );
});
