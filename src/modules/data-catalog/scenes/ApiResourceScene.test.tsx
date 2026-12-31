/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation, useNavigationType } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiResourceDefinitionEditor } from "../components/ApiResourceDefinitionEditor";
import type { ApiResourceSceneProps } from "../contracts/api-resource";
import { applyApiResourcePreviewResponse, createApiResourceInput } from "../lib/api-resource";
import { ApiResourcePage } from "../pages/ApiResourcePage";
import type { ApiResource, ApiResourceInput, ApiResourcePreview } from "../types/api-resource";
import type { CatalogRecord } from "@/shared/catalog";

const {
  get,
  save,
  preview,
  getCatalog,
  getConnector,
  toggle,
  remove,
  translate,
  confirm,
  messageError,
  messageWarning,
} = vi.hoisted(() => ({
  get: vi.fn(),
  save: vi.fn(),
  preview: vi.fn<typeof import("../services/api-resource.service").previewApiResource>(),
  getCatalog: vi.fn(),
  getConnector: vi.fn(),
  toggle: vi.fn(),
  remove: vi.fn(),
  translate: vi.fn((key: string) => key),
  confirm: vi.fn(),
  messageError: vi.fn(),
  messageWarning: vi.fn(),
}));
vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: translate }),
}));
vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({
    modal: { confirm },
    message: { success: vi.fn(), error: messageError, warning: messageWarning },
  }),
}));
vi.mock("@/shared/catalog", () => ({
  getCatalog,
  hasCatalogOperation: (catalog: CatalogRecord | null, operation: string) =>
    catalog?.operations.includes(operation),
}));
vi.mock("../services/api-resource.service", () => ({
  getApiResource: get,
  saveApiResource: save,
  previewApiResource: preview,
  getApiResourceConnector: getConnector,
}));
vi.mock("../services/resource.service", () => ({
  setCatalogResourceEnabled: toggle,
  deleteCatalogResource: remove,
}));
vi.mock("../components/ApiResourceWorkspaceView", () => ({
  ApiResourceWorkspaceView: ({
    resource,
    onEdit,
    canEdit,
    actions,
    feedback,
    tab,
    onTabChange,
    onBack,
  }: {
    resource: ApiResource;
    onEdit: () => void;
    canEdit: boolean;
    actions: import("react").ReactNode;
    feedback: import("react").ReactNode;
    tab: ApiResourceSceneProps["tab"];
    onTabChange: ApiResourceSceneProps["onTabChange"];
    onBack?: () => void;
  }) => (
    <div>
      <h2>{resource.name}</h2>
      {tab ? <output aria-label="active tab">{tab}</output> : null}
      {onTabChange ? <button onClick={() => onTabChange("detail")}>show detail</button> : null}
      {onBack ? <button onClick={onBack}>back to catalog</button> : null}
      <button disabled={!canEdit} onClick={onEdit}>
        edit resource
      </button>
      {actions}
      {feedback}
    </div>
  ),
}));
const definitionEditor = vi.hoisted(() => ({ useActual: false }));
type DefinitionEditorProps = Parameters<typeof ApiResourceDefinitionEditor>[0];

vi.mock("../components/ApiResourceDefinitionEditor", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../components/ApiResourceDefinitionEditor")>();
  return {
    ApiResourceDefinitionEditor: (props: DefinitionEditorProps) =>
      definitionEditor.useActual ? (
        <actual.ApiResourceDefinitionEditor {...props} />
      ) : (
        <DefinitionEditorStub {...props} />
      ),
  };
});

function DefinitionEditorStub({ value, onChange, disabled }: DefinitionEditorProps) {
  return (
    <>
      <button
        disabled={disabled}
        onClick={() =>
          onChange({
            ...value,
            api_definition: {
              ...value.api_definition,
              request: { method: "POST", path: "orders" },
            },
            schema_definition: value.schema_definition.length
              ? value.schema_definition
              : [{ name: "ID", original_name: "ID", display_name: "ID", type: "integer" }],
          })
        }
      >
        edit definition
      </button>
      <button
        disabled={disabled}
        onClick={() =>
          onChange({
            ...value,
            schema_definition: value.schema_definition.map((field) => ({
              ...field,
              display_name: "Label",
            })),
          })
        }
      >
        edit output labels
      </button>
    </>
  );
}
import { ApiResourceScene } from "./ApiResourceScene";

const resource: ApiResource = {
  ...createApiResourceInput("catalog"),
  name: "Orders",
  source_identifier: "orders",
  id: "resource",
  category: "api",
  api_effect_type: "read",
  update_time: 10,
  status: "active",
  operations: ["view_detail", "query_data", "modify", "delete"],
  schema_definition: [{ name: "ID", original_name: "ID", type: "integer" }],
};
const catalog = {
  id: "catalog",
  name: "Orders API Catalog",
  category: "api",
  connectorType: "http",
  enabled: true,
  status: "enabled",
  operations: ["resource_manage"],
  builtin: false,
};
const key = (name: string) => `dataCatalog.apiResource.${name}`;
const candidatePreview: ApiResourcePreview = {
  api_preview: { status_code: 200, content_type: "application/json", state: "ready" },
  api_definition: {
    response: {
      content_type: "application/json",
      statuses: {
        "200": { description: "OK", schema: { type: "object" }, result_rows: "data.items" },
      },
    },
  },
  schema_definition: [
    { name: "ID", original_name: "ID", display_name: "Suggested ID", type: "integer" },
    { name: "AMOUNT", original_name: "AMOUNT", type: "integer" },
  ],
  entries: [{ ID: 12, AMOUNT: 35 }],
};

async function openEditor() {
  fireEvent.click(await screen.findByRole("button", { name: "edit resource" }));
  await screen.findByText("edit definition");
}

function SearchProbe() {
  return <output aria-label="search parameters">{useLocation().search}</output>;
}

function LocationProbe() {
  const { pathname } = useLocation();
  const navigationType = useNavigationType();
  return <output aria-label="location">{`${navigationType} ${pathname}`}</output>;
}

describe("API Resource management", () => {
  afterEach(() => vi.unstubAllEnvs());
  beforeEach(() => {
    definitionEditor.useActual = false;
    vi.stubEnv("VITE_USE_MOCK", "false");
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    vi.clearAllMocks();
    get.mockResolvedValue(resource);
    getCatalog.mockResolvedValue(catalog);
    getConnector.mockResolvedValue({ category: "api", enabled: true, available: true });
    save.mockResolvedValue("resource");
    confirm.mockImplementation(({ onOk }: { onOk: () => void }) => onOk());
  });

  it("opens a preview deep link and keeps its tab in sync with the URL", async () => {
    const consoleError = vi.spyOn(console, "error");
    try {
      render(
        <MemoryRouter
          initialEntries={["/data-catalog/api-resource/resource?tab=preview&context=demo"]}
        >
          <SearchProbe />
          <Routes>
            <Route path="/data-catalog/api-resource/:resourceId" element={<ApiResourcePage />} />
          </Routes>
        </MemoryRouter>,
      );
      expect(await screen.findByLabelText("active tab")).toHaveTextContent("preview");
      fireEvent.click(screen.getByRole("button", { name: "show detail" }));
      expect(screen.getByLabelText("active tab")).toHaveTextContent("detail");
      expect(await screen.findByLabelText("search parameters")).toHaveTextContent("?context=demo");
      expect(get).toHaveBeenCalledOnce();
      expect(consoleError.mock.calls).not.toContainEqual(
        expect.arrayContaining([expect.stringMatching(/useForm.*not connected/)]),
      );
    } finally {
      consoleError.mockRestore();
    }
  });

  it.each([
    { catalogReadable: true, target: "/data-catalog/catalog/catalog" },
    { catalogReadable: false, target: "/data-catalog" },
  ])("returns from a resource deep link to $target", async ({ catalogReadable, target }) => {
    if (!catalogReadable) {
      getCatalog.mockRejectedValueOnce({
        isAxiosError: true,
        response: { status: 403, data: { error_code: "Forbidden" } },
      });
    }
    render(
      <MemoryRouter initialEntries={["/data-catalog/api-resource/resource"]}>
        <LocationProbe />
        <Routes>
          <Route path="/data-catalog/api-resource/:resourceId" element={<ApiResourcePage />} />
          <Route path="/data-catalog" element={null} />
          <Route path="/data-catalog/catalog/:catalogId" element={null} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole("button", { name: "back to catalog" }));
    expect(screen.getByLabelText("location").textContent).toBe(`PUSH ${target}`);
  });

  it("identifies mock saves without claiming upstream validation", async () => {
    vi.stubEnv("VITE_USE_MOCK", "true");
    render(<ApiResourceScene resourceId="resource" />);
    expect(await screen.findByText(key("mockHint"))).toBeVisible();
    await openEditor();
    fireEvent.change(screen.getByLabelText(key("name")), { target: { value: "Mock rename" } });
    fireEvent.click(screen.getByRole("button", { name: "common.save" }));
    expect(await screen.findByText(key("mockSaved"))).toBeVisible();
    expect(screen.queryByText(key("savedValidated"))).toBeNull();
  });

  it("hides the source identifier and saves editable metadata without implicit validation", async () => {
    render(<ApiResourceScene resourceId="resource" />);
    await screen.findByRole("heading", { name: "Orders" });
    expect(screen.queryByRole("button", { name: "common.refresh" })).not.toBeInTheDocument();
    await openEditor();
    const validation = screen.getByRole("article", { name: key("invocation.validation") });
    fireEvent.click(within(validation).getByRole("switch", { name: key("invocation.filter") }));
    expect(
      within(validation).getByRole("button", { name: "dataCatalog.filter.addRule" }),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: "common.refresh" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "common.disable" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "common.delete" })).not.toBeInTheDocument();
    expect(screen.queryByText(key("identifier"))).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("contentinfo")).getByRole("button", { name: "common.save" }),
    ).toBeDisabled();
    expect(save).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(key("name")), { target: { value: "Renamed" } });
    fireEvent.click(screen.getByRole("button", { name: "common.save" }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(expect.objectContaining({ name: "Renamed" }), resource),
    );
    expect(await screen.findByText(key("savedMetadata"))).toBeVisible();
  });

  it("focuses an invalid name instead of saving the resource", async () => {
    render(<ApiResourceScene resourceId="resource" />);
    await openEditor();
    const name = screen.getByLabelText(key("name"));
    fireEvent.change(name, { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "common.save" }));

    await waitFor(() => expect(name).toHaveFocus());
    expect(save).not.toHaveBeenCalled();
  });

  it("creates under the selected Catalog and waits for candidate validation before reporting success", async () => {
    const onSaved = vi.fn();
    render(<ApiResourceScene catalogId="catalog" onSaved={onSaved} />);
    await screen.findByText("edit definition");
    const destination = screen.getByText("dataCatalog.resource.saveCatalog");
    expect(within(destination.parentElement!).getByText(catalog.name)).toBeVisible();
    expect(get).not.toHaveBeenCalled();
    expect(screen.queryByLabelText(key("identifier"))).not.toBeInTheDocument();
    const status = screen.getByRole("switch", { name: "dataCatalog.resource.enabledStatus" });
    expect(status).toBeChecked();
    expect(status).toBeDisabled();
    fireEvent.change(screen.getByLabelText(key("name")), { target: { value: "New Resource" } });
    fireEvent.click(screen.getByRole("button", { name: "edit definition" }));
    fireEvent.click(screen.getByRole("button", { name: key("saveValidate") }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(
        expect.objectContaining({
          catalog_id: "catalog",
          enabled: true,
          name: "New Resource",
        }),
        undefined,
      ),
    );
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith("resource"));
    expect(save.mock.calls[0]?.[0]).not.toHaveProperty("source_identifier");
    expect(screen.getByText(key("savedValidated"))).toBeVisible();
  });

  it("applies only confirmed response and field candidates to the existing draft before save", async () => {
    const existingField = { ...resource.schema_definition[0], display_name: "Custom ID" };
    const current: ApiResource = {
      ...resource,
      schema_definition: [existingField],
      api_definition: {
        request: { method: "GET", path: "orders", parameters: [{ name: "mode", value: "orders" }] },
        variables: { credential: { value: "demo-value", sensitive: true } },
        paging_rule: { mode: "offset" },
        success_rule: { http_status: [200] },
        response: {
          content_type: "application/json",
          statuses: {
            "200": {
              description: "Orders",
              schema: { type: "object", properties: {} },
              result_total: "data.total",
            },
            "401": { description: "Authentication needed", schema: true },
          },
        },
      },
    };
    get.mockResolvedValue(current);
    preview.mockResolvedValueOnce(candidatePreview);
    render(<ApiResourceScene resourceId="resource" startInEditMode />);
    fireEvent.click(await screen.findByRole("button", { name: key("draftPreview.action") }));
    const applyResponse = await screen.findByRole("button", {
      name: key("draftPreview.applyResponse"),
    });
    expect(preview).toHaveBeenCalledWith(current, current, {}, expect.any(AbortSignal));
    expect(screen.getByText("35")).toBeVisible();
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "common.save" })).toBeDisabled();

    fireEvent.click(applyResponse);
    fireEvent.click(screen.getByRole("button", { name: key("draftPreview.applyFields") }));
    fireEvent.click(screen.getByRole("button", { name: key("saveValidate") }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(
        expect.objectContaining({
          api_definition: {
            ...current.api_definition,
            response: {
              content_type: "application/json",
              statuses: {
                "200": {
                  description: "Orders",
                  result_total: "data.total",
                  schema: { type: "object" },
                  result_rows: "data.items",
                },
                "401": { description: "Authentication needed", schema: true },
              },
            },
          },
          schema_definition: [
            existingField,
            { name: "AMOUNT", original_name: "AMOUNT", type: "integer", display_name: "AMOUNT" },
          ],
        }),
        current,
      ),
    );
  });

  it("replaces the default success status when applying a 201 response after choosing rows", async () => {
    const createdResponse = { description: "Created", schema: { type: "object" } };
    const observation = { ...candidatePreview.api_preview, status_code: 201 };
    const resolvedResponse = { ...createdResponse, result_rows: "data.items" };
    preview
      .mockResolvedValueOnce({
        api_definition: {
          response: { content_type: "application/json", statuses: { "201": createdResponse } },
        },
        api_preview: {
          ...observation,
          state: "choose_result_rows",
          result_rows_candidates: ["data.items"],
        },
        schema_definition: [],
        entries: [],
      })
      .mockResolvedValueOnce({
        ...candidatePreview,
        api_definition: {
          response: { content_type: "application/json", statuses: { "201": resolvedResponse } },
        },
        api_preview: observation,
      });
    render(<ApiResourceScene catalogId="catalog" />);
    fireEvent.change(await screen.findByLabelText(key("name")), {
      target: { value: "Orders" },
    });
    fireEvent.click(screen.getByRole("button", { name: "edit definition" }));
    fireEvent.click(screen.getByRole("button", { name: key("draftPreview.action") }));
    fireEvent.click(await screen.findByRole("button", { name: key("draftPreview.usePath") }));
    fireEvent.click(screen.getByRole("button", { name: key("draftPreview.action") }));
    expect(preview.mock.calls[1][0].api_definition.success_rule).toEqual({ http_status: [200] });

    fireEvent.click(await screen.findByRole("button", { name: key("draftPreview.applyResponse") }));
    expect(screen.queryByText(key("draftPreview.successStatusHint"))).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: key("saveValidate") }));

    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    const submitted = save.mock.calls[0]?.[0] as ApiResourceInput | undefined;
    expect(submitted?.api_definition.success_rule).toEqual({ http_status: [201] });
    expect(submitted?.api_definition.response).toEqual({
      content_type: "application/json",
      statuses: { "201": resolvedResponse },
    });
  });

  it("retains the success rule and its existing response contract when the author allows both statuses", () => {
    const input = createApiResourceInput("catalog");
    const successRule = { http_status: [200, 201] };
    input.api_definition.success_rule = successRule;
    const response = { description: "Created", schema: { type: "array" }, result_rows: "" };

    const draft = applyApiResourcePreviewResponse(
      input,
      {
        ...candidatePreview,
        api_preview: { ...candidatePreview.api_preview, status_code: 201 },
        api_definition: {
          response: { content_type: "application/json", statuses: { "201": response } },
        },
      },
      true,
    );

    expect(draft.api_definition.success_rule).toEqual(successRule);
    expect(draft.api_definition.response).toMatchObject({
      statuses: { "200": { result_rows: "" }, "201": response },
    });
  });

  it("uses the chosen rows path for the next preview and discards results for an edited draft", async () => {
    const unresolved: ApiResourcePreview = {
      api_definition: {
        response: {
          content_type: "application/json",
          statuses: { "200": { description: "OK", schema: { type: "object" } } },
        },
      },
      api_preview: {
        ...candidatePreview.api_preview,
        state: "choose_result_rows",
        result_rows_candidates: ["data.items"],
      },
      schema_definition: [],
      entries: [],
    };
    let resolvePreview!: (result: ApiResourcePreview) => void;
    const pendingPreview = new Promise<ApiResourcePreview>((resolve) => {
      resolvePreview = resolve;
    });
    preview.mockResolvedValueOnce(unresolved).mockReturnValueOnce(pendingPreview);
    render(<ApiResourceScene catalogId="catalog" />);
    fireEvent.click(await screen.findByRole("button", { name: "edit definition" }));
    fireEvent.click(screen.getByRole("button", { name: key("draftPreview.action") }));
    fireEvent.click(await screen.findByRole("button", { name: key("draftPreview.usePath") }));
    fireEvent.click(screen.getByRole("button", { name: key("draftPreview.action") }));
    expect(preview.mock.calls[1][0].api_definition.response).toEqual({
      content_type: "application/json",
      statuses: { "200": { result_rows: "data.items" } },
    });
    const signal = preview.mock.calls[1][3];

    fireEvent.click(screen.getByRole("button", { name: "edit output labels" }));
    expect(signal?.aborted).toBe(true);
    await act(async () => {
      resolvePreview(candidatePreview);
      await pendingPreview;
    });
    expect(
      screen.queryByRole("button", { name: key("draftPreview.applyResponse") }),
    ).not.toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
  });

  it("explains an empty API response without showing candidate application actions", async () => {
    preview.mockResolvedValueOnce({
      api_preview: { status_code: 204, content_type: "", state: "provide_schema" },
      schema_definition: [],
      entries: [],
    });
    render(<ApiResourceScene catalogId="catalog" />);
    fireEvent.click(await screen.findByRole("button", { name: "edit definition" }));
    fireEvent.click(screen.getByRole("button", { name: key("draftPreview.action") }));

    expect(await screen.findByText(key("draftPreview.noResponseBody"))).toBeVisible();
    expect(screen.queryByText(key("draftPreview.successStatusHint"))).not.toBeInTheDocument();
    for (const action of ["applyResponse", "applyFields"]) {
      expect(
        screen.queryByRole("button", { name: key(`draftPreview.${action}`) }),
      ).not.toBeInTheDocument();
    }
  });

  it("shows the Vega reason when the result rows path cannot be resolved", async () => {
    const reason = "result_rows must identify an object or array in the observed response";
    preview.mockRejectedValueOnce({
      isAxiosError: true,
      response: {
        status: 400,
        data: {
          error_code: "VegaBackend.Resource.InvalidParameter",
          description: "Invalid resource parameters",
          error_details: reason,
        },
      },
    });
    render(<ApiResourceScene catalogId="catalog" />);
    fireEvent.click(await screen.findByRole("button", { name: "edit definition" }));
    fireEvent.click(screen.getByRole("button", { name: key("draftPreview.action") }));

    const summary = await screen.findByText(/Invalid resource parameters/);
    const alert = summary.closest('[role="alert"]');
    expect(alert).toHaveTextContent(reason);
    expect(translate).not.toHaveBeenCalledWith(
      key("draftPreview.observedStatus"),
      expect.anything(),
    );
  });

  it("shows the observed HTTP status without exposing the upstream response", async () => {
    const code = "VegaBackend.Query.ExecuteFailed";
    preview.mockRejectedValueOnce({
      isAxiosError: true,
      response: {
        status: 502,
        data: {
          error_code: code,
          error_details: "The upstream response is not JSON",
          metadata: { upstream_status: 415, response_body: "opaque upstream payload" },
        },
      },
    });
    render(<ApiResourceScene catalogId="catalog" />);
    fireEvent.click(await screen.findByRole("button", { name: "edit definition" }));
    fireEvent.click(screen.getByRole("button", { name: key("draftPreview.action") }));

    const summary = await screen.findByText(/VegaBackend\.Query\.ExecuteFailed/);
    const alert = summary.closest('[role="alert"]');
    expect(summary).toHaveTextContent(code);
    expect(summary).not.toHaveTextContent(`${code} · ${code}`);
    expect(alert).toHaveTextContent("The upstream response is not JSON");
    expect(alert).toHaveTextContent(key("draftPreview.observedStatus"));
    expect(translate).toHaveBeenCalledWith(key("draftPreview.observedStatus"), { status: 415 });
    expect(alert).not.toHaveTextContent("opaque upstream payload");
  });

  it("ignores structured preview details and the status sentinel for an unobserved response", async () => {
    preview.mockRejectedValueOnce({
      isAxiosError: true,
      response: {
        status: 502,
        data: {
          error_code: "VegaBackend.Query.ExecuteFailed",
          description: "Could not reach the upstream API",
          error_details: { internal: "opaque diagnostic" },
          metadata: { upstream_status: 0 },
        },
      },
    });
    render(<ApiResourceScene catalogId="catalog" />);
    fireEvent.click(await screen.findByRole("button", { name: "edit definition" }));
    fireEvent.click(screen.getByRole("button", { name: key("draftPreview.action") }));

    const summary = await screen.findByText(/Could not reach the upstream API/);
    const alert = summary.closest('[role="alert"]');
    expect(alert).not.toHaveTextContent("opaque diagnostic");
    expect(alert).not.toHaveTextContent(key("draftPreview.observedStatus"));
  });

  it("previews a saved draft with resource-level grants even without catalog detail access", async () => {
    const current = {
      ...resource,
      api_definition: { ...resource.api_definition, request: { method: "GET", path: "orders" } },
    };
    get.mockResolvedValue(current);
    getCatalog.mockRejectedValueOnce({ isAxiosError: true, response: { status: 403 } });
    preview.mockResolvedValueOnce(candidatePreview);
    render(<ApiResourceScene resourceId="resource" startInEditMode />);

    fireEvent.click(await screen.findByRole("button", { name: key("draftPreview.action") }));
    await screen.findByRole("button", { name: key("draftPreview.applyResponse") });
    expect(preview).toHaveBeenCalledWith(current, current, {}, expect.any(AbortSignal));
  });

  it.each(["create", "update"])(
    "replaces the %s page with the saved resource URL even if loading its details fails",
    async (action) => {
      const creating = action === "create";
      const latest = {
        ...resource,
        id: creating ? "created-resource" : resource.id,
        name: "Saved Resource",
      };
      const detailPath = "/data-catalog/api-resource";
      const createPath = "/data-catalog/catalog/catalog/api/new";
      render(
        <MemoryRouter initialEntries={[creating ? createPath : `${detailPath}/resource/edit`]}>
          <LocationProbe />
          <Routes>
            <Route path="/data-catalog/catalog/:catalogId/api/new" element={<ApiResourcePage />} />
            <Route path={`${detailPath}/:resourceId/edit`} element={<ApiResourcePage edit />} />
            <Route path={`${detailPath}/:resourceId`} element={<ApiResourcePage />} />
          </Routes>
        </MemoryRouter>,
      );
      fireEvent.change(await screen.findByLabelText(key("name")), {
        target: { value: latest.name },
      });
      if (creating) fireEvent.click(screen.getByRole("button", { name: "edit definition" }));
      save.mockResolvedValue(latest.id);
      get.mockRejectedValueOnce(new Error("Readback failed")).mockResolvedValue(latest);

      fireEvent.click(
        screen.getByRole("button", { name: creating ? key("saveValidate") : "common.save" }),
      );
      await waitFor(() =>
        expect(screen.getByLabelText("location")).toHaveTextContent(
          `REPLACE ${detailPath}/${latest.id}`,
        ),
      );
      fireEvent.click(await screen.findByRole("button", { name: "common.retry" }));

      expect(await screen.findByRole("heading", { name: latest.name })).toBeVisible();
      expect(save).toHaveBeenCalledOnce();
      expect(get).toHaveBeenCalledTimes(creating ? 2 : 3);
      expect(get).toHaveBeenLastCalledWith(latest.id);
    },
  );

  it.each([true, false])(
    "warns after readback of a stale API index with hosted save=%s",
    async (hosted) => {
      const property = {
        name: "_score",
        original_name: "_score",
        display_name: "Business score",
        type: "integer",
      };
      const previous: ApiResource = {
        ...resource,
        local_status: "available",
        schema_definition: [property],
      };
      const latest: ApiResource = {
        ...previous,
        local_status: "stale",
        schema_definition: [{ ...property, name: "field_score", display_name: "Label" }],
      };
      const onSaveCommitted = hosted ? vi.fn() : undefined;
      get.mockResolvedValue(previous);
      render(
        <ApiResourceScene
          resourceId={resource.id}
          startInEditMode
          onSaveCommitted={onSaveCommitted}
        />,
      );
      const editLabels = await screen.findByRole("button", { name: "edit output labels" });
      expect(messageWarning).not.toHaveBeenCalled();
      fireEvent.click(editLabels);
      get.mockResolvedValue(latest);
      fireEvent.click(screen.getByRole("button", { name: "common.save" }));
      await waitFor(() =>
        expect(messageWarning).toHaveBeenCalledExactlyOnceWith(
          "dataCatalog.resource.localIndexStaleHint",
        ),
      );
      if (onSaveCommitted) expect(onSaveCommitted).toHaveBeenCalledExactlyOnceWith(resource.id);
    },
  );

  it("hands off a successful API save even when its stale index check fails", async () => {
    const onSaveCommitted = vi.fn();
    get.mockResolvedValue({ ...resource, local_status: "available" });
    render(
      <ApiResourceScene
        resourceId={resource.id}
        startInEditMode
        onSaveCommitted={onSaveCommitted}
      />,
    );
    fireEvent.change(await screen.findByLabelText(key("name")), {
      target: { value: "Updated orders" },
    });
    get.mockRejectedValueOnce(new Error("Readback failed"));
    fireEvent.click(screen.getByRole("button", { name: "common.save" }));
    await waitFor(() => expect(onSaveCommitted).toHaveBeenCalledExactlyOnceWith(resource.id));
    expect(messageWarning).not.toHaveBeenCalled();
  });

  it.each(["create", "update"])(
    "only retries reading after a successful %s with a failed readback",
    async (action) => {
      const creating = action === "create";
      const latest = {
        ...resource,
        id: creating ? "created-resource" : resource.id,
        name: "Saved Resource",
        update_time: resource.update_time + 1,
      };
      const onSaved = vi.fn();
      save.mockResolvedValue(latest.id);
      render(
        <ApiResourceScene
          catalogId={creating ? "catalog" : undefined}
          resourceId={creating ? undefined : resource.id}
          startInEditMode
          onSaved={onSaved}
        />,
      );
      const name = await screen.findByLabelText(key("name"));
      fireEvent.change(name, { target: { value: latest.name } });
      if (creating) fireEvent.click(screen.getByRole("button", { name: "edit definition" }));

      const saveButton = creating ? key("saveValidate") : "common.save";
      get.mockRejectedValue(new Error("Readback failed"));
      fireEvent.click(screen.getByRole("button", { name: saveButton }));
      expect(await screen.findByRole("status")).toHaveTextContent(key("savedReadbackFailed"));
      expect(screen.queryByRole("button", { name: saveButton })).not.toBeInTheDocument();
      expect(save).toHaveBeenCalledOnce();
      expect(onSaved).not.toHaveBeenCalled();

      let rejectRetry!: (reason: Error) => void;
      const failedRetry = new Promise<ApiResource>((_, reject) => {
        rejectRetry = reject;
      });
      get.mockReturnValueOnce(failedRetry);
      const retry = screen.getByRole("button", { name: key("retryReadback") });
      fireEvent.click(retry);
      const reads = creating ? 2 : 3;
      expect(retry).toBeDisabled();
      expect(get).toHaveBeenCalledTimes(reads);
      expect(get).toHaveBeenLastCalledWith(latest.id);
      expect(save).toHaveBeenCalledOnce();
      expect(onSaved).not.toHaveBeenCalled();

      await act(async () => {
        rejectRetry(new Error("Readback failed again"));
        await failedRetry.catch(() => undefined);
      });
      get.mockResolvedValue(latest);
      const retryAgain = screen.getByRole("button", { name: key("retryReadback") });
      expect(retryAgain).toBeEnabled();
      fireEvent.click(retryAgain);
      expect(await screen.findByRole("heading", { name: latest.name })).toBeVisible();
      expect(save).toHaveBeenCalledOnce();
      expect(get).toHaveBeenCalledTimes(reads + 1);
      expect(get).toHaveBeenLastCalledWith(latest.id);
      expect(onSaved).toHaveBeenCalledExactlyOnceWith(latest.id);
    },
  );

  it("shows the saved disabled state and preserves it when editing metadata", async () => {
    const disabledResource = { ...resource, enabled: false };
    get.mockResolvedValue(disabledResource);
    render(<ApiResourceScene resourceId="resource" startInEditMode />);
    const status = await screen.findByRole("switch", {
      name: "dataCatalog.resource.enabledStatus",
    });
    expect(status).not.toBeChecked();
    expect(status).toBeDisabled();
    fireEvent.change(screen.getByLabelText(key("name")), { target: { value: "Renamed" } });
    fireEvent.click(screen.getByRole("button", { name: "common.save" }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(
        expect.objectContaining({ enabled: false }),
        disabledResource,
      ),
    );
    expect(toggle).not.toHaveBeenCalled();
  });

  it("validates and saves a definition while the resource remains disabled", async () => {
    const disabledResource = { ...resource, enabled: false };
    get.mockResolvedValue(disabledResource);
    render(<ApiResourceScene resourceId="resource" startInEditMode />);
    fireEvent.click(await screen.findByRole("button", { name: "edit definition" }));
    fireEvent.click(screen.getByRole("button", { name: key("saveValidate") }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(
        expect.objectContaining({ enabled: false }),
        disabledResource,
      ),
    );
    expect(toggle).not.toHaveBeenCalled();
  });

  it("saves output labels with modify permission even with incomplete validation inputs", async () => {
    const restricted = {
      ...resource,
      operations: ["view_detail", "modify"],
      schema_definition: resource.schema_definition.map((field) => ({
        ...field,
        filterable: true,
      })),
      api_definition: {
        ...resource.api_definition,
        variables: { credential: { sensitive: true } },
      },
    };
    get.mockResolvedValue(restricted);
    render(<ApiResourceScene resourceId="resource" startInEditMode />);
    fireEvent.click(await screen.findByRole("button", { name: "edit output labels" }));
    const validation = screen.getByRole("article", { name: key("invocation.validation") });
    fireEvent.click(within(validation).getByRole("switch", { name: key("invocation.filter") }));
    fireEvent.click(within(validation).getByRole("button", { name: "dataCatalog.filter.addRule" }));
    expect(screen.queryByText(key("saveHint"))).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "common.save" }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(
        expect.objectContaining({
          schema_definition: [expect.objectContaining({ display_name: "Label" })],
        }),
        restricted,
      ),
    );
    expect(screen.queryByText(key("savedValidated"))).toBeNull();
  });

  it("submits a candidate definition to backend save validation and only then displays the saved result", async () => {
    render(<ApiResourceScene resourceId="resource" />);
    await openEditor();
    fireEvent.click(screen.getByRole("button", { name: "edit definition" }));
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: key("saveValidate") }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(
        expect.objectContaining({
          api_definition: expect.objectContaining<Record<string, unknown>>({
            request: { method: "POST", path: "orders" },
          }) as unknown,
        }),
        resource,
      ),
    );
    expect(await screen.findByText(key("savedValidated"))).toBeVisible();
  });

  it.each([
    { name: "number type", schema: { type: "number" } },
    { name: "no type", schema: {} },
    { name: "nullable number type", schema: { type: ["number", "null"] } },
  ])(
    "blocks fractional edits after using a template in an integer source with $name",
    async ({ schema }) => {
      definitionEditor.useActual = true;
      const body = (value: number) => ({
        type: "object",
        properties: {
          items: {
            type: "array",
            value: [
              {
                type: "integer",
                value: { type: "number", value: { ...schema, value } },
              },
            ],
          },
        },
      });
      const request = { method: "POST", path: "orders", body: body(0) };
      const saved = {
        ...resource,
        api_definition: {
          ...resource.api_definition,
          variables: { quantity: { value: 7 } },
          request,
        },
      };
      get.mockResolvedValue(saved);
      render(<ApiResourceScene resourceId="resource" />);
      fireEvent.click(await screen.findByRole("button", { name: "edit resource" }));
      fireEvent.click(await screen.findByRole("tab", { name: key("request") }));
      fireEvent.change(screen.getByRole("textbox", { name: "dataConnect.apiEditor.path" }), {
        target: { value: "orders-updated" },
      });
      const itemPath = "dataConnect.apiEditor.body.items[0]";
      const item = within(screen.getByRole("group", { name: itemPath }));
      const input = item.getByRole("textbox", {
        name: `${itemPath}.value.value dataConnect.apiEditor.fieldValue`,
      });
      fireEvent.change(input, { target: { value: "0.5" } });
      expect(input).toHaveAccessibleDescription("dataConnect.apiEditor.errors.bodyValue");
      fireEvent.change(input, { target: { value: "{{ quantity }}" } });
      expect(input).not.toHaveAttribute("aria-invalid");
      expect(item.queryByText("dataConnect.apiEditor.serialization")).not.toBeInTheDocument();
      fireEvent.change(input, { target: { value: "0.5" } });
      fireEvent.blur(input);
      const submit = screen.getByRole("button", { name: key("saveValidate") });
      fireEvent.click(submit);
      expect(await screen.findByText(key("errors.incomplete"))).toBeVisible();
      expect(save).not.toHaveBeenCalled();
      expect(input).toHaveAccessibleDescription("dataConnect.apiEditor.errors.bodyValue");

      fireEvent.change(input, { target: { value: "-7" } });
      expect(input).not.toHaveAttribute("aria-invalid");
      fireEvent.click(submit);
      await waitFor(() => expect(save).toHaveBeenCalledOnce());
      expect(save).toHaveBeenCalledWith(
        expect.objectContaining({
          api_definition: {
            ...saved.api_definition,
            request: { ...request, path: "orders-updated", body: body(-7) },
          },
        }),
        saved,
      );
    },
  );

  it("keeps the draft on a concurrency conflict and requires reload before another save", async () => {
    save.mockRejectedValueOnce({
      isAxiosError: true,
      response: {
        status: 409,
        data: { error_code: "VegaBackend.Resource.UpdateConflict", description: "Changed" },
      },
    });
    render(<ApiResourceScene resourceId="resource" />);
    await openEditor();
    fireEvent.change(screen.getByLabelText(key("name")), { target: { value: "Keep draft" } });
    fireEvent.click(screen.getByRole("button", { name: "common.save" }));
    await screen.findByText(key("conflict"));
    expect(screen.getByLabelText(key("name"))).toHaveValue("Keep draft");
    expect(screen.getByRole("button", { name: "common.save" })).toBeDisabled();
    get.mockResolvedValueOnce({ ...resource, name: "Reloaded Orders" });
    fireEvent.click(screen.getByRole("button", { name: "common.reload" }));
    expect(await screen.findByRole("heading", { name: "Reloaded Orders" })).toBeVisible();
    expect(screen.queryByText(key("conflict"))).not.toBeInTheDocument();
    await openEditor();
    expect(screen.getByLabelText(key("name"))).toHaveValue("Reloaded Orders");
  });

  it.each([false, true])(
    "confirms discarding a changed draft from the shared editor (edit=%s)",
    async (edit) => {
      const onBack = vi.fn();
      confirm.mockImplementationOnce(() => Promise.resolve(false));
      render(
        <ApiResourceScene
          catalogId={edit ? undefined : "catalog"}
          resourceId={edit ? "resource" : undefined}
          startInEditMode={edit}
          onBack={onBack}
        />,
      );
      const name = await screen.findByLabelText(key("name"));
      fireEvent.change(name, { target: { value: "Unsaved draft" } });
      const cancel = within(screen.getByRole("contentinfo")).getByRole("button", {
        name: "common.cancel",
      });
      fireEvent.click(cancel);
      expect(confirm).toHaveBeenCalledWith(
        expect.objectContaining({ title: "dataCatalog.viewEditor.discardTitle" }),
      );
      expect(onBack).not.toHaveBeenCalled();
      expect(name).toHaveValue("Unsaved draft");
      fireEvent.click(cancel);
      expect(onBack).toHaveBeenCalledOnce();
    },
  );

  it("respects effective resource permissions and makes unavailable editions non-operational", async () => {
    get.mockResolvedValueOnce({ ...resource, operations: ["view_detail", "query_data"] });
    const view = render(<ApiResourceScene resourceId="resource" />);
    expect(await screen.findByText(key("readOnly"))).toBeVisible();
    expect(screen.getByRole("button", { name: "edit resource" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "common.disable" })).toBeNull();
    expect(screen.queryByRole("button", { name: "common.delete" })).toBeNull();
    expect(screen.queryByRole("button", { name: "common.save" })).toBeNull();
    view.unmount();
    getConnector.mockResolvedValueOnce({ category: "api", enabled: true, available: false });
    render(<ApiResourceScene resourceId="resource" />);
    expect(await screen.findByText(key("unavailable"))).toBeVisible();
    expect(screen.getByRole("button", { name: "edit resource" })).toBeDisabled();
  });

  it("allows metadata under a disabled Catalog but blocks definition changes", async () => {
    getCatalog.mockResolvedValueOnce({ ...catalog, enabled: false, status: "disabled" });
    render(<ApiResourceScene resourceId="resource" />);
    await openEditor();
    fireEvent.change(screen.getByLabelText(key("name")), { target: { value: "Changed metadata" } });
    expect(screen.getByRole("button", { name: "common.save" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "edit definition" }));
    expect(screen.getByRole("button", { name: key("saveValidate") })).toBeDisabled();
  });

  it("preserves Resource inspection when Catalog details are forbidden", async () => {
    get.mockResolvedValueOnce({ ...resource, operations: ["view_detail"] });
    getCatalog.mockRejectedValueOnce({
      isAxiosError: true,
      response: { status: 403, data: { error_code: "Forbidden" } },
    });
    render(<ApiResourceScene resourceId="resource" />);
    expect(await screen.findByRole("heading", { name: "Orders" })).toBeVisible();
    expect(screen.getByRole("button", { name: "edit resource" })).toBeDisabled();
    expect(getConnector).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "common.save" })).toBeNull();
  });

  it("updates metadata and toggles with a direct modify grant, without offering deletion", async () => {
    get.mockResolvedValue({ ...resource, operations: ["view_detail", "modify"] });
    getCatalog.mockResolvedValue({ ...catalog, operations: ["view_detail"] });
    render(<ApiResourceScene resourceId="resource" />);
    await screen.findByRole("button", { name: "edit resource" });
    expect(screen.queryByRole("button", { name: "common.delete" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "common.disable" }));
    await waitFor(() => expect(toggle).toHaveBeenCalledWith("resource", false));
    await openEditor();
    fireEvent.change(screen.getByLabelText(key("name")), { target: { value: "New name" } });
    fireEvent.click(screen.getByRole("button", { name: "common.save" }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(
        expect.objectContaining({ name: "New name" }),
        expect.objectContaining({ id: "resource" }),
      ),
    );
  });

  it("allows a direct delete grant to delete even when Catalog details are forbidden", async () => {
    const deleted = vi.fn();
    get.mockResolvedValue({ ...resource, operations: ["view_detail", "delete"] });
    getCatalog.mockRejectedValue({
      isAxiosError: true,
      response: { status: 403, data: { error_code: "Forbidden" } },
    });
    render(<ApiResourceScene resourceId="resource" onDeleted={deleted} />);
    expect(await screen.findByRole("button", { name: "edit resource" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "common.disable" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "common.delete" }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith("resource", { skipErrorToast: true }));
    expect(deleted).toHaveBeenCalledWith("catalog");
  });

  it.each([
    [403, "Permission denied"],
    [409, "The resource is still referenced"],
  ])(
    "shows delete failures and keeps the confirmation open on HTTP %s",
    async (status, description) => {
      const deleted = vi.fn();
      const failure = { isAxiosError: true, response: { status, data: { description } } };
      remove.mockRejectedValueOnce(failure);
      confirm.mockImplementationOnce(() => undefined);
      render(<ApiResourceScene resourceId="resource" onDeleted={deleted} />);
      fireEvent.click(await screen.findByRole("button", { name: "common.delete" }));

      const { onOk } = confirm.mock.lastCall?.[0] as { onOk: () => Promise<void> };
      await expect(onOk()).rejects.toBe(failure);
      expect(messageError).toHaveBeenCalledOnce();
      expect(messageError).toHaveBeenCalledWith(description);
      expect(deleted).not.toHaveBeenCalled();
    },
  );
});
