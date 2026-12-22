/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { cleanup, fireEvent, render as rtlRender, screen, waitFor } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const {
  cardProps,
  getCatalogResources,
  getKnowledgeNetworkObjectTypeDetail,
  getKnowledgeNetworkOverviewGraph,
} = vi.hoisted(() => ({
  // What the graph card was last given.
  cardProps: { current: undefined as Record<string, unknown> | undefined },
  getCatalogResources: vi.fn(),
  getKnowledgeNetworkObjectTypeDetail: vi.fn(),
  getKnowledgeNetworkOverviewGraph: vi.fn(),
}));

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock("@/modules/data-catalog/services/resource.service", () => ({
  getCatalogResources,
}));

vi.mock("@/modules/knowledge-network/services/knowledge-network.service", () => ({
  getKnowledgeNetworkObjectTypeDetail,
  getKnowledgeNetworkOverviewGraph,
}));

vi.mock("./OntologyGraphCard", () => ({
  OntologyGraphCard: (props: {
    onExpandNode?: (id: string) => void;
    headerAction?: ReactNode;
    maximized?: boolean;
    onMaximizedChange?: (maximized: boolean) => void;
  }) => {
    cardProps.current = props;
    return (
      <>
        {props.headerAction}
        <button type="button" onClick={() => props.onMaximizedChange?.(!props.maximized)}>
          {props.maximized ? "Restore graph" : "Maximize graph"}
        </button>
        <button
          data-testid="ontology-graph-card"
          onClick={() => props.onExpandNode?.("object-denied-resource")}
          type="button"
        />
      </>
    );
  },
}));

vi.mock("./business-path/BusinessPathExplorer", () => ({
  BusinessPathExplorer: ({
    onExit,
    maximized,
    onMaximizedChange,
  }: {
    onExit: () => void;
    maximized: boolean;
    onMaximizedChange: (maximized: boolean) => void;
  }) => (
    <>
      <button onClick={onExit} type="button">
        Exit exploration
      </button>
      <button type="button" onClick={() => onMaximizedChange(!maximized)}>
        {maximized ? "Restore exploration" : "Maximize exploration"}
      </button>
    </>
  ),
}));

import { OverviewOntologyBlock } from "./OverviewOntologyBlock";

beforeAll(() => {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    addEventListener: vi.fn(),
    addListener: vi.fn(),
    dispatchEvent: vi.fn(),
    matches: false,
    media: query,
    onchange: null,
    removeEventListener: vi.fn(),
    removeListener: vi.fn(),
  }));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function render(ui: ReactElement) {
  return rtlRender(<MemoryRouter>{ui}</MemoryRouter>);
}

describe("OverviewOntologyBlock resource authorization regression", () => {
  it("opens business path exploration from the ontology header and restores the graph", async () => {
    getKnowledgeNetworkOverviewGraph.mockResolvedValue({
      graph: {
        nodes: [
          { id: "a", name: "A", color: "#1677ff" },
          { id: "b", name: "B", color: "#1677ff" },
        ],
        edges: [],
      },
      objectTypeTotal: 2,
      relationTypeTotal: 0,
      snapshot: "version",
      truncated: false,
    });
    render(<OverviewOntologyBlock networkId="network-1" />);
    const entry = await screen.findByRole("button", {
      name: "knowledgeNetwork.businessPath.title",
    });
    await waitFor(() => expect(entry).toBeEnabled());
    fireEvent.click(entry);
    expect(screen.getByTestId("ontology-graph-card")).not.toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Exit exploration" }));
    expect(screen.getByTestId("ontology-graph-card")).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Maximize graph" }));
    fireEvent.click(entry);
    expect(screen.getByRole("button", { name: "Restore exploration" })).toBeVisible();
    expect(cardProps.current?.maximized).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Exit exploration" }));
    expect(screen.getByRole("button", { name: "Restore graph" })).toBeVisible();

    fireEvent.click(entry);
    fireEvent.click(screen.getByRole("button", { name: "Restore exploration" }));
    fireEvent.click(screen.getByRole("button", { name: "Exit exploration" }));
    expect(screen.getByRole("button", { name: "Maximize graph" })).toBeVisible();
  });

  it("uses authorized index statuses without reading resource details when a bound resource is denied", async () => {
    getKnowledgeNetworkOverviewGraph.mockResolvedValue({
      graph: {
        edges: [],
        nodes: [
          {
            color: "#1677ff",
            id: "object-denied-resource",
            indexStatus: { state: "available" },
            name: "Customer",
          },
          {
            color: "#52c41a",
            id: "object-authorized-resource",
            indexStatus: { state: "unavailable" },
            name: "Order",
          },
        ],
      },
      objectTypeTotal: 2,
      relationTypeTotal: 0,
      snapshot: "snapshot-1",
      truncated: false,
    });
    getKnowledgeNetworkObjectTypeDetail.mockResolvedValue(null);
    getCatalogResources.mockRejectedValue(new Error("403 resource detail denied"));

    render(<OverviewOntologyBlock detailsExpanded networkId="network-1" />);

    expect(await screen.findByText("Customer")).not.toBeNull();
    expect(screen.getByText("Order")).not.toBeNull();
    expect(screen.getByText("knowledgeNetwork.previewIndexed")).not.toBeNull();
    expect(screen.getByText("knowledgeNetwork.previewNotIndexed")).not.toBeNull();
    expect(getCatalogResources).not.toHaveBeenCalled();
  });

  it("loads only one bounded neighbourhood when a graph node is selected", async () => {
    getKnowledgeNetworkOverviewGraph
      .mockResolvedValueOnce({
        graph: {
          edges: [],
          nodes: [
            { id: "object-denied-resource", indexStatus: { state: "available" }, name: "Customer" },
          ],
        },
        objectTypeTotal: 2,
        relationTypeTotal: 1,
        snapshot: "snapshot-1",
        truncated: true,
      })
      .mockResolvedValueOnce({
        graph: {
          edges: [
            {
              id: "relation-1",
              name: "places",
              sourceId: "object-denied-resource",
              targetId: "object-order",
            },
          ],
          nodes: [
            { id: "object-denied-resource", indexStatus: { state: "available" }, name: "Customer" },
            { id: "object-order", indexStatus: { state: "unavailable" }, name: "Order" },
          ],
        },
        objectTypeTotal: 2,
        relationTypeTotal: 1,
        snapshot: "snapshot-1",
        truncated: false,
      });

    render(<OverviewOntologyBlock networkId="network-1" />);
    await screen.findByTestId("ontology-graph-card");
    fireEvent.click(screen.getByTestId("ontology-graph-card"));

    // The whole ontology of a network up to the backend's page size comes in the first request.
    expect(getKnowledgeNetworkOverviewGraph).toHaveBeenNthCalledWith(1, "network-1", {
      edgeLimit: 1_000,
      nodeLimit: 500,
    });
    await waitFor(() =>
      expect(getKnowledgeNetworkOverviewGraph).toHaveBeenNthCalledWith(2, "network-1", {
        edgeLimit: 1_000,
        expandDepth: 1,
        focusObjectTypeId: "object-denied-resource",
        nodeLimit: 500,
      }),
    );
    expect(getKnowledgeNetworkObjectTypeDetail).not.toHaveBeenCalled();
  });

  it("renders mapping modes and concept groups from bounded graph and visible details", async () => {
    getKnowledgeNetworkOverviewGraph.mockResolvedValue({
      graph: {
        edges: [
          {
            id: "relation-1",
            mappingMode: "resource",
            name: "places",
            sourceId: "object-customer",
            targetId: "object-order",
          },
        ],
        nodes: [
          { id: "object-customer", indexStatus: { state: "available" }, name: "Customer" },
          { id: "object-order", indexStatus: { state: "unavailable" }, name: "Order" },
        ],
      },
      objectTypeTotal: 2,
      relationTypeTotal: 1,
      snapshot: "snapshot-1",
      truncated: false,
    });
    getKnowledgeNetworkObjectTypeDetail.mockImplementation(
      (_networkId: string, objectTypeId: string) =>
        Promise.resolve({
          conceptGroupNames: objectTypeId === "object-customer" ? ["Core Group"] : [],
          dataProperties: [],
        }),
    );

    render(<OverviewOntologyBlock detailsExpanded networkId="network-1" />);

    expect(await screen.findByText("Core Group")).not.toBeNull();
    expect(screen.getByText("knowledgeNetwork.previewMappingResource")).not.toBeNull();
  });

  it("links the names in the structure tables to the definition detail pages", async () => {
    getKnowledgeNetworkOverviewGraph.mockResolvedValue({
      graph: {
        edges: [
          {
            id: "relation-1",
            name: "places",
            sourceId: "object-customer",
            targetId: "object-order",
          },
        ],
        nodes: [
          { id: "object-customer", indexStatus: { state: "available" }, name: "Customer" },
          { id: "object-order", indexStatus: { state: "unavailable" }, name: "Order" },
        ],
      },
      objectTypeTotal: 2,
      relationTypeTotal: 1,
      snapshot: "snapshot-1",
      truncated: false,
    });
    getKnowledgeNetworkObjectTypeDetail.mockResolvedValue({
      conceptGroupNames: [],
      dataProperties: [],
    });

    render(<OverviewOntologyBlock detailsExpanded networkId="network-1" />);

    const base = "/knowledge-network/workspace/network-1";
    const hrefs = (name: string) =>
      screen.getAllByText(name).map((node) => node.closest("a")?.getAttribute("href"));
    expect(await screen.findByText("places")).not.toBeNull();
    expect(hrefs("places")).toEqual([`${base}/relation-types/relation-1/detail`]);
    expect(hrefs("Customer")).toContain(`${base}/object-types/object-customer/detail`);
    expect(hrefs("Order")).toContain(`${base}/object-types/object-order/detail`);
  });

  it("draws a deprecated relation apart from the one between the same types", async () => {
    const deprecated = { lifecycle: { reason: "old codes", status: "deprecated" as const } };
    getKnowledgeNetworkOverviewGraph.mockResolvedValue({
      graph: {
        edges: [
          { id: "ordered_by", name: "Ordered by", sourceId: "order", targetId: "doctor" },
          {
            declarations: deprecated,
            id: "ordered_by_old",
            name: "Ordered by (old)",
            sourceId: "order",
            targetId: "doctor",
          },
        ],
        nodes: [
          { color: "#1677ff", declarations: deprecated, id: "order", name: "Order" },
          { color: "#52c41a", id: "doctor", name: "Doctor" },
        ],
      },
      objectTypeTotal: 2,
      relationTypeTotal: 2,
      snapshot: "snapshot-1",
      truncated: false,
    });
    getKnowledgeNetworkObjectTypeDetail.mockResolvedValue(null);

    render(<OverviewOntologyBlock detailsExpanded networkId="network-1" />);

    await waitFor(() =>
      expect(cardProps.current?.relationTypes).toEqual([
        expect.objectContaining({ id: "ordered_by", definitionDeclarations: undefined }),
        expect.objectContaining({ id: "ordered_by_old", definitionDeclarations: deprecated }),
      ]),
    );
    expect(cardProps.current?.objectTypes).toEqual([
      expect.objectContaining({ declarations: deprecated, id: "order" }),
      expect.objectContaining({ declarations: undefined, id: "doctor" }),
    ]);
    expect(cardProps.current?.parallelEdges).toBe(true);
  });
});
