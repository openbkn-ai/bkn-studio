/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { registerExtension, resetExtensionsForTesting } from "@/framework/extension/registry";
import type { KnowledgeNetworkObjectTypeRecord } from "@/modules/knowledge-network/types/knowledge-network";

const mocks = vi.hoisted(() => ({
  canAuthorize: true,
  confirm: vi.fn(),
  getObjectType: vi.fn(),
  listObjectTypes: vi.fn(),
  modalError: vi.fn(),
  navigate: vi.fn(),
  objectWritable: undefined as ((objectTypeId: string) => boolean) | undefined,
  setSearchParams: vi.fn(),
  success: vi.fn(),
  versioned: false,
  versionView: "running",
  warning: vi.fn(),
}));

const searchParams = new URLSearchParams("view=graph");

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router-dom")>()),
  useNavigate: () => mocks.navigate,
  useSearchParams: () => [searchParams, mocks.setSearchParams],
}));

vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({
    message: { error: vi.fn(), success: mocks.success, warning: mocks.warning },
    modal: { confirm: mocks.confirm, error: mocks.modalError },
  }),
}));

vi.mock("@/framework/entitlement/use-entitlement", () => ({
  useCapability: () => "available",
  useEntitlement: () => ({ edition: "enterprise", extensions: ["object_metrics"] }),
}));

vi.mock("@/framework/runtime/config", () => ({
  getRuntimeConfig: () => ({ currentUser: { isSuperAdmin: false } }),
}));

vi.mock("@/modules/knowledge-network/hooks/useKnowledgeNetworkCanModify", () => ({
  useKnowledgeNetworkCanOperate: () => mocks.canAuthorize,
}));

vi.mock("@/modules/account/services/permission-requests.service", () => ({
  getPermissionRequestProposalPreview: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/modules/knowledge-network/services/object-type.service", () => ({
  getKnowledgeNetworkObjectTypeDetail: mocks.getObjectType,
  listKnowledgeNetworkObjectTypePage: mocks.listObjectTypes,
  listKnowledgeNetworkObjectTypes: () => Promise.resolve([]),
}));

vi.mock("@/modules/knowledge-network/components/object-type/ObjectTypeDeleteModal", () => ({
  ObjectTypeDeleteModal: ({
    objectType,
    onDeleted,
  }: {
    objectType: KnowledgeNetworkObjectTypeRecord;
    onDeleted: () => void;
  }) => (
    <div data-testid="delete-dialog">
      {objectType.id}
      <button onClick={onDeleted} type="button">
        confirm-delete
      </button>
    </div>
  ),
}));

vi.mock("@/modules/knowledge-network/hooks/useKnVersionView", () => ({
  useKnVersioned: () => mocks.versioned,
  useKnVersionView: () => [mocks.versionView, vi.fn()] as const,
}));

vi.mock("@/modules/knowledge-network/components/object-type/ObjectTypeResourceGraph", () => ({
  ObjectTypeResourceGraph: ({
    canAuthorizeObject,
    canRequestObjectPermission,
    networkName,
    objectType,
    objectWritable,
    onAuthorizeObject,
    onDeleteObject,
    onSelectObject,
  }: {
    canAuthorizeObject: boolean;
    canRequestObjectPermission: boolean;
    networkName: string;
    objectType: KnowledgeNetworkObjectTypeRecord;
    objectWritable?: (objectTypeId: string) => boolean;
    onAuthorizeObject: (objectType: KnowledgeNetworkObjectTypeRecord) => void;
    onDeleteObject: (objectType: KnowledgeNetworkObjectTypeRecord) => void;
    onSelectObject: (objectTypeId: string) => void;
  }) => {
    mocks.objectWritable = objectWritable;
    return (
      <div
        data-can-authorize={canAuthorizeObject}
        data-can-request={canRequestObjectPermission}
        data-network-name={networkName}
        data-object-type-id={objectType.id}
        data-testid="object-resource-graph"
      >
        <button onClick={() => onSelectObject("customer")} type="button">
          focus-customer
        </button>
        <button onClick={() => onAuthorizeObject(objectType)} type="button">
          authorize-object
        </button>
        <button onClick={() => onDeleteObject(objectType)} type="button">
          delete-object
        </button>
      </div>
    );
  },
}));

import { ObjectTypeListPanel } from "./ObjectTypeListPanel";

const order = {
  color: "#1677ff",
  conceptGroupIds: [],
  conceptGroupNames: [],
  description: "Sales order",
  hasIndex: true,
  id: "order",
  name: "Order",
  operations: ["view_detail", "delete"],
  tags: [],
  updateTime: "",
  updaterName: "",
} as KnowledgeNetworkObjectTypeRecord;

const customer = {
  ...order,
  id: "customer",
  name: "Customer",
};

const overdue = {
  ...order,
  id: "order_overdue",
  name: "Overdue order",
  tags: ["event"],
};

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

beforeEach(() => {
  searchParams.delete("objectTypeId");
  searchParams.delete("view");
  searchParams.delete("kind");
  mocks.listObjectTypes.mockResolvedValue({ entries: [order], totalCount: 1 });
  mocks.getObjectType.mockResolvedValue(customer);
  mocks.objectWritable = undefined;
  mocks.versioned = false;
  mocks.versionView = "running";
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ObjectTypeListPanel graph view", () => {
  it("exposes the full object name on hover", async () => {
    const longName = "objectName".repeat(15);
    mocks.listObjectTypes.mockResolvedValue({
      entries: [{ ...order, name: longName }],
      totalCount: 1,
    });

    render(
      <ObjectTypeListPanel
        canDelete={false}
        canModify={false}
        networkId="network-1"
        networkName="Sales"
        onDelete={vi.fn()}
      />,
    );

    const name = await screen.findByText(longName);
    expect(name).toHaveAttribute("title", longName);
  });

  it("offers list and graph modes and selects the first visible object for the graph", async () => {
    const onDelete = vi.fn().mockResolvedValue(undefined);
    render(
      <ObjectTypeListPanel
        canDelete
        canModify={false}
        networkId="network-1"
        networkName="Sales"
        onDelete={onDelete}
      />,
    );

    const graph = await screen.findByTestId("object-resource-graph");
    expect(graph.dataset.objectTypeId).toBe("order");
    expect(graph).toHaveAttribute("data-can-authorize", "true");
    expect(graph).toHaveAttribute("data-can-request", "true");
    expect(graph).toHaveAttribute("data-network-name", "Sales");
    expect(screen.getByText("knowledgeNetwork.objectTypeListView")).toBeInTheDocument();
    expect(screen.getByText("knowledgeNetwork.objectTypeGraphView")).toBeInTheDocument();
    expect(
      screen
        .getAllByText(/knowledgeNetwork\.objectType(?:Graph|List)View/)
        .map((element) => element.textContent),
    ).toEqual(["knowledgeNetwork.objectTypeGraphView", "knowledgeNetwork.objectTypeListView"]);
    expect(
      screen.queryByRole("heading", { name: "knowledgeNetwork.objectTypesTitle" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /common\.delete/ })).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: "authorize-object" }));
    expect(mocks.navigate).toHaveBeenCalledWith(
      "/knowledge-network/workspace/network-1/object-types/order/authorization",
      {
        state: {
          knowledgeNetworkReturnTo:
            "/knowledge-network/workspace/network-1/object-types?view=graph&objectTypeId=order&graphResourceKind=object&graphResourceId=order",
        },
      },
    );
    fireEvent.click(screen.getByRole("button", { name: "delete-object" }));
    expect(screen.getByTestId("delete-dialog")).toHaveTextContent("order");
    fireEvent.click(screen.getByRole("button", { name: "confirm-delete" }));
    expect(screen.queryByTestId("delete-dialog")).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("knowledgeNetwork.objectTypeListView"));
    expect(screen.queryByTestId("object-resource-graph")).not.toBeInTheDocument();
    expect(screen.getByText("Order")).toBeInTheDocument();
  });

  it("loads an object outside the current list page when the graph focus changes", async () => {
    render(
      <ObjectTypeListPanel
        canDelete={false}
        canModify={false}
        networkId="network-1"
        networkName="Sales"
        onDelete={vi.fn()}
      />,
    );

    fireEvent.click(
      await screen.findByRole("button", { name: "focus-customer" }, { timeout: 5_000 }),
    );

    await vi.waitFor(() => {
      expect(mocks.getObjectType).toHaveBeenCalledWith("network-1", "customer");
      expect(screen.getByTestId("object-resource-graph").dataset.objectTypeId).toBe("customer");
    });
  });

  it("falls back to the first visible object when the URL object is unavailable", async () => {
    searchParams.set("objectTypeId", "deleted-object");
    mocks.getObjectType.mockResolvedValue(null);

    render(
      <ObjectTypeListPanel
        canDelete={false}
        canModify={false}
        networkId="network-1"
        networkName="Sales"
        onDelete={vi.fn()}
      />,
    );

    await vi.waitFor(() => {
      expect(mocks.getObjectType).toHaveBeenCalledWith("network-1", "deleted-object");
      expect(screen.getByTestId("object-resource-graph").dataset.objectTypeId).toBe("order");
    });
  });

  it("keeps the highlighted object and rendered graph in sync when selecting from the sidebar", async () => {
    mocks.listObjectTypes.mockResolvedValue({ entries: [order, customer], totalCount: 2 });

    render(
      <ObjectTypeListPanel
        canDelete={false}
        canModify={false}
        networkId="network-1"
        networkName="Sales"
        onDelete={vi.fn()}
      />,
    );

    expect((await screen.findByTestId("object-resource-graph")).dataset.objectTypeId).toBe("order");
    fireEvent.click(screen.getByRole("button", { name: "Customer" }));

    await vi.waitFor(() => {
      expect(screen.getByTestId("object-resource-graph").dataset.objectTypeId).toBe("customer");
    });
  });
});

describe("ObjectTypeListPanel without the Dynamic Model", () => {
  beforeEach(() => {
    mocks.listObjectTypes.mockResolvedValue({ entries: [overdue, order], totalCount: 2 });
  });

  const renderPanel = (
    props: { onDelete?: (records: KnowledgeNetworkObjectTypeRecord[]) => Promise<void> } = {},
  ) =>
    render(
      <ObjectTypeListPanel
        canDelete
        canModify
        networkId="network-1"
        networkName="Sales"
        onDelete={props.onDelete ?? vi.fn().mockResolvedValue(undefined)}
      />,
    );

  it("has no event classes: nothing is tagged and every object type is an ordinary one", async () => {
    renderPanel();

    expect(await screen.findByTestId("object-resource-graph")).toBeInTheDocument();
    expect(screen.queryByTestId("event-class-tag")).not.toBeInTheDocument();
    expect(mocks.objectWritable?.("order_overdue")).toBe(true);
    expect(mocks.objectWritable?.("order")).toBe(true);
  });

  it("deletes a tagged-looking object type like any other, never through an event class page", async () => {
    renderPanel();

    await screen.findByTestId("object-resource-graph");
    fireEvent.click(screen.getByRole("button", { name: "delete-object" }));

    expect(screen.getByTestId("delete-dialog")).toHaveTextContent("order_overdue");
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  it("offers no kind filter and asks for every object type", async () => {
    searchParams.set("kind", "event");
    renderPanel();

    await screen.findByTestId("object-resource-graph");
    expect(
      screen.queryByRole("combobox", { name: "knowledgeNetwork.objectTypeKindFilter" }),
    ).not.toBeInTheDocument();
    for (const [, query] of mocks.listObjectTypes.mock.calls as [string, object][]) {
      expect(query).not.toHaveProperty("kind");
      expect(query).not.toHaveProperty("excludeKind");
    }
  });

  it("offers no definition link and leaves no row out of a batch delete in the list", async () => {
    searchParams.set("view", "list");
    renderPanel();

    await screen.findByText("Overdue order");
    expect(
      screen.queryByRole("button", { name: "knowledgeNetwork.eventClasses.openDefinition" }),
    ).not.toBeInTheDocument();
    const eventRow = screen.getByText("Overdue order").closest("tr");
    expect(within(eventRow as HTMLElement).getByRole("checkbox")).toBeEnabled();
  });

  it("deletes several at once and says that their Datasets stay", async () => {
    searchParams.set("view", "list");
    const onDelete = vi.fn().mockResolvedValue(undefined);
    renderPanel({ onDelete });

    await screen.findByText("Overdue order");
    // The first one selects the whole page.
    fireEvent.click(screen.getAllByRole("checkbox")[0]);
    fireEvent.click(screen.getByRole("button", { name: /common\.delete/ }));

    expect(screen.queryByTestId("delete-dialog")).not.toBeInTheDocument();
    const confirmation = mocks.confirm.mock.calls[0]?.[0] as {
      content: ReactElement<{ children: ReactElement<{ objectTypes?: unknown }>[] }>;
      onOk: () => Promise<void>;
    };
    expect(confirmation.content.props.children[1].props.objectTypes).toEqual([overdue, order]);
    await act(() => confirmation.onOk());
    expect(onDelete).toHaveBeenCalledWith([overdue, order]);
  });
});

describe("ObjectTypeListPanel with event classes", () => {
  beforeEach(() => {
    resetExtensionsForTesting();
    registerExtension({
      capability: "dynamic_model",
      id: "event-classes-test",
      slots: {
        useObjectTypeEventClasses: () => ({
          byClassId: new Map([["order_overdue", {}]]),
          loading: false,
        }),
      },
    });
    mocks.listObjectTypes.mockResolvedValue({ entries: [overdue, order], totalCount: 2 });
  });

  afterEach(() => {
    resetExtensionsForTesting();
  });

  const renderPanel = () =>
    render(
      <ObjectTypeListPanel
        canDelete
        canModify
        networkId="network-1"
        networkName="Sales"
        onDelete={vi.fn().mockResolvedValue(undefined)}
      />,
    );

  it("lists only the event classes once the kind filter asks for them, and keeps it in the URL", async () => {
    searchParams.set("view", "list");
    renderPanel();
    await screen.findByText("Overdue order");

    fireEvent.mouseDown(
      screen.getByRole("combobox", { name: "knowledgeNetwork.objectTypeKindFilter" }),
    );
    fireEvent.click(await screen.findByTitle("knowledgeNetwork.objectTypeKindEvent"));

    await vi.waitFor(() =>
      expect(mocks.listObjectTypes).toHaveBeenLastCalledWith(
        "network-1",
        expect.objectContaining({ kind: "event", offset: 0 }),
      ),
    );
    const written = mocks.setSearchParams.mock.calls.at(-1)?.[0] as URLSearchParams;
    expect(written.get("kind")).toBe("event");
  });

  it("leaves the event classes out when the URL asks for the plain object types", async () => {
    searchParams.set("kind", "object");
    renderPanel();

    await vi.waitFor(() =>
      expect(mocks.listObjectTypes).toHaveBeenCalledWith(
        "network-1",
        expect.objectContaining({ excludeKind: "event" }),
      ),
    );
    expect(mocks.listObjectTypes.mock.calls[0]?.[1]).not.toHaveProperty("kind");
    expect(
      screen.getByRole("combobox", { name: "knowledgeNetwork.objectTypeKindFilter" }),
    ).toBeInTheDocument();
  });
});
