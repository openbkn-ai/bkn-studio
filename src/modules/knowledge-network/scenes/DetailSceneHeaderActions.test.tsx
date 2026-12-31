/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runClientAction, shown } from "@/shared/assistant/registry";

type SetSearchParams = (
  next: URLSearchParams | ((current: URLSearchParams) => URLSearchParams),
  options?: { replace?: boolean },
) => void;

const mocks = vi.hoisted(() => ({
  extensions: { current: ["perm_object_level"] },
  getPermissionRequestProposalPreview: vi.fn(),
  getKnowledgeNetwork: vi.fn(),
  getKnowledgeNetworkObjectTypeDetail: vi.fn(),
  getKnowledgeNetworkRelationTypeDetail: vi.fn(),
  getObjectTypeSampleData: vi.fn(),
  queryObjectTypeInstances: vi.fn(),
  listKnowledgeNetworkObjectTypes: vi.fn(),
  listKnowledgeNetworkRelationTypePage: vi.fn(),
  listKnowledgeNetworkRelationTypes: vi.fn(),
  locationState: {
    current: null as { knowledgeNetworkReturnTo: string } | null,
  },
  navigate: vi.fn(),
  routeParams: {
    current: {},
  },
  searchParams: {
    current: "",
  },
  setSearchParams: vi.fn<SetSearchParams>(),
}));

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({
    t: (key: string, options?: { objectTypeName?: string }) =>
      options?.objectTypeName &&
      (key === "knowledgeNetwork.actionRelationCurrentCondition" ||
        key === "knowledgeNetwork.actionRelationOtherCondition")
        ? `${key}:${options.objectTypeName}`
        : key,
  }),
}));

vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router-dom")>()),
  useLocation: () => ({ state: mocks.locationState.current }),
  useNavigate: () => mocks.navigate,
  useParams: () => mocks.routeParams.current,
  useSearchParams: () => [new URLSearchParams(mocks.searchParams.current), mocks.setSearchParams],
}));

vi.mock("@/modules/knowledge-network/components/shared/ResourcePermissionRequestAction", () => ({
  ResourcePermissionRequestAction: ({
    initialOperations,
    initialProposalKind,
    initialPropertyNames,
    initialReason,
    onOpenChange,
    open,
    resourceName,
  }: {
    initialOperations?: string[];
    initialProposalKind?: string;
    initialPropertyNames?: string[];
    initialReason?: string;
    onOpenChange?: (open: boolean) => void;
    open?: boolean;
    resourceName: string;
  }) => (
    <button
      data-open={String(open)}
      data-operations={initialOperations?.join(",")}
      data-proposal-kind={initialProposalKind}
      data-properties={initialPropertyNames?.join(",")}
      data-reason={initialReason}
      data-resource-name={resourceName}
      data-testid="permission-request-action"
      onClick={() => onOpenChange?.(false)}
    >
      permission-request-action
    </button>
  ),
}));

vi.mock("@/framework/context/use-runtime-config", () => ({
  useRuntimeConfig: () => ({ currentUser: { permissions: [] } }),
}));

vi.mock("@/framework/runtime/config", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/framework/runtime/config")>()),
  getRuntimeConfig: () => ({ currentUser: { isSuperAdmin: false } }),
}));

vi.mock("@/framework/entitlement/use-entitlement", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/framework/entitlement/use-entitlement")>()),
  useCapability: () => "available",
  useEntitlement: () => ({
    capabilities: ["perm_object_level"],
    edition: "enterprise",
    extensions: mocks.extensions.current,
    licensed: true,
    limits: {},
    state: "valid",
  }),
}));

vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({
    message: { success: vi.fn() },
    modal: { confirm: vi.fn() },
    runtimeConfig: { currentUser: { permissions: [] } },
  }),
}));

vi.mock("@/modules/account/services/permission-requests.service", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/modules/account/services/permission-requests.service")
  >()),
  getPermissionRequestProposalPreview: mocks.getPermissionRequestProposalPreview,
}));

vi.mock("@/modules/knowledge-network/hooks/useAccountDirectory", () => ({
  useResolvedUpdaterName: (name?: string) => name || "--",
}));

vi.mock("@/modules/knowledge-network/hooks/useKnowledgeNetworkCanModify", () => ({
  useKnowledgeNetworkCanOperate: () => true,
}));

vi.mock(
  "@/modules/knowledge-network/components/object-type/useObjectTypePropertyTableState",
  () => ({
    useObjectTypePropertyTableState: () => ({
      columnVisibility: {},
      handleColumnConfigChange: vi.fn(),
      handleTableChange: vi.fn(),
      storageScope: "test",
      tableColumns: [],
    }),
  }),
);

vi.mock("@/modules/knowledge-network/services/knowledge-network.service", () => ({
  deleteKnowledgeNetworkObjectType: vi.fn(),
  deleteKnowledgeNetworkRelationType: vi.fn(),
  getKnowledgeNetwork: mocks.getKnowledgeNetwork,
  getKnowledgeNetworkObjectTypeDetail: mocks.getKnowledgeNetworkObjectTypeDetail,
  getKnowledgeNetworkRelationTypeDetail: mocks.getKnowledgeNetworkRelationTypeDetail,
  getObjectTypeDeletionImpact: () => Promise.resolve({ actionTypes: [], relationTypes: [] }),
  getObjectTypeSampleData: mocks.getObjectTypeSampleData,
  normalizeSampleRows: (rows: unknown) => rows,
  queryObjectTypeInstances: mocks.queryObjectTypeInstances,
  listKnowledgeNetworkObjectTypes: mocks.listKnowledgeNetworkObjectTypes,
  listKnowledgeNetworkRelationTypePage: mocks.listKnowledgeNetworkRelationTypePage,
  listKnowledgeNetworkRelationTypes: mocks.listKnowledgeNetworkRelationTypes,
}));

vi.mock("@/modules/knowledge-network/services/relation-type.service", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/modules/knowledge-network/services/relation-type.service")
  >()),
  getKnowledgeNetworkRelationTypeDetail: mocks.getKnowledgeNetworkRelationTypeDetail,
}));

vi.mock(
  "@/modules/knowledge-network/components/shared/KnowledgeNetworkResourceConfigShell",
  () => ({
    KnowledgeNetworkResourceConfigShell: ({
      actions,
      children,
      loading = false,
      onBack,
      title,
    }: {
      actions?: ReactNode;
      children?: ReactNode;
      loading?: boolean;
      onBack?: () => void;
      title: ReactNode;
    }) => (
      <div data-loading={String(loading)} data-testid="detail-shell">
        <div data-testid="detail-title">{title}</div>
        <div data-testid="detail-header-actions">{actions}</div>
        <button onClick={onBack} type="button">
          back
        </button>
        {mocks.searchParams.current ? <div data-testid="detail-content">{children}</div> : null}
      </div>
    ),
  }),
);

import { ObjectTypeDetailScene } from "./ObjectTypeDetailScene";
import { RelationTypeDetailScene } from "./RelationTypeDetailScene";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listKnowledgeNetworkObjectTypes.mockResolvedValue([]);
  mocks.listKnowledgeNetworkRelationTypePage.mockResolvedValue({ entries: [], totalCount: 0 });
  mocks.listKnowledgeNetworkRelationTypes.mockResolvedValue([]);
  mocks.getObjectTypeSampleData.mockResolvedValue({ columns: [], rows: [] });
  mocks.getKnowledgeNetwork.mockResolvedValue({ id: "network-1", name: "Customer network" });
  mocks.locationState.current = null;
  mocks.searchParams.current = "";
  mocks.setSearchParams.mockReset();
  mocks.extensions.current = ["perm_object_level"];
  mocks.getPermissionRequestProposalPreview.mockResolvedValue({});
});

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

describe("knowledge network detail scene headers", () => {
  it("shows object type operations granted by the detail record", async () => {
    const graphReturnTo =
      "/knowledge-network/workspace/network-1/object-types?view=graph&objectTypeId=object-1&graphResourceKind=object&graphResourceId=object-1";
    mocks.locationState.current = { knowledgeNetworkReturnTo: graphReturnTo };
    mocks.routeParams.current = { networkId: "network-1", objectTypeId: "object-1" };
    mocks.getKnowledgeNetworkObjectTypeDetail.mockResolvedValue({
      color: "#126ee3",
      conceptGroupIds: [],
      conceptGroupNames: [],
      dataProperties: [],
      description: "Object description",
      displayKey: "",
      hasIndex: false,
      id: "object-1",
      incrementalKey: "",
      logicProperties: [],
      name: "Order",
      operations: ["view_detail", "modify", "delete"],
      primaryKeys: [],
      tags: [],
      updateTime: "2026-08-20 16:09:36",
      updaterName: "admin",
    });

    render(<ObjectTypeDetailScene />);

    expect(screen.getByTestId("detail-shell").dataset.loading).toBe("true");
    expect(await screen.findByText("Order")).not.toBeNull();
    expect(screen.getByTestId("detail-shell").dataset.loading).toBe("false");
    expect(await screen.findByText("common.edit")).not.toBeNull();
    expect(screen.getByText("knowledgeNetwork.propertyAuthorizationAction")).not.toBeNull();
    expect(screen.getByText("common.delete")).not.toBeNull();

    fireEvent.click(screen.getByText("common.edit"));
    expect(mocks.navigate).toHaveBeenCalledWith(
      "/knowledge-network/workspace/network-1/object-types/object-1/edit",
      {
        state: {
          knowledgeNetworkReturnTo: graphReturnTo,
        },
      },
    );

    fireEvent.click(screen.getByText("knowledgeNetwork.propertyAuthorizationAction"));
    expect(mocks.navigate).toHaveBeenCalledWith(
      "/knowledge-network/workspace/network-1/object-types/object-1/authorization",
      {
        state: {
          knowledgeNetworkReturnTo: graphReturnTo,
        },
      },
    );

    fireEvent.click(screen.getByText("common.delete"));
    expect(await screen.findByText("knowledgeNetwork.objectTypeDeletion.title")).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "back" }));
    expect(mocks.navigate).toHaveBeenCalledWith(graphReturnTo);
  });

  it("offers an object type's edit and delete at once and has no event class, metric or action sections", async () => {
    mocks.routeParams.current = { networkId: "network-1", objectTypeId: "object-1" };
    mocks.searchParams.current = "?tab=related&relatedSection=actions";
    vi.stubGlobal(
      "matchMedia",
      vi.fn().mockImplementation((query: string) => ({
        addEventListener: vi.fn(),
        addListener: vi.fn(),
        dispatchEvent: vi.fn(),
        matches: false,
        media: query,
        onchange: null,
        removeEventListener: vi.fn(),
        removeListener: vi.fn(),
      })),
    );
    mocks.getKnowledgeNetworkObjectTypeDetail.mockResolvedValue({
      color: "#126ee3",
      conceptGroupIds: [],
      conceptGroupNames: [],
      dataProperties: [],
      description: "",
      displayKey: "",
      hasIndex: false,
      id: "object-1",
      incrementalKey: "",
      logicProperties: [],
      name: "Overdue order",
      operations: ["view_detail", "modify", "delete"],
      primaryKeys: [],
      tags: [],
      updateTime: "2026-08-20 16:09:36",
      updaterName: "admin",
    });

    render(<ObjectTypeDetailScene />);

    expect(await screen.findByText("common.edit")).not.toBeNull();
    expect(screen.getByText("common.delete")).not.toBeNull();
    // A requested section only an extension offers falls back to the relations.
    expect(
      await screen.findByText("knowledgeNetwork.objectTypeRelatedRelationsDescription"),
    ).not.toBeNull();
    expect(screen.queryByText("knowledgeNetwork.objectTypeDetailRelatedSectionActions")).toBeNull();
    expect(screen.queryByText("knowledgeNetwork.objectTypeDetailRelatedSectionMetrics")).toBeNull();
    expect(screen.queryByText("knowledgeNetwork.eventClasses.subject.section")).toBeNull();
  });

  it("opens the permission request dialog from the requestPermission query and clears it on close", async () => {
    mocks.routeParams.current = { networkId: "network-1", objectTypeId: "object-1" };
    mocks.searchParams.current = "requestPermission=1&operations=query_data&reason=Need%20access";
    mocks.getKnowledgeNetworkObjectTypeDetail.mockResolvedValue({
      color: "#126ee3",
      conceptGroupIds: [],
      conceptGroupNames: [],
      dataProperties: [],
      description: "Object description",
      displayKey: "",
      hasIndex: false,
      id: "object-1",
      incrementalKey: "",
      logicProperties: [],
      name: "Order",
      operations: [],
      primaryKeys: [],
      tags: [],
      updateTime: "2026-08-20 16:09:36",
      updaterName: "admin",
    });

    render(<ObjectTypeDetailScene />);

    const action = await screen.findByTestId("permission-request-action");
    await vi.waitFor(() => expect(action.dataset.open).toBe("true"));
    expect(action.dataset.proposalKind).toBe("grant");

    fireEvent.click(action);
    const [update, options] = mocks.setSearchParams.mock.calls.at(-1) ?? [];
    expect(options).toEqual({ replace: true });
    expect(update).toBeTypeOf("function");
    const nextParams = (update as (current: URLSearchParams) => URLSearchParams)(
      new URLSearchParams("requestPermission=1&operations=query_data&reason=Need%20access"),
    );
    expect(nextParams.has("requestPermission")).toBe(false);
    expect(nextParams.has("operations")).toBe(false);
    expect(nextParams.has("reason")).toBe(false);
  });

  it.each([
    ["2", "row_filter"],
    ["3", "property_grants"],
  ])("selects %s from the requestPermission query", async (target, proposalKind) => {
    mocks.routeParams.current = { networkId: "network-1", objectTypeId: "object-1" };
    mocks.searchParams.current = `requestPermission=${target}`;
    mocks.getKnowledgeNetworkObjectTypeDetail.mockResolvedValue({
      color: "#126ee3",
      conceptGroupIds: [],
      conceptGroupNames: [],
      dataProperties: [],
      description: "Object description",
      displayKey: "",
      hasIndex: false,
      id: "object-1",
      incrementalKey: "",
      logicProperties: [],
      name: "Order",
      operations: [],
      primaryKeys: [],
      tags: [],
      updateTime: "2026-08-20 16:09:36",
      updaterName: "admin",
    });

    render(<ObjectTypeDetailScene />);

    const action = await screen.findByTestId("permission-request-action");
    await vi.waitFor(() => expect(action.dataset.open).toBe("true"));
    expect(action.dataset.proposalKind).toBe(proposalKind);
  });

  it.each([
    [
      "says the permissions are already held when nothing is left to request",
      ["perm_object_level"],
      "knowledgeNetwork.objectTypePermissionRequestAlreadyGranted",
    ],
    [
      "says this edition offers no permission requests",
      [],
      "knowledgeNetwork.objectTypePermissionRequestUnavailable",
    ],
  ])("%s when a requestPermission link cannot open the dialog", async (_name, extensions, text) => {
    mocks.routeParams.current = { networkId: "network-1", objectTypeId: "object-1" };
    mocks.searchParams.current = "requestPermission=1&operations=query_data";
    mocks.extensions.current = extensions;
    mocks.getKnowledgeNetworkObjectTypeDetail.mockResolvedValue({
      color: "#126ee3",
      conceptGroupIds: [],
      conceptGroupNames: [],
      dataProperties: [],
      description: "Object description",
      displayKey: "",
      hasIndex: false,
      id: "object-1",
      incrementalKey: "",
      logicProperties: [],
      name: "Order",
      operations: ["view_detail", "modify", "delete", "query_data"],
      primaryKeys: [],
      tags: [],
      updateTime: "2026-08-20 16:09:36",
      updaterName: "admin",
    });

    render(<ObjectTypeDetailScene />);

    const notice = await screen.findByText(text);
    expect(screen.queryByTestId("permission-request-action")).toBeNull();
    fireEvent.click(within(notice.closest(".ant-alert") as HTMLElement).getByRole("button"));
    const [update, options] = mocks.setSearchParams.mock.calls.at(-1) ?? [];
    expect(options).toEqual({ replace: true });
    const nextParams = (update as (current: URLSearchParams) => URLSearchParams)(
      new URLSearchParams("tab=overview&requestPermission=1&operations=query_data"),
    );
    expect(nextParams.toString()).toBe("tab=overview");
  });

  it("does not claim the permissions are held when the request scope check fails", async () => {
    mocks.routeParams.current = { networkId: "network-1", objectTypeId: "object-1" };
    mocks.searchParams.current = "requestPermission=3&properties=phone";
    mocks.getPermissionRequestProposalPreview.mockRejectedValue(new Error("preview failed"));
    mocks.getKnowledgeNetworkObjectTypeDetail.mockResolvedValue({
      color: "#126ee3",
      conceptGroupIds: [],
      conceptGroupNames: [],
      dataProperties: [],
      description: "Object description",
      displayKey: "",
      hasIndex: false,
      id: "object-1",
      incrementalKey: "",
      logicProperties: [],
      name: "Order",
      operations: ["view_detail", "modify", "delete", "query_data"],
      primaryKeys: [],
      tags: [],
      updateTime: "2026-08-20 16:09:36",
      updaterName: "admin",
    });

    render(<ObjectTypeDetailScene />);

    expect(await screen.findByText("Order")).not.toBeNull();
    await vi.waitFor(() => expect(mocks.getPermissionRequestProposalPreview).toHaveBeenCalled());
    await Promise.resolve();
    expect(
      screen.queryByText("knowledgeNetwork.objectTypePermissionRequestAlreadyGranted"),
    ).toBeNull();
  });

  it("does not say anything while the request scope is still loading", async () => {
    mocks.routeParams.current = { networkId: "network-1", objectTypeId: "object-1" };
    mocks.searchParams.current = "requestPermission=3&properties=phone";
    mocks.getPermissionRequestProposalPreview.mockReturnValue(new Promise(() => {}));
    mocks.getKnowledgeNetworkObjectTypeDetail.mockResolvedValue({
      color: "#126ee3",
      conceptGroupIds: [],
      conceptGroupNames: [],
      dataProperties: [],
      description: "Object description",
      displayKey: "",
      hasIndex: false,
      id: "object-1",
      incrementalKey: "",
      logicProperties: [],
      name: "Order",
      operations: ["view_detail", "modify", "delete", "query_data"],
      primaryKeys: [],
      tags: [],
      updateTime: "2026-08-20 16:09:36",
      updaterName: "admin",
    });

    render(<ObjectTypeDetailScene />);

    expect(await screen.findByText("Order")).not.toBeNull();
    await vi.waitFor(() => expect(mocks.getPermissionRequestProposalPreview).toHaveBeenCalled());
    expect(
      screen.queryByText("knowledgeNetwork.objectTypePermissionRequestAlreadyGranted"),
    ).toBeNull();
  });

  it("prefills agent-provided operations, properties, and reason", async () => {
    mocks.routeParams.current = { networkId: "network-1", objectTypeId: "object-1" };
    mocks.searchParams.current =
      "requestPermission=3&operations=query_data,view_detail&properties=phone,id_card&reason=Need%20identity%20verification";
    mocks.getKnowledgeNetworkObjectTypeDetail.mockResolvedValue({
      color: "#126ee3",
      conceptGroupIds: [],
      conceptGroupNames: [],
      dataProperties: [],
      description: "Object description",
      displayKey: "",
      hasIndex: false,
      id: "object-1",
      incrementalKey: "",
      logicProperties: [],
      name: "Order",
      operations: [],
      primaryKeys: [],
      tags: [],
      updateTime: "2026-08-20 16:09:36",
      updaterName: "admin",
    });

    render(<ObjectTypeDetailScene />);

    const action = await screen.findByTestId("permission-request-action");
    await vi.waitFor(() => expect(action.dataset.open).toBe("true"));
    expect(action.dataset.operations).toBe("query_data,view_detail");
    expect(action.dataset.properties).toBe("phone,id_card");
    expect(action.dataset.reason).toBe("Need identity verification");
    expect(action.dataset.resourceName).toBe("Customer network / Order");
  });

  it("shows a fail-closed proxy dependency error and retries the sample request", async () => {
    mocks.routeParams.current = { networkId: "network-1", objectTypeId: "object-1" };
    mocks.searchParams.current = "tab=data";
    mocks.getKnowledgeNetworkObjectTypeDetail.mockResolvedValue({
      color: "#126ee3",
      conceptGroupIds: [],
      conceptGroupNames: [],
      dataProperties: [{ displayName: "Order ID", name: "order_id", type: "string" }],
      dataSource: { id: "resource-1", name: "Orders", type: "resource" },
      description: "Object description",
      displayKey: "",
      hasIndex: false,
      id: "object-1",
      incrementalKey: "",
      logicProperties: [],
      name: "Order",
      operations: ["view_detail", "query_data"],
      primaryKeys: [],
      tags: [],
      updateTime: "2026-08-20 16:09:36",
      updaterName: "admin",
    });
    mocks.getObjectTypeSampleData
      .mockRejectedValueOnce({
        isAxiosError: true,
        response: {
          data: {
            description: "internal dependency detail",
            error_code: "OntologyQuery.InternalError.CheckPermissionFailed",
            error_details: "managed-proxy-1 cannot read resource-1",
          },
          status: 503,
        },
      })
      .mockResolvedValueOnce({ columns: [], rows: [] });

    render(<ObjectTypeDetailScene />);

    expect(
      await screen.findByText("knowledgeNetwork.objectTypeProxyReadUnavailable"),
    ).not.toBeNull();
    expect(screen.queryByText("managed-proxy-1 cannot read resource-1")).toBeNull();

    fireEvent.click(screen.getByText("common.retry"));

    await vi.waitFor(() => {
      expect(mocks.getObjectTypeSampleData).toHaveBeenCalledTimes(2);
    });
  });

  it("does not request sample rows when object type operations omit query_data", async () => {
    mocks.routeParams.current = { networkId: "network-1", objectTypeId: "object-1" };
    mocks.searchParams.current = "tab=data";
    mocks.getKnowledgeNetworkObjectTypeDetail.mockResolvedValue({
      color: "#126ee3",
      conceptGroupIds: [],
      conceptGroupNames: [],
      dataProperties: [{ displayName: "Order ID", name: "order_id", type: "string" }],
      dataSource: { id: "resource-1", name: "Orders", type: "resource" },
      description: "Object description",
      displayKey: "",
      hasIndex: false,
      id: "object-1",
      incrementalKey: "",
      logicProperties: [],
      name: "Order",
      operations: ["view_detail"],
      primaryKeys: [],
      tags: [],
      updateTime: "2026-08-20 16:09:36",
      updaterName: "admin",
    });

    render(<ObjectTypeDetailScene />);

    expect(await screen.findByText("knowledgeNetwork.objectTypeProxyReadForbidden")).not.toBeNull();
    expect(mocks.getObjectTypeSampleData).not.toHaveBeenCalled();
  });

  it("shows a readable backend description for an unknown sample-data failure", async () => {
    mocks.routeParams.current = { networkId: "network-1", objectTypeId: "object-1" };
    mocks.searchParams.current = "tab=data";
    mocks.getKnowledgeNetworkObjectTypeDetail.mockResolvedValue({
      color: "#126ee3",
      conceptGroupIds: [],
      conceptGroupNames: [],
      dataProperties: [],
      dataSource: { id: "resource-1", name: "Orders", type: "resource" },
      description: "",
      displayKey: "",
      hasIndex: false,
      id: "object-1",
      incrementalKey: "",
      logicProperties: [],
      name: "Order",
      operations: ["view_detail", "query_data"],
      primaryKeys: [],
      tags: [],
      updateTime: "2026-08-20 16:09:36",
      updaterName: "admin",
    });
    mocks.getObjectTypeSampleData.mockRejectedValue({
      isAxiosError: true,
      response: {
        data: {
          description: "The selected data view cannot be queried",
          error_code: "DataView.QueryFailed",
          error_details: "internal query plan",
        },
        status: 500,
      },
    });

    render(<ObjectTypeDetailScene />);

    expect(await screen.findByText("knowledgeNetwork.objectTypeProxyReadUnknown")).not.toBeNull();
    expect(screen.getByText("The selected data view cannot be queried")).not.toBeNull();
    expect(screen.queryByText("internal query plan")).toBeNull();
  });

  it("distinguishes managed-proxy permission denial from caller permission denial", async () => {
    mocks.routeParams.current = { networkId: "network-1", objectTypeId: "object-1" };
    mocks.searchParams.current = "tab=data";
    mocks.getKnowledgeNetworkObjectTypeDetail.mockResolvedValue({
      color: "#126ee3",
      conceptGroupIds: [],
      conceptGroupNames: [],
      dataProperties: [],
      dataSource: { id: "resource-1", name: "Orders", type: "resource" },
      description: "",
      displayKey: "",
      hasIndex: false,
      id: "object-1",
      incrementalKey: "",
      logicProperties: [],
      name: "Order",
      operations: ["view_detail", "query_data"],
      primaryKeys: [],
      tags: [],
      updateTime: "2026-08-20 16:09:36",
      updaterName: "admin",
    });
    mocks.getObjectTypeSampleData.mockRejectedValue({
      isAxiosError: true,
      response: {
        data: {
          error_code: "OntologyQuery.Proxy.PermissionDenied",
          error_details: "proxy-orders lacks resource-1",
        },
        status: 403,
      },
    });

    render(<ObjectTypeDetailScene />);

    expect(
      await screen.findByText("knowledgeNetwork.objectTypeProxyReadProxyPermissionDenied"),
    ).not.toBeNull();
    expect(screen.queryByText("proxy-orders lacks resource-1")).toBeNull();
    expect(screen.queryByText("knowledgeNetwork.objectTypeProxyReadForbidden")).toBeNull();
  });

  it("shows relation type operations granted by the detail record", async () => {
    const graphReturnTo =
      "/knowledge-network/workspace/network-1/relation-types?objectTypeId=object-1&graphResourceKind=relation&graphResourceId=relation-1";
    mocks.locationState.current = { knowledgeNetworkReturnTo: graphReturnTo };
    mocks.routeParams.current = { networkId: "network-1", relationTypeId: "relation-1" };
    mocks.getKnowledgeNetworkRelationTypeDetail.mockResolvedValue({
      color: "#126ee3",
      description: "Relation description",
      id: "relation-1",
      mappingMode: "direct",
      name: "Contains",
      operations: ["view_detail", "modify", "delete"],
      propertyMappings: [],
      resourceMappings: [],
      sourceObjectTypeId: "object-1",
      sourceObjectTypeName: "Order",
      tags: [],
      targetObjectTypeId: "object-2",
      targetObjectTypeName: "Item",
      updateTime: "2026-08-20 16:09:36",
      updaterName: "admin",
    });

    render(<RelationTypeDetailScene />);

    expect(screen.getByTestId("detail-shell").dataset.loading).toBe("true");
    expect(await screen.findByText("Contains")).not.toBeNull();
    expect(screen.getByTestId("detail-shell").dataset.loading).toBe("false");
    expect(screen.getByText("common.edit")).not.toBeNull();
    expect(screen.getByText("knowledgeNetwork.relationTypeMappingEntry")).not.toBeNull();
    expect(screen.getByText("knowledgeNetwork.authorizeAction")).not.toBeNull();
    expect(screen.getByText("common.delete")).not.toBeNull();

    fireEvent.click(screen.getByText("knowledgeNetwork.relationTypeMappingEntry"));
    expect(mocks.navigate).toHaveBeenCalledWith(
      "/knowledge-network/workspace/network-1/relation-types/relation-1/mapping",
      {
        state: {
          knowledgeNetworkReturnTo: graphReturnTo,
        },
      },
    );

    fireEvent.click(screen.getByRole("button", { name: "back" }));
    expect(mocks.navigate).toHaveBeenCalledWith(graphReturnTo);
  });

  it("reuses relation details in a read-only host with the host's close action", async () => {
    const onBack = vi.fn();
    mocks.getKnowledgeNetworkRelationTypeDetail.mockResolvedValue({
      id: "embedded-relation",
      name: "Contains",
      operations: ["view_detail", "modify", "delete", "authorize"],
      mappingMode: "direct",
      propertyMappings: [],
      resourceMappings: [],
      sourceObjectTypeName: "Order",
      targetObjectTypeName: "Item",
      tags: [],
    });
    render(
      <RelationTypeDetailScene
        embedded={{
          networkId: "host-network",
          definitionId: "embedded-relation",
          readOnly: true,
          returnTo: "/host",
          onBack,
          onDeleted: vi.fn(),
          onOpenRelated: vi.fn(),
        }}
      />,
    );
    expect(await screen.findByText("Contains")).not.toBeNull();
    expect(mocks.getKnowledgeNetworkRelationTypeDetail).toHaveBeenCalledWith(
      "host-network",
      "embedded-relation",
    );
    expect(screen.queryByText("common.edit")).toBeNull();
    expect(screen.queryByText("knowledgeNetwork.relationTypeMappingEntry")).toBeNull();
    expect(screen.queryByText("common.delete")).toBeNull();
    expect(screen.getByText("knowledgeNetwork.authorizeAction")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "back" }));
    expect(onBack).toHaveBeenCalledOnce();
  });

  it("lets the assistant filter the previewed instances by a property", async () => {
    vi.stubGlobal("matchMedia", () => ({
      addEventListener: vi.fn(),
      addListener: vi.fn(),
      matches: false,
      removeEventListener: vi.fn(),
      removeListener: vi.fn(),
    }));
    mocks.routeParams.current = { networkId: "network-1", objectTypeId: "object-1" };
    mocks.searchParams.current = "tab=data";
    mocks.getKnowledgeNetworkObjectTypeDetail.mockResolvedValue({
      color: "#126ee3",
      conceptGroupIds: [],
      conceptGroupNames: [],
      dataProperties: [{ displayName: "Amount", name: "amount", type: "integer" }],
      dataSource: { id: "resource-1", name: "Orders", type: "resource" },
      description: "",
      displayKey: "",
      hasIndex: false,
      id: "object-1",
      incrementalKey: "",
      logicProperties: [],
      name: "Order",
      operations: ["view_detail", "query_data"],
      primaryKeys: [],
      tags: [],
      updateTime: "2026-08-20 16:09:36",
      updaterName: "admin",
    });
    mocks.getObjectTypeSampleData.mockResolvedValue({
      columns: [{ dataIndex: "amount", title: "Amount" }],
      rows: [{ amount: 9 }, { amount: 120 }],
    });
    // 500 is not among the sample rows: only the server knows it.
    mocks.queryObjectTypeInstances.mockResolvedValue({ rows: [{ amount: 500 }], total: 240 });
    render(<ObjectTypeDetailScene />);
    expect(await screen.findByText("120")).not.toBeNull();
    expect(screen.getByText("9")).not.toBeNull();

    await act(() =>
      runPageAction("filter_instances", { property: "Amount", operator: ">", value: "10" }),
    );

    expect(await screen.findByText("500")).not.toBeNull();
    expect(screen.getByText(/Amount > 10/)).not.toBeNull();
    expect(screen.queryByText("9")).toBeNull();
    expect(mocks.queryObjectTypeInstances).toHaveBeenCalledWith(
      "network-1",
      "object-1",
      expect.objectContaining({
        condition: { field: "amount", operation: ">", value: 10 },
      }),
    );
    act(() =>
      shown.forEach(({ current }) => {
        if (current.resources.some(({ type }) => type === "object_instances"))
          void current.reload([{ type: "object_instances", instances: [{ amount: "500" }] }]);
      }),
    );
    await waitFor(() =>
      expect(screen.getByText("500").closest("tr")?.className).toContain("assistant-changed"),
    );
    expect(
      await runPageAction("filter_instances", {
        property: "Amount",
        operator: "contains",
        value: "5",
      }),
    ).toMatchObject({ ok: false });
    const unknown = await runPageAction("filter_instances", {
      property: "nope",
      operator: "=",
      value: "1",
    });
    expect(unknown.error).toContain("amount");
  });
});
