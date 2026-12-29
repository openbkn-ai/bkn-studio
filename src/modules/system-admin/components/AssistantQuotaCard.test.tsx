/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App } from "antd";
import { beforeEach, expect, it, vi } from "vitest";

import "@/app/locales/i18n";

import { AssistantQuotaCard } from "./AssistantQuotaCard";

const api = vi.hoisted(() => ({ getAssistantQuotas: vi.fn(), setAssistantQuota: vi.fn() }));
vi.mock("@/modules/knowledge-network/services/bkn-agent-settings.service", () => api);
const params = vi.hoisted(() => ({ base: "" }));
vi.mock("@/modules/system-admin/scenes/agent-config-admin", () => ({
  useAgentAdminParams: () => params,
}));
vi.mock("@/modules/system-admin/components/DirectoryUserPicker", () => ({
  DirectoryUserPicker: ({ onChange }: { onChange: (id: string) => void }) => (
    <button onClick={() => onChange("u3")} type="button">
      Pick Eve
    </button>
  ),
}));

const user = (account_id: string, name: string, today: number, daily_tokens: number | null) => ({
  account_id,
  name,
  today_tokens: today,
  month_tokens: today * 10,
  daily_tokens,
});
const quotas = {
  daily_tokens: 1000,
  deployed_tokens: 0,
  entries: [user("u1", "Ada", 1200, null), user("u2", "", 1200, 5000)],
  total: 2,
};

const show = async () => {
  render(<AssistantQuotaCard />, { wrapper: App });
  await screen.findByText("Ada");
};
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const save = () => fireEvent.click(button(/^保\s*存$/));
const dialog = () => within(screen.getByRole("dialog"));

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({
    addListener: () => undefined,
    matches: false,
    removeListener: () => undefined,
  }));
  api.getAssistantQuotas.mockReset().mockResolvedValue(quotas);
  api.setAssistantQuota.mockReset().mockResolvedValue(undefined);
});

it("shows who used how much and may use how much", async () => {
  await show();

  expect(screen.getByText("1,000 token")).toBeInTheDocument();
  const [, ada, unnamed] = screen.getAllByRole("row");
  expect(within(ada).getByText("已用完")).toBeInTheDocument();
  expect(within(ada).getByText("12,000")).toBeInTheDocument();
  expect(within(ada).getByText("与默认配额相同")).toBeInTheDocument();
  expect(within(unnamed).getByText("u2")).toBeInTheDocument();
  expect(within(unnamed).queryByText("已用完")).not.toBeInTheDocument();
});

it("changes a user's limit, takes it away again, and sets one for somebody new", async () => {
  await show();
  fireEvent.click(button("修改 u2 的配额"));
  expect(dialog().getByRole("spinbutton")).toHaveValue("5,000");
  fireEvent.change(dialog().getByRole("spinbutton"), { target: { value: "8,000" } });
  save();
  await waitFor(() =>
    expect(api.setAssistantQuota).toHaveBeenLastCalledWith({
      base: "",
      accountId: "u2",
      dailyTokens: 8000,
    }),
  );
  await waitFor(() => expect(api.getAssistantQuotas).toHaveBeenCalledTimes(2));

  fireEvent.click(button("修改 u2 的配额"));
  fireEvent.click(dialog().getByRole("radio", { name: "与默认配额相同" }));
  save();
  await waitFor(() =>
    expect(api.setAssistantQuota).toHaveBeenLastCalledWith({
      base: "",
      accountId: "u2",
      dailyTokens: null,
    }),
  );
  await waitFor(() => expect(api.getAssistantQuotas).toHaveBeenCalledTimes(3));

  fireEvent.click(button("单独设置用户配额"));
  expect(button(/^保\s*存$/)).toBeDisabled();
  fireEvent.click(button("Pick Eve"));
  fireEvent.click(dialog().getByRole("radio", { name: "不限制" }));
  save();
  await waitFor(() =>
    expect(api.setAssistantQuota).toHaveBeenLastCalledWith({
      base: "",
      accountId: "u3",
      dailyTokens: 0,
    }),
  );
});

it("sets everybody's limit back to the deployment's", async () => {
  await show();
  fireEvent.click(button(/^修\s*改$/));
  fireEvent.click(dialog().getByRole("radio", { name: "恢复部署时的设置（不限制）" }));
  save();
  await waitFor(() =>
    expect(api.setAssistantQuota).toHaveBeenLastCalledWith({
      base: "",
      accountId: undefined,
      dailyTokens: null,
    }),
  );
});
