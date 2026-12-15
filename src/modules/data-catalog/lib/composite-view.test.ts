/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { describe, expect, it } from "vitest";
import { compositeDraftFromDefinition, prepareCompositeDefinition } from "./composite-view";
import { parseFilterTree } from "./filter-tree";
import type { CompositeSource, CompositeViewDefinition } from "../types/data-catalog";

const orders: CompositeSource = {
  id: "orders",
  type: "resource",
  resource_id: "res-orders",
  columns: [{ source_field: "id", output_field: "order_id" }],
};
const customers: CompositeSource = {
  id: "customers",
  type: "resource",
  resource_id: "res-customers",
  columns: [],
};
const schema = new Map([
  [
    "orders",
    [
      { name: "id", type: "integer" },
      { name: "customer_id", type: "integer" },
    ],
  ],
  [
    "customers",
    [
      { name: "id", type: "integer" },
      { name: "status", type: "string" },
    ],
  ],
]);

describe("composite view definitions", () => {
  it("preserves saved output aliases and the exact alias referenced by a result filter", () => {
    const alias = " order_id";
    const definition: CompositeViewDefinition = {
      id: "joined",
      type: "inner_join",
      left: { ...orders, columns: [{ source_field: "id", output_field: alias }] },
      right: { ...customers, columns: [{ source_field: "id", output_field: "order_id" }] },
      on: [{ left_field: "id", right_field: "id" }],
      filter_condition: { field: alias, operation: ">", value: 7 },
    };
    expect(
      prepareCompositeDefinition(compositeDraftFromDefinition(definition), schema),
    ).toMatchObject({
      definition: {
        left: definition.left,
        right: definition.right,
        filter_condition: { operation: "and", sub_conditions: [{ field: alias, value: 7 }] },
      },
    });
  });

  it("retargets an edited result filter using the published type of a restricted source", () => {
    const savedFilter = { field: "order_id", operation: ">", value: 7 };
    const definition: CompositeViewDefinition = {
      id: "joined",
      type: "inner_join",
      left: orders,
      right: customers,
      on: [{ left_field: "id", right_field: "id" }],
      filter_condition: savedFilter,
    };
    const knownFields = new Map([[customers.id, schema.get(customers.id)!]]);
    const preserved = {
      sources: new Map([[orders.id, orders]]),
      schema: [{ name: "order_id", type: "integer" }],
      resultFilter: savedFilter,
    };
    const draft = compositeDraftFromDefinition(definition);
    draft.inputs[0].columns[0].outputField = "order_key";
    expect(prepareCompositeDefinition(draft, knownFields, preserved)).toEqual({
      error: "invalidField",
    });
    draft.filter = parseFilterTree({ ...savedFilter, field: "order_key" });
    expect(prepareCompositeDefinition(draft, knownFields, preserved)).toMatchObject({
      definition: {
        filter_condition: { operation: "and", sub_conditions: [{ field: "order_key", value: 7 }] },
      },
    });
  });

  it("binds JOIN keys and source filters to physical fields and the result filter to outputs", () => {
    const sourceFilter = { field: "status", operation: "==", value_from: "const", value: "active" };
    const resultFilter = { field: "order_id", operation: ">", value_from: "const", value: 7 };
    const definition: CompositeViewDefinition = {
      id: "orders-with-customers",
      type: "left_join",
      left: orders,
      right: { ...customers, filter_condition: sourceFilter },
      on: [{ left_field: "customer_id", right_field: "id" }],
      filter_condition: resultFilter,
    };
    const draft = compositeDraftFromDefinition(definition);
    expect(prepareCompositeDefinition(draft, schema)).toMatchObject({
      definition: {
        id: definition.id,
        left: orders,
        right: {
          ...customers,
          filter_condition: { operation: "and", sub_conditions: [sourceFilter] },
        },
        on: definition.on,
        filter_condition: { operation: "and", sub_conditions: [resultFilter] },
      },
    });

    draft.on[0].right_field = "status";
    expect(prepareCompositeDefinition(draft, schema)).toEqual({ error: "invalidJoin" });
  });

  it("rejects positionally incompatible UNION branches and preserves their order", () => {
    const customerBranch = {
      ...customers,
      columns: [{ source_field: "id", output_field: "order_id" }],
    };
    const archivedOrders = { ...orders, id: "archive" };
    const definition: CompositeViewDefinition = {
      id: "order-union",
      type: "union",
      inputs: [orders, archivedOrders, customerBranch],
    };
    const draft = compositeDraftFromDefinition(definition);
    const unionSchema = new Map(schema);
    unionSchema.set("archive", schema.get("orders") ?? []);
    expect(prepareCompositeDefinition(draft, unionSchema)).toMatchObject({ definition });
    draft.unionColumns[0].fields.customers = "status";
    expect(prepareCompositeDefinition(draft, unionSchema)).toEqual({
      error: "invalidColumns",
      node: "customers",
    });
    unionSchema.delete(orders.id);
    const preserved = { sources: new Map([[orders.id, orders]]), resultFilter: undefined };
    expect(prepareCompositeDefinition(draft, unionSchema, preserved)).toEqual({
      error: "invalidColumns",
      node: "customers",
    });
    draft.unionColumns[0].fields.customers = "id";
    expect(prepareCompositeDefinition(draft, unionSchema, preserved)).toMatchObject({ definition });
    draft.inputs[0].resourceId = "other-table";
    expect(prepareCompositeDefinition(draft, unionSchema, preserved)).toEqual({
      error: "invalidSources",
      node: orders.id,
    });
  });
});
