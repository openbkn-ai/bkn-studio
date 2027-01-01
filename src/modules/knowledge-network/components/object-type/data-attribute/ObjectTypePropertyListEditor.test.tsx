/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, fireEvent, screen, within } from "@testing-library/react";
import { createRef, useState } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { ObjectTypeDataProperty } from "@/modules/knowledge-network/types/knowledge-network";
import { renderWithoutAntdStyles } from "@/test/render-without-antd-styles";

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({
    t: (key: string, values?: { names?: string }) =>
      values?.names ? `${key}: ${values.names}` : key,
  }),
}));

vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({ message: { error: vi.fn(), info: vi.fn() } }),
}));

vi.mock("./ObjectTypeDataAttributeFormDrawer", () => ({
  ObjectTypeDataAttributeFormDrawer: (props: { open: boolean; property?: { name: string } }) =>
    props.open ? <div data-testid="property-drawer">{props.property?.name}</div> : null,
}));

import type { ObjectTypeDataAttributeEditorHandle } from "./ObjectTypeDataAttributeEditor";
import { ObjectTypePropertyListEditor } from "./ObjectTypePropertyListEditor";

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
const NAME = "knowledgeNetwork.objectTypePropertyName";
const PRIMARY_KEY = "knowledgeNetwork.objectTypePrimaryKey";
const DISPLAY_KEY = "knowledgeNetwork.objectTypeDisplayKeyShort";

const property = (
  name: string,
  overrides: Partial<ObjectTypeDataProperty> = {},
): ObjectTypeDataProperty => ({
  displayKey: false,
  displayName: name,
  incrementalKey: false,
  name,
  primaryKey: false,
  type: "string",
  ...overrides,
});

const orderNo = property("po_no", { displayKey: true, primaryKey: true });

const ref = createRef<ObjectTypeDataAttributeEditorHandle>();
let current: ObjectTypeDataProperty[] = [];

function Editor({
  forDataset,
  initial,
  logicPropertyNames,
}: {
  forDataset: boolean;
  initial: ObjectTypeDataProperty[];
  logicPropertyNames: string[];
}) {
  const [properties, setProperties] = useState(initial);
  current = properties;
  return (
    <ObjectTypePropertyListEditor
      dataProperties={properties}
      declarations={{
        canModifyValueTypes: false,
        networkId: "network-1",
        reloadValueTypes: () => Promise.resolve([]),
        valueTypes: [],
        valueTypesFailed: false,
      }}
      forDataset={forDataset}
      logicPropertyNames={logicPropertyNames}
      onChange={(value) => setProperties(value.dataProperties)}
      ref={ref}
    />
  );
}

const renderEditor = (
  initial: ObjectTypeDataProperty[],
  forDataset = true,
  logicPropertyNames: string[] = [],
) =>
  renderWithoutAntdStyles(
    <Editor forDataset={forDataset} initial={initial} logicPropertyNames={logicPropertyNames} />,
  );

const validate = async () => {
  let result:
    Awaited<ReturnType<ObjectTypeDataAttributeEditorHandle["validateFields"]>> | "refused";
  await act(async () => {
    result = await ref.current!.validateFields().catch(() => "refused" as const);
  });
  return result!;
};

const row = (index: number) => within(screen.getAllByRole("row")[index + 1]);

describe("ObjectTypePropertyListEditor", () => {
  beforeEach(() => {
    current = [];
  });

  it("defines the properties row by row and takes a missing display name from the name", async () => {
    renderEditor([]);
    fireEvent.click(screen.getByText("knowledgeNetwork.objectTypeAddProperty"));
    fireEvent.change(row(0).getByRole("textbox", { name: NAME }), { target: { value: "po_no" } });
    fireEvent.click(row(0).getByRole("checkbox", { name: PRIMARY_KEY }));
    fireEvent.click(row(0).getByRole("radio", { name: DISPLAY_KEY }));
    // A row that was never filled in does not count.
    fireEvent.click(screen.getByText("knowledgeNetwork.objectTypeAddProperty"));

    expect(await validate()).toMatchObject({
      dataProperties: [
        { displayKey: true, displayName: "po_no", name: "po_no", primaryKey: true, type: "string" },
      ],
    });
  });

  it("names everything a Dataset cannot hold at once, and follows the corrections", async () => {
    renderEditor([
      orderNo,
      property("total-amount"),
      property("photo", { type: "binary" }),
      property("photo", { displayName: "photo 2" }),
    ]);

    expect(await validate()).toBe("refused");
    expect(screen.getByText(`${PREFIX}.fieldNameInvalid: total-amount`)).toBeInTheDocument();
    expect(screen.getByText(`${PREFIX}.fieldTypeInvalid: photo (binary)`)).toBeInTheDocument();
    expect(
      screen.getByText("knowledgeNetwork.objectTypePropertyDuplicateName"),
    ).toBeInTheDocument();

    fireEvent.change(row(1).getByRole("textbox", { name: NAME }), {
      target: { value: "total_amount" },
    });
    expect(screen.queryByText(`${PREFIX}.fieldNameInvalid: total-amount`)).toBeNull();
  });

  it("allows both when no Dataset is made", async () => {
    renderEditor([orderNo, property("total-amount"), property("photo", { type: "binary" })], false);

    expect(await validate()).toMatchObject({ dataProperties: [{}, {}, {}] });
  });

  it("lets the properties follow later when no Dataset is made", async () => {
    renderEditor([property("")], false);

    expect(await validate()).toMatchObject({ dataProperties: [] });
  });

  it.each([
    ["a Dataset is made", true, []],
    ["a logic property is there", false, ["total"]],
  ])("asks for a property when %s", async (_case, forDataset, logicPropertyNames) => {
    renderEditor([], forDataset, logicPropertyNames);

    expect(await validate()).toBe("refused");
    expect(screen.getByText("knowledgeNetwork.objectTypeDataPropertyRequired")).toBeInTheDocument();
  });

  it("asks for a primary key and a display key", async () => {
    renderEditor([property("po_no")]);

    expect(await validate()).toBe("refused");
    expect(screen.getByText("knowledgeNetwork.objectTypePrimaryKeyRequired")).toBeInTheDocument();
  });

  it("keeps one display key and treats a primary key as required", () => {
    renderEditor([orderNo, property("status")]);
    const required = { name: `${PREFIX}.required` };

    fireEvent.click(row(1).getByRole("radio", { name: DISPLAY_KEY }));
    fireEvent.click(row(1).getByRole("checkbox", required));

    expect(current.map((item) => item.displayKey)).toEqual([false, true]);
    expect(current[1].declarations).toEqual({ required: true });
    expect(row(0).getByRole("checkbox", required)).toBeChecked();
    expect(row(0).getByRole("checkbox", required)).toBeDisabled();

    fireEvent.click(row(1).getByRole("checkbox", required));
    expect(current[1].declarations).toBeUndefined();
  });

  it("edits the other details in the drawer once the property has a name", () => {
    renderEditor([orderNo, property("")]);

    expect(row(1).getByRole("button", { name: "common.edit" })).toBeDisabled();
    fireEvent.click(row(0).getByRole("button", { name: "common.edit" }));
    expect(screen.getByTestId("property-drawer")).toHaveTextContent("po_no");
  });

  it("removes a property", () => {
    renderEditor([orderNo, property("status")]);
    fireEvent.click(row(0).getByRole("button", { name: "common.delete" }));

    expect(current.map((item) => item.name)).toEqual(["status"]);
  });
});
