/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { fireEvent, screen, waitFor } from "@testing-library/react";
import { type Ref, useImperativeHandle } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithoutAntdStyles } from "@/test/render-without-antd-styles";

const mocks = vi.hoisted(() => ({
  createObjectType: vi.fn(),
  getDetail: vi.fn(),
  listCatalogs: vi.fn(),
  params: { networkId: "network-1", objectTypeId: "" },
  success: vi.fn(),
  updateObjectType: vi.fn(),
}));

const translate = vi.hoisted(
  () => (key: string, values?: Record<string, unknown>) =>
    values?.catalog ? `${key} ${JSON.stringify(values)}` : key,
);

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: translate }),
}));

vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router-dom")>()),
  useParams: () => mocks.params,
}));

vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({
    message: { error: vi.fn(), info: vi.fn(), success: mocks.success },
    modal: { confirm: vi.fn() },
  }),
}));

vi.mock("@/shared/assistant", () => ({ useAssistantPage: () => undefined }));

vi.mock("@/shared/catalog", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/catalog")>()),
  listCatalogs: mocks.listCatalogs,
}));

vi.mock("@/modules/knowledge-network/hooks/useKnowledgeNetworkCanModify", () => ({
  useKnowledgeNetworkCanModify: () => true,
}));

vi.mock("@/modules/knowledge-network/services/knowledge-network.service", () => ({
  createKnowledgeNetworkObjectType: mocks.createObjectType,
  getKnowledgeNetworkObjectType: vi.fn(),
  getKnowledgeNetworkObjectTypeDetail: mocks.getDetail,
  listBoundObjectTypeResourceFields: vi.fn(),
  listKnowledgeNetworkConceptGroups: () => Promise.resolve([]),
  listKnowledgeNetworkObjectTypePage: () => Promise.resolve({ entries: [], total: 0 }),
  listKnowledgeNetworkTags: () => Promise.resolve([]),
  listKnowledgeNetworkValueTypes: () => Promise.resolve([]),
  listObjectTypeResourceFields: vi.fn(),
  updateKnowledgeNetworkObjectType: mocks.updateObjectType,
  validateKnowledgeNetworkObjectType: () => Promise.resolve(),
}));

vi.mock(
  "@/modules/knowledge-network/components/object-type/data-attribute/ObjectTypeDataAttributeEditor",
  () => ({ ObjectTypeDataAttributeEditor: () => <div data-testid="mapping-editor" /> }),
);

vi.mock(
  "@/modules/knowledge-network/components/object-type/logic-attribute/ObjectTypeLogicAttributeEditor",
  () => ({
    ObjectTypeLogicAttributeEditor: ({ ref }: { ref?: Ref<unknown> }) => {
      useImperativeHandle(ref, () => ({
        validateFields: () => Promise.resolve({ logicProperties: [] }),
      }));
      return <div data-testid="logic-editor" />;
    },
  }),
);

import { ObjectTypeFormScene } from "./ObjectTypeFormScene";

beforeAll(() => {
  window.matchMedia = vi.fn((query: string) => ({
    addEventListener: () => undefined,
    addListener: () => undefined,
    dispatchEvent: () => false,
    matches: false,
    media: query,
    onchange: null,
    removeEventListener: () => undefined,
    removeListener: () => undefined,
  }));
});

const PREFIX = "knowledgeNetwork.objectTypeDataset";
const NAME = "knowledgeNetwork.objectTypeName";

const catalog = (id: string, overrides: Record<string, unknown> = {}) => ({
  builtin: false,
  enabled: true,
  id,
  name: `Catalog ${id}`,
  operations: ["resource_manage", "data_write"],
  type: "logical",
  ...overrides,
});

const boundProperty = {
  displayKey: true,
  displayName: "po_no",
  incrementalKey: false,
  mappedField: { name: "po_no", type: "string" },
  name: "po_no",
  primaryKey: true,
  type: "string",
};

const detail = (overrides: Record<string, unknown> = {}) => ({
  color: "#1677ff",
  conceptGroupIds: [],
  dataProperties: [{ ...boundProperty, mappedField: undefined }],
  description: "",
  icon: "",
  id: "order",
  logicProperties: [],
  name: "Order",
  tags: [],
  ...overrides,
});

const renderScene = (mode: "create" | "edit") =>
  renderWithoutAntdStyles(
    <MemoryRouter>
      <ObjectTypeFormScene mode={mode} />
    </MemoryRouter>,
  );

const next = () => fireEvent.click(screen.getByText("common.next"));
const origin = (value: string) =>
  screen.getByRole("radio", { name: new RegExp(`${value}(?!Hint)`) });

const goTo = (step: string) => fireEvent.click(screen.getByText(`knowledgeNetwork.${step}`));

const save = async () => {
  next();
  await screen.findByTestId("logic-editor");
  fireEvent.click(screen.getByText("knowledgeNetwork.objectTypeSaveAndExit"));
};

describe("ObjectTypeFormScene data origin", () => {
  beforeEach(() => {
    Object.values(mocks).forEach((mock) => vi.isMockFunction(mock) && mock.mockReset());
    mocks.params = { networkId: "network-1", objectTypeId: "" };
    mocks.createObjectType.mockResolvedValue({ id: "order" });
    mocks.updateObjectType.mockResolvedValue({ id: "order" });
    mocks.listCatalogs.mockResolvedValue({
      items: [
        catalog("1"),
        catalog("physical", { type: "physical" }),
        catalog("builtin", { builtin: true }),
        catalog("read-only", { operations: ["resource_manage"] }),
      ],
      total: 4,
    });
  });

  it("binds existing data unless the user asks for something else", async () => {
    renderScene("create");
    fireEvent.change(await screen.findByLabelText(NAME), { target: { value: "Order" } });
    expect(origin("originExisting")).toBeChecked();
    next();

    expect(await screen.findByTestId("mapping-editor")).toBeInTheDocument();
    expect(mocks.listCatalogs).not.toHaveBeenCalled();
  });

  it("makes a Dataset named after the object type in the only usable catalog", async () => {
    renderScene("create");
    fireEvent.click(origin("originDataset"));
    fireEvent.change(screen.getByLabelText(NAME), { target: { value: "Order" } });
    expect(await screen.findByText("Catalog 1")).toBeInTheDocument();
    expect(screen.getByLabelText(`${PREFIX}.name`)).toHaveValue("Order");
    next();

    fireEvent.click(await screen.findByText("knowledgeNetwork.objectTypeAddProperty"));
    fireEvent.change(
      screen.getByRole("textbox", { name: "knowledgeNetwork.objectTypePropertyName" }),
      { target: { value: "po_no" } },
    );
    fireEvent.click(
      screen.getByRole("checkbox", { name: "knowledgeNetwork.objectTypePrimaryKey" }),
    );
    fireEvent.click(
      screen.getByRole("radio", { name: "knowledgeNetwork.objectTypeDisplayKeyShort" }),
    );
    await save();

    await waitFor(() => expect(mocks.createObjectType).toHaveBeenCalledOnce());
    expect(mocks.createObjectType.mock.calls[0][1]).toMatchObject({
      dataProperties: [{ name: "po_no", primaryKey: true }],
      dataSource: undefined,
      newDataset: { catalogId: "1", name: "Order" },
    });
    expect(mocks.success).toHaveBeenCalledWith(
      `${PREFIX}.created {"catalog":"Catalog 1","fields":1,"name":"Order"}`,
    );
  });

  it("explains when there is no catalog to keep the Dataset in", async () => {
    mocks.listCatalogs.mockResolvedValue({ items: [], total: 0 });
    renderScene("create");
    fireEvent.change(await screen.findByLabelText(NAME), { target: { value: "Order" } });
    fireEvent.click(origin("originDataset"));

    expect(await screen.findByText(`${PREFIX}.catalogEmptyAction`)).toBeInTheDocument();
    next();
    expect(await screen.findByText(`${PREFIX}.catalogRequired`)).toBeInTheDocument();
  });

  it("refuses a Dataset name that was cleared", async () => {
    renderScene("create");
    fireEvent.change(await screen.findByLabelText(NAME), { target: { value: "Order" } });
    fireEvent.click(origin("originDataset"));
    fireEvent.change(screen.getByLabelText(`${PREFIX}.name`), { target: { value: "" } });
    next();

    expect(await screen.findByText(`${PREFIX}.nameRequired`)).toBeInTheDocument();
  });

  it("lets an object type without data get its Dataset later", async () => {
    mocks.params = { networkId: "network-1", objectTypeId: "order" };
    mocks.getDetail.mockResolvedValue(detail());
    renderScene("edit");

    expect(await screen.findByLabelText(NAME)).toHaveValue("Order");
    expect(origin("originNone")).toBeChecked();
    fireEvent.click(origin("originDataset"));
    await screen.findByText("Catalog 1");
    next();
    await screen.findByText(`${PREFIX}.hintDataset`);
    await save();

    await waitFor(() => expect(mocks.updateObjectType).toHaveBeenCalledOnce());
    expect(mocks.updateObjectType.mock.calls[0][2]).toMatchObject({
      newDataset: { catalogId: "1", name: "Order" },
    });
  });

  it("saves an object type that has no properties and no data yet", async () => {
    renderScene("create");
    fireEvent.change(await screen.findByLabelText(NAME), { target: { value: "Order" } });
    fireEvent.click(origin("originNone"));
    next();
    await screen.findByText(`${PREFIX}.hintNone`);
    await save();

    await waitFor(() => expect(mocks.createObjectType).toHaveBeenCalledOnce());
    expect(mocks.createObjectType.mock.calls[0][1]).toMatchObject({
      dataProperties: [],
      dataSource: undefined,
      newDataset: undefined,
    });
  });

  it("checks the properties for a Dataset whichever way the last step is reached", async () => {
    mocks.params = { networkId: "network-1", objectTypeId: "order" };
    mocks.getDetail.mockResolvedValue(
      detail({ dataProperties: [{ ...boundProperty, mappedField: undefined, name: "po-no" }] }),
    );
    renderScene("edit");
    fireEvent.click(await screen.findByRole("radio", { name: /originDataset(?!Hint)/ }));
    await screen.findByText("Catalog 1");

    // The basic info does not lead to the last step past the properties.
    goTo("objectTypeLogicProperty");
    await expect(screen.findByTestId("logic-editor", {}, { timeout: 200 })).rejects.toThrow();
    goTo("objectTypeDataProperty");
    await screen.findByText(`${PREFIX}.hintDataset`);
    goTo("objectTypeLogicProperty");

    expect(await screen.findByText(`${PREFIX}.fieldNameInvalid`)).toBeInTheDocument();
    expect(screen.queryByTestId("logic-editor")).toBeNull();
  });

  it("leads from the basic info of a bound object type straight to the last step", async () => {
    mocks.params = { networkId: "network-1", objectTypeId: "order" };
    mocks.getDetail.mockResolvedValue(
      detail({
        dataProperties: [boundProperty],
        dataSource: { id: "resource-1", name: "orders", type: "resource" },
      }),
    );
    renderScene("edit");
    fireEvent.change(await screen.findByLabelText(NAME), { target: { value: "" } });
    goTo("objectTypeLogicProperty");
    expect(await screen.findByText("knowledgeNetwork.objectTypeNameRequired")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(NAME), { target: { value: "Order" } });
    goTo("objectTypeLogicProperty");
    expect(await screen.findByTestId("logic-editor")).toBeInTheDocument();
  });

  it("does not offer another origin once the object type is bound", async () => {
    mocks.params = { networkId: "network-1", objectTypeId: "order" };
    mocks.getDetail.mockResolvedValue(
      detail({
        dataProperties: [boundProperty],
        dataSource: { id: "resource-1", name: "orders", type: "resource" },
      }),
    );
    renderScene("edit");

    expect(await screen.findByLabelText(NAME)).toHaveValue("Order");
    expect(screen.queryByText(`${PREFIX}.origin`)).toBeNull();
    next();
    expect(await screen.findByTestId("mapping-editor")).toBeInTheDocument();
  });
});
