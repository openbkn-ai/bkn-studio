/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import i18n from "@/app/locales/i18n";
import type { NetworkOutline } from "@/modules/knowledge-network/services/network-outline.service";

import { AgentChat } from "./AgentChat";

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  listLlmModels: vi.fn(),
  loadNetworkOutline: vi.fn(),
  runAgentChat: vi.fn(),
}));

vi.mock("@/modules/knowledge-network/services/network-outline.service", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/modules/knowledge-network/services/network-outline.service")
  >()),
  loadNetworkOutline: mocks.loadNetworkOutline,
}));
vi.mock("@/modules/model-resources/services/llm.service", () => ({
  listLlmModels: mocks.listLlmModels,
}));
vi.mock("@/modules/knowledge-network/services/agent-chat.service", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/modules/knowledge-network/services/agent-chat.service")
  >()),
  runAgentChat: mocks.runAgentChat,
}));
vi.mock("@/modules/knowledge-network/experience/useSampleExperience", () => ({
  useSampleExperience: () => null,
}));
vi.mock("./AgentConfigDrawer", () => ({ AgentConfigDrawer: () => null }));
// The pane owns the conversation; this test is about what the container hands it.
vi.mock("./ChatPane", () => ({
  ChatPane: function ChatPaneStub(props: {
    knSummary: { objectTypes: number; relations: number } | null;
    suggestions: string[];
    deepThinking?: boolean;
  }) {
    return (
      <div>
        <p data-testid="deep-thinking">{props.deepThinking ? "on" : "off"}</p>
        <p data-testid="summary">
          {props.knSummary ? `${props.knSummary.objectTypes}/${props.knSummary.relations}` : "none"}
        </p>
        <ul>
          {props.suggestions.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
      </div>
    );
  },
}));

const largeOutline = (): NetworkOutline => ({
  id: "net-1",
  name: "世界杯",
  object_types: Array.from({ length: 46 }, (_, i) => ({ id: `ot${i}`, name: `类型${i}` })),
  relation_types: Array.from({ length: 79 }, (_, i) => ({
    id: `r${i}`,
    name: `关系${i}`,
    sourceId: "ot0",
    targetId: "ot1",
  })),
  concept_groups: [],
});

const tokenProvider = { getToken: () => "token", refresh: () => Promise.resolve(null) };

beforeAll(async () => {
  await i18n.changeLanguage("zh-CN");
});

beforeEach(() => {
  mocks.fetch.mockReset();
  vi.stubGlobal("fetch", mocks.fetch);
  mocks.listLlmModels.mockReset().mockResolvedValue({ items: [], total: 0 });
  mocks.loadNetworkOutline.mockReset().mockResolvedValue(largeOutline());
  mocks.runAgentChat.mockReset().mockResolvedValue(undefined);
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("AgentChat empty state", () => {
  it("counts the network's types from bkn-backend, not from Context Loader", async () => {
    render(
      <AgentChat
        env={{ base: "/api/agent-retrieval/v1", token: "", knId: "worldcup" }}
        networkId="net-1"
        tokenProvider={tokenProvider}
      />,
    );

    await waitFor(() => expect(screen.getByTestId("summary").textContent).toBe("46/79"));
    expect(mocks.loadNetworkOutline).toHaveBeenCalledWith("net-1");
    expect(screen.getByText(/类型0/)).toBeTruthy();
    const contextLoaderCalls = mocks.fetch.mock.calls.filter(([url]) =>
      String(url).includes("agent-retrieval"),
    );
    expect(contextLoaderCalls).toEqual([]);
  });

  it("reads the outline once and re-words its suggestions when the language changes", async () => {
    const view = render(
      <AgentChat
        env={{ base: "/api/agent-retrieval/v1", token: "", knId: "worldcup" }}
        networkId="net-1"
        tokenProvider={tokenProvider}
      />,
    );
    expect(await screen.findByText("类型0有哪些数据？先看几条")).toBeTruthy();

    await act(async () => {
      await i18n.changeLanguage("en-US");
    });
    view.rerender(
      <AgentChat
        env={{ base: "/api/agent-retrieval/v1", token: "", knId: "worldcup" }}
        networkId="net-1"
        tokenProvider={tokenProvider}
      />,
    );

    expect(
      await screen.findByText("What data does 类型0 have? Show a few records first."),
    ).toBeTruthy();
    expect(screen.getByTestId("summary").textContent).toBe("46/79");
    expect(mocks.loadNetworkOutline).toHaveBeenCalledTimes(1);
    await act(async () => {
      await i18n.changeLanguage("zh-CN");
    });
  });

  it("keeps generated suggestions once the model has answered", async () => {
    mocks.listLlmModels.mockResolvedValue({
      items: [{ modelName: "m1", default: true }],
      total: 1,
    });
    mocks.runAgentChat.mockImplementation(
      ({ onChunk }: { onChunk: (chunk: { type: string; delta: string }) => void }) => {
        onChunk({ type: "text", delta: '["哪支球队进球最多？","哪届比赛场次最多？"]' });
        return Promise.resolve();
      },
    );

    render(
      <AgentChat
        env={{ base: "/api/agent-retrieval/v1", token: "", knId: "worldcup" }}
        networkId="net-1"
        tokenProvider={tokenProvider}
      />,
    );

    expect(await screen.findByText("哪支球队进球最多？")).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(mocks.loadNetworkOutline).toHaveBeenCalledTimes(1);
  });

  it("keeps the default suggestions when the outline cannot be read", async () => {
    mocks.loadNetworkOutline.mockRejectedValue(new Error("403"));

    render(
      <AgentChat
        env={{ base: "/api/agent-retrieval/v1", token: "", knId: "worldcup" }}
        networkId="net-1"
        tokenProvider={tokenProvider}
      />,
    );

    await waitFor(() => expect(mocks.loadNetworkOutline).toHaveBeenCalled());
    expect(screen.getByTestId("summary").textContent).toBe("none");
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
  });
});

describe("AgentChat deep thinking", () => {
  it("is off until the switch turns it on for the pane", async () => {
    render(
      <AgentChat
        env={{ base: "/api/agent-retrieval/v1", token: "", knId: "worldcup" }}
        networkId="net-1"
        tokenProvider={tokenProvider}
      />,
    );

    expect(screen.getByTestId("deep-thinking").textContent).toBe("off");
    act(() => screen.getByTestId("agent-chat-deep-thinking").click());
    await waitFor(() => expect(screen.getByTestId("deep-thinking").textContent).toBe("on"));
  });
});
