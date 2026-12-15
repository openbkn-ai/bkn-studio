/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { fireEvent, screen, waitFor } from "@testing-library/react";
import { createRef } from "react";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithoutAntdStyles } from "@/test/render-without-antd-styles";

const mocks = vi.hoisted(() => ({
  listObjectTypeResourceFields: vi.fn(),
}));

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({
    message: { error: vi.fn(), success: vi.fn() },
    modal: { confirm: vi.fn() },
  }),
}));

vi.mock("@/modules/knowledge-network/services/knowledge-network.service", () => ({
  listObjectTypeResourceFields: mocks.listObjectTypeResourceFields,
}));

vi.mock("./ObjectTypeDataAttributeFormDrawer", () => ({
  ObjectTypeDataAttributeFormDrawer: ({ open }: { open: boolean }) =>
    open ? <div data-testid="property-drawer" /> : null,
}));

vi.mock("./ObjectTypeDataAttributePickModal", () => ({
  ObjectTypeDataAttributePickModal: () => null,
}));

vi.mock("./ObjectTypeResourceDescriptionFillModal", () => ({
  ObjectTypeResourceDescriptionFillModal: () => null,
}));

// Stands in for choosing another resource: a button that picks "res-other".
vi.mock("./ObjectTypeResourceSelectModal", () => ({
  ObjectTypeResourceSelectModal: ({
    onOk,
  }: {
    onOk: (view: { id: string; name: string }) => void;
  }) => (
    <button onClick={() => onOk({ id: "res-other", name: "Other table" })} type="button">
      pick another resource
    </button>
  ),
}));

import {
  ObjectTypeDataAttributeEditor,
  type ObjectTypeDataAttributeEditorHandle,
} from "./ObjectTypeDataAttributeEditor";

const sourceTitle = "来源资源标题_".repeat(12);
const sourceDisplayName = "来源字段显示名_".repeat(12);
const sourceTechName = "source_campaign_id_".repeat(10);
const propertyTitle = "对象类型标题_".repeat(12);
const propertyDisplayName = "目标属性显示名_".repeat(12);
const propertyTechName = "target_campaign_id_".repeat(10);

const originalMatchMedia = window.matchMedia;

function setTextDimensions(element: HTMLElement, clientWidth: number, scrollWidth: number) {
  Object.defineProperties(element, {
    clientWidth: { configurable: true, value: clientWidth },
    scrollWidth: { configurable: true, value: scrollWidth },
  });
}

async function expectFullTextTooltip(text: string, occurrence = 0) {
  const elements = (await screen.findAllByText(text)).filter(
    (element) => !element.closest('[role="tooltip"]'),
  );
  const element = elements[occurrence];
  if (!element) {
    throw new Error(`Could not find text occurrence ${occurrence}: ${text}`);
  }
  setTextDimensions(element, 120, 360);
  fireEvent.mouseEnter(element);
  await waitFor(() =>
    expect(screen.getAllByRole("tooltip").some((tooltip) => tooltip.textContent === text)).toBe(
      true,
    ),
  );
}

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
  mocks.listObjectTypeResourceFields.mockReset();
  mocks.listObjectTypeResourceFields.mockResolvedValue([
    { displayName: sourceDisplayName, name: sourceTechName, type: "string" },
  ]);
});

describe("ObjectTypeDataAttributeEditor overflowing labels", () => {
  it("shows the full titles and field labels only when their rendered text overflows", async () => {
    renderWithoutAntdStyles(
      <ObjectTypeDataAttributeEditor
        basicValue={{ color: "#1677ff", name: propertyTitle }}
        dataProperties={[
          {
            displayKey: false,
            displayName: propertyDisplayName,
            incrementalKey: false,
            name: propertyTechName,
            primaryKey: false,
            type: "string",
          },
          {
            displayKey: false,
            displayName: "短显示名",
            incrementalKey: false,
            name: "short_name",
            primaryKey: false,
            type: "string",
          },
        ]}
        dataSource={{ id: "resource-1", name: sourceTitle }}
        networkId="network-1"
        onChange={vi.fn()}
      />,
    );

    await waitFor(() =>
      expect(mocks.listObjectTypeResourceFields).toHaveBeenCalledWith("network-1", "resource-1"),
    );

    const shortName = screen.getByText("短显示名");
    setTextDimensions(shortName, 120, 80);
    fireEvent.mouseEnter(shortName);
    await new Promise((resolve) => window.setTimeout(resolve, 200));
    expect(screen.queryByRole("tooltip")).toBeNull();

    for (const text of [
      sourceTitle,
      sourceDisplayName,
      sourceTechName,
      propertyDisplayName,
      propertyTechName,
    ]) {
      await expectFullTextTooltip(text);
    }
    await expectFullTextTooltip(propertyTitle, 1);

    fireEvent.click(screen.getAllByLabelText("edit")[0]);
    expect(screen.getByTestId("property-drawer")).toBeInTheDocument();
  });
});

describe("ObjectTypeDataAttributeEditor with a given resource", () => {
  it("reads the fields with the caller's reader and offers no other resource", async () => {
    const readResourceFields = vi
      .fn()
      .mockResolvedValue([{ displayName: "Customer", name: "customer_id", type: "string" }]);
    const { rerender } = renderWithoutAntdStyles(
      <ObjectTypeDataAttributeEditor
        basicValue={{ color: "#1677ff", name: "Customers" }}
        dataProperties={[]}
        dataSource={{ id: "res-customers", name: "customers" }}
        networkId="network-1"
        onChange={vi.fn()}
        readResourceFields={readResourceFields}
        resourceFixed
      />,
    );

    expect(await screen.findByText("Customer")).toBeInTheDocument();
    expect(readResourceFields).toHaveBeenCalledWith("res-customers");
    expect(mocks.listObjectTypeResourceFields).not.toHaveBeenCalled();
    // Neither replacing nor clearing the resource is on offer: the only menu is the properties'.
    expect(document.querySelectorAll(".anticon-ellipsis")).toHaveLength(1);
    rerender(
      <ObjectTypeDataAttributeEditor
        basicValue={{ color: "#1677ff", name: "Customers" }}
        dataProperties={[]}
        dataSource={{ id: "res-customers", name: "customers" }}
        networkId="network-1"
        onChange={vi.fn()}
        readResourceFields={readResourceFields}
      />,
    );
    expect(document.querySelectorAll(".anticon-ellipsis")).toHaveLength(2);
  });
});

describe("ObjectTypeDataAttributeEditor when the fields cannot be read", () => {
  it("retains saved mappings when a field read is refused and restores the canvas on retry", async () => {
    const ref = createRef<ObjectTypeDataAttributeEditorHandle>();
    const onChange = vi.fn();
    const readResourceFields = vi
      .fn()
      .mockRejectedValueOnce(new Error("403"))
      .mockResolvedValue([{ displayName: "Customer", name: "customer_id", type: "string" }]);
    renderWithoutAntdStyles(
      <ObjectTypeDataAttributeEditor
        basicValue={{ color: "#1677ff", name: "Customers" }}
        dataProperties={[
          {
            displayKey: false,
            displayName: "Customer",
            incrementalKey: false,
            mappedField: { displayName: "Customer", name: "customer_id", type: "string" },
            name: "customer_id",
            primaryKey: true,
            type: "string",
          },
        ]}
        dataSource={{ id: "res-customers", name: "customers" }}
        networkId="network-1"
        onChange={onChange}
        readResourceFields={readResourceFields}
        ref={ref}
        resourceFixed
      />,
    );

    expect(
      await screen.findByText("knowledgeNetwork.objectTypeResourceFieldsFailed"),
    ).toBeInTheDocument();
    expect(screen.queryByText("knowledgeNetwork.objectTypeMappingSummary")).toBeNull();
    expect(screen.getByTestId("saved-mapping-field")).toBeInTheDocument();
    expect(screen.queryByText("knowledgeNetwork.objectTypeMappingSectionUnmapped")).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    expect((await ref.current?.getDataProperties())?.dataProperties[0].mappedField?.name).toBe(
      "customer_id",
    );

    fireEvent.click(screen.getByRole("button", { name: "common.retry" }));
    await waitFor(() => expect(readResourceFields).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.queryByText("knowledgeNetwork.objectTypeResourceFieldsFailed")).toBeNull(),
    );
    expect(screen.queryByTestId("saved-mapping-field")).toBeNull();
    expect(screen.getByText("knowledgeNetwork.objectTypeMappingSummary")).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("ObjectTypeDataAttributeEditor when another resource's fields cannot be read", () => {
  it("keeps the resource, its fields and mappings, and says it was not changed", async () => {
    const readResourceFields = vi.fn((id: string) =>
      id === "res-customers"
        ? Promise.resolve([{ displayName: "Customer", name: "customer_id", type: "string" }])
        : Promise.reject(new Error("401")),
    );
    const onChange = vi.fn();
    renderWithoutAntdStyles(
      <ObjectTypeDataAttributeEditor
        basicValue={{ color: "#1677ff", name: "Customers" }}
        dataProperties={[]}
        dataSource={{ id: "res-customers", name: "customers" }}
        networkId="network-1"
        onChange={onChange}
        readResourceFields={readResourceFields}
      />,
    );
    expect(await screen.findByText("Customer")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "pick another resource" }));
    expect(
      await screen.findByText("knowledgeNetwork.objectTypeReplaceResourceFieldsFailed"),
    ).toBeInTheDocument();
    expect(readResourceFields).toHaveBeenCalledWith("res-other");
    // The bound table's fields stay, nothing is rebound, and there is no retry for the old table.
    expect(screen.getByText("Customer")).toBeInTheDocument();
    const bound = (onChange.mock.calls as [{ dataSource?: { id: string } }][]).map(
      ([value]) => value.dataSource?.id,
    );
    expect(bound).not.toContain("res-other");
    expect(screen.queryByText("knowledgeNetwork.objectTypeResourceFieldsFailed")).toBeNull();
  });
});

describe("ObjectTypeDataAttributeEditor broken mappings", () => {
  const property = (name: string, mappedName?: string, extra: Record<string, unknown> = {}) => ({
    displayKey: false,
    displayName: name,
    incrementalKey: false,
    ...(mappedName
      ? { mappedField: { displayName: mappedName, name: mappedName, type: "string" } }
      : {}),
    name,
    primaryKey: false,
    type: "string",
    ...extra,
  });

  const renderEditor = (
    dataProperties: ReturnType<typeof property>[],
    onChange: (value: unknown) => void = vi.fn(),
  ) =>
    renderWithoutAntdStyles(
      <ObjectTypeDataAttributeEditor
        basicValue={{ color: "#1677ff", name: "Customers" }}
        dataProperties={dataProperties}
        dataSource={{ id: "res-customers", name: "customers" }}
        networkId="network-1"
        onChange={onChange}
        readResourceFields={vi
          .fn()
          .mockResolvedValue([{ displayName: "Customer", name: "customer_id", type: "string" }])}
        resourceFixed
      />,
    );

  it("tells a mapping the backend found broken from an unmapped property, with the old field name", async () => {
    // The customer's case: the resource's field is "customer_id", the mapping says "Customer_ID".
    renderEditor([
      property("p", "Customer_ID", { mappedFieldMissing: true }),
      property("q"),
      property("ok", "customer_id"),
    ]);

    expect(await screen.findByTestId("broken-mapping-field")).toHaveTextContent("Customer_ID");
    expect(screen.getAllByTestId("broken-mapping-field")).toHaveLength(1);
    expect(screen.getByText(/objectTypeMappingBroken:/)).toBeInTheDocument();
    // The count is shown, and the broken one is not counted as mapped.
    expect(screen.getByText(/knowledgeNetwork\.objectTypeMappingBrokenCount/)).toBeInTheDocument();

    // The unmapped filter finds it.
    fireEvent.click(screen.getByText("knowledgeNetwork.objectTypeMappingFilterUnmapped"));
    expect(screen.getByTestId("broken-mapping-field")).toBeInTheDocument();
    fireEvent.click(screen.getByText("knowledgeNetwork.objectTypeMappingFilterMapped"));
    expect(screen.queryByTestId("broken-mapping-field")).toBeNull();
  });

  it("takes the backend's flag, even when the field list has the name", async () => {
    renderEditor([property("p", "customer_id", { mappedFieldMissing: true })]);

    expect(await screen.findByTestId("broken-mapping-field")).toHaveTextContent("customer_id");
    // The field side agrees: the field is free to connect, not one end of a broken mapping.
    fireEvent.click(screen.getByText("Customer"));
    expect(screen.getByText("knowledgeNetwork.objectTypeClickToConnect")).toBeInTheDocument();
  });

  it("leaves the judgement to the backend when it did not flag the mapping", async () => {
    // A dataset's nested "customer.id" is listed as "customer_id" on the canvas: no name match is
    // not a broken mapping, and only the backend can tell.
    renderEditor([property("p", "customer.id"), property("ok", "customer_id")]);

    await screen.findByText("knowledgeNetwork.objectTypeMappingSummary");
    expect(screen.queryByTestId("broken-mapping-field")).toBeNull();
    expect(screen.queryByText(/objectTypeMappingBrokenCount/)).toBeNull();
  });

  it("drops the flag with the mapping when the property is disconnected", async () => {
    const onChange = vi.fn();
    renderEditor([property("p", "Customer_ID", { mappedFieldMissing: true })], onChange);

    await screen.findByTestId("broken-mapping-field");
    fireEvent.click(screen.getByRole("img", { name: "disconnect" }));

    expect(onChange).toHaveBeenCalled();
    const { dataProperties } = onChange.mock.calls.at(-1)?.[0] as {
      dataProperties: Array<{ mappedField?: unknown; mappedFieldMissing?: boolean; name: string }>;
    };
    expect(dataProperties.find((item) => item.name === "p")).not.toHaveProperty(
      "mappedFieldMissing",
    );
    expect(dataProperties.find((item) => item.name === "p")?.mappedField).toBeUndefined();
  });
});
