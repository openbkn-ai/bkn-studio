/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { EditorProps, OnChange, OnMount } from "@monaco-editor/react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { dataCatalogEnUS } from "@/modules/data-catalog/locales/en-US";
import { dataCatalogZhCN } from "@/modules/data-catalog/locales/zh-CN";
import type { CatalogResource } from "@/modules/data-catalog/types/data-catalog";
import type { CatalogRecord } from "@/shared/catalog";

const getCatalogMock = vi.hoisted(() => vi.fn());
const getResourceMock = vi.hoisted(() => vi.fn());
const getResourcesMock = vi.hoisted(() => vi.fn());
const listResourcesMock = vi.hoisted(() => vi.fn());
const previewSqlMock = vi.hoisted(() => vi.fn());
const previewCompositeMock = vi.hoisted(() => vi.fn());
const previewDerivedMock = vi.hoisted(() => vi.fn());
const updateCompositeMock = vi.hoisted(() => vi.fn());
const createViewMock = vi.hoisted(() => vi.fn());
const updateViewMock = vi.hoisted(() => vi.fn());
const createQueryViewMock = vi.hoisted(() => vi.fn());
const updateQueryViewMock = vi.hoisted(() => vi.fn());
const writeClipboardMock = vi.hoisted(() => vi.fn());
const showMessageErrorMock = vi.hoisted(() => vi.fn());
const showMessageWarningMock = vi.hoisted(() => vi.fn());
const confirmMock = vi.hoisted(() => vi.fn(({ onOk }: { onOk: () => void }) => onOk()));
const editionMock = vi.hoisted(() => ({ value: "professional" }));
const sourceSearchTranslation = vi.hoisted(() => ({ value: "" }));
const monacoPropsMock = vi.hoisted(() => vi.fn<(props: EditorProps) => void>());

vi.mock("@/framework/entitlement/use-entitlement", () => ({
  useEntitlementContext: () => ({
    snapshot: {
      edition: editionMock.value,
      licensed: editionMock.value !== "community",
      capabilities: [],
      extensions: [],
      limits: {},
      state: "valid",
    },
  }),
}));

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({
    t: (key: string, options?: { number?: number; source?: string }) => {
      if (key === "dataCatalog.viewEditor.sourceSearch") {
        return sourceSearchTranslation.value || key;
      }
      return key.startsWith("dataCatalog.viewEditor.composite.")
        ? [key, options?.source?.split(".").at(-1), options?.number].filter(Boolean).join(" ")
        : key;
    },
  }),
}));

vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({
    message: { success: vi.fn(), error: showMessageErrorMock, warning: showMessageWarningMock },
    modal: { confirm: confirmMock },
  }),
}));

vi.mock("@/framework/compat/clipboard", () => ({
  writeTextToClipboard: writeClipboardMock,
}));

vi.mock("@/framework/monaco/MonacoEditor", () => ({
  MonacoEditor: ({ fallback, ...props }: EditorProps & { fallback: ReactNode }) => {
    monacoPropsMock(props);
    return fallback;
  },
}));

vi.mock("@/shared/catalog", () => ({
  getCatalog: getCatalogMock,
  hasCatalogOperation: (catalog: CatalogRecord | null, operation: string) =>
    catalog?.operations.includes(operation) ?? false,
}));

vi.mock("@/modules/data-catalog/services/resource.service", () => ({
  getCatalogResource: getResourceMock,
  getCatalogResources: getResourcesMock,
  listCatalogResourcePage: listResourcesMock,
  createDerivedView: createViewMock,
  previewQueryView: previewSqlMock,
  previewDerivedView: previewDerivedMock,
  previewCompositeView: previewCompositeMock,
  updateCompositeView: updateCompositeMock,
  updateDerivedView: updateViewMock,
  createQueryView: createQueryViewMock,
  updateQueryView: updateQueryViewMock,
}));

import { ViewEditorScene } from "./ViewEditorScene";
import styles from "./ViewEditorScene.module.css";

const catalog = {
  id: "cat-1",
  name: "Orders",
  category: "table",
  type: "physical",
  builtin: false,
  enabled: true,
  status: "enabled",
  operations: ["resource_manage"],
} as CatalogRecord;

const source = {
  id: "source-1",
  catalogId: "cat-1",
  category: "table",
  enabled: true,
  name: "orders",
  sourceIdentifier: "public.orders",
  sourceMetadata: { originalName: "legacy_orders" },
  operations: ["query_data"],
  status: "active",
  schema: [
    {
      name: "id",
      filterable: true,
      originalName: "id",
      displayName: "Order ID",
      type: "integer",
      features: [{ featureType: "keyword", name: "keyword" }],
    },
  ],
} as CatalogResource;

function renderEditor(props: { catalogId?: string; resourceId?: string }) {
  return render(
    <MemoryRouter>
      <ViewEditorScene {...props} />
    </MemoryRouter>,
  );
}

async function addSqlSourceTable(name: string) {
  fireEvent.mouseDown(
    screen.getByLabelText("dataCatalog.viewEditor.sqlSourceSearch", { selector: "input" }),
  );
  fireEvent.click(await screen.findByText(name));
}

function replaceTextareaText(
  input: HTMLTextAreaElement,
  start: number,
  end: number,
  text: string,
  inputType = "insertText",
) {
  input.setSelectionRange(start, end);
  fireEvent(input, new InputEvent("beforeinput", { bubbles: true, inputType, data: text }));
  const caret = start + text.length;
  fireEvent.input(input, {
    inputType,
    target: {
      value: input.value.slice(0, start) + text + input.value.slice(end),
      selectionStart: caret,
      selectionEnd: caret,
    },
  });
}

function mountMonacoModel() {
  type ContentEvent = Parameters<OnChange>[1];
  let value = monacoPropsMock.mock.lastCall?.[0].value ?? "";
  let versionId = 1;
  let alternativeVersionId = 1;
  let onContentChanged: ((event: ContentEvent) => void) | undefined;

  function change(
    next: string,
    options: {
      alternative?: number;
      undo?: boolean;
      redo?: boolean;
      controlled?: boolean;
      changes?: ContentEvent["changes"];
    } = {},
  ) {
    value = next;
    versionId++;
    alternativeVersionId = options.alternative ?? versionId;
    const event: ContentEvent = {
      changes: options.changes ?? [],
      eol: "\n",
      versionId,
      isUndoing: options.undo === true,
      isRedoing: options.redo === true,
      isFlush: false,
      isEolChange: false,
    };
    onContentChanged?.(event);
    if (!options.controlled) monacoPropsMock.mock.lastCall?.[0].onChange?.(value, event);
    return alternativeVersionId;
  }

  function replace(start: number, end: number, text: string) {
    return change(value.slice(0, start) + text + value.slice(end), {
      changes: [
        {
          range: {
            startLineNumber: 1,
            startColumn: start + 1,
            endLineNumber: 1,
            endColumn: end + 1,
          },
          rangeOffset: start,
          rangeLength: end - start,
          text,
        },
      ],
    });
  }

  // The view editor only needs offsets and the model's content event for these edits.
  const start = { lineNumber: 1, column: 1 };
  const disposable = { dispose: vi.fn() };
  const model = {
    getValue: () => value,
    getEOL: () => "\n",
    getAlternativeVersionId: () => alternativeVersionId,
    getOffsetAt: ({ column }: { column: number }) => column - 1,
    getPositionAt: (offset: number) => ({ lineNumber: 1, column: offset + 1 }),
  };
  const editor = {
    getModel: () => model,
    getSelection: () => ({ getStartPosition: () => start, getEndPosition: () => start }),
    createDecorationsCollection: () => ({ set: vi.fn() }),
    onBeginUpdate: () => disposable,
    onDidChangeModelContent: (callback: (event: ContentEvent) => void) => {
      onContentChanged = callback;
      return disposable;
    },
    onDidChangeCursorSelection: () => disposable,
    onDidDispose: vi.fn(),
    executeEdits: (
      _: string,
      [edit]: { range: { startColumn: number; endColumn: number }; text: string }[],
    ) => replace(edit.range.startColumn - 1, edit.range.endColumn - 1, edit.text),
    pushUndoStop: vi.fn(),
    setSelection: vi.fn(),
    revealRangeInCenterIfOutsideViewport: vi.fn(),
    focus: vi.fn(),
  };
  const monaco = {
    languages: {
      registerCompletionItemProvider: () => disposable,
      registerHoverProvider: () => disposable,
    },
  };
  monacoPropsMock.mock.lastCall?.[0].onMount?.(
    editor as unknown as Parameters<OnMount>[0],
    monaco as unknown as Parameters<OnMount>[1],
  );
  return { change, replace, revision: () => alternativeVersionId };
}

async function openDerivedEditorWithTwoFields() {
  getResourceMock.mockResolvedValue({
    ...source,
    schema: [
      ...source.schema,
      { name: "order_no", originalName: "order_no", displayName: "Order Number", type: "string" },
    ],
  });
  renderEditor({ catalogId: "cat-1" });
  await screen.findByText("dataCatalog.viewEditor.typeTitle");
  fireEvent.click(screen.getByText("dataCatalog.viewEditor.derivedType"));
  fireEvent.click(screen.getByText("common.next"));
  fireEvent.change(screen.getByLabelText("dataCatalog.viewEditor.name"), {
    target: { value: "orders_view" },
  });
  fireEvent.mouseDown(
    screen.getByLabelText("dataCatalog.viewEditor.sourceSearch", { selector: "input" }),
  );
  fireEvent.click(await screen.findByText("public.orders"));
  await screen.findByLabelText("dataCatalog.viewEditor.displayName 2");
}

describe("ViewEditorScene", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    editionMock.value = "professional";
    sourceSearchTranslation.value = "";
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
    getCatalogMock.mockResolvedValue(catalog);
    getResourceMock.mockImplementation((id: string) =>
      Promise.resolve(id === "source-1" ? source : null),
    );
    listResourcesMock.mockImplementation(({ category }: { category: string }) =>
      Promise.resolve({
        items: category === "table" ? [{ ...source, schema: [], sourceMetadata: undefined }] : [],
        total: category === "table" ? 1 : 0,
      }),
    );
    createViewMock.mockResolvedValue({ id: "view-1" });
    updateViewMock.mockResolvedValue({ id: "view-1" });
    createQueryViewMock.mockResolvedValue({ id: "view-1" });
    updateQueryViewMock.mockResolvedValue({ id: "view-1" });
    writeClipboardMock.mockResolvedValue(undefined);
  });

  it.each(["derived", "composite", "query"])(
    "labels the fixed destination and keeps the initial enabled state read-only for %s views",
    async (type) => {
      renderEditor({ catalogId: catalog.id });
      fireEvent.click(await screen.findByText(`dataCatalog.viewEditor.${type}Type`));
      if (type === "query") fireEvent.click(screen.getByRole("radio", { name: "SQL" }));
      fireEvent.click(screen.getByRole("button", { name: "common.next" }));

      const destination = screen.getByText("dataCatalog.resource.saveCatalog");
      expect(within(destination.parentElement!).getByText(catalog.name)).toBeVisible();
      const enabled = screen.getByRole("switch", { name: "common.status" });
      expect(enabled).toBeChecked();
      expect(enabled).toBeDisabled();
    },
  );

  it.each([
    { locale: dataCatalogEnUS, hint: "Search by resource name" },
    { locale: dataCatalogZhCN, hint: "按资源名称搜索" },
  ])(
    "shows $hint as the derived source placeholder and accessible label",
    async ({ locale, hint }) => {
      sourceSearchTranslation.value = locale.dataCatalog.viewEditor.sourceSearch;
      renderEditor({ catalogId: catalog.id });
      fireEvent.click(await screen.findByText("dataCatalog.viewEditor.derivedType"));
      fireEvent.click(screen.getByRole("button", { name: "common.next" }));

      expect(screen.getByRole("combobox", { name: hint })).toBeVisible();
      expect(screen.getByText(hint)).toBeVisible();
    },
  );

  it("blocks SQL creation in an index catalog and still allows derived views", async () => {
    getCatalogMock.mockResolvedValue({ ...catalog, category: "index" });
    renderEditor({ catalogId: "cat-1" });

    const queryType = await screen.findByRole("button", {
      name: /dataCatalog\.viewEditor\.queryType/,
    });
    expect(queryType).toBeDisabled();
    expect(screen.getByText("dataCatalog.viewEditor.sqlRequiresTableCatalog")).toBeVisible();
    fireEvent.click(queryType);
    expect(screen.queryByRole("radio", { name: "SQL" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("dataCatalog.viewEditor.derivedType"));
    fireEvent.click(screen.getByText("common.next"));
    expect(
      screen.getByRole("combobox", { name: "dataCatalog.viewEditor.sourceSearch" }),
    ).toBeEnabled();
  });

  it("reopens a three-source UNION, preserves mappings on reorder and saves the preview schema", async () => {
    const archive = {
      ...source,
      id: "source-2",
      name: "archive",
      schema: [
        { ...source.schema[0], name: "archive_id", displayName: "Archive ID" },
        { name: "extra_id", type: "integer", displayName: "Archive Extra ID" },
      ],
    };
    const recent = {
      ...source,
      id: "source-3",
      name: "recent",
      schema: [
        { ...source.schema[0], name: "recent_id", displayName: "Recent ID" },
        { name: "extra_id", type: "integer", displayName: "Recent Extra ID" },
      ],
    };
    const inputs = [source, archive, recent].map(({ id, schema }, index) => ({
      type: "resource" as const,
      id: index === 1 ? "constructor" : `input-${index + 1}`,
      resource_id: id,
      columns: [{ source_field: schema[0].name, output_field: "order_id" }],
    }));
    const savedFilter = { field: "order_id", operation: ">", value_from: "const", value: 7 };
    const definition = {
      id: "union-root",
      type: "union_all" as const,
      inputs,
      filter_condition: savedFilter,
    };
    const view = {
      ...source,
      id: "union-view",
      category: "logical_view" as const,
      logicalType: "composite" as const,
      logicalViewDefinition: { composite: definition },
      sourceResources: [source, archive, recent].map(({ id, name }) => ({ id, name })),
      operations: ["modify"],
      expectedUpdateTime: 123,
      schema: [{ name: "order_id", type: "integer", displayName: "Business ID", filterable: true }],
    };
    getResourceMock.mockImplementation((id: string) =>
      Promise.resolve([source, archive, recent, view].find((item) => item.id === id)),
    );
    getCatalogMock.mockResolvedValue({ ...catalog, operations: [] });
    updateCompositeMock.mockResolvedValue({ id: view.id });
    previewCompositeMock.mockResolvedValue({
      schema: [{ name: "order_id", type: "integer", filterable: true }],
      rows: [],
    });

    renderEditor({ resourceId: view.id });
    const configKey = "dataCatalog.viewEditor.composite";
    const outputs = await screen.findByRole("region", { name: `${configKey}.unionOutputs` });
    expect(screen.getByRole("radio", { name: "UNION ALL" })).toBeChecked();
    expect(within(outputs).queryByRole("combobox")).toBeNull();
    expect(screen.queryByText(`${configKey}.resultFilter`)).not.toBeInTheDocument();
    expect(screen.getByText(`${configKey}.savedUnionFilter`)).toBeVisible();
    const recentCard = screen.getByRole("group", { name: `${configKey}.input 3` });
    expect(await within(recentCard).findByText("Recent ID")).toBeVisible();
    confirmMock.mockImplementationOnce(() => undefined);
    fireEvent.click(screen.getByRole("radio", { name: "INNER JOIN" }));
    expect(confirmMock).toHaveBeenCalledOnce();
    expect(screen.getByRole("radio", { name: "UNION ALL" })).toBeChecked();
    expect(within(recentCard).getByText("Recent ID")).toBeVisible();
    const archiveCard = screen.getByRole("group", { name: `${configKey}.input 2` });
    fireEvent.click(
      within(archiveCard).getByRole("button", { name: "dataCatalog.viewEditor.removeField" }),
    );
    fireEvent.mouseDown(
      within(archiveCard).getByRole("combobox", { name: `${configKey}.chooseSourceField input 2` }),
    );
    fireEvent.click(await screen.findByText("Archive ID", { exact: true }));
    fireEvent.click(
      within(archiveCard).getByRole("button", { name: "dataCatalog.viewEditor.addField" }),
    );
    expect(within(archiveCard).getByRole("cell", { name: /Archive ID/ })).toBeVisible();
    for (const [card, label, field] of [
      [recentCard, "input 3", "Recent Extra ID"],
      [archiveCard, "input 2", "Archive Extra ID"],
    ] as const) {
      fireEvent.mouseDown(
        within(card).getByRole("combobox", { name: `${configKey}.chooseSourceField ${label}` }),
      );
      fireEvent.click(await screen.findByText(field, { exact: true }));
      fireEvent.click(
        within(card).getByRole("button", { name: "dataCatalog.viewEditor.addField" }),
      );
    }
    expect(within(outputs).getAllByRole("textbox")).toHaveLength(2);
    fireEvent.click(
      within(outputs).getAllByRole("button", { name: "dataCatalog.viewEditor.removeField" })[1],
    );

    const preview = screen.getByRole("button", { name: `${configKey}.preview` });
    const save = screen.getByRole("button", { name: "dataCatalog.viewEditor.save" });
    fireEvent.click(preview);
    const businessName = await screen.findByRole("textbox", {
      name: "dataCatalog.resource.fieldDisplayName order_id",
    });
    expect(businessName).toHaveValue("Business ID");
    expect(screen.getByText("dataCatalog.viewEditor.sqlNoRows")).toBeVisible();

    const move = screen.getAllByRole("button", { name: `${configKey}.moveSourceUp` })[2];
    fireEvent.click(move);
    expect(
      within(screen.getByRole("group", { name: `${configKey}.input 2` })).getByText("Recent ID"),
    ).toBeVisible();
    expect(within(outputs).getByRole("textbox")).toHaveValue("order_id");
    expect(screen.getByText(`${configKey}.previewStale`)).toBeVisible();
    fireEvent.click(save);
    expect(updateCompositeMock).not.toHaveBeenCalled();

    fireEvent.click(preview);
    await screen.findByRole("columnheader", { name: "order_id (integer)" });
    expect(previewCompositeMock.mock.lastCall?.[0]).toMatchObject({
      definition: {
        id: "union-root",
        filter_condition: { operation: "and", sub_conditions: [savedFilter] },
        inputs: [inputs[0], inputs[2], inputs[1]].map((input) => ({
          ...input,
          filter_condition: null,
        })),
      },
    });
    expect(previewCompositeMock.mock.lastCall?.[1]).toBe(view.id);
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.save" }));
    await waitFor(() => {
      expect(updateCompositeMock).toHaveBeenCalledWith(
        view.id,
        expect.objectContaining({
          expectedUpdateTime: 123,
          schema: [expect.objectContaining({ name: "order_id", displayName: "Business ID" })],
        }),
      );
    });
  });

  it("previews and saves a composite view with a saved source whose details are forbidden", async () => {
    const left = {
      type: "resource" as const,
      id: "left",
      resource_id: "restricted-source",
      columns: [{ source_field: "private_id", output_field: "id" }],
      filter_condition: { field: "private_id", operation: ">", value: 3 },
    };
    const filter = { field: "id", operation: "<", value: 50 };
    const definition = {
      id: "join",
      type: "inner_join" as const,
      left,
      right: { type: "resource" as const, id: "right", resource_id: source.id, columns: [] },
      on: [{ left_field: "private_id", right_field: "id" }],
      filter_condition: filter,
    };
    const schema = [{ name: "id", type: "integer", displayName: "ID" }];
    const view: CatalogResource = {
      ...source,
      id: "restricted-view",
      category: "logical_view",
      logicalType: "composite",
      logicalViewDefinition: { composite: definition },
      sourceResources: [{ id: left.resource_id }, { id: source.id, name: source.name }],
      operations: ["modify"],
      schema,
    };
    getResourceMock.mockImplementation((id: string) =>
      id === left.resource_id
        ? Promise.reject(
            Object.assign(new Error("Forbidden"), {
              isAxiosError: true,
              response: { status: 403 },
            }),
          )
        : Promise.resolve(id === view.id ? view : source),
    );
    previewCompositeMock.mockResolvedValue({ schema, rows: [{ id: 4 }] });
    updateCompositeMock.mockResolvedValue({ id: view.id });

    renderEditor({ resourceId: view.id });
    expect(
      await screen.findByText("dataCatalog.viewEditor.composite.sourceDetailsForbidden"),
    ).toBeVisible();
    fireEvent.change(screen.getByLabelText("dataCatalog.viewEditor.name"), {
      target: { value: "Renamed view" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "dataCatalog.viewEditor.composite.preview" }),
    );
    await screen.findByRole("columnheader", { name: "id (integer)" });
    expect(previewCompositeMock.mock.lastCall?.[0]).toMatchObject({
      definition: { left, on: definition.on, filter_condition: filter },
    });
    expect(previewCompositeMock.mock.lastCall?.[1]).toBe(view.id);
    fireEvent.change(
      screen.getByRole("textbox", {
        name: "dataCatalog.viewEditor.composite.outputAt 1",
      }),
      { target: { value: "renamed_id" } },
    );
    const resultFilter = screen
      .getByText("dataCatalog.viewEditor.composite.resultFilter")
      .closest("details")!;
    fireEvent.click(
      within(resultFilter).getByRole("button", { name: "dataCatalog.filter.removeRule" }),
    );
    previewCompositeMock.mockResolvedValue({
      schema: [{ ...schema[0], name: "renamed_id" }],
      rows: [],
    });
    fireEvent.click(
      screen.getByRole("button", { name: "dataCatalog.viewEditor.composite.preview" }),
    );
    await screen.findByRole("columnheader", { name: "renamed_id (integer)" });
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.save" }));
    await waitFor(() => {
      expect(updateCompositeMock.mock.lastCall?.[0]).toBe(view.id);
      expect(updateCompositeMock.mock.lastCall?.[1]).toMatchObject({
        name: "Renamed view",
        definition: {
          left: { ...left, columns: [{ source_field: "private_id", output_field: "renamed_id" }] },
          filter_condition: null,
        },
      });
    });
  });

  it("edits JOIN fields in source order and resolves duplicate names in the shared output table", async () => {
    const orders = {
      ...source,
      schema: [
        ...source.schema,
        { name: "amount", type: "decimal", displayName: "Order amount" },
        { name: "join_id", type: "integer" },
        { name: "embedding", type: "other", displayName: "Embedding vector" },
      ],
    };
    const customers = {
      ...source,
      id: "source-2",
      name: "customers",
      schema: [
        { name: "id", type: "integer", displayName: "Customer ID" },
        { name: "join_id", type: "integer" },
      ],
    };
    const definition = {
      id: "orders-join",
      type: "left_join" as const,
      left: {
        type: "resource" as const,
        id: "left",
        resource_id: orders.id,
        columns: [{ source_field: "id", output_field: "id" }],
      },
      right: {
        type: "resource" as const,
        id: "right",
        resource_id: customers.id,
        columns: [],
      },
      on: [{ left_field: "join_id", right_field: "join_id" }],
    };
    const view = {
      ...source,
      id: "join-view",
      category: "logical_view" as const,
      logicalType: "composite" as const,
      logicalViewDefinition: { composite: definition },
      operations: ["modify"],
      expectedUpdateTime: 123,
      schema: [],
    };
    getResourceMock.mockImplementation((id: string) =>
      Promise.resolve([orders, customers, view].find((item) => item.id === id)),
    );
    previewCompositeMock.mockResolvedValue({
      schema: [
        { name: "amount", type: "decimal" },
        { name: "id", type: "integer" },
        { name: "customer_id", type: "integer" },
      ],
      rows: [],
    });
    updateCompositeMock.mockResolvedValue({ id: view.id });
    renderEditor({ resourceId: view.id });

    const config = "dataCatalog.viewEditor.composite";
    const addField = async (side: "left" | "right", field: string) => {
      const card = await screen.findByRole("group", { name: `${config}.${side}` });
      const picker = await within(card).findByRole("combobox", {
        name: `${config}.chooseSourceField ${side}`,
      });
      await waitFor(() => expect(picker).toBeEnabled());
      fireEvent.mouseDown(picker);
      const option = await screen.findByText(field, { exact: true });
      expect(screen.queryByText("Embedding vector", { exact: true })).not.toBeInTheDocument();
      fireEvent.click(option);
      fireEvent.click(
        within(card).getByRole("button", { name: "dataCatalog.viewEditor.addField" }),
      );
      return card;
    };
    const left = await addField("left", "Order amount");
    const amount = within(left).getByRole("row", { name: /Order amount/ });
    fireEvent.click(within(amount).getByRole("button", { name: "dataCatalog.viewEditor.moveUp" }));
    await addField("right", "Customer ID");

    fireEvent.mouseDown(screen.getByRole("combobox", { name: `${config}.joinField left 1` }));
    const joinDropdown = document.querySelector<HTMLElement>(
      ".ant-select-dropdown:not(.ant-select-dropdown-hidden)",
    )!;
    expect(within(joinDropdown).queryByText(/Embedding vector.*other/)).not.toBeInTheDocument();
    fireEvent.click(within(joinDropdown).getByText("join_id (integer)"));

    const outputs = screen.getByRole("table", { name: "dataCatalog.viewEditor.fields" });
    const columnNames = within(outputs).getAllByRole<HTMLInputElement>("textbox");
    expect(columnNames.map((column) => column.value)).toEqual(["amount", "id", "id"]);
    expect(within(outputs).getAllByText("dataCatalog.viewEditor.duplicateOutputName")).toHaveLength(
      2,
    );
    expect(
      within(outputs).queryByRole("button", { name: "dataCatalog.viewEditor.moveUp" }),
    ).toBeNull();
    const preview = screen.getByRole("button", { name: `${config}.preview` });
    fireEvent.click(preview);
    expect(previewCompositeMock).not.toHaveBeenCalled();

    fireEvent.change(columnNames[2], { target: { value: "customer_id" } });
    fireEvent.click(preview);
    await within(outputs).findByRole("textbox", {
      name: "dataCatalog.resource.fieldDisplayName customer_id",
    });
    expect(previewCompositeMock.mock.lastCall?.[0]).toMatchObject({
      definition: {
        left: {
          columns: [
            { source_field: "amount", output_field: "amount" },
            { source_field: "id", output_field: "id" },
          ],
        },
        right: { columns: [{ source_field: "id", output_field: "customer_id" }] },
        on: definition.on,
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.save" }));
    await waitFor(() => expect(updateCompositeMock).toHaveBeenCalledTimes(1));
  });

  it("retries a transient source detail failure without replacing its saved configuration", async () => {
    const orders = {
      id: "left",
      type: "resource" as const,
      resource_id: source.id,
      columns: [{ source_field: "id", output_field: "order_id" }],
      filter_condition: { field: "id", operation: ">", value: 3 },
    };
    const customers = {
      ...source,
      id: "source-2",
      name: "customers",
      sourceIdentifier: "public.customers",
    };
    const definition = {
      id: "join",
      type: "inner_join" as const,
      left: orders,
      right: { id: "right", type: "resource" as const, resource_id: customers.id, columns: [] },
      on: [{ left_field: "id", right_field: "id" }],
    };
    const view: CatalogResource = {
      ...source,
      id: "retry-view",
      category: "logical_view",
      logicalType: "composite",
      logicalViewDefinition: { composite: definition },
      operations: ["modify"],
      schema: [{ name: "order_id", type: "integer" }],
    };
    let attempts = 0;
    getResourceMock.mockImplementation((id: string) => {
      if (id === source.id && ++attempts <= 2) {
        return Promise.reject(
          Object.assign(new Error("Temporary failure"), {
            isAxiosError: true,
            response: { status: 500 },
          }),
        );
      }
      return Promise.resolve([view, source, customers].find((item) => item.id === id));
    });
    listResourcesMock.mockResolvedValue({ items: [source, customers], total: 2 });
    previewCompositeMock.mockResolvedValue({ schema: view.schema, rows: [] });

    renderEditor({ resourceId: view.id });
    const config = "dataCatalog.viewEditor.composite";
    const card = await screen.findByRole("group", { name: `${config}.left` });
    expect(await within(card).findByText(`${config}.sourceDetailsLoadFailed`)).toBeVisible();
    fireEvent.mouseDown(within(card).getByRole("combobox", { name: `${config}.chooseTable left` }));
    fireEvent.click(await screen.findByText("public.orders", { selector: "small" }));
    await waitFor(() => expect(attempts).toBe(2));
    fireEvent.click(await within(card).findByRole("button", { name: "common.retry" }));
    await waitFor(() =>
      expect(within(card).queryByText(`${config}.sourceDetailsLoadFailed`)).not.toBeInTheDocument(),
    );
    await within(card).findByRole("cell", { name: /Order ID/ });
    fireEvent.click(screen.getByRole("button", { name: `${config}.preview` }));
    await screen.findByRole("columnheader", { name: "order_id (integer)" });
    expect(previewCompositeMock.mock.lastCall?.[0]).toMatchObject({
      definition: {
        left: {
          ...orders,
          filter_condition: {
            operation: "and",
            sub_conditions: [{ ...orders.filter_condition, value_from: "const" }],
          },
        },
        on: definition.on,
      },
    });
    expect(getResourceMock.mock.calls.filter(([id]) => id === customers.id)).toHaveLength(1);
    expect(confirmMock).not.toHaveBeenCalled();
  });

  it("only offers tables from the view catalog and rejects an out-of-catalog saved source", async () => {
    const foreign = {
      ...source,
      id: "outside",
      name: "external_orders",
      sourceIdentifier: "other.orders",
      catalogId: "cat-2",
    };
    const definition = {
      id: "join",
      type: "inner_join" as const,
      left: {
        id: "left",
        type: "resource" as const,
        resource_id: source.id,
        columns: [{ source_field: "id", output_field: "order_id" }],
      },
      right: {
        id: "right",
        type: "resource" as const,
        resource_id: foreign.id,
        columns: [],
      },
      on: [{ left_field: "id", right_field: "id" }],
    };
    const view = {
      ...source,
      id: "join-view",
      category: "logical_view" as const,
      logicalType: "composite" as const,
      logicalViewDefinition: { composite: definition },
      sourceResources: [source, foreign].map(({ id, name }) => ({ id, name })),
      operations: ["modify"],
    };
    getResourceMock.mockImplementation((id: string) =>
      Promise.resolve([source, foreign, view].find((item) => item.id === id)),
    );
    listResourcesMock.mockResolvedValue({ items: [source, foreign], total: 2 });

    renderEditor({ resourceId: view.id });
    const config = "dataCatalog.viewEditor.composite";
    const right = await screen.findByRole("group", { name: `${config}.right` });
    expect(await within(right).findByText(`${config}.sourceOutsideCatalog`)).toBeVisible();
    expect(within(right).queryByText(foreign.name)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: `${config}.preview` }));
    expect(previewCompositeMock).not.toHaveBeenCalled();
    fireEvent.mouseDown(
      within(right).getByRole("combobox", { name: `${config}.chooseTable right` }),
    );
    const sourceIdentifier = await screen.findByText("public.orders", { selector: "small" });
    const identity = sourceIdentifier.parentElement;
    expect(identity?.querySelector("strong")?.textContent).toBe("orders");
    expect(identity?.nextElementSibling).toHaveTextContent("dataCatalog.categories.table");
    expect(screen.queryByText(/other\.orders/)).not.toBeInTheDocument();
    expect(listResourcesMock).toHaveBeenCalledWith(
      expect.objectContaining({ catalogId: "cat-1", category: "table" }),
    );
    fireEvent.click(sourceIdentifier);
    expect(await within(right).findByText(source.name, { exact: true })).toBeVisible();
    expect(within(right).queryByText(`${config}.sourceOutsideCatalog`)).not.toBeInTheDocument();
  });

  it("previews the current derived projection and invalidates it after the fields change", async () => {
    previewDerivedMock.mockResolvedValue({
      schema: [{ name: "id", type: "integer" }],
      rows: [],
    });
    await openDerivedEditorWithTwoFields();
    const label = "dataCatalog.viewEditor.composite.preview";
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(await screen.findByText("dataCatalog.viewEditor.sqlNoRows")).toBeVisible();
    expect(previewDerivedMock).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceResourceId: "source-1",
        schema: [
          expect.objectContaining({ name: "id", originalName: "id", displayName: "Order ID" }),
          expect.objectContaining({
            name: "order_no",
            originalName: "order_no",
            displayName: "Order Number",
          }),
        ],
      }),
      undefined,
    );
    fireEvent.change(screen.getByLabelText("dataCatalog.viewEditor.displayName 2"), {
      target: { value: "Updated label" },
    });
    expect(screen.queryByText("dataCatalog.viewEditor.sqlNoRows")).toBeNull();
    expect(screen.getByText("dataCatalog.viewEditor.composite.previewStale")).toBeVisible();
  });

  it.each(["create", "edit"] as const)(
    "previews and saves a Dataset-backed view on %s",
    async (mode) => {
      const longPrefix = "a".repeat(251);
      const schema = [
        { name: "address.city_code", displayName: "City code" },
        { name: "address_city.code", displayName: "Alternate city code" },
        { name: "address_city_code", displayName: "Existing code" },
        { name: "address_city_code_2", displayName: "Second existing code" },
        { name: `${longPrefix}.end`, displayName: "Long path" },
        { name: `${longPrefix}_end`, displayName: "Existing long name" },
      ];
      const aliases = [
        "address_city_code_4",
        "address_city_code_5",
        "address_city_code",
        "address_city_code_2",
        `${longPrefix}_e_2`,
        `${longPrefix}_end`,
      ];
      const dataset: CatalogResource = {
        ...source,
        id: "dataset-1",
        name: "Events Dataset",
        sourceIdentifier: "events_dataset",
        category: "dataset",
        localIndexStatus: "available",
        localIndexName: "events",
        schema: [
          ...schema.map((field) => ({
            ...field,
            originalName: field.name,
            type: "integer",
            filterable: false,
          })),
          { name: "address_city_code_3", type: "other", filterable: false },
        ],
      };
      const view: CatalogResource = {
        ...source,
        id: "view-1",
        name: "events_view",
        category: "logical_view",
        logicalType: "derived",
        expectedUpdateTime: 42,
        logicalViewDefinition: { sourceResourceId: dataset.id },
        sourceMetadata: { sourceCategory: "dataset" },
        schema: dataset.schema.slice(0, schema.length).map((field, index) => ({
          ...field,
          name: index === 0 ? "shipping_city_code" : aliases[index],
        })),
      };
      getCatalogMock.mockResolvedValue({ ...catalog, type: "logical", category: "" });
      getResourceMock.mockImplementation((id: string) =>
        Promise.resolve(id === dataset.id ? dataset : id === view.id ? view : null),
      );
      listResourcesMock.mockImplementation(({ category }: { category: string }) =>
        Promise.resolve(
          category === "dataset" ? { items: [dataset], total: 1 } : { items: [], total: 0 },
        ),
      );
      previewDerivedMock.mockResolvedValue({ schema: view.schema, rows: [] });
      renderEditor(mode === "create" ? { catalogId: dataset.catalogId } : { resourceId: view.id });
      if (mode === "create") {
        fireEvent.click(await screen.findByText("dataCatalog.viewEditor.derivedType"));
        fireEvent.click(screen.getByText("common.next"));
        fireEvent.change(screen.getByLabelText("dataCatalog.viewEditor.name"), {
          target: { value: view.name },
        });
        fireEvent.mouseDown(
          screen.getByLabelText("dataCatalog.viewEditor.sourceSearch", { selector: "input" }),
        );
        fireEvent.click(await screen.findByText("events_dataset"));
      }
      const firstOutput = await screen.findByLabelText("dataCatalog.viewEditor.outputName 1");
      const outputNames = () =>
        screen
          .getAllByRole<HTMLInputElement>("textbox", { name: /dataCatalog.viewEditor.outputName/ })
          .map(({ value }) => value);
      let expectedSchema = view.schema;
      if (mode === "create") {
        expect(outputNames()).toEqual(aliases);
        fireEvent.click(
          within(firstOutput.closest("tr")!).getByRole("button", {
            name: "dataCatalog.viewEditor.removeField",
          }),
        );
        fireEvent.mouseDown(
          screen.getByRole("combobox", { name: "dataCatalog.viewEditor.sourceField" }),
        );
        const dropdown = document.querySelector<HTMLElement>(
          ".ant-select-dropdown:not(.ant-select-dropdown-hidden)",
        )!;
        fireEvent.click(
          await within(dropdown).findByText("address.city_code", { selector: "small" }),
        );
        fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.addField" }));
        expect(outputNames()).toEqual([...aliases.slice(1), aliases[0]]);
        expectedSchema = [1, 2, 3, 4, 5, 0].map((index) => ({
          ...dataset.schema[index],
          name: aliases[index],
        }));
      } else {
        expect(outputNames()).toEqual(["shipping_city_code", ...aliases.slice(1)]);
      }
      const input: unknown = expect.objectContaining({
        catalogId: dataset.catalogId,
        sourceResourceId: dataset.id,
        schema: expectedSchema,
      });
      fireEvent.click(
        screen.getByRole("button", { name: "dataCatalog.viewEditor.composite.preview" }),
      );
      await screen.findByText("dataCatalog.viewEditor.sqlNoRows");
      expect(previewDerivedMock).toHaveBeenCalledWith(input, mode === "edit" ? view.id : undefined);
      fireEvent.click(
        screen.getByRole("button", {
          name: `dataCatalog.viewEditor.${mode === "create" ? "create" : "save"}`,
        }),
      );
      if (mode === "create") {
        await waitFor(() => expect(createViewMock).toHaveBeenCalledWith(input));
      } else {
        await waitFor(() => expect(updateViewMock).toHaveBeenCalledWith(view.id, input));
      }
    },
  );

  it("previews and saves a legacy derived field with its inferred source binding", async () => {
    const view: CatalogResource = {
      ...source,
      id: "view-1",
      name: "orders_view",
      category: "logical_view",
      logicalType: "derived",
      expectedUpdateTime: 42,
      logicalViewDefinition: { sourceResourceId: source.id },
      schema: [{ name: "id", type: "integer", displayName: "Order ID" }],
    };
    getResourceMock.mockImplementation((id: string) =>
      Promise.resolve(id === view.id ? view : source),
    );
    previewDerivedMock.mockResolvedValue({ schema: view.schema, rows: [] });
    renderEditor({ resourceId: view.id });

    const outputName = await screen.findByLabelText("dataCatalog.viewEditor.outputName 1");
    fireEvent.click(
      screen.getByRole("button", { name: "dataCatalog.viewEditor.composite.preview" }),
    );
    await waitFor(() =>
      expect(previewDerivedMock).toHaveBeenCalledWith(
        expect.objectContaining({
          schema: [expect.objectContaining({ name: "id", originalName: "id" })],
        }),
        view.id,
      ),
    );

    fireEvent.change(outputName, { target: { value: "order_id" } });
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.save" }));
    await waitFor(() =>
      expect(updateViewMock).toHaveBeenCalledWith(
        view.id,
        expect.objectContaining({
          expectedUpdateTime: 42,
          schema: [expect.objectContaining({ name: "order_id", originalName: "id" })],
        }),
      ),
    );
  });

  it("rejects a derived output alias that belongs to an unpublished source field", async () => {
    await openDerivedEditorWithTwoFields();
    const removedOutput = screen.getByLabelText("dataCatalog.viewEditor.outputName 2");
    fireEvent.click(
      within(removedOutput.closest("tr")!).getByRole("button", {
        name: "dataCatalog.viewEditor.removeField",
      }),
    );
    fireEvent.change(screen.getByLabelText("dataCatalog.viewEditor.outputName 1"), {
      target: { value: " order_no " },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "dataCatalog.viewEditor.composite.preview" }),
    );
    expect(await screen.findByText("dataCatalog.viewEditor.sourceFieldNameConflict")).toBeVisible();
    expect(previewDerivedMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.create" }));
    expect(await screen.findByText("dataCatalog.viewEditor.sourceFieldNameConflict")).toBeVisible();
    expect(createViewMock).not.toHaveBeenCalled();
  });

  it.each(["preview", "save"] as const)(
    "lets a derived draft %s after a source name conflict is removed",
    async (action) => {
      await openDerivedEditorWithTwoFields();
      fireEvent.change(screen.getByLabelText("dataCatalog.viewEditor.outputName 1"), {
        target: { value: "external_id" },
      });
      getResourceMock.mockResolvedValueOnce({
        ...source,
        schema: [
          ...source.schema,
          { name: "order_no", displayName: "Order Number", type: "string" },
          { name: "id_external", originalName: "external_id", type: "integer" },
        ],
      });
      const save = screen.getByRole("button", { name: "dataCatalog.viewEditor.create" });
      fireEvent.click(save);
      expect(
        await screen.findByText("dataCatalog.viewEditor.sourceFieldNameConflict"),
      ).toBeVisible();
      expect(createViewMock).not.toHaveBeenCalled();
      await waitFor(() => expect(save).toBeEnabled());
      getResourceMock.mockClear();

      if (action === "preview") {
        previewDerivedMock.mockResolvedValueOnce({
          schema: [{ name: "external_id", type: "string" }],
          rows: [{ external_id: "Recovered preview" }],
        });
        fireEvent.click(
          screen.getByRole("button", { name: "dataCatalog.viewEditor.composite.preview" }),
        );
        expect(await screen.findByText("Recovered preview")).toBeVisible();
      } else {
        fireEvent.click(save);
        await waitFor(() => expect(createViewMock).toHaveBeenCalledOnce());
      }
      const request = action === "preview" ? previewDerivedMock : createViewMock;
      expect(request.mock.calls[0]?.[0]).toMatchObject({
        schema: [
          { name: "external_id", originalName: "id" },
          { name: "order_no", originalName: "order_no" },
        ],
      });
      expect(getResourceMock).toHaveBeenCalledWith(source.id);
      expect(screen.queryByText("dataCatalog.viewEditor.sourceFieldNameConflict")).toBeNull();
    },
  );

  it("discards a source refresh when the derived preview draft changes", async () => {
    await openDerivedEditorWithTwoFields();
    const output = screen.getByLabelText("dataCatalog.viewEditor.outputName 1");
    fireEvent.change(output, { target: { value: "order_no" } });
    let finishRefresh!: (value: CatalogResource) => void;
    const refresh = new Promise<CatalogResource>((resolve) => {
      finishRefresh = resolve;
    });
    getResourceMock.mockReturnValueOnce(refresh);
    getResourceMock.mockClear();
    fireEvent.click(
      screen.getByRole("button", { name: "dataCatalog.viewEditor.composite.preview" }),
    );
    expect(getResourceMock).toHaveBeenCalledWith(source.id);
    fireEvent.change(output, { target: { value: "renamed_id" } });
    await act(async () => {
      finishRefresh(source);
      await refresh;
    });
    expect(previewDerivedMock).not.toHaveBeenCalled();
    expect(output).toHaveValue("renamed_id");
    expect(screen.queryByText("dataCatalog.viewEditor.sourceFieldNameConflict")).toBeNull();
  });

  it("creates a SQL view and ignores stale previews after the SQL changes", async () => {
    renderEditor({ catalogId: "cat-1" });
    fireEvent.click(await screen.findByText("dataCatalog.viewEditor.queryType"));
    fireEvent.click(screen.getByText("common.next"));
    expect(screen.getByText("dataCatalog.viewEditor.queryFormatRequired")).toBeTruthy();
    expect(screen.queryByLabelText("dataCatalog.viewEditor.sqlMode")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "SQL" }));
    fireEvent.click(screen.getByText("common.next"));
    expect(screen.getByLabelText("dataCatalog.viewEditor.sqlSourceSearch")).toBeEnabled();
    await addSqlSourceTable("public.orders");
    const editor = await screen.findByDisplayValue<HTMLTextAreaElement>(
      /SELECT t1\.`id`\s+FROM \{\{source-1\}\} AS t1/,
    );
    const reference = screen.getByText("{{source-1}}", { selector: "code" });
    expect(reference).toBeVisible();
    const selectedSource = within(reference.closest("li")!);
    expect(selectedSource.getByText("orders", { selector: "strong" })).toBeVisible();
    expect(selectedSource.getByText("public.orders", { selector: "small" })).toBeVisible();
    const copyReference = screen.getByRole("button", {
      name: "dataCatalog.viewEditor.sqlCopyReference",
    });
    const originalSql = editor.value;
    fireEvent.click(copyReference);
    expect(writeClipboardMock).toHaveBeenCalledWith("{{source-1}}");
    expect(editor).toHaveValue(originalSql);
    writeClipboardMock.mockRejectedValueOnce(new Error("Clipboard unavailable"));
    fireEvent.click(copyReference);
    await waitFor(() => expect(showMessageErrorMock).toHaveBeenCalledWith("common.copyFailed"));
    const previewButton = screen.getByRole("button", {
      name: "dataCatalog.viewEditor.runSqlPreview",
    });
    let complete!: (value: unknown) => void;
    const pending = new Promise((resolve) => (complete = resolve));
    previewSqlMock.mockReturnValueOnce(pending);
    fireEvent.click(previewButton);
    expect(previewSqlMock.mock.calls[0][0]).toEqual({
      catalogId: "cat-1",
      name: "",
      description: "",
      enabled: true,
      tags: [],
      query: editor.value,
      queryFormat: "sql",
    });
    fireEvent.change(screen.getByLabelText("dataCatalog.viewEditor.name"), {
      target: { value: "regions" },
    });
    fireEvent.change(screen.getByLabelText("dataCatalog.viewEditor.description"), {
      target: { value: "current description" },
    });
    const status = screen.getByRole("switch", { name: "common.status" });
    expect(status).toBeChecked();
    expect(status).toBeDisabled();
    const sql =
      "SELECT orders.id AS region, orders.payload AS details FROM {{source-1}} AS orders JOIN {{source-2}} AS customers ON orders.id = customers.id";
    fireEvent.input(editor, { target: { value: sql } });
    await act(async () => {
      complete({ schema: [{ name: "old", type: "int" }], rows: [{ old: 5 }] });
      await pending;
    });
    expect(screen.queryByRole("columnheader", { name: "old (int)" })).toBeNull();
    fireEvent.click(screen.getByText("dataCatalog.viewEditor.create"));
    expect(createQueryViewMock).not.toHaveBeenCalled();
    previewSqlMock.mockResolvedValueOnce({
      schema: [
        { name: "region", type: "integer", filterable: true },
        { name: "details", type: "binary", filterable: false },
      ],
      rows: [],
    });
    fireEvent.click(previewButton);
    expect(await screen.findByRole("columnheader", { name: "region (integer)" })).toBeTruthy();
    expect(screen.getByText("dataCatalog.viewEditor.sqlNoRows")).toBeTruthy();
    expect(
      screen.getByRole("switch", { name: "dataCatalog.resource.fieldFilterable details" }),
    ).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox", { name: "dataCatalog.viewEditor.name" }), {
      target: { value: "new name after preview" },
    });
    const regionDisplayName = screen.getByRole("textbox", {
      name: "dataCatalog.resource.fieldDisplayName region",
    });
    fireEvent.change(regionDisplayName, { target: { value: " details " } });
    expect(regionDisplayName).toHaveAttribute("aria-invalid", "true");
    expect(screen.getAllByText("dataCatalog.viewEditor.duplicateDisplayName")).toHaveLength(2);
    fireEvent.click(screen.getByText("dataCatalog.viewEditor.create"));
    expect(createQueryViewMock).not.toHaveBeenCalled();
    fireEvent.change(regionDisplayName, { target: { value: "Business region" } });
    expect(regionDisplayName).not.toHaveAttribute("aria-invalid", "true");
    fireEvent.change(
      screen.getByRole("textbox", { name: "dataCatalog.resource.fieldDescription region" }),
      {
        target: { value: "Confirmed output region" },
      },
    );
    fireEvent.click(
      screen.getByRole("switch", { name: "dataCatalog.resource.fieldFilterable region" }),
    );
    fireEvent.click(screen.getByText("dataCatalog.viewEditor.create"));
    await waitFor(() => expect(createQueryViewMock).toHaveBeenCalledTimes(1));
    expect(previewSqlMock.mock.calls[1][0]).not.toHaveProperty("schema");
    expect(createQueryViewMock.mock.calls[0][0]).toMatchObject({
      description: "current description",
      enabled: true,
      name: "new name after preview",
      query: sql,
      queryFormat: "sql",
      schema: [
        {
          name: "region",
          type: "integer",
          displayName: "Business region",
          description: "Confirmed output region",
          filterable: false,
        },
        { name: "details", type: "binary", filterable: false },
      ],
    });
    expect(createViewMock).not.toHaveBeenCalled();
    expect(createQueryViewMock.mock.calls[0][0]).not.toHaveProperty("sourceResourceId");
    expect(createQueryViewMock.mock.calls[0][0]).not.toHaveProperty("filterCondition");
  });

  it("fixes the source catalog and inserts local self-joins and union branches", async () => {
    const archive = {
      ...source,
      id: "archive",
      name: "archive",
      sourceIdentifier: "public.archive",
      schema: [{ name: "embedding", type: "other" }, ...source.schema],
    };
    listResourcesMock.mockResolvedValue({
      items: [
        source,
        archive,
        { ...source, id: "foreign", sourceIdentifier: "foreign.orders", catalogId: "other" },
        { ...source, id: "private", sourceIdentifier: "private.orders", operations: [] },
      ],
      total: 4,
    });
    getResourceMock.mockImplementation((id) =>
      Promise.resolve(id === archive.id ? archive : source),
    );

    renderEditor({ catalogId: "cat-1" });
    fireEvent.click(await screen.findByText("dataCatalog.viewEditor.queryType"));
    fireEvent.click(screen.getByRole("radio", { name: "SQL" }));
    fireEvent.click(screen.getByText("common.next"));
    const saveTarget = screen.getByText("dataCatalog.resource.saveCatalog");
    expect(within(saveTarget.parentElement!).getByText(catalog.name)).toBeVisible();
    expect(screen.queryByText("dataCatalog.viewEditor.sqlSourceCatalog")).not.toBeInTheDocument();

    fireEvent.mouseDown(
      screen.getByLabelText("dataCatalog.viewEditor.sqlSourceSearch", { selector: "input" }),
    );
    const ordersTable = await screen.findByText("public.orders", { selector: "small" });
    expect(ordersTable.parentElement?.querySelector("strong")).toHaveTextContent("orders");
    expect(ordersTable.parentElement?.nextElementSibling).toHaveTextContent(
      "dataCatalog.categories.table",
    );
    expect(screen.queryByText("foreign.orders")).toBeNull();
    const blocked = await screen.findByText("private.orders", { selector: "small" });
    const blockedOption = blocked.closest(".ant-select-item-option");
    expect(blockedOption).toHaveClass("ant-select-item-option-disabled");
    expect(
      within(blockedOption as HTMLElement).getByText("dataCatalog.viewEditor.sourceBlocked"),
    ).toBeVisible();
    fireEvent.click(blocked);
    expect(getResourceMock).not.toHaveBeenCalledWith("private");
    fireEvent.click(ordersTable);
    expect(listResourcesMock).toHaveBeenCalledWith(
      expect.objectContaining({ catalogId: "cat-1", category: "table" }),
    );
    await addSqlSourceTable("public.archive");
    expect(await screen.findByRole("button", { name: "UNION archive" })).toBeTruthy();
    const sql = screen.getByRole<HTMLTextAreaElement>("textbox", {
      name: "dataCatalog.viewEditor.sqlMode",
    });
    const firstStatement = "SELECT t1.`id`\nFROM {{source-1}} AS t1";
    expect(sql.value).toBe(firstStatement);

    fireEvent.click(screen.getByRole("button", { name: "LEFT JOIN orders" }));
    expect(sql.value).toBe(firstStatement + "\nLEFT JOIN {{source-1}} AS `t2`\n  ON <condition>");
    await waitFor(() => {
      expect(sql).toHaveFocus();
      expect(sql.value.slice(sql.selectionStart, sql.selectionEnd)).toBe("<condition>");
    });

    fireEvent.input(sql, {
      target: { value: sql.value.replace("<condition>", "t1.id = t2.id") + "; -- keep this ;" },
    });
    fireEvent.click(screen.getByRole("button", { name: "UNION archive" }));
    fireEvent.click(screen.getByRole("button", { name: "UNION ALL archive" }));
    expect(sql.value).toContain(
      "ON t1.id = t2.id\nUNION\nSELECT `id`\nFROM {{archive}}\nUNION ALL\nSELECT `id`\nFROM {{archive}}; -- keep this ;",
    );
  });

  it("keeps foreign saved sources visible for repair and restores actions for local tables", async () => {
    const foreign = {
      ...source,
      id: "foreign",
      catalogId: "other",
      name: "foreign_orders",
      sourceIdentifier: "other.orders",
    };
    const savedSql = "SELECT o.id FROM {{source-1}} AS o JOIN {{foreign}} AS f ON o.id = f.id";
    const view = {
      ...source,
      id: "view",
      category: "logical_view",
      logicalType: "query",
      operations: ["modify"],
      logicalViewDefinition: { queryFormat: "sql", query: savedSql },
      sourceResources: [
        { id: source.id, name: source.name },
        { id: foreign.id, name: foreign.name },
        { id: "unavailable-source" },
      ],
    };
    getResourceMock.mockImplementation((id: string) =>
      Promise.resolve(id === view.id ? view : id === foreign.id ? foreign : source),
    );
    renderEditor({ resourceId: view.id, catalogId: "ignored-route-catalog" });
    const editor = await screen.findByDisplayValue<HTMLTextAreaElement>(savedSql);
    expect(
      await screen.findByText("dataCatalog.viewEditor.sqlTemplateCatalogConflict"),
    ).toBeVisible();
    expect(screen.getByText("foreign_orders")).toBeVisible();
    expect(screen.getByText("{{unavailable-source}}")).toBeVisible();
    expect(getResourceMock).not.toHaveBeenCalledWith("unavailable-source");
    expect(getCatalogMock).toHaveBeenCalledWith("cat-1", { skipErrorToast: true });
    expect(screen.queryByRole("button", { name: "UNION foreign_orders" })).toBeNull();
    expect(
      screen.getByRole("button", { name: "dataCatalog.viewEditor.sqlFieldPicker orders" }),
    ).toBeEnabled();
    const union = screen.getByRole("button", { name: "UNION orders" });
    expect(union).toBeDisabled();
    fireEvent.input(editor, { target: { value: "SELECT id FROM {{source-1}}" } });
    expect(union).toBeEnabled();
  });

  it("shows why SQL preview rejects a same-catalog derived view with a foreign source", async () => {
    const derived = {
      ...source,
      id: "derived",
      category: "logical_view",
      logicalType: "derived",
      logicalViewDefinition: { sourceResourceId: "foreign-table" },
    };
    const sql = "SELECT id FROM {{derived}}";
    const view = {
      ...source,
      id: "view",
      category: "logical_view",
      logicalType: "query",
      operations: ["modify"],
      logicalViewDefinition: { queryFormat: "sql", query: sql },
      sourceResources: [{ id: derived.id, name: derived.name }],
    };
    getResourceMock.mockImplementation((id: string) =>
      Promise.resolve(id === view.id ? view : derived),
    );
    const description = "Invalid logic view definition. Please check the logic view definition";
    const details =
      "logical view sources must belong to the view's Catalog; edit the definition to use sources in that Catalog";
    previewSqlMock.mockRejectedValueOnce({
      isAxiosError: true,
      response: {
        status: 400,
        data: {
          error_code: "VegaBackend.LogicalView.InvalidParameter.LogicDefinition",
          description,
          error_details: details,
        },
      },
    });
    renderEditor({ resourceId: view.id });
    await screen.findByDisplayValue(sql);
    expect(
      screen.queryByText("dataCatalog.viewEditor.sqlTemplateCatalogConflict"),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.runSqlPreview" }));

    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText(description)).toBeVisible();
    expect(within(alert).getByText(details)).toBeVisible();
  });

  it("inserts JOIN in the cursor's SELECT branch and disables both buttons in a branch without a source", async () => {
    renderEditor({ catalogId: "cat-1" });
    fireEvent.click(await screen.findByText("dataCatalog.viewEditor.queryType"));
    fireEvent.click(screen.getByRole("radio", { name: "SQL" }));
    fireEvent.click(screen.getByText("common.next"));
    await addSqlSourceTable("public.orders");
    const join = await screen.findByRole("button", { name: "INNER JOIN orders" });
    const leftJoin = screen.getByRole("button", { name: "LEFT JOIN orders" });
    const sql = screen.getByRole<HTMLTextAreaElement>("textbox", {
      name: "dataCatalog.viewEditor.sqlMode",
    });
    const secondBranch = "SELECT 1 AS id";
    const firstBranch = "SELECT t1.id FROM {{source-1}} t1";
    const suffix = "\nWHERE t1.id > 0\nUNION ALL\n" + secondBranch;
    const query = firstBranch + suffix;
    fireEvent.input(sql, { target: { value: query } });
    const second = query.indexOf(secondBranch);
    sql.focus();
    sql.setSelectionRange(second, second);
    fireEvent.mouseUp(sql);
    expect(join).toBeDisabled();
    expect(leftJoin).toBeDisabled();
    expect(join).toHaveAccessibleDescription("dataCatalog.viewEditor.sqlJoinNeedsSource");
    sql.setSelectionRange(0, 0);
    fireEvent.keyUp(sql, { key: "ArrowLeft" });
    expect(join).toBeEnabled();
    fireEvent.click(join);
    expect(sql.value).toBe(
      firstBranch + "\nINNER JOIN {{source-1}} AS `t2`\n  ON <condition>" + suffix,
    );
  });

  it("inserts a JOIN at the right offset in saved SQL with mixed line endings", async () => {
    const savedSql = "SELECT o.id\r\nFROM {{source-1}} AS o\nWHERE o.id > 0";
    const view: CatalogResource = {
      ...source,
      id: "view-1",
      category: "logical_view",
      logicalType: "query",
      operations: ["modify"],
      logicalViewDefinition: { queryFormat: "sql", query: savedSql },
      sourceResources: [{ id: source.id, name: source.name }],
    };
    getResourceMock.mockImplementation((id: string) =>
      Promise.resolve(id === view.id ? view : source),
    );
    previewSqlMock.mockResolvedValueOnce({ schema: [{ name: "id", type: "integer" }], rows: [] });
    renderEditor({ resourceId: view.id });
    const join = await screen.findByRole("button", { name: "INNER JOIN orders" });
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.runSqlPreview" }));
    expect(previewSqlMock).toHaveBeenCalledWith(
      expect.objectContaining({ query: savedSql }),
      view.id,
    );
    fireEvent.click(join);
    expect(screen.getByRole("textbox", { name: "dataCatalog.viewEditor.sqlMode" })).toHaveValue(
      "SELECT o.id\nFROM {{source-1}} AS o\nINNER JOIN {{source-1}} AS `t1`\n  ON <condition>\nWHERE o.id > 0",
    );
  });

  it("searches and inserts SQL fields in selection order and preserves custom SQL around the cursor", async () => {
    getResourceMock.mockResolvedValue({
      ...source,
      schema: [
        { name: "embedding", displayName: "Embedding vector", type: "other" },
        ...source.schema,
        { name: "net`amount", displayName: "Net total", type: "decimal" },
      ],
    });
    renderEditor({ catalogId: "cat-1" });
    fireEvent.click(await screen.findByText("dataCatalog.viewEditor.queryType"));
    fireEvent.click(screen.getByRole("radio", { name: "SQL" }));
    fireEvent.click(screen.getByText("common.next"));
    await addSqlSourceTable("public.orders");
    const fieldsButton = await screen.findByRole("button", {
      name: "dataCatalog.viewEditor.sqlFieldPicker orders",
    });
    expect(screen.getByRole("textbox", { name: "dataCatalog.viewEditor.sqlMode" })).toHaveValue(
      "SELECT t1.`id`\nFROM {{source-1}} AS t1",
    );
    fireEvent.click(fieldsButton);
    expect(screen.queryByRole("checkbox", { name: /Embedding vector/ })).not.toBeInTheDocument();
    const search = screen.getByLabelText("dataCatalog.viewEditor.sqlSearchFields");
    fireEvent.change(search, { target: { value: "net total" } });
    expect(screen.queryByRole("checkbox", { name: /Order ID/ })).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: /Net total/ }));
    fireEvent.change(search, { target: { value: "id" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /Order ID/ }));
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.sqlInsertFields" }));

    const sql = screen.getByRole<HTMLTextAreaElement>("textbox", {
      name: "dataCatalog.viewEditor.sqlMode",
    });
    expect(sql.value).toBe("SELECT `t1`.`net``amount`, `t1`.`id`\nFROM {{source-1}} AS t1");
    const template = "SELECT <field> FROM {{source-1}} AS totals WHERE totals.id > 2";
    fireEvent.input(sql, { target: { value: template } });
    sql.setSelectionRange(
      template.indexOf("<field>"),
      template.indexOf("<field>") + "<field>".length,
    );
    fireEvent.click(fieldsButton);
    expect(screen.getByLabelText("dataCatalog.viewEditor.sqlJoinAlias")).toHaveValue("totals");
    fireEvent.click(screen.getByRole("checkbox", { name: /Order ID/ }));
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.sqlInsertFields" }));
    expect(sql.value).toBe("SELECT `totals`.`id` FROM {{source-1}} AS totals WHERE totals.id > 2");
  });

  it("uses an available constant alias when a SQL source has only Other fields", async () => {
    getResourceMock.mockResolvedValue({
      ...source,
      schema: [
        { name: "value", type: "other" },
        { name: "value_2", type: "other" },
      ],
    });
    renderEditor({ catalogId: "cat-1" });
    fireEvent.click(await screen.findByText("dataCatalog.viewEditor.queryType"));
    fireEvent.click(screen.getByRole("radio", { name: "SQL" }));
    fireEvent.click(screen.getByText("common.next"));
    await addSqlSourceTable("public.orders");
    const sql = screen.getByRole("textbox", { name: "dataCatalog.viewEditor.sqlMode" });
    await waitFor(() => expect(sql).toHaveValue("SELECT 1 AS value_3\nFROM {{source-1}} AS t1"));
    expect(
      screen.queryByRole("button", { name: "dataCatalog.viewEditor.sqlFieldPicker orders" }),
    ).not.toBeInTheDocument();
  });

  it("retains generated constant aliases across wizard steps and avoids JOIN conflicts", async () => {
    const vectors = { ...source, schema: [{ name: "embedding", type: "other" }] };
    const archive = {
      ...source,
      id: "archive",
      name: "archive",
      sourceIdentifier: "public.archive",
      schema: [
        { name: "value", type: "other" },
        { name: "value_2", type: "integer" },
      ],
    };
    const history = {
      ...source,
      id: "history",
      name: "history",
      sourceIdentifier: "public.history",
      schema: [{ name: "value_3", type: "integer" }],
    };
    const tables = [vectors, archive, history];
    listResourcesMock.mockResolvedValue({ items: tables, total: tables.length });
    getResourceMock.mockImplementation((id: string) =>
      Promise.resolve(tables.find((table) => table.id === id)),
    );

    renderEditor({ catalogId: "cat-1" });
    fireEvent.click(await screen.findByText("dataCatalog.viewEditor.queryType"));
    fireEvent.click(screen.getByRole("radio", { name: "SQL" }));
    fireEvent.click(screen.getByText("common.next"));
    await addSqlSourceTable("public.orders");
    await addSqlSourceTable("public.archive");
    await addSqlSourceTable("public.history");
    fireEvent.click(screen.getByRole("button", { name: "common.previous" }));
    expect(screen.queryByRole("textbox", { name: "dataCatalog.viewEditor.sqlMode" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "common.next" }));
    const sql = screen.getByRole<HTMLTextAreaElement>("textbox", {
      name: "dataCatalog.viewEditor.sqlMode",
    });

    const initialQuery = sql.value;
    const firstJoin =
      "SELECT 1 AS value_3\nFROM {{source-1}} AS t1\nLEFT JOIN {{archive}} AS `t2`\n  ON <condition>";
    const joinArchive = await screen.findByRole("button", { name: "LEFT JOIN archive" });
    fireEvent.click(joinArchive);
    expect(sql.value).toBe(firstJoin);
    fireEvent.input(sql, { inputType: "historyUndo", target: { value: initialQuery } });
    fireEvent.click(joinArchive);
    expect(sql.value).toBe(firstJoin);
    fireEvent.input(sql, { inputType: "historyUndo", target: { value: initialQuery } });
    fireEvent.input(sql, { inputType: "historyRedo", target: { value: firstJoin } });
    fireEvent.click(screen.getByRole("button", { name: "LEFT JOIN history" }));
    const firstBranch =
      "SELECT 1 AS value_4\nFROM {{source-1}} AS t1\nLEFT JOIN {{archive}} AS `t2`\n  ON <condition>" +
      "\nLEFT JOIN {{history}} AS `t3`\n  ON <condition>";
    expect(sql.value).toBe(firstBranch);
    await waitFor(() => expect(sql.selectionStart).toBe(firstBranch.lastIndexOf("<condition>")));
    expect(sql.value.slice(sql.selectionStart, sql.selectionEnd)).toBe("<condition>");

    fireEvent.click(screen.getByRole("button", { name: "UNION ALL orders" }));
    await waitFor(() => expect(sql.selectionStart).toBe(sql.value.lastIndexOf("1 AS value")));
    fireEvent.click(screen.getByRole("button", { name: "LEFT JOIN archive" }));
    const unionQuery =
      firstBranch +
      "\nUNION ALL\nSELECT 1 AS value_3\nFROM {{source-1}}" +
      "\nLEFT JOIN {{archive}} AS `t1`\n  ON <condition>";
    expect(sql.value).toBe(unionQuery);

    const orderBy = "\nORDER BY `value_3`";
    replaceTextareaText(sql, unionQuery.length, unionQuery.length, orderBy);
    sql.setSelectionRange(
      firstBranch.length + "\nUNION ALL\n".length,
      firstBranch.length + "\nUNION ALL\n".length,
    );
    fireEvent.keyUp(sql, { key: "ArrowLeft" });
    fireEvent.click(screen.getByRole("button", { name: "LEFT JOIN history" }));
    expect(sql.value).toBe(
      unionQuery + "\nLEFT JOIN {{history}} AS `t2`\n  ON <condition>" + orderBy,
    );
  });

  it.each(["source", "target"] as const)(
    "inserts a JOIN when the selected %s table has an empty schema",
    async (empty) => {
      const orders = {
        ...source,
        schema: empty === "source" ? [] : [{ name: "embedding", type: "other" }],
      };
      const archive = {
        ...source,
        id: "archive",
        name: "archive",
        sourceIdentifier: "public.archive",
        schema: empty === "target" ? [] : [{ name: "value", type: "integer" }],
      };
      const tables = [orders, archive];
      listResourcesMock.mockResolvedValue({ items: tables, total: tables.length });
      getResourceMock.mockImplementation((id: string) =>
        Promise.resolve(tables.find((table) => table.id === id)),
      );
      getResourcesMock.mockImplementation((ids: string[]) =>
        Promise.resolve(tables.filter(({ id }) => ids.includes(id))),
      );

      renderEditor({ catalogId: "cat-1" });
      fireEvent.click(await screen.findByText("dataCatalog.viewEditor.queryType"));
      fireEvent.click(screen.getByRole("radio", { name: "SQL" }));
      fireEvent.click(screen.getByRole("button", { name: "common.next" }));
      await addSqlSourceTable("public.orders");
      await addSqlSourceTable("public.archive");
      const sql = screen.getByRole("textbox", { name: "dataCatalog.viewEditor.sqlMode" });
      const alias = empty === "source" ? "value_2" : "value";
      fireEvent.click(await screen.findByRole("button", { name: "LEFT JOIN archive" }));
      await waitFor(() =>
        expect(sql).toHaveValue(
          `SELECT 1 AS ${alias}\nFROM {{source-1}} AS t1\nLEFT JOIN {{archive}} AS \`t2\`\n  ON <condition>`,
        ),
      );
      expect(getResourcesMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    "loaded",
    "loaded with an empty schema",
    "partially loaded",
    "from a different catalog",
    "failed",
    "edited",
    "switched branches",
  ] as const)(
    "handles manually referenced JOIN sources that are %s during lookup",
    async (outcome) => {
      const vectors = { ...source, schema: [{ name: "embedding", type: "other" }] };
      const archive = {
        ...source,
        id: "archive",
        name: "archive",
        sourceIdentifier: "public.archive",
        schema: [{ name: "value", type: "integer" }],
      };
      const history = {
        ...source,
        id: "history",
        name: "history",
        sourceIdentifier: "public.history",
        schema:
          outcome === "loaded with an empty schema" ? [] : [{ name: "value_2", type: "integer" }],
      };
      const tables = [vectors, archive, history];
      listResourcesMock.mockResolvedValue({ items: tables, total: tables.length });
      getResourceMock.mockImplementation((id: string) =>
        Promise.resolve(tables.find((table) => table.id === id)),
      );
      let finishLookup!: (value: CatalogResource[]) => void;
      let failLookup!: (reason: Error) => void;
      const lookup = new Promise<CatalogResource[]>((resolve, reject) => {
        finishLookup = resolve;
        failLookup = reject;
      });
      getResourcesMock.mockReturnValueOnce(lookup);

      renderEditor({ catalogId: "cat-1" });
      fireEvent.click(await screen.findByText("dataCatalog.viewEditor.queryType"));
      fireEvent.click(screen.getByRole("radio", { name: "SQL" }));
      fireEvent.click(screen.getByRole("button", { name: "common.next" }));
      await addSqlSourceTable("public.orders");
      await addSqlSourceTable("public.archive");
      const sql = screen.getByRole<HTMLTextAreaElement>("textbox", {
        name: "dataCatalog.viewEditor.sqlMode",
      });
      const sourceReference = "{{source-1}}";
      const sourceStart = sql.value.indexOf(sourceReference);
      replaceTextareaText(sql, sourceStart, sourceStart + sourceReference.length, "{{history}}");
      const manuallyReferenced = sql.value;
      const otherBranch = "\nUNION ALL\nSELECT value FROM {{archive}}";
      const missingJoin = "\nINNER JOIN {{missing}} ON 1 = 1";
      if (outcome === "switched branches") {
        replaceTextareaText(sql, sql.value.length, sql.value.length, otherBranch);
      } else if (outcome === "partially loaded") {
        replaceTextareaText(sql, sql.value.length, sql.value.length, missingJoin);
      }
      const draft = sql.value;
      sql.focus();
      sql.setSelectionRange(0, 0);
      fireEvent.keyUp(sql, { key: "ArrowLeft" });
      expect(getResourceMock).not.toHaveBeenCalledWith("history");
      const join = await screen.findByRole("button", { name: "LEFT JOIN archive" });
      fireEvent.click(join);
      expect(getResourcesMock).toHaveBeenCalledExactlyOnceWith(
        outcome === "partially loaded" ? ["history", "missing"] : ["history"],
      );
      expect(sql.value).toBe(draft);
      expect(join).toBeDisabled();

      const edited = manuallyReferenced + "\n-- preserve the user's edit";
      if (outcome === "edited") {
        replaceTextareaText(sql, draft.length, draft.length, edited.slice(draft.length));
        expect(join).toBeEnabled();
      } else if (outcome === "switched branches") {
        fireEvent.mouseDown(sql);
        sql.focus();
        sql.setSelectionRange(draft.lastIndexOf("SELECT"), draft.lastIndexOf("SELECT"));
        fireEvent.mouseUp(sql);
        await waitFor(() => expect(join).toBeEnabled());
      }
      await act(async () => {
        if (outcome === "failed") failLookup(new Error("lookup failed"));
        else
          finishLookup(
            outcome === "from a different catalog"
              ? [{ ...history, catalogId: "cat-2" }]
              : [history],
          );
        await lookup.catch(() => {});
      });

      if (outcome === "loaded" || outcome === "loaded with an empty schema") {
        const alias = history.schema.length ? "value_3" : "value_2";
        expect(sql.value).toBe(
          `SELECT 1 AS ${alias}\nFROM {{history}} AS t1\nLEFT JOIN {{archive}} AS \`t2\`\n  ON <condition>`,
        );
      } else {
        expect(sql.value).toBe(outcome === "edited" ? edited : draft);
        expect(join).toBeEnabled();
        if (
          outcome === "partially loaded" ||
          outcome === "from a different catalog" ||
          outcome === "failed"
        ) {
          const alert = screen.getByRole("alert");
          expect(alert).toHaveTextContent(
            outcome === "failed"
              ? "common.requestFailed"
              : "dataCatalog.viewEditor.invalidSqlSource",
          );
          expect(alert).toHaveTextContent(
            outcome === "partially loaded" ? "{{missing}}" : "{{history}}",
          );
        }
      }
    },
  );

  it.each([
    { limit: "number of edits", edits: 40, padding: "" },
    { limit: "total SQL text", edits: 8, padding: "x".repeat(64 * 1024) },
  ])(
    "drops older generated aliases when textarea history exceeds the $limit",
    async ({ edits, padding }) => {
      const vectors = { ...source, schema: [{ name: "embedding", type: "other" }] };
      const archive = {
        ...source,
        id: "archive",
        name: "archive",
        sourceIdentifier: "public.archive",
        schema: [{ name: "value", type: "integer" }],
      };
      const tables = [vectors, archive];
      listResourcesMock.mockResolvedValue({ items: tables, total: tables.length });
      getResourceMock.mockImplementation((id: string) =>
        Promise.resolve(tables.find((table) => table.id === id)),
      );

      renderEditor({ catalogId: "cat-1" });
      fireEvent.click(await screen.findByText("dataCatalog.viewEditor.queryType"));
      fireEvent.click(screen.getByRole("radio", { name: "SQL" }));
      fireEvent.click(screen.getByRole("button", { name: "common.next" }));
      await addSqlSourceTable("public.orders");
      await addSqlSourceTable("public.archive");
      const sql = screen.getByRole<HTMLTextAreaElement>("textbox", {
        name: "dataCatalog.viewEditor.sqlMode",
      });
      const initial = sql.value;

      for (let index = 0; index < edits; index++) {
        replaceTextareaText(sql, initial.length, sql.value.length, "\n-- " + padding + index);
      }
      const recent = initial + "\n-- " + padding + (edits - 2);
      const join = await screen.findByRole("button", { name: "LEFT JOIN archive" });
      fireEvent.input(sql, { inputType: "historyUndo", target: { value: recent } });
      fireEvent.click(join);
      expect(sql.value).toContain("SELECT 1 AS value_2");

      fireEvent.input(sql, { inputType: "historyUndo", target: { value: initial } });
      expect(sql.value).toBe(initial);
      fireEvent.click(join);
      expect(sql.value).toBe(initial + "\nLEFT JOIN {{archive}} AS `t2`\n  ON <condition>");
    },
  );

  it("restores generated aliases by Monaco version after reversing a JOIN", async () => {
    const vectors = { ...source, schema: [{ name: "embedding", type: "other" }] };
    const archive = {
      ...source,
      id: "archive",
      name: "archive",
      sourceIdentifier: "public.archive",
      schema: [{ name: "value", type: "integer" }],
    };
    const history = {
      ...source,
      id: "history",
      name: "history",
      sourceIdentifier: "public.history",
      schema: [{ name: "value_2", type: "integer" }],
    };
    const tables = [vectors, archive, history];
    listResourcesMock.mockResolvedValue({ items: tables, total: tables.length });
    getResourceMock.mockImplementation((id: string) =>
      Promise.resolve(tables.find((table) => table.id === id)),
    );

    renderEditor({ catalogId: "cat-1" });
    fireEvent.click(await screen.findByText("dataCatalog.viewEditor.queryType"));
    fireEvent.click(screen.getByRole("radio", { name: "SQL" }));
    fireEvent.click(screen.getByRole("button", { name: "common.next" }));
    const model = mountMonacoModel();
    await addSqlSourceTable("public.orders");
    await addSqlSourceTable("public.archive");
    await addSqlSourceTable("public.history");
    const sql = screen.getByRole<HTMLTextAreaElement>("textbox", {
      name: "dataCatalog.viewEditor.sqlMode",
    });
    const starter = sql.value;
    const starterRevision = model.change(starter, { controlled: true });

    const archiveJoin = await screen.findByRole("button", { name: "LEFT JOIN archive" });
    fireEvent.click(archiveJoin);
    const joined = sql.value;
    expect(joined).toContain("SELECT 1 AS value_2");
    const joinedRevision = model.revision();

    act(() => {
      model.change(starter, { alternative: starterRevision, undo: true });
    });
    fireEvent.click(archiveJoin);
    expect(sql.value).toBe(joined);
    const repeatedRevision = model.revision();
    expect(repeatedRevision).not.toBe(joinedRevision);

    act(() => {
      model.change(starter, { alternative: starterRevision, undo: true });
    });
    act(() => {
      model.change(joined, { alternative: repeatedRevision, redo: true });
    });
    fireEvent.click(screen.getByRole("button", { name: "LEFT JOIN history" }));
    expect(sql.value).toContain("SELECT 1 AS value_3");
  });

  it.each([
    { editor: "textarea", position: "after", manual: "2 AS two", alias: "value_2" },
    {
      editor: "textarea",
      position: "before",
      manual: "COALESCE(2, 3) AS `value_2`",
      alias: "value_3",
    },
    { editor: "textarea", position: "before", manual: "1 AS `value_2`", alias: "value_3" },
    { editor: "Monaco", position: "before", manual: "1 AS `value_2`", alias: "value_3" },
  ])(
    "renames the generated JOIN alias in $editor with $manual inserted $position it",
    async ({ editor, position, manual, alias }) => {
      const vectors = { ...source, schema: [{ name: "embedding", type: "other" }] };
      const archive = {
        ...source,
        id: "archive",
        name: "archive",
        sourceIdentifier: "public.archive",
        schema: [{ name: "value", type: "integer" }],
      };
      const tables = [vectors, archive];
      listResourcesMock.mockResolvedValue({ items: tables, total: tables.length });
      getResourceMock.mockImplementation((id: string) =>
        Promise.resolve(tables.find((table) => table.id === id)),
      );

      renderEditor({ catalogId: "cat-1" });
      fireEvent.click(await screen.findByText("dataCatalog.viewEditor.queryType"));
      fireEvent.click(screen.getByRole("radio", { name: "SQL" }));
      fireEvent.click(screen.getByRole("button", { name: "common.next" }));
      const model = editor === "Monaco" ? mountMonacoModel() : undefined;
      await addSqlSourceTable("public.orders");
      await addSqlSourceTable("public.archive");
      const sql = screen.getByRole<HTMLTextAreaElement>("textbox", {
        name: "dataCatalog.viewEditor.sqlMode",
      });
      const from = "\nFROM {{source-1}} AS t1";
      const generated = "1 AS value";
      expect(sql.value).toBe("SELECT " + generated + from);
      const outputs = position === "before" ? [manual, generated] : [generated, manual];
      const start = position === "before" ? "SELECT ".length : sql.value.indexOf("\nFROM");
      const text = position === "before" ? manual + ", " : ", " + manual;
      if (model) {
        act(() => {
          model.change(sql.value, { controlled: true });
          model.replace(start, start, text);
        });
      } else {
        replaceTextareaText(sql, start, start, text);
      }
      fireEvent.click(screen.getByRole("button", { name: "LEFT JOIN archive" }));
      const renamed = outputs.map((output) => (output === generated ? "1 AS " + alias : output));
      expect(sql.value).toBe(
        "SELECT " + renamed.join(", ") + from + "\nLEFT JOIN {{archive}} AS `t2`\n  ON <condition>",
      );
    },
  );

  it.each([
    "clearing the generated SQL",
    "pasting an identical projection",
    "replacing the generated projection with identical text",
  ])("preserves a manual alias after %s", async (edit) => {
    const vectors = { ...source, schema: [{ name: "embedding", type: "other" }] };
    const archive = {
      ...source,
      id: "archive",
      name: "archive",
      sourceIdentifier: "public.archive",
      schema: [{ name: "value", type: "integer" }],
    };
    listResourcesMock.mockResolvedValue({ items: [vectors, archive], total: 2 });
    getResourceMock.mockImplementation((id: string) =>
      Promise.resolve(id === archive.id ? archive : vectors),
    );

    renderEditor({ catalogId: "cat-1" });
    fireEvent.click(await screen.findByText("dataCatalog.viewEditor.queryType"));
    fireEvent.click(screen.getByRole("radio", { name: "SQL" }));
    fireEvent.click(screen.getByText("common.next"));
    await addSqlSourceTable("public.orders");
    await addSqlSourceTable("public.archive");
    const join = await screen.findByRole("button", { name: "LEFT JOIN archive" });
    const sql = screen.getByRole<HTMLTextAreaElement>("textbox", {
      name: "dataCatalog.viewEditor.sqlMode",
    });
    const manualSql = "SELECT 1 AS value\nFROM {{source-1}} AS t1";
    expect(sql.value).toBe(manualSql);
    let expected = manualSql;
    if (edit === "pasting an identical projection") {
      const start = "SELECT ".length;
      replaceTextareaText(sql, start, start, "1 AS value, ", "insertFromPaste");
      const originalAlias = sql.value.lastIndexOf("value");
      replaceTextareaText(sql, originalAlias, originalAlias + "value".length, "summary");
      expected = manualSql.replace(" AS value", " AS value, 1 AS summary");
    } else if (edit === "replacing the generated projection with identical text") {
      const start = "SELECT ".length;
      const projection = "1 AS value";
      replaceTextareaText(sql, start, start + projection.length, projection);
    } else {
      fireEvent.input(sql, { target: { value: "" } });
      fireEvent.input(sql, { target: { value: manualSql } });
      fireEvent.input(sql, {
        inputType: "insertText",
        target: { value: manualSql + "\n-- manual" },
      });
      fireEvent.input(sql, { inputType: "historyUndo", target: { value: manualSql } });
    }
    fireEvent.click(join);
    expect(sql.value).toBe(expected + "\nLEFT JOIN {{archive}} AS `t2`\n  ON <condition>");
  });

  it("uses the current SELECT branch's table aliases and requires a choice for a self-join", async () => {
    renderEditor({ catalogId: "cat-1" });
    fireEvent.click(await screen.findByText("dataCatalog.viewEditor.queryType"));
    fireEvent.click(screen.getByRole("radio", { name: "SQL" }));
    fireEvent.click(screen.getByText("common.next"));
    await addSqlSourceTable("public.orders");
    const fieldsButton = await screen.findByRole("button", {
      name: "dataCatalog.viewEditor.sqlFieldPicker orders",
    });
    const sql = screen.getByRole<HTMLTextAreaElement>("textbox", {
      name: "dataCatalog.viewEditor.sqlMode",
    });
    const draft =
      "SELECT <first> FROM {{source-1}} t1 JOIN {{source-1}} AS t2 ON t1.id = t2.id\n" +
      "UNION ALL SELECT <second> FROM {{source-1}} AS archive";

    fireEvent.input(sql, { target: { value: draft } });
    sql.setSelectionRange(draft.indexOf("<first>"), draft.indexOf("<first>") + "<first>".length);
    fireEvent.click(fieldsButton);
    fireEvent.click(screen.getByRole("checkbox", { name: /Order ID/ }));
    const insert = screen.getByRole("button", { name: "dataCatalog.viewEditor.sqlInsertFields" });
    expect(insert).toBeDisabled();
    fireEvent.change(
      screen.getByRole("combobox", { name: "dataCatalog.viewEditor.sqlChooseFieldAlias" }),
      { target: { value: "t2" } },
    );
    fireEvent.click(insert);
    expect(sql.value).toBe(draft.replace("<first>", "`t2`.`id`"));

    await waitFor(() => expect(sql).toHaveFocus());
    const second = sql.value.indexOf("<second>");
    sql.setSelectionRange(second, second + "<second>".length);
    fireEvent.click(fieldsButton);
    expect(screen.getByLabelText("dataCatalog.viewEditor.sqlJoinAlias")).toHaveValue("archive");
    fireEvent.click(screen.getByRole("checkbox", { name: /Order ID/ }));
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.sqlInsertFields" }));
    expect(sql.value).toBe(
      draft.replace("<first>", "`t2`.`id`").replace("<second>", "`archive`.`id`"),
    );
  });

  it("reopens SQL for a view editor with direct modify permission and retains a rejected draft", async () => {
    const sql = "SELECT 1 AS region FROM {{source-1}}";
    const view = {
      ...source,
      id: "view",
      category: "logical_view",
      logicalType: "query",
      operations: ["modify"],
      expectedUpdateTime: 45,
      logicalViewDefinition: { queryFormat: "sql", query: sql },
      sourceResources: [{ id: "source-1", name: "Saved orders" }, { id: "unavailable-source" }],
      schema: [{ name: "region", type: "integer", displayName: "Saved region", filterable: false }],
    };
    const replacement = {
      ...source,
      id: "source-2",
      sourceIdentifier: "public.customers",
      name: "customers",
    };
    listResourcesMock.mockResolvedValue({ items: [replacement], total: 1 });
    getCatalogMock.mockResolvedValue({ ...catalog, operations: [] });
    getResourceMock.mockImplementation((id) =>
      Promise.resolve(id === "view" ? view : id === replacement.id ? replacement : source),
    );
    renderEditor({ resourceId: "view" });
    const editor = await screen.findByDisplayValue<HTMLTextAreaElement>(sql);
    const saveTarget = screen.getByText("dataCatalog.resource.saveCatalog");
    expect(within(saveTarget.parentElement!).getByText(catalog.name)).toBeVisible();
    expect(screen.queryByText("dataCatalog.viewEditor.sqlSourceCatalog")).not.toBeInTheDocument();
    expect(
      await screen.findByRole("button", { name: "dataCatalog.viewEditor.sqlFieldPicker orders" }),
    ).toBeEnabled();
    expect(screen.getByText("{{unavailable-source}}")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "dataCatalog.viewEditor.runSqlPreview" }),
    ).toBeEnabled();
    await addSqlSourceTable("public.customers");
    const insertSource = await screen.findByRole("button", {
      name: "dataCatalog.viewEditor.insertSqlSource customers",
    });
    expect(editor.value).toBe(sql);
    expect(screen.getByRole("button", { name: "UNION ALL customers" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "LEFT JOIN customers" })).toBeEnabled();
    expect(insertSource).toBeEnabled();
    fireEvent.input(editor, { target: { value: sql + " JOIN " } });
    editor.setSelectionRange(editor.value.length, editor.value.length);
    fireEvent.click(insertSource);
    expect(editor.value).toBe(sql + " JOIN {{source-2}}");
    const invalidSql = "SELECT COUNT(*) FROM {{source-2}}";
    const newSql = "SELECT id AS region FROM {{source-2}}";
    fireEvent.input(editor, { target: { value: invalidSql } });
    previewSqlMock.mockRejectedValueOnce(new Error("Preview requires scalar expressions"));
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.runSqlPreview" }));
    expect(await screen.findByText("Preview requires scalar expressions")).toBeTruthy();
    expect(previewSqlMock).toHaveBeenCalledWith(
      expect.objectContaining({ queryFormat: "sql", query: invalidSql }),
      "view",
    );
    fireEvent.click(screen.getByText("dataCatalog.viewEditor.save"));
    expect(updateQueryViewMock).not.toHaveBeenCalled();
    fireEvent.input(editor, { target: { value: newSql } });
    const confirmedPreview = {
      schema: [{ name: "region", type: "integer", filterable: true }],
      rows: [],
    };
    previewSqlMock.mockResolvedValue(confirmedPreview);
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.runSqlPreview" }));
    const fieldName = await screen.findByRole("textbox", {
      name: "dataCatalog.resource.fieldDisplayName region",
    });
    expect(fieldName).toHaveValue("Saved region");
    expect(
      screen.getByRole("switch", { name: "dataCatalog.resource.fieldFilterable region" }),
    ).not.toBeChecked();
    fireEvent.change(fieldName, { target: { value: "Edited region" } });
    updateQueryViewMock.mockRejectedValueOnce({
      response: { status: 409, data: { error_code: "VegaBackend.LogicalView.SchemaMismatch" } },
    });
    fireEvent.click(screen.getByText("dataCatalog.viewEditor.save"));
    expect(await screen.findByText("dataCatalog.viewEditor.sqlSchemaChanged")).toBeTruthy();
    expect(editor).toHaveProperty("value", newSql);
    expect(updateQueryViewMock.mock.calls[0][1]).toMatchObject({
      expectedUpdateTime: 45,
      schema: [
        { name: "region", type: "integer", displayName: "Edited region", filterable: false },
      ],
    });
    fireEvent.click(screen.getByText("dataCatalog.viewEditor.save"));
    expect(updateQueryViewMock).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.runSqlPreview" }));
    expect(
      await screen.findByRole("textbox", { name: "dataCatalog.resource.fieldDisplayName region" }),
    ).toHaveValue("Edited region");
  });

  it("labels the directory ID when a query view editor cannot read the catalog name", async () => {
    const view: CatalogResource = {
      ...source,
      id: "view-1",
      category: "logical_view",
      logicalType: "query",
      operations: ["modify"],
      logicalViewDefinition: { queryFormat: "sql", query: "SELECT id FROM {{source-1}}" },
    };
    getResourceMock.mockResolvedValue(view);
    getCatalogMock.mockRejectedValue({ isAxiosError: true, response: { status: 403 } });
    previewSqlMock.mockResolvedValue({ schema: source.schema, rows: [] });
    renderEditor({ resourceId: view.id });

    const saveTarget = await screen.findByText("dataCatalog.viewEditor.saveCatalogId");
    expect(within(saveTarget.parentElement!).getByText(view.catalogId)).toBeVisible();
    expect(screen.queryByText("dataCatalog.viewEditor.sqlSourceCatalogId")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.runSqlPreview" }));
    expect(previewSqlMock).toHaveBeenCalledWith(
      expect.objectContaining({ catalogId: view.catalogId }),
      view.id,
    );
  });

  it("blocks the SQL editor when a catalog manager lacks modify on the saved view", async () => {
    const view = {
      ...source,
      category: "logical_view",
      logicalType: "query",
      logicalViewDefinition: { queryFormat: "sql", query: "SELECT id FROM {{source-1}}" },
    };
    getResourceMock.mockImplementation((id) => Promise.resolve(id === "view" ? view : source));
    renderEditor({ resourceId: "view" });
    expect(await screen.findByText("dataCatalog.viewEditor.noAccess")).toBeTruthy();
    expect(screen.queryByText("dataCatalog.viewEditor.runSqlPreview")).toBeNull();
    expect(screen.queryByText("dataCatalog.viewEditor.save")).toBeNull();
  });

  it("locks the SQL draft during a save and restores it when saving fails", async () => {
    const query = "SELECT id FROM {{source-1}}";
    const view: CatalogResource = {
      ...source,
      id: "view-1",
      category: "logical_view",
      logicalType: "query",
      operations: ["modify"],
      logicalViewDefinition: { queryFormat: "sql", query },
      sourceResources: [{ id: source.id, name: source.name }],
    };
    getResourceMock.mockImplementation((id: string) =>
      Promise.resolve(id === view.id ? view : source),
    );
    previewSqlMock.mockResolvedValue({ schema: source.schema, rows: [] });
    let rejectSave!: (reason: Error) => void;
    updateQueryViewMock.mockReturnValueOnce(
      new Promise((_, reject) => {
        rejectSave = reject;
      }),
    );
    renderEditor({ resourceId: view.id });
    const editor = await screen.findByRole("textbox", { name: "dataCatalog.viewEditor.sqlMode" });
    const preview = screen.getByRole("button", { name: "dataCatalog.viewEditor.runSqlPreview" });
    fireEvent.click(preview);
    const description = await screen.findByRole("textbox", {
      name: "dataCatalog.resource.fieldDescription id",
    });
    fireEvent.change(description, { target: { value: "Submitted description" } });
    const save = screen.getByRole("button", { name: "dataCatalog.viewEditor.save" });
    fireEvent.click(save);
    await waitFor(() => expect(updateQueryViewMock).toHaveBeenCalledTimes(1));
    expect(save).toBeDisabled();
    expect(description).toBeDisabled();
    expect(editor.closest("[inert]")).toBeInTheDocument();
    expect(updateQueryViewMock).toHaveBeenCalledWith(
      view.id,
      expect.objectContaining({
        query,
        schema: [expect.objectContaining({ description: "Submitted description" })],
      }),
    );

    rejectSave(new Error("Save failed"));
    expect(await screen.findByText("Save failed")).toBeVisible();
    expect(save).toBeEnabled();
    expect(editor.closest("[inert]")).toBeNull();
    expect(editor).toHaveValue(query);
    expect(description).toBeEnabled();
    expect(description).toHaveValue("Submitted description");
  });

  it.each(["after unmounting", "while a lazy route is loading"] as const)(
    "ignores a save completion %s",
    async (navigationStage) => {
      const view: CatalogResource = {
        ...source,
        id: "view-1",
        category: "logical_view",
        logicalType: "query",
        operations: ["modify"],
        logicalViewDefinition: { queryFormat: "sql", query: "SELECT id FROM {{source-1}}" },
      };
      getResourceMock.mockResolvedValue(view);
      previewSqlMock.mockResolvedValue({ schema: source.schema, rows: [] });
      let completeSave!: (result: { id: string }) => void;
      const pendingSave = new Promise<{ id: string }>((resolve) => {
        completeSave = resolve;
      });
      updateQueryViewMock.mockReturnValueOnce(pendingSave);
      render(
        <MemoryRouter initialEntries={["/edit"]}>
          <Link to="/home">Home</Link>
          <Routes>
            <Route path="/edit" element={<ViewEditorScene resourceId={view.id} />} />
            <Route path="/home" element={<h1>Home page</h1>} />
            <Route path="/data-catalog/resource/:id" element={<h1>Resource details</h1>} />
          </Routes>
        </MemoryRouter>,
      );
      fireEvent.click(
        await screen.findByRole("button", { name: "dataCatalog.viewEditor.runSqlPreview" }),
      );
      await screen.findByRole("textbox", { name: "dataCatalog.resource.fieldDescription id" });
      fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.save" }));
      await waitFor(() => expect(updateQueryViewMock).toHaveBeenCalledTimes(1));
      const originalUrl = window.location.href;
      const lazyNavigation = navigationStage === "while a lazy route is loading";
      try {
        if (lazyNavigation) {
          // The browser URL has changed, but the editor has not unmounted yet.
          window.history.replaceState(window.history.state, "", "/home");
        } else {
          fireEvent.click(screen.getByRole("link", { name: "Home" }));
          await screen.findByRole("heading", { name: "Home page" });
        }
        await act(async () => {
          completeSave({ id: view.id });
          await pendingSave;
        });
        expect(screen.queryByRole("heading", { name: "Resource details" })).not.toBeInTheDocument();
      } finally {
        if (lazyNavigation) window.history.replaceState(window.history.state, "", originalUrl);
      }
    },
  );

  it("shows the view wizard and searchable source and field identities", async () => {
    renderEditor({ catalogId: "cat-1" });
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "dataCatalog.viewEditor.titleCreate",
      }),
    ).toBeTruthy();
    expect(screen.getByText("dataCatalog.viewEditor.subtitleCreate")).toBeTruthy();
    expect(screen.getByText("Orders").closest("header")).toBeNull();
    expect(
      screen
        .getByRole("heading", { name: "dataCatalog.viewEditor.typeTitle" })
        .parentElement?.parentElement?.contains(screen.getByText("Orders")),
    ).toBe(true);
    expect(
      screen.getByRole("heading", { name: "dataCatalog.viewEditor.typeTitle" }).closest("form")
        ?.parentElement?.className,
    ).toContain("typePanel");
    expect(screen.queryByLabelText("dataCatalog.viewEditor.name")).toBeNull();
    const next = screen.getByRole("button", { name: "common.next" });
    expect(next).toBeDisabled();
    expect(
      screen.getByRole("button", { name: /dataCatalog.viewEditor.compositeType/ }),
    ).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: /dataCatalog.viewEditor.derivedType/ }));
    expect(next).not.toBeDisabled();
    fireEvent.click(next);
    const configHeading = screen.getByRole("heading", {
      name: "dataCatalog.viewEditor.configTitle",
    });
    expect(configHeading.parentElement?.parentElement?.contains(screen.getByText("Orders"))).toBe(
      true,
    );
    expect(configHeading.closest("form")?.parentElement?.className).toContain("configPanel");
    expect(configHeading.closest("form")?.firstElementChild?.className).toContain("configWrapper");
    expect(
      Array.from(configHeading.closest("form")?.querySelectorAll("section > h2") ?? []).map(
        (heading) => heading.textContent,
      ),
    ).toEqual([
      "dataCatalog.viewEditor.basic",
      "dataCatalog.viewEditor.source",
      "dataCatalog.viewEditor.fields",
      "dataCatalog.viewEditor.fixedFilter",
    ]);
    for (const title of [
      "dataCatalog.viewEditor.source",
      "dataCatalog.viewEditor.fields",
      "dataCatalog.viewEditor.fixedFilter",
    ]) {
      expect(screen.getByRole("heading", { name: title }).closest("section")?.className).toContain(
        "configGroup",
      );
    }
    expect(screen.getByLabelText("dataCatalog.viewEditor.name")).toBeRequired();
    const sourcePicker = screen.getByRole("combobox", {
      name: "dataCatalog.viewEditor.sourceSearch",
    });
    fireEvent.mouseDown(sourcePicker);
    fireEvent.change(sourcePicker, { target: { value: "ord" } });
    await waitFor(() =>
      expect(listResourcesMock).toHaveBeenCalledWith(expect.objectContaining({ keyword: "ord" })),
    );
    const sourceIdentifier = await screen.findByText("public.orders");
    const sourceIdentity = sourceIdentifier.parentElement as HTMLElement;
    expect(sourceIdentity.querySelector("strong")?.textContent).toBe("orders");
    expect(sourceIdentity.querySelector("small")?.textContent).toBe("public.orders");
    fireEvent.click(sourceIdentifier);
    const selectedSource = document.querySelector(".ant-select-selection-item") as HTMLElement;
    expect(within(selectedSource).getByText("orders")).toBeTruthy();
    expect(within(selectedSource).getByText("public.orders")).toBeTruthy();
    expect(within(selectedSource).getByText("dataCatalog.categories.table")).toBeTruthy();
    await screen.findByLabelText("dataCatalog.viewEditor.outputName 1");
    expect(within(selectedSource).getByText("public.orders")).toBeTruthy();
    expect(within(selectedSource).queryByText("legacy_orders")).toBeNull();
    const outputFieldsTable = screen
      .getByRole("columnheader", { name: "dataCatalog.viewEditor.sourceField" })
      .closest("table") as HTMLElement;
    const sourceCell = outputFieldsTable.querySelector("tbody tr td") as HTMLElement;
    expect(within(sourceCell).getByText("int")).toBeTruthy();
    const sourceNames = within(sourceCell).getByText("Order ID").parentElement;
    expect(sourceNames?.className).toContain("namesInline");
    expect(sourceNames?.querySelector("small")?.textContent).toBe("id");
    expect(screen.queryByText("dataCatalog.viewEditor.features")).toBeNull();
    expect(screen.queryByLabelText("dataCatalog.viewEditor.features 1")).toBeNull();
    const fieldPicker = screen.getByRole("combobox", {
      name: "dataCatalog.viewEditor.sourceField",
    });
    expect(fieldPicker).toBeDisabled();
    fireEvent.click(
      within(outputFieldsTable).getByRole("button", { name: "dataCatalog.viewEditor.removeField" }),
    );
    fireEvent.mouseDown(fieldPicker);
    fireEvent.change(fieldPicker, { target: { value: "Order ID" } });
    const fieldDropdown = document.querySelector(
      ".ant-select-dropdown:not(.ant-select-dropdown-hidden)",
    ) as HTMLElement;
    expect(within(fieldDropdown).getByText("int")).toBeTruthy();
    const optionNames = within(fieldDropdown).getByText("Order ID").parentElement;
    expect(optionNames?.className).toContain("namesInline");
    expect(optionNames?.querySelector("small")?.textContent).toBe("id");
    fireEvent.click(within(fieldDropdown).getByText("Order ID"));
    expect(
      within(fieldPicker.closest(".ant-select") as HTMLElement).getByText("Order ID"),
    ).toBeTruthy();
  }, 20_000);

  it("stops at five view tags and reports an attempted sixth tag", async () => {
    renderEditor({ catalogId: "cat-1" });
    await screen.findByRole("heading", { name: "dataCatalog.viewEditor.typeTitle" });
    fireEvent.click(screen.getByRole("button", { name: /dataCatalog.viewEditor.derivedType/ }));
    fireEvent.click(screen.getByRole("button", { name: "common.next" }));

    const tagsField = screen.getByText("dataCatalog.viewEditor.tagsHint").closest("label");
    const input = tagsField?.querySelector(".ant-select input");
    expect(input).not.toBeNull();
    if (!input) return;

    for (const tag of ["one", "two", "three", "four", "five", "six"]) {
      fireEvent.change(input, { target: { value: tag } });
      fireEvent.keyDown(input, { code: "Enter", key: "Enter", keyCode: 13, which: 13 });
    }

    expect(tagsField?.querySelectorAll(".ant-select-selection-item")).toHaveLength(5);
    expect(screen.getByRole("alert").textContent).toBe("dataCatalog.viewEditor.tagErrors.count");
    fireEvent.click(tagsField?.querySelector(".ant-select-selection-item-remove") as HTMLElement);
    for (const [tag, error] of [
      ["bad/tag", "characters"],
      ["😀".repeat(41), "length"],
      ["   ", "empty"],
    ]) {
      fireEvent.change(input, { target: { value: tag } });
      fireEvent.keyDown(input, { code: "Enter", key: "Enter", keyCode: 13, which: 13 });
      expect(tagsField?.querySelectorAll(".ant-select-selection-item")).toHaveLength(4);
      expect(screen.getByRole("alert").textContent).toBe(
        `dataCatalog.viewEditor.tagErrors.${error}`,
      );
    }
    fireEvent.change(input, { target: { value: `  ${"😀".repeat(40)}  ` } });
    fireEvent.keyDown(input, { code: "Enter", key: "Enter", keyCode: 13, which: 13 });
    expect(tagsField?.querySelectorAll(".ant-select-selection-item")).toHaveLength(5);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("creates a view with an editable display name and source fields", async () => {
    renderEditor({ catalogId: "cat-1" });
    await screen.findByRole("heading", { name: "dataCatalog.viewEditor.typeTitle" });
    fireEvent.click(screen.getByRole("button", { name: /dataCatalog.viewEditor.derivedType/ }));
    fireEvent.click(screen.getByRole("button", { name: "common.next" }));
    fireEvent.mouseDown(
      screen.getByRole("combobox", { name: "dataCatalog.viewEditor.sourceSearch" }),
    );
    fireEvent.click(await screen.findByText("public.orders"));
    await screen.findByLabelText("dataCatalog.viewEditor.outputName 1");

    fireEvent.change(screen.getByLabelText("dataCatalog.viewEditor.name"), {
      target: { value: "orders_view" },
    });
    const status = screen.getByRole("switch", { name: "common.status" });
    expect(status).toBeChecked();
    expect(status).toBeDisabled();
    fireEvent.click(
      screen.getByRole("switch", { name: "dataCatalog.resource.fieldFilterableLabel" }),
    );
    fireEvent.change(screen.getByLabelText("dataCatalog.viewEditor.displayName 1"), {
      target: { value: "Order Number" },
    });
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.create" }));

    await waitFor(() =>
      expect(createViewMock).toHaveBeenCalledWith(
        expect.objectContaining({
          catalogId: "cat-1",
          name: "orders_view",
          enabled: true,
          sourceResourceId: "source-1",
          schema: [
            expect.objectContaining({
              name: "id",
              originalName: "id",
              displayName: "Order Number",
              filterable: false,
            }),
          ],
        }),
      ),
    );
    const createPayload = createViewMock.mock.calls[0]?.[0] as {
      schema: Array<Record<string, unknown>>;
    };
    expect(createPayload.schema[0]).not.toHaveProperty("features");
  }, 20_000);

  it("adds supported source fields in order and offers only supported unbound fields", async () => {
    const sourceSchema = (names: string[]) =>
      names.map((name) => ({
        ...source.schema[0],
        name,
        originalName: `physical_${name}`,
        displayName: name,
      }));
    const embedding = {
      name: "embedding",
      type: "other",
      originalType: "vector(3)",
      filterable: false,
    };
    const orders = {
      ...source,
      schema: [
        ...sourceSchema(["id"]),
        embedding,
        ...sourceSchema(["order_no", "amount", "currency"]),
      ],
    };
    const archiveFields = ["id", "order_no", "amount", "currency", "archived_at"];
    const archive = {
      ...source,
      id: "archive",
      name: "archive",
      sourceIdentifier: "public.archive",
      schema: [...sourceSchema(archiveFields), embedding],
    };
    const vectors = {
      ...source,
      id: "vectors",
      name: "vectors",
      sourceIdentifier: "public.vectors",
      schema: [embedding],
    };
    const sources = [orders, archive, vectors];
    getResourceMock.mockImplementation((id: string) =>
      Promise.resolve(sources.find((candidate) => candidate.id === id) ?? null),
    );
    listResourcesMock.mockImplementation(({ category }: { category: string }) =>
      Promise.resolve({
        items: category === "table" ? sources : [],
        total: category === "table" ? sources.length : 0,
      }),
    );
    renderEditor({ catalogId: "cat-1" });
    fireEvent.click(
      await screen.findByRole("button", { name: /dataCatalog.viewEditor.derivedType/ }),
    );
    fireEvent.click(screen.getByRole("button", { name: "common.next" }));
    const sourcePicker = screen.getByRole("combobox", {
      name: "dataCatalog.viewEditor.sourceSearch",
    });
    fireEvent.mouseDown(sourcePicker);
    fireEvent.click(await screen.findByText("public.orders"));
    const firstOutput = await screen.findByLabelText("dataCatalog.viewEditor.outputName 1");
    const outputNames = () =>
      screen
        .getAllByRole<HTMLInputElement>("textbox", { name: /dataCatalog.viewEditor.outputName/ })
        .map(({ value }) => value);
    expect(outputNames()).toEqual(["id", "order_no", "amount", "currency"]);
    const fieldPicker = screen.getByRole("combobox", {
      name: "dataCatalog.viewEditor.sourceField",
    });
    expect(fieldPicker).toBeDisabled();

    fireEvent.change(firstOutput, { target: { value: "order_id" } });
    const lastRow = screen.getByLabelText("dataCatalog.viewEditor.outputName 4").closest("tr")!;
    fireEvent.click(
      within(lastRow).getByRole("button", { name: "dataCatalog.viewEditor.removeField" }),
    );
    expect(fieldPicker).toBeEnabled();
    fireEvent.mouseDown(fieldPicker);
    const dropdown = document.querySelector<HTMLElement>(
      ".ant-select-dropdown:not(.ant-select-dropdown-hidden)",
    )!;
    expect(within(dropdown).queryByText("physical_id")).not.toBeInTheDocument();
    expect(within(dropdown).queryByText("embedding")).not.toBeInTheDocument();
    fireEvent.click(await within(dropdown).findByText("currency", { selector: "span" }));
    const addField = screen.getByRole("button", { name: "dataCatalog.viewEditor.addField" });
    fireEvent.click(addField);
    expect(outputNames()).toEqual(["order_id", "order_no", "amount", "currency"]);
    expect(addField).toBeDisabled();

    fireEvent.mouseDown(sourcePicker);
    fireEvent.click(await screen.findByText("public.archive"));
    await waitFor(() => expect(outputNames()).toEqual(archiveFields));

    fireEvent.mouseDown(sourcePicker);
    fireEvent.click(await screen.findByText("public.vectors"));
    expect(
      await screen.findByText("dataCatalog.viewEditor.noSelectableSourceFields"),
    ).toBeVisible();
    expect(outputNames()).toEqual(archiveFields);
  });

  it("retains previously saved mappings of the same source field when editing", async () => {
    const schema = [
      { ...source.schema[0], originalName: undefined, displayName: "Primary ID" },
      { ...source.schema[0], name: "secondary_id", displayName: "Secondary ID" },
    ];
    const view = {
      ...source,
      id: "view-1",
      category: "logical_view",
      logicalType: "derived",
      name: "orders_view",
      expectedUpdateTime: 42,
      schema,
      logicalViewDefinition: { sourceResourceId: source.id },
    };
    getResourceMock.mockImplementation((id: string) =>
      Promise.resolve(id === view.id ? view : source),
    );
    renderEditor({ resourceId: view.id });
    expect(await screen.findByLabelText("dataCatalog.viewEditor.outputName 2")).toHaveValue(
      "secondary_id",
    );
    expect(
      screen.getByRole("combobox", { name: "dataCatalog.viewEditor.sourceField" }),
    ).toBeDisabled();
    fireEvent.change(screen.getByLabelText("dataCatalog.viewEditor.outputName 1"), {
      target: { value: "primary_id" },
    });
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.save" }));
    await waitFor(() =>
      expect(updateViewMock).toHaveBeenCalledWith(
        view.id,
        expect.objectContaining({
          schema: [
            expect.objectContaining({ name: "primary_id", originalName: "id" }),
            expect.objectContaining({ name: "secondary_id", originalName: "id" }),
          ],
        }),
      ),
    );
  });

  it("warns when saving new output names invalidates a readable view index", async () => {
    const view: CatalogResource = {
      ...source,
      id: "view-1",
      category: "logical_view",
      logicalType: "derived",
      localIndexStatus: "readonly",
      expectedUpdateTime: 42,
      logicalViewDefinition: { sourceResourceId: source.id },
    };
    getResourceMock.mockImplementation((id: string) =>
      Promise.resolve(id === view.id ? view : source),
    );
    renderEditor({ resourceId: view.id });
    const name = await screen.findByLabelText("dataCatalog.viewEditor.outputName 1");
    fireEvent.change(name, { target: { value: "order_id" } });
    expect(showMessageWarningMock).not.toHaveBeenCalled();
    const updated: CatalogResource = { ...view, localIndexStatus: "stale" };
    updateViewMock.mockImplementationOnce(() => {
      getResourceMock.mockImplementation((id: string) =>
        Promise.resolve(id === view.id ? updated : source),
      );
      return Promise.resolve({ id: view.id });
    });
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.save" }));
    await waitFor(() =>
      expect(showMessageWarningMock).toHaveBeenCalledExactlyOnceWith(
        "dataCatalog.resource.localIndexStaleHint",
      ),
    );
  });

  it.each([false, true])(
    "guards unsupported view field filtering and permits repairing enabled=%s history",
    async (filterable) => {
      const schema = [{ ...source.schema[0], type: "binary", filterable }];
      const view = {
        ...source,
        id: "view-1",
        category: "logical_view",
        logicalType: "derived",
        name: "orders_view",
        expectedUpdateTime: 42,
        schema,
        logicalViewDefinition: { sourceResourceId: "source-1" },
      } as CatalogResource;
      getResourceMock.mockImplementation((id: string) =>
        Promise.resolve(id === "view-1" ? view : { ...source, schema }),
      );
      renderEditor({ resourceId: "view-1" });
      await screen.findByDisplayValue("orders_view");
      const toggle = screen.getByRole("switch", {
        name: "dataCatalog.resource.fieldFilterableLabel",
      });
      if (filterable) {
        expect(toggle).not.toBeDisabled();
        fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.save" }));
        expect(
          await screen.findByText("dataCatalog.resource.unsupportedFilterableField"),
        ).toBeTruthy();
        expect(updateViewMock).not.toHaveBeenCalled();
        fireEvent.click(toggle);
      }
      expect(toggle).toBeDisabled();
      fireEvent.mouseEnter(toggle.parentElement!);
      expect(await screen.findByRole("tooltip")).toHaveTextContent(
        "dataCatalog.resource.filterableTypeUnsupported",
      );
      fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.save" }));
      await waitFor(() => expect(updateViewMock).toHaveBeenCalledOnce());
      expect(updateViewMock.mock.calls[0]?.[1]).toMatchObject({ schema: [{ filterable: false }] });
    },
  );

  it("returns to type selection without losing the draft", async () => {
    renderEditor({ catalogId: "cat-1" });
    await screen.findByText("dataCatalog.viewEditor.typeTitle");
    fireEvent.click(screen.getByRole("button", { name: /dataCatalog.viewEditor.derivedType/ }));
    fireEvent.click(screen.getByRole("button", { name: "common.next" }));
    fireEvent.change(screen.getByLabelText("dataCatalog.viewEditor.name"), {
      target: { value: "draft_view" },
    });
    fireEvent.click(screen.getByRole("button", { name: "common.previous" }));
    expect(screen.queryByLabelText("dataCatalog.viewEditor.name")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "common.next" }));
    expect(screen.getByLabelText("dataCatalog.viewEditor.name")).toHaveValue("draft_view");
  });

  it("loads more view sources inside the dropdown", async () => {
    listResourcesMock.mockImplementation(({ category }: { category: string }) =>
      Promise.resolve({
        items:
          category === "table"
            ? [{ ...source, schema: [], sourceMetadata: { originalName: "orders" } }]
            : [],
        total: category === "table" ? 31 : 0,
      }),
    );
    renderEditor({ catalogId: "cat-1" });
    await screen.findByText("dataCatalog.viewEditor.typeTitle");
    fireEvent.click(screen.getByRole("button", { name: /dataCatalog.viewEditor.derivedType/ }));
    fireEvent.click(screen.getByRole("button", { name: "common.next" }));
    const sourcePicker = screen.getByRole("combobox", {
      name: "dataCatalog.viewEditor.sourceSearch",
    });
    fireEvent.mouseDown(sourcePicker);
    const sourceName = await screen.findByText("orders");
    expect(sourceName.tagName).toBe("STRONG");
    expect(await screen.findByText("public.orders")).toBeTruthy();
    fireEvent.change(sourcePicker, { target: { value: "public." } });
    await waitFor(() =>
      expect(listResourcesMock).toHaveBeenCalledWith(
        expect.objectContaining({ keyword: "public." }),
      ),
    );
    expect(await screen.findByText("public.orders")).toBeTruthy();
    fireEvent.click(
      await screen.findByRole("button", { name: "dataCatalog.viewEditor.sourceMore" }),
    );
    await waitFor(() =>
      expect(listResourcesMock).toHaveBeenCalledWith(expect.objectContaining({ offset: 30 })),
    );
  }, 20_000);

  it("only offers sources from the current Catalog", async () => {
    listResourcesMock.mockImplementation(({ category }: { category: string }) =>
      Promise.resolve({
        items:
          category === "table"
            ? [
                { ...source, schema: [] },
                {
                  ...source,
                  id: "source-other",
                  catalogId: "cat-other",
                  name: "other_orders",
                  schema: [],
                },
              ]
            : [],
        total: category === "table" ? 2 : 0,
      }),
    );
    renderEditor({ catalogId: "cat-1" });
    await screen.findByText("dataCatalog.viewEditor.typeTitle");
    fireEvent.click(screen.getByRole("button", { name: /dataCatalog.viewEditor.derivedType/ }));
    fireEvent.click(screen.getByRole("button", { name: "common.next" }));

    await waitFor(() =>
      expect(listResourcesMock).toHaveBeenCalledWith(
        expect.objectContaining({ catalogId: "cat-1", category: "table" }),
      ),
    );
    fireEvent.mouseDown(
      screen.getByRole("combobox", { name: "dataCatalog.viewEditor.sourceSearch" }),
    );
    expect(await screen.findByText("public.orders")).toBeTruthy();
    expect(screen.queryByText("other_orders")).toBeNull();
  });

  it("dims unusable derived sources and keeps them unselectable", async () => {
    const unavailable = [
      { ...source, id: "no-access", name: "restricted_orders", operations: ["view_detail"] },
      { ...source, id: "missing", name: "archived_orders", lastDiscoverStatus: "missing" },
    ];
    listResourcesMock.mockImplementation(({ category }: { category: string }) =>
      Promise.resolve({
        items: category === "table" ? [source, ...unavailable] : [],
        total: category === "table" ? 3 : 0,
      }),
    );
    renderEditor({ catalogId: "cat-1" });
    fireEvent.click(
      await screen.findByRole("button", { name: /dataCatalog.viewEditor.derivedType/ }),
    );
    fireEvent.click(screen.getByRole("button", { name: "common.next" }));
    fireEvent.mouseDown(
      screen.getByRole("combobox", { name: "dataCatalog.viewEditor.sourceSearch" }),
    );

    for (const candidate of unavailable) {
      const name = await screen.findByText(candidate.name, { selector: "strong" });
      const option = name.closest<HTMLElement>(`.${styles.sourceOption}`)!;
      expect(option).toHaveClass(styles.sourceOptionDisabled);
      expect(within(option).getByText("dataCatalog.viewEditor.sourceBlocked")).toBeVisible();
      fireEvent.click(name);
      expect(getResourceMock).not.toHaveBeenCalledWith(candidate.id);
    }

    const validName = screen.getByText(source.name, { selector: "strong" });
    expect(validName.closest(`.${styles.sourceOption}`)).not.toHaveClass(
      styles.sourceOptionDisabled,
    );
    fireEvent.click(validName);
    await waitFor(() => expect(getResourceMock).toHaveBeenCalledWith(source.id));
  });

  it("keeps the latest source when detail requests finish out of order", async () => {
    let finishFirst!: (value: CatalogResource) => void;
    let finishSecond!: (value: CatalogResource) => void;
    const first = new Promise<CatalogResource>((resolve) => {
      finishFirst = resolve;
    });
    const second = new Promise<CatalogResource>((resolve) => {
      finishSecond = resolve;
    });
    const alpha = { ...source, id: "source-a", name: "Alpha", sourceIdentifier: "public.alpha" };
    const beta = { ...source, id: "source-b", name: "Beta", sourceIdentifier: "public.beta" };
    listResourcesMock.mockImplementation(({ category }: { category: string }) =>
      Promise.resolve({
        items: category === "table" ? [alpha, beta] : [],
        total: category === "table" ? 2 : 0,
      }),
    );
    getResourceMock.mockImplementation((id: string) =>
      id === "source-a" ? first : id === "source-b" ? second : Promise.resolve(null),
    );
    renderEditor({ catalogId: "cat-1" });
    await screen.findByText("dataCatalog.viewEditor.typeTitle");
    fireEvent.click(screen.getByRole("button", { name: /dataCatalog.viewEditor.derivedType/ }));
    fireEvent.click(screen.getByRole("button", { name: "common.next" }));
    const picker = screen.getByRole("combobox", { name: "dataCatalog.viewEditor.sourceSearch" });
    fireEvent.mouseDown(picker);
    fireEvent.click(await screen.findByText("public.alpha"));
    fireEvent.mouseDown(picker);
    fireEvent.click(await screen.findByText("public.beta"));
    finishSecond(beta);
    await waitFor(() =>
      expect(document.querySelector(".ant-select-selection-item")?.textContent).toContain("Beta"),
    );
    finishFirst(alpha);
    await act(async () => {});
    expect(document.querySelector(".ant-select-selection-item")?.textContent).toContain("Beta");
  });

  it("rejects duplicate display names before creating a view", async () => {
    await openDerivedEditorWithTwoFields();
    fireEvent.change(screen.getByLabelText("dataCatalog.viewEditor.displayName 2"), {
      target: { value: " Order ID " },
    });

    expect(screen.getByLabelText("dataCatalog.viewEditor.displayName 1")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(screen.getByLabelText("dataCatalog.viewEditor.displayName 2")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(screen.getAllByText("dataCatalog.viewEditor.duplicateDisplayName")).toHaveLength(2);

    fireEvent.click(screen.getByText("dataCatalog.viewEditor.create"));
    expect(await screen.findByText("dataCatalog.viewEditor.invalidFields")).toBeTruthy();
    expect(createViewMock).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("dataCatalog.viewEditor.displayName 2"), {
      target: { value: "Order Number" },
    });
    expect(screen.getByLabelText("dataCatalog.viewEditor.displayName 1")).not.toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(screen.getByLabelText("dataCatalog.viewEditor.displayName 2")).not.toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(screen.queryByText("dataCatalog.viewEditor.duplicateDisplayName")).toBeNull();

    fireEvent.click(screen.getByText("dataCatalog.viewEditor.create"));
    await waitFor(() => expect(createViewMock).toHaveBeenCalledOnce());
  });

  it("rejects duplicate output names before creating a view", async () => {
    await openDerivedEditorWithTwoFields();

    fireEvent.change(screen.getByLabelText("dataCatalog.viewEditor.outputName 2"), {
      target: { value: " id " },
    });
    expect(screen.getByLabelText("dataCatalog.viewEditor.outputName 1")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(screen.getByLabelText("dataCatalog.viewEditor.outputName 2")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(screen.getAllByText("dataCatalog.viewEditor.duplicateOutputName")).toHaveLength(2);
    fireEvent.click(screen.getByText("dataCatalog.viewEditor.create"));
    expect(await screen.findByText("dataCatalog.viewEditor.invalidFields")).toBeTruthy();
    expect(createViewMock).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("dataCatalog.viewEditor.outputName 2"), {
      target: { value: "order_no" },
    });
    expect(screen.getByLabelText("dataCatalog.viewEditor.outputName 1")).not.toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(screen.getByLabelText("dataCatalog.viewEditor.outputName 2")).not.toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(screen.queryByText("dataCatalog.viewEditor.duplicateOutputName")).toBeNull();

    fireEvent.click(screen.getByText("dataCatalog.viewEditor.create"));
    await waitFor(() => expect(createViewMock).toHaveBeenCalledOnce());
  });

  it("limits output names by Unicode characters rather than UTF-16 units", async () => {
    renderEditor({ catalogId: "cat-1" });
    await screen.findByText("dataCatalog.viewEditor.typeTitle");
    fireEvent.click(screen.getByRole("button", { name: /dataCatalog.viewEditor.derivedType/ }));
    fireEvent.click(screen.getByRole("button", { name: "common.next" }));
    fireEvent.change(screen.getByLabelText("dataCatalog.viewEditor.name"), {
      target: { value: "orders_view" },
    });
    fireEvent.mouseDown(
      screen.getByRole("combobox", { name: "dataCatalog.viewEditor.sourceSearch" }),
    );
    fireEvent.click(await screen.findByText("public.orders"));
    const outputName = await screen.findByLabelText("dataCatalog.viewEditor.outputName 1");
    fireEvent.change(outputName, { target: { value: "a".repeat(256) } });
    expect(outputName).toHaveValue("a".repeat(255));
    fireEvent.change(outputName, { target: { value: "😀".repeat(255) } });
    expect(outputName).toHaveValue("😀".repeat(255));
    fireEvent.change(outputName, { target: { value: "😀".repeat(256) } });
    expect(outputName).toHaveValue("😀".repeat(255));
    const displayName = screen.getByLabelText("dataCatalog.viewEditor.displayName 1");
    fireEvent.change(displayName, { target: { value: "😀".repeat(255) } });
    expect(displayName).toHaveValue("😀".repeat(255));
    fireEvent.change(displayName, { target: { value: "😀".repeat(256) } });
    expect(displayName).toHaveValue("😀".repeat(255));
    const viewName = screen.getByLabelText("dataCatalog.viewEditor.name");
    fireEvent.change(viewName, { target: { value: "😀".repeat(255) } });
    expect(viewName).toHaveValue("😀".repeat(255));
    fireEvent.change(viewName, { target: { value: "😀".repeat(256) } });
    expect(viewName).toHaveValue("😀".repeat(255));
    const description = screen.getByLabelText("dataCatalog.viewEditor.description");
    fireEvent.change(description, { target: { value: "😀".repeat(1000) } });
    expect(description).toHaveValue("😀".repeat(1000));
    fireEvent.change(description, { target: { value: "😀".repeat(1001) } });
    expect(description).toHaveValue("😀".repeat(1000));
  });

  it.each([
    ["name", { name: "n".repeat(256) }, "nameLengthLimit"],
    ["description", { description: "d".repeat(1001) }, "descriptionLengthLimit"],
    ["tag content", { tags: ["bad/tag"] }, "tagErrors.characters"],
  ])("rejects a persisted view with invalid %s before saving", async (_, fields, errorKey) => {
    const view = {
      ...source,
      id: "view-1",
      category: "logical_view",
      logicalType: "derived",
      name: "orders_view",
      expectedUpdateTime: 42,
      logicalViewDefinition: { sourceResourceId: "source-1" },
      ...fields,
    } as CatalogResource;
    getResourceMock.mockImplementation((id: string) =>
      Promise.resolve(id === "view-1" ? view : source),
    );
    renderEditor({ resourceId: "view-1" });
    await screen.findByDisplayValue(view.name);

    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.save" }));
    expect(await screen.findByText(`dataCatalog.viewEditor.${errorKey}`)).toBeTruthy();
    expect(updateViewMock).not.toHaveBeenCalled();
  });

  it.each(["a".repeat(256), "order.id", "_score"])(
    "rejects an invalid persisted output name %j on save",
    async (outputName) => {
      const view = {
        ...source,
        id: "view-1",
        category: "logical_view",
        logicalType: "derived",
        name: "orders_view",
        expectedUpdateTime: 42,
        schema: [{ ...source.schema[0], name: outputName }],
        logicalViewDefinition: { sourceResourceId: "source-1" },
      } as CatalogResource;
      getResourceMock.mockImplementation((id: string) =>
        Promise.resolve(id === "view-1" ? view : source),
      );
      renderEditor({ resourceId: "view-1" });
      await screen.findByDisplayValue("orders_view");

      fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.save" }));
      expect(await screen.findByText("dataCatalog.resource.invalidFieldName")).toBeTruthy();
      expect(updateViewMock).not.toHaveBeenCalled();
    },
  );

  it("rejects a source moved out of the view Catalog before saving", async () => {
    const view = {
      ...source,
      id: "view-1",
      category: "logical_view",
      logicalType: "derived",
      name: "orders_view",
      expectedUpdateTime: 42,
      logicalViewDefinition: { sourceResourceId: "source-1" },
    } as CatalogResource;
    let sourceReads = 0;
    getResourceMock.mockImplementation((id: string) => {
      if (id === "view-1") return Promise.resolve(view);
      sourceReads += 1;
      return Promise.resolve(sourceReads === 1 ? source : { ...source, catalogId: "cat-other" });
    });
    renderEditor({ resourceId: "view-1" });
    await screen.findByDisplayValue("orders_view");

    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.save" }));
    expect(await screen.findByText("dataCatalog.viewEditor.invalidSource")).toBeTruthy();
    expect(updateViewMock).not.toHaveBeenCalled();
  });

  it("refreshes source fields and blocks a stale output binding before saving", async () => {
    const view = {
      ...source,
      id: "view-1",
      category: "logical_view",
      logicalType: "derived",
      name: "orders_view",
      expectedUpdateTime: 42,
      logicalViewDefinition: { sourceResourceId: "source-1" },
    } as CatalogResource;
    let sourceReads = 0;
    getResourceMock.mockImplementation((id: string) => {
      if (id === "view-1") return Promise.resolve(view);
      sourceReads += 1;
      return Promise.resolve(
        sourceReads === 1
          ? source
          : { ...source, schema: [{ ...source.schema[0], type: "string" }] },
      );
    });
    renderEditor({ resourceId: "view-1" });
    await screen.findByDisplayValue("orders_view");

    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.save" }));
    expect(await screen.findByText("dataCatalog.viewEditor.sourceSchemaChanged")).toBeTruthy();
    expect(updateViewMock).not.toHaveBeenCalled();
  });

  it("rejects a foreign derived source but permits replacement from the current catalog", async () => {
    const view = {
      ...source,
      id: "view-1",
      category: "logical_view",
      logicalType: "derived",
      name: "orders_view",
      expectedUpdateTime: 42,
      logicalViewDefinition: {
        sourceResourceId: "source-1",
        filterCondition: { operation: "unrecognized" },
      },
    } as CatalogResource;
    const replacement = {
      ...source,
      id: "replacement",
      name: "archive",
      sourceIdentifier: "public.archive",
    };
    listResourcesMock.mockImplementation(({ category }: { category: string }) =>
      Promise.resolve({
        items: category === "table" ? [replacement] : [],
        total: category === "table" ? 1 : 0,
      }),
    );
    getResourceMock.mockImplementation((id: string) =>
      Promise.resolve(
        id === view.id
          ? view
          : id === replacement.id
            ? replacement
            : { ...source, catalogId: "cat-other" },
      ),
    );
    renderEditor({ resourceId: "view-1" });
    await screen.findByDisplayValue("orders_view");

    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.save" }));
    expect(await screen.findByText("dataCatalog.viewEditor.invalidSource")).toBeTruthy();
    expect(updateViewMock).not.toHaveBeenCalled();
    const picker = screen.getByLabelText("dataCatalog.viewEditor.sourceSearch", {
      selector: "input",
    });
    expect(picker).toBeEnabled();
    fireEvent.mouseDown(picker);
    fireEvent.click(await screen.findByText("public.archive"));
    await waitFor(() =>
      expect(
        screen.queryByText("dataCatalog.viewEditor.replaceSavedSource"),
      ).not.toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.save" }));
    await waitFor(() =>
      expect(updateViewMock).toHaveBeenCalledWith(
        view.id,
        expect.objectContaining({ catalogId: view.catalogId, sourceResourceId: replacement.id }),
      ),
    );
  });

  it("blocks creation in a built-in Catalog even when it has resource_manage", async () => {
    getCatalogMock.mockResolvedValue({ ...catalog, builtin: true });
    renderEditor({ catalogId: "cat-1" });
    expect(await screen.findByText("dataCatalog.viewEditor.noAccess")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "dataCatalog.viewEditor.create" })).toBeNull();
  });

  it("loads and saves an existing editable fixed filter", async () => {
    const filter = {
      operation: "or",
      sub_conditions: [
        { field: "id", operation: "==", value: 1 },
        { field: "id", operation: "==", value: 2 },
      ],
    };
    const view = {
      ...source,
      id: "view-1",
      category: "logical_view",
      logicalType: "derived",
      enabled: false,
      name: "orders_view",
      tags: ["orders"],
      expectedUpdateTime: 42,
      schema: [{ ...source.schema[0], features: [] }],
      logicalViewDefinition: { sourceResourceId: "source-1", filterCondition: filter },
    } as CatalogResource;
    const sourceWithoutDistinctDisplayName = {
      ...source,
      schema: [{ ...source.schema[0], displayName: "id" }],
    } as CatalogResource;
    getResourceMock.mockImplementation((id: string) =>
      Promise.resolve(id === "view-1" ? view : sourceWithoutDistinctDisplayName),
    );
    renderEditor({ resourceId: "view-1" });
    await screen.findByDisplayValue("orders_view");
    await waitFor(() =>
      expect(listResourcesMock).toHaveBeenCalledWith(
        expect.objectContaining({ catalogId: "cat-1", category: "table" }),
      ),
    );

    expect(
      screen.getByRole("heading", { name: "dataCatalog.viewEditor.editConfigTitle" }),
    ).toBeTruthy();
    expect(screen.getByText("dataCatalog.viewEditor.fixedFilter")).toBeTruthy();
    expect(screen.queryByText("dataCatalog.viewEditor.features")).toBeNull();
    const status = screen.getByRole("switch", { name: "common.status" });
    expect(status).not.toBeChecked();
    expect(status).toBeDisabled();
    const selectedSource = screen
      .getByRole("combobox", { name: "dataCatalog.viewEditor.sourceSearch" })
      .closest(".ant-select") as HTMLElement;
    expect(within(selectedSource).getByText("orders")).toBeTruthy();
    expect(within(selectedSource).getByText("public.orders")).toBeTruthy();
    expect(within(selectedSource).getByText("dataCatalog.categories.table")).toBeTruthy();
    const sourceCell = screen
      .getByRole("columnheader", { name: "dataCatalog.viewEditor.sourceField" })
      .closest("table")
      ?.querySelector("tbody tr td") as HTMLElement;
    expect(within(sourceCell).getByText("int")).toBeTruthy();
    expect(within(sourceCell).getAllByText("id")).toHaveLength(2);
    expect(sourceCell.querySelector("small")?.textContent).toBe("id");
    fireEvent.change(screen.getByLabelText("dataCatalog.viewEditor.displayName 1"), {
      target: { value: "Order Number" },
    });
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.save" }));

    await waitFor(() =>
      expect(updateViewMock).toHaveBeenCalledWith(
        "view-1",
        expect.objectContaining({
          expectedUpdateTime: 42,
          enabled: false,
          filterCondition: {
            operation: "or",
            sub_conditions: [
              { field: "id", operation: "==", value_from: "const", value: 1 },
              { field: "id", operation: "==", value_from: "const", value: 2 },
            ],
          },
          schema: [expect.objectContaining({ displayName: "Order Number" })],
        }),
      ),
    );
    const updatePayload = updateViewMock.mock.calls[0]?.[1] as {
      schema: Array<Record<string, unknown>>;
    };
    expect(updatePayload.schema[0]).not.toHaveProperty("features");
  });

  it("shows specific validation instead of a source compatibility warning while editing a filter", async () => {
    const view = {
      ...source,
      id: "view-1",
      category: "logical_view",
      logicalType: "derived",
      name: "orders_view",
      logicalViewDefinition: {
        sourceResourceId: "source-1",
        filterCondition: { field: "id", operation: "==", value: 1 },
      },
    } as CatalogResource;
    getResourceMock.mockImplementation((id: string) =>
      Promise.resolve(id === "view-1" ? view : source),
    );
    renderEditor({ resourceId: "view-1" });
    const value = await screen.findByRole("textbox", { name: "dataCatalog.filter.value" });

    fireEvent.change(value, { target: { value: "" } });
    expect(screen.queryByText("dataCatalog.viewEditor.filterNeedsReview")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.save" }));
    expect(await screen.findByText("dataCatalog.filter.errors.missingValue")).toBeTruthy();

    fireEvent.change(value, { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.filter.addRule" }));
    expect(screen.queryByText("dataCatalog.viewEditor.filterNeedsReview")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.save" }));
    expect(await screen.findByText("dataCatalog.filter.errors.invalidField")).toBeTruthy();
    expect(updateViewMock).not.toHaveBeenCalled();
  });

  it("fills a missing display name from the output field name when editing", async () => {
    const view = {
      ...source,
      id: "view-1",
      category: "logical_view",
      logicalType: "derived",
      name: "orders_view",
      expectedUpdateTime: 42,
      schema: [{ ...source.schema[0], displayName: undefined, features: [] }],
      logicalViewDefinition: { sourceResourceId: "source-1" },
    } as CatalogResource;
    getResourceMock.mockImplementation((id: string) =>
      Promise.resolve(id === "view-1" ? view : source),
    );
    renderEditor({ resourceId: "view-1" });
    expect(await screen.findByLabelText("dataCatalog.viewEditor.displayName 1")).toHaveValue("id");
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.save" }));
    await waitFor(() =>
      expect(updateViewMock).toHaveBeenCalledWith(
        "view-1",
        expect.objectContaining({ schema: [expect.objectContaining({ displayName: "id" })] }),
      ),
    );
  });

  it("blocks the direct View editor route without a professional license", async () => {
    editionMock.value = "community";
    renderEditor({ catalogId: "cat-1" });
    expect(await screen.findByText("dataCatalog.viewEditor.noAccess")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /dataCatalog.viewEditor.derivedType/ })).toBeNull();
  });

  it("creates a fixed set filter using typed integer values", async () => {
    const { container } = renderEditor({ catalogId: "cat-1" });
    await screen.findByRole("heading", { name: "dataCatalog.viewEditor.typeTitle" });
    const footer = within(container.querySelector("footer") as HTMLElement);
    fireEvent.click(screen.getByRole("button", { name: /dataCatalog.viewEditor.derivedType/ }));
    fireEvent.click(footer.getByRole("button", { name: "common.next" }));
    fireEvent.mouseDown(
      screen.getByLabelText("dataCatalog.viewEditor.sourceSearch", { selector: "input" }),
    );
    fireEvent.click(await screen.findByText("public.orders"));
    await screen.findByLabelText("dataCatalog.viewEditor.outputName 1");
    fireEvent.change(screen.getByLabelText("dataCatalog.viewEditor.name"), {
      target: { value: "filtered_orders" },
    });
    const filter = within(
      screen.getByText("dataCatalog.viewEditor.fixedFilter").closest("section") as HTMLElement,
    );
    fireEvent.click(filter.getByRole("button", { name: "dataCatalog.filter.addRule" }));
    fireEvent.mouseDown(filter.getByLabelText("dataCatalog.filter.field", { selector: "input" }));
    const fieldDropdown = document.querySelector(
      ".ant-select-dropdown:not(.ant-select-dropdown-hidden)",
    ) as HTMLElement;
    fireEvent.click(within(fieldDropdown).getByText("Order ID"));
    const operator = filter.getByLabelText("dataCatalog.filter.operator", { selector: "input" });
    fireEvent.mouseDown(operator);
    fireEvent.change(operator, { target: { value: "dataCatalog.filter.operations.in" } });
    const dropdown = document.querySelector(
      ".ant-select-dropdown:not(.ant-select-dropdown-hidden)",
    ) as HTMLElement;
    fireEvent.click(within(dropdown).getByText("dataCatalog.filter.operations.in"));
    fireEvent.change(filter.getByLabelText("dataCatalog.filter.value 1"), {
      target: { value: "10" },
    });
    fireEvent.click(filter.getByRole("button", { name: "dataCatalog.filter.addValue" }));
    fireEvent.change(filter.getByLabelText("dataCatalog.filter.value 2"), {
      target: { value: "12" },
    });
    fireEvent.click(footer.getByRole("button", { name: "dataCatalog.viewEditor.create" }));
    await waitFor(() =>
      expect(createViewMock).toHaveBeenCalledWith(
        expect.objectContaining({
          filterCondition: {
            operation: "and",
            sub_conditions: [
              { field: "id", operation: "in", value_from: "const", value: [10, 12] },
            ],
          },
        }),
      ),
    );
  });

  it("edits an API-created time range on an unprojected source field without losing nested filters", async () => {
    const lower = "2026-10-19T00:00:00.123456789+08:00";
    const view = {
      ...source,
      id: "view-1",
      category: "logical_view",
      logicalType: "derived",
      name: "orders_view",
      expectedUpdateTime: 42,
      logicalViewDefinition: {
        sourceResourceId: "source-1",
        filterCondition: {
          operation: "and",
          sub_conditions: [
            { field: "at", operation: "range", value: [lower, "2026-10-22 00:00:00"] },
            {
              operation: "or",
              sub_conditions: [
                { field: "id", operation: "in", value: [1, 2] },
                { field: "id", operation: ">=", value: 10 },
              ],
            },
          ],
        },
      },
    } as CatalogResource;
    const timeSource = { ...source, schema: [...source.schema, { name: "at", type: "datetime" }] };
    getResourceMock.mockImplementation((id: string) =>
      Promise.resolve(id === "view-1" ? view : timeSource),
    );
    renderEditor({ resourceId: "view-1" });
    const upper = await screen.findByLabelText("dataCatalog.filter.upperBound");
    expect(screen.queryByText("dataCatalog.viewEditor.unsupportedFilter")).toBeNull();
    expect(screen.getByLabelText("dataCatalog.filter.lowerBound")).toHaveValue(lower);
    fireEvent.change(upper, { target: { value: "2026-10-23 00:00:00" } });
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.save" }));
    await waitFor(() =>
      expect(updateViewMock).toHaveBeenCalledWith(
        "view-1",
        expect.objectContaining({
          filterCondition: {
            operation: "and",
            sub_conditions: [
              {
                field: "at",
                operation: "range",
                value_from: "const",
                value: [lower, "2026-10-23 00:00:00"],
              },
              {
                operation: "or",
                sub_conditions: [
                  { field: "id", operation: "in", value_from: "const", value: [1, 2] },
                  { field: "id", operation: ">=", value_from: "const", value: 10 },
                ],
              },
            ],
          },
        }),
      ),
    );
  });

  it.each([false, true])(
    "edits an API-created before week condition with indexed=%s",
    async (indexed) => {
      const view: CatalogResource = {
        ...source,
        id: "view-1",
        category: "logical_view",
        logicalType: "derived",
        name: "orders_view",
        expectedUpdateTime: 42,
        logicalViewDefinition: {
          sourceResourceId: source.id,
          filterCondition: {
            field: "at",
            operation: "before",
            value: [3, "week"],
          },
        },
      };
      const timeSource = {
        ...source,
        localIndexName: indexed ? "idx_orders" : undefined,
        localIndexStatus: indexed ? ("available" as const) : ("unavailable" as const),
        schema: [...source.schema, { name: "at", type: "datetime" }],
      };
      getResourceMock.mockImplementation((id: string) =>
        Promise.resolve(id === view.id ? view : timeSource),
      );
      renderEditor({ resourceId: view.id });
      const interval = await screen.findByLabelText("dataCatalog.filter.interval");
      expect(screen.queryByText("dataCatalog.viewEditor.unsupportedFilter")).toBeNull();
      expect(interval).toHaveValue("3");
      fireEvent.change(interval, { target: { value: "4" } });
      fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.save" }));
      await waitFor(() =>
        expect(updateViewMock).toHaveBeenCalledWith(
          view.id,
          expect.objectContaining({
            filterCondition: {
              operation: "and",
              sub_conditions: [
                { field: "at", operation: "before", value: [4, "week"], value_from: "const" },
              ],
            },
          }),
        ),
      );
    },
  );

  it("edits an indexed TEXT prefix condition using its keyword Feature", async () => {
    const view: CatalogResource = {
      ...source,
      id: "view-1",
      category: "logical_view",
      logicalType: "derived",
      name: "text_view",
      expectedUpdateTime: 42,
      logicalViewDefinition: {
        sourceResourceId: source.id,
        filterCondition: { field: "body", operation: "prefix", value: "word" },
      },
    };
    const textSource: CatalogResource = {
      ...source,
      localIndexName: "idx_orders",
      localIndexStatus: "available",
      schema: [
        ...source.schema,
        { name: "body", type: "text", features: [{ featureType: "keyword" }] },
      ],
    };
    getResourceMock.mockImplementation((id: string) =>
      Promise.resolve(id === view.id ? view : textSource),
    );
    renderEditor({ resourceId: view.id });
    const input = await screen.findByLabelText("dataCatalog.filter.value");
    expect(input).toHaveValue("word");
    expect(screen.queryByText("dataCatalog.viewEditor.unsupportedFilter")).toBeNull();
    fireEvent.change(input, { target: { value: "updated" } });
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.save" }));
    await waitFor(() =>
      expect(updateViewMock).toHaveBeenCalledWith(
        view.id,
        expect.objectContaining({
          filterCondition: {
            operation: "and",
            sub_conditions: [
              { field: "body", operation: "prefix", value: "updated", value_from: "const" },
            ],
          },
        }),
      ),
    );
  });

  it.each([
    {
      filterCondition: { field: "at", operation: "before", value: [3, "2026-10-30T00:00:00Z"] },
      indexed: true,
    },
    ...[true, false].flatMap((indexed) =>
      ["empty", "not_empty"].map((operation) => ({
        filterCondition: { field: "title", operation },
        indexed,
      })),
    ),
  ])(
    "requires explicit removal of $filterCondition.operation with indexed=$indexed before saving metadata",
    async ({ filterCondition, indexed }) => {
      const indexedSource: CatalogResource = {
        ...source,
        localIndexName: indexed ? "idx_orders" : undefined,
        localIndexStatus: indexed ? "available" : "unavailable",
        schema: [
          ...source.schema,
          { name: "at", type: "datetime" },
          { name: "title", type: "string" },
          { name: "body", type: "text", features: [{ featureType: "keyword" }] },
        ],
      };
      const view: CatalogResource = {
        ...source,
        id: "view-1",
        category: "logical_view",
        logicalType: "derived",
        name: "orders_view",
        expectedUpdateTime: 42,
        logicalViewDefinition: { sourceResourceId: "source-1", filterCondition },
      };
      getResourceMock.mockImplementation((id: string) =>
        Promise.resolve(id === "view-1" ? view : indexedSource),
      );
      renderEditor({ resourceId: "view-1" });
      await screen.findByDisplayValue("orders_view");
      expect(screen.getByText("dataCatalog.viewEditor.unsupportedFilter")).toBeTruthy();
      expect(
        screen.getByRole("textbox", { name: "dataCatalog.filter.unsupportedNode" }),
      ).toHaveValue(JSON.stringify(filterCondition, null, 2));
      fireEvent.change(screen.getByLabelText("dataCatalog.viewEditor.displayName 1"), {
        target: { value: "Order Number" },
      });
      const save = screen.getByRole("button", { name: "dataCatalog.viewEditor.save" });
      expect(save).toBeDisabled();
      fireEvent.click(save);
      expect(updateViewMock).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "dataCatalog.filter.removeUnsupported" }));
      expect(save).toBeEnabled();
      expect(screen.getByText("dataCatalog.filter.noConditions")).toBeTruthy();
      fireEvent.click(save);
      await waitFor(() =>
        expect(updateViewMock).toHaveBeenCalledWith(
          "view-1",
          expect.objectContaining({ filterCondition: null }),
        ),
      );
      expect(view.logicalViewDefinition?.filterCondition).toEqual(filterCondition);
    },
  );

  it("saves API-created empty string collection values without changing their definition", async () => {
    const filterCondition = {
      field: "title",
      operation: "in",
      value: ["", "active"],
      value_from: "const",
    };
    const stringSource: CatalogResource = {
      ...source,
      schema: [...source.schema, { name: "title", type: "string" }],
    };
    const view: CatalogResource = {
      ...source,
      id: "view-1",
      category: "logical_view",
      logicalType: "derived",
      name: "orders_view",
      expectedUpdateTime: 42,
      logicalViewDefinition: { sourceResourceId: "source-1", filterCondition },
    };
    getResourceMock.mockImplementation((id: string) =>
      Promise.resolve(id === "view-1" ? view : stringSource),
    );
    renderEditor({ resourceId: "view-1" });
    expect(await screen.findByLabelText("dataCatalog.filter.value 1")).toHaveValue("");
    fireEvent.change(screen.getByLabelText("dataCatalog.viewEditor.displayName 1"), {
      target: { value: "Order Number" },
    });
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.save" }));
    await waitFor(() =>
      expect(updateViewMock).toHaveBeenCalledWith(
        "view-1",
        expect.objectContaining({
          filterCondition: { operation: "and", sub_conditions: [filterCondition] },
        }),
      ),
    );
  });

  it("requires explicit removal of a nested unsupported node and keeps supported siblings", async () => {
    const incompatible = { field: "id", operation: "knn_vector", value: [1, 2] };
    const filter = {
      operation: "and",
      sub_conditions: [
        { field: "id", operation: ">=", value: 1 },
        { operation: "or", sub_conditions: [incompatible, { field: "id", operation: "null" }] },
      ],
    };
    const view = {
      ...source,
      id: "view-1",
      category: "logical_view",
      logicalType: "derived",
      name: "orders_view",
      expectedUpdateTime: 42,
      logicalViewDefinition: { sourceResourceId: "source-1", filterCondition: filter },
    } as CatalogResource;
    getResourceMock.mockImplementation((id: string) =>
      Promise.resolve(id === "view-1" ? view : source),
    );
    renderEditor({ resourceId: "view-1" });
    await screen.findByDisplayValue("orders_view");
    expect(screen.getByText("dataCatalog.viewEditor.unsupportedFilter")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("dataCatalog.viewEditor.displayName 1"), {
      target: { value: "Order Number" },
    });
    const save = screen.getByRole("button", { name: "dataCatalog.viewEditor.save" });
    expect(save).toBeDisabled();
    fireEvent.click(save);
    expect(updateViewMock).not.toHaveBeenCalled();
    const json = screen.getByRole("textbox", { name: "dataCatalog.filter.unsupportedNode" });
    expect(json).toHaveValue(JSON.stringify(incompatible, null, 2));
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.filter.removeUnsupported" }));
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await waitFor(() =>
      expect(updateViewMock).toHaveBeenCalledWith(
        "view-1",
        expect.objectContaining({
          filterCondition: {
            operation: "and",
            sub_conditions: [
              { field: "id", operation: ">=", value_from: "const", value: 1 },
              { operation: "or", sub_conditions: [{ field: "id", operation: "null" }] },
            ],
          },
        }),
      ),
    );
    expect(view.logicalViewDefinition?.filterCondition).toEqual(filter);
  });

  it("requires explicit removal of an emptied nested group after deleting its incompatible child", async () => {
    const filter = {
      operation: "and",
      sub_conditions: [
        { field: "id", operation: ">=", value: 1 },
        { operation: "or", sub_conditions: [{ field: "id", operation: "custom", value: 2 }] },
      ],
    };
    const view: CatalogResource = {
      ...source,
      id: "view-1",
      category: "logical_view",
      logicalType: "derived",
      name: "orders_view",
      expectedUpdateTime: 42,
      logicalViewDefinition: { sourceResourceId: "source-1", filterCondition: filter },
    };
    getResourceMock.mockImplementation((id: string) =>
      Promise.resolve(id === "view-1" ? view : source),
    );
    renderEditor({ resourceId: "view-1" });
    await screen.findByDisplayValue("orders_view");
    const filterSection = screen.getByText("dataCatalog.viewEditor.fixedFilter").closest("section");
    if (!filterSection) throw new Error("The fixed filter section must be rendered");
    const filters = within(filterSection);
    const save = within(screen.getByRole("contentinfo")).getByRole("button", {
      name: "dataCatalog.viewEditor.save",
    });
    fireEvent.click(filters.getByRole("button", { name: "dataCatalog.filter.removeUnsupported" }));
    expect(filters.getByText("dataCatalog.filter.errors.emptyGroup")).toBeTruthy();
    fireEvent.click(save);
    expect(updateViewMock).not.toHaveBeenCalled();
    fireEvent.click(filters.getByRole("button", { name: "dataCatalog.filter.removeGroup" }));
    fireEvent.click(save);
    await waitFor(() =>
      expect(updateViewMock).toHaveBeenCalledWith(
        "view-1",
        expect.objectContaining({
          filterCondition: {
            operation: "and",
            sub_conditions: [{ field: "id", operation: ">=", value_from: "const", value: 1 }],
          },
        }),
      ),
    );
    expect(view.logicalViewDefinition?.filterCondition).toEqual(filter);
  });

  it("does not persist incompatible-node deletion when editing is cancelled", async () => {
    const filter = { field: "id", operation: "custom", value: 2 };
    const view: CatalogResource = {
      ...source,
      id: "view-1",
      category: "logical_view",
      logicalType: "derived",
      name: "orders_view",
      expectedUpdateTime: 42,
      logicalViewDefinition: { sourceResourceId: "source-1", filterCondition: filter },
    };
    getResourceMock.mockImplementation((id: string) =>
      Promise.resolve(id === "view-1" ? view : source),
    );
    renderEditor({ resourceId: "view-1" });
    await screen.findByDisplayValue("orders_view");
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.filter.removeUnsupported" }));
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.cancel" }));
    expect(updateViewMock).not.toHaveBeenCalled();
    expect(view.logicalViewDefinition?.filterCondition).toEqual(filter);
  });

  it.each(["source", "local_index"] as const)(
    "saves large integer filter whitespace for the %s path",
    async (path) => {
      const schema = [
        { name: "wide", originalName: "wide", type: "large_integer", displayName: "Wide" },
      ];
      const view = {
        ...source,
        id: "view-1",
        category: "logical_view",
        logicalType: "derived",
        name: "orders_view",
        expectedUpdateTime: 42,
        schema,
        logicalViewDefinition: {
          sourceResourceId: "source-1",
          filterCondition: { field: "wide", operation: "==", value: " -09007199254740993 " },
        },
      } as CatalogResource;
      const currentSource = {
        ...source,
        schema,
        localIndexName: path === "local_index" ? "idx_orders" : undefined,
        localIndexStatus: path === "local_index" ? "available" : "unavailable",
      } as CatalogResource;
      getResourceMock.mockImplementation((id: string) =>
        Promise.resolve(id === "view-1" ? view : currentSource),
      );
      renderEditor({ resourceId: "view-1" });
      await screen.findByDisplayValue("orders_view");
      fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.save" }));
      await waitFor(() =>
        expect(updateViewMock).toHaveBeenCalledWith(
          "view-1",
          expect.objectContaining({
            filterCondition: {
              operation: "and",
              sub_conditions: [
                {
                  field: "wide",
                  operation: "==",
                  value_from: "const",
                  value: path === "source" ? "-09007199254740993" : " -09007199254740993 ",
                },
              ],
            },
          }),
        ),
      );
    },
  );

  it("saves a fixed ordinary condition using the managed schema despite a disabled source switch", async () => {
    const schema = [{ ...source.schema[0], filterable: false }];
    const view = {
      ...source,
      id: "view-1",
      category: "logical_view",
      logicalType: "derived",
      name: "orders_view",
      expectedUpdateTime: 42,
      schema,
      logicalViewDefinition: {
        sourceResourceId: "source-1",
        filterCondition: { field: "id", operation: ">=", value: 10 },
      },
    } as CatalogResource;
    const indexedSource = {
      ...source,
      localIndexName: "idx_orders",
      localIndexStatus: "available",
      schema,
    } as CatalogResource;
    getResourceMock.mockImplementation((id: string) =>
      Promise.resolve(id === "view-1" ? view : indexedSource),
    );
    renderEditor({ resourceId: "view-1" });
    await screen.findByDisplayValue("orders_view");
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.viewEditor.save" }));
    await waitFor(() =>
      expect(updateViewMock).toHaveBeenCalledWith(
        "view-1",
        expect.objectContaining({
          filterCondition: {
            operation: "and",
            sub_conditions: [{ field: "id", operation: ">=", value: 10, value_from: "const" }],
          },
        }),
      ),
    );
  });

  it("lets an existing view repair a Text filter after its table gains an index", async () => {
    const view = {
      ...source,
      id: "view-1",
      category: "logical_view",
      logicalType: "derived",
      name: "orders_view",
      schema: [{ name: "notes", originalName: "notes", type: "text", displayName: "Notes" }],
      logicalViewDefinition: {
        sourceResourceId: "source-1",
        filterCondition: { field: "notes", operation: "==", value: "open" },
      },
    } as CatalogResource;
    const indexedSource = {
      ...source,
      localIndexName: "idx_orders",
      localIndexStatus: "available",
      schema: [{ name: "notes", originalName: "notes", type: "text", displayName: "Notes" }],
    } as CatalogResource;
    getResourceMock.mockImplementation((id: string) =>
      Promise.resolve(id === "view-1" ? view : indexedSource),
    );
    renderEditor({ resourceId: "view-1" });
    expect(await screen.findByText("dataCatalog.viewEditor.filterNeedsReview")).toBeTruthy();
    const sourcePicker = screen.getByLabelText("dataCatalog.viewEditor.sourceSearch", {
      selector: "input",
    });
    expect(sourcePicker).toHaveRole("combobox");
    expect(sourcePicker).not.toBeDisabled();
    const saveButton = screen.getByRole("button", { name: "dataCatalog.viewEditor.save" });
    fireEvent.click(saveButton);
    expect(await screen.findByText("dataCatalog.filter.errors.unsupportedOperation")).toBeTruthy();
    expect(updateViewMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.filter.removeRule" }));
    expect(screen.queryByText("dataCatalog.viewEditor.filterNeedsReview")).toBeNull();
    fireEvent.click(saveButton);
    await waitFor(() =>
      expect(updateViewMock).toHaveBeenCalledWith(
        "view-1",
        expect.objectContaining({ filterCondition: null }),
      ),
    );
  });

  it.each(["preview", "save"] as const)(
    "lets a derived draft %s after a hidden fixed-filter field is restored",
    async (action) => {
      const sourceWithFilter = {
        ...source,
        schema: [
          ...source.schema,
          { name: "status", originalName: "status", type: "string", filterable: true },
        ],
      };
      const condition = { field: "status", operation: "==", value: "open" };
      const view = {
        ...source,
        id: "view-1",
        category: "logical_view",
        logicalType: "derived",
        name: "orders_view",
        expectedUpdateTime: 42,
        logicalViewDefinition: { sourceResourceId: source.id, filterCondition: condition },
      } as CatalogResource;
      let latestSource = sourceWithFilter;
      getResourceMock.mockImplementation((id: string) =>
        Promise.resolve(id === view.id ? view : latestSource),
      );
      renderEditor({ resourceId: view.id });
      await screen.findByDisplayValue("orders_view");
      const save = screen.getByRole("button", { name: "dataCatalog.viewEditor.save" });
      latestSource = source;
      fireEvent.click(save);
      expect(await screen.findByText("dataCatalog.viewEditor.sourceSchemaChanged")).toBeVisible();
      expect(updateViewMock).not.toHaveBeenCalled();
      await waitFor(() => expect(save).toBeEnabled());

      latestSource = sourceWithFilter;
      getResourceMock.mockClear();
      if (action === "preview") {
        previewDerivedMock.mockResolvedValueOnce({ rows: [{ id: 7 }], schema: view.schema });
        fireEvent.click(
          screen.getByRole("button", { name: "dataCatalog.viewEditor.composite.preview" }),
        );
        expect(await screen.findByRole("cell", { name: "7" })).toBeVisible();
      } else {
        fireEvent.click(save);
        await waitFor(() => expect(updateViewMock).toHaveBeenCalledOnce());
      }
      const input: unknown =
        action === "preview"
          ? previewDerivedMock.mock.calls[0]?.[0]
          : updateViewMock.mock.calls[0]?.[1];
      expect(input).toMatchObject({
        filterCondition: {
          operation: "and",
          sub_conditions: [{ ...condition, value_from: "const" }],
        },
      });
      expect(getResourceMock).toHaveBeenCalledWith(source.id);
      expect(screen.queryByText("dataCatalog.viewEditor.sourceSchemaChanged")).toBeNull();
    },
  );

  it("still validates the latest source schema after an incompatible filter is explicitly deleted", async () => {
    const view = {
      ...source,
      id: "view-1",
      category: "logical_view",
      logicalType: "derived",
      name: "orders_view",
      expectedUpdateTime: 42,
      logicalViewDefinition: {
        sourceResourceId: "source-1",
        filterCondition: { field: "id", operation: "knn_vector", value: [1, 2] },
      },
    } as CatalogResource;
    let sourceReads = 0;
    getResourceMock.mockImplementation((id: string) => {
      if (id === "view-1") return Promise.resolve(view);
      sourceReads += 1;
      return Promise.resolve(sourceReads === 1 ? source : { ...source, schema: [] });
    });
    renderEditor({ resourceId: "view-1" });
    await screen.findByDisplayValue("orders_view");

    const saveButton = screen.getByRole("button", { name: "dataCatalog.viewEditor.save" });
    expect(saveButton).toBeDisabled();
    fireEvent.click(saveButton);
    expect(sourceReads).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.filter.removeUnsupported" }));
    expect(saveButton).toBeEnabled();
    fireEvent.click(saveButton);
    expect(await screen.findByText("dataCatalog.viewEditor.sourceSchemaChanged")).toBeTruthy();
    fireEvent.click(saveButton);
    await waitFor(() => expect(sourceReads).toBe(3));
    expect(updateViewMock).not.toHaveBeenCalled();
  });
});
