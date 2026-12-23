/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { formatDateTime } from "@/framework/i18n/format";

import type { CatalogResource } from "@/modules/data-catalog/types/data-catalog";

import styles from "./ResourceDetailPanel.module.css";

const getCatalogResourceMock = vi.hoisted(() => vi.fn());
const updateCatalogResourceMock = vi.hoisted(() => vi.fn());
const messageMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
const editionMock = vi.hoisted(() => ({ value: "professional" }));
const writeTextToClipboardMock = vi.hoisted(() => vi.fn());

vi.mock("@/framework/compat/clipboard", () => ({
  writeTextToClipboard: writeTextToClipboardMock,
}));

vi.mock("@/framework/monaco/MonacoEditor", () => ({
  MonacoEditor: ({ fallback }: { fallback: ReactNode }) => fallback,
}));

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
    t: (key: string, options?: { count?: number; formattedCount?: number | string }) =>
      key === "dataCatalog.resource.estimatedRowCount" && typeof options?.count === "number"
        ? `estimated:${options?.formattedCount}`
        : key,
  }),
}));

vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({ message: messageMock }),
}));

vi.mock("@/modules/data-catalog/services/resource.service", () => ({
  getCatalogResource: getCatalogResourceMock,
  updateCatalogResource: updateCatalogResourceMock,
}));

import { ResourceDetailPanel } from "./ResourceDetailPanel";

const resource: CatalogResource = {
  catalogId: "catalog-1",
  localIndexStatus: "unavailable",
  category: "table",
  columnCount: 1,
  description: "",
  id: "resource-1",
  name: "orders",
  operations: ["modify", "query_data", "view_detail"],
  rowCount: 1,
  estimatedRowCount: 1,
  schemaName: "public",
  schema: [
    {
      name: "id",
      filterable: true,
      originalDescription: "Source order identifier",
      originalName: "source_order_id",
      originalType: "varchar(64)",
      type: "string",
    },
  ],
  sourceIdentifier: "orders",
  sourceMetadata: {
    foreignKeyCount: 1,
    indexCount: 2,
    objectType: "table",
    originalDescription: "Orders from the source database",
    originalName: "public.orders",
    primaryKeys: ["id"],
  },
  updateTime: "2026-08-11T00:00:00Z",
  expectedUpdateTime: 0,
};

describe("ResourceDetailPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    editionMock.value = "professional";
    getCatalogResourceMock.mockResolvedValue(null);
    updateCatalogResourceMock.mockResolvedValue(undefined);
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

  it("keeps long status messages compact in basic information", () => {
    const statusMessage = `Error 1105 (HY000): column metadata failed\n${"模拟堆栈".repeat(1500)}`;
    render(
      <MemoryRouter>
        <ResourceDetailPanel
          active
          canEdit={false}
          catalog={null}
          resource={{ ...resource, statusMessage }}
        />
      </MemoryRouter>,
    );
    const statusField = within(
      screen.getByText("dataCatalog.resource.statusMessage").parentElement!,
    );
    expect(statusField.getByText(/^Error 1105.*…$/)).toBeVisible();
    const toggle = statusField.getByText("dataCatalog.resourceWorkspace.showFullStatusMessage");
    const details = toggle.closest("details");
    expect(details).not.toHaveAttribute("open");
    fireEvent.click(toggle);
    expect(details).toHaveAttribute("open");
    expect(statusField.getByRole("region").textContent).toBe(statusMessage);
  });

  it("edits table basic information without submitting the field schema", async () => {
    render(
      <MemoryRouter>
        <ResourceDetailPanel
          active
          canEdit
          catalog={null}
          resource={{ ...resource, tags: ["orders"] }}
        />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.resource.editBasicInfo" }));
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: "dataCatalog.resource.basicName" }), {
      target: { value: " Order facts " },
    });
    fireEvent.change(screen.getByLabelText("dataCatalog.resource.description"), {
      target: { value: "Sales orders" },
    });
    const tags = screen.getByRole("combobox", { name: "dataCatalog.resource.tags" });
    fireEvent.keyDown(tags, { key: "Backspace" });
    fireEvent.click(screen.getByRole("button", { name: "common.save" }));
    await waitFor(() => expect(updateCatalogResourceMock).toHaveBeenCalledOnce());
    const input: unknown = updateCatalogResourceMock.mock.calls[0]?.[1];
    expect(input).toMatchObject({ name: "Order facts", description: "Sales orders", tags: [] });
    expect(input).not.toHaveProperty("schema");
  });

  it.each(["_legacy", "id"])(
    "updates only the Dataset description with the saved field %s",
    async (fieldName) => {
      render(
        <MemoryRouter>
          <ResourceDetailPanel
            active
            canEdit
            catalog={null}
            resource={{
              ...resource,
              category: "dataset",
              schema: [{ ...resource.schema[0], name: fieldName, originalName: fieldName }],
            }}
          />
        </MemoryRouter>,
      );
      fireEvent.click(screen.getByRole("button", { name: "dataCatalog.resource.editFields" }));
      fireEvent.change(screen.getByLabelText("dataCatalog.resource.description"), {
        target: { value: "Updated description" },
      });
      fireEvent.click(screen.getByRole("button", { name: "common.save" }));

      expect(updateCatalogResourceMock).toHaveBeenCalledOnce();
      const input: unknown = updateCatalogResourceMock.mock.calls[0]?.[1];
      expect(input).toMatchObject({ description: "Updated description" });
      expect(input).not.toHaveProperty("schema");
      await waitFor(() => expect(messageMock.success).toHaveBeenCalledWith("common.success"));
    },
  );

  it("edits and saves only the filtering switch while keeping the field in the schema", async () => {
    render(
      <MemoryRouter>
        <ResourceDetailPanel
          active
          canEdit
          catalog={null}
          resource={{ ...resource, tags: ["orders"] }}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText("dataCatalog.resource.filterableEnabled")).toBeTruthy();
    expect(screen.queryByRole("switch")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.resource.editSchemaFields" }));
    expect(screen.queryByRole("textbox", { name: "dataCatalog.resource.description" })).toBeNull();
    const toggle = screen.getByRole("switch", {
      name: "dataCatalog.resource.fieldFilterableLabel",
    });
    expect(toggle).toHaveAttribute("aria-checked", "true");
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole("button", { name: "common.save" }));
    await waitFor(() => expect(updateCatalogResourceMock).toHaveBeenCalledOnce());
    expect(updateCatalogResourceMock.mock.calls[0]?.[1]).toMatchObject({
      name: resource.name,
      description: resource.description,
      schema: [{ name: "id", filterable: false, originalName: "source_order_id" }],
      tags: ["orders"],
    });
  });

  it.each([
    { category: "table", editLabel: "editSchemaFields" },
    { category: "index", editLabel: "editFields" },
  ] as const)(
    "keeps the published $category field name and feature references",
    async ({ category, editLabel }) => {
      const schema: CatalogResource["schema"] = [
        { name: "historical-alias", originalName: "source_id", type: "string", filterable: true },
        {
          name: "label",
          originalName: "label_src",
          type: "text",
          filterable: false,
          features: [{ featureType: "keyword", refProperty: "historical-alias" }],
        },
      ];
      render(
        <MemoryRouter>
          <ResourceDetailPanel
            active
            canEdit
            catalog={null}
            resource={{ ...resource, category, schema, localIndexStatus: "available" }}
          />
        </MemoryRouter>,
      );
      fireEvent.click(screen.getByRole("button", { name: `dataCatalog.resource.${editLabel}` }));
      expect(
        screen.queryByRole("textbox", { name: "dataCatalog.resource.fieldNameLabel" }),
      ).toBeNull();
      expect(screen.getByText("historical-alias")).toBeVisible();
      fireEvent.click(
        screen.getAllByRole("switch", { name: "dataCatalog.resource.fieldFilterableLabel" })[0],
      );
      fireEvent.click(screen.getByRole("button", { name: "common.save" }));
      await waitFor(() => expect(updateCatalogResourceMock).toHaveBeenCalledOnce());
      expect(updateCatalogResourceMock.mock.calls[0]?.[1]).toMatchObject({
        schema: [
          { name: "historical-alias", originalName: "source_id", filterable: false },
          { ...schema[1] },
        ],
      });
    },
  );

  it.each(["_id", "_score"])("requires rediscovery when a saved field name is %s", (fieldName) => {
    render(
      <MemoryRouter>
        <ResourceDetailPanel
          active
          canEdit
          catalog={null}
          resource={{ ...resource, schema: [{ ...resource.schema[0], name: fieldName }] }}
        />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.resource.editSchemaFields" }));
    fireEvent.click(
      screen.getByRole("switch", { name: "dataCatalog.resource.fieldFilterableLabel" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "common.save" }));
    expect(messageMock.error).toHaveBeenCalledWith("dataCatalog.resource.fieldNameReserved");
    expect(updateCatalogResourceMock).not.toHaveBeenCalled();
  });

  it.each([
    { category: "table", editLabel: "editSchemaFields", originalName: undefined },
    { category: "index", editLabel: "editFields", originalName: "" },
  ] as const)(
    "requires rediscovery before editing $category fields without a source binding",
    ({ category, editLabel, originalName }) => {
      render(
        <MemoryRouter>
          <ResourceDetailPanel
            active
            canEdit
            catalog={null}
            resource={{
              ...resource,
              category,
              schema: [{ ...resource.schema[0], name: "raw.path", originalName }],
            }}
          />
        </MemoryRouter>,
      );
      fireEvent.click(screen.getByRole("button", { name: `dataCatalog.resource.${editLabel}` }));
      fireEvent.click(
        screen.getByRole("switch", { name: "dataCatalog.resource.fieldFilterableLabel" }),
      );
      fireEvent.click(screen.getByRole("button", { name: "common.save" }));
      expect(messageMock.error).toHaveBeenCalledWith("dataCatalog.resource.fieldBindingMissing");
      expect(updateCatalogResourceMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    { name: "raw.legacy-path", originalName: undefined },
    { name: "raw.legacy-path", originalName: "" },
    { name: "raw.legacy-path", originalName: "raw.legacy-path" },
    {
      name: "raw.legacy-path",
      originalName: "other.path",
      error: "datasetFieldBindingMismatch",
    },
    { name: "raw.path", originalName: "raw.path" },
    { name: "raw.path", originalName: "other.path", error: "datasetFieldBindingMismatch" },
    { name: "_vector", originalName: "_vector", builtIn: true },
    { name: "_vector", originalName: "_vector", builtIn: false, error: "invalidDatasetFieldName" },
  ])(
    "validates Dataset field $name with original name $originalName (built-in: $builtIn)",
    async ({ name, originalName, builtIn, error }) => {
      render(
        <MemoryRouter>
          <ResourceDetailPanel
            active
            canEdit
            catalog={null}
            resource={{
              ...resource,
              category: "dataset",
              builtIn,
              schema: [
                {
                  ...resource.schema[0],
                  name,
                  originalName,
                  type: name === "_vector" ? "vector" : "string",
                },
              ],
            }}
          />
        </MemoryRouter>,
      );
      fireEvent.click(screen.getByRole("button", { name: "dataCatalog.resource.editFields" }));
      fireEvent.click(
        screen.getByRole("switch", { name: "dataCatalog.resource.fieldFilterableLabel" }),
      );
      fireEvent.click(screen.getByRole("button", { name: "common.save" }));

      if (error) {
        expect(messageMock.error).toHaveBeenCalledWith(`dataCatalog.resource.${error}`);
        expect(updateCatalogResourceMock).not.toHaveBeenCalled();
      } else {
        await waitFor(() => expect(updateCatalogResourceMock).toHaveBeenCalledOnce());
        expect(updateCatalogResourceMock.mock.calls[0]?.[1]).toMatchObject({
          schema: [{ name, filterable: false }],
        });
      }
    },
  );

  it.each(["string", "json"])(
    "allows editing a previously stored %s parent and child path",
    async (type) => {
      render(
        <MemoryRouter>
          <ResourceDetailPanel
            active
            canEdit
            catalog={null}
            resource={{
              ...resource,
              category: "dataset",
              schema: [
                { name: "profile", type, filterable: false },
                { name: "profile.city", type: "string", filterable: true },
              ],
            }}
          />
        </MemoryRouter>,
      );
      fireEvent.click(screen.getByRole("button", { name: "dataCatalog.resource.editFields" }));
      fireEvent.click(
        screen.getAllByRole("switch", { name: "dataCatalog.resource.fieldFilterableLabel" })[1],
      );
      fireEvent.click(screen.getByRole("button", { name: "common.save" }));

      await waitFor(() => expect(updateCatalogResourceMock).toHaveBeenCalledOnce());
      expect(updateCatalogResourceMock.mock.calls[0]?.[1]).toMatchObject({
        schema: [
          { name: "profile", filterable: false },
          { name: "profile.city", filterable: false },
        ],
      });
    },
  );

  it.each(["binary", "other", "json", "point", "shape", "ip", "future_type"])(
    "disables enabling %s fields and explains the restriction",
    async (type) => {
      render(
        <MemoryRouter>
          <ResourceDetailPanel
            active
            canEdit
            catalog={null}
            resource={{
              ...resource,
              schema: [{ ...resource.schema[0], type, filterable: false }],
            }}
          />
        </MemoryRouter>,
      );
      fireEvent.click(
        screen.getByRole("button", { name: "dataCatalog.resource.editSchemaFields" }),
      );
      const toggle = screen.getByRole("switch");
      expect(toggle).toBeDisabled();
      fireEvent.mouseEnter(toggle.parentElement!);
      expect(await screen.findByRole("tooltip")).toHaveTextContent(
        "dataCatalog.resource.filterableTypeUnsupported",
      );
    },
  );

  it("allows enabling supported fields that are explicitly disabled", async () => {
    render(
      <MemoryRouter>
        <ResourceDetailPanel
          active
          canEdit
          catalog={null}
          resource={{
            ...resource,
            schema: [{ ...resource.schema[0], filterable: false }],
          }}
        />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.resource.editSchemaFields" }));
    expect(screen.getByRole("switch")).not.toBeDisabled();
    fireEvent.click(screen.getByRole("switch"));
    fireEvent.click(screen.getByRole("button", { name: "common.save" }));
    await waitFor(() => expect(updateCatalogResourceMock).toHaveBeenCalledOnce());
    expect(updateCatalogResourceMock.mock.calls[0]?.[1]).toMatchObject({
      schema: [{ filterable: true }],
    });
  });

  it.each(["binary", "ip"])(
    "rejects unsupported enabled %s history on save and allows turning it off",
    async (type) => {
      render(
        <MemoryRouter>
          <ResourceDetailPanel
            active
            canEdit
            catalog={null}
            resource={{
              ...resource,
              schema: [{ ...resource.schema[0], type, filterable: true }],
            }}
          />
        </MemoryRouter>,
      );
      fireEvent.click(
        screen.getByRole("button", { name: "dataCatalog.resource.editSchemaFields" }),
      );
      fireEvent.change(
        screen.getByRole("textbox", { name: "dataCatalog.resource.fieldDescriptionLabel" }),
        {
          target: { value: "new field description" },
        },
      );
      fireEvent.click(screen.getByRole("button", { name: "common.save" }));
      await waitFor(() =>
        expect(messageMock.error).toHaveBeenCalledWith(
          "dataCatalog.resource.unsupportedFilterableField",
        ),
      );
      expect(updateCatalogResourceMock).not.toHaveBeenCalled();
      const toggle = screen.getByRole("switch");
      expect(toggle).not.toBeDisabled();
      fireEvent.click(toggle);
      expect(toggle).toBeDisabled();
      fireEvent.click(screen.getByRole("button", { name: "common.save" }));
      await waitFor(() => expect(updateCatalogResourceMock).toHaveBeenCalledOnce());
      expect(updateCatalogResourceMock.mock.calls[0]?.[1]).toMatchObject({
        schema: [{ filterable: false }],
      });
    },
  );

  it("restores the filtering switch when editing is cancelled", () => {
    render(
      <MemoryRouter>
        <ResourceDetailPanel active canEdit catalog={null} resource={resource} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.resource.editSchemaFields" }));
    fireEvent.click(screen.getByRole("switch"));
    fireEvent.click(screen.getByRole("button", { name: "common.cancel" }));
    expect(screen.getByText("dataCatalog.resource.filterableEnabled")).toBeTruthy();
    expect(updateCatalogResourceMock).not.toHaveBeenCalled();
  });

  it("renders the refreshed resource supplied by the workspace without another request", async () => {
    const latestResource = { ...resource, name: "Orders" };

    const { rerender } = render(
      <MemoryRouter>
        <ResourceDetailPanel active={false} canEdit={false} catalog={null} resource={resource} />
      </MemoryRouter>,
    );

    await act(async () => {});

    rerender(
      <MemoryRouter>
        <ResourceDetailPanel active canEdit={false} catalog={null} resource={latestResource} />
      </MemoryRouter>,
    );

    expect(await screen.findByText("Orders")).toBeTruthy();
    expect(getCatalogResourceMock).not.toHaveBeenCalled();
  });

  it.each(["before save", "during save"])(
    "keeps the field draft when a resource refresh arrives %s",
    async (when) => {
      const current = { ...resource, expectedUpdateTime: 100 };
      const latest = {
        ...current,
        schema: [{ ...current.schema[0], displayName: "Updated order ID" }],
        expectedUpdateTime: 200,
      };
      const onResourceRefreshed = vi.fn();
      const panel = (value: CatalogResource) => (
        <MemoryRouter>
          <ResourceDetailPanel
            active
            canEdit
            catalog={null}
            onResourceRefreshed={onResourceRefreshed}
            resource={value}
          />
        </MemoryRouter>
      );
      const { rerender } = render(panel(current));
      fireEvent.click(
        screen.getByRole("button", { name: "dataCatalog.resource.editSchemaFields" }),
      );
      fireEvent.click(screen.getByRole("switch"));
      const save = screen.getByRole("button", { name: "common.save" });
      const cancel = screen.getByRole("button", { name: "common.cancel" });

      if (when === "during save") {
        updateCatalogResourceMock.mockRejectedValueOnce({
          isAxiosError: true,
          response: { status: 409 },
        });
        fireEvent.click(save);
      }
      rerender(panel(latest));

      expect(screen.getByRole("switch")).toHaveAttribute("aria-checked", "false");
      expect(screen.getByText("dataCatalog.resource.updatedWhileEditing")).toBeVisible();
      if (when === "before save") {
        expect(save).toBeDisabled();
        fireEvent.click(save);
        expect(updateCatalogResourceMock).not.toHaveBeenCalled();
      } else {
        await waitFor(() => expect(cancel).toBeEnabled());
        expect(messageMock.error).toHaveBeenCalled();
        expect(updateCatalogResourceMock).toHaveBeenCalledWith(
          current.id,
          expect.objectContaining({
            expectedUpdateTime: current.expectedUpdateTime,
            schema: [expect.objectContaining({ filterable: false })],
          }),
        );
        expect(getCatalogResourceMock).not.toHaveBeenCalled();
        expect(screen.getByRole("switch")).toHaveAttribute("aria-checked", "false");
        expect(save).toBeDisabled();
      }
      fireEvent.click(cancel);
      expect(await screen.findByText("Updated order ID")).toBeVisible();
      expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    },
  );

  it("does not place the tag space inside a paragraph", async () => {
    render(
      <MemoryRouter>
        <ResourceDetailPanel
          active
          canEdit={false}
          catalog={null}
          resource={{ ...resource, tags: ["index"] }}
        />
      </MemoryRouter>,
    );

    const tag = await screen.findByText("index");
    expect(tag.closest(".ant-space")?.parentElement?.tagName).not.toBe("P");
  });

  it("keeps zero estimated row counts visible and exposes copy actions for identifiers", () => {
    render(
      <MemoryRouter>
        <ResourceDetailPanel
          active
          canEdit={false}
          catalog={null}
          resource={{ ...resource, rowCount: null, estimatedRowCount: 0 }}
        />
      </MemoryRouter>,
    );

    expect(screen.getAllByText("estimated:0")).toHaveLength(2);
    expect(screen.queryByText(resource.updateTime)).toBeNull();
    expect(screen.getAllByRole("button", { name: "dataCatalog.resource.copyValue" })).toHaveLength(
      3,
    );
  });

  it("shows unknown collection times without substituting update_time", () => {
    render(
      <MemoryRouter>
        <ResourceDetailPanel active canEdit={false} catalog={null} resource={resource} />
      </MemoryRouter>,
    );
    expect(screen.getAllByText("dataCatalog.resource.unknownTime")).toHaveLength(3);
    expect(screen.queryByText(resource.updateTime)).toBeNull();
  });

  it.each([undefined, 1720000001000])(
    "shows Dataset row count time %s without source discovery fields",
    (rowCountTime) => {
      render(
        <MemoryRouter>
          <ResourceDetailPanel
            active
            canEdit={false}
            catalog={null}
            resource={{ ...resource, category: "dataset", rowCount: 0, rowCountTime }}
          />
        </MemoryRouter>,
      );
      for (const field of ["discoverStatus", "resourceStatus", "statusMessage"]) {
        expect(screen.queryByText(`dataCatalog.resource.${field}`)).toBeNull();
      }
      const basicInfo = within(
        screen.getByText("dataCatalog.resource.category").parentElement!.parentElement!,
      );
      const cells = ["sourceIdentifier", "fieldCount", "rowCount", "rowCountTime"].map(
        (field) => basicInfo.getByText(`dataCatalog.resource.${field}`).parentElement!,
      );
      cells.forEach((cell, index) => {
        expect(cell).toHaveClass(styles.basicInfoQuarter);
        if (index > 0) expect(cells[index - 1].nextElementSibling).toBe(cell);
      });
      expect(within(cells[2]).getByText("0")).toBeTruthy();
      expect(
        within(cells[3]).getByText(
          rowCountTime ? formatDateTime(rowCountTime) : "dataCatalog.resource.unknownTime",
        ),
      ).toBeTruthy();
      expect(screen.queryByText("dataCatalog.resource.lastDiscoverTime")).toBeNull();
    },
  );

  it.each(["table", "index"] as const)(
    "shows separate discovery and exact count collection times for %s",
    (category) => {
      render(
        <MemoryRouter>
          <ResourceDetailPanel
            active
            canEdit={false}
            catalog={null}
            resource={{
              ...resource,
              category,
              rowCount: 0,
              lastDiscoverTime: 1720000000000,
              rowCountTime: 1720000001000,
            }}
          />
        </MemoryRouter>,
      );
      const basicInfo = within(
        screen.getByText("dataCatalog.resource.category").parentElement!.parentElement!,
      );
      for (const fields of [
        ["category", "enabledStatus", "discoverStatus", "lastDiscoverTime"],
        ["sourceIdentifier", "fieldCount", "rowCount", "rowCountTime"],
      ]) {
        const cells = fields.map(
          (field) => basicInfo.getByText(`dataCatalog.resource.${field}`).parentElement!,
        );
        cells.forEach((cell, index) => {
          expect(cell).toHaveClass(styles.basicInfoQuarter);
          if (index > 0) expect(cells[index - 1].nextElementSibling).toBe(cell);
        });
      }
      for (const field of ["discoverStatus", "resourceStatus", "statusMessage"]) {
        expect(screen.getByText(`dataCatalog.resource.${field}`)).toBeTruthy();
      }
      expect(screen.getByText("dataCatalog.resource.lastDiscoverTime")).toBeTruthy();
      expect(basicInfo.getByText("dataCatalog.resource.rowCountTime")).toBeTruthy();
      expect(screen.queryByText("dataCatalog.resource.unknownTime")).toBeNull();
    },
  );

  it("shows an exact zero row count without the estimate prefix", () => {
    render(
      <MemoryRouter>
        <ResourceDetailPanel
          active
          canEdit={false}
          catalog={null}
          resource={{ ...resource, rowCount: 0, estimatedRowCount: null }}
        />
      </MemoryRouter>,
    );

    expect(screen.getAllByText("0")).toHaveLength(2);
    expect(screen.queryByText("estimated:0")).toBeNull();
  });

  it("shows an exact row count without the estimate prefix", () => {
    render(
      <MemoryRouter>
        <ResourceDetailPanel
          active
          canEdit={false}
          catalog={null}
          resource={{ ...resource, rowCount: 42, estimatedRowCount: 41 }}
        />
      </MemoryRouter>,
    );

    expect(screen.getAllByText("42")).toHaveLength(2);
    expect(screen.queryByText("estimated:41")).toBeNull();
  });

  it("preserves a large estimated row count and shows a placeholder when both counts are absent", () => {
    const largeCount = "9007199254740993";
    const { rerender } = render(
      <MemoryRouter>
        <ResourceDetailPanel
          active
          canEdit={false}
          catalog={null}
          resource={{ ...resource, rowCount: null, estimatedRowCount: largeCount }}
        />
      </MemoryRouter>,
    );

    expect(screen.getAllByText(`estimated:${largeCount}`)).toHaveLength(2);

    rerender(
      <MemoryRouter>
        <ResourceDetailPanel
          active
          canEdit={false}
          catalog={null}
          resource={{ ...resource, rowCount: null, estimatedRowCount: null }}
        />
      </MemoryRouter>,
    );

    const rowCountLabels = screen.getAllByText("dataCatalog.resource.rowCount");
    expect(rowCountLabels).toHaveLength(2);
    rowCountLabels.forEach((label) => {
      expect(label.parentElement?.textContent).toBe("dataCatalog.resource.rowCount-");
    });
  });

  it("shows the original source metadata for each field", () => {
    render(
      <MemoryRouter>
        <ResourceDetailPanel active canEdit={false} catalog={null} resource={resource} />
      </MemoryRouter>,
    );

    expect(screen.getByText("source_order_id")).toBeTruthy();
    expect(screen.getByText("varchar(64)")).toBeTruthy();
    expect(screen.getByText("Source order identifier")).toBeTruthy();
  });

  it("shows the original source metadata for the resource", () => {
    const describedResource = { ...resource, description: "A long resource description" };
    render(
      <MemoryRouter>
        <ResourceDetailPanel active canEdit={false} catalog={null} resource={describedResource} />
      </MemoryRouter>,
    );

    expect(screen.getByTitle("A long resource description")).toBeTruthy();
    expect(screen.getByText("public.orders")).toBeTruthy();
    expect(screen.getByTitle("Orders from the source database")).toBeTruthy();
    expect(
      screen.getByText("dataCatalog.resource.schemaName").parentElement?.textContent,
    ).toContain("public");
    expect(
      screen.getByText("dataCatalog.resource.sourceIndexCount").parentElement?.textContent,
    ).toContain("2");
    expect(
      screen.getByText("dataCatalog.resource.sourceForeignKeyCount").parentElement?.textContent,
    ).toContain("1");
  });

  it.each(["table", "index"] as const)("places the %s estimate in source metadata", (category) => {
    render(
      <MemoryRouter>
        <ResourceDetailPanel
          active
          canEdit={false}
          catalog={null}
          resource={{ ...resource, category, estimatedRowCount: 0 }}
        />
      </MemoryRouter>,
    );
    const sourceMetadata = screen.getByText("dataCatalog.resource.sourceMetadata").parentElement!;
    const cells = [
      "fieldCount",
      "sourceIndexCount",
      "sourceForeignKeyCount",
      "estimatedRowCountLabel",
      "rowCount",
      "rowCountTime",
    ].map(
      (field) => within(sourceMetadata).getByText(`dataCatalog.resource.${field}`).parentElement!,
    );
    cells.forEach((cell, index) => {
      expect(cell).toHaveClass(styles.basicInfoItem);
      expect(cell).not.toHaveClass(styles.basicInfoQuarter);
      expect(cell).not.toHaveClass(styles.basicInfoHalf);
      expect(cell).not.toHaveClass(styles.basicInfoSpanTwo);
      if (index > 0) expect(cells[index - 1].nextElementSibling).toBe(cell);
    });
    const estimate = within(sourceMetadata).getByText(
      "dataCatalog.resource.estimatedRowCountLabel",
    ).parentElement!;
    expect(within(estimate).getByText("0")).toBeTruthy();
    const basicInfo = screen.getByText("dataCatalog.resource.category").parentElement!
      .parentElement!;
    expect(within(basicInfo).queryByText("dataCatalog.resource.estimatedRowCountLabel")).toBeNull();
  });

  it("does not show source metadata for a dataset", () => {
    render(
      <MemoryRouter>
        <ResourceDetailPanel
          active
          canEdit={false}
          catalog={null}
          resource={{ ...resource, category: "dataset" }}
        />
      </MemoryRouter>,
    );

    expect(screen.queryByText("dataCatalog.resource.sourceMetadata")).toBeNull();
    expect(screen.queryByText("dataCatalog.resource.schemaName")).toBeNull();
  });

  it("keeps a resource read-only when its parent catalog cannot modify resources", () => {
    render(
      <MemoryRouter>
        <ResourceDetailPanel
          active
          canEdit={false}
          catalog={null}
          resource={{ ...resource, operations: ["view_detail"] }}
        />
      </MemoryRouter>,
    );

    expect(
      screen.queryByRole("button", { name: "dataCatalog.resource.editSchemaFields" }),
    ).toBeNull();
  });

  it("shows logic view details without the unsupported generic edit action", () => {
    render(
      <MemoryRouter>
        <ResourceDetailPanel
          active
          canEdit
          catalog={null}
          resource={{ ...resource, category: "logical_view", lastDiscoverStatus: "updated" }}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText("dataCatalog.categories.logical_view")).toBeTruthy();
    expect(
      screen.getByText("dataCatalog.categories.logical_view").parentElement?.className,
    ).toContain("basicInfoHalf");
    expect(
      screen.getByText("dataCatalog.resource.enabledStatus").parentElement?.className,
    ).toContain("basicInfoHalf");
    expect(screen.queryByText("dataCatalog.resource.resourceStatus")).toBeNull();
    expect(screen.queryByText("dataCatalog.resource.statusMessage")).toBeNull();
    expect(screen.queryByText("dataCatalog.resource.indexState")).toBeNull();
    expect(screen.queryByText("dataCatalog.resource.indexName")).toBeNull();
    expect(screen.queryByText("dataCatalog.resource.discoverStatus")).toBeNull();
    expect(screen.queryByText("dataCatalog.discoverStatuses.updated")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "dataCatalog.resource.editSchemaFields" }),
    ).toBeNull();
    expect(screen.getByText("dataCatalog.resource.logicalViewReadOnly")).toBeTruthy();
    const dataSources = screen.getByRole("heading", {
      name: "dataCatalog.resource.viewDataSources",
    }).parentElement!;
    expect(within(dataSources).getByText("dataCatalog.resource.viewSourcesEmpty")).toBeVisible();
    for (const label of [
      "originalName",
      "sourceObjectType",
      "originalDescription",
      "schemaName",
      "sourcePrimaryKeys",
      "fieldCount",
      "rowCount",
      "sourceIndexCount",
      "sourceForeignKeyCount",
    ]) {
      expect(within(dataSources).queryByText(`dataCatalog.resource.${label}`)).toBeNull();
    }
  });

  it("lists the derived view's data source and places its filter after fields", () => {
    render(
      <MemoryRouter>
        <ResourceDetailPanel
          active
          canEdit
          catalog={null}
          resource={{
            ...resource,
            category: "logical_view",
            logicalType: "derived",
            logicalViewDefinition: {
              sourceResourceId: "source-orders",
              filterCondition: {
                operation: "and",
                sub_conditions: [
                  { field: "amount", operation: ">", value: 1000 },
                  {
                    operation: "or",
                    sub_conditions: [
                      { field: "id", operation: "==", value: 1 },
                      { field: "id", operation: "==", value: 2 },
                    ],
                  },
                ],
              },
            },
          }}
        />
      </MemoryRouter>,
    );

    expect(screen.queryByText("dataCatalog.resource.viewDefinition")).toBeNull();
    expect(screen.getByRole("button", { name: "dataCatalog.viewEditor.edit" })).toBeTruthy();
    const dataSources = screen.getByRole("heading", {
      name: "dataCatalog.resource.viewDataSources",
    }).parentElement!;
    const source = within(within(dataSources).getByRole("listitem"));
    expect(source.getByRole("link", { name: "source-orders" })).toHaveAttribute(
      "href",
      "/data-catalog/resource/source-orders",
    );
    expect(source.getAllByText("source-orders")).toHaveLength(1);
    expect(source.getByRole("button", { name: "dataCatalog.resource.copyValue" })).toBeVisible();
    const filterHeading = screen.getByText("dataCatalog.resource.viewFixedFilter");
    const fieldsHeading = screen.getByText("dataCatalog.resource.schemaSection");
    expect(filterHeading.parentElement).not.toBe(fieldsHeading.parentElement);
    expect(
      fieldsHeading.compareDocumentPosition(filterHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const filterCard = within(filterHeading.parentElement!);
    expect(filterCard.getByText("dataCatalog.filter.and")).toBeTruthy();
    expect(filterCard.getByText("dataCatalog.filter.or")).toBeTruthy();
    expect(filterCard.getAllByText("amount")).toHaveLength(2);
    expect(filterCard.getByText(">")).toBeTruthy();
    expect(filterCard.getByText("1000")).toBeTruthy();
    expect(filterCard.queryByRole("textbox")).toBeNull();
    expect(filterCard.queryByRole("button")).toBeNull();
  });

  it("keeps supported detail conditions visible beside incompatible nested JSON", () => {
    const incompatible = { field: "id", operation: "custom", extra: { preserved: true } };
    render(
      <MemoryRouter>
        <ResourceDetailPanel
          active
          canEdit
          catalog={null}
          resource={{
            ...resource,
            category: "logical_view",
            logicalType: "derived",
            logicalViewDefinition: {
              sourceResourceId: "source-orders",
              filterCondition: {
                operation: "and",
                sub_conditions: [
                  { field: "amount", operation: ">", value: 1000 },
                  {
                    operation: "or",
                    sub_conditions: [incompatible, { field: "id", operation: "not_null" }],
                  },
                ],
              },
            },
          }}
        />
      </MemoryRouter>,
    );
    const card = within(screen.getByText("dataCatalog.resource.viewFixedFilter").parentElement!);
    expect(card.getByText("1000")).toBeTruthy();
    expect(card.getByText("dataCatalog.filter.and")).toBeTruthy();
    expect(card.getByText("dataCatalog.filter.or")).toBeTruthy();
    expect(card.getByText("not_null")).toBeTruthy();
    expect(card.getByRole("textbox", { name: "dataCatalog.filter.unsupportedNode" })).toHaveValue(
      JSON.stringify(incompatible, null, 2),
    );
    expect(card.queryByRole("button", { name: "dataCatalog.filter.removeUnsupported" })).toBeNull();
    expect(card.getByRole("button", { name: "dataCatalog.filter.expandJSON" })).toBeTruthy();
  });

  it.each([
    { category: "index", localIndexStatus: "unavailable", localIndexName: undefined },
    { category: "table", localIndexStatus: "available", localIndexName: "idx_orders" },
    { category: "table", localIndexStatus: "readonly", localIndexName: "idx_orders" },
  ] as const)(
    "uses the index channel to show a legacy before condition for $category $localIndexStatus",
    async (sourceState) => {
      const filter = { field: "at", operation: "before", value: [3, "2026-10-30T00:00:00Z"] };
      getCatalogResourceMock.mockResolvedValue({
        ...resource,
        ...sourceState,
        id: "source-orders",
        schema: [{ name: "at", displayName: "Order Time", type: "datetime" }],
      });
      render(
        <MemoryRouter>
          <ResourceDetailPanel
            active
            canEdit={false}
            catalog={null}
            resource={{
              ...resource,
              category: "logical_view",
              logicalType: "derived",
              logicalViewDefinition: { sourceResourceId: "source-orders", filterCondition: filter },
            }}
          />
        </MemoryRouter>,
      );
      expect(
        await screen.findByText("dataCatalog.filter.unsupportedReasons.legacyCondition"),
      ).toBeTruthy();
      expect(
        screen.getByRole("textbox", { name: "dataCatalog.filter.unsupportedNode" }),
      ).toHaveValue(JSON.stringify(filter, null, 2));
    },
  );

  it("keeps a current before condition readable on the index channel", async () => {
    getCatalogResourceMock.mockResolvedValue({
      ...resource,
      id: "source-orders",
      category: "index",
      schema: [{ name: "at", displayName: "Order Time", type: "datetime" }],
    });
    render(
      <MemoryRouter>
        <ResourceDetailPanel
          active
          canEdit={false}
          catalog={null}
          resource={{
            ...resource,
            category: "logical_view",
            logicalType: "derived",
            logicalViewDefinition: {
              sourceResourceId: "source-orders",
              filterCondition: {
                field: "at",
                operation: "before",
                value: [3, "week"],
              },
            },
          }}
        />
      </MemoryRouter>,
    );
    expect(await screen.findByText("Order Time")).toBeTruthy();
    const card = within(screen.getByText("dataCatalog.resource.viewFixedFilter").parentElement!);
    expect(card.getByText("before")).toBeTruthy();
    expect(card.queryByRole("textbox")).toBeNull();
  });

  it("uses source schema labels for fixed filters on hidden source fields", async () => {
    getCatalogResourceMock.mockResolvedValue({
      ...resource,
      id: "source-orders",
      schema: [{ name: "internal_score", displayName: "Source Score", type: "integer" }],
    });
    render(
      <MemoryRouter>
        <ResourceDetailPanel
          active
          canEdit={false}
          catalog={null}
          resource={{
            ...resource,
            category: "logical_view",
            logicalType: "derived",
            schema: [{ name: "score_alias", displayName: "Output Score", type: "string" }],
            logicalViewDefinition: {
              sourceResourceId: "source-orders",
              filterCondition: { field: "internal_score", operation: ">", value: 10 },
            },
          }}
        />
      </MemoryRouter>,
    );
    const filterCard = screen.getByText("dataCatalog.resource.viewFixedFilter").parentElement!;
    expect(await within(filterCard).findByText("Source Score")).toBeTruthy();
    expect(within(filterCard).getByText("internal_score")).toBeTruthy();
    expect(within(filterCard).queryByText("Output Score")).toBeNull();
  });

  it("keeps discovery status visible for a table", () => {
    render(
      <MemoryRouter>
        <ResourceDetailPanel
          active
          canEdit={false}
          catalog={null}
          resource={{ ...resource, lastDiscoverStatus: "updated" }}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText("dataCatalog.resource.discoverStatus")).toBeTruthy();
    expect(screen.getByText("dataCatalog.discoverStatuses.updated")).toBeTruthy();
  });

  it("keeps the draft when the conflict readback is first to see the rescan", async () => {
    const latestResource: CatalogResource = {
      ...resource,
      description: "server description",
      expectedUpdateTime: 200,
      lastDiscoverTime: 20,
      localIndexStatus: "stale",
    };
    const onResourceRefreshed = vi.fn();
    updateCatalogResourceMock.mockRejectedValue({
      isAxiosError: true,
      response: { status: 409 },
    });
    getCatalogResourceMock.mockResolvedValue(latestResource);

    const { container } = render(
      <MemoryRouter>
        <ResourceDetailPanel
          active
          canEdit
          catalog={null}
          onResourceRefreshed={onResourceRefreshed}
          resource={{
            ...resource,
            expectedUpdateTime: 100,
            lastDiscoverTime: 10,
            localIndexStatus: "available",
          }}
        />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "dataCatalog.resource.editBasicInfo" }));
    const descriptionInput = container.querySelector("textarea");
    if (!descriptionInput) {
      throw new Error("resource description input not found");
    }
    fireEvent.change(descriptionInput, {
      target: { value: "local description" },
    });
    const save = screen.getByRole("button", { name: "common.save" });
    fireEvent.click(save);

    await waitFor(() => {
      expect(onResourceRefreshed).toHaveBeenCalledWith(latestResource);
    });
    expect(getCatalogResourceMock).toHaveBeenCalledWith(resource.id);
    expect(updateCatalogResourceMock).toHaveBeenCalledWith(
      resource.id,
      expect.objectContaining({ expectedUpdateTime: 100, description: "local description" }),
    );
    expect(screen.getByDisplayValue("local description")).toBeVisible();
    expect(screen.getByText("dataCatalog.resource.updatedWhileEditing")).toBeVisible();
    expect(save).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "common.cancel" }));
    expect(await screen.findByText("server description")).toBeTruthy();
  });

  it("lists source names with their copyable IDs and keeps unreadable sources visible", () => {
    render(
      <MemoryRouter>
        <ResourceDetailPanel
          active
          canEdit={false}
          catalog={null}
          resource={{
            ...resource,
            category: "logical_view",
            logicalType: "query",
            logicalViewDefinition: {
              queryFormat: "sql",
              query: "SELECT o.id FROM {{orders}} o JOIN {{customers}} c ON o.id = c.id",
            },
            sourceResources: [{ id: "orders", name: "Renamed orders" }, { id: "customers" }],
          }}
        />
      </MemoryRouter>,
    );
    const dataSources = screen.getByRole("heading", {
      name: "dataCatalog.resource.viewDataSources",
    }).parentElement!;
    const sourceList = within(dataSources).getByRole("list");
    const items = within(sourceList).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    const orders = within(items[0]);
    expect(orders.getByRole("link", { name: "Renamed orders" })).toHaveAttribute(
      "href",
      "/data-catalog/resource/orders",
    );
    expect(orders.getByText("orders", { selector: "code" })).toBeVisible();
    fireEvent.click(orders.getByRole("button", { name: "dataCatalog.resource.copyValue" }));
    expect(writeTextToClipboardMock).toHaveBeenCalledWith("orders");
    const customers = within(items[1]);
    expect(customers.getByText("customers", { selector: "code" })).toBeVisible();
    expect(customers.queryByRole("link")).not.toBeInTheDocument();
    expect(customers.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "dataCatalog.viewEditor.edit" })).toBeVisible();
    expect(screen.queryByText("dataCatalog.resource.viewFixedFilter")).not.toBeInTheDocument();
    expect(getCatalogResourceMock).not.toHaveBeenCalled();
  });

  it("renders JOIN sources, keys, projections, and scoped filters without a definition text box", () => {
    render(
      <MemoryRouter>
        <ResourceDetailPanel
          active
          canEdit={false}
          catalog={null}
          resource={{
            ...resource,
            category: "logical_view",
            logicalType: "composite",
            sourceResources: [{ id: "orders", name: "Orders" }, { id: "customers" }],
            logicalViewDefinition: {
              composite: {
                id: "orders-join",
                type: "left_join",
                left: {
                  id: "left",
                  type: "resource",
                  resource_id: "orders",
                  columns: [{ source_field: "id", output_field: "order_id" }],
                },
                right: {
                  id: "right",
                  type: "resource",
                  resource_id: "customers",
                  columns: [{ source_field: "name", output_field: "customer_name" }],
                  filter_condition: { field: "enabled", operation: "==", value: true },
                },
                on: [{ left_field: "buyer_id", right_field: "customer_id" }],
                filter_condition: { field: "order_id", operation: ">", value: 7 },
              },
            },
          }}
        />
      </MemoryRouter>,
    );
    const config = "dataCatalog.viewEditor.composite";
    const detail = within(screen.getByRole("region", { name: `${config}.definition` }));
    expect(detail.getByText("LEFT JOIN")).toBeVisible();
    expect(detail.queryByRole("textbox")).not.toBeInTheDocument();
    const sources = within(
      detail.getByRole("list", { name: "dataCatalog.resource.viewDataSources" }),
    );
    const [left, right] = sources.getAllByRole("listitem");
    expect(within(left).getByRole("link", { name: "Orders" })).toHaveAttribute(
      "href",
      "/data-catalog/resource/orders",
    );
    fireEvent.click(within(left).getByRole("button", { name: "dataCatalog.resource.copyValue" }));
    expect(writeTextToClipboardMock).toHaveBeenCalledWith("orders");
    expect(within(right).getByText("customers", { selector: "code" })).toBeVisible();
    expect(within(right).queryByRole("link")).not.toBeInTheDocument();
    fireEvent.click(within(right).getByText(`${config}.sourceFilter`));
    expect(within(right).getAllByText("enabled")[0]).toBeVisible();

    const keys = within(detail.getByRole("table", { name: `${config}.joinKeys` }));
    expect(keys.getByRole("row", { name: "buyer_id = customer_id" })).toBeVisible();
    const mapping = within(detail.getByRole("table", { name: `${config}.outputMappings` }));
    expect(mapping.getAllByRole("rowheader").map((cell) => cell.textContent)).toEqual([
      "order_id",
      "customer_name",
    ]);
    fireEvent.click(detail.getByText(`${config}.resultFilter`));
    expect(detail.getByText("7")).toBeVisible();
  });

  it("aligns UNION fields by position across multiple source branches", () => {
    const inputs = ["orders", "archive", "recent"].map((resourceId, index) => ({
      id: `node-${index + 1}`,
      type: "resource" as const,
      resource_id: resourceId,
      columns: [{ source_field: `${resourceId}_id`, output_field: "order_id" }],
    }));

    render(
      <MemoryRouter>
        <ResourceDetailPanel
          active
          canEdit={false}
          catalog={null}
          resource={{
            ...resource,
            category: "logical_view",
            logicalType: "composite",
            logicalViewDefinition: { composite: { id: "union", type: "union_all", inputs } },
          }}
        />
      </MemoryRouter>,
    );
    const config = "dataCatalog.viewEditor.composite";
    const detail = within(screen.getByRole("region", { name: `${config}.definition` }));
    expect(detail.getByText("UNION ALL")).toBeVisible();
    const table = within(detail.getByRole("table", { name: `${config}.outputMappings` }));
    expect(table.getAllByRole("columnheader")).toHaveLength(4);
    const row = table.getByRole("row", { name: "order_id orders_id archive_id recent_id" });
    expect(
      within(row)
        .getAllByRole("cell")
        .map((cell) => cell.textContent),
    ).toEqual(["orders_id", "archive_id", "recent_id"]);
    expect(detail.queryByRole("table", { name: `${config}.joinKeys` })).not.toBeInTheDocument();
  });

  it("shows the saved query format and SQL verbatim to a reader who cannot edit", () => {
    const sql = "-- saved order query\nSELECT o.id\n  FROM {{orders}} AS o\nWHERE o.total > 0;\n";
    render(
      <MemoryRouter>
        <ResourceDetailPanel
          active
          canEdit={false}
          catalog={null}
          resource={{
            ...resource,
            category: "logical_view",
            logicalType: "query",
            operations: ["view_detail"],
            logicalViewDefinition: { queryFormat: "sql", query: sql },
            sourceResources: [{ id: "orders", name: "Renamed orders" }],
          }}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText("dataCatalog.viewEditor.queryFormat SQL")).toBeVisible();
    expect(
      screen.getByLabelText("dataCatalog.viewEditor.sqlMode", { selector: "pre" }).textContent,
    ).toBe(sql);
    expect(screen.queryByRole("button", { name: "dataCatalog.viewEditor.edit" })).toBeNull();
  });

  it("places logic view statistics and their update time in four equal columns", () => {
    render(
      <MemoryRouter>
        <ResourceDetailPanel
          active
          canEdit={false}
          catalog={null}
          resource={{
            ...resource,
            category: "logical_view",
            rowCount: 7,
            rowCountTime: 1720000001000,
          }}
        />
      </MemoryRouter>,
    );
    const cells = ["sourceIdentifier", "fieldCount", "rowCount", "rowCountTime"].map(
      (field) => screen.getByText(`dataCatalog.resource.${field}`).parentElement!,
    );
    for (const cell of cells) {
      expect(cell).toHaveClass(styles.basicInfoQuarter);
    }
    expect(cells[0].nextElementSibling).toBe(cells[1]);
    expect(cells[1].nextElementSibling).toBe(cells[2]);
    expect(cells[2].nextElementSibling).toBe(cells[3]);
    expect(screen.queryByText("dataCatalog.resource.lastDiscoverTime")).toBeNull();
    expect(screen.queryByText("dataCatalog.resource.estimatedRowCountLabel")).toBeNull();
    expect(screen.queryByText("dataCatalog.resource.unknownTime")).toBeNull();
  });
});
