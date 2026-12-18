/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { mockApiResourceFixtures } from "../services/api-resource-mock-data";
import { parsePrecisionPreservingJSON } from "@/framework/request/precision-safe-json";
import { findMockCatalog } from "@/shared/catalog/catalog-mock";
import type { ApiResource, ApiResourceResult } from "../types/api-resource";
import type { ResourceUpdateInput } from "../types/data-catalog";
import { ApiResourceWorkspaceView } from "./ApiResourceWorkspaceView";

const { get, query, update, ordinaryPreview, message, translate } = vi.hoisted(() => ({
  get: vi.fn(),
  query: vi.fn<typeof import("../services/api-resource.service").queryApiResource>(),
  update: vi.fn(),
  ordinaryPreview: vi.fn(),
  message: { success: vi.fn(), error: vi.fn() },
  translate: (key: string, params?: { total?: number | string; page?: number }) => {
    if (key === "common.total") return `${key} ${params?.total}`;
    if (key === "dataCatalog.apiResource.currentPage") return `${key} ${params?.page}`;
    return key;
  },
}));
vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: translate, i18n: { language: "en-US" } }),
}));
vi.mock("@/framework/context/use-app-services", () => ({ useAppServices: () => ({ message }) }));
vi.mock("@/framework/entitlement/use-entitlement", () => ({
  useEntitlementContext: () => ({
    snapshot: {
      edition: "professional",
      licensed: true,
      capabilities: [],
      extensions: [],
      limits: {},
      state: "valid",
    },
  }),
}));
vi.mock("../services/api-resource.service", () => ({
  getApiResource: get,
  queryApiResource: query,
}));
vi.mock("../services/build-task.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/build-task.service")>()),
  listBuildTaskPage: vi.fn().mockResolvedValue({ items: [], total: 0 }),
}));
vi.mock("@/modules/data-catalog/services/resource.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/resource.service")>()),
  getCatalogResource: vi.fn(),
  updateCatalogResource: update,
  previewCatalogResource: ordinaryPreview,
}));
const key = (name: string) => `dataCatalog.resourceWorkspace.${name}`;
const resource = mockApiResourceFixtures[0];
const pagedWithoutTotal = {
  ...resource,
  api_definition: {
    ...resource.api_definition,
    response: { statuses: { 200: { schema: true } } },
  },
};
const catalog = findMockCatalog("cat-api-demo")!;

function show(
  value: ApiResource = resource,
  canQuery = true,
  onConflict = vi.fn(),
  onEdit = vi.fn(),
  onRefresh?: () => Promise<void>,
) {
  function Workspace() {
    const [current, setCurrent] = useState(value);
    return (
      <ApiResourceWorkspaceView
        resource={current}
        catalog={catalog}
        canEdit
        canQuery={canQuery}
        actions={null}
        feedback={null}
        onEdit={onEdit}
        onConflict={onConflict}
        onIndexPublished={setCurrent}
        onRefresh={onRefresh}
      />
    );
  }
  return render(
    <MemoryRouter>
      <Workspace />
    </MemoryRouter>,
  );
}

async function fillOrderPreviewFilter(panel: HTMLElement, customerOperator: "==" | "!=" = "==") {
  const preview = within(panel);
  for (const [field, value] of [
    ["订单编号", "SO-2026-002"],
    ["客户", "示例客户 B"],
  ]) {
    fireEvent.click(preview.getByRole("button", { name: "dataCatalog.filter.addRule" }));
    fireEvent.mouseDown(
      preview.getAllByRole("combobox", { name: "dataCatalog.filter.field" }).at(-1)!,
    );
    fireEvent.click(
      await screen.findByText(field, {
        selector:
          ".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option-content span",
      }),
    );
    fireEvent.change(
      preview.getAllByRole("textbox", { name: "dataCatalog.filter.value" }).at(-1)!,
      { target: { value } },
    );
  }
  if (customerOperator !== "==") {
    fireEvent.mouseDown(
      preview.getAllByRole("combobox", { name: "dataCatalog.filter.operator" }).at(-1)!,
    );
    fireEvent.click(
      await screen.findByText(customerOperator, {
        selector:
          ".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option-content",
      }),
    );
  }
}

describe("API Resource table-style workspace", () => {
  let consoleError: MockInstance<typeof console.error>;
  beforeEach(() => {
    vi.clearAllMocks();
    consoleError = vi.spyOn(console, "error");
    vi.stubEnv("VITE_USE_MOCK", "false");
    window.matchMedia = vi.fn().mockImplementation((media: string) => ({
      matches: false,
      media,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    get.mockResolvedValue(resource);
    query.mockResolvedValue({
      entries: [
        {
          order_id: "9007199254740993",
          order_no: "SO-2026-001",
          amount: "1234567890.123456789",
        },
      ],
      total_count: 3,
      paging: { next_cursor: null, expires_at_sec: null },
    });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    const focusWarnings = consoleError.mock.calls.filter((args) => {
      const message: unknown = args[0];
      return (
        typeof message === "string" &&
        message.includes("[antd: Input]") &&
        message.includes("dynamic add or remove prefix / suffix")
      );
    });
    consoleError.mockRestore();
    expect(focusWarnings).toEqual([]);
  });

  it("uses the shared basic and field panels, exposes the index tab, and keeps editing explicit", () => {
    const edit = vi.fn();
    show(resource, true, vi.fn(), edit);
    const pageTablist = screen.getAllByRole("tablist")[0];
    expect(
      within(pageTablist)
        .getAllByRole("tab")
        .map((tab) => tab.textContent),
    ).toEqual([key("tabDetail"), key("tabPreview"), key("tabIndex")]);
    for (const title of [
      "common.basicInfo",
      "dataCatalog.resource.sourceMetadata",
      "dataCatalog.resource.schemaSection",
    ])
      expect(screen.getByRole("heading", { name: title })).toBeVisible();
    expect(screen.getByText("api_demo")).toBeVisible();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByText("dataCatalog.resource.indexState")).toBeNull();
    expect(screen.queryByText("dataCatalog.resource.discoverStatus")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "common.edit" }));
    expect(edit).toHaveBeenCalledOnce();
    expect(update).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });

  it("pages an unpaged API's local index and can query its original source", async () => {
    const definition = { ...resource.api_definition };
    delete definition.paging_rule;
    const indexed = {
      ...resource,
      index_name: "idx-api-orders",
      local_status: "available" as const,
      api_definition: definition,
    };
    get.mockResolvedValue(indexed);
    query.mockResolvedValueOnce({
      entries: [{ order_id: "indexed-1" }],
      total_count: 1,
      query_source: "local_index",
    });
    query.mockResolvedValueOnce({
      entries: [{ order_id: "source-1" }],
      query_source: "source",
    });
    show(indexed);
    fireEvent.click(screen.getByRole("tab", { name: key("tabPreview") }));
    expect(await screen.findByText("dataCatalog.preview.dataSourceIndex")).toBeVisible();
    expect(query).toHaveBeenNthCalledWith(
      1,
      indexed.id,
      { paging: { mode: "single", offset: 0, limit: 10 }, need_total: true },
      expect.any(AbortSignal),
    );
    fireEvent.click(
      screen.getByRole("checkbox", { name: "dataCatalog.preview.queryOriginalSource" }),
    );
    expect(await screen.findByText("dataCatalog.preview.dataSourceOriginal")).toBeVisible();
    expect(query).toHaveBeenNthCalledWith(
      2,
      indexed.id,
      { ignore_local_index: true },
      expect.any(AbortSignal),
    );
  });

  it("refreshes the resource before querying preview after visiting the index tab", async () => {
    let finishRefresh!: () => void;
    const pendingRefresh = new Promise<void>((resolve) => {
      finishRefresh = resolve;
    });
    const onRefresh = vi.fn(() => pendingRefresh);
    show(resource, true, vi.fn(), vi.fn(), onRefresh);

    fireEvent.click(screen.getByRole("tab", { name: key("tabIndex") }));
    fireEvent.click(screen.getByRole("tab", { name: key("tabPreview") }));
    expect(onRefresh).toHaveBeenCalledOnce();
    expect(query).not.toHaveBeenCalled();

    await act(() => {
      finishRefresh();
      return pendingRefresh;
    });
    await waitFor(() => expect(query).toHaveBeenCalledOnce());
  });

  it.each([false, true])(
    "checks the API definition before retrying a save after publication (changed: %s)",
    async (definitionChanged) => {
      const latest: ApiResource = {
        ...resource,
        index_name: "idx-api-orders",
        local_status: "available",
        update_time: resource.update_time + 1,
        api_definition: definitionChanged
          ? { ...resource.api_definition, paging_rule: { mode: "offset", default_limit: 5 } }
          : resource.api_definition,
      };
      get.mockResolvedValue(latest);
      update.mockRejectedValueOnce(
        new AxiosError("Changed resource", undefined, undefined, undefined, {
          config: { headers: new AxiosHeaders() },
          data: { error_code: "VegaBackend.Resource.UpdateConflict" },
          headers: new AxiosHeaders(),
          status: 409,
          statusText: "Conflict",
        }),
      );
      if (!definitionChanged) update.mockResolvedValueOnce(null);
      const onRefresh = vi.fn().mockResolvedValue(undefined);
      show(resource, true, vi.fn(), vi.fn(), onRefresh);
      fireEvent.click(screen.getByRole("tab", { name: key("tabIndex") }));
      const save = await screen.findByRole("button", { name: "dataCatalog.build.saveIndexConfig" });
      await waitFor(() => expect(save).toBeEnabled());
      fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "512" } });
      fireEvent.click(save);

      if (definitionChanged) {
        expect(await screen.findByText("dataCatalog.build.resourceUpdateConflict")).toBeVisible();
        expect(update).toHaveBeenCalledOnce();
      } else {
        await waitFor(() => expect(onRefresh).toHaveBeenCalledOnce());
        expect(update).toHaveBeenCalledTimes(2);
        const [, retry] = update.mock.calls[1] as [string, ResourceUpdateInput];
        expect(retry.expectedUpdateTime).toBe(latest.update_time);
        expect(retry.indexConfig?.defaultKeywordIgnoreAbove).toBe(512);
      }
      expect(get).toHaveBeenCalledExactlyOnceWith(resource.id);
    },
  );

  it.each(["before", "after"] as const)(
    "refreshes from the first page when an index publishes %s the preview request",
    async (publication) => {
      const indexed: ApiResource = {
        ...resource,
        api_definition: Object.fromEntries(Object.entries(resource.api_definition).reverse()),
        operations: [...resource.operations].reverse(),
        index_name: "idx-api-orders",
        local_status: "available",
        update_time: resource.update_time + 1,
      };
      const conflict = vi.fn();
      show(resource, true, conflict);
      fireEvent.click(screen.getByRole("tab", { name: key("tabPreview") }));
      await screen.findByText("dataCatalog.preview.dataSourceOriginal");

      if (publication === "after") {
        get.mockResolvedValueOnce(resource);
        query.mockResolvedValueOnce({
          entries: [{ order_id: "old-page" }],
          query_source: "source",
        });
      }
      get.mockResolvedValue(indexed);
      query.mockResolvedValue({
        entries: [{ order_id: "new-index" }],
        query_source: "local_index",
        total_count: 3,
      });
      fireEvent.click(screen.getByTitle("2"));

      expect(await screen.findByText("new-index")).toBeVisible();
      expect(screen.getByText("dataCatalog.preview.dataSourceIndex")).toBeVisible();
      expect(screen.queryByText("old-page")).not.toBeInTheDocument();
      expect(conflict).not.toHaveBeenCalled();
      expect(query).toHaveBeenLastCalledWith(
        indexed.id,
        { paging: { mode: "single", offset: 0, limit: 2 }, need_total: true },
        expect.any(AbortSignal),
      );
    },
  );

  it("keeps a conflict when a definition changes alongside the published index", async () => {
    const conflict = vi.fn();
    get.mockResolvedValue({
      ...resource,
      api_definition: {
        ...resource.api_definition,
        request: { method: "GET", path: "new-orders" },
      },
      index_name: "idx-api-orders",
      local_status: "available",
      update_time: resource.update_time + 1,
    });
    show(resource, true, conflict);
    fireEvent.click(screen.getByRole("tab", { name: key("tabPreview") }));
    await waitFor(() => expect(conflict).toHaveBeenCalledOnce());
    expect(query).not.toHaveBeenCalled();
  });

  it("keeps the original source and applied filter when the index is rebuilt", async () => {
    const indexed: ApiResource = {
      ...resource,
      index_name: "idx-api-orders",
      local_status: "available",
    };
    get.mockResolvedValue(indexed);
    query.mockResolvedValue({
      entries: [{ order_no: "SO-2026-001" }],
      query_source: "local_index",
      total_count: 15,
    });
    const conflict = vi.fn();
    show(indexed, true, conflict);
    fireEvent.click(screen.getByRole("tab", { name: key("tabPreview") }));
    await screen.findByText("dataCatalog.preview.dataSourceIndex");

    const original = screen.getByRole("checkbox", {
      name: "dataCatalog.preview.queryOriginalSource",
    });
    query.mockResolvedValue({
      entries: [{ order_no: "SO-2026-001" }],
      query_source: "source",
      total_count: 15,
    });
    fireEvent.click(original);
    await screen.findByText("dataCatalog.preview.dataSourceOriginal");
    const panel = screen.getByRole("tabpanel", { name: key("tabPreview") });
    fireEvent.mouseDown(within(panel).getByRole("combobox"));
    fireEvent.click(
      await screen.findByText(/^10\b/, { selector: ".ant-select-item-option-content" }),
    );
    await waitFor(() => expect(query.mock.lastCall?.[1].paging?.limit).toBe(10));
    fireEvent.click(within(panel).getByRole("button", { name: "dataCatalog.preview.filter" }));
    await fillOrderPreviewFilter(panel);
    fireEvent.click(within(panel).getByRole("button", { name: "dataCatalog.preview.applyFilter" }));
    await waitFor(() => expect(query.mock.lastCall?.[1].filter_condition).toBeDefined());
    const filter = query.mock.lastCall?.[1].filter_condition;

    get.mockResolvedValue({
      ...indexed,
      index_name: "idx-api-orders-rebuilt",
      update_time: indexed.update_time + 1,
    });
    query.mockResolvedValue({
      entries: [{ order_no: "SO-2026-002" }],
      query_source: "source",
      total_count: 15,
    });
    fireEvent.click(within(panel).getByTitle("2"));

    expect(await within(panel).findByText("SO-2026-002")).toBeVisible();
    expect(original).toBeChecked();
    expect(conflict).not.toHaveBeenCalled();
    expect(query).toHaveBeenLastCalledWith(
      indexed.id,
      {
        filter_condition: filter,
        ignore_local_index: true,
        paging: { mode: "single", offset: 0, limit: 10 },
        need_total: true,
      },
      expect.any(AbortSignal),
    );
  });

  it("orders the source metadata tabs independently of definition key order and defaults to the request", () => {
    const value = {
      ...resource,
      api_definition: Object.fromEntries(Object.entries(resource.api_definition).reverse()),
    };
    show(value);
    const metadata = screen.getByRole("heading", {
      name: "dataCatalog.resource.sourceMetadata",
    }).parentElement!;
    const tabs = within(metadata).getAllByRole("tab");
    expect(tabs.map((tab) => tab.textContent)).toEqual(
      ["variables", "request", "response", "success", "paging"].map(
        (name) => `dataCatalog.apiResource.${name}`,
      ),
    );
    expect(
      within(metadata).getByRole("tab", { name: "dataCatalog.apiResource.request" }),
    ).toHaveAttribute("aria-selected", "true");
    const request = within(metadata).getByRole("tabpanel", {
      name: "dataCatalog.apiResource.request",
    });
    expect(within(request).getByRole("row", { name: "method GET" })).toBeVisible();
    fireEvent.click(
      within(metadata).getByRole("tab", { name: "dataCatalog.apiResource.variables" }),
    );
    expect(
      within(metadata).getByRole("tabpanel", { name: "dataCatalog.apiResource.variables" }),
    ).toHaveTextContent("confirmed");
    expect(request).not.toBeVisible();
    expect(screen.getAllByRole("tablist")[0]).toHaveTextContent(key("tabDetail"));
    expect(query).not.toHaveBeenCalled();
  });

  it("keeps response status selection separate from metadata and workspace tabs without querying", () => {
    show();
    fireEvent.click(screen.getByRole("tab", { name: "dataCatalog.apiResource.response" }));
    const response = screen.getByRole("tabpanel", { name: "dataCatalog.apiResource.response" });
    const statuses = within(response).getByRole("tablist", {
      name: "dataConnect.apiEditor.responseStatus",
    });
    expect(
      within(statuses)
        .getAllByRole("tab")
        .map((tab) => tab.textContent),
    ).toEqual(["200", "401", "default"]);
    fireEvent.click(within(statuses).getByRole("tab", { name: "401" }));
    expect(within(response).getByRole("tabpanel", { name: "401" })).toHaveTextContent("凭据无效");
    expect(screen.getByRole("tab", { name: "dataCatalog.apiResource.response" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("tab", { name: key("tabDetail") })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    fireEvent.click(screen.getByRole("tab", { name: "dataCatalog.apiResource.request" }));
    fireEvent.click(screen.getByRole("tab", { name: "dataCatalog.apiResource.response" }));
    expect(within(response).getByRole("tab", { name: "401" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(get).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });

  it("keeps optional metadata tabs and shows an explicit empty state for missing paging", () => {
    show(mockApiResourceFixtures[1]);
    const metadata = screen.getByRole("heading", {
      name: "dataCatalog.resource.sourceMetadata",
    }).parentElement!;
    expect(within(metadata).getAllByRole("tab")).toHaveLength(5);
    fireEvent.click(within(metadata).getByRole("tab", { name: "dataCatalog.apiResource.paging" }));
    expect(
      within(metadata).getByRole("tabpanel", { name: "dataCatalog.apiResource.paging" }),
    ).toHaveTextContent("dataCatalog.apiResource.notConfigured");
    expect(get).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });

  it("shows complete precision-safe API definition groups while masking only declared sensitive variable values", () => {
    const before = JSON.stringify(resource);
    const value = {
      ...resource,
      api_definition: {
        ...resource.api_definition,
        variables: {
          secret: { value: "demo-only-secret", sensitive: true },
          plain: { value: "visible", sensitive: false },
        },
        future_scalar: "extension",
        exact: parsePrecisionPreservingJSON("9007199254740993.000000001"),
      },
    };
    show(value);
    const metadata = screen.getByRole("heading", {
      name: "dataCatalog.resource.sourceMetadata",
    }).parentElement!;
    const text = metadata.textContent;
    expect(text).toContain("Authorization");
    expect(text).toContain("Bearer {{ api_key }}");
    expect(text).toContain("9007199254740993.000000001");
    expect(text).toContain("extension");
    expect(text).toContain("visible");
    expect(text).not.toContain("demo-only-secret");
    expect(text).toContain("••••••••");
    for (const name of ["request", "response", "variables", "success", "paging"])
      expect(
        within(metadata).getByRole("tab", { name: `dataCatalog.apiResource.${name}` }),
      ).toBeInTheDocument();
    expect(metadata.querySelector("pre")).toBeNull();
    expect(metadata.querySelectorAll("table").length).toBeGreaterThan(5);
    expect(JSON.stringify(resource)).toBe(before);
    expect(value.api_definition.variables.secret.value).toBe("demo-only-secret");
  });

  it("loads API data only on entering preview using the saved single-page rule and shared table cells", async () => {
    show();
    expect(query).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("tab", { name: key("tabPreview") }));
    const panel = await screen.findByRole("tabpanel", { name: key("tabPreview") });
    expect(await within(panel).findByText("SO-2026-001")).toBeVisible();
    expect(within(panel).getByText("9007199254740993")).toBeVisible();
    expect(within(panel).getByText("1234567890.123456789")).toBeVisible();
    expect(query).toHaveBeenCalledWith(
      resource.id,
      { paging: { mode: "single", offset: 0, limit: 2 }, need_total: true },
      expect.any(AbortSignal),
    );
    expect(get).toHaveBeenCalledTimes(2);
    expect(query).toHaveBeenCalledOnce();
    expect(ordinaryPreview).not.toHaveBeenCalled();
    expect(screen.queryByText("dataCatalog.preview.queryOriginalSource")).toBeNull();
    expect(within(panel).getByRole("button", { name: "dataCatalog.preview.filter" })).toBeVisible();
  });

  it("applies a bound AND filter from page one and clears it on request", async () => {
    show();
    fireEvent.click(screen.getByRole("tab", { name: key("tabPreview") }));
    const panel = await screen.findByRole("tabpanel", { name: key("tabPreview") });
    const preview = within(panel);
    await preview.findByText("SO-2026-001");
    fireEvent.click(preview.getByTitle("2"));
    await waitFor(() => expect(preview.getByTitle("2")).toHaveClass("ant-pagination-item-active"));
    fireEvent.click(preview.getByRole("button", { name: "dataCatalog.preview.filter" }));
    expect(preview.getByText("dataCatalog.filter.and")).toBeVisible();
    expect(preview.queryByRole("combobox", { name: "dataCatalog.filter.groupLogic" })).toBeNull();
    expect(preview.queryByRole("button", { name: "dataCatalog.filter.addGroup" })).toBeNull();
    expect(preview.queryByText("dataCatalog.apiResource.advancedQuery")).toBeNull();

    await fillOrderPreviewFilter(panel);
    expect(query).toHaveBeenCalledTimes(2);
    query.mockResolvedValueOnce({
      entries: [{ order_no: "SO-2026-002", customer_name: "示例客户 B" }],
      total_count: 1,
    });
    fireEvent.click(preview.getByRole("button", { name: "dataCatalog.preview.applyFilter" }));
    expect(await preview.findByText("SO-2026-002")).toBeVisible();
    expect(preview.queryByText("SO-2026-001")).not.toBeInTheDocument();
    expect(preview.queryByRole("alert")).not.toBeInTheDocument();
    expect(query).toHaveBeenCalledTimes(3);
    expect(query).toHaveBeenNthCalledWith(
      3,
      resource.id,
      {
        filter_condition: {
          operation: "and",
          sub_conditions: [
            { field: "order_no", operation: "==", value_from: "const", value: "SO-2026-002" },
            { field: "customer_name", operation: "==", value_from: "const", value: "示例客户 B" },
          ],
        },
        paging: { mode: "single", offset: 0, limit: 2 },
        need_total: true,
      },
      expect.any(AbortSignal),
    );
    fireEvent.click(preview.getByRole("button", { name: "dataCatalog.preview.clearFilter" }));
    expect(await preview.findByText("SO-2026-001")).toBeVisible();
    expect(query).toHaveBeenNthCalledWith(
      4,
      resource.id,
      { paging: { mode: "single", offset: 0, limit: 2 }, need_total: true },
      expect.any(AbortSignal),
    );
    expect(ordinaryPreview).not.toHaveBeenCalled();
  });

  it.each([
    {
      scenario: "an incomplete filter binding",
      operator: "==" as const,
      reason: "HTTP API request does not consume the complete filter condition",
    },
    {
      scenario: "an unsupported filter",
      operator: "!=" as const,
      reason: "direct API binding only supports equality and AND",
    },
    {
      scenario: "a login request failure",
      operator: "==" as const,
      reason: "HTTP API login request construction failed",
    },
  ])("shows the reason for $scenario and preserves the filter on retry", async (testCase) => {
    const { operator, reason } = testCase;
    show();
    fireEvent.click(screen.getByRole("tab", { name: key("tabPreview") }));
    const panel = await screen.findByRole("tabpanel", { name: key("tabPreview") });
    const preview = within(panel);
    await preview.findByText("SO-2026-001");
    fireEvent.click(preview.getByRole("button", { name: "dataCatalog.preview.filter" }));
    await fillOrderPreviewFilter(panel, operator);

    const failure = {
      isAxiosError: true,
      response: {
        status: 400,
        data: {
          error_code: "VegaBackend.Query.InvalidParameter",
          description: "Invalid query parameters.",
          error_details: reason,
          metadata: { stage: "request", upstream_status: 0 },
        },
      },
    };
    query.mockRejectedValueOnce(failure).mockRejectedValueOnce(failure);

    fireEvent.click(preview.getByRole("button", { name: "dataCatalog.preview.applyFilter" }));
    const alert = await preview.findByRole("alert");
    expect(within(alert).getByText("Invalid query parameters.")).toBeVisible();
    expect(within(alert).getByText(reason)).toBeVisible();
    expect(within(alert).getByText("dataCatalog.preview.apiFilterRequestHint")).toBeVisible();
    expect(preview.queryByText("SO-2026-001")).not.toBeInTheDocument();
    expect(query).toHaveBeenCalledTimes(2);
    expect(query).toHaveBeenNthCalledWith(
      2,
      resource.id,
      {
        filter_condition: {
          operation: "and",
          sub_conditions: [
            { field: "order_no", operation: "==", value_from: "const", value: "SO-2026-002" },
            {
              field: "customer_name",
              operation: operator,
              value_from: "const",
              value: "示例客户 B",
            },
          ],
        },
        paging: { mode: "single", offset: 0, limit: 2 },
        need_total: true,
      },
      expect.any(AbortSignal),
    );
    fireEvent.click(within(alert).getByRole("button", { name: "common.retry" }));
    expect(await preview.findByText(reason)).toBeVisible();
    expect(preview.queryByText("SO-2026-001")).not.toBeInTheDocument();
    expect(query).toHaveBeenCalledTimes(3);
    expect(query.mock.calls[2]?.[1]).toEqual(query.mock.calls[1]?.[1]);
    expect(ordinaryPreview).not.toHaveBeenCalled();
  });

  it.each([
    {
      caseName: "only one successful response has a total",
      statuses: { 200: { schema: true, result_total: "count" }, 206: { schema: true } },
      needTotal: false,
    },
    {
      caseName: "an error response has a total",
      statuses: { "2XX": { schema: true }, 500: { schema: true, result_total: "count" } },
      needTotal: false,
    },
    {
      caseName: "an exact response overrides the class response",
      statuses: { "2XX": { schema: true, result_total: "count" }, 206: { schema: true } },
      needTotal: false,
    },
    {
      caseName: "an explicit null prevents fallback to the class response",
      statuses: { "2XX": { schema: true, result_total: "count" }, 206: null },
      needTotal: false,
    },
    {
      caseName: "both successful responses use the class response",
      statuses: { "2XX": { schema: true, result_total: "count" } },
      needTotal: true,
    },
    {
      caseName: "both successful responses use the default response",
      statuses: { default: { schema: true, result_total: "" } },
      needTotal: true,
    },
  ])("queries a saved paged resource when $caseName", async ({ statuses, needTotal }) => {
    const paged = {
      ...resource,
      api_definition: {
        ...resource.api_definition,
        success_rule: { http_status: [200, 206] },
        response: { statuses },
      },
    };
    get.mockResolvedValue(paged);
    query.mockResolvedValue({ entries: [{ order_id: "success" }] });
    show(paged);
    fireEvent.click(screen.getByRole("tab", { name: key("tabPreview") }));
    expect(await screen.findByText("success")).toBeVisible();
    expect(query).toHaveBeenCalledWith(
      paged.id,
      {
        paging: { mode: "single", offset: 0, limit: 2 },
        ...(needTotal ? { need_total: true } : {}),
      },
      expect.any(AbortSignal),
    );
  });

  it("omits paging and total requests for unpaged resources even with a total path", async () => {
    const fixture = mockApiResourceFixtures[1];
    const detail = {
      ...fixture,
      api_definition: {
        ...fixture.api_definition,
        response: { statuses: { 200: { schema: true, result_total: "count" } } },
      },
    };
    get.mockResolvedValue(detail);
    query.mockResolvedValue({ entries: [{ order_id: "9007199254740993" }] });
    show(detail);
    fireEvent.click(screen.getByRole("tab", { name: key("tabPreview") }));
    await screen.findByText("9007199254740993");
    expect(query).toHaveBeenCalledWith(detail.id, {}, expect.any(AbortSignal));
    expect(screen.getByText(/dataCatalog.apiResource.unknown/)).toBeVisible();
    expect(screen.queryByText(/dataCatalog.apiResource.currentPage/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "dataCatalog.apiResource.nextPage" })).toBeDisabled();
  });

  it("retries an unpaged API preview with the original request after repeated failures", async () => {
    const unpaged = mockApiResourceFixtures[1];
    const failure = Object.assign(new Error("Preview failed"), {
      isAxiosError: true,
      response: {
        status: 502,
        data: { error_code: "VegaBackend.Query.ExecuteFailed", description: "Preview failed" },
      },
    });
    get.mockResolvedValue(unpaged);
    query.mockImplementation(() =>
      query.mock.calls.length <= 2
        ? Promise.reject(failure)
        : Promise.resolve({ entries: [{ order_id: "recovered-row" }] }),
    );
    show(unpaged);
    fireEvent.click(screen.getByRole("tab", { name: key("tabPreview") }));

    for (let attempt = 1; attempt <= 2; attempt++) {
      expect(await screen.findByText("Preview failed")).toBeVisible();
      expect(screen.queryByText("dataCatalog.preview.empty")).not.toBeInTheDocument();
      expect(query).toHaveBeenNthCalledWith(attempt, unpaged.id, {}, expect.any(AbortSignal));
      fireEvent.click(screen.getByRole("button", { name: "common.retry" }));
    }
    expect(await screen.findByText("recovered-row")).toBeVisible();
    expect(query).toHaveBeenNthCalledWith(3, unpaged.id, {}, expect.any(AbortSignal));
    expect(query).toHaveBeenCalledTimes(3);
  });

  it("clears unpaged preview rows when rereading the resource is forbidden", async () => {
    const unpaged = mockApiResourceFixtures[1];
    get.mockResolvedValue(unpaged);
    query.mockResolvedValueOnce({ entries: [{ order_id: "previous-row" }] }).mockRejectedValueOnce({
      isAxiosError: true,
      response: { status: 403, data: { error_code: "Forbidden" } },
    });
    show(unpaged);
    const previewTab = screen.getByRole("tab", { name: key("tabPreview") });
    fireEvent.click(previewTab);
    await screen.findByText("previous-row");
    fireEvent.click(screen.getByRole("tab", { name: key("tabDetail") }));
    fireEvent.click(previewTab);

    expect(await screen.findByText("dataCatalog.preview.noQueryPermission")).toBeVisible();
    expect(screen.queryByText("previous-row")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "common.retry" })).not.toBeInTheDocument();
  });

  it("stops at an empty page with an unknown total and can go back", async () => {
    get.mockResolvedValue(pagedWithoutTotal);
    const paging = { next_cursor: null, expires_at_sec: null };
    const first = {
      entries: [{ order_id: "first-page-demo" }],
      paging,
      warnings: ["Partial result"],
    };
    query.mockResolvedValue(first).mockResolvedValueOnce(first).mockResolvedValueOnce({
      entries: [],
      paging,
    });
    show(pagedWithoutTotal);
    fireEvent.click(screen.getByRole("tab", { name: key("tabPreview") }));
    await screen.findByText("first-page-demo");
    expect(screen.getByText("dataCatalog.apiResource.warnings")).toBeVisible();
    expect(screen.getByText(/dataCatalog.apiResource.unknown/)).toBeVisible();
    expect(screen.getByText("dataCatalog.apiResource.currentPage 1")).toBeVisible();
    const next = screen.getByRole("button", { name: "dataCatalog.apiResource.nextPage" });
    expect(next).toBeEnabled();
    fireEvent.click(next);
    await waitFor(() => expect(screen.queryByText("first-page-demo")).not.toBeInTheDocument());
    expect(query).toHaveBeenNthCalledWith(
      2,
      pagedWithoutTotal.id,
      { paging: { mode: "single", offset: 2, limit: 2 } },
      expect.any(AbortSignal),
    );
    expect(screen.getByText(/dataCatalog.apiResource.unknown/)).toBeVisible();
    expect(next).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("dataCatalog.apiResource.currentPage 2");
    expect(screen.getByRole("status")).toHaveTextContent("dataCatalog.apiResource.endOfResults");
    const previous = screen.getByRole("button", { name: "dataCatalog.apiResource.previousPage" });
    expect(previous).toBeEnabled();
    fireEvent.click(next);
    fireEvent.click(previous);
    expect(await screen.findByText("first-page-demo")).toBeVisible();
    expect(screen.getByText("dataCatalog.apiResource.currentPage 1")).toBeVisible();
    expect(screen.queryByText("dataCatalog.apiResource.endOfResults")).not.toBeInTheDocument();
    expect(next).toBeEnabled();
    expect(query).toHaveBeenNthCalledWith(
      3,
      pagedWithoutTotal.id,
      { paging: { mode: "single", offset: 0, limit: 2 } },
      expect.any(AbortSignal),
    );
    expect(query).toHaveBeenCalledTimes(3);
  });

  it("stops on an empty first page with an unknown total", async () => {
    get.mockResolvedValue(pagedWithoutTotal);
    query.mockResolvedValue({ entries: [] });
    show(pagedWithoutTotal);
    fireEvent.click(screen.getByRole("tab", { name: key("tabPreview") }));

    expect(await screen.findByText("dataCatalog.apiResource.endOfResults")).toBeVisible();
    expect(screen.getByText("dataCatalog.apiResource.currentPage 1")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "dataCatalog.apiResource.previousPage" }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: "dataCatalog.apiResource.nextPage" })).toBeDisabled();
    expect(query).toHaveBeenCalledOnce();
  });

  it("clears the end state and reloads page one when the page size changes", async () => {
    const pageBased = {
      ...pagedWithoutTotal,
      api_definition: {
        ...pagedWithoutTotal.api_definition,
        paging_rule: { mode: "page", default_limit: 2, max_limit: 100, page_base: 1 },
      },
    };
    get.mockResolvedValue(pageBased);
    query
      .mockResolvedValueOnce({ entries: [{ order_id: "first-page-row" }] })
      .mockResolvedValueOnce({ entries: [] })
      .mockResolvedValueOnce({ entries: [{ order_id: "resized-first-page-row" }] });
    show(pageBased);
    fireEvent.click(screen.getByRole("tab", { name: key("tabPreview") }));

    await screen.findByText("first-page-row");
    const next = screen.getByRole("button", { name: "dataCatalog.apiResource.nextPage" });
    fireEvent.click(next);
    expect(await screen.findByText("dataCatalog.apiResource.endOfResults")).toBeVisible();
    expect(screen.getByText("dataCatalog.apiResource.currentPage 2")).toBeVisible();
    expect(next).toBeDisabled();

    fireEvent.mouseDown(screen.getByRole("combobox", { name: "dataCatalog.apiResource.pageSize" }));
    fireEvent.click(await screen.findByText("10", { selector: ".ant-select-item-option-content" }));
    expect(await screen.findByText("resized-first-page-row")).toBeVisible();
    expect(screen.getByText("dataCatalog.apiResource.currentPage 1")).toBeVisible();
    expect(screen.queryByText("dataCatalog.apiResource.endOfResults")).not.toBeInTheDocument();
    expect(next).toBeEnabled();
    expect(
      screen.getByRole("button", { name: "dataCatalog.apiResource.previousPage" }),
    ).toBeDisabled();
    expect(query.mock.calls.map(([, request]) => request.paging)).toEqual([
      { mode: "single", offset: 0, limit: 2 },
      { mode: "single", offset: 2, limit: 2 },
      { mode: "single", offset: 0, limit: 10 },
    ]);
  });

  it("keeps the last successful page and retries the failed offset for an unknown total", async () => {
    get.mockResolvedValue(pagedWithoutTotal);
    query
      .mockResolvedValueOnce({ entries: [{ order_id: "first-page-demo" }] })
      .mockRejectedValueOnce({
        isAxiosError: true,
        response: {
          status: 502,
          data: { error_code: "VegaBackend.Query.ExecuteFailed", description: "Page failed" },
        },
      })
      .mockResolvedValue({ entries: [{ order_id: "second-page-demo" }] });
    show(pagedWithoutTotal);
    fireEvent.click(screen.getByRole("tab", { name: key("tabPreview") }));
    await screen.findByText("first-page-demo");
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.apiResource.nextPage" }));

    expect(await screen.findByText("Page failed")).toBeVisible();
    expect(screen.getByText("first-page-demo")).toBeVisible();
    expect(screen.getByText(/dataCatalog.apiResource.unknown/)).toBeVisible();
    expect(screen.getByText("dataCatalog.apiResource.currentPage 1")).toBeVisible();
    expect(screen.queryByText("dataCatalog.apiResource.endOfResults")).not.toBeInTheDocument();
    const preview = within(screen.getByRole("tabpanel", { name: key("tabPreview") }));
    expect(preview.queryByText(/^common\.total /)).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "dataCatalog.apiResource.previousPage" }),
    ).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "common.retry" }));
    expect(await screen.findByText("second-page-demo")).toBeVisible();
    expect(screen.getByText("dataCatalog.apiResource.currentPage 2")).toBeVisible();
    expect(screen.queryByText("Page failed")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "dataCatalog.apiResource.previousPage" }),
    ).toBeEnabled();
    for (const request of [2, 3]) {
      expect(query).toHaveBeenNthCalledWith(
        request,
        pagedWithoutTotal.id,
        { paging: { mode: "single", offset: 2, limit: 2 } },
        expect.any(AbortSignal),
      );
    }
  });

  it("keeps the current page and known total until a failed page is successfully retried", async () => {
    query
      .mockResolvedValueOnce({ entries: [{ order_id: "first-page-demo" }], total_count: 3 })
      .mockRejectedValueOnce({
        isAxiosError: true,
        response: {
          status: 502,
          data: { error_code: "VegaBackend.Query.ExecuteFailed", description: "Page failed" },
        },
      })
      .mockResolvedValue({ entries: [{ order_id: "second-page-demo" }], total_count: 3 });
    show();
    fireEvent.click(screen.getByRole("tab", { name: key("tabPreview") }));
    const preview = within(await screen.findByRole("tabpanel", { name: key("tabPreview") }));
    await preview.findByText("first-page-demo");
    fireEvent.click(preview.getByTitle("2"));

    expect(await preview.findByText("Page failed")).toBeVisible();
    expect(preview.getByText("first-page-demo")).toBeVisible();
    expect(preview.getByText("common.total 3")).toBeVisible();
    expect(preview.getByTitle("1")).toHaveClass("ant-pagination-item-active");
    fireEvent.click(preview.getByRole("button", { name: "common.retry" }));
    expect(await preview.findByText("second-page-demo")).toBeVisible();
    expect(preview.getByTitle("2")).toHaveClass("ant-pagination-item-active");
    for (const request of [2, 3]) {
      expect(query).toHaveBeenNthCalledWith(
        request,
        resource.id,
        { paging: { mode: "single", offset: 2, limit: 2 }, need_total: true },
        expect.any(AbortSignal),
      );
    }
  });

  it.each([0, 1])("synchronizes page and rows when the API total falls to %s", async (total) => {
    query
      .mockResolvedValueOnce({ entries: [{ order_id: "old-row" }], total_count: 3 })
      .mockResolvedValueOnce({ entries: [], total_count: total })
      .mockResolvedValue({ entries: [{ order_id: "current-row" }], total_count: total });
    show();
    fireEvent.click(screen.getByRole("tab", { name: key("tabPreview") }));
    const preview = within(await screen.findByRole("tabpanel", { name: key("tabPreview") }));
    await preview.findByText("old-row");
    fireEvent.click(preview.getByTitle("2"));

    expect(await preview.findByText(`common.total ${total}`)).toBeVisible();
    expect(preview.queryByText(/dataCatalog.apiResource.unknown/)).not.toBeInTheDocument();
    expect(preview.queryByText("dataCatalog.apiResource.endOfResults")).not.toBeInTheDocument();
    expect(preview.queryByText("old-row")).not.toBeInTheDocument();
    expect(preview.queryByTitle("2")).not.toBeInTheDocument();
    expect(query).toHaveBeenNthCalledWith(
      2,
      resource.id,
      { paging: { mode: "single", offset: 2, limit: 2 }, need_total: true },
      expect.any(AbortSignal),
    );
    if (total === 0) {
      expect(preview.getByText("dataCatalog.preview.empty")).toBeVisible();
      expect(preview.queryByTitle("1")).not.toBeInTheDocument();
      expect(query).toHaveBeenCalledTimes(2);
    } else {
      expect(preview.getByText("current-row")).toBeVisible();
      expect(preview.getByTitle("1")).toHaveClass("ant-pagination-item-active");
      expect(query).toHaveBeenNthCalledWith(
        3,
        resource.id,
        { paging: { mode: "single", offset: 0, limit: 2 }, need_total: true },
        query.mock.calls[1][2],
      );
      expect(query).toHaveBeenCalledTimes(3);
    }
  });

  it("retries the first page if recovering from an out-of-range offset fails", async () => {
    query
      .mockResolvedValueOnce({ entries: [{ order_id: "old-row" }], total_count: 3 })
      .mockResolvedValueOnce({ entries: [], total_count: 1 })
      .mockRejectedValueOnce({
        isAxiosError: true,
        response: {
          status: 502,
          data: { error_code: "VegaBackend.Query.ExecuteFailed", description: "Recovery failed" },
        },
      })
      .mockResolvedValue({ entries: [{ order_id: "current-row" }], total_count: 1 });
    show();
    fireEvent.click(screen.getByRole("tab", { name: key("tabPreview") }));
    const preview = within(await screen.findByRole("tabpanel", { name: key("tabPreview") }));
    await preview.findByText("old-row");
    fireEvent.click(preview.getByTitle("2"));

    expect(await preview.findByText("Recovery failed")).toBeVisible();
    expect(preview.getByText("old-row")).toBeVisible();
    fireEvent.click(preview.getByRole("button", { name: "common.retry" }));
    expect(await preview.findByText("current-row")).toBeVisible();
    expect(preview.getByText("common.total 1")).toBeVisible();
    expect(query.mock.calls.map(([, request]) => request.paging?.offset)).toEqual([0, 2, 0, 0]);
  });

  it("clears the last page if reading a later page is forbidden", async () => {
    get.mockResolvedValue(pagedWithoutTotal);
    query
      .mockResolvedValueOnce({ entries: [{ order_id: "first-page-demo" }] })
      .mockRejectedValueOnce({
        isAxiosError: true,
        response: { status: 403, data: { error_code: "Forbidden" } },
      });
    show(pagedWithoutTotal);
    fireEvent.click(screen.getByRole("tab", { name: key("tabPreview") }));
    await screen.findByText("first-page-demo");
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.apiResource.nextPage" }));

    expect(await screen.findByText("dataCatalog.preview.noQueryPermission")).toBeVisible();
    expect(screen.queryByText("first-page-demo")).not.toBeInTheDocument();
    const preview = within(screen.getByRole("tabpanel", { name: key("tabPreview") }));
    expect(preview.queryByText(/^common\.total /)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "common.retry" })).not.toBeInTheDocument();
  });

  it("cancels a pending preview when leaving the tab and does not start a business query afterward", async () => {
    let finish: ((value: ApiResource) => void) | undefined;
    const pending = new Promise<ApiResource>((resolve) => {
      finish = resolve;
    });
    get.mockReturnValueOnce(pending);
    show();
    fireEvent.click(screen.getByRole("tab", { name: key("tabPreview") }));
    await waitFor(() => expect(get).toHaveBeenCalledOnce());
    const signal = get.mock.calls[0][1] as AbortSignal;
    fireEvent.click(screen.getByRole("tab", { name: key("tabDetail") }));
    expect(signal.aborted).toBe(true);
    await act(async () => {
      finish!(resource);
      await pending;
    });
    expect(query).not.toHaveBeenCalled();
  });

  it("keeps the last page and row numbers together while reopening the preview", async () => {
    let finish!: (result: ApiResourceResult) => void;
    const reopening = new Promise<ApiResourceResult>((resolve) => {
      finish = resolve;
    });
    query
      .mockResolvedValueOnce({ entries: [{ order_id: "initial-row" }], total_count: 3 })
      .mockResolvedValueOnce({ entries: [{ order_id: "second-page-row" }], total_count: 3 })
      .mockReturnValueOnce(reopening);
    show();
    const previewTab = screen.getByRole("tab", { name: key("tabPreview") });
    fireEvent.click(previewTab);
    const preview = within(await screen.findByRole("tabpanel", { name: key("tabPreview") }));
    await preview.findByText("initial-row");
    fireEvent.click(preview.getByTitle("2"));
    const secondPage = await preview.findByRole("row", { name: /second-page-row/ });
    expect(within(secondPage).getAllByRole("cell")[0]).toHaveTextContent("3");

    fireEvent.click(screen.getByRole("tab", { name: key("tabDetail") }));
    fireEvent.click(previewTab);
    await waitFor(() => expect(query).toHaveBeenCalledTimes(3));
    expect(query.mock.calls[2][1].paging).toEqual({ mode: "single", offset: 0, limit: 2 });
    expect(preview.getByTitle("2")).toHaveClass("ant-pagination-item-active");
    const pendingRow = preview.getByRole("row", { name: /second-page-row/ });
    expect(pendingRow).toBeVisible();
    expect(within(pendingRow).getAllByRole("cell")[0]).toHaveTextContent("3");

    await act(async () => {
      finish({ entries: [{ order_id: "reopened-row" }], total_count: 3 });
      await reopening;
    });
    const reopened = await preview.findByRole("row", { name: /reopened-row/ });
    expect(preview.getByTitle("1")).toHaveClass("ant-pagination-item-active");
    expect(within(reopened).getAllByRole("cell")[0]).toHaveTextContent("1");
    expect(secondPage).not.toBeInTheDocument();
  });

  it("blocks disabled preview and detects a concurrent version change before querying", async () => {
    const conflict = vi.fn();
    const view = show(resource, false, conflict);
    fireEvent.click(screen.getByRole("tab", { name: key("tabPreview") }));
    await screen.findByText("dataCatalog.apiResource.errors.queryUnavailable");
    expect(query).not.toHaveBeenCalled();
    view.unmount();
    get.mockResolvedValue({ ...resource, update_time: resource.update_time + 1 });
    show(resource, true, conflict);
    fireEvent.click(screen.getByRole("tab", { name: key("tabPreview") }));
    await waitFor(() => expect(conflict).toHaveBeenCalledOnce());
    expect(query).not.toHaveBeenCalled();
  });
});
