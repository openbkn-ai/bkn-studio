/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";

import { ApiKeyListScene } from "@/modules/api-keys/scenes/ApiKeyListScene";
import { getAssistantPage, runClientAction } from "@/shared/assistant/registry";
import { renderWithoutAntdStyles } from "@/test/render-without-antd-styles";

// One object: the scenes load again when `t` changes.
const translation = vi.hoisted(() => ({ t: (key: string) => key, i18n: { language: "en-US" } }));
vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => translation,
}));
const services = vi.hoisted(() => ({
  message: { error: vi.fn(), success: vi.fn() },
  modal: { confirm: vi.fn() },
  runtimeConfig: { currentUser: { id: "u", isSuperAdmin: true, permissions: ["admin-user:edit"] } },
}));
vi.mock("@/framework/context/use-app-services", () => ({ useAppServices: () => services }));
const issueApiKey = vi.hoisted(() => vi.fn());
vi.mock("@/modules/api-keys/services/api-key.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules/api-keys/services/api-key.service")>()),
  issueApiKey,
  listApiKeys: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/modules/api-keys/components/ConnectedClientsSection", () => ({
  ConnectedClientsSection: () => <div>connected-clients</div>,
}));

vi.stubGlobal("matchMedia", () => ({
  addEventListener: vi.fn(),
  addListener: vi.fn(),
  matches: false,
  removeEventListener: vi.fn(),
  removeListener: vi.fn(),
}));
function runPageAction(actionId: string, params: Record<string, unknown>) {
  return runClientAction(
    { kind: "page_action", action_id: actionId, params },
    {
      threadId: "t",
      files: [],
      signal: new AbortController().signal,
      emit: () => undefined,
      keep: () => undefined,
    },
  );
}

it("lets the assistant switch to the connected clients", async () => {
  renderWithoutAntdStyles(
    <MemoryRouter>
      <ApiKeyListScene />
    </MemoryRouter>,
  );
  const tabs = getAssistantPage().actions[0].params as unknown as {
    properties: { tab: { enum: string[] } };
  };

  await act(() => runPageAction("switch_tab", { tab: tabs.properties.tab.enum[1] }));

  expect(await screen.findByText("connected-clients")).not.toBeNull();
});

it("lets the assistant open the form for a new key and leaves issuing it to the user", async () => {
  renderWithoutAntdStyles(
    <MemoryRouter>
      <ApiKeyListScene />
    </MemoryRouter>,
  );

  await act(() => runPageAction("open_issue_form", { name: "ci-pipeline" }));

  expect(await screen.findByDisplayValue("ci-pipeline")).not.toBeNull();
  expect(issueApiKey).not.toHaveBeenCalled();
});
