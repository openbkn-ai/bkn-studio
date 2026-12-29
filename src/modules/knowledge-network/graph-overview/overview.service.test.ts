/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { AxiosError, type AxiosResponse } from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getMock = vi.hoisted(() => vi.fn());
const postMock = vi.hoisted(() => vi.fn());

vi.mock("@/framework/request/http", () => ({
  http: { get: getMock, post: postMock },
}));

vi.mock(
  "@/modules/knowledge-network/services/shared/kn-version-context",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("@/modules/knowledge-network/services/shared/kn-version-context")
    >()),
    resolveKnReadParams: () => Promise.resolve({ kn_version: "draft" }),
  }),
);

const NET = "kn-1";

/** The overview service as the app builds it, with mocks off. */
async function loadService() {
  return import("./overview.service");
}

/** Every path the page asked for, through the http client or fetch. */
function requestedPaths(fetchMock: ReturnType<typeof vi.fn>): string[] {
  return [
    ...getMock.mock.calls.map(([path]) => String(path)),
    ...postMock.mock.calls.map(([path]) => String(path)),
    ...fetchMock.mock.calls.map(([input]) => String(input)),
  ];
}

function refused(status: number, body: unknown) {
  const response = { status, data: JSON.stringify(body), headers: {}, statusText: "" };
  return new AxiosError(
    `Request failed with status code ${status}`,
    "ERR_BAD_REQUEST",
    undefined,
    undefined,
    response as AxiosResponse,
  );
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("VITE_USE_MOCK", "false");
  getMock.mockReset();
  postMock.mockReset();
  fetchMock = vi.fn(() => Promise.reject(new Error("the overview must not fetch directly")));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  // No Context Loader route, whichever call ran.
  expect(requestedPaths(fetchMock).filter((path) => path.includes("agent-retrieval"))).toEqual([]);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("createOverviewClient", () => {
  it("reads the network's name and every type from bkn-backend's lists", async () => {
    getMock.mockImplementation((path: string) => {
      if (path === `/bkn-backend/v1/knowledge-networks/${NET}`)
        return Promise.resolve({ data: { entries: [{ id: NET, name: "世界杯" }] } });
      if (path.endsWith("/object-types"))
        return Promise.resolve({
          data: {
            entries: [
              { id: "player", name: "球员", color: "#d4380d" },
              { id: "team", name: "球队", color: "#08979c" },
            ],
            total_count: 2,
          },
        });
      if (path.endsWith("/relation-types"))
        return Promise.resolve({
          data: {
            entries: [
              {
                id: "plays_for",
                name: "效力",
                source_object_type_id: "player",
                target_object_type_id: "team",
              },
            ],
          },
        });
      return Promise.reject(new Error(`unexpected ${path}`));
    });
    const { createOverviewClient } = await loadService();

    await expect(createOverviewClient(NET).loadNetwork()).resolves.toEqual({
      name: "世界杯",
      objectTypes: [
        { id: "player", name: "球员", color: "#d4380d" },
        { id: "team", name: "球队", color: "#08979c" },
      ],
      relationTypes: [{ id: "plays_for", name: "效力", sourceId: "player", targetId: "team" }],
    });
    expect(requestedPaths(fetchMock).every((path) => path.startsWith("/bkn-backend/v1/"))).toBe(
      true,
    );
  });

  it("still draws when only the network's name cannot be read", async () => {
    getMock.mockImplementation((path: string) => {
      if (path === `/bkn-backend/v1/knowledge-networks/${NET}`)
        return Promise.reject(new Error("forbidden"));
      return Promise.resolve({ data: { entries: [], total_count: 0 } });
    });
    const { createOverviewClient } = await loadService();

    await expect(createOverviewClient(NET).loadNetwork()).resolves.toEqual({
      objectTypes: [],
      relationTypes: [],
    });
  });

  it("takes keys, properties, display key and a chosen colour from the definitions", async () => {
    getMock.mockResolvedValue({
      data: {
        entries: [
          {
            id: "player",
            name: "球员",
            primary_keys: ["league", "number"],
            display_key: "full_name",
            color: " #ff4d4f ",
            data_properties: [
              { name: "full_name", display_name: "姓名", type: "string" },
              { name: "number", type: "integer" },
            ],
          },
          // The colour the mapping fills in when nobody chose one, in any case.
          { id: "team", name: "", primary_keys: ["code"], color: "#1677FF" },
        ],
      },
    });
    const { createOverviewClient } = await loadService();

    const metas = await createOverviewClient(NET).loadObjectTypes(["player", "team"]);

    expect(getMock).toHaveBeenCalledTimes(1);
    expect(getMock.mock.calls[0][0]).toBe(
      `/bkn-backend/v1/knowledge-networks/${NET}/object-types/player,team`,
    );
    expect(metas).toEqual([
      {
        id: "player",
        name: "球员",
        primaryKeys: ["league", "number"],
        properties: [
          { name: "full_name", displayName: "姓名", type: "string" },
          { name: "number", displayName: undefined, type: "integer" },
        ],
        displayKey: "full_name",
        color: "#ff4d4f",
      },
      { id: "team", name: "team", primaryKeys: ["code"], properties: [] },
    ]);
  });

  it("runs Cypher on bkn-backend's route with the query's parameters", async () => {
    postMock.mockResolvedValue({
      status: 200,
      data: JSON.stringify({ columns: [{ name: "n" }], entries: [{ n: 3 }] }),
    });
    const { createOverviewClient } = await loadService();
    const controller = new AbortController();

    await expect(
      createOverviewClient(NET).runCypher("MATCH (n) RETURN n LIMIT $p0", controller.signal, {
        p0: 5,
      }),
    ).resolves.toEqual({ columns: [{ name: "n", type: undefined }], entries: [{ n: 3 }] });
    const [path, body, config] = postMock.mock.calls[0] as [string, unknown, { signal?: unknown }];
    expect(path).toBe(`/bkn-backend/v1/knowledge-networks/${NET}/cypher-queries`);
    expect(body).toEqual({ query: "MATCH (n) RETURN n LIMIT $p0", parameters: { p0: 5 } });
    expect(config.signal).toBe(controller.signal);
  });

  it("turns a refused query into the innermost cause", async () => {
    postMock.mockRejectedValue(
      refused(500, {
        error_code: "BknBackend.Cypher.ExecuteFailed",
        description: "查询执行失败",
        error_details: JSON.stringify({
          error_code: "Vega.Query.Failed",
          description: "表 players 不存在",
        }),
      }),
    );
    const { createOverviewClient, friendlyError } = await loadService();

    const failure = await createOverviewClient(NET)
      .runCypher("MATCH (n) RETURN n")
      .catch((error: unknown) => error);

    expect(friendlyError(failure)).toBe("查询执行失败：表 players 不存在");
  });

  it("reads one instance by its whole key from ontology-query", async () => {
    postMock.mockResolvedValue({
      data: { datas: [{ league: "EPL", number: 7, full_name: "孙兴慜", _score: 1 }] },
    });
    const { createOverviewClient } = await loadService();
    const meta = {
      id: "player",
      name: "球员",
      primaryKeys: ["league", "number"],
      properties: [],
    };

    const found = await createOverviewClient(NET).fetchInstance(
      meta,
      { league: "EPL", number: 7 },
      "full_name",
    );

    expect(postMock.mock.calls[0][0]).toBe(
      `/ontology-query/v1/knowledge-networks/${NET}/object-types/player`,
    );
    expect(postMock.mock.calls[0][1]).toMatchObject({
      condition: {
        operation: "and",
        sub_conditions: [
          { field: "league", operation: "==", value: "EPL", value_from: "const" },
          { field: "number", operation: "==", value: 7, value_from: "const" },
        ],
      },
      limit: 1,
    });
    expect(found).toMatchObject({
      otId: "player",
      otName: "球员",
      display: "孙兴慜",
      props: { league: "EPL", number: 7, full_name: "孙兴慜" },
    });
    expect(found?.props).not.toHaveProperty("_score");
  });

  it("asks nothing when part of the key is missing", async () => {
    const { createOverviewClient } = await loadService();

    await expect(
      createOverviewClient(NET).fetchInstance(
        { id: "player", name: "球员", primaryKeys: ["league", "number"], properties: [] },
        { league: "EPL" },
      ),
    ).resolves.toBeNull();
    expect(postMock).not.toHaveBeenCalled();
  });
});
