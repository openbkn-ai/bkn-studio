/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ResourceFormDrawer } from "./ResourceFormDrawer";

const createCatalogResourceMock = vi.hoisted(() => vi.fn());

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({ message: { error: vi.fn(), success: vi.fn() } }),
}));

vi.mock("@/modules/data-catalog/services/resource.service", () => ({
  createCatalogResource: createCatalogResourceMock,
}));

async function submitDataset(schema: string) {
  render(
    <ResourceFormDrawer
      catalogs={[]}
      defaultCatalogId="catalog-1"
      onClose={vi.fn()}
      onCreated={vi.fn()}
      open
    />,
  );
  fireEvent.mouseDown(screen.getByRole("combobox", { name: "dataCatalog.resource.category" }));
  fireEvent.click(
    await screen.findByText("dataCatalog.categories.dataset", {
      selector: ".ant-select-item-option-content",
    }),
  );
  fireEvent.change(screen.getByRole("textbox", { name: "dataCatalog.resource.name" }), {
    target: { value: "customers" },
  });
  fireEvent.change(screen.getByRole("textbox", { name: "dataCatalog.resource.sourceIdentifier" }), {
    target: { value: "customers" },
  });
  fireEvent.change(screen.getByRole("textbox", { name: "dataCatalog.resource.schemaDefinition" }), {
    target: { value: schema },
  });
  fireEvent.click(screen.getByRole("button", { name: "common.create" }));
}

describe("ResourceFormDrawer", () => {
  beforeEach(() => {
    createCatalogResourceMock.mockClear();
    createCatalogResourceMock.mockResolvedValue({ name: "customers" });
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      addEventListener: vi.fn(),
      addListener: vi.fn(),
      matches: false,
      media: query,
      onchange: null,
      removeEventListener: vi.fn(),
      removeListener: vi.fn(),
    }));
  });

  it("submits Dataset paths without changing their names", async () => {
    const maxLengthName = `customer.${"a".repeat(246)}`;
    await submitDataset(
      `profile.display_name string\nprofile.city string\n${maxLengthName} integer`,
    );
    expect(
      screen.getByRole("combobox", { name: "dataCatalog.resource.saveCatalog" }),
    ).toBeVisible();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();

    await vi.waitFor(() =>
      expect(createCatalogResourceMock).toHaveBeenCalledWith(
        expect.objectContaining({
          catalogId: "catalog-1",
          category: "dataset",
          schema: [
            { name: "profile.display_name", type: "string" },
            { name: "profile.city", type: "string" },
            { name: maxLengthName, type: "integer" },
          ],
        }),
      ),
    );
  });

  it.each([
    ".city",
    "profile..city",
    "profile.",
    "profile.2city",
    "profile._city",
    "_vector",
    `a.${"b".repeat(254)}`,
  ])("rejects invalid Dataset field name %s", async (name) => {
    await submitDataset(`${name} string`);

    expect(await screen.findByText("dataCatalog.resource.invalidDatasetFieldName")).toBeVisible();
    expect(createCatalogResourceMock).not.toHaveBeenCalled();
  });

  it.each(["string", "json"])("rejects a declared %s field used as a parent path", async (type) => {
    await submitDataset(`profile.address.city string\nprofile ${type}`);

    expect(await screen.findByText("dataCatalog.resource.datasetFieldPathConflict")).toBeVisible();
    expect(createCatalogResourceMock).not.toHaveBeenCalled();
  });
});
