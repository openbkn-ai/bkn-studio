/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

const confirm = vi.fn();
vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({
    message: { error: vi.fn() },
    modal: { confirm: (...args: unknown[]) => confirm(...args) as unknown },
    runtimeConfig: {
      auth: { tokenManager: { getAccessToken: () => "t", refreshAccessToken: vi.fn() } },
    },
  }),
}));

let editorSchema: CypherCompletionSchema | undefined;
vi.mock("@/modules/knowledge-network/components/cypher/CypherEditor", () => ({
  CypherEditor: ({
    onChange,
    schema,
    value,
  }: {
    onChange: (value: string) => void;
    schema: CypherCompletionSchema;
    value: string;
  }) => {
    editorSchema = schema;
    return (
      <textarea
        aria-label="statement"
        onChange={(event) => onChange(event.target.value)}
        value={value}
      />
    );
  },
}));

const generateCypher = vi.fn();
vi.mock("@/modules/knowledge-network/cypher/cypher-ai", () => ({
  generateCypher: (...args: unknown[]) => generateCypher(...args) as unknown,
}));

vi.mock("@/modules/knowledge-network/services/bkn-agent-execution.service", () => ({
  cancelExecution: () => Promise.resolve(),
}));

const relationPage = vi.fn();
vi.mock("@/modules/knowledge-network/services/relation-type.service", () => ({
  listKnowledgeNetworkRelationTypePage: (...args: unknown[]) => relationPage(...args) as unknown,
}));

const sampleData = vi.fn();
const instances = vi.fn();
vi.mock("@/modules/knowledge-network/services/object-type.service", () => ({
  getObjectTypeSampleData: (...args: unknown[]) => sampleData(...args) as unknown,
  queryObjectTypeInstances: (...args: unknown[]) => instances(...args) as unknown,
  getKnowledgeNetworkObjectTypeDetail: (_network: string, id: string) =>
    Promise.resolve({
      dataProperties: [
        { displayName: "Amount", name: "amount", type: "decimal" },
        { displayName: "Status", name: "status", type: "string" },
      ],
      id,
    }),
}));

const runCypherQuery = vi.fn();
vi.mock("@/modules/knowledge-network/cypher/cypher-query.service", () => ({
  runCypherQuery: (...args: unknown[]) => runCypherQuery(...args) as unknown,
}));

vi.mock("@/modules/knowledge-network/services/network.service", () => ({
  getKnowledgeNetwork: () => Promise.resolve({ id: "net-1", identifier: "kn-1" }),
}));

vi.mock("antd", async (importOriginal) => {
  const actual = await importOriginal<typeof import("antd")>();
  return {
    ...actual,
    Drawer: ({
      children,
      footer,
      open,
    }: {
      children?: ReactNode;
      footer?: ReactNode;
      open?: boolean;
    }) =>
      open ? (
        <div>
          {children}
          {footer}
        </div>
      ) : null,
  };
});

import type { CypherCompletionSchema } from "@/modules/knowledge-network/cypher/cypher-completion";
import type {
  ObjectTypeDataProperty,
  ObjectTypeLogicProperty,
} from "@/modules/knowledge-network/types/knowledge-network";

import { ObjectTypeLogicAttributeEditDrawer } from "./ObjectTypeLogicAttributeEditDrawer";

const originalMatchMedia = window.matchMedia;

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
  relationPage.mockResolvedValue({ entries: [], totalCount: 0 });
  sampleData.mockResolvedValue(null);
});

afterEach(() => {
  cleanup();
  runCypherQuery.mockReset();
  generateCypher.mockReset();
  relationPage.mockReset();
  sampleData.mockReset();
  instances.mockReset();
  confirm.mockReset();
  editorSchema = undefined;
});

const builderKey = (name: string) => `knowledgeNetwork.objectTypeLogicBuilder.${name}`;

/** Switches the statement from the form to Cypher editing. */
async function editAsCypher() {
  fireEvent.click(await screen.findByText(builderKey("modeCypher")));
  return screen.findByLabelText<HTMLTextAreaElement>("statement");
}

async function choose(label: string, option: string) {
  fireEvent.mouseDown(screen.getByRole("combobox", { name: label }));
  const options = await screen.findAllByText(option, {
    selector: ".ant-select-item-option-content",
  });
  const visible = options.find((node) => !node.closest(".ant-select-dropdown-hidden"));
  fireEvent.click(visible!);
}

describe("ObjectTypeLogicAttributeEditDrawer", () => {
  it("rejects a logic-property display name over 128 Unicode code points", async () => {
    const onOk = vi.fn();

    render(
      <ObjectTypeLogicAttributeEditDrawer
        allData={[]}
        attrInfo={{} as ObjectTypeLogicProperty}
        logicFields={[]}
        onClose={vi.fn()}
        onOk={onOk}
        open
      />,
    );

    fireEvent.change(
      await screen.findByLabelText("knowledgeNetwork.objectTypePropertyDisplayName"),
      { target: { value: "😀".repeat(129) } },
    );
    fireEvent.click(screen.getByRole("button", { name: "common.ok" }));

    expect(
      await screen.findByText("knowledgeNetwork.objectTypePropertyDisplayNameMaxLength"),
    ).not.toBeNull();
    expect(onOk).not.toHaveBeenCalled();
  });

  const person: ObjectTypeDataProperty[] = [
    {
      displayKey: false,
      displayName: "Person ID",
      incrementalKey: false,
      name: "pid",
      primaryKey: true,
      type: "string",
    },
  ];

  it("starts a new property from a draft: its names, comment and the AI request", async () => {
    render(
      <ObjectTypeLogicAttributeEditDrawer
        allData={person}
        attrInfo={{} as ObjectTypeLogicProperty}
        draft={{
          comment: "Whether the order waits long",
          displayName: "Long lead",
          name: "is_long_lead",
          request: "true when promised_date is over 30 days after order_date",
        }}
        logicFields={[]}
        networkId="net-1"
        objectTypeId=""
        onClose={vi.fn()}
        onOk={vi.fn()}
        open
      />,
    );

    expect(
      await screen.findByLabelText<HTMLInputElement>("knowledgeNetwork.objectTypePropertyName"),
    ).toHaveProperty("value", "is_long_lead");
    expect(
      screen.getByLabelText<HTMLInputElement>("knowledgeNetwork.objectTypePropertyDisplayName"),
    ).toHaveProperty("value", "Long lead");
    expect(
      screen.getByLabelText<HTMLInputElement>("knowledgeNetwork.objectTypeLogicAi.input"),
    ).toHaveProperty("value", "true when promised_date is over 30 days after order_date");
    // The person starts the generation.
    expect(generateCypher).not.toHaveBeenCalled();
  });

  it("builds a new logic property from the instance by primary key, bound to it", async () => {
    const onOk = vi.fn();
    render(
      <ObjectTypeLogicAttributeEditDrawer
        allData={person}
        attrInfo={{} as ObjectTypeLogicProperty}
        logicFields={[]}
        networkId="net-1"
        objectTypeId=""
        onClose={vi.fn()}
        onOk={onOk}
        open
      />,
    );

    // An unsaved object type has no relations: the form starts on an expression.
    fireEvent.click(await screen.findByText(builderKey("expressionModes.custom")));
    fireEvent.change(screen.getByLabelText(builderKey("expressionText")), {
      target: { value: "n.age + 1" },
    });
    expect(screen.getByTestId("logic-statement-preview").textContent).toBe(
      "MATCH (n:ObjectType)\nWHERE n.pid = $id\nRETURN n.age + 1 AS value",
    );
    fireEvent.change(screen.getByLabelText("knowledgeNetwork.objectTypePropertyName"), {
      target: { value: "age" },
    });
    fireEvent.click(screen.getByRole("button", { name: "common.ok" }));

    await waitFor(() => expect(onOk).toHaveBeenCalled());
    expect(onOk.mock.calls[0][0]).toMatchObject({
      dataSource: {
        statement: "MATCH (n:ObjectType)\nWHERE n.pid = $id\nRETURN n.age + 1 AS value",
      },
      parameters: [{ name: "id", value: "pid", valueFrom: "property" }],
      type: "cypher",
    });
  });

  it("builds arithmetic and a condition on the instance from choices", async () => {
    const withAmounts: ObjectTypeDataProperty[] = [
      ...person,
      { displayName: "Qty", name: "qty", type: "integer" },
      { displayName: "Price", name: "price", type: "decimal" },
    ] as ObjectTypeDataProperty[];
    render(
      <ObjectTypeLogicAttributeEditDrawer
        allData={withAmounts}
        attrInfo={{} as ObjectTypeLogicProperty}
        logicFields={[]}
        networkId="net-1"
        objectTypeId=""
        onClose={vi.fn()}
        onOk={vi.fn()}
        open
      />,
    );

    await choose(builderKey("arithmeticLeft"), "Qty (qty)");
    await choose(builderKey("arithmeticOperator"), builderKey("arithmeticOperators.multiply"));
    await choose(builderKey("arithmeticRight"), "Price (price)");
    await choose(builderKey("decimals"), builderKey("decimalsCount"));
    const preview = () => screen.getByTestId("logic-statement-preview").textContent;
    expect(preview()).toBe(
      "MATCH (n:ObjectType)\nWHERE n.pid = $id\nRETURN round(n.qty * n.price, 1) AS value",
    );

    // The condition mode, then custom: what was built carries over to be edited.
    fireEvent.click(screen.getByText(builderKey("expressionModes.condition")));
    await choose(builderKey("conditionProperty"), "Qty (qty)");
    await choose(builderKey("conditionOperator"), builderKey("operator.gte"));
    fireEvent.change(screen.getByLabelText(builderKey("conditionValue")), {
      target: { value: "10" },
    });
    fireEvent.change(screen.getByLabelText(builderKey("conditionThen")), {
      target: { value: "bulk" },
    });
    expect(preview()).toBe(
      "MATCH (n:ObjectType)\nWHERE n.pid = $id\nRETURN CASE WHEN n.qty >= 10 THEN 'bulk' END AS value",
    );
    fireEvent.click(screen.getByText(builderKey("expressionModes.custom")));
    expect(screen.getByLabelText<HTMLTextAreaElement>(builderKey("expressionText")).value).toBe(
      "CASE WHEN n.qty >= 10 THEN 'bulk' END",
    );
  });

  it("sums over the instances of the object type that share a property with this one, from choices", async () => {
    const orders = [
      { ...person[0], displayName: "Entry", name: "entry_id" },
      { displayName: "Supplier", name: "supplier", type: "string" },
      { displayName: "Qty", name: "qty", type: "decimal" },
    ] as ObjectTypeDataProperty[];
    render(
      <ObjectTypeLogicAttributeEditDrawer
        allData={orders}
        attrInfo={{} as ObjectTypeLogicProperty}
        logicFields={[]}
        networkId="net-1"
        objectTypeId="po"
        onClose={vi.fn()}
        onOk={vi.fn()}
        open
      />,
    );

    fireEvent.click(await screen.findByText(builderKey("kinds.peers")));
    const preview = () => screen.getByTestId("logic-statement-preview").textContent;
    expect(preview()).toBe(
      "MATCH (n:po)\nWHERE n.entry_id = $id\nMATCH (m:po)\nRETURN count(m) AS value",
    );

    // The key is shared by no two instances, so it is no group to choose.
    fireEvent.mouseDown(screen.getByRole("combobox", { name: builderKey("peerKeys") }));
    expect(
      screen.queryAllByText("Entry (entry_id)", { selector: ".ant-select-item-option-content" }),
    ).toHaveLength(0);
    await choose(builderKey("peerKeys"), "Supplier (supplier)");
    fireEvent.click(screen.getByLabelText(builderKey("excludeSelf")));
    await choose(builderKey("aggregate"), builderKey("aggregates.sum"));
    await choose(builderKey("property"), "Qty (qty)");
    expect(preview()).toBe(
      [
        "MATCH (n:po)",
        "WHERE n.entry_id = $id",
        "MATCH (m:po)",
        "WHERE m.supplier = n.supplier",
        "  AND m.entry_id <> n.entry_id",
        "RETURN sum(m.qty) AS value",
      ].join("\n"),
    );
  });

  it("does not save a form that is not finished", async () => {
    const onOk = vi.fn();
    render(
      <ObjectTypeLogicAttributeEditDrawer
        allData={person}
        attrInfo={{} as ObjectTypeLogicProperty}
        logicFields={[]}
        onClose={vi.fn()}
        onOk={onOk}
        open
      />,
    );

    fireEvent.change(await screen.findByLabelText("knowledgeNetwork.objectTypePropertyName"), {
      target: { value: "age" },
    });
    fireEvent.click(screen.getByRole("button", { name: "common.ok" }));

    expect(await screen.findByText(builderKey("incomplete"))).not.toBeNull();
    expect(onOk).not.toHaveBeenCalled();
  });

  it("shows the explain error of a saved object type in place and does not save", async () => {
    const onOk = vi.fn();
    runCypherQuery.mockResolvedValue({
      error: { message: "line 1, column 3: bad statement" },
      exchange: {},
      ok: false,
    });
    render(
      <ObjectTypeLogicAttributeEditDrawer
        allData={person}
        attrInfo={{} as ObjectTypeLogicProperty}
        logicFields={[]}
        networkId="net-1"
        objectTypeId="person"
        onClose={vi.fn()}
        onOk={onOk}
        open
      />,
    );

    const statement = await editAsCypher();
    expect(statement.value).toBe("MATCH (n:person)\nWHERE n.pid = $id\nRETURN n.pid AS value");
    fireEvent.change(screen.getByLabelText("knowledgeNetwork.objectTypePropertyName"), {
      target: { value: "age" },
    });
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "knowledgeNetwork.objectTypeLogicTrialRun" }),
      ).toBeEnabled(),
    );
    fireEvent.click(screen.getByRole("button", { name: "common.ok" }));

    expect(await screen.findByText("line 1, column 3: bad statement")).not.toBeNull();
    expect(runCypherQuery.mock.calls[0][0]).toMatchObject({ explain: true, networkId: "net-1" });
    expect(onOk).not.toHaveBeenCalled();
  });

  it("trial-runs the statement with the sample values and shows the scalar", async () => {
    runCypherQuery.mockResolvedValue({
      exchange: {},
      ok: true,
      result: { columns: [{ name: "value" }], entries: [{ value: 41 }] },
    });
    render(
      <ObjectTypeLogicAttributeEditDrawer
        allData={person}
        attrInfo={{} as ObjectTypeLogicProperty}
        logicFields={[]}
        networkId="net-1"
        objectTypeId="person"
        onClose={vi.fn()}
        onOk={vi.fn()}
        open
      />,
    );

    await editAsCypher();
    fireEvent.change(screen.getByLabelText("knowledgeNetwork.objectTypeLogicTrialSample"), {
      target: { value: "p-1" },
    });
    const run = screen.getByRole("button", { name: "knowledgeNetwork.objectTypeLogicTrialRun" });
    await waitFor(() => expect(run).toBeEnabled());
    fireEvent.click(run);

    expect((await screen.findByTestId("logic-trial-value")).textContent).toBe("41");
    expect(runCypherQuery.mock.calls.at(-1)?.[0]).toMatchObject({
      explain: false,
      parameters: { id: "p-1" },
    });
  });

  it("shows a tool-sourced property read-only with a notice and no way to save", async () => {
    render(
      <ObjectTypeLogicAttributeEditDrawer
        allData={person}
        attrInfo={{
          dataSource: { boxId: "b", name: "Weather", toolId: "t", type: "tool" },
          displayName: "Weather",
          name: "weather",
          type: "tool",
        }}
        logicFields={[]}
        onClose={vi.fn()}
        onOk={vi.fn()}
        open
      />,
    );

    expect(await screen.findByText("knowledgeNetwork.objectTypeLogicToolRetired")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "common.ok" })).toBeNull();
    expect(screen.queryByLabelText("statement")).toBeNull();
  });

  const renderDrawer = (open: boolean) => (
    <ObjectTypeLogicAttributeEditDrawer
      allData={person}
      attrInfo={{} as ObjectTypeLogicProperty}
      logicFields={[]}
      networkId="net-1"
      objectTypeId="person"
      onClose={vi.fn()}
      onOk={vi.fn()}
      open={open}
    />
  );
  const okRun = (value: number) => ({
    exchange: {},
    ok: true,
    result: { columns: [{ name: "value" }], entries: [{ value }] },
  });

  it("drops a trial answer that arrives after the statement was edited", async () => {
    let resolve: (run: unknown) => void = () => undefined;
    runCypherQuery.mockReturnValue(new Promise((done) => (resolve = done)));
    render(renderDrawer(true));

    await editAsCypher();
    const run = screen.getByRole("button", { name: "knowledgeNetwork.objectTypeLogicTrialRun" });
    await waitFor(() => expect(run).toBeEnabled());
    fireEvent.click(run);
    fireEvent.change(screen.getByLabelText("statement"), {
      target: { value: "MATCH (n:person) WHERE n.pid = $id RETURN n.age AS value" },
    });
    resolve(okRun(7));

    await waitFor(() => expect(runCypherQuery).toHaveBeenCalledTimes(1));
    await new Promise((done) => setTimeout(done, 20));
    expect(screen.queryByTestId("logic-trial-value")).toBeNull();
  });

  it("fills the samples from an instance of the object type, until one is typed", async () => {
    sampleData.mockResolvedValue({ columns: [], name: "person", rows: [{ pid: "p-7" }] });
    runCypherQuery.mockResolvedValue(okRun(3));
    render(renderDrawer(true));

    const sample = screen.getByLabelText<HTMLInputElement>(
      "knowledgeNetwork.objectTypeLogicTrialSample",
    );
    await waitFor(() => expect(sample.value).toBe("p-7"));
    expect(sampleData).toHaveBeenCalledWith("net-1", "person");

    await editAsCypher();
    const run = screen.getByRole("button", { name: "knowledgeNetwork.objectTypeLogicTrialRun" });
    await waitFor(() => expect(run).toBeEnabled());
    fireEvent.click(run);
    expect((await screen.findByTestId("logic-trial-value")).textContent).toBe("3");
    expect(runCypherQuery.mock.calls.at(-1)?.[0]).toMatchObject({ parameters: { id: "p-7" } });

    // A typed sample wins, even an empty one.
    fireEvent.change(sample, { target: { value: "" } });
    expect(sample.value).toBe("");
    fireEvent.change(sample, { target: { value: "p-1" } });
    fireEvent.click(run);
    await waitFor(() =>
      expect(runCypherQuery.mock.calls.at(-1)?.[0]).toMatchObject({ parameters: { id: "p-1" } }),
    );
  });

  it("views the instances, filters them, and takes one as the sample", async () => {
    instances.mockResolvedValue({ rows: [{ pid: "p-1" }, { pid: "p-2" }], total: 2 });
    runCypherQuery.mockResolvedValue(okRun(1));
    render(renderDrawer(true));

    fireEvent.click(await screen.findByText("knowledgeNetwork.objectTypeLogicData.view"));
    expect(await screen.findByText("p-2")).toBeTruthy();
    expect(instances).toHaveBeenLastCalledWith("net-1", "person", {
      condition: undefined,
      limit: 20,
    });

    // A literal %, _ or \ is escaped in the LIKE pattern a "contains" filter sends.
    await choose("knowledgeNetwork.objectTypeLogicData.field", "Person ID (pid)");
    fireEvent.change(screen.getByLabelText("knowledgeNetwork.objectTypeLogicData.value"), {
      target: { value: "p_2%" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "knowledgeNetwork.objectTypeLogicData.search" }),
    );
    await waitFor(() =>
      expect(instances).toHaveBeenLastCalledWith("net-1", "person", {
        condition: { field: "pid", operation: "like", value: "%p\\_2\\%%" },
        limit: 20,
      }),
    );

    const picks = await screen.findAllByRole("button", {
      name: "knowledgeNetwork.objectTypeLogicData.pick",
    });
    fireEvent.click(picks[1]);
    await waitFor(() =>
      expect(
        screen.getByLabelText<HTMLInputElement>("knowledgeNetwork.objectTypeLogicTrialSample")
          .value,
      ).toBe("p-2"),
    );
  });

  it("leaves the samples empty for an object type that is not saved yet", async () => {
    render(
      <ObjectTypeLogicAttributeEditDrawer
        allData={person}
        attrInfo={{} as ObjectTypeLogicProperty}
        logicFields={[]}
        networkId="net-1"
        onClose={vi.fn()}
        onOk={vi.fn()}
        open
      />,
    );

    await screen.findByLabelText(builderKey("kind"));
    expect(sampleData).not.toHaveBeenCalled();
    expect(
      screen.getByLabelText<HTMLInputElement>("knowledgeNetwork.objectTypeLogicTrialSample").value,
    ).toBe("");
  });

  it("does not carry a trial answer or sample over a close and reopen", async () => {
    runCypherQuery.mockResolvedValue(okRun(5));
    const view = render(renderDrawer(true));

    await editAsCypher();
    fireEvent.change(screen.getByLabelText("knowledgeNetwork.objectTypeLogicTrialSample"), {
      target: { value: "p-1" },
    });
    const run = screen.getByRole("button", { name: "knowledgeNetwork.objectTypeLogicTrialRun" });
    await waitFor(() => expect(run).toBeEnabled());
    fireEvent.click(run);
    expect((await screen.findByTestId("logic-trial-value")).textContent).toBe("5");

    view.rerender(renderDrawer(false));
    view.rerender(renderDrawer(true));

    // Reopened in the form, with the key's binding but no sample.
    await screen.findByLabelText(builderKey("kind"));
    expect(screen.queryByLabelText("statement")).toBeNull();
    expect(screen.queryByTestId("logic-trial-value")).toBeNull();
    expect(
      screen.getByLabelText<HTMLInputElement>("knowledgeNetwork.objectTypeLogicTrialSample").value,
    ).toBe("");
  });
  const ordersOfPerson = () =>
    relationPage.mockResolvedValue({
      entries: [
        {
          id: "buys",
          name: "Buys",
          sourceObjectTypeId: "order",
          sourceObjectTypeName: "Order",
          targetObjectTypeId: "person",
          targetObjectTypeName: "Person",
        },
      ],
      totalCount: 1,
    });
  const savedProperty = (statement: string): ObjectTypeLogicProperty => ({
    dataSource: { statement, type: "cypher" },
    displayName: "Orders",
    name: "orders",
    parameters: [{ id: "p-id", name: "id", value: "pid", valueFrom: "property" }],
    type: "cypher",
  });
  const drawerFor = (attrInfo: ObjectTypeLogicProperty, onOk = vi.fn()) => (
    <ObjectTypeLogicAttributeEditDrawer
      allData={person}
      attrInfo={attrInfo}
      logicFields={[]}
      networkId="net-1"
      objectTypeId="person"
      onClose={vi.fn()}
      onOk={onOk}
      open
    />
  );

  it("sums a property of the related objects that meet a condition, built from the form", async () => {
    ordersOfPerson();
    runCypherQuery.mockResolvedValue(okRun(0));
    const onOk = vi.fn();
    render(drawerFor({} as ObjectTypeLogicProperty, onOk));

    await waitFor(() =>
      expect(relationPage).toHaveBeenCalledWith(
        "net-1",
        expect.objectContaining({ boundObjectTypeId: "person" }),
      ),
    );
    await choose(builderKey("hop"), builderKey("hopIn"));
    await choose(builderKey("aggregate"), builderKey("aggregates.sum"));
    await choose(builderKey("property"), "Amount (amount)");
    fireEvent.click(screen.getByText(builderKey("filterAdd")));
    await choose(builderKey("filterProperty"), "Status (status)");
    fireEvent.change(screen.getByLabelText(builderKey("filterValue")), {
      target: { value: "open" },
    });

    const statement = [
      "MATCH (n:person)<-[:buys]-(m:order)",
      "WHERE n.pid = $id",
      "  AND m.status = 'open'",
      "RETURN sum(m.amount) AS value",
    ].join("\n");
    expect(screen.getByTestId("logic-statement-preview").textContent).toBe(statement);
    fireEvent.change(screen.getByLabelText("knowledgeNetwork.objectTypePropertyName"), {
      target: { value: "open_amount" },
    });
    fireEvent.click(screen.getByRole("button", { name: "common.ok" }));

    await waitFor(() => expect(onOk).toHaveBeenCalled());
    expect(onOk.mock.calls[0][0]).toMatchObject({
      dataSource: { statement, type: "cypher" },
      parameters: [{ name: "id", value: "pid", valueFrom: "property" }],
    });
    expect(runCypherQuery.mock.calls.at(-1)?.[0]).toMatchObject({
      explain: true,
      query: statement,
    });
  });

  it("opens a saved statement in the form when it has a form's shape, and as Cypher otherwise", async () => {
    ordersOfPerson();
    const view = render(
      drawerFor(
        savedProperty(
          "MATCH (n:person)<-[:buys]-(m:order) WHERE n.pid = $id RETURN count(m) AS value",
        ),
      ),
    );

    expect((await screen.findByTestId("logic-statement-preview")).textContent).toBe(
      "MATCH (n:person)<-[:buys]-(m:order) WHERE n.pid = $id RETURN count(m) AS value",
    );
    expect(screen.getByRole("radio", { name: builderKey("kinds.aggregate") })).toBeChecked();
    expect(screen.queryByLabelText("statement")).toBeNull();

    view.rerender(
      drawerFor(savedProperty("MATCH (n:person) WHERE n.pid = $id WITH n RETURN n.age AS value")),
    );
    expect((await screen.findByLabelText<HTMLTextAreaElement>("statement")).value).toBe(
      "MATCH (n:person) WHERE n.pid = $id WITH n RETURN n.age AS value",
    );
  });

  it("opens a statement written as the BKN specification does in the form, and keeps it as written", async () => {
    ordersOfPerson();
    runCypherQuery.mockResolvedValue(okRun(0));
    const onOk = vi.fn();
    const written =
      "MATCH (p:person {pid: $id})<-[:buys]-(o:order)\nWHERE o.status = 'open'\nRETURN count(o)";
    render(drawerFor(savedProperty(written), onOk));

    expect((await screen.findByTestId("logic-statement-preview")).textContent).toBe(written);
    expect(screen.getByRole("radio", { name: builderKey("kinds.aggregate") })).toBeChecked();
    expect(screen.getByLabelText<HTMLInputElement>(builderKey("filterValue")).value).toBe("open");

    // Saved untouched, it stays as written.
    fireEvent.click(screen.getByRole("button", { name: "common.ok" }));
    await waitFor(() => expect(onOk).toHaveBeenCalled());
    expect(onOk.mock.calls[0][0]).toMatchObject({ dataSource: { statement: written } });
  });

  it("asks before rebuilding a statement the form cannot show", async () => {
    render(drawerFor({} as ObjectTypeLogicProperty));

    const statement = await editAsCypher();
    fireEvent.change(statement, {
      target: { value: "MATCH (n:person) WHERE n.pid = $id WITH n RETURN n.age AS value" },
    });
    fireEvent.click(screen.getByText(builderKey("modeBuilder")));

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText("statement")).not.toBeNull();
    act(() => {
      (confirm.mock.calls[0][0] as { onOk: () => void }).onOk();
    });
    expect(await screen.findByLabelText(builderKey("kind"))).not.toBeNull();
    expect(screen.queryByTestId("logic-statement-preview")).toBeNull();
  });

  it("goes back to the form without asking when the Cypher still has a form's shape", async () => {
    render(drawerFor({} as ObjectTypeLogicProperty));

    fireEvent.change(await editAsCypher(), {
      target: { value: "MATCH (n:person) WHERE n.pid = $id RETURN coalesce(n.age, 0) AS value" },
    });
    fireEvent.click(screen.getByText(builderKey("modeBuilder")));

    expect(confirm).not.toHaveBeenCalled();
    expect(screen.getByRole("radio", { name: builderKey("kinds.expression") })).toBeChecked();
    expect(screen.getByLabelText<HTMLTextAreaElement>(builderKey("expressionText")).value).toBe(
      "coalesce(n.age, 0)",
    );
  });

  it("keeps an unfinished form when the Cypher it started with comes back untouched", async () => {
    ordersOfPerson();
    render(drawerFor({} as ObjectTypeLogicProperty));

    await waitFor(() => expect(relationPage).toHaveBeenCalled());
    await choose(builderKey("hop"), builderKey("hopIn"));
    await choose(builderKey("aggregate"), builderKey("aggregates.sum"));
    // With nothing to sum yet, the Cypher tab starts from a statement of its own.
    expect((await editAsCypher()).value).toContain("RETURN n.");
    fireEvent.click(screen.getByText(builderKey("modeBuilder")));

    expect(confirm).not.toHaveBeenCalled();
    expect(screen.getByRole("radio", { name: builderKey("kinds.aggregate") })).toBeChecked();
    expect(screen.queryByTestId("logic-statement-preview")).toBeNull();
    // The relation and the statistic are still chosen: picking the property completes it.
    await choose(builderKey("property"), "Amount (amount)");
    expect(screen.getByTestId("logic-statement-preview").textContent).toBe(
      "MATCH (n:person)<-[:buys]-(m:order)\nWHERE n.pid = $id\nRETURN sum(m.amount) AS value",
    );
  });

  it("asks the Cypher Agent and shows an answer in a form's shape in the form", async () => {
    ordersOfPerson();
    generateCypher.mockResolvedValue({
      answer: "",
      query: "MATCH (n:person)<-[:buys]-(m:order)\nWHERE n.pid = $id\nRETURN count(m) AS value",
      threadId: "thread",
    });
    render(drawerFor({} as ObjectTypeLogicProperty));

    const input = await screen.findByLabelText("knowledgeNetwork.objectTypeLogicAi.input");
    await waitFor(() => expect(input).toBeEnabled());
    fireEvent.change(input, { target: { value: "how many orders" } });
    fireEvent.click(
      screen.getByRole("button", { name: "knowledgeNetwork.objectTypeLogicAi.generate" }),
    );

    expect((await screen.findByTestId("logic-statement-preview")).textContent).toContain(
      "RETURN count(m) AS value",
    );
    expect(screen.getByRole("radio", { name: builderKey("kinds.aggregate") })).toBeChecked();
    expect(screen.getByText("knowledgeNetwork.objectTypeLogicAi.done")).not.toBeNull();
    const request = generateCypher.mock.calls[0][0] as { knId: string; message: string };
    expect(request.knId).toBe("kn-1");
    expect(request.message).toContain("knowledgeNetwork.objectTypeLogicAi.request");
    expect(request.message).toContain("- knowledgeNetwork.objectTypeLogicAi.anchor");
    expect(request.message).toContain("- knowledgeNetwork.objectTypeLogicAi.fidelity");
  });

  const askForUnsupported = async () => {
    render(drawerFor({} as ObjectTypeLogicProperty));
    const input = await screen.findByLabelText("knowledgeNetwork.objectTypeLogicAi.input");
    await waitFor(() => expect(input).toBeEnabled());
    fireEvent.change(input, { target: { value: "promised date 30 days after the order date" } });
    fireEvent.click(
      screen.getByRole("button", { name: "knowledgeNetwork.objectTypeLogicAi.generate" }),
    );
  };

  it("shows the Agent's explanation when its answer holds no query", async () => {
    generateCypher.mockResolvedValue({
      answer: "  Cypher has no date arithmetic, so 30 days cannot be expressed.\n",
      query: null,
      threadId: "thread",
    });
    await askForUnsupported();

    expect(
      await screen.findByText("Cypher has no date arithmetic, so 30 days cannot be expressed."),
    ).not.toBeNull();
    expect(screen.queryByText("knowledgeNetwork.objectTypeLogicAi.noQuery")).toBeNull();
  });

  it("keeps the generic message when the answer without a query is empty", async () => {
    generateCypher.mockResolvedValue({ answer: "  \n", query: null, threadId: "thread" });
    await askForUnsupported();

    expect(await screen.findByText("knowledgeNetwork.objectTypeLogicAi.noQuery")).not.toBeNull();
  });

  it("puts an answer the form cannot show in the Cypher editor, with its parameters", async () => {
    generateCypher.mockResolvedValue({
      answer: "",
      query: "MATCH (n:person) WHERE n.pid = $id AND n.age > $floor RETURN n.age AS value",
      threadId: "thread",
    });
    render(drawerFor({} as ObjectTypeLogicProperty));

    const input = await screen.findByLabelText("knowledgeNetwork.objectTypeLogicAi.input");
    await waitFor(() => expect(input).toBeEnabled());
    fireEvent.change(input, { target: { value: "age above a floor" } });
    fireEvent.click(
      screen.getByRole("button", { name: "knowledgeNetwork.objectTypeLogicAi.generate" }),
    );

    expect((await screen.findByLabelText<HTMLTextAreaElement>("statement")).value).toContain(
      "n.age > $floor",
    );
    expect(screen.getByText("$floor")).not.toBeNull();
  });

  it("completes the relations around the object type and the properties they lead to", async () => {
    ordersOfPerson();
    render(drawerFor({} as ObjectTypeLogicProperty));

    await editAsCypher();
    await waitFor(() => expect(editorSchema?.properties.order).toBeDefined());
    expect(editorSchema?.relationTypes).toEqual([
      { id: "buys", name: "Buys", sourceId: "order", targetId: "person" },
    ]);
    expect(editorSchema?.objectTypes.map((item) => item.id).sort()).toEqual(["order", "person"]);
    expect(editorSchema?.properties.order.map((item) => item.name)).toEqual(["amount", "status"]);
    expect(editorSchema?.properties.person.map((item) => item.name)).toEqual(["pid"]);
  });
});
