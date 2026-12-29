/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type {
  BuildTask,
  CatalogResource,
  ResourceUpdateInput,
} from "@/modules/data-catalog/types/data-catalog";

const translateMock = vi.hoisted(() =>
  vi.fn((key: string, options?: { value?: string }) =>
    options?.value && key.startsWith("common.error.") ? `${key}: ${options.value}` : key,
  ),
);
const messageErrorMock = vi.hoisted(() => vi.fn());
const loadAnalyzerCapabilitiesMock = vi.hoisted(() => vi.fn());
const loadEmbeddingModelOptionsMock = vi.hoisted(() => vi.fn());
const getCatalogResourceMock = vi.hoisted(() => vi.fn());
const listBuildTaskPageMock = vi.hoisted(() => vi.fn());
const updateCatalogResourceMock = vi.hoisted(() => vi.fn());

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: translateMock }),
}));

vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({ message: { error: messageErrorMock, success: vi.fn() } }),
}));

vi.mock("@/modules/data-catalog/services/build-task.service", () => ({
  listBuildTaskPage: listBuildTaskPageMock,
}));

vi.mock("@/modules/data-catalog/services/resource.service", () => ({
  getCatalogResource: getCatalogResourceMock,
  updateCatalogResource: updateCatalogResourceMock,
}));

vi.mock("@/modules/data-catalog/utils/analyzer-capabilities", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules/data-catalog/utils/analyzer-capabilities")>()),
  loadAnalyzerCapabilities: loadAnalyzerCapabilitiesMock,
}));

vi.mock("@/modules/data-catalog/utils/embedding-model-options", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/modules/data-catalog/utils/embedding-model-options")
  >()),
  loadEmbeddingModelOptions: loadEmbeddingModelOptionsMock,
}));

import { getAssistantPage } from "@/shared/assistant/registry";
import { dataCatalogZhCN } from "@/modules/data-catalog/locales/zh-CN";
import { dataCatalogEnUS } from "@/modules/data-catalog/locales/en-US";

import { IndexConfigFormPanel } from "./IndexConfigFormPanel";

const resource: CatalogResource = {
  catalogId: "catalog-1",
  localIndexStatus: "unavailable",
  category: "table",
  columnCount: 1,
  description: "",
  id: "resource-1",
  name: "orders",
  rowCount: 1,
  schema: [{ name: "title", type: "string" }],
  sourceIdentifier: "orders",
  tags: ["orders"],
  updateTime: "2026-08-11T00:00:00Z",
  expectedUpdateTime: 0,
};

describe("IndexConfigFormPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    translateMock.mockImplementation((key: string, options?: { value?: string }) =>
      options?.value && key.startsWith("common.error.") ? `${key}: ${options.value}` : key,
    );
    getCatalogResourceMock.mockReset();
    listBuildTaskPageMock.mockReset().mockResolvedValue({ items: [], total: 0 });
    updateCatalogResourceMock.mockReset();
    loadAnalyzerCapabilitiesMock.mockResolvedValue({
      errorMessage: null,
      options: ["standard"],
      state: "ready",
    });
    loadEmbeddingModelOptionsMock.mockResolvedValue({
      errorMessage: null,
      options: [{ dimensions: 1024, id: "model-1", name: "Model 1" }],
      state: "ready",
    });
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

  it("locks index configuration edits until saving and refreshing finish", async () => {
    let resolveSave!: (saved: CatalogResource) => void;
    let resolveRefresh!: () => void;
    const saveRequest = new Promise<CatalogResource>((resolve) => {
      resolveSave = resolve;
    });
    const refreshRequest = new Promise<void>((resolve) => {
      resolveRefresh = resolve;
    });
    updateCatalogResourceMock.mockReturnValue(saveRequest);
    const onSaved = vi.fn(() => refreshRequest);
    const opened: CatalogResource = { ...resource, category: "api" };
    render(
      <MemoryRouter>
        <IndexConfigFormPanel active canViewTasks={false} onSaved={onSaved} resource={opened} />
      </MemoryRouter>,
    );
    const limit = screen.getByRole("spinbutton");
    const model = await screen.findByRole("combobox", {
      name: "dataCatalog.build.defaultEmbeddingModel",
    });
    const save = screen.getByRole("button", { name: "dataCatalog.build.saveIndexConfig" });
    expect(getAssistantPage().dirty).toBe(false);
    fireEvent.change(limit, { target: { value: "512" } });
    expect(getAssistantPage().dirty).toBe(true);
    fireEvent.click(save);
    expect(updateCatalogResourceMock).toHaveBeenCalledOnce();
    expect(limit).toBeDisabled();
    expect(model).toBeDisabled();

    await act(async () => {
      resolveSave({ ...opened, indexConfig: { defaultKeywordIgnoreAbove: 512 } });
      await saveRequest;
    });
    expect(onSaved).toHaveBeenCalledOnce();
    expect(limit).toBeDisabled();
    await act(async () => {
      resolveRefresh();
      await refreshRequest;
    });
    expect(limit).toBeEnabled();
    expect(limit).toHaveValue(512);
  });

  it.each([
    { category: "api", analyzerState: "ready" },
    { category: "logical_view", logicalType: "query", analyzerState: "error" },
    { category: "logical_view", logicalType: "composite", analyzerState: "empty" },
  ] as const)(
    "saves a published resource using the index default analyzer (%j)",
    async (target) => {
      const { analyzerState, ...resourceType } = target;
      const published: CatalogResource = {
        ...resource,
        ...resourceType,
        indexConfig: { primaryKeyFields: ["id"] },
        localIndexName: "orders-local",
        localIndexStatus: "available",
        schema: [
          { name: "id", type: "integer" },
          {
            features: [
              { config: { ignore_above: 256 }, featureType: "keyword", name: "keyword" },
              { config: {}, featureType: "fulltext", name: "fulltext" },
            ],
            name: "title",
            type: "text",
          },
        ],
      };
      loadAnalyzerCapabilitiesMock.mockResolvedValueOnce({
        errorMessage: analyzerState === "error" ? "capabilities unavailable" : null,
        options: analyzerState === "ready" ? ["standard"] : [],
        state: analyzerState,
      });
      updateCatalogResourceMock.mockResolvedValue(published);

      render(
        <MemoryRouter>
          <IndexConfigFormPanel active canViewTasks={false} resource={published} />
        </MemoryRouter>,
      );

      expect(await screen.findByText("dataCatalog.build.configCanBuildYes")).toBeVisible();
      expect(screen.getByText("dataCatalog.build.fulltextAnalyzerIndexDefault")).toBeVisible();
      const save = screen.getByRole("button", { name: "dataCatalog.build.saveIndexConfig" });
      expect(save).toBeEnabled();
      fireEvent.click(save);

      await waitFor(() => expect(updateCatalogResourceMock).toHaveBeenCalledOnce());
      const [, payload] = updateCatalogResourceMock.mock.calls[0] as [string, ResourceUpdateInput];
      expect(payload.indexConfig).toEqual(published.indexConfig);
      expect(payload.schema).toEqual(published.schema);
    },
  );

  it("keeps an explicit field analyzer scoped to that field while saving an edit", async () => {
    const mixed: CatalogResource = {
      ...resource,
      category: "api",
      indexConfig: { primaryKeyFields: ["id"] },
      schema: [
        { name: "id", type: "integer" },
        {
          features: [
            { config: { ignore_above: 256 }, featureType: "keyword", name: "keyword" },
            { config: { analyzer: "standard" }, featureType: "fulltext", name: "fulltext" },
          ],
          name: "title",
          type: "text",
        },
        {
          features: [
            { config: { ignore_above: 256 }, featureType: "keyword", name: "keyword" },
            { config: { search_analyzer: "english" }, featureType: "fulltext", name: "fulltext" },
          ],
          name: "notes",
          type: "text",
        },
      ],
    };
    updateCatalogResourceMock.mockResolvedValue(mixed);

    render(
      <MemoryRouter>
        <IndexConfigFormPanel active canViewTasks={false} resource={mixed} />
      </MemoryRouter>,
    );

    const save = screen.getByRole("button", { name: "dataCatalog.build.saveIndexConfig" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "512" } });
    fireEvent.click(save);

    await waitFor(() => expect(updateCatalogResourceMock).toHaveBeenCalledOnce());
    const [, payload] = updateCatalogResourceMock.mock.calls[0] as [string, ResourceUpdateInput];
    expect(payload.indexConfig?.defaultKeywordIgnoreAbove).toBe(512);
    expect(payload.indexConfig?.defaultFulltextAnalyzer).toBeUndefined();
    const title = payload.schema?.find((field) => field.name === "title");
    const notes = payload.schema?.find((field) => field.name === "notes");
    expect(title?.features).toContainEqual(
      expect.objectContaining({ config: { analyzer: "standard" }, featureType: "fulltext" }),
    );
    expect(notes?.features).toContainEqual(
      expect.objectContaining({ config: { search_analyzer: "english" }, featureType: "fulltext" }),
    );
  });

  it("explicitly clears a saved field analyzer when switching to the resource default", async () => {
    const configured: CatalogResource = {
      ...resource,
      category: "api",
      indexConfig: { defaultFulltextAnalyzer: "standard", primaryKeyFields: ["id"] },
      schema: [
        { name: "id", type: "integer" },
        {
          name: "title",
          type: "text",
          features: [
            { config: { ignore_above: 256 }, featureType: "keyword", name: "keyword" },
            {
              config: { analyzer: "english", search_analyzer: "standard" },
              featureType: "fulltext",
              name: "fulltext",
            },
          ],
        },
      ],
    };
    loadAnalyzerCapabilitiesMock.mockResolvedValue({
      errorMessage: null,
      options: ["standard", "english"],
      state: "ready",
    });
    updateCatalogResourceMock.mockResolvedValue(configured);

    render(
      <MemoryRouter>
        <IndexConfigFormPanel active canViewTasks={false} resource={configured} />
      </MemoryRouter>,
    );

    const save = screen.getByRole("button", { name: "dataCatalog.build.saveIndexConfig" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.build.featureConfig" }));
    const editor = await screen.findByRole("dialog");
    fireEvent.mouseDown(within(editor).getByRole("combobox"));
    fireEvent.click(await screen.findByText("dataCatalog.build.inheritDefaultWithValue"));
    fireEvent.click(save);

    await waitFor(() => expect(updateCatalogResourceMock).toHaveBeenCalledOnce());
    const [, payload] = updateCatalogResourceMock.mock.calls[0] as [string, ResourceUpdateInput];
    expect(payload.indexConfig?.defaultFulltextAnalyzer).toBe("standard");
    expect(payload.schema?.find((field) => field.name === "title")?.features).toContainEqual(
      expect.objectContaining({
        config: { analyzer: "", search_analyzer: "standard" },
        featureType: "fulltext",
      }),
    );
  });

  it("clears the field embedding model when switching to the resource default", async () => {
    const configured: CatalogResource = {
      ...resource,
      category: "api",
      indexConfig: { defaultEmbeddingModel: "model-1", primaryKeyFields: ["id"] },
      schema: [
        { name: "id", type: "integer" },
        {
          name: "title",
          type: "string",
          features: [
            { config: { ignore_above: 256 }, featureType: "keyword", name: "keyword" },
            {
              config: { dimension: 512, embedding_model: "model-2", space_type: "l2" },
              featureType: "vector",
              name: "vector",
            },
          ],
        },
      ],
    };
    loadEmbeddingModelOptionsMock.mockResolvedValue({
      errorMessage: null,
      options: [
        { dimensions: 1024, id: "model-1", name: "Model 1" },
        { dimensions: 512, id: "model-2", name: "Model 2" },
      ],
      state: "ready",
    });
    updateCatalogResourceMock.mockResolvedValue(configured);

    render(
      <MemoryRouter>
        <IndexConfigFormPanel active canViewTasks={false} resource={configured} />
      </MemoryRouter>,
    );

    const save = screen.getByRole("button", { name: "dataCatalog.build.saveIndexConfig" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.build.featureConfig" }));
    const editor = await screen.findByRole("dialog");
    fireEvent.mouseDown(within(editor).getByRole("combobox"));
    fireEvent.click(await screen.findByText("dataCatalog.build.inheritDefaultWithValue"));
    fireEvent.click(save);

    await waitFor(() => expect(updateCatalogResourceMock).toHaveBeenCalledOnce());
    const [, payload] = updateCatalogResourceMock.mock.calls[0] as [string, ResourceUpdateInput];
    expect(payload.indexConfig?.defaultEmbeddingModel).toBe("model-1");
    expect(payload.schema?.find((field) => field.name === "title")?.features).toContainEqual(
      expect.objectContaining({
        config: { embedding_model: "", space_type: "l2" },
        featureType: "vector",
      }),
    );
  });

  it.each([
    { action: "switch the default model", modelOverride: "", nextDefault: "model-2" },
    { action: "clear the default with a model override", modelOverride: "model-1" },
    { action: "clear the default used by the vector result", modelOverride: "" },
  ])(
    "validates the vector result model when users $action",
    async ({ modelOverride, nextDefault }) => {
      const configured: CatalogResource = {
        ...resource,
        category: "table",
        indexConfig: { defaultEmbeddingModel: "model-1", primaryKeyFields: ["id"] },
        schema: [
          {
            name: "id",
            originalName: "id",
            originalType: "integer",
            type: "integer",
            filterable: false,
          },
          {
            name: "title",
            originalName: "title",
            originalType: "varchar",
            type: "string",
            filterable: false,
            features: [
              { config: { ignore_above: 256 }, featureType: "keyword", name: "keyword" },
              { featureType: "vector", name: "vector", refProperty: "title_embedding" },
            ],
          },
          {
            name: "title_embedding",
            originalName: "title_embedding",
            originalType: "vector",
            type: "vector",
            filterable: false,
            features: [
              {
                config: { dimension: 512, embedding_model: modelOverride, space_type: "l2" },
                featureType: "vector",
                name: "embedding",
              },
            ],
          },
        ],
      };
      loadEmbeddingModelOptionsMock.mockResolvedValue({
        errorMessage: null,
        options: [
          { dimensions: 512, id: "model-1", name: "Model 1" },
          { dimensions: 768, id: "model-2", name: "Model 2" },
        ],
        state: "ready",
      });
      updateCatalogResourceMock.mockResolvedValue(configured);

      render(
        <MemoryRouter>
          <IndexConfigFormPanel active canViewTasks={false} resource={configured} />
        </MemoryRouter>,
      );

      const select = await screen.findByRole("combobox", {
        name: "dataCatalog.build.defaultEmbeddingModel",
      });
      await waitFor(() => expect(select).toBeEnabled());
      if (nextDefault) {
        fireEvent.mouseDown(select);
        fireEvent.click(await screen.findByText("Model 2 - 768d"));
      } else {
        const clear = select.closest(".ant-select")?.querySelector(".ant-select-clear");
        expect(clear).toBeInTheDocument();
        fireEvent.mouseDown(clear as HTMLElement);
      }
      fireEvent.click(screen.getByRole("button", { name: "dataCatalog.build.saveIndexConfig" }));

      if (!nextDefault && !modelOverride) {
        expect(updateCatalogResourceMock).not.toHaveBeenCalled();
        expect(
          screen.getByText("dataCatalog.build.modelRequired", { selector: ".ant-alert-message" }),
        ).toBeInTheDocument();
        return;
      }
      await waitFor(() => expect(updateCatalogResourceMock).toHaveBeenCalledOnce());
      const [, payload] = updateCatalogResourceMock.mock.calls[0] as [string, ResourceUpdateInput];
      expect(payload.indexConfig?.defaultEmbeddingModel).toBe(nextDefault);
      expect(payload.schema?.find((field) => field.name === "title")?.features).toContainEqual({
        featureType: "vector",
        name: "vector",
        refProperty: "title_embedding",
      });
      expect(payload.schema?.find((field) => field.name === "title_embedding")?.features).toEqual([
        {
          config: { embedding_model: modelOverride, space_type: "l2" },
          featureType: "vector",
          name: "embedding",
        },
      ]);
    },
  );

  it.each([
    { action: "cleared", resourceAnalyzer: undefined },
    { action: "changed", resourceAnalyzer: "english" },
    { action: "unchanged", resourceAnalyzer: "standard" },
  ])(
    "preserves explicit and inherited analyzers when the resource default is $action",
    async ({ action, resourceAnalyzer }) => {
      const configured: CatalogResource = {
        ...resource,
        category: "api",
        indexConfig: { defaultFulltextAnalyzer: "standard", primaryKeyFields: ["id"] },
        schema: [
          { name: "id", type: "integer" },
          {
            name: "title",
            type: "text",
            features: [
              {
                config: { doc_values: false, ignore_above: 256 },
                featureType: "keyword",
                name: "keyword",
              },
              { config: { analyzer: "standard" }, featureType: "fulltext", name: "fulltext" },
              {
                config: { dimension: 1024, embedding_model: "model-1", space_type: "l2" },
                featureType: "vector",
                name: "vector",
              },
            ],
          },
          {
            name: "notes",
            type: "text",
            features: [
              { config: { ignore_above: 256 }, featureType: "keyword", name: "keyword" },
              { config: {}, featureType: "fulltext", name: "fulltext" },
            ],
          },
        ],
      };
      loadAnalyzerCapabilitiesMock.mockResolvedValue({
        errorMessage: null,
        options: ["standard", "english"],
        state: "ready",
      });
      updateCatalogResourceMock.mockResolvedValue(configured);

      render(
        <MemoryRouter>
          <IndexConfigFormPanel active canViewTasks={false} resource={configured} />
        </MemoryRouter>,
      );

      const save = screen.getByRole("button", { name: "dataCatalog.build.saveIndexConfig" });
      await waitFor(() => expect(save).toBeEnabled());
      const defaultAnalyzer = screen.getAllByRole("combobox")[0];
      if (action === "cleared") {
        const clear = defaultAnalyzer.closest(".ant-select")?.querySelector(".ant-select-clear");
        expect(clear).toBeInTheDocument();
        fireEvent.mouseDown(clear as HTMLElement);
      } else if (action === "changed") {
        fireEvent.mouseDown(defaultAnalyzer);
        fireEvent.click(await screen.findByText("dataCatalog.build.analyzers.english"));
      } else {
        fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "512" } });
      }
      fireEvent.click(save);

      await waitFor(() => expect(updateCatalogResourceMock).toHaveBeenCalledOnce());
      const [, payload] = updateCatalogResourceMock.mock.calls[0] as [string, ResourceUpdateInput];
      expect(payload.indexConfig?.defaultFulltextAnalyzer).toBe(resourceAnalyzer);
      const title = payload.schema?.find((field) => field.name === "title");
      const notes = payload.schema?.find((field) => field.name === "notes");
      expect(title?.features).toContainEqual(
        expect.objectContaining({
          config: { doc_values: false, ignore_above: 256 },
          featureType: "keyword",
        }),
      );
      expect(title?.features).toContainEqual(
        expect.objectContaining({ config: { analyzer: "standard" }, featureType: "fulltext" }),
      );
      expect(title?.features).toContainEqual(
        expect.objectContaining({
          config: { embedding_model: "model-1", space_type: "l2" },
          featureType: "vector",
        }),
      );
      expect(notes?.features).toContainEqual(
        expect.objectContaining({ config: undefined, featureType: "fulltext" }),
      );
    },
  );

  it.each([
    { label: "missing features" },
    {
      label: "string ignore_above",
      features: [
        { config: { ignore_above: "256" }, featureType: "keyword" },
        { config: {}, featureType: "fulltext" },
      ],
    },
  ] as const)("repairs legacy schema with $label on save without a draft edit", async (target) => {
    const legacy: CatalogResource = {
      ...resource,
      category: "api",
      indexConfig: { primaryKeyFields: ["id"] },
      schema: [
        { name: "id", type: "integer" },
        {
          name: "title",
          type: "text",
          features: target.features ? [...target.features] : undefined,
        },
      ],
    };
    updateCatalogResourceMock.mockImplementation((_id: string, input: ResourceUpdateInput) =>
      Promise.resolve({ ...legacy, schema: input.schema ?? legacy.schema }),
    );

    render(
      <MemoryRouter>
        <IndexConfigFormPanel active canViewTasks={false} resource={legacy} />
      </MemoryRouter>,
    );

    expect(screen.getByText("dataCatalog.build.saveMissingBuildFeatures")).toBeVisible();
    expect(screen.queryByText("dataCatalog.build.configCanBuildYes")).toBeNull();
    const save = screen.getByRole("button", { name: "dataCatalog.build.saveIndexConfig" });
    expect(save).toBeEnabled();
    fireEvent.click(save);

    await waitFor(() => expect(updateCatalogResourceMock).toHaveBeenCalledOnce());
    const [, payload] = updateCatalogResourceMock.mock.calls[0] as [string, ResourceUpdateInput];
    const title = payload.schema?.find((field) => field.name === "title");
    expect(title?.features).toEqual([
      expect.objectContaining({ config: { ignore_above: 256 }, featureType: "keyword" }),
      expect.objectContaining({ config: undefined, featureType: "fulltext" }),
    ]);
    expect(await screen.findByText("dataCatalog.build.configCanBuildYes")).toBeVisible();
    expect(screen.queryByText("dataCatalog.build.saveMissingBuildFeatures")).toBeNull();
  });

  it("saves a query view's composite date and integer primary key in selection order", async () => {
    const view: CatalogResource = {
      ...resource,
      category: "logical_view",
      logicalType: "query",
      logicalViewDefinition: { queryFormat: "sql", query: "SELECT id, booked_on FROM {{orders}}" },
      schema: [
        { name: "id", type: "integer" },
        { name: "booked_on", type: "date" },
      ],
    };
    updateCatalogResourceMock.mockResolvedValue(view);
    render(
      <MemoryRouter>
        <IndexConfigFormPanel active resource={view} />
      </MemoryRouter>,
    );

    const keyLabel = screen
      .getAllByText("dataCatalog.build.rolePrimaryKey")
      .find((node) => node.closest("label"))
      ?.closest("label") as HTMLElement;
    const primaryKey = within(keyLabel).getByRole("combobox");
    await waitFor(() => expect(primaryKey).toBeEnabled());
    expect(screen.queryByText("dataCatalog.build.roleIncrementalKey")).toBeNull();
    fireEvent.mouseDown(primaryKey);
    fireEvent.click(
      await screen.findByText("booked_on", { selector: ".ant-select-item-option-content small" }),
    );
    fireEvent.click(
      await screen.findByText("id", { selector: ".ant-select-item-option-content small" }),
    );
    expect(await screen.findByText("dataCatalog.build.configCanBuildYes")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.build.saveIndexConfig" }));

    await waitFor(() => expect(updateCatalogResourceMock).toHaveBeenCalledOnce());
    const [, payload] = updateCatalogResourceMock.mock.calls[0] as [string, ResourceUpdateInput];
    expect(payload.indexConfig?.primaryKeyFields).toEqual(["booked_on", "id"]);
    expect(payload.indexConfig?.incrementalFields).toBeUndefined();
    expect(payload.logicalViewDefinition).toEqual(view.logicalViewDefinition);
  });

  it("marks a resource with an unknown decimal declaration as not buildable", async () => {
    const decimalResource: CatalogResource = {
      ...resource,
      indexConfig: { incrementalFields: ["id"], primaryKeyFields: ["id"] },
      schema: [
        { name: "id", type: "integer" },
        {
          name: "title",
          type: "string",
          features: [{ config: { ignore_above: 256 }, featureType: "keyword" }],
        },
        { name: "price", type: "decimal", originalType: "numeric" },
      ],
    };
    render(
      <MemoryRouter>
        <IndexConfigFormPanel active resource={decimalResource} />
      </MemoryRouter>,
    );
    expect(await screen.findByText("dataCatalog.build.decimalSchemaUnsupported")).toBeTruthy();
    expect(screen.getByText("dataCatalog.build.configCannotBuild")).toBeTruthy();
    expect(screen.queryByText("dataCatalog.build.configCanBuildYes")).toBeNull();
  });

  it("offers and saves a discovered NUMERIC with zero scale as both build keys", async () => {
    const numericResource: CatalogResource = {
      ...resource,
      indexConfig: { primaryKeyFields: [], incrementalFields: [] },
      schema: [
        {
          name: "title",
          type: "string",
          features: [{ config: { ignore_above: 256 }, featureType: "keyword" }],
        },
        {
          name: "order_number",
          originalName: "ORDER_NUMBER",
          originalType: "numeric",
          type: "decimal",
        },
      ],
      sourceMetadata: {
        columns: [{ name: "ORDER_NUMBER", numPrecision: 38, numScale: 0 }],
      },
    };
    updateCatalogResourceMock.mockResolvedValue(numericResource);

    render(
      <MemoryRouter>
        <IndexConfigFormPanel active resource={numericResource} />
      </MemoryRouter>,
    );

    for (const fieldLabel of ["rolePrimaryKey", "roleIncrementalKey"]) {
      const label = screen
        .getAllByText(`dataCatalog.build.${fieldLabel}`)
        .find((node) => node.closest("label"))
        ?.closest("label") as HTMLElement;
      const combobox = within(label).getByRole("combobox");
      await waitFor(() => expect(combobox).toBeEnabled());
      fireEvent.mouseDown(combobox);
      const dropdown = document.querySelector(
        ".ant-select-dropdown:not(.ant-select-dropdown-hidden)",
      ) as HTMLElement;
      fireEvent.click(
        within(dropdown).getByText(
          (text, node) => text === "order_number" && node?.tagName === "SMALL",
        ),
      );
      fireEvent.mouseDown(document.body);
    }

    expect(await screen.findByText("dataCatalog.build.configCanBuildYes")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.build.saveIndexConfig" }));
    await waitFor(() => expect(updateCatalogResourceMock).toHaveBeenCalledTimes(1));
    const [resourceId, payload] = updateCatalogResourceMock.mock.calls[0] as [
      string,
      ResourceUpdateInput,
    ];
    expect(resourceId).toBe(numericResource.id);
    expect(payload.indexConfig).toMatchObject({
      primaryKeyFields: ["order_number"],
      incrementalFields: ["order_number"],
    });
  });

  it("preserves analyzer capabilities when the same resource is refreshed", async () => {
    const { rerender } = render(
      <MemoryRouter>
        <IndexConfigFormPanel active resource={resource} />
      </MemoryRouter>,
    );

    await waitFor(() => expect(loadAnalyzerCapabilitiesMock).toHaveBeenCalledTimes(1));

    rerender(
      <MemoryRouter>
        <IndexConfigFormPanel active resource={{ ...resource }} />
      </MemoryRouter>,
    );

    await waitFor(() => expect(loadAnalyzerCapabilitiesMock).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("dataCatalog.build.analyzersLoading")).toBeNull();
  });

  it.each([
    "Short",
    "QA_EN_MM_Embedding_20261021_ReportingWarehouse",
    "用于中文检索与报告分析的默认向量模型_20261117",
  ])("keeps the full model label %s available and saves its ID", async (name) => {
    const modelId = "long-name-model";
    const label = `${name} - 1024d`;
    loadEmbeddingModelOptionsMock.mockResolvedValue({
      errorMessage: null,
      options: [{ dimensions: 1024, id: modelId, name }],
      state: "ready",
    });
    updateCatalogResourceMock.mockImplementation((_id: string, payload: ResourceUpdateInput) =>
      Promise.resolve({ ...resource, indexConfig: payload.indexConfig, schema: payload.schema }),
    );
    render(
      <MemoryRouter>
        <IndexConfigFormPanel active resource={resource} />
      </MemoryRouter>,
    );

    const select = await screen.findByRole("combobox", {
      name: "dataCatalog.build.defaultEmbeddingModel",
    });
    await waitFor(() => expect(select).toBeEnabled());
    fireEvent.mouseDown(select);
    fireEvent.click(
      await screen.findByText(label, { selector: ".ant-select-item-option-content" }),
    );
    fireEvent.focus(select);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(label);
    fireEvent.blur(select);

    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.build.saveIndexConfig" }));
    await waitFor(() => expect(updateCatalogResourceMock).toHaveBeenCalledTimes(1));
    const [, payload] = updateCatalogResourceMock.mock.calls[0] as [string, ResourceUpdateInput];
    expect(payload.indexConfig?.defaultEmbeddingModel).toBe(modelId);
    expect(payload.tags).toEqual(["orders"]);

    const control = select.closest(".ant-select");
    const clearButton = control?.querySelector(".ant-select-clear");
    expect(clearButton).not.toBeNull();
    fireEvent.mouseDown(clearButton as HTMLElement);
    await waitFor(() => expect(control?.querySelector(".ant-select-selection-item")).toBeNull());
    expect(select).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.build.saveIndexConfig" }));
    await waitFor(() => expect(updateCatalogResourceMock).toHaveBeenCalledTimes(2));
    const [, cleared] = updateCatalogResourceMock.mock.calls[1] as [string, ResourceUpdateInput];
    expect(cleared.indexConfig?.defaultEmbeddingModel).toBeUndefined();
  });

  it.each([
    { state: "empty", options: [], errorMessage: null, message: "dataCatalog.build.noModels" },
    {
      state: "error",
      options: [],
      errorMessage: "offline",
      message: "dataCatalog.build.modelsLoadError",
    },
    {
      state: "ready",
      options: [{ id: "other-model", name: "Other model", dimensions: 1024 }],
      errorMessage: null,
      message: "dataCatalog.build.savedModelUnavailable",
    },
  ])(
    "keeps the saved default model when the registry is $state",
    async ({ message, ...registry }) => {
      loadEmbeddingModelOptionsMock.mockResolvedValue(registry);
      const opened: CatalogResource = {
        ...resource,
        category: "api",
        indexConfig: { defaultEmbeddingModel: "saved-model" },
        expectedUpdateTime: 100,
      };
      render(
        <MemoryRouter>
          <IndexConfigFormPanel active canViewTasks={false} resource={opened} />
        </MemoryRouter>,
      );
      await screen.findByText(message);
      fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "512" } });
      fireEvent.click(screen.getByRole("button", { name: "dataCatalog.build.saveIndexConfig" }));

      await waitFor(() => expect(updateCatalogResourceMock).toHaveBeenCalledOnce());
      const [, payload] = updateCatalogResourceMock.mock.calls[0] as [string, ResourceUpdateInput];
      expect(payload.indexConfig).toMatchObject({
        defaultKeywordIgnoreAbove: 512,
        defaultEmbeddingModel: "saved-model",
      });
    },
  );

  it("shows capability checking instead of incomplete configuration while analyzers load", () => {
    loadAnalyzerCapabilitiesMock.mockReturnValue(new Promise(() => undefined));
    const textResource: CatalogResource = {
      ...resource,
      indexConfig: {
        defaultFulltextAnalyzer: "standard",
        incrementalFields: ["id"],
        primaryKeyFields: ["id"],
      },
      schema: [
        { name: "id", type: "integer" },
        {
          features: [
            { config: { ignore_above: 256 }, featureType: "keyword" },
            { config: { analyzer: "standard" }, featureType: "fulltext" },
          ],
          name: "content",
          type: "text",
        },
      ],
    };

    render(
      <MemoryRouter>
        <IndexConfigFormPanel active resource={textResource} />
      </MemoryRouter>,
    );

    expect(screen.getByText("dataCatalog.build.configChecking")).toBeTruthy();
    expect(screen.queryByText("dataCatalog.build.configCannotBuild")).toBeNull();
  });

  it("loads only the latest active task when configuring an index", async () => {
    render(
      <MemoryRouter>
        <IndexConfigFormPanel active resource={resource} />
      </MemoryRouter>,
    );

    await waitFor(() =>
      expect(listBuildTaskPageMock).toHaveBeenCalledWith(
        {
          direction: "desc",
          limit: 1,
          resourceId: resource.id,
          sort: "create_time",
          statuses: ["pending", "running", "stopping"],
        },
        { skipErrorToast: true },
      ),
    );
  });

  it("keeps configuration editing locked when task status cannot be loaded", async () => {
    listBuildTaskPageMock.mockRejectedValue(new Error("task status unavailable"));
    render(
      <MemoryRouter>
        <IndexConfigFormPanel active canViewTasks resource={resource} />
      </MemoryRouter>,
    );

    expect(
      await screen.findByText("dataCatalog.resourceWorkspace.taskStatusUnavailable"),
    ).toBeInTheDocument();
    expect(listBuildTaskPageMock).toHaveBeenCalledWith(
      {
        direction: "desc",
        limit: 1,
        resourceId: resource.id,
        sort: "create_time",
        statuses: ["pending", "running", "stopping"],
      },
      { skipErrorToast: true },
    );
    expect(
      screen.getByRole("button", { name: "dataCatalog.build.saveIndexConfig" }),
    ).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.build.saveIndexConfig" }));
    expect(updateCatalogResourceMock).not.toHaveBeenCalled();
  });

  it("keeps configuration editing locked until task status is confirmed", () => {
    listBuildTaskPageMock.mockImplementation(() => new Promise(() => undefined));
    render(
      <MemoryRouter>
        <IndexConfigFormPanel active canViewTasks resource={resource} />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole("button", { name: "dataCatalog.build.saveIndexConfig" }),
    ).toBeDisabled();
  });

  it("shows type, source display name, and field name for primary and incremental keys", async () => {
    const keyResource: CatalogResource = {
      ...resource,
      schema: [
        { name: "id", displayName: "订单ID", type: "integer" },
        { name: "updated_at", displayName: "updated_at", type: "datetime" },
      ],
      indexConfig: { primaryKeyFields: ["id"], incrementalFields: ["updated_at"] },
    };

    render(
      <MemoryRouter>
        <IndexConfigFormPanel active resource={keyResource} />
      </MemoryRouter>,
    );

    const primarySummary = screen
      .getAllByText("dataCatalog.build.rolePrimaryKey")
      .find((node) => !node.closest("label"))
      ?.closest('[class*="configMetric"]') as HTMLElement;
    const incrementalSummary = screen
      .getAllByText("dataCatalog.build.roleIncrementalKey")
      .find((node) => !node.closest("label"))
      ?.closest('[class*="configMetric"]') as HTMLElement;
    expect(within(primarySummary).getByText("int")).toBeTruthy();
    expect(within(primarySummary).getByText("订单ID")).toBeTruthy();
    expect(within(primarySummary).getByText("id")).toBeTruthy();
    expect(within(incrementalSummary).getByText("datetime")).toBeTruthy();
    expect(within(incrementalSummary).getAllByText("updated_at")).toHaveLength(2);

    const primary = screen
      .getAllByText("dataCatalog.build.rolePrimaryKey")
      .find((node) => node.closest("label"))
      ?.closest("label") as HTMLElement;
    const incremental = screen
      .getAllByText("dataCatalog.build.roleIncrementalKey")
      .find((node) => node.closest("label"))
      ?.closest("label") as HTMLElement;
    await waitFor(() => {
      expect(within(primary).getByText("int")).toBeTruthy();
      expect(within(primary).getByText("订单ID")).toBeTruthy();
      expect(within(primary).getByText("id")).toBeTruthy();
      expect(within(incremental).getByText("datetime")).toBeTruthy();
      expect(within(incremental).getAllByText("updated_at")).toHaveLength(2);
    });

    fireEvent.mouseDown(within(primary).getByRole("combobox"));
    const dropdown = document.querySelector(
      ".ant-select-dropdown:not(.ant-select-dropdown-hidden)",
    ) as HTMLElement;
    expect(within(dropdown).getByText("int")).toBeTruthy();
    expect(within(dropdown).getByText("订单ID")).toBeTruthy();
    expect(
      within(dropdown)
        .getAllByText("id")
        .some((node) => node.tagName === "SMALL"),
    ).toBe(true);
  });

  it("checks task status before editing when task access becomes available", async () => {
    listBuildTaskPageMock.mockImplementation(() => new Promise(() => undefined));
    const { rerender } = render(
      <MemoryRouter>
        <IndexConfigFormPanel active canViewTasks={false} resource={resource} />
      </MemoryRouter>,
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", {
          name: "dataCatalog.build.saveIndexConfig",
        }),
      ).toBeEnabled(),
    );

    rerender(
      <MemoryRouter>
        <IndexConfigFormPanel active canViewTasks resource={resource} />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole("button", { name: "dataCatalog.build.saveIndexConfig" }),
    ).toBeDisabled();
    await waitFor(() => expect(listBuildTaskPageMock).toHaveBeenCalledTimes(1));
  });

  it("does not query task history without task_manage but keeps configuration editable", async () => {
    updateCatalogResourceMock.mockResolvedValue(resource);
    render(
      <MemoryRouter>
        <IndexConfigFormPanel active canViewTasks={false} resource={resource} />
      </MemoryRouter>,
    );

    expect(listBuildTaskPageMock).not.toHaveBeenCalled();
    fireEvent.click(
      await screen.findByRole("button", {
        name: "dataCatalog.build.saveIndexConfig",
      }),
    );
    await waitFor(() => expect(updateCatalogResourceMock).toHaveBeenCalledTimes(1));
  });

  it.each([
    ["VegaBackend.BuildTask.Exist", "dataCatalog.build.activeTaskLocked"],
    ["VegaBackend.BuildTask.HasRunningExecution", "dataCatalog.build.activeTaskLocked"],
    ["VegaBackend.Resource.UpdateConflict", "dataCatalog.build.resourceUpdateConflict"],
  ])("reports backend conflict %s with the appropriate message", async (code, expectedMessage) => {
    const conflictError = new AxiosError("Build task running", undefined, undefined, undefined, {
      config: { headers: new AxiosHeaders() },
      data: {
        description: "A build task is running",
        error_code: code,
      },
      headers: new AxiosHeaders(),
      status: 409,
      statusText: "Conflict",
    });
    updateCatalogResourceMock.mockRejectedValue(conflictError);
    render(
      <MemoryRouter>
        <IndexConfigFormPanel active canViewTasks={false} resource={resource} />
      </MemoryRouter>,
    );

    fireEvent.click(
      await screen.findByRole("button", {
        name: "dataCatalog.build.saveIndexConfig",
      }),
    );
    await waitFor(() => expect(updateCatalogResourceMock).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(expectedMessage)).toBeInTheDocument();
    expect(
      screen.queryByText(
        expectedMessage === "dataCatalog.build.resourceUpdateConflict"
          ? "dataCatalog.build.activeTaskLocked"
          : "dataCatalog.build.resourceUpdateConflict",
      ),
    ).toBeNull();
  });

  it("uses the form's resource version when another index configuration has been saved", async () => {
    const opened: CatalogResource = {
      ...resource,
      expectedUpdateTime: 100,
      indexConfig: { defaultKeywordIgnoreAbove: 256 },
    };
    const concurrent: CatalogResource = {
      ...opened,
      expectedUpdateTime: 101,
      localIndexName: "orders-v2",
      localIndexStatus: "available",
      indexConfig: { defaultKeywordIgnoreAbove: 1024 },
    };
    getCatalogResourceMock.mockResolvedValue(concurrent);
    const conflict = new AxiosError("Changed resource", undefined, undefined, undefined, {
      config: { headers: new AxiosHeaders() },
      data: { error_code: "VegaBackend.Resource.UpdateConflict" },
      headers: new AxiosHeaders(),
      status: 409,
      statusText: "Conflict",
    });
    updateCatalogResourceMock.mockImplementation((_id: string, input: ResourceUpdateInput) =>
      input.expectedUpdateTime === concurrent.expectedUpdateTime
        ? Promise.resolve({ ...concurrent, indexConfig: input.indexConfig })
        : Promise.reject(conflict),
    );
    render(
      <MemoryRouter>
        <IndexConfigFormPanel active canViewTasks={false} resource={opened} />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.build.saveIndexConfig" }));

    expect(await screen.findByText("dataCatalog.build.resourceUpdateConflict")).toBeVisible();
    expect(updateCatalogResourceMock).toHaveBeenCalledOnce();
    const [, payload] = updateCatalogResourceMock.mock.calls[0] as [string, ResourceUpdateInput];
    expect(payload.expectedUpdateTime).toBe(opened.expectedUpdateTime);
  });

  it.each(["first build", "rebuild", "second conflict", "query view"] as const)(
    "retries a save with the new resource version after an index publication (%s)",
    async (publication) => {
      const opened: CatalogResource = {
        ...resource,
        expectedUpdateTime: 100,
        indexConfig: { defaultKeywordIgnoreAbove: 256 },
        ...(publication === "rebuild"
          ? { localIndexName: "orders-v1", localIndexStatus: "available" }
          : {}),
        ...(publication === "query view"
          ? {
              category: "logical_view",
              logicalType: "query",
              logicalViewDefinition: { queryFormat: "sql", query: "SELECT title FROM {{orders}}" },
            }
          : {}),
      };
      const published: CatalogResource = {
        ...opened,
        expectedUpdateTime: 101,
        updateTime: "2026-08-11T00:00:01Z",
        localIndexName: "orders-v2",
        localIndexStatus: "available",
      };
      const conflict = new AxiosError("Changed resource", undefined, undefined, undefined, {
        config: { headers: new AxiosHeaders() },
        data: { error_code: "VegaBackend.Resource.UpdateConflict" },
        headers: new AxiosHeaders(),
        status: 409,
        statusText: "Conflict",
      });
      getCatalogResourceMock.mockResolvedValue(published);
      updateCatalogResourceMock
        .mockRejectedValueOnce(conflict)
        .mockImplementation((_id: string, input: ResourceUpdateInput) =>
          publication === "second conflict"
            ? Promise.reject(conflict)
            : Promise.resolve({
                ...published,
                expectedUpdateTime: 102,
                indexConfig: input.indexConfig,
              }),
        );
      const onSaved = vi.fn();
      render(
        <MemoryRouter>
          <IndexConfigFormPanel active canViewTasks={false} onSaved={onSaved} resource={opened} />
        </MemoryRouter>,
      );

      const limit = screen.getByRole("spinbutton");
      fireEvent.change(limit, { target: { value: "512" } });
      fireEvent.click(screen.getByRole("button", { name: "dataCatalog.build.saveIndexConfig" }));

      if (publication === "second conflict") {
        expect(await screen.findByText("dataCatalog.build.resourceUpdateConflict")).toBeVisible();
        expect(onSaved).not.toHaveBeenCalled();
      } else {
        await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
        expect(messageErrorMock).not.toHaveBeenCalled();
      }
      expect(getCatalogResourceMock).toHaveBeenCalledExactlyOnceWith(opened.id);
      expect(updateCatalogResourceMock).toHaveBeenCalledTimes(2);
      const [[, initial], [, retry]] = updateCatalogResourceMock.mock.calls as [
        string,
        ResourceUpdateInput,
      ][];
      expect(initial.expectedUpdateTime).toBe(100);
      expect(retry).toEqual({ ...initial, expectedUpdateTime: 101 });
      expect(retry.indexConfig?.defaultKeywordIgnoreAbove).toBe(512);
      expect(limit).toHaveValue(512);
    },
  );

  it.each([
    {
      label: "binds",
      savedModel: undefined,
      selection: "Model 1 - 1024d",
      expectedModel: "model-1",
    },
    {
      label: "clears",
      savedModel: "model-1",
      selection: "dataCatalog.build.nativeVectorNumericOnly",
      expectedModel: "",
      emptyRegistry: true,
    },
    {
      label: "inherits the resource default as",
      savedModel: "model-1",
      defaultModel: "model-1",
      selfReference: true,
      selection: "dataCatalog.build.inheritDefaultWithValue",
      expectedModel: "",
    },
  ])(
    "$label the optional query model for a native physical vector field",
    async ({
      savedModel,
      defaultModel,
      emptyRegistry,
      selfReference,
      selection,
      expectedModel,
    }) => {
      const vector = {
        name: "payload.embedding",
        originalName: "payload.embedding",
        originalType: "knn_vector",
        type: "vector",
        attributes: { dimension: 1024, data_type: "float" },
        filterable: false,
        ...(savedModel
          ? {
              features: [
                {
                  name: "vector",
                  featureType: "vector" as const,
                  isNative: false,
                  ...(selfReference ? { refProperty: "payload.embedding" } : {}),
                  config: {
                    dimension: 1024,
                    embedding_model: savedModel,
                    space_type: "cosinesimil",
                  },
                },
              ],
            }
          : {}),
      };
      const alias = {
        name: "embedding_alias",
        originalName: "embedding_alias",
        originalType: "alias",
        type: "vector",
        attributes: { path: "payload.embedding" },
        filterable: false,
      };
      const configured: CatalogResource = {
        ...resource,
        category: "index",
        ...(defaultModel ? { indexConfig: { defaultEmbeddingModel: defaultModel } } : {}),
        schema: [vector, alias],
      };
      if (emptyRegistry) {
        loadEmbeddingModelOptionsMock.mockResolvedValueOnce({
          errorMessage: null,
          options: [],
          state: "empty",
        });
      }
      updateCatalogResourceMock.mockResolvedValue(configured);

      render(
        <MemoryRouter>
          <IndexConfigFormPanel active resource={configured} />
        </MemoryRouter>,
      );

      const edit = { name: "dataCatalog.build.featureConfig" };
      const vectorRow = screen.getByRole("row", { name: /payload\.embedding/ });
      const aliasRow = screen.getByRole("row", { name: /embedding_alias/ });
      expect(within(aliasRow).queryByRole("button", edit)).toBeNull();
      fireEvent.click(within(vectorRow).getByRole("button", edit));
      const drawer = await screen.findByRole("dialog");
      expect(within(drawer).getByText("dataCatalog.build.nativeVectorDimension")).toBeVisible();
      expect(within(drawer).getByText("1024")).toBeVisible();
      const model = within(drawer).getByRole("combobox", {
        name: "dataCatalog.build.nativeVectorQueryModel",
      });
      await waitFor(() => expect(model).toBeEnabled());
      fireEvent.mouseDown(model);
      fireEvent.click(
        await screen.findByText(selection, { selector: ".ant-select-item-option-content" }),
      );

      fireEvent.click(screen.getByRole("button", { name: "dataCatalog.build.saveIndexConfig" }));
      await waitFor(() => expect(updateCatalogResourceMock).toHaveBeenCalledOnce());
      const [, payload] = updateCatalogResourceMock.mock.calls[0] as [string, ResourceUpdateInput];
      expect(payload.schema?.[0]).toMatchObject({ attributes: vector.attributes });
      expect(payload.schema?.[0].features).toEqual([
        expect.objectContaining({
          featureType: "vector",
          isNative: false,
          config: {
            embedding_model: expectedModel,
            ...(savedModel ? { space_type: "cosinesimil" } : {}),
          },
        }),
      ]);
      expect(payload.schema?.[0].features?.[0].refProperty).toBe(
        selfReference ? vector.name : undefined,
      );
      expect(payload.schema?.[1]).toEqual(alias);
    },
  );

  it("saves native vector fields without a model or adding a binding when the model registry is empty", async () => {
    const vector = {
      name: "embedding",
      originalName: "embedding",
      originalType: "knn_vector",
      type: "vector",
      attributes: { dimension: 1024 },
      filterable: false,
    };
    const inherited = {
      ...vector,
      name: "other_embedding",
      originalName: "other_embedding",
      features: [
        { name: "vector", featureType: "vector" as const, config: { embedding_model: "" } },
      ],
    };
    const configured: CatalogResource = {
      ...resource,
      category: "index",
      schema: [vector, inherited],
    };
    loadEmbeddingModelOptionsMock.mockResolvedValueOnce({
      errorMessage: null,
      options: [],
      state: "empty",
    });
    updateCatalogResourceMock.mockResolvedValue(configured);

    render(
      <MemoryRouter>
        <IndexConfigFormPanel active resource={configured} />
      </MemoryRouter>,
    );

    const save = screen.getByRole("button", { name: "dataCatalog.build.saveIndexConfig" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    await waitFor(() => expect(updateCatalogResourceMock).toHaveBeenCalledOnce());
    const [, payload] = updateCatalogResourceMock.mock.calls[0] as [string, ResourceUpdateInput];
    expect(payload.schema).toEqual([vector, inherited]);
  });

  it("preserves native index subfields and their source analyzers when saving resource defaults", async () => {
    const nativeIndex: CatalogResource = {
      ...resource,
      category: "index",
      indexConfig: { primaryKeyFields: ["title"], incrementalFields: ["updated_at"] },
      schema: [
        {
          name: "title",
          originalName: "title",
          originalType: "text",
          type: "text",
          filterable: false,
          features: [
            { config: { doc_values: false }, featureType: "keyword", name: "raw", isNative: true },
            {
              config: { ignore_above: 10000 },
              featureType: "keyword",
              name: "folded",
              isNative: true,
            },
            {
              config: { analyzer: "source_custom", search_analyzer: "standard" },
              featureType: "fulltext",
              name: "search",
              isNative: true,
            },
            {
              config: { analyzer: "standard" },
              featureType: "fulltext",
              name: "alternate",
              isNative: true,
            },
          ],
        },
        {
          name: "summary",
          originalName: "summary",
          originalType: "keyword",
          type: "string",
          filterable: false,
        },
      ],
    };
    updateCatalogResourceMock.mockResolvedValue(nativeIndex);
    render(
      <MemoryRouter>
        <IndexConfigFormPanel active resource={nativeIndex} />
      </MemoryRouter>,
    );

    expect(screen.queryByText("dataCatalog.build.rolePrimaryKey")).toBeNull();
    expect(screen.queryByText("dataCatalog.build.roleIncrementalKey")).toBeNull();
    expect(screen.queryByText("dataCatalog.build.configCanBuild")).toBeNull();
    expect(listBuildTaskPageMock).not.toHaveBeenCalled();

    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "512" } });
    const save = screen.getByRole("button", { name: "dataCatalog.build.saveIndexConfig" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    await waitFor(() => expect(updateCatalogResourceMock).toHaveBeenCalledOnce());
    const [, payload] = updateCatalogResourceMock.mock.calls[0] as [string, ResourceUpdateInput];
    expect(payload.indexConfig).toMatchObject({
      defaultKeywordIgnoreAbove: 512,
      primaryKeyFields: ["title"],
      incrementalFields: ["updated_at"],
    });
    expect(payload.schema).toEqual(nativeIndex.schema);

    const title = screen.getByRole("row", { name: /title/ });
    fireEvent.click(within(title).getByRole("button", { name: "dataCatalog.build.featureConfig" }));
    const editor = await screen.findByRole("dialog");
    const keywordLimits = within(editor).getAllByRole("spinbutton");
    expect(keywordLimits).toHaveLength(2);
    keywordLimits.forEach((input) => expect(input).toBeDisabled());
    const analyzerSelectors = within(editor).getAllByRole("combobox");
    expect(analyzerSelectors).toHaveLength(2);
    analyzerSelectors.forEach((select) => expect(select).toBeDisabled());
    expect(within(editor).getByText("source_custom")).toBeInTheDocument();
  });

  it.each([
    { isNative: false, name: "folded", error: "dataCatalog.build.duplicateFeatureTypeUnsupported" },
    { isNative: true, name: "raw", error: "dataCatalog.build.duplicateFeatureNames" },
  ])(
    "still rejects native index duplicate configurations with $error",
    async ({ isNative, name, error }) => {
      const nativeIndex: CatalogResource = {
        ...resource,
        category: "index",
        schema: [
          {
            name: "title",
            type: "text",
            features: [
              { featureType: "keyword", name: "raw", isNative },
              { featureType: "keyword", name, isNative },
            ],
          },
        ],
      };
      render(
        <MemoryRouter>
          <IndexConfigFormPanel active resource={nativeIndex} />
        </MemoryRouter>,
      );

      fireEvent.click(
        await screen.findByRole("button", { name: "dataCatalog.build.saveIndexConfig" }),
      );
      expect(
        (await screen.findAllByText(error, { selector: ".ant-alert-message" })).length,
      ).toBeGreaterThan(0);
      expect(updateCatalogResourceMock).not.toHaveBeenCalled();
    },
  );

  it("uses the new resource version after successfully saving the form", async () => {
    const before = { ...resource, expectedUpdateTime: 100 };
    updateCatalogResourceMock.mockResolvedValue({
      ...before,
      expectedUpdateTime: 101,
      indexConfig: { defaultKeywordIgnoreAbove: 1024 },
    });
    render(
      <MemoryRouter>
        <IndexConfigFormPanel active canViewTasks={false} resource={before} />
      </MemoryRouter>,
    );

    const save = screen.getByRole("button", { name: "dataCatalog.build.saveIndexConfig" });
    fireEvent.click(save);
    await waitFor(() => expect(updateCatalogResourceMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    await waitFor(() => expect(updateCatalogResourceMock).toHaveBeenCalledTimes(2));
    const versions = updateCatalogResourceMock.mock.calls.map(
      (call) => (call[1] as ResourceUpdateInput).expectedUpdateTime,
    );
    expect(versions).toEqual([100, 101]);
    const [, secondSave] = updateCatalogResourceMock.mock.calls[1] as [string, ResourceUpdateInput];
    expect(secondSave.indexConfig?.defaultKeywordIgnoreAbove).toBe(1024);
  });

  it.each([
    [
      "zh-CN",
      "dataset",
      409,
      "VegaBackend.InvalidParameter.RequestBody",
      "已有 Dataset 的索引结构或全文字段分词器无法直接修改，需要重建 Dataset 后再应用新配置。",
    ],
    [
      "en-US",
      "dataset",
      409,
      "VegaBackend.InvalidParameter.RequestBody",
      "The existing dataset index structure or fulltext field analyzer cannot be changed directly. Rebuild the dataset to apply the new configuration.",
    ],
    [
      "zh-CN",
      "dataset",
      409,
      "VegaBackend.Resource.UpdateConflict",
      "资源已被其他请求更新，请刷新页面后重新修改并保存索引配置。",
    ],
    [
      "en-US",
      "dataset",
      409,
      "VegaBackend.Resource.UpdateConflict",
      "Another request updated this resource. Refresh the page, then edit and save the index configuration again.",
    ],
    [
      "zh-CN",
      "dataset",
      409,
      "VegaBackend.BuildTask.Exist",
      dataCatalogZhCN.dataCatalog.build.activeTaskLocked,
    ],
    [
      "en-US",
      "dataset",
      409,
      "VegaBackend.BuildTask.HasRunningExecution",
      dataCatalogEnUS.dataCatalog.build.activeTaskLocked,
    ],
    [
      "zh-CN",
      "dataset",
      409,
      "Unknown.Conflict",
      "索引配置保存发生冲突，请刷新资源并检查配置后重试。",
    ],
    [
      "en-US",
      "table",
      409,
      "VegaBackend.InvalidParameter.RequestBody",
      "The index configuration could not be saved due to a conflict. Refresh the resource and review the configuration before retrying.",
    ],
    ["zh-CN", "dataset", 400, "VegaBackend.InvalidParameter.RequestBody", "Invalid analyzer"],
    ["en-US", "dataset", 500, "Internal.Error", "Service unavailable"],
    ["zh-CN", "dataset", 0, "", "Network Error"],
  ] as const)(
    "shows consistent actionable errors for %s %s %s %s",
    async (locale, category, status, code, expectedMessage) => {
      const translations = locale === "zh-CN" ? dataCatalogZhCN : dataCatalogEnUS;
      translateMock.mockImplementation((key: string) => {
        const prefix = "dataCatalog.build.";
        return key.startsWith(prefix)
          ? (((translations.dataCatalog.build as Record<string, unknown>)[
              key.slice(prefix.length)
            ] as string) ?? key)
          : key;
      });
      const dataset: CatalogResource = {
        ...resource,
        category,
        indexConfig: { defaultFulltextAnalyzer: "standard" },
        schema: [{ name: "content", type: "string", features: [{ featureType: "fulltext" }] }],
      };
      loadAnalyzerCapabilitiesMock.mockResolvedValue({
        errorMessage: null,
        options: ["standard", "english"],
        state: "ready",
      });
      const onSaved = vi.fn();
      updateCatalogResourceMock.mockRejectedValue(
        status === 0
          ? new AxiosError("Network Error")
          : new AxiosError("Request failed", undefined, undefined, undefined, {
              config: { headers: new AxiosHeaders() },
              data: {
                error_code: code,
                description:
                  expectedMessage === "Invalid analyzer" ||
                  expectedMessage === "Service unavailable"
                    ? expectedMessage
                    : "无效的请求体",
                error_details:
                  locale === "zh-CN"
                    ? 'dataset fulltext analyzer for field "content" cannot be changed on an existing index; rebuild the dataset instead'
                    : undefined,
              },
              headers: {},
              status,
              statusText: "Request failed",
            }),
      );
      render(
        <MemoryRouter>
          <IndexConfigFormPanel active canViewTasks={false} resource={dataset} onSaved={onSaved} />
        </MemoryRouter>,
      );
      const changesAnalyzer =
        category === "dataset" &&
        status === 409 &&
        code === "VegaBackend.InvalidParameter.RequestBody";
      if (changesAnalyzer) {
        await waitFor(() =>
          expect(screen.queryByText("dataCatalog.build.analyzersLoading")).toBeNull(),
        );
        fireEvent.mouseDown(screen.getAllByRole("combobox")[0]);
        fireEvent.click(await screen.findByText("dataCatalog.build.analyzers.english"));
      }
      fireEvent.click(
        await screen.findByRole("button", { name: translations.dataCatalog.build.saveIndexConfig }),
      );
      expect(await screen.findByText(expectedMessage)).toBeInTheDocument();
      expect(messageErrorMock).toHaveBeenCalledExactlyOnceWith(expectedMessage);
      expect(updateCatalogResourceMock).toHaveBeenCalledWith(resource.id, expect.anything(), {
        skipErrorToast: true,
      });
      expect(onSaved).not.toHaveBeenCalled();
      if (changesAnalyzer) {
        const [, payload] = updateCatalogResourceMock.mock.calls[0] as [
          string,
          ResourceUpdateInput,
        ];
        expect(payload.indexConfig?.defaultFulltextAnalyzer).toBe("english");
        expect(payload.schema?.[0]?.features).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ featureType: "fulltext", config: { analyzer: "english" } }),
          ]),
        );
        expect(screen.getAllByText("dataCatalog.build.analyzers.english").length).toBeGreaterThan(
          0,
        );
        expect(dataset.indexConfig?.defaultFulltextAnalyzer).toBe("standard");
        expect(listBuildTaskPageMock).not.toHaveBeenCalled();
      }
    },
  );

  it.each([
    [
      "Unknown.Conflict",
      "dataCatalog.build.configConflict",
      "Resource cannot be updated in its current state",
      "Enable the resource before editing its index",
    ],
    [
      "Unknown.DescriptionOnly",
      "dataCatalog.build.configConflict",
      "Resource is archived",
      undefined,
    ],
    [
      "VegaBackend.InvalidParameter.RequestBody",
      "dataCatalog.build.datasetRebuildRequired",
      "无效的请求体",
      'dataset fulltext analyzer for field "content" cannot be changed on an existing index; rebuild the dataset instead',
    ],
    [
      "VegaBackend.Resource.UpdateConflict",
      "dataCatalog.build.resourceUpdateConflict",
      "Resource was modified concurrently",
      "Reload the latest resource version",
    ],
  ])(
    "preserves backend diagnostics for conflict %s",
    async (code, summary, description, details) => {
      const dataset: CatalogResource = { ...resource, category: "dataset" };
      updateCatalogResourceMock.mockRejectedValue(
        new AxiosError("Conflict", undefined, undefined, undefined, {
          config: { headers: new AxiosHeaders() },
          data: {
            error_code: code,
            description,
            error_details: details,
            solution: "Review the resource configuration",
            error_link: "https://example.com/errors/resource-conflict",
          },
          headers: {},
          status: 409,
          statusText: "Conflict",
        }),
      );
      render(
        <MemoryRouter>
          <IndexConfigFormPanel active canViewTasks={false} resource={dataset} />
        </MemoryRouter>,
      );
      fireEvent.click(
        await screen.findByRole("button", { name: "dataCatalog.build.saveIndexConfig" }),
      );
      expect(await screen.findByText(summary)).toBeInTheDocument();
      expect(messageErrorMock).toHaveBeenCalledExactlyOnceWith(summary);
      fireEvent.click(screen.getByRole("button", { name: "common.viewDetails" }));
      expect(screen.getByText(`common.error.code: ${code}`)).toBeInTheDocument();
      const diagnostic = screen.getByText((text) => text.startsWith("common.error.details:"));
      expect(diagnostic).toHaveTextContent(description);
      if (details) expect(diagnostic).toHaveTextContent(details);
      expect(
        screen.queryByText("common.error.solution: Review the resource configuration"),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByText("common.error.link: https://example.com/errors/resource-conflict"),
      ).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "common.hideDetails" }));
      expect(screen.queryByText(`common.error.code: ${code}`)).not.toBeInTheDocument();
    },
  );

  it.each(["details", "detail", "error_details"])(
    "shows identical backend description and %s only once",
    async (detailField) => {
      const description = "Resource version changed";
      updateCatalogResourceMock.mockRejectedValue(
        new AxiosError("Conflict", undefined, undefined, undefined, {
          config: { headers: new AxiosHeaders() },
          data: {
            error_code: "VegaBackend.Resource.UpdateConflict",
            ...(detailField === "error_details" ? { description } : {}),
            [detailField]: description,
          },
          headers: {},
          status: 409,
          statusText: "Conflict",
        }),
      );
      render(
        <MemoryRouter>
          <IndexConfigFormPanel active canViewTasks={false} resource={resource} />
        </MemoryRouter>,
      );
      fireEvent.click(
        await screen.findByRole("button", { name: "dataCatalog.build.saveIndexConfig" }),
      );
      await screen.findByText("dataCatalog.build.resourceUpdateConflict");
      fireEvent.click(screen.getByRole("button", { name: "common.viewDetails" }));
      const diagnostic = screen.getByText((text) => text.startsWith("common.error.details:"));
      expect(diagnostic.textContent).toBe(`common.error.details: ${description}`);
    },
  );

  it("drops an in-flight task result when task_manage is revoked", async () => {
    let resolveTasks: ((value: { items: BuildTask[]; total: number }) => void) | null = null;
    listBuildTaskPageMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveTasks = resolve;
        }),
    );
    const { rerender } = render(
      <MemoryRouter>
        <IndexConfigFormPanel active canViewTasks resource={resource} />
      </MemoryRouter>,
    );

    await waitFor(() => expect(listBuildTaskPageMock).toHaveBeenCalledTimes(1));
    rerender(
      <MemoryRouter>
        <IndexConfigFormPanel active canViewTasks={false} resource={resource} />
      </MemoryRouter>,
    );
    await act(async () => {
      resolveTasks?.({
        items: [
          {
            createTime: 1,
            embeddingFields: [],
            embeddingModel: "",
            error: null,
            finishTime: null,
            fulltextAnalyzer: "",
            fulltextFields: [],
            id: "task-1",
            incrementalFields: [],
            lastProgressTime: null,
            mode: "batch",
            modelDimensions: 0,
            primaryKeyFields: [],
            resourceId: resource.id,
            startTime: 1,
            status: "running",
            syncedCount: 0,
            totalCount: 1,
          } satisfies BuildTask,
        ],
        total: 1,
      });
      await Promise.resolve();
    });

    expect(listBuildTaskPageMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("dataCatalog.build.activeTaskLocked")).toBeNull();
    expect(screen.getByRole("button", { name: "dataCatalog.build.saveIndexConfig" })).toBeEnabled();
  });

  it("allows saving a string resource with only its required keyword feature", async () => {
    updateCatalogResourceMock.mockResolvedValue(resource);

    render(
      <MemoryRouter>
        <IndexConfigFormPanel active resource={resource} />
      </MemoryRouter>,
    );

    const saveButton = await screen.findByRole("button", {
      name: "dataCatalog.build.saveIndexConfig",
    });
    await waitFor(() => expect(saveButton).toBeEnabled());
    fireEvent.click(saveButton);

    await waitFor(() => expect(updateCatalogResourceMock).toHaveBeenCalledTimes(1));
    const [, payload] = updateCatalogResourceMock.mock.calls[0] as [string, ResourceUpdateInput];
    expect(payload.schema?.[0]?.features).toContainEqual(
      expect.objectContaining({
        config: { ignore_above: 256 },
        featureType: "keyword",
        name: "keyword",
      }),
    );
  });

  it("only allows renaming generated keyword and fulltext subfields", async () => {
    const configuredResource: CatalogResource = {
      ...resource,
      schema: [
        {
          features: [
            { config: { ignore_above: 256 }, featureType: "keyword", name: "keyword" },
            { config: { analyzer: "standard" }, featureType: "fulltext", name: "search" },
          ],
          name: "title",
          type: "string",
        },
      ],
    };

    render(
      <MemoryRouter>
        <IndexConfigFormPanel active resource={configuredResource} />
      </MemoryRouter>,
    );

    await waitFor(() => expect(loadAnalyzerCapabilitiesMock).toHaveBeenCalled());
    fireEvent.click(
      await screen.findByRole("button", {
        name: "dataCatalog.build.featureConfig",
      }),
    );
    await screen.findByRole("dialog");
    const featureNameInputs = screen.getAllByPlaceholderText(
      "dataCatalog.build.featureNamePlaceholder",
    );
    const keywordName = featureNameInputs.find(
      (input) => input.getAttribute("value") === "keyword",
    );
    const fulltextName = featureNameInputs.find(
      (input) => input.getAttribute("value") === "search",
    );
    expect(keywordName?.hasAttribute("disabled")).toBe(true);
    expect(fulltextName?.hasAttribute("disabled")).toBe(false);
    fireEvent.mouseEnter(keywordName?.parentElement as HTMLElement);
    expect(await screen.findByText("dataCatalog.build.fixedFeatureNameHint")).toBeTruthy();
  });

  it("rejects feature names qualified with their property name", async () => {
    const configuredResource: CatalogResource = {
      ...resource,
      schema: [
        {
          features: [
            { config: { ignore_above: 256 }, featureType: "keyword", name: "keyword" },
            { config: { analyzer: "standard" }, featureType: "fulltext", name: "fulltext" },
          ],
          name: "title",
          type: "text",
        },
      ],
    };

    render(
      <MemoryRouter>
        <IndexConfigFormPanel active resource={configuredResource} />
      </MemoryRouter>,
    );

    fireEvent.click(
      await screen.findByRole("button", {
        name: "dataCatalog.build.featureConfig",
      }),
    );
    const keywordName = await screen.findByDisplayValue("keyword");
    fireEvent.change(keywordName, { target: { value: "title.keyword" } });
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.build.saveIndexConfig" }));

    expect(
      screen.getAllByText("dataCatalog.build.featureNameMustBeRelative").length,
    ).toBeGreaterThan(0);
    expect(updateCatalogResourceMock).not.toHaveBeenCalled();
  });

  it("paginates field feature configuration with ten fields per page", async () => {
    const pagedResource: CatalogResource = {
      ...resource,
      schema: Array.from({ length: 11 }, (_, index) => ({
        name: `field_${index + 1}`,
        type: "string",
      })),
    };

    render(
      <MemoryRouter>
        <IndexConfigFormPanel active resource={pagedResource} />
      </MemoryRouter>,
    );

    expect(screen.getByText("field_1")).toBeTruthy();
    expect(screen.queryByText("field_11")).toBeNull();

    fireEvent.click(screen.getByTitle("2"));

    expect(await screen.findByText("field_11")).toBeTruthy();
    expect(screen.queryByText("field_1")).toBeNull();
  });

  it("keeps vector and full-text metrics visible when build controls are hidden", () => {
    render(
      <MemoryRouter>
        <IndexConfigFormPanel
          active
          hideBuildControls
          resource={{
            ...resource,
            schema: [
              {
                features: [
                  { config: { embedding_model: "model-1" }, featureType: "vector" },
                  { config: { analyzer: "standard" }, featureType: "fulltext" },
                ],
                name: "title",
                type: "string",
              },
            ],
          }}
        />
      </MemoryRouter>,
    );

    expect(screen.queryAllByText("dataCatalog.build.roleEmbedding").length).toBeGreaterThan(0);
    expect(screen.queryAllByText("dataCatalog.build.roleFulltext").length).toBeGreaterThan(0);
    expect(screen.queryByText("dataCatalog.build.configCanBuild")).toBeNull();
  });

  it("hides and removes build key fields for datasets", async () => {
    const datasetResource: CatalogResource = {
      ...resource,
      category: "dataset",
      indexConfig: {
        incrementalFields: ["title"],
        primaryKeyFields: ["title"],
      },
    };
    updateCatalogResourceMock.mockResolvedValue(datasetResource);

    render(
      <MemoryRouter>
        <IndexConfigFormPanel active resource={datasetResource} />
      </MemoryRouter>,
    );

    expect(screen.queryByText("dataCatalog.build.rolePrimaryKey")).toBeNull();
    expect(screen.queryByText("dataCatalog.build.roleIncrementalKey")).toBeNull();
    expect(screen.queryByText("dataCatalog.build.configCanBuild")).toBeNull();

    fireEvent.click(
      await screen.findByRole("button", {
        name: "dataCatalog.build.saveIndexConfig",
      }),
    );

    await waitFor(() => expect(updateCatalogResourceMock).toHaveBeenCalledTimes(1));
    const [, payload] = updateCatalogResourceMock.mock.calls[0] as [string, ResourceUpdateInput];
    expect(payload.indexConfig?.primaryKeyFields).toBeUndefined();
    expect(payload.indexConfig?.incrementalFields).toBeUndefined();
  });

  it("allows inspecting feature configuration but does not submit it when read-only", async () => {
    render(
      <MemoryRouter>
        <IndexConfigFormPanel
          active
          readOnly
          resource={{
            ...resource,
            indexConfig: { primaryKeyFields: ["missing_field"] },
            schema: [
              {
                features: [
                  { config: { ignore_above: 256 }, featureType: "keyword", name: "keyword" },
                ],
                name: "title",
                type: "string",
              },
            ],
          }}
        />
      </MemoryRouter>,
    );

    expect(
      screen.queryByRole("button", {
        name: "dataCatalog.build.saveIndexConfig",
      }),
    ).toBeNull();
    fireEvent.click(
      await screen.findByRole("button", {
        name: "dataCatalog.build.featureConfig",
      }),
    );
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    for (const input of screen.getAllByDisplayValue("256")) {
      expect(input).toBeDisabled();
    }
    expect(
      screen.queryByRole("button", {
        name: "dataCatalog.build.removeInvalidKeyFields",
      }),
    ).toBeNull();
    expect(screen.queryByText("dataCatalog.build.activeTaskLocked")).toBeNull();
    expect(listBuildTaskPageMock).not.toHaveBeenCalled();
    expect(updateCatalogResourceMock).not.toHaveBeenCalled();
  });

  it("configures the required keyword feature for a text field", { timeout: 20_000 }, async () => {
    const textResource: CatalogResource = {
      ...resource,
      indexConfig: { incrementalFields: ["id"], primaryKeyFields: ["id"] },
      schema: [
        { name: "id", type: "string" },
        {
          features: [
            { config: { analyzer: "standard" }, featureType: "fulltext" },
            { config: { embedding_model: "model-1" }, featureType: "vector" },
          ],
          description: "Searchable title",
          name: "title",
          originalDescription: "",
          originalName: "source_title",
          originalType: "longtext",
          type: "text",
        },
      ],
    };
    updateCatalogResourceMock.mockResolvedValue(textResource);

    render(
      <MemoryRouter>
        <IndexConfigFormPanel active resource={textResource} />
      </MemoryRouter>,
    );

    const featureButtons = await screen.findAllByRole("button", {
      name: "dataCatalog.build.featureConfig",
    });
    const titleRow = screen
      .getAllByRole("row")
      .find((row) => row.querySelector("code")?.textContent === "title");
    expect(
      Array.from(titleRow?.querySelectorAll("[data-feature-type]") ?? []).map((tag) =>
        tag.getAttribute("data-feature-type"),
      ),
    ).toEqual(["keyword", "fulltext", "embedding"]);

    fireEvent.click(featureButtons[1]);
    const featureDrawer = await screen.findByRole("dialog");
    expect(
      Array.from(featureDrawer.querySelectorAll("[data-field-meta]")).map((item) =>
        item.getAttribute("data-field-meta"),
      ),
    ).toEqual([
      "name",
      "display-name",
      "type",
      "description",
      "original-name",
      "original-type",
      "original-description",
    ]);
    expect(featureDrawer.querySelector('[data-field-meta="name"]')?.textContent).toContain("title");
    expect(featureDrawer.querySelector('[data-field-meta="original-name"]')?.textContent).toContain(
      "source_title",
    );
    expect(featureDrawer.querySelector('[data-field-meta="original-type"]')?.textContent).toContain(
      "longtext",
    );
    expect(featureDrawer.querySelector('[data-field-meta="description"]')?.textContent).toContain(
      "Searchable title",
    );
    expect(
      featureDrawer.querySelector('[data-field-meta="original-description"]')?.textContent,
    ).toContain("-");
    expect(
      Array.from(featureDrawer.querySelectorAll("[data-feature-type]")).map((section) =>
        section.getAttribute("data-feature-type"),
      ),
    ).toEqual(["keyword", "fulltext", "embedding"]);
    const nameInput = await screen.findByDisplayValue("keyword");
    const defaultLimitInput = screen.getByDisplayValue("256");
    const fieldLimitInput = screen.getByPlaceholderText(
      "dataCatalog.build.inheritDefaultWithValue",
    );
    expect(defaultLimitInput.getAttribute("min")).toBe("1");
    expect(defaultLimitInput.getAttribute("max")).toBe("8191");
    expect(fieldLimitInput.getAttribute("min")).toBe("1");
    expect(fieldLimitInput.getAttribute("max")).toBe("8191");

    fireEvent.change(defaultLimitInput, { target: { value: "8192" } });
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.build.saveIndexConfig" }));
    expect(
      screen.getAllByText("dataCatalog.build.defaultKeywordIgnoreAboveInvalid").length,
    ).toBeGreaterThan(0);
    expect(updateCatalogResourceMock).not.toHaveBeenCalled();

    fireEvent.change(defaultLimitInput, { target: { value: "512" } });
    fireEvent.change(fieldLimitInput, { target: { value: "8192" } });
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.build.saveIndexConfig" }));
    expect(
      screen.getAllByText("dataCatalog.build.keywordIgnoreAboveInvalid").length,
    ).toBeGreaterThan(0);
    expect(updateCatalogResourceMock).not.toHaveBeenCalled();

    fireEvent.change(fieldLimitInput, { target: { value: "" } });
    fireEvent.change(nameInput, { target: { value: "exact" } });

    expect(
      screen.getByTitle("dataCatalog.build.keywordRequiredHint").getAttribute("disabled"),
    ).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.build.saveIndexConfig" }));

    await waitFor(() => expect(updateCatalogResourceMock).toHaveBeenCalledTimes(1));
    const [, payload] = updateCatalogResourceMock.mock.calls[0] as [string, ResourceUpdateInput];
    expect(payload.indexConfig?.defaultKeywordIgnoreAbove).toBe(512);
    const titleField = payload.schema?.find((field) => field.name === "title");
    const { features = [] } = titleField ?? {};
    const keyword = features.find((feature) => feature.featureType === "keyword");
    expect(keyword?.name).toBe("exact");
    expect(keyword?.config).toEqual({ ignore_above: 512 });
  });

  it("rejects duplicate physical feature names across feature types", async () => {
    const duplicateNameResource: CatalogResource = {
      ...resource,
      schema: [
        {
          features: [
            { featureType: "keyword", name: "search", config: { ignore_above: 256 } },
            { featureType: "fulltext", name: "search", config: { analyzer: "standard" } },
          ],
          name: "title",
          type: "text",
        },
      ],
    };

    render(
      <MemoryRouter>
        <IndexConfigFormPanel active resource={duplicateNameResource} />
      </MemoryRouter>,
    );

    fireEvent.click(
      await screen.findByRole("button", { name: "dataCatalog.build.saveIndexConfig" }),
    );

    expect(screen.getAllByText("dataCatalog.build.duplicateFeatureNames").length).toBeGreaterThan(
      0,
    );
    expect(updateCatalogResourceMock).not.toHaveBeenCalled();
  });

  it("preserves freshly generated semantic metadata when saving index config", async () => {
    const configuredResource: CatalogResource = {
      ...resource,
      indexConfig: { incrementalFields: ["title"], primaryKeyFields: ["title"] },
      schema: [
        {
          features: [{ config: { analyzer: "standard" }, featureType: "fulltext" }],
          name: "title",
          type: "string",
        },
      ],
    };
    const semanticResource: CatalogResource = {
      ...configuredResource,
      description: "Monthly parking pass records",
      enabled: false,
      expectedUpdateTime: 200,
      name: "Monthly passes",
      schema: [
        {
          description: "Unique monthly pass identifier",
          displayName: "Pass ID",
          features: [{ config: { analyzer: "standard" }, featureType: "fulltext" }],
          name: "title",
          type: "string",
        },
      ],
    };
    updateCatalogResourceMock.mockResolvedValue(semanticResource);

    render(
      <MemoryRouter>
        <IndexConfigFormPanel active resource={semanticResource} />
      </MemoryRouter>,
    );

    const keySummaries = await screen.findAllByTitle("Pass ID（title）");
    expect(keySummaries).toHaveLength(2);
    for (const summary of keySummaries) {
      expect(within(summary).getByTitle("string")).toBeTruthy();
      expect(within(summary).getByText("Pass ID")).toBeTruthy();
      expect(within(summary).getByText("title")).toBeTruthy();
    }
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.build.saveIndexConfig" }));

    await waitFor(() => {
      expect(updateCatalogResourceMock).toHaveBeenCalledWith(
        "resource-1",
        expect.objectContaining({
          description: semanticResource.description,
          enabled: false,
          expectedUpdateTime: semanticResource.expectedUpdateTime,
          name: semanticResource.name,
          schema: [
            expect.objectContaining({
              description: "Unique monthly pass identifier",
              displayName: "Pass ID",
              name: "title",
            }),
          ],
        }),
        { skipErrorToast: true },
      );
    });
  });

  it("explains the Chinese-search limitation when no Chinese analyzer is enabled", async () => {
    const fulltextResource: CatalogResource = {
      ...resource,
      schema: [
        {
          features: [{ config: { analyzer: "standard" }, featureType: "fulltext" }],
          name: "title",
          type: "string",
        },
      ],
    };
    loadAnalyzerCapabilitiesMock.mockResolvedValue({
      errorMessage: null,
      options: ["standard", "english"],
      state: "ready",
    });

    render(
      <MemoryRouter>
        <IndexConfigFormPanel active resource={fulltextResource} />
      </MemoryRouter>,
    );

    await screen.findByText("dataCatalog.build.fulltextChineseAnalyzerUnavailableHint");
    expect(screen.queryByText("dataCatalog.build.fulltextChineseAnalyzerAvailableHint")).toBeNull();
  });

  it("recognizes other IK analyzers returned by the server", async () => {
    const fulltextResource: CatalogResource = {
      ...resource,
      schema: [
        {
          features: [{ config: { analyzer: "ik_smart" }, featureType: "fulltext" }],
          name: "title",
          type: "string",
        },
      ],
    };
    loadAnalyzerCapabilitiesMock.mockResolvedValue({
      errorMessage: null,
      options: ["standard", "ik_smart"],
      state: "ready",
    });

    render(
      <MemoryRouter>
        <IndexConfigFormPanel active resource={fulltextResource} />
      </MemoryRouter>,
    );

    await screen.findByText("dataCatalog.build.fulltextChineseAnalyzerAvailableHint");
    expect(
      screen.queryByText("dataCatalog.build.fulltextChineseAnalyzerUnavailableHint"),
    ).toBeNull();
  });

  it("does not show Chinese analyzer guidance for a resource without full-text fields", async () => {
    loadAnalyzerCapabilitiesMock.mockResolvedValue({
      errorMessage: null,
      options: ["standard", "english"],
      state: "ready",
    });

    render(
      <MemoryRouter>
        <IndexConfigFormPanel active resource={resource} />
      </MemoryRouter>,
    );

    await waitFor(() =>
      expect(screen.queryByText("dataCatalog.build.analyzersLoading")).toBeNull(),
    );
    fireEvent.mouseDown(screen.getAllByRole("combobox")[0]);
    await screen.findByText("dataCatalog.build.analyzers.english");
    expect(
      screen.queryByText("dataCatalog.build.fulltextChineseAnalyzerUnavailableHint"),
    ).toBeNull();
  });

  it("allows removing configured key fields that no longer exist in the schema", async () => {
    const staleKeyResource: CatalogResource = {
      ...resource,
      indexConfig: {
        incrementalFields: ["removed_order_no"],
        primaryKeyFields: ["removed_order_no"],
      },
    };

    render(
      <MemoryRouter>
        <IndexConfigFormPanel active resource={staleKeyResource} />
      </MemoryRouter>,
    );

    const removeButton = await screen.findByRole("button", {
      name: "dataCatalog.build.removeInvalidKeyFields",
    });
    fireEvent.click(removeButton);

    await waitFor(() => {
      expect(
        screen.queryByRole("button", { name: "dataCatalog.build.removeInvalidKeyFields" }),
      ).toBeNull();
    });
  });

  it("does not mark a feature-only configuration as buildable", async () => {
    const featureOnlyResource: CatalogResource = {
      ...resource,
      schema: [
        {
          features: [{ config: { embedding_model: "model-1" }, featureType: "vector" }],
          name: "title",
          type: "string",
        },
      ],
    };

    render(
      <MemoryRouter>
        <IndexConfigFormPanel active resource={featureOnlyResource} />
      </MemoryRouter>,
    );

    expect(await screen.findByText("dataCatalog.build.configCannotBuild")).toBeTruthy();
  });

  it("marks a primary-key-only configuration as ready and saves the empty incremental key", async () => {
    const configuredResource: CatalogResource = {
      ...resource,
      indexConfig: { primaryKeyFields: ["title"], incrementalFields: [] },
      schema: [
        {
          name: "title",
          type: "string",
          features: [{ config: { ignore_above: 256 }, featureType: "keyword" }],
        },
      ],
    };
    updateCatalogResourceMock.mockResolvedValue(configuredResource);

    render(
      <MemoryRouter>
        <IndexConfigFormPanel active resource={configuredResource} />
      </MemoryRouter>,
    );

    expect(await screen.findByText("dataCatalog.build.configCanBuildYes")).toBeVisible();
    expect(screen.getByText("dataCatalog.build.fullBuildWithoutIncrementalKey")).toBeVisible();
    expect(
      screen.getByRole("combobox", { name: "dataCatalog.build.roleIncrementalKey" }),
    ).toHaveAccessibleDescription(/dataCatalog\.build\.fullBuildWithoutIncrementalKey/);
    const save = screen.getByRole("button", { name: "dataCatalog.build.saveIndexConfig" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    await waitFor(() => expect(updateCatalogResourceMock).toHaveBeenCalledTimes(1));
    const [resourceId, payload] = updateCatalogResourceMock.mock.calls[0] as [
      string,
      ResourceUpdateInput,
    ];
    expect(resourceId).toBe(configuredResource.id);
    expect(payload.indexConfig).toMatchObject({
      primaryKeyFields: ["title"],
      incrementalFields: [],
    });
  });

  it("keeps resource key fields when an active task has no configuration snapshot", async () => {
    const configuredResource: CatalogResource = {
      ...resource,
      indexConfig: { incrementalFields: ["title"], primaryKeyFields: ["title"] },
      schema: [
        {
          features: [
            { config: { ignore_above: 256 }, featureType: "keyword" },
            { config: { analyzer: "standard" }, featureType: "fulltext" },
          ],
          name: "title",
          type: "string",
        },
      ],
    };
    listBuildTaskPageMock.mockResolvedValue({
      items: [
        {
          createTime: 1,
          embeddingFields: [],
          embeddingModel: "",
          error: null,
          finishTime: null,
          fulltextAnalyzer: "standard",
          fulltextFields: ["title"],
          id: "running-task",
          incrementalFields: [],
          lastProgressTime: null,
          mode: "batch",
          modelDimensions: 0,
          primaryKeyFields: [],
          resourceId: configuredResource.id,
          startTime: 1,
          status: "running",
          syncedCount: 0,
          totalCount: 1,
        } satisfies BuildTask,
      ],
      total: 1,
    });

    render(
      <MemoryRouter>
        <IndexConfigFormPanel active resource={configuredResource} />
      </MemoryRouter>,
    );

    await screen.findByText("dataCatalog.build.activeTaskLocked");
    expect(screen.getByText("dataCatalog.build.configCanBuild")).toBeTruthy();
    expect(screen.queryByText("dataCatalog.build.configCannotBuild")).toBeNull();
    const featureConfigButton = screen.getByRole("button", {
      name: "dataCatalog.build.featureConfig",
    });
    expect(featureConfigButton).toBeEnabled();
    fireEvent.click(featureConfigButton);
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    for (const addFeatureButton of screen.getAllByRole("button", {
      name: "dataCatalog.build.addFeature",
    })) {
      expect(addFeatureButton).toBeDisabled();
    }
  });

  it("keeps a vector-only resource saveable when analyzer capabilities are unavailable", async () => {
    const vectorResource: CatalogResource = {
      ...resource,
      schema: [
        {
          features: [{ config: { embedding_model: "model-1" }, featureType: "vector" }],
          name: "title",
          type: "string",
        },
      ],
    };
    loadAnalyzerCapabilitiesMock.mockResolvedValue({
      errorMessage: "capabilities unavailable",
      options: [],
      state: "error",
    });

    render(
      <MemoryRouter>
        <IndexConfigFormPanel active resource={vectorResource} />
      </MemoryRouter>,
    );

    await screen.findByText("dataCatalog.build.analyzersLoadError");
    expect(loadAnalyzerCapabilitiesMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(
      screen
        .getByRole("button", { name: "dataCatalog.build.saveIndexConfig" })
        .getAttribute("disabled"),
    ).toBeNull();
  });

  it("asks for a page refresh without a retry button when analyzer loading fails", async () => {
    const fulltextResource: CatalogResource = {
      ...resource,
      schema: [
        {
          features: [{ config: { analyzer: "standard" }, featureType: "fulltext" }],
          name: "title",
          type: "string",
        },
      ],
    };
    loadAnalyzerCapabilitiesMock.mockResolvedValueOnce({
      errorMessage: "capabilities unavailable",
      options: [],
      state: "error",
    });

    render(
      <MemoryRouter>
        <IndexConfigFormPanel active resource={fulltextResource} />
      </MemoryRouter>,
    );

    await screen.findAllByText("dataCatalog.build.analyzersLoadError");
    expect(
      screen.getByRole("button", { name: "dataCatalog.build.saveIndexConfig" }),
    ).toBeDisabled();
    expect(loadAnalyzerCapabilitiesMock).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByRole("button", { name: "dataCatalog.build.retryLoadAnalyzers" }),
    ).toBeNull();
    expect(
      screen.getAllByText("dataCatalog.resourceWorkspace.loadErrorRefreshHint"),
    ).not.toHaveLength(0);
  });

  it("asks for a page refresh without an action button when model loading fails", async () => {
    const vectorResource: CatalogResource = {
      ...resource,
      schema: [
        {
          features: [{ config: { embedding_model: "model-1" }, featureType: "vector" }],
          name: "title",
          type: "string",
        },
      ],
    };
    loadEmbeddingModelOptionsMock.mockResolvedValue({
      errorMessage: "models unavailable",
      options: [],
      state: "error",
    });

    render(
      <MemoryRouter>
        <IndexConfigFormPanel active resource={vectorResource} />
      </MemoryRouter>,
    );

    await waitFor(() => expect(loadEmbeddingModelOptionsMock).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("button", { name: "dataCatalog.build.retryLoadModels" })).toBeNull();
    expect(screen.queryByRole("button", { name: "dataCatalog.build.goConnectModel" })).toBeNull();
    expect(
      screen.getAllByText("dataCatalog.resourceWorkspace.loadErrorRefreshHint"),
    ).not.toHaveLength(0);
  });

  it("keeps the model management action when no embedding models are available", async () => {
    loadEmbeddingModelOptionsMock.mockResolvedValue({
      errorMessage: null,
      options: [],
      state: "empty",
    });

    render(
      <MemoryRouter>
        <IndexConfigFormPanel active resource={resource} />
      </MemoryRouter>,
    );

    expect(await screen.findByText("dataCatalog.build.noModels")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "dataCatalog.build.goConnectModel" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "dataCatalog.build.retryLoadModels" })).toBeNull();
    expect(
      screen.queryAllByText("dataCatalog.resourceWorkspace.loadErrorRefreshHint"),
    ).toHaveLength(0);
  });
});
