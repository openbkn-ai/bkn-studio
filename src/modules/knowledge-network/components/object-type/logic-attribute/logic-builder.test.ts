/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { describe, expect, it } from "vitest";

import {
  compileLogicSpec,
  emptyLogicSpec,
  logicAgentMessage,
  logicHopOptions,
  parseLogicStatement,
  type LogicBuilderSpec,
} from "./logic-builder";

const supplier = { objectTypeId: "supplier", primaryKeys: ["supplier_code"] };
const toOrders = { direction: "in" as const, objectTypeId: "po", relationTypeId: "po2sup" };
const types = { biztime: "date", closed: "boolean", qty: "decimal", status: "string" };

const spec = (patch: Partial<LogicBuilderSpec>): LogicBuilderSpec => ({
  ...emptyLogicSpec("aggregate"),
  ...patch,
});
/** An expression on the instance, written out or read from its text. */
const custom = (expression: string): LogicBuilderSpec => ({
  ...emptyLogicSpec("expression"),
  expression,
  expressionMode: "custom",
});

describe("compileLogicSpec", () => {
  it("counts the related objects found back along a relation from the current instance", () => {
    expect(compileLogicSpec(spec({ hop: toOrders }), supplier)).toBe(
      [
        "MATCH (n:supplier)<-[:po2sup]-(m:po)",
        "WHERE n.supplier_code = $id",
        "RETURN count(m) AS value",
      ].join("\n"),
    );
  });

  it("writes each filter value as a literal of its property's type", () => {
    const statement = compileLogicSpec(
      spec({
        aggregate: "sum",
        filters: [
          { operator: "eq", property: "status", value: "it's open" },
          { operator: "gte", property: "qty", value: "12345678901234567890" },
          { operator: "eq", property: "closed", value: "false" },
          { operator: "isNotNull", property: "biztime" },
          { operator: "contains", property: "status", value: "100" },
        ],
        hop: { ...toOrders, direction: "out" },
        property: "qty",
      }),
      { ...supplier, propertyTypes: types },
    );
    expect(statement).toBe(
      [
        "MATCH (n:supplier)-[:po2sup]->(m:po)",
        "WHERE n.supplier_code = $id",
        "  AND m.status = 'it\\'s open'",
        "  AND m.qty >= 12345678901234567890",
        "  AND m.closed = false",
        "  AND m.biztime IS NOT NULL",
        "  AND m.status CONTAINS '100'",
        "RETURN sum(m.qty) AS value",
      ].join("\n"),
    );
  });

  it("takes the first related value in the chosen order, and only one", () => {
    expect(
      compileLogicSpec(
        spec({ hop: toOrders, kind: "lookup", orderBy: "biztime", property: "status" }),
        supplier,
      ),
    ).toBe(
      [
        "MATCH (n:supplier)<-[:po2sup]-(m:po)",
        "WHERE n.supplier_code = $id",
        "RETURN m.status AS value",
        "ORDER BY m.biztime DESC",
        "LIMIT 1",
      ].join("\n"),
    );
  });

  it("returns an expression over the current instance", () => {
    expect(
      compileLogicSpec(custom(" n.qty - n.invqty "), {
        objectTypeId: "order-line",
        primaryKeys: ["order-no", "line"],
      }),
    ).toBe(
      [
        "MATCH (n:`order-line`)",
        "WHERE n.`order-no` = $`order-no` AND n.line = $line",
        "RETURN n.qty - n.invqty AS value",
      ].join("\n"),
    );
  });

  it("builds arithmetic on two properties, or one and a number, and rounds it", () => {
    const arithmetic = (patch: Partial<LogicBuilderSpec["arithmetic"]>) =>
      compileLogicSpec(
        {
          ...emptyLogicSpec("expression"),
          arithmetic: { operator: "-", rightIsNumber: false, ...patch },
        },
        supplier,
      )?.split("\n")[2];
    expect(arithmetic({ left: "qty", right: "invqty" })).toBe("RETURN n.qty - n.invqty AS value");
    // Division keeps decimals: two integers divided are refused.
    expect(arithmetic({ decimals: 2, left: "qty", operator: "/", right: "price" })).toBe(
      "RETURN round(n.qty * 1.0 / n.price, 2) AS value",
    );
    expect(
      arithmetic({ decimals: 0, left: "qty", operator: "*", right: "-1.5", rightIsNumber: true }),
    ).toBe("RETURN round(n.qty * -1.5) AS value");
    expect(arithmetic({ left: "qty", right: "abc", rightIsNumber: true })).toBeUndefined();
    expect(arithmetic({ left: "qty" })).toBeUndefined();
  });

  it("builds a condition with results that are both numbers or both text", () => {
    const condition = (patch: Partial<LogicBuilderSpec["condition"]>) =>
      compileLogicSpec(
        {
          ...emptyLogicSpec("expression"),
          condition: { otherwise: "", then: "", when: { operator: "eq" }, ...patch },
          expressionMode: "condition",
        },
        { ...supplier, propertyTypes: types },
      )?.split("\n")[2];
    expect(
      condition({
        otherwise: "低",
        then: "高",
        when: { operator: "gt", property: "qty", value: "100" },
      }),
    ).toBe("RETURN CASE WHEN n.qty > 100 THEN '高' ELSE '低' END AS value");
    expect(
      condition({ otherwise: "0", then: "1", when: { operator: "isNull", property: "biztime" } }),
    ).toBe("RETURN CASE WHEN n.biztime IS NULL THEN 1 ELSE 0 END AS value");
    // A number with a text is written as text; an empty otherwise gives null.
    expect(
      condition({
        otherwise: "无",
        then: "1",
        when: { operator: "eq", property: "status", value: "1" },
      }),
    ).toBe("RETURN CASE WHEN n.status = '1' THEN '1' ELSE '无' END AS value");
    expect(
      condition({ then: "yes", when: { operator: "eq", property: "closed", value: "true" } }),
    ).toBe("RETURN CASE WHEN n.closed = true THEN 'yes' END AS value");
    expect(condition({ when: { operator: "gt", property: "qty", value: "1" } })).toBeUndefined();
  });

  it("answers null while the form is incomplete", () => {
    expect(compileLogicSpec(spec({}), supplier)).toBeNull();
    expect(compileLogicSpec(spec({ aggregate: "max", hop: toOrders }), supplier)).toBeNull();
    expect(
      compileLogicSpec(
        spec({ filters: [{ operator: "eq", property: "qty" }], hop: toOrders }),
        supplier,
      ),
    ).toBeNull();
    expect(compileLogicSpec(spec({ hop: toOrders, kind: "lookup" }), supplier)).toBeNull();
    expect(compileLogicSpec(emptyLogicSpec("expression"), supplier)).toBeNull();
  });
});

describe("parseLogicStatement", () => {
  const roundTrips: Array<[string, LogicBuilderSpec]> = [
    ["count", spec({ hop: toOrders })],
    [
      "count distinct with filters",
      spec({
        aggregate: "countDistinct",
        filters: [
          { operator: "ne", property: "status", value: "a \\ b 'c'" },
          { literal: "number", operator: "lt", property: "qty", value: "-5.5" },
          { operator: "startsWith", property: "status", value: "01" },
          { operator: "isNull", property: "biztime" },
        ],
        hop: toOrders,
        property: "status",
      }),
    ],
    [
      "average",
      spec({ aggregate: "avg", hop: { ...toOrders, direction: "out" }, property: "qty" }),
    ],
    [
      "lookup in ascending order",
      spec({ hop: toOrders, kind: "lookup", order: "asc", orderBy: "biztime", property: "status" }),
    ],
    ["lookup of any one", spec({ hop: toOrders, kind: "lookup", property: "status" })],
    ["custom expression", custom("coalesce(n.qty, 0) * 2")],
    [
      "arithmetic",
      {
        ...emptyLogicSpec("expression"),
        arithmetic: {
          decimals: 2,
          left: "qty",
          operator: "/",
          right: "price",
          rightIsNumber: false,
        },
        expression: "round(n.qty * 1.0 / n.price, 2)",
      },
    ],
    [
      "arithmetic with a number",
      {
        ...emptyLogicSpec("expression"),
        arithmetic: { left: "qty", operator: "-", right: "-3", rightIsNumber: true },
        expression: "n.qty - -3",
      },
    ],
    [
      "condition",
      {
        ...emptyLogicSpec("expression"),
        condition: {
          otherwise: "",
          then: "yes",
          when: { literal: "number", operator: "gt", property: "qty", value: "0" },
        },
        expression: "CASE WHEN n.qty > 0 THEN 'yes' END",
        expressionMode: "condition",
      },
    ],
  ];

  it.each(roundTrips)("reads back the %s the form wrote", (_name, original) => {
    const statement = compileLogicSpec(original, { ...supplier, propertyTypes: types });
    expect(statement).not.toBeNull();
    expect(parseLogicStatement(statement ?? "", supplier)).toEqual(original);
  });

  it("reads a statement written by hand in a form's shape, whatever its spacing and case", () => {
    expect(
      parseLogicStatement(
        "match (n:`supplier`)<-[:po2sup]-(m:po) where n.supplier_code=$id and m.qty>100 return COUNT(*) as value;",
        supplier,
      ),
    ).toEqual(
      spec({
        filters: [{ literal: "number", operator: "gt", property: "qty", value: "100" }],
        hop: toOrders,
      }),
    );
  });

  it("writes a value back as it was written while the property's type is not known", () => {
    const written = [
      "MATCH (n:supplier)<-[:po2sup]-(m:po)",
      "WHERE n.supplier_code = $id",
      "  AND m.qty > 10",
      "  AND m.code = '10'",
      "  AND m.closed = false",
      "RETURN count(m) AS value",
    ].join("\n");
    const parsed = parseLogicStatement(written, supplier);
    expect(parsed?.filters).toEqual([
      { literal: "number", operator: "gt", property: "qty", value: "10" },
      { operator: "eq", property: "code", value: "10" },
      { literal: "boolean", operator: "eq", property: "closed", value: "false" },
    ]);
    const read = parsed as LogicBuilderSpec;
    // The related object type not read yet, or not readable.
    expect(compileLogicSpec(read, supplier)).toBe(written);
    expect(compileLogicSpec(read, { ...supplier, propertyTypes: {} })).toBe(written);
    // Once it is read, the property types decide.
    expect(
      compileLogicSpec(read, {
        ...supplier,
        propertyTypes: { closed: "string", code: "integer", qty: "string" },
      }),
    ).toBe(
      written.replace("> 10", "> '10'").replace("= '10'", "= 10").replace("= false", "= 'false'"),
    );
  });

  it("reads the same statement written otherwise", () => {
    const count = spec({ hop: toOrders });
    const open = spec({
      filters: [{ operator: "eq", property: "status", value: "open" }],
      hop: toOrders,
    });
    const latest = spec({ hop: toOrders, kind: "lookup", orderBy: "biztime", property: "status" });
    const cases: Array<[string, LogicBuilderSpec]> = [
      // other variables, a relationship variable, no column name or another one
      ["MATCH (s:supplier)<-[:po2sup]-(o:po) WHERE s.supplier_code = $id RETURN count(o)", count],
      [
        "MATCH (n:supplier)<-[r:po2sup]-(m:po) WHERE n.supplier_code = $id RETURN count(*) AS total",
        count,
      ],
      // the key in a property map, as the BKN specification writes it
      ["MATCH (s:supplier {supplier_code: $id})<-[:po2sup]-(o:po) RETURN count(o)", count],
      // the related node first, and a filter in its property map
      [
        "MATCH (o:po {status: 'open'})-[:po2sup]->(s:supplier {supplier_code: $id}) RETURN count(o)",
        open,
      ],
      [
        "MATCH (o:po)-[:po2sup]->(s:supplier) WHERE o.status = 'open' AND s.supplier_code = $id RETURN count(o)",
        open,
      ],
      [
        "MATCH (s:supplier {supplier_code: $supplier_code})<-[:po2sup]-(o:po)\nRETURN o.status ORDER BY o.biztime DESC LIMIT 1",
        latest,
      ],
    ];
    for (const [statement, expected] of cases) {
      expect(parseLogicStatement(statement, supplier), statement).toEqual(expected);
    }
    // An expression is read with its variable renamed to the form's.
    expect(
      parseLogicStatement(
        "MATCH (s:supplier {supplier_code: $id}) RETURN s.qty * s.price + size(s.name)",
        supplier,
      ),
    ).toEqual(custom("n.qty * n.price + size(n.name)"));
  });

  it("finds the current instance by a parameter bound to its key, whatever its name", () => {
    const statement = "MATCH (n:supplier) WHERE n.supplier_code = $code RETURN n.qty";
    const bound = (valueFrom: string, value?: string) => ({
      ...supplier,
      parameters: [{ name: "code", value, valueFrom }],
    });
    expect(parseLogicStatement(statement, bound("property", "supplier_code"))).toEqual(
      custom("n.qty"),
    );
    // A parameter given at query time or bound elsewhere finds some other instance: no form.
    expect(parseLogicStatement(statement, bound("input"))).toBeNull();
    expect(parseLogicStatement(statement, bound("property", "name"))).toBeNull();
    expect(
      parseLogicStatement("MATCH (n:supplier) WHERE n.supplier_code = $id RETURN n.qty", {
        ...supplier,
        parameters: [{ name: "id", valueFrom: "input" }],
      }),
    ).toBeNull();
  });

  it("leaves any other statement to Cypher editing", () => {
    const others = [
      // another label, key or parameter
      "MATCH (n:po) WHERE n.supplier_code = $id RETURN n.qty AS value",
      "MATCH (n:supplier) WHERE n.name = $id RETURN n.qty AS value",
      "MATCH (n:supplier) WHERE n.supplier_code = $code RETURN n.qty AS value",
      // no key, a key twice, a key compared otherwise
      "MATCH (n:supplier) RETURN n.qty",
      "MATCH (n:supplier {supplier_code: $id}) WHERE n.supplier_code = $id RETURN n.qty",
      "MATCH (n:supplier) WHERE n.supplier_code <> $id RETURN n.qty",
      // two hops, OR, an undirected relation, the relationship variable used, no label on a node
      "MATCH (n:supplier)<-[:po2sup]-(m:po)-[:po2mat]->(x:mat) WHERE n.supplier_code = $id RETURN count(x) AS value",
      "MATCH (n:supplier)<-[:po2sup]-(m:po) WHERE n.supplier_code = $id OR m.qty > 1 RETURN count(m) AS value",
      "MATCH (n:supplier)-[:po2sup]-(m:po) WHERE n.supplier_code = $id RETURN count(m)",
      "MATCH (n:supplier)<-[r:po2sup]-(m:po) WHERE n.supplier_code = $id AND r.kind = 'a' RETURN count(m)",
      "MATCH (n:supplier)<-[:po2sup]-(m) WHERE n.supplier_code = $id RETURN count(m)",
      // filters on n, parameters in filters, functions in filters
      "MATCH (n:supplier)<-[:po2sup]-(m:po) WHERE n.supplier_code = $id AND n.status = 'a' RETURN count(m) AS value",
      "MATCH (n:supplier)<-[:po2sup]-(m:po) WHERE n.supplier_code = $id AND m.qty > $floor RETURN count(m) AS value",
      // a second column, a lookup without LIMIT 1, a clause after the expression
      "MATCH (n:supplier) WHERE n.supplier_code = $id RETURN n.a AS x, n.b AS value",
      "MATCH (n:supplier)<-[:po2sup]-(m:po) WHERE n.supplier_code = $id RETURN m.qty AS value",
      "MATCH (n:supplier)<-[:po2sup]-(m:po) WHERE n.supplier_code = $id RETURN m.qty AS value LIMIT 2",
      "MATCH (n:supplier) WHERE n.supplier_code = $id RETURN n.qty AS value ORDER BY value LIMIT 1",
      "MATCH (n:supplier) WHERE n.supplier_code = $id WITH n RETURN n.qty AS value",
      // comments, unterminated strings
      "// note\nMATCH (n:supplier) WHERE n.supplier_code = $id RETURN n.qty AS value",
      "MATCH (n:supplier)<-[:po2sup]-(m:po) WHERE n.supplier_code = $id AND m.s = 'x RETURN count(m) AS value",
      "",
    ];
    for (const statement of others) {
      expect(parseLogicStatement(statement, supplier), statement).toBeNull();
    }
  });

  it("reads arithmetic and conditions written by hand into their modes, anything else as written", () => {
    const read = (expression: string) =>
      parseLogicStatement(`MATCH (s:supplier {supplier_code: $id}) RETURN ${expression}`, supplier);
    expect(read("s.qty / s.price")?.arithmetic).toEqual({
      decimals: undefined,
      left: "qty",
      operator: "/",
      right: "price",
      rightIsNumber: false,
    });
    expect(read("ROUND(s.qty * 1 / 4)")?.arithmetic).toMatchObject({
      decimals: 0,
      operator: "/",
      right: "4",
      rightIsNumber: true,
    });
    expect(read("case when s.status = 'a' then 1 else 0 end")?.condition).toEqual({
      otherwise: "0",
      then: "1",
      when: { operator: "eq", property: "status", value: "a" },
    });
    for (const expression of [
      "s.qty - s.invqty - s.price",
      "round(s.qty - s.price, 9)",
      "s.qty",
      "CASE WHEN s.qty > 1 THEN 1 ELSE 'x' END",
      "CASE WHEN s.qty > 1 THEN '1' ELSE '0' END",
      "CASE WHEN s.qty > $floor THEN 1 END",
      "CASE s.status WHEN 'a' THEN 1 END",
    ]) {
      expect(read(expression)?.expressionMode, expression).toBe("custom");
    }
  });

  it("reads a composite key in any order", () => {
    const context = { objectTypeId: "line", primaryKeys: ["order", "no"] };
    expect(
      parseLogicStatement(
        "MATCH (n:line) WHERE n.order = $order AND n.no = $no RETURN n.qty AS value",
        context,
      ),
    ).toEqual(custom("n.qty"));
    expect(
      parseLogicStatement("MATCH (l:line {no: $no}) WHERE l.order = $order RETURN l.qty", context),
    ).toEqual(custom("n.qty"));
    // Every key, each by its own parameter.
    expect(
      parseLogicStatement("MATCH (n:line) WHERE n.order = $order RETURN n.qty", context),
    ).toBeNull();
    expect(
      parseLogicStatement(
        "MATCH (n:line) WHERE n.order = $no AND n.no = $order RETURN n.qty",
        context,
      ),
    ).toBeNull();
  });
});

describe("peers: a statistic over the current object type's own instances", () => {
  const po = { objectTypeId: "po", primaryKeys: ["entry_id"] };
  const poTypes = { qty: "decimal", status: "string", supplier: "string" };
  const peers = (patch: Partial<LogicBuilderSpec["peers"]>): LogicBuilderSpec => {
    const base = emptyLogicSpec("peers");
    return { ...base, peers: { ...base.peers, ...patch } };
  };

  it("counts every instance, from the current one so the key parameter stays in use", () => {
    expect(compileLogicSpec(peers({}), po)).toBe(
      ["MATCH (n:po)", "WHERE n.entry_id = $id", "MATCH (m:po)", "RETURN count(m) AS value"].join(
        "\n",
      ),
    );
  });

  it("keeps to the instances sharing properties with the current one, leaving it out on request", () => {
    expect(
      compileLogicSpec(
        peers({
          aggregate: "avg",
          excludeSelf: true,
          filters: [{ operator: "gt", property: "qty", value: "100" }],
          keys: ["supplier", "material"],
          property: "qty",
        }),
        { ...po, propertyTypes: poTypes },
      ),
    ).toBe(
      [
        "MATCH (n:po)",
        "WHERE n.entry_id = $id",
        "MATCH (m:po)",
        "WHERE m.supplier = n.supplier",
        "  AND m.material = n.material",
        "  AND m.entry_id <> n.entry_id",
        "  AND m.qty > 100",
        "RETURN avg(m.qty) AS value",
      ].join("\n"),
    );
  });

  it("leaves out an instance of a composite key only when every key matches", () => {
    expect(
      compileLogicSpec(peers({ excludeSelf: true }), {
        objectTypeId: "line",
        primaryKeys: ["order", "no"],
      }),
    ).toBe(
      [
        "MATCH (n:line)",
        "WHERE n.order = $order AND n.no = $no",
        "MATCH (m:line)",
        "WHERE NOT (m.order = n.order AND m.no = n.no)",
        "RETURN count(m) AS value",
      ].join("\n"),
    );
  });

  it("answers null until a summed or averaged property is chosen", () => {
    expect(compileLogicSpec(peers({ aggregate: "sum" }), po)).toBeNull();
    expect(
      compileLogicSpec(peers({ filters: [{ operator: "eq", property: "qty" }] }), po),
    ).toBeNull();
  });

  it.each([
    ["all instances", peers({})],
    ["a group", peers({ aggregate: "sum", keys: ["supplier"], property: "qty" })],
    [
      "a group without the current instance, filtered",
      peers({
        aggregate: "countDistinct",
        excludeSelf: true,
        filters: [{ operator: "eq", property: "status", value: "open" }],
        keys: ["supplier"],
        property: "status",
      }),
    ],
  ])("reads back %s", (_name, original) => {
    const statement = compileLogicSpec(original, { ...po, propertyTypes: poTypes });
    expect(parseLogicStatement(statement ?? "", po)).toEqual(original);
  });

  it("reads a composite key's exclusion back", () => {
    const line = { objectTypeId: "line", primaryKeys: ["order", "no"] };
    const original = peers({ excludeSelf: true, keys: ["sku"] });
    expect(parseLogicStatement(compileLogicSpec(original, line) ?? "", line)).toEqual(original);
  });

  it("reads the same statement written otherwise", () => {
    const group = peers({ excludeSelf: true, keys: ["supplier"] });
    for (const statement of [
      "MATCH (a:po), (b:po) WHERE a.entry_id = $id AND b.supplier = a.supplier AND b.entry_id <> a.entry_id RETURN count(b)",
      "match (o:po {entry_id: $id}) match (p:po) where o.supplier = p.supplier and not (p.entry_id = o.entry_id) return count(*) as total",
      "MATCH (m:po) MATCH (n:po {entry_id: $id}) WHERE m.supplier = n.supplier AND n.entry_id <> m.entry_id RETURN count(m)",
    ]) {
      expect(parseLogicStatement(statement, po), statement).toEqual(group);
    }
  });

  it("leaves any other statement over the same object type to Cypher editing", () => {
    for (const statement of [
      // another comparison between the two, properties of different names
      "MATCH (n:po) WHERE n.entry_id = $id MATCH (m:po) WHERE m.qty > n.qty RETURN count(m)",
      "MATCH (n:po) WHERE n.entry_id = $id MATCH (m:po) WHERE m.supplier = n.vendor RETURN count(m)",
      // a property other than the key told apart, a partial NOT
      "MATCH (n:po) WHERE n.entry_id = $id MATCH (m:po) WHERE m.supplier <> n.supplier RETURN count(m)",
      "MATCH (n:po) WHERE n.entry_id = $id MATCH (m:po) WHERE NOT (m.supplier = n.supplier) RETURN count(m)",
      // both or neither found by the key, another object type
      "MATCH (n:po) WHERE n.entry_id = $id MATCH (m:po) WHERE m.entry_id = $id RETURN count(m)",
      "MATCH (n:po) MATCH (m:po) WHERE m.supplier = n.supplier RETURN count(m)",
      "MATCH (n:po) WHERE n.entry_id = $id MATCH (m:mat) RETURN count(m)",
      // another object type written first, by itself or beside this one
      "MATCH (o:mat) MATCH (n:po) WHERE n.entry_id = $id RETURN count(o)",
      "MATCH (o:mat), (n:po) WHERE n.entry_id = $id RETURN count(o)",
      "MATCH (o:mat) MATCH (n:po {entry_id: $id}) RETURN sum(o.qty)",
      // one of the group taken instead of a statistic, a value of the current one compared
      "MATCH (n:po) WHERE n.entry_id = $id MATCH (m:po) WHERE m.supplier = n.supplier RETURN m.qty LIMIT 1",
      "MATCH (n:po) WHERE n.entry_id = $id MATCH (m:po) WHERE n.status = 'a' RETURN count(m)",
      // a relation, then a comparison across it
      "MATCH (n:po)-[:po2po]->(m:po) WHERE n.entry_id = $id AND m.supplier = n.supplier RETURN count(m)",
    ]) {
      expect(parseLogicStatement(statement, po), statement).toBeNull();
    }
  });
});

describe("logicHopOptions", () => {
  it("steps along relations from the type and back along relations to it, both for a self relation", () => {
    const options = logicHopOptions("bom", [
      {
        id: "bom2mat",
        name: "BOM material",
        sourceObjectTypeId: "bom",
        targetObjectTypeId: "material",
        targetObjectTypeName: "Material",
      },
      {
        id: "prod2bom",
        name: "Product BOM",
        sourceObjectTypeId: "product",
        sourceObjectTypeName: "Product",
        targetObjectTypeId: "bom",
      },
      { id: "parent", name: "", sourceObjectTypeId: "bom", targetObjectTypeId: "bom" },
    ]);
    expect(
      options.map((option) => [option.key, option.objectTypeName, option.relationName]),
    ).toEqual([
      ["out:bom2mat:material", "Material", "BOM material"],
      ["in:prod2bom:product", "Product", "Product BOM"],
      ["out:parent:bom", "bom", "parent"],
      ["in:parent:bom", "bom", "parent"],
    ]);
  });
});

describe("logicAgentMessage", () => {
  it("states the request, the rules and the current statement", () => {
    const message = logicAgentMessage(
      { answer: "A", contract: "C", current: "Now:", request: "R", rules: ["one", "two"] },
      " MATCH (n:x) RETURN 1 AS value ",
    );
    expect(message).toBe(
      "R\nC\n- one\n- two\n- A\nNow:\n```cypher\nMATCH (n:x) RETURN 1 AS value\n```",
    );
    expect(
      logicAgentMessage(
        { answer: "A", contract: "C", current: "Now:", request: "R", rules: [] },
        "",
      ),
    ).toBe("R\nC\n- A");
  });
});
