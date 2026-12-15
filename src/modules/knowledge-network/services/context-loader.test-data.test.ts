/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { afterEach, describe, expect, it } from "vitest";

/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */

import { registerExtension, resetExtensionsForTesting } from "@/framework/extension/registry";

import {
  CONTEXT_LOADER_OPS,
  restContextLoaderOps,
  buildTestData,
  opSupportsTestData,
  pickQueryableObjectType,
  synthesizeOp,
  type KnDetail,
  type KnObjectType,
} from "@/modules/knowledge-network/services/context-loader.service";

const opById = (id: string) => CONTEXT_LOADER_OPS.find((o) => o.id === id)!;

const ot = (id: string, fields: string[], resourceId?: string): KnObjectType => ({
  id,
  name: id,
  data_source: resourceId ? { id: resourceId } : null,
  data_properties: fields.map((name) => ({ name })),
});

const detail = (
  objectTypes: KnObjectType[],
  groups: { id: string }[] = [],
  relations: KnDetail["relation_types"] = [],
): KnDetail => ({
  id: "kn_demo",
  name: "demo",
  object_types: objectTypes,
  concept_groups: groups.map((g) => ({ id: g.id })),
  relation_types: relations,
});

describe("opSupportsTestData", () => {
  // #450: a fixed list left every tool without a local op (search_instance, run_cypher, ...)
  // without the button, and each new backend tool needed another entry.
  it("covers every operation, including tools only the deployment reports", () => {
    for (const id of ["query_object_instance", "search_schema", "run_sql", "search_instance"]) {
      expect(opSupportsTestData(id)).toBe(true);
    }
    expect(opSupportsTestData("a_tool_added_later")).toBe(true);
  });

  it("leaves the interaction lifecycle tools alone", () => {
    expect(opSupportsTestData("bkn_start_interaction")).toBe(false);
    expect(opSupportsTestData("bkn_finish_interaction")).toBe(false);
  });
});

describe("test data for operations without a hand-built body", () => {
  const network = detail(
    [ot("plain", ["x"]), { ...ot("material", ["code"], "res_m"), name: "Material" }],
    [{ id: "grp_supply" }],
  );
  const reported = (name: string, properties: Record<string, unknown>, required: string[]) =>
    synthesizeOp({ name, inputSchema: { type: "object", properties, required } });

  it("fills search_instance with this network's id and a name it can recall", () => {
    const op = reported(
      "search_instance",
      { kn_id: { type: "string" }, query: { type: "string" } },
      ["kn_id", "query"],
    );
    const fill = buildTestData(op, "mcp", "kn_demo", network, null, null);
    expect(JSON.parse(fill.body)).toEqual({ kn_id: "kn_demo", query: "Material" });
    expect(fill.note).toContain("Filled kn_id, query");
  });

  it("fills run_cypher with Cypher over a queryable object type", () => {
    const op = reported("run_cypher", { kn_id: { type: "string" }, query: { type: "string" } }, [
      "kn_id",
      "query",
    ]);
    const fill = buildTestData(op, "mcp", "kn_demo", network, null, null);
    expect(JSON.parse(fill.body).query).toBe("MATCH (n:`material`) RETURN count(*) AS total");
  });

  it("replaces id fields only with values of the declared kind", () => {
    const op = reported(
      "explore_subgraph",
      {
        kn_id: { type: "string" },
        source_object_type_id: { type: "string" },
        concept_groups: { type: "array", items: { type: "string" } },
        path_length: { type: "integer" },
      },
      ["kn_id", "source_object_type_id", "concept_groups", "path_length"],
    );
    const body = JSON.parse(buildTestData(op, "mcp", "kn_demo", network, null, null).body);
    expect(body.source_object_type_id).toBe("material");
    expect(body.concept_groups).toEqual(["grp_supply"]);
    expect(typeof body.path_length).toBe("number");
  });

  it("keeps the example and says so when nothing comes from the network", () => {
    const op = reported("describe_native_tool", { name: { type: "string" } }, ["name"]);
    const fill = buildTestData(op, "mcp", "kn_demo", network, null, null);
    expect(Object.keys(JSON.parse(fill.body) as Record<string, unknown>)).toEqual(["name"]);
    expect(fill.note).toBe("No field to fill from this network");
  });
});

describe("test data with an extension", () => {
  afterEach(() => resetExtensionsForTesting());

  it("keeps offering the operations the extension fills", () => {
    resetExtensionsForTesting();
    registerExtension({
      id: "test-fill",
      slots: {
        contextLoaderTestData: { opIds: ["query_metric"], fill: () => Promise.resolve(null) },
      },
    } as unknown as Parameters<typeof registerExtension>[0]);
    expect(opSupportsTestData("query_metric")).toBe(true);
  });
});

describe("restContextLoaderOps", () => {
  it("excludes MCP-only tools from the REST debugger", () => {
    expect(restContextLoaderOps().some((op) => op.id === "get_kn_detail")).toBe(false);
  });
});

describe("pickQueryableObjectType", () => {
  it("returns the first object type with a bound resource", () => {
    const d = detail([ot("a", ["x"]), ot("b", ["y"], "res_b"), ot("c", ["z"], "res_c")]);
    expect(pickQueryableObjectType(d)?.id).toBe("b");
  });

  it("returns null when nothing has a resource", () => {
    expect(pickQueryableObjectType(detail([ot("a", ["x"]), ot("b", ["y"])]))).toBeNull();
  });
});

describe("buildTestData", () => {
  const d = detail([ot("orders", ["status", "amount"], "res_orders")], [{ id: "grp_sales" }]);

  it("get_kn_detail fills only kn_id", () => {
    const fill = buildTestData(opById("get_kn_detail"), "mcp", "kn_demo", d, null, null);
    expect(JSON.parse(fill.body)).toEqual({ kn_id: "kn_demo" });
  });

  it("search_schema injects a real concept group when present", () => {
    const fill = buildTestData(opById("search_schema"), "rest", "kn_demo", d, null, null);
    const body = JSON.parse(fill.body);
    expect(body.kn_id).toBe("kn_demo");
    expect(body.search_scope.concept_groups).toEqual(["grp_sales"]);
  });

  it("search_schema leaves concept_groups empty when none exist", () => {
    const noGroups = detail([ot("orders", ["status"], "res_orders")]);
    const fill = buildTestData(opById("search_schema"), "rest", "kn_demo", noGroups, null, null);
    expect(JSON.parse(fill.body).search_scope.concept_groups).toEqual([]);
  });

  it("query_object_instance (REST) filters by a real field+value from the sample row", () => {
    const resOt = pickQueryableObjectType(d);
    const fill = buildTestData(opById("query_object_instance"), "rest", "kn_demo", d, resOt, {
      _instance_id: "i1",
      status: "paid",
      amount: 99,
    });
    const body = JSON.parse(fill.body);
    expect(body.filters).toEqual([{ field: "status", op: "==", value: "paid" }]);
    expect(body.limit).toBe(10);
    expect(fill.query).toEqual({ kn_id: "kn_demo", ot_id: "orders" });
  });

  it("query_object_instance skips null/empty fields when choosing the filter", () => {
    const resOt = pickQueryableObjectType(d);
    const fill = buildTestData(opById("query_object_instance"), "rest", "kn_demo", d, resOt, {
      status: "  ",
      amount: 42,
    });
    expect(JSON.parse(fill.body).filters).toEqual([{ field: "amount", op: "==", value: 42 }]);
  });

  it("query_object_instance (REST) omits filters when no sample row is available", () => {
    const resOt = pickQueryableObjectType(d);
    const fill = buildTestData(opById("query_object_instance"), "rest", "kn_demo", d, resOt, null);
    const body = JSON.parse(fill.body);
    expect(body.filters).toBeUndefined();
    expect(fill.query).toEqual({ kn_id: "kn_demo", ot_id: "orders" });
  });

  it("query_object_instance (MCP) puts kn_id/ot_id/filters in the arguments body", () => {
    const resOt = pickQueryableObjectType(d);
    const fill = buildTestData(opById("query_object_instance"), "mcp", "kn_demo", d, resOt, {
      status: "paid",
    });
    const body = JSON.parse(fill.body);
    expect(body).toMatchObject({
      kn_id: "kn_demo",
      ot_id: "orders",
      include_logic_params: false,
      filters: [{ field: "status", op: "==", value: "paid" }],
    });
    expect(fill.query).toBeUndefined();
  });

  // query_object_instance declares no need_total, and /mcp-compact/ rejects undeclared
  // arguments, so a filled body must keep only what the reported tool declares.
  it("query_object_instance (MCP) keeps only the arguments the tool declares", () => {
    const resOt = pickQueryableObjectType(d);
    const inputSchema = {
      type: "object",
      properties: { kn_id: {}, ot_id: {}, include_logic_params: {}, filters: {}, limit: {} },
    };
    const fill = buildTestData(
      opById("query_object_instance"),
      "mcp",
      "kn_demo",
      d,
      resOt,
      { status: "paid" },
      inputSchema,
    );
    const body = JSON.parse(fill.body) as Record<string, unknown>;
    expect(body).not.toHaveProperty("need_total");
    expect(body).toMatchObject({ kn_id: "kn_demo", ot_id: "orders", limit: 10 });
  });

  it("query_instance_subgraph builds a path from a real relation type (REST)", () => {
    const dg = detail(
      [ot("team", ["name"], "res_team"), ot("player", ["name"], "res_player")],
      [],
      [{ id: "plays_for", name: "效力于", sourceId: "player", targetId: "team" }],
    );
    const fill = buildTestData(
      opById("query_instance_subgraph"),
      "rest",
      "kn_demo",
      dg,
      null,
      null,
    );
    const body = JSON.parse(fill.body);
    expect(body.relation_type_paths[0]).toEqual({
      object_types: [{ id: "player" }, { id: "team" }],
      relation_types: [
        {
          relation_type_id: "plays_for",
          source_object_type_id: "player",
          target_object_type_id: "team",
        },
      ],
      limit: 10,
    });
    expect(fill.query).toEqual({ kn_id: "kn_demo" });
  });

  it("query_instance_subgraph (MCP) puts kn_id in the arguments body", () => {
    const dg = detail(
      [ot("team", ["name"]), ot("player", ["name"])],
      [],
      [{ id: "plays_for", sourceId: "player", targetId: "team" }],
    );
    const fill = buildTestData(opById("query_instance_subgraph"), "mcp", "kn_demo", dg, null, null);
    expect(JSON.parse(fill.body).kn_id).toBe("kn_demo");
    expect(fill.query).toBeUndefined();
  });

  it("query_instance_subgraph notes when no relation type is available", () => {
    const fill = buildTestData(opById("query_instance_subgraph"), "rest", "kn_demo", d, null, null);
    expect(fill.note).toContain("No relation types found in get_kn_detail");
  });
});
