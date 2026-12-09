/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { registerExtension, resetExtensionsForTesting } from "@/framework/extension/registry";

import { ExperienceScene } from "./ExperienceScene";
import type { ContextLoaderIntegrationPanel } from "./ContextLoaderIntegrationPanel";

const mocks = vi.hoisted(() => ({
  loadNetworkBrowseData: vi.fn(),
  loadObjectTypeSampleRows: vi.fn(),
  listMcpCatalog: vi.fn(),
  sendRequest: vi.fn(),
  agentChatMounted: vi.fn(),
  writeTextToClipboard: vi.fn(),
  message: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
  runtimeConfig: {
    auth: { tokenManager: { getAccessToken: () => null, refreshAccessToken: vi.fn() } },
  },
}));

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock("antd", async (importOriginal) => ({
  ...(await importOriginal<typeof import("antd")>()),
  App: { useApp: () => ({ message: mocks.message }) },
}));

vi.mock("@/framework/context/use-runtime-config", () => ({
  useRuntimeConfig: () => mocks.runtimeConfig,
}));

vi.mock("@/framework/compat/clipboard", () => ({
  writeTextToClipboard: mocks.writeTextToClipboard,
}));

vi.mock("@/modules/knowledge-network/services/context-loader.service", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/modules/knowledge-network/services/context-loader.service")
  >()),
  listMcpCatalog: mocks.listMcpCatalog,
  sendRequest: mocks.sendRequest,
}));

vi.mock("@/modules/knowledge-network/services/network-browse.service", () => ({
  loadNetworkBrowseData: mocks.loadNetworkBrowseData,
  loadObjectTypeSampleRows: mocks.loadObjectTypeSampleRows,
}));

vi.mock("@/modules/knowledge-network/services/bkn-lifecycle.service", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/modules/knowledge-network/services/bkn-lifecycle.service")
  >()),
  withManagedTurn: (_lifecycle: unknown, _purpose: string, send: () => Promise<unknown>) => send(),
}));

vi.mock("./McpIntegrationModals", () => ({
  McpSetupModal: () => null,
  ToolDiscoveryModal: () => null,
}));

vi.mock("./ContextLoaderIntegrationPanel", () => ({
  ContextLoaderIntegrationPanel: ({
    activeOps,
    onSelectOp,
    bodyText,
    onBodyTextChange,
    onFillTestData,
    dataBrowserPanel,
    onSend,
    sending,
    responseView,
  }: ComponentProps<typeof ContextLoaderIntegrationPanel>) => (
    <>
      <button
        type="button"
        disabled={!activeOps.some((op) => op.id === "query_object_instance")}
        onClick={() => onSelectOp("query_object_instance")}
      >
        Select query_object_instance
      </button>
      <button type="button" onClick={onFillTestData}>
        Fill test data
      </button>
      <textarea
        aria-label="Request body"
        value={bodyText}
        onChange={(event) => onBodyTextChange(event.target.value)}
      />
      <button type="button" onClick={onSend} disabled={sending}>
        Send request
      </button>
      <output aria-label="Response kind">{responseView?.kind}</output>
      <output aria-label="Response text">{responseView?.text}</output>
      {dataBrowserPanel}
    </>
  ),
}));

vi.mock("@/modules/knowledge-network/components/agent-chat/AgentChat", async () => {
  const { useEffect } = await import("react");
  return {
    AgentChat: function AgentChatStub(props: { env: { knId: string }; networkId: string }) {
      useEffect(() => {
        mocks.agentChatMounted(props.env.knId, props.networkId);
      }, []); // eslint-disable-line react-hooks/exhaustive-deps -- counts mounts
      return <p>agent chat for {props.env.knId}</p>;
    },
  };
});

async function renderConsole(mode: "rest" | "mcp") {
  render(
    <MemoryRouter>
      <ExperienceScene
        embedded
        lockMode
        initialMode={mode}
        network={{ id: "network-1", slug: "kn_demo", name: "Demo" }}
      />
    </MemoryRouter>,
  );
  const selectOp = screen.getByRole("button", { name: "Select query_object_instance" });
  await waitFor(() => expect(selectOp).not.toBeDisabled());
  fireEvent.click(selectOp);
  return screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Request body" });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.writeTextToClipboard.mockResolvedValue(undefined);
  mocks.listMcpCatalog.mockResolvedValue({ tools: [{ name: "query_object_instance" }] });
  mocks.loadNetworkBrowseData.mockResolvedValue({
    object_types: [{ id: "order", data_source: { id: "res_orders" } }],
    relation_types: [],
    concept_groups: [],
  });
  mocks.loadObjectTypeSampleRows.mockResolvedValue([{ order_no: "A-1" }]);
});

describe("ExperienceScene response display", () => {
  it.each([
    { name: "JSON overflow", text: '{"value":1e10000001}' },
    { name: "JSON underflow", text: '{"value":1e-10000001}' },
    { name: "SSE overflow", text: 'event: result\ndata: {"value":1e10000001}\n\n' },
    { name: "SSE underflow", text: 'event: result\ndata: {"value":1e-10000001}\n\n' },
  ])("falls back to the complete original response for $name", async ({ text }) => {
    mocks.sendRequest.mockResolvedValue({ ok: true, status: 200, text, sizeBytes: text.length });
    await renderConsole("rest");
    fireEvent.click(screen.getByRole("button", { name: "Send request" }));
    await waitFor(() => expect(screen.getByLabelText("Response text").textContent).toBe(text));
    expect(screen.getByLabelText("Response kind")).toHaveTextContent("toon");
    expect(screen.getByRole("button", { name: "Send request" })).not.toBeDisabled();
  });

  it.each([
    { name: "JSON", text: '{"value":42}', expected: '{\n  "value": 42\n}' },
    { name: "SSE", text: 'data: {"value":42}\n\n', expected: '{\n  "value": 42\n}' },
    { name: "precise JSON", text: '{"value":1e309}', expected: '{\n  "value": 1e+309\n}' },
  ])("keeps formatting supported $name responses", async ({ text, expected }) => {
    mocks.sendRequest.mockResolvedValue({ ok: true, status: 200, text, sizeBytes: text.length });
    await renderConsole("rest");
    fireEvent.click(screen.getByRole("button", { name: "Send request" }));
    await waitFor(() => expect(screen.getByLabelText("Response text").textContent).toBe(expected));
    expect(screen.getByLabelText("Response kind")).toHaveTextContent("json");
  });
});

describe("ExperienceScene agent chat", () => {
  it("mounts the chat once, after the network is known", async () => {
    const scene = (network: ComponentProps<typeof ExperienceScene>["network"]) => (
      <MemoryRouter>
        <ExperienceScene
          embedded
          lockMode
          initialMode="agent"
          networkId="network-1"
          network={network}
        />
      </MemoryRouter>
    );
    // The workspace hands the network over once its detail has loaded.
    const view = render(scene(null));
    expect(screen.queryByText(/agent chat for/)).toBeNull();
    expect(mocks.agentChatMounted).not.toHaveBeenCalled();

    view.rerender(scene({ id: "network-1", slug: "kn_demo", name: "Demo" }));

    expect(await screen.findByText("agent chat for kn_demo")).toBeTruthy();
    expect(mocks.agentChatMounted).toHaveBeenCalledTimes(1);
    expect(mocks.agentChatMounted).toHaveBeenCalledWith("kn_demo", "network-1");
  });
});

describe("ExperienceScene extension test data", () => {
  it("narrows an extension's fill to the arguments the reported tool declares", async () => {
    resetExtensionsForTesting();
    const fill = vi.fn(() =>
      Promise.resolve({
        body: JSON.stringify({ kn_id: "kn_demo", extra: 1, undeclared: { instant: true } }),
        note: "extension fill",
      }),
    );
    registerExtension({
      id: "test-fill",
      slots: {
        contextLoaderTestData: {
          opIds: ["query_object_instance"],
          fill,
        },
      },
    } as unknown as Parameters<typeof registerExtension>[0]);
    mocks.listMcpCatalog.mockResolvedValue({
      tools: [
        {
          name: "query_object_instance",
          inputSchema: {
            type: "object",
            properties: { kn_id: { type: "string" }, extra: { type: "number" } },
          },
        },
      ],
    });
    const body = await renderConsole("mcp");
    fireEvent.click(screen.getByRole("button", { name: "Fill test data" }));
    await waitFor(() => expect(JSON.parse(body.value)).toEqual({ kn_id: "kn_demo", extra: 1 }));
    // The fill reads the product APIs by the bkn-backend id; the request names Context Loader's.
    expect(fill).toHaveBeenCalledWith(
      expect.objectContaining({ knId: "kn_demo", networkId: "network-1" }),
    );
    resetExtensionsForTesting();
  });
});

describe("ExperienceScene test data", () => {
  it("fills a request from product reads of the network, keyed by its bkn-backend id", async () => {
    const body = await renderConsole("rest");
    fireEvent.click(screen.getByRole("button", { name: "Fill test data" }));

    await waitFor(() =>
      expect(JSON.parse(body.value)).toEqual({
        filters: [{ field: "order_no", op: "==", value: "A-1" }],
        limit: 10,
        need_total: true,
        properties: [],
      }),
    );
    expect(mocks.loadNetworkBrowseData).toHaveBeenCalledWith("network-1", expect.any(AbortSignal));
    expect(mocks.loadObjectTypeSampleRows).toHaveBeenCalledWith(
      "network-1",
      "order",
      1,
      expect.any(AbortSignal),
    );
    // Filling is no Context Loader call; only Send Request is.
    expect(mocks.sendRequest).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Fill test data" }));
    await waitFor(() => expect(mocks.loadObjectTypeSampleRows).toHaveBeenCalledTimes(2));
    expect(mocks.loadNetworkBrowseData).toHaveBeenCalledTimes(1);
  });
});
