/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  cypherErrorFrom,
  getObjectTypeDefinitionProperties,
  getObjectTypeProperties,
  runCypherQuery,
  unmappedPropertyFrom,
} from "./cypher-query.service";

const mockGet = vi.hoisted(() => vi.fn());

vi.mock("@/framework/request/http", () => ({
  http: { get: mockGet },
}));

const env = { base: "https://platform.example.com/", token: "token-1", knId: "worldcup" };

function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status });
}

afterEach(() => vi.unstubAllGlobals());

describe("runCypherQuery", () => {
  it("posts the query as written and reads columns, value types and execution", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      reply(200, {
        columns: [{ name: "n", type: "integer" }],
        entries: [{ n: 79 }],
        execution: { conclusions_limited: true, match_rows: 79 },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const query = "MATCH (g:goals) WHERE g.team_id <> g.player_team_id RETURN count(*) AS n";

    const run = await runCypherQuery({ env, query });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      "https://platform.example.com/api/agent-retrieval/v1/kn/run_cypher?response_format=json",
    );
    expect(JSON.parse(init.body as string)).toEqual({ kn_id: "worldcup", query });
    expect(run.ok && run.result).toEqual({
      columns: [{ name: "n", type: "integer" }],
      entries: [{ n: 79 }],
      execution: { conclusions_limited: true, match_rows: 79 },
    });
  });

  it("reads limited, which says the default limit cut the rows", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(reply(200, { columns: [], entries: [{ n: 1 }], limited: true })),
    );
    const run = await runCypherQuery({ env, query: "MATCH (t:teams) RETURN t.team_id AS n" });
    expect(run.ok && run.result.limited).toBe(true);
  });

  it("explains without asking for display properties, and reads the plan", async () => {
    const plan = {
      shape: "match",
      objects: [{ alias: "t", object_type_id: "teams" }],
      columns: [{ name: "t", kind: "node" }],
      limit: 5,
      limit_source: "explicit",
      reads: ["teams.team_name"],
    };
    const fetchMock = vi.fn().mockResolvedValue(reply(200, { columns: [], entries: [], plan }));
    vi.stubGlobal("fetch", fetchMock);
    const query = "MATCH (t:teams) RETURN t LIMIT 5";

    const run = await runCypherQuery({
      env,
      query,
      explain: true,
      objectProperties: { t: ["team_name"] },
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toEqual({ kn_id: "worldcup", query, explain: true });
    expect(run.ok && run.result.plan).toMatchObject(plan);
  });

  it("asks for display properties, and runs again without them when the backend refuses", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        reply(400, {
          code: "BknBackend.Cypher.InvalidQuery",
          description: 'object_properties names "t", but the query does not return that node',
        }),
      )
      .mockResolvedValueOnce(reply(200, { columns: [], entries: [] }));
    vi.stubGlobal("fetch", fetchMock);

    const run = await runCypherQuery({
      env,
      query: "MATCH (t:teams) RETURN t.team_name",
      objectProperties: { t: ["team_name"] },
    });

    expect(run.ok).toBe(true);
    const bodies = fetchMock.mock.calls.map(
      ([, init]) => JSON.parse((init as RequestInit).body as string) as Record<string, unknown>,
    );
    expect(bodies[0].object_properties).toEqual({ t: ["team_name"] });
    expect(bodies[1]).not.toHaveProperty("object_properties");
  });

  it("returns the backend's refusal with its code, ignoring legacy guidance", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        reply(400, {
          code: "BknBackend.Cypher.SyntaxError",
          description: "unexpected token !=",
          solution: "write not-equal as <>",
        }),
      ),
    );

    const run = await runCypherQuery({ env, query: "MATCH (g:goals) WHERE g.a != 1 RETURN g" });

    expect(run.ok).toBe(false);
    if (run.ok) return;
    expect(run.error).toEqual({
      message: "unexpected token !=",
      code: "BknBackend.Cypher.SyntaxError",
    });
    expect(run.exchange.status).toBe(400);
  });
});

describe("cypherErrorFrom nested envelopes", () => {
  const inner = {
    error_code: "BknBackend.Cypher.QueryFailed",
    description: "The compiled query failed.",
    error_details: "",
  };
  const outer = {
    error_code: "agentRetrieval.InternalServerError.CommonExternalServerError",
    description: "Dependency failed",
  };

  it("reads a direct bkn-backend envelope", () => {
    expect(cypherErrorFrom(inner, 500, "")).toEqual({
      code: "BknBackend.Cypher.QueryFailed",
      message: "The compiled query failed.",
    });
  });

  it("unwraps an inner envelope held as an object", () => {
    expect(cypherErrorFrom({ ...outer, error_details: inner }, 500, "")).toEqual({
      code: "BknBackend.Cypher.QueryFailed",
      message: "The compiled query failed.",
    });
  });

  it("unwraps an inner envelope held as JSON text", () => {
    expect(
      cypherErrorFrom(
        { ...outer, error_details: JSON.stringify({ ...inner, error_details: "line 1" }) },
        500,
        "",
      ),
    ).toEqual({
      code: "BknBackend.Cypher.QueryFailed",
      message: "The compiled query failed.: line 1",
    });
  });

  it("keeps the outer envelope when its details are plain text or not an envelope", () => {
    expect(cypherErrorFrom({ ...outer, error_details: "not json {" }, 500, "")).toEqual({
      code: outer.error_code,
      message: "Dependency failed: not json {",
    });
    expect(cypherErrorFrom({ ...outer, error_details: { message: "x" } }, 500, "")).toEqual({
      code: outer.error_code,
      message: "Dependency failed: x",
    });
  });

  it("unwraps one level only", () => {
    const innermost = { error_code: "Deepest.Code", description: "Deepest" };
    expect(
      cypherErrorFrom({ ...outer, error_details: { ...inner, error_details: innermost } }, 500, ""),
    ).toMatchObject({ code: inner.error_code });
  });

  it("reads stale mappings from the envelope it reads, wrapped or direct", () => {
    const stale = { stale_mappings: [{ object_type_id: "ot1", property: "p" }, { bad: 1 }] };
    const expected = [{ objectTypeId: "ot1", property: "p" }];
    const innerStale = { ...inner, error_details: "ot1.p is gone", metadata: stale };
    expect(
      cypherErrorFrom({ ...outer, error_details: JSON.stringify(innerStale) }, 400, ""),
    ).toMatchObject({ code: inner.error_code, staleMappings: expected });
    expect(cypherErrorFrom(innerStale, 400, "")).toMatchObject({ staleMappings: expected });
    expect(cypherErrorFrom(inner, 400, "")).not.toHaveProperty("staleMappings");
  });
});

describe("cypherErrorFrom", () => {
  it.each(["error_details", "details", "detail"])(
    "reads a message-only %s object as prose",
    (field) => {
      expect(
        cypherErrorFrom(
          {
            error_code: "Cypher.Invalid",
            description: "Bad query",
            [field]: { message: " line 1: {{ literal }} " },
          },
          400,
          "",
        ),
      ).toEqual({
        code: "Cypher.Invalid",
        message: "Bad query: line 1: {{ literal }}",
      });
    },
  );
  it("preserves additional structured facts alongside a message", () => {
    const detail = { message: "Bad field", field: "title" };
    expect(
      cypherErrorFrom(
        { error_code: "Cypher.Invalid", description: "Bad query", error_details: detail },
        400,
        "",
      ).message,
    ).toBe(`Bad query: ${JSON.stringify(detail)}`);
  });
  it.each([undefined, "", "  "])("uses the shared code for description %j", (description) => {
    const payload = {
      error_code: "BknBackend.Cypher.InvalidQuery",
      description,
      message: "generic",
    };
    expect(cypherErrorFrom(payload, 400, JSON.stringify(payload))).toEqual({
      code: payload.error_code,
      message: payload.error_code,
    });
  });

  it.each(
    [{ field: "limit", reason: "{{ literal }}" }, ["invalid limit", { limit: 10 }], 0, false].map(
      (details) => ({ details }),
    ),
  )("preserves structured error details %j", ({ details }) => {
    expect(
      cypherErrorFrom(
        {
          error_code: "BknBackend.Cypher.InvalidQuery",
          description: "Bad query",
          error_details: details,
        },
        400,
        "",
      ),
    ).toEqual({
      code: "BknBackend.Cypher.InvalidQuery",
      message: `Bad query: ${JSON.stringify(details)}`,
    });
  });

  it("joins bkn-backend's description with its details", () => {
    expect(
      cypherErrorFrom(
        {
          code: "BknBackend.Cypher.SyntaxError",
          description: "Cypher 查询语法解析失败",
          solution: "请按提示位置修正查询语句。",
          details: "line 1, column 32: != is not supported",
        },
        400,
        "",
      ),
    ).toEqual({
      message: "Cypher 查询语法解析失败: line 1, column 32: != is not supported",
      code: "BknBackend.Cypher.SyntaxError",
    });
  });

  it("falls back to the text when the body is not JSON", () => {
    expect(cypherErrorFrom("gateway timeout", 504, "gateway timeout")).toEqual({
      message: "gateway timeout",
    });
    expect(cypherErrorFrom(undefined, 502, "")).toEqual({ message: "HTTP 502" });
  });
});

describe("getObjectTypeProperties mapping", () => {
  it("marks a property mapped only when its mapped_field names a column", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        reply(200, {
          object_types: [
            {
              id: "uc",
              data_properties: [
                {
                  name: "days",
                  type: "integer",
                  mapped_field: { name: "days_col", type: "integer" },
                },
                { name: "segment", type: "string" },
                { name: "blank", type: "string", mapped_field: { name: " ", type: "string" } },
              ],
            },
          ],
        }),
      ),
    );

    const result = await getObjectTypeProperties({ env, objectTypeIds: ["uc"] });

    expect(result.uc.map((property) => [property.name, property.mapped])).toEqual([
      ["days", true],
      ["segment", false],
      ["blank", false],
    ]);
  });
});

describe("getObjectTypeDefinitionProperties", () => {
  it("reads bkn-backend definitions, marking a property mapped only when its mapped_field names a column", async () => {
    mockGet.mockResolvedValueOnce({
      data: {
        entries: [
          {
            id: "uc",
            data_properties: [
              {
                name: "days",
                display_name: "天数",
                type: "integer",
                mapped_field: { name: "days_col", type: "integer" },
              },
              { name: "segment", type: "string" },
              { name: "blank", type: "string", mapped_field: { name: " ", type: "string" } },
            ],
          },
        ],
      },
    });

    const result = await getObjectTypeDefinitionProperties({
      networkId: "kn 1",
      objectTypeIds: ["uc", "a/b"],
    });

    expect(mockGet).toHaveBeenCalledWith(
      "/bkn-backend/v1/knowledge-networks/kn%201/object-types/uc,a%2Fb",
      { skipErrorToast: true },
    );
    expect(result.uc).toEqual([
      { name: "days", displayName: "天数", type: "integer", mapped: true },
      { name: "segment", type: "string", mapped: false },
      { name: "blank", type: "string", mapped: false },
    ]);
  });

  it("asks nothing when there are no object types", async () => {
    mockGet.mockClear();
    expect(
      await getObjectTypeDefinitionProperties({ networkId: "kn-1", objectTypeIds: [] }),
    ).toEqual({});
    expect(mockGet).not.toHaveBeenCalled();
  });
});

describe("unmappedPropertyFrom", () => {
  it("reads the property and object type out of the backend's refusal", () => {
    expect(
      unmappedPropertyFrom(
        'BknBackend.Cypher.InvalidQuery: property "consumption_segment" of object type "user_consumption" has no mapped column',
      ),
    ).toEqual({ objectType: "user_consumption", property: "consumption_segment" });
    expect(unmappedPropertyFrom("unexpected token")).toBeNull();
  });
});
