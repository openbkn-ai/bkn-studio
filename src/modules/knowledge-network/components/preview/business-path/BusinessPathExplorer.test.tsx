/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createInstance } from "i18next";
import { useState } from "react";
import { initReactI18next } from "react-i18next";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { KnowledgeNetworkPreviewGraph } from "../../../types/knowledge-network";
import {
  enumerateBusinessPaths,
  type BusinessPath,
  type PathWorkerRequest,
  type PathWorkerResponse,
} from "../../../utils/business-path-search";

const graph: KnowledgeNetworkPreviewGraph = {
  nodes: [
    { id: "order", name: "Order" },
    { id: "detail", name: "Detail" },
    { id: "product", name: "Product" },
    { id: "plan", name: "Plan" },
    { id: "material", name: "Material" },
    { id: "unrelated", name: "Unrelated" },
  ].map((node) => ({ ...node, color: "#1677ff" })),
  edges: [
    { id: "belongs", name: "belongs", sourceId: "detail", targetId: "order" },
    { id: "product", name: "product", sourceId: "detail", targetId: "product" },
    { id: "plan", name: "plan", sourceId: "detail", targetId: "plan" },
    { id: "uses", name: "uses", sourceId: "product", targetId: "material" },
    { id: "needs", name: "needs", sourceId: "plan", targetId: "material" },
    { id: "other", name: "other", sourceId: "unrelated", targetId: "product" },
  ],
};

vi.mock("@/framework/context/use-runtime-config", () => ({
  useRuntimeConfig: () => ({ currentUser: { id: "user", permissions: [], roles: [] } }),
}));
vi.mock("../../../services/business-path-topology.service", () => ({
  loadBusinessPathTopology: () => Promise.resolve({ graph, versionToken: "version", loadedAt: 0 }),
}));
vi.mock("../OntologyGraphView", () => ({
  OntologyGraphView: ({
    graph: visible,
    onSelect,
    edgeLabelsVisible,
    onEdgeLabelsVisibleChange,
  }: {
    graph: KnowledgeNetworkPreviewGraph;
    onSelect: (id: string) => void;
    edgeLabelsVisible?: boolean;
    onEdgeLabelsVisibleChange?: (visible: boolean) => void;
  }) => (
    <div data-testid="graph">
      <button
        type="button"
        aria-label="Relation labels"
        aria-pressed={edgeLabelsVisible}
        onClick={() => onEdgeLabelsVisibleChange?.(!edgeLabelsVisible)}
      />
      {visible.nodes.map((node) => (
        <button key={node.id} data-testid={`node-${node.id}`} onClick={() => onSelect(node.id)}>
          {node.name}
        </button>
      ))}
      {visible.edges.map((edge) => (
        <span key={edge.id} data-testid={`edge-${edge.id}`}>
          {edge.name}
        </span>
      ))}
    </div>
  ),
}));
vi.mock("./BusinessPathDetail", () => ({
  BusinessPathDetail: ({ onClose }: { onClose: () => void }) => (
    <div role="dialog">
      <button type="button" onClick={onClose}>
        Close detail
      </button>
    </div>
  ),
}));

import { BusinessPathExplorer } from "./BusinessPathExplorer";

class TestWorker {
  onmessage?: (event: MessageEvent<PathWorkerResponse>) => void;
  onerror?: () => void;
  cancelled = false;

  postMessage(request: PathWorkerRequest) {
    if (request.kind !== "start") return;
    const paths = [...enumerateBusinessPaths(request.graph, request.query)].filter(
      (path): path is BusinessPath => Boolean(path),
    );
    queueMicrotask(() => {
      if (!this.cancelled)
        this.onmessage?.(new MessageEvent("message", { data: { paths, status: "complete" } }));
    });
  }

  terminate() {
    this.cancelled = true;
  }
}

beforeAll(async () => {
  await createInstance().use(initReactI18next).init({ lng: "cimode" });
});

beforeEach(() => {
  vi.stubGlobal("Worker", TestWorker);
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
});
afterEach(() => vi.unstubAllGlobals());

const k = "knowledgeNetwork.businessPath";

describe("BusinessPathExplorer", () => {
  it("keeps the maximized view while Escape is handled by an open popup or detail drawer", async () => {
    const onMaximizedChange = vi.fn();
    render(
      <BusinessPathExplorer
        networkId="net"
        preview={graph}
        onExit={vi.fn()}
        maximized
        onMaximizedChange={onMaximizedChange}
      />,
    );
    await screen.findByTestId("node-order");

    const start = screen.getByRole("combobox", { name: `${k}.start` });
    fireEvent.mouseDown(start);
    await waitFor(() => expect(start).toHaveAttribute("aria-expanded", "true"));
    fireEvent.keyDown(start, { key: "Escape", keyCode: 27, which: 27 });
    await waitFor(() => expect(start).toHaveAttribute("aria-expanded", "false"));
    expect(onMaximizedChange).not.toHaveBeenCalled();

    const advanced = screen.getByRole("button", { name: `${k}.advanced` });
    fireEvent.click(advanced);
    const maximum = await screen.findByLabelText(`${k}.maxHops`);
    fireEvent.keyDown(maximum, { key: "Escape", keyCode: 27, which: 27 });
    expect(onMaximizedChange).not.toHaveBeenCalled();
    fireEvent.click(advanced);
    fireEvent.keyDown(advanced, { key: "Escape", keyCode: 27, which: 27 });
    expect(onMaximizedChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("node-order"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onMaximizedChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Close detail" }));

    const handled = new KeyboardEvent("keydown", { key: "Escape", cancelable: true });
    handled.preventDefault();
    window.dispatchEvent(handled);
    expect(onMaximizedChange).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onMaximizedChange).toHaveBeenCalledOnce();
    expect(onMaximizedChange).toHaveBeenCalledWith(false);
  });

  it("picks endpoints from the canvas, explores both paths, switches to one path and restores context", async () => {
    const onExit = vi.fn();
    function Harness() {
      const [maximized, setMaximized] = useState(true);
      return (
        <BusinessPathExplorer
          networkId="net"
          preview={graph}
          onExit={onExit}
          maximized={maximized}
          onMaximizedChange={setMaximized}
        />
      );
    }
    const { container } = render(<Harness />);
    expect(container.querySelector("[data-maximized=true]")).toBeInTheDocument();
    await screen.findByTestId("node-order");
    fireEvent.click(screen.getByRole("button", { name: `${k}.pickStart` }));
    fireEvent.click(screen.getByTestId("node-order"));
    fireEvent.click(screen.getByRole("button", { name: `${k}.pickEnd` }));
    fireEvent.click(screen.getByTestId("node-material"));
    fireEvent.click(screen.getByRole("button", { name: `${k}.explore` }));

    await screen.findByText("Order → Detail → Product → Material");
    expect(screen.getByTestId("node-plan")).toBeInTheDocument();
    expect(screen.queryByTestId("node-unrelated")).not.toBeInTheDocument();
    expect(screen.queryByTestId("edge-other")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Relation labels" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    fireEvent.click(screen.getByRole("button", { name: "Relation labels" }));
    expect(screen.getByRole("button", { name: "Relation labels" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    fireEvent.keyDown(window, { key: "Escape" });
    expect(container.querySelector("[data-maximized=true]")).not.toBeInTheDocument();
    expect(screen.getByText("Order → Detail → Product → Material")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Order → Detail → Product → Material"));
    await waitFor(() => expect(screen.queryByTestId("node-plan")).not.toBeInTheDocument());
    expect(screen.queryByTestId("edge-needs")).not.toBeInTheDocument();
    expect(screen.getByTestId("edge-uses")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Relation labels" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );

    fireEvent.click(screen.getByText(`${k}.context`));
    expect(screen.getByTestId("node-unrelated")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Relation labels" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    fireEvent.click(screen.getByRole("button", { name: "Relation labels" }));
    fireEvent.click(screen.getByText(`${k}.all`));
    expect(screen.getByTestId("node-plan")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Relation labels" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(
      within(screen.getByTestId("graph")).queryByTestId("node-unrelated"),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: `${k}.exit` }));
    expect(onExit).toHaveBeenCalledOnce();
  });
});
