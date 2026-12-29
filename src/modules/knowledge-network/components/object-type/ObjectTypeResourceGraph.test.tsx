/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { registerExtension, resetExtensionsForTesting } from "@/framework/extension/registry";
import type { KnowledgeNetworkRelationTypeRecord } from "@/modules/knowledge-network/types/knowledge-network";
import type { KnowledgeNetworkGraphSelection } from "@/modules/knowledge-network/lib/knowledge-network-navigation";
import type { ObjectTypeDetail } from "@/modules/knowledge-network/types/object-type";

const mocks = vi.hoisted(() => ({
  getObjectType: vi.fn(),
  listRelations: vi.fn(),
}));

vi.mock("@/modules/knowledge-network/services/knowledge-network.service", () => ({
  getKnowledgeNetworkObjectTypeDetail: mocks.getObjectType,
  listKnowledgeNetworkRelationTypePage: mocks.listRelations,
}));

vi.mock(
  "@/modules/knowledge-network/components/shared/KnowledgeNetworkAuthorizationActionLabel",
  () => ({
    KnowledgeNetworkAuthorizationActionLabel: ({ children }: PropsWithChildren) => children,
  }),
);

vi.mock("@/modules/knowledge-network/components/shared/ResourcePermissionRequestAction", () => ({
  ResourcePermissionRequestAction: ({ resourceID }: { resourceID: string }) => (
    <button data-resource-id={resourceID} type="button">
      申请权限
    </button>
  ),
}));

vi.mock("@/modules/knowledge-network/components/shared/resource-permission-request", () => ({
  canRequestResourcePermission: () => true,
}));

import { graphSelectionOfResource } from "./graph-selection";
import { ObjectTypeResourceGraph } from "./ObjectTypeResourceGraph";

// A detail row's accessible name is "label value" in a browser, where antd lays
// the two out as separate boxes. Tests run without antd's CSS, so the same two
// inline elements join with no space; accept either.
function detailRow(name: string) {
  const parts = name.split(" ").map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`^${parts.join("\\s*")}$`);
}

const originalMatchMedia = window.matchMedia;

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

afterAll(() => {
  window.matchMedia = originalMatchMedia;
});
const objectType = {
  color: "#1677ff",
  conceptGroupIds: [],
  conceptGroupNames: [],
  dataProperties: [
    {
      displayKey: false,
      displayName: "订单金额",
      incrementalKey: false,
      name: "amount",
      primaryKey: false,
      type: "decimal",
    },
  ],
  description: "销售订单对象",
  displayKey: "id",
  hasIndex: true,
  id: "order",
  incrementalKey: "",
  logicProperties: [],
  name: "销售订单",
  operations: ["view_detail", "modify", "delete"],
  primaryKeys: ["id"],
  tags: [],
  updateTime: "",
  updaterName: "",
} as ObjectTypeDetail;

const relation = {
  color: "#1677ff",
  description: "订单所属客户",
  id: "order-customer",
  mappingMode: "direct",
  name: "客户关系",
  operations: ["view_detail", "modify", "delete"],
  sourceObjectTypeId: "order",
  sourceObjectTypeName: "销售订单",
  tags: [],
  targetObjectTypeId: "customer",
  targetObjectTypeName: "客户",
  updateTime: "",
  updaterName: "",
} as KnowledgeNetworkRelationTypeRecord;

const customer = {
  ...objectType,
  color: "#722ed1",
  description: "下单客户实体",
  id: "customer",
  name: "客户",
  operations: ["modify"],
} as ObjectTypeDetail;

function renderGraph(
  options: {
    allowAuthorizeObject?: boolean;
    allowDeleteRelation?: boolean;
    allowEditObject?: boolean;
    canAuthorizeObject?: boolean;
    canModify?: boolean;
    canRequestObjectPermission?: boolean;
    initialSelectedResource?: KnowledgeNetworkGraphSelection;
    objectType?: ObjectTypeDetail;
    permissionRequestsEnabled?: boolean;
    resourceScope?: "all" | "relations" | "actions";
  } = {},
) {
  const handlers = {
    onAuthorizeObject: vi.fn(),
    onAuthorizeRelation: vi.fn(),
    onDeleteObject: vi.fn(),
    onDeleteRelation: vi.fn(),
    onEditObject: vi.fn(),
    onOpenObject: vi.fn(),
    onOpenRelation: vi.fn(),
    onOpenRelationMapping: vi.fn(),
    onSelectObject: vi.fn(),
    onSelectedResourceChange: vi.fn(),
  };
  render(
    <ObjectTypeResourceGraph
      allowAuthorizeObject={options.allowAuthorizeObject}
      allowDeleteRelation={options.allowDeleteRelation}
      allowEditObject={options.allowEditObject}
      canAuthorizeObject={options.canAuthorizeObject ?? true}
      canModify={options.canModify ?? true}
      canRequestObjectPermission={options.canRequestObjectPermission ?? true}
      initialSelectedResource={options.initialSelectedResource}
      networkId="network-1"
      networkName="销售网络"
      objectType={options.objectType ?? objectType}
      objectTypeColors={new Map([["order", "#d4380d"]])}
      permissionRequestsEnabled={options.permissionRequestsEnabled}
      refreshVersion={0}
      resourceScope={options.resourceScope}
      {...handlers}
    />,
  );
  return handlers;
}

async function expectRelationLabelsDoNotOverlap(expectedCount: number) {
  await waitFor(() => {
    const graph = document.querySelector<SVGSVGElement>('svg[role="img"]');
    const viewBox = graph?.getAttribute("viewBox")?.split(" ").map(Number);
    expect(viewBox).toHaveLength(4);
    const viewLeft = viewBox?.[0] ?? 0;
    const viewTop = viewBox?.[1] ?? 0;
    const viewRight = viewLeft + (viewBox?.[2] ?? 0);
    const viewBottom = viewTop + (viewBox?.[3] ?? 0);
    const relationLabels = [
      ...document.querySelectorAll<SVGGElement>('g[class*="relationNode"]'),
    ].map((node) => {
      const match = node.getAttribute("transform")?.match(/translate\(([^ ]+) ([^)]+)\)/);
      const [x, y] = [Number(match?.[1]), Number(match?.[2])];
      const path = node.parentElement?.querySelector('path[data-graph-edge="relation"]');
      const coordinates = path
        ?.getAttribute("d")
        ?.match(/-?[\d.]+(?:e[+-]?\d+)?/gi)
        ?.map(Number);
      expect(coordinates).toHaveLength(6);
      const [x0, y0, cx, cy, x1, y1] = coordinates!;
      // Sample the rendered curve to verify that the label belongs to this edge.
      const distance = Math.min(
        ...Array.from({ length: 1001 }, (_, index) => {
          const t = index / 1000;
          const a = (1 - t) ** 2;
          const b = 2 * t * (1 - t);
          return Math.hypot(
            x - (a * x0 + b * cx + t ** 2 * x1),
            y - (a * y0 + b * cy + t ** 2 * y1),
          );
        }),
      );
      expect(distance).toBeLessThan(1);
      return {
        height: Number(node.querySelector("rect")?.getAttribute("height")),
        width: Number(node.querySelector("rect")?.getAttribute("width")),
        x: Number(match?.[1]),
        y: Number(match?.[2]),
      };
    });
    expect(relationLabels).toHaveLength(expectedCount);
    relationLabels.forEach((label, index) => {
      expect(label.x - label.width / 2).toBeGreaterThanOrEqual(viewLeft);
      expect(label.x + label.width / 2).toBeLessThanOrEqual(viewRight);
      expect(label.y - label.height / 2).toBeGreaterThanOrEqual(viewTop);
      expect(label.y + label.height / 2).toBeLessThanOrEqual(viewBottom);
      relationLabels.slice(index + 1).forEach((other, otherIndex) => {
        const horizontallySeparated =
          Math.abs(label.x - other.x) >= (label.width + other.width) / 2;
        const verticallySeparated =
          Math.abs(label.y - other.y) >= (label.height + other.height) / 2;
        expect(
          horizontallySeparated || verticallySeparated,
          `relation labels ${index} and ${index + otherIndex + 1} overlap: ${JSON.stringify({ label, other })}`,
        ).toBe(true);
      });
    });
  });
}

beforeEach(() => {
  mocks.getObjectType.mockResolvedValue(customer);
  mocks.listRelations.mockResolvedValue({ entries: [relation], totalCount: 1 });
});

afterEach(() => {
  cleanup();
  resetExtensionsForTesting();
  mocks.listRelations.mockReset();
  mocks.getObjectType.mockReset();
});

describe("ObjectTypeResourceGraph", () => {
  it("draws a deprecated relation and a deprecated current object faint, saying so on hover", async () => {
    const lifecycle = {
      reason: "并入客户关系",
      replacedBy: "order-customer",
      status: "deprecated" as const,
    };
    mocks.listRelations.mockResolvedValue({
      entries: [
        relation,
        {
          ...relation,
          definitionDeclarations: { lifecycle },
          id: "order-customer-old",
          name: "客户关系（旧）",
        },
      ],
      totalCount: 2,
    });
    renderGraph({ objectType: { ...objectType, declarations: { lifecycle } } });

    const old = await screen.findByRole("button", { name: "关系类 客户关系（旧）" });
    expect(old.parentElement).toHaveAttribute("data-deprecated", "true");
    expect(old.querySelector("title")?.textContent).toBe("客户关系（旧） · 已弃用");
    const current = screen.getByRole("button", { name: "关系类 客户关系" });
    expect(current.parentElement).not.toHaveAttribute("data-deprecated");
    expect(current.querySelector("title")?.textContent).toBe("客户关系");

    const owner = screen.getByRole("button", { name: "当前对象类 销售订单" });
    expect(owner).toHaveAttribute("data-deprecated", "true");
    expect(owner.querySelector("title")?.textContent).toBe("销售订单 · 已弃用");
  });

  it("shows a relation's cardinality in its drawer, and says when one declares none", async () => {
    mocks.listRelations.mockResolvedValue({
      entries: [
        { ...relation, declarations: { cardinality: "many_to_one" } },
        { ...relation, id: "order-customer-plain", name: "客户关系（未声明）" },
      ],
      totalCount: 2,
    });
    renderGraph();

    fireEvent.click(await screen.findByRole("button", { name: "关系类 客户关系" }));
    let drawer = screen.getByRole("dialog", { name: "关系类详情" });
    expect(within(drawer).getByText("N:1")).toBeInTheDocument();
    expect(within(drawer).getByText("多对一")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "关系类 客户关系（未声明）" }));
    drawer = screen.getByRole("dialog", { name: "关系类详情" });
    expect(within(drawer).getByText("关系基数")).toBeInTheDocument();
    expect(within(drawer).getByText("未声明")).toBeInTheDocument();
    expect(within(drawer).queryByText(/^[1N]:[1N]$/)).not.toBeInTheDocument();
  });

  it("aligns relation graph operations with the list while keeping edit removed", async () => {
    const handlers = renderGraph({
      allowDeleteRelation: true,
      permissionRequestsEnabled: true,
    });

    fireEvent.click(await screen.findByRole("button", { name: "关系类 客户关系" }));
    const drawer = screen.getByRole("dialog", { name: "关系类详情" });
    expect(
      within(drawer).getByRole("row", { name: detailRow("起点对象类 销售订单") }),
    ).toBeInTheDocument();
    expect(
      within(drawer).getByRole("row", { name: detailRow("终点对象类 客户") }),
    ).toBeInTheDocument();
    expect(within(drawer).getByText("描述")).toBeInTheDocument();
    expect(within(drawer).queryByText("业务定义")).not.toBeInTheDocument();
    expect(within(drawer).getByRole("button", { name: "申请权限" })).toHaveAttribute(
      "data-resource-id",
      "network-1/order-customer",
    );
    expect(within(drawer).getByRole("button", { name: "映射配置" })).toBeInTheDocument();
    expect(within(drawer).getByRole("button", { name: "配置权限" })).toBeInTheDocument();
    expect(within(drawer).getByRole("button", { name: /删\s*除/ })).toBeInTheDocument();

    fireEvent.click(within(drawer).getByRole("button", { name: "映射配置" }));
    expect(handlers.onOpenRelationMapping).toHaveBeenCalledWith(relation);
    fireEvent.click(within(drawer).getByRole("button", { name: "配置权限" }));
    expect(handlers.onAuthorizeRelation).toHaveBeenCalledWith(relation);
    fireEvent.click(within(drawer).getByRole("button", { name: /删\s*除/ }));
    expect(handlers.onDeleteRelation).toHaveBeenCalledWith(relation);

    fireEvent.click(within(drawer).getByRole("button", { name: "详情" }));
    expect(handlers.onOpenRelation).toHaveBeenCalledWith(relation);
    expect(within(drawer).queryByRole("button", { name: /编\s*辑/ })).not.toBeInTheDocument();
  });

  it("opens the current object node drawer and navigates to its details", async () => {
    const handlers = renderGraph();

    fireEvent.click(await screen.findByRole("button", { name: "当前对象类 销售订单" }));
    expect(await screen.findByText("销售订单对象")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "以此对象类为中心" })).not.toBeInTheDocument();
    const drawer = screen.getByRole("dialog", { name: "对象类详情" });
    expect(within(drawer).getByText("描述")).toBeInTheDocument();
    expect(within(drawer).queryByText("业务定义")).not.toBeInTheDocument();
    expect(within(drawer).getByRole("button", { name: /编\s*辑/ })).toBeInTheDocument();
    expect(within(drawer).getByRole("button", { name: "申请权限" })).toHaveAttribute(
      "data-resource-id",
      "network-1/order",
    );
    expect(within(drawer).getByRole("button", { name: "配置权限" })).toBeInTheDocument();
    expect(within(drawer).getByRole("button", { name: /删\s*除/ })).toBeInTheDocument();

    fireEvent.click(within(drawer).getByRole("button", { name: "配置权限" }));
    expect(handlers.onAuthorizeObject).toHaveBeenCalledWith(objectType);
    fireEvent.click(within(drawer).getByRole("button", { name: /删\s*除/ }));
    expect(handlers.onDeleteObject).toHaveBeenCalledWith(objectType);

    fireEvent.click(screen.getByRole("button", { name: "详情" }));
    expect(handlers.onOpenObject).toHaveBeenCalledWith("order");
  });

  it("hides object operations that are not available to the current user", async () => {
    const viewOnlyObject = {
      ...objectType,
      operations: ["view_detail"],
    } as ObjectTypeDetail;
    renderGraph({
      canAuthorizeObject: false,
      canModify: false,
      canRequestObjectPermission: false,
      objectType: viewOnlyObject,
    });

    fireEvent.click(await screen.findByRole("button", { name: "当前对象类 销售订单" }));
    const drawer = screen.getByRole("dialog", { name: "对象类详情" });
    expect(within(drawer).getByRole("button", { name: "详情" })).toBeInTheDocument();
    expect(within(drawer).queryByRole("button", { name: "申请权限" })).not.toBeInTheDocument();
    expect(within(drawer).queryByRole("button", { name: /编\s*辑/ })).not.toBeInTheDocument();
    expect(within(drawer).queryByRole("button", { name: "配置权限" })).not.toBeInTheDocument();
    expect(within(drawer).queryByRole("button", { name: /删\s*除/ })).not.toBeInTheDocument();
  });

  it("can restrict object nodes to detail-only without hiding relation authorization", async () => {
    const handlers = renderGraph({
      allowAuthorizeObject: false,
      allowDeleteRelation: true,
      allowEditObject: false,
    });

    fireEvent.click(await screen.findByRole("button", { name: "当前对象类 销售订单" }));
    let drawer = screen.getByRole("dialog", { name: "对象类详情" });
    expect(within(drawer).getByRole("button", { name: "详情" })).toBeInTheDocument();
    expect(within(drawer).queryByRole("button", { name: /编\s*辑/ })).not.toBeInTheDocument();
    expect(within(drawer).queryByRole("button", { name: "配置权限" })).not.toBeInTheDocument();

    fireEvent.click(within(drawer).getByRole("button", { name: "Close" }));
    fireEvent.click(await screen.findByRole("button", { name: "关系类 客户关系" }));
    drawer = screen.getByRole("dialog", { name: "关系类详情" });
    fireEvent.click(within(drawer).getByRole("button", { name: "配置权限" }));
    expect(handlers.onAuthorizeRelation).toHaveBeenCalledWith(relation);
  });

  it("moves the graph focus immediately when a neighboring object is clicked", async () => {
    const handlers = renderGraph();

    fireEvent.click(await screen.findByRole("button", { name: "对象类 客户" }));

    expect(handlers.onSelectObject).toHaveBeenCalledWith("customer");
    expect(mocks.getObjectType).not.toHaveBeenCalled();
    expect(handlers.onOpenObject).not.toHaveBeenCalled();
  });

  it("keeps the relation label attached to the edge when a neighboring object is moved", async () => {
    renderGraph();

    const relationLabel = await screen.findByRole("button", { name: "关系类 客户关系" });
    const neighborNode = screen.getByRole("button", { name: "对象类 客户" });
    const graph = screen.getByRole("img", { name: "销售订单的对象类关联图谱" });
    vi.spyOn(graph, "getBoundingClientRect").mockReturnValue({
      bottom: 620,
      height: 620,
      left: 0,
      right: 1120,
      top: 0,
      width: 1120,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    const initialLabelPosition = relationLabel.getAttribute("transform");

    fireEvent.pointerDown(neighborNode, { button: 0, clientX: 0, clientY: 0, pointerId: 1 });
    fireEvent.pointerMove(graph, { clientX: 120, clientY: 0, pointerId: 1 });
    fireEvent.pointerUp(graph, { pointerId: 1 });

    expect(relationLabel.getAttribute("transform")).not.toBe(initialLabelPosition);
  });

  it("registers graph wheel zoom as a non-passive native listener", () => {
    const listener = vi.spyOn(SVGSVGElement.prototype, "addEventListener");
    try {
      renderGraph();
      expect(listener).toHaveBeenCalledWith("wheel", expect.any(Function), { passive: false });
    } finally {
      listener.mockRestore();
    }
  });

  it("lays out and pages through the relation types, thirty at a time", async () => {
    const relations = Array.from({ length: 40 }, (_, index) => ({
      ...relation,
      id: `relation-${index + 1}`,
      name: `关系 ${index + 1}`,
      targetObjectTypeId: `target-${index + 1}`,
      targetObjectTypeName: `对象 ${index + 1}`,
    }));
    mocks.listRelations.mockImplementation(
      (_networkId: string, query: { limit: number; offset: number }) =>
        Promise.resolve({
          entries: relations.slice(query.offset, query.offset + query.limit),
          totalCount: relations.length,
        }),
    );
    renderGraph();

    expect(await screen.findByText("40 个关系类")).toBeInTheDocument();
    await screen.findByRole("button", { name: "对象类 对象 30" });
    expect(screen.getByRole("button", { name: "当前对象类 销售订单" })).toHaveAttribute(
      "transform",
      "translate(560 310)",
    );
    const relationPositions = screen
      .getAllByRole("button", { name: /^对象类 对象/ })
      .map((node) => {
        const match = node.getAttribute("transform")?.match(/translate\(([^ ]+) ([^)]+)\)/);
        return { x: Number(match?.[1]), y: Number(match?.[2]) };
      });
    expect(relationPositions).toHaveLength(30);
    [
      { end: 12, radiusX: 470, radiusY: 250, start: 0 },
      { end: 22, radiusX: 350, radiusY: 185, start: 12 },
      { end: 30, radiusX: 235, radiusY: 120, start: 22 },
    ].forEach(({ end, radiusX, radiusY, start }) => {
      relationPositions.slice(start, end).forEach(({ x, y }) => {
        expect(((x - 560) / radiusX) ** 2 + ((y - 310) / radiusY) ** 2).toBeCloseTo(1);
      });
    });
    await expectRelationLabelsDoNotOverlap(30);
    fireEvent.click(document.querySelector(".ant-pagination-next button")!);

    expect(await screen.findByRole("button", { name: "对象类 对象 31" })).toBeInTheDocument();
    expect(mocks.listRelations).toHaveBeenLastCalledWith("network-1", {
      boundObjectTypeId: "order",
      direction: "asc",
      limit: 30,
      offset: 30,
      sort: "name",
    });
    expect(mocks.listRelations).toHaveBeenCalledTimes(2);
  });

  it.each([
    [2, 6],
    [3, 4],
  ])(
    "keeps relation labels separate when %i objects each have %i relation types",
    async (objectCount, relationsPerObject) => {
      const relations = Array.from({ length: objectCount * relationsPerObject }, (_, index) => ({
        ...relation,
        id: `relation-${index + 1}`,
        name: `关系 ${String(index + 1).padStart(2, "0")}`,
        targetObjectTypeId: `target-${Math.floor(index / relationsPerObject) + 1}`,
        targetObjectTypeName: `对象 ${Math.floor(index / relationsPerObject) + 1}`,
      }));
      mocks.listRelations.mockResolvedValue({ entries: relations, totalCount: relations.length });
      renderGraph();

      await screen.findByRole("button", { name: "关系类 关系 01" });
      await expectRelationLabelsDoNotOverlap(relations.length);
    },
  );

  it("keeps the current object and shows a lightweight empty hint", async () => {
    mocks.listRelations.mockResolvedValue({ entries: [], totalCount: 0 });
    renderGraph();

    expect(await screen.findByText("当前对象类暂无关联关系")).toHaveAttribute("role", "status");
    const current = screen.getByRole("button", { name: "当前对象类 销售订单" });
    expect(current.querySelector("circle")).toHaveStyle({ fill: "#d4380d" });
  });

  it("shows a retryable error without presenting a failed request as empty data", async () => {
    mocks.listRelations.mockRejectedValueOnce(new Error("关系类服务不可用"));
    renderGraph();

    expect(await screen.findByText("关联资源加载失败")).toBeInTheDocument();
    expect(screen.getByText("关系类服务不可用")).toBeInTheDocument();
    expect(screen.queryByText("当前对象类暂无关联关系")).not.toBeInTheDocument();

    mocks.listRelations.mockResolvedValue({ entries: [], totalCount: 0 });
    fireEvent.click(screen.getByRole("button", { name: /重\s*试/ }));

    expect(await screen.findByText("当前对象类暂无关联关系")).toBeInTheDocument();
    expect(screen.queryByText("关联资源加载失败")).not.toBeInTheDocument();
  });

  it("restores a selected relation after returning to the graph and reports it", async () => {
    const handlers = renderGraph({
      initialSelectedResource: { id: "order-customer", kind: "relation" },
    });

    expect(await screen.findByRole("dialog", { name: "关系类详情" })).toBeInTheDocument();
    await waitFor(() =>
      expect(handlers.onSelectedResourceChange).toHaveBeenLastCalledWith({
        kind: "relation",
        value: relation,
      }),
    );
  });

  it("offers object types and relation types only, never action types or metrics", async () => {
    renderGraph();

    await screen.findByRole("button", { name: "关系类 客户关系" });
    expect(screen.queryByText(/对象指标/)).not.toBeInTheDocument();
    expect(screen.queryByText(/行动类/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^展开/ })).not.toBeInTheDocument();
  });

  it("hands the graph to the extension's fuller graph when one is installed", () => {
    registerExtension({
      capability: "dynamic_model",
      id: "full-graph",
      slots: { graphObjectTypeResourceGraph: () => <div>fuller graph</div> },
    });
    renderGraph();

    expect(screen.getByText("fuller graph")).toBeInTheDocument();
    expect(mocks.listRelations).not.toHaveBeenCalled();
  });

  it("reports the selection to keep in the address by identity", () => {
    expect(graphSelectionOfResource({ id: "update-order", kind: "action" })).toEqual({
      id: "update-order",
      kind: "action",
    });
    expect(graphSelectionOfResource({ id: "order-amount", kind: "metric", version: 3 })).toEqual({
      id: "order-amount",
      kind: "metric",
      version: 3,
    });
    expect(graphSelectionOfResource({ kind: "relation", value: relation })).toEqual({
      id: "order-customer",
      kind: "relation",
    });
  });
});
