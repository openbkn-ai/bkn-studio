/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DataBrowserPanel } from "./DataBrowserPanel";

const mocks = vi.hoisted(() => ({
  t: (key: string) => key,
  getObjectTypeDefinitions: vi.fn(),
  listConceptGroups: vi.fn(),
  listObjectTypes: vi.fn(),
  listRelationTypes: vi.fn(),
  queryObjectTypeInstances: vi.fn(),
}));

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: mocks.t }),
}));
vi.mock("@/modules/knowledge-network/services/object-type.service", () => ({
  listKnowledgeNetworkObjectTypes: mocks.listObjectTypes,
  queryObjectTypeInstances: mocks.queryObjectTypeInstances,
}));
vi.mock("@/modules/knowledge-network/services/relation-type.service", () => ({
  listKnowledgeNetworkRelationTypes: mocks.listRelationTypes,
}));
vi.mock("@/modules/knowledge-network/services/concept-group.service", () => ({
  listKnowledgeNetworkConceptGroups: mocks.listConceptGroups,
}));
vi.mock("@/modules/knowledge-network/services/network-schema.service", () => ({
  getObjectTypeDefinitions: mocks.getObjectTypeDefinitions,
}));

const T = "knowledgeNetwork.contextLoaderPanel.dataBrowser";

// get_kn_detail past its budget: counts, no types. The browser must not read it.
const navigationShell = {
  id: "kn_demo",
  object_types: null,
  relation_types: null,
  object_type_count: 46,
  relation_type_count: 79,
};
const fetchMock = vi.fn(() =>
  Promise.resolve(new Response(JSON.stringify(navigationShell), { status: 200 })),
);

function renderPanel(props: Partial<ComponentProps<typeof DataBrowserPanel>> = {}) {
  return render(
    <DataBrowserPanel
      active
      networkId="network-1"
      assistantKind="object-type"
      onFillField={vi.fn()}
      onFillConceptGroup={vi.fn()}
      copy={vi.fn()}
      {...props}
    />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
  mocks.listObjectTypes.mockResolvedValue([
    { id: "order", name: "Order", description: "", operations: ["query_data"] },
    { id: "secret", name: "Secret", description: "", operations: ["view_detail"] },
  ]);
  mocks.listRelationTypes.mockResolvedValue([
    { id: "places", name: "Places", sourceObjectTypeId: "customer", targetObjectTypeId: "order" },
  ]);
  mocks.listConceptGroups.mockResolvedValue([{ id: "sales", name: "Sales" }]);
  mocks.getObjectTypeDefinitions.mockResolvedValue([
    {
      id: "order",
      name: "Order",
      concept_groups: [{ id: "sales", name: "Sales" }],
      data_source: { id: "res_orders", type: "resource" },
      data_properties: [{ name: "order_no", type: "string" }],
    },
    { id: "secret", name: "Secret", data_properties: [] },
  ]);
  mocks.queryObjectTypeInstances.mockResolvedValue({ rows: [{ order_no: "A-1" }] });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("DataBrowserPanel", () => {
  it("lists the network from bkn-backend, not from Context Loader", async () => {
    renderPanel();

    expect(await screen.findByText("Order")).toBeInTheDocument();
    expect(screen.getByText("Sales")).toBeInTheDocument();
    expect(screen.getByText("Secret")).toBeInTheDocument();
    expect(screen.getByText(`${T}.ungrouped`)).toBeInTheDocument();
    expect(mocks.listObjectTypes).toHaveBeenCalledWith("network-1", { skipErrorToast: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("previews rows through ontology-query and keeps denied types closed", async () => {
    renderPanel();
    await screen.findByText("Order");

    const [orderPreview, secretPreview] = screen.getAllByRole("button", {
      name: new RegExp(`${T}.previewData`),
    });
    expect(secretPreview).toBeDisabled();
    fireEvent.click(orderPreview);

    expect(await screen.findByText("A-1")).toBeInTheDocument();
    expect(mocks.queryObjectTypeInstances).toHaveBeenCalledWith("network-1", "order", {
      limit: 5,
      needTotal: false,
      signal: undefined,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("lists relation types for a subgraph request", async () => {
    const onFillRelation = vi.fn();
    renderPanel({ assistantKind: "relation", onFillRelation });

    expect(await screen.findByText("Places")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`${T}.fillSubgraph`) }));
    expect(onFillRelation).toHaveBeenCalledWith({
      id: "places",
      name: "Places",
      sourceId: "customer",
      targetId: "order",
    });
  });

  it("shows a failed read and loads again on retry", async () => {
    mocks.listObjectTypes.mockRejectedValueOnce(new Error("bkn-backend unavailable"));
    renderPanel();

    expect(await screen.findByText("bkn-backend unavailable")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: `${T}.retry` }));

    expect(await screen.findByText("Order")).toBeInTheDocument();
    await waitFor(() => expect(mocks.listObjectTypes).toHaveBeenCalledTimes(2));
  });
});
