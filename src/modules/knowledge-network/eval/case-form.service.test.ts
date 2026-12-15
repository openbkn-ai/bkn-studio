/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getCaseFormOptions, getCaseTargetSchema } from "./case-form.service";
import type { EvalCaseResource } from "./m0-run.service";

const get = vi.hoisted(() => vi.fn());
const postSpy = vi.hoisted(() => vi.fn());
vi.mock("@/framework/request/http", () => ({ http: { get, post: postSpy } }));
// The version on screen; each instance read must carry it.
vi.mock(
  "@/modules/knowledge-network/services/shared/kn-version-context",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("@/modules/knowledge-network/services/shared/kn-version-context")
    >()),
    resolveKnReadParams: () => Promise.resolve({ kn_version: "draft" }),
  }),
);

const resource: EvalCaseResource = {
  id: "fn",
  kind: "function",
  name: "query",
  box_id: "box/a",
  capability_id: "tool?b",
};
beforeEach(() => get.mockReset());
it("uses a network-scoped form contract and propagates read failures", async () => {
  get.mockResolvedValueOnce({ data: { version: 2, predicates: ["exists"] } });
  expect(await getCaseFormOptions("kn/a")).toEqual({ version: 2, predicates: ["exists"] });
  expect(get).toHaveBeenCalledWith("/bkn-backend/v1/knowledge-networks/kn%2Fa/evals/case-form", {
    skipErrorToast: true,
  });
  get.mockRejectedValueOnce(new Error("forbidden"));
  await expect(getCaseFormOptions("kn")).rejects.toThrow("forbidden");
});
it.each(["function", "api", "mcp", "action", "metric", "relationType", "skill"])(
  "reads the authorized %s contract from the network-scoped form endpoint",
  async (kind) => {
    const target = {
      input: { type: "object", properties: {} },
      available: true,
      help: "Real contract",
    };
    get.mockResolvedValueOnce({ data: { target } });
    expect(await getCaseTargetSchema({ ...resource, kind }, "kn/a")).toEqual(target);
    expect(get).toHaveBeenCalledWith("/bkn-backend/v1/knowledge-networks/kn%2Fa/evals/case-form", {
      params: { resource_kind: kind, resource_id: "fn" },
      skipErrorToast: true,
    });
  },
);
it("does not turn a source read failure into an empty valid contract", async () => {
  get.mockRejectedValueOnce(new Error("forbidden"));
  await expect(getCaseTargetSchema(resource, "kn")).rejects.toThrow("forbidden");
});

describe("instance pickers", () => {
  // The pickers read through ontology-query; the mock fixtures would answer instead.
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "false");
    postSpy.mockReset();
  });
  afterEach(() => vi.unstubAllEnvs());

  it("loads action instances through the existing query cursor without requiring a total count", async () => {
    postSpy.mockResolvedValueOnce({
      data: { datas: [{ name: "one", _instance_identity: { id: 1 } }], cursor: "next-page" },
    });
    const { listCaseActionInstances } = await import("./case-form.service");
    expect(await listCaseActionInstances("kn", "order", "current-page")).toMatchObject({
      nextCursor: "next-page",
      rows: [{ _instance_identity: { id: 1 } }],
    });
    expect(postSpy).toHaveBeenCalledWith(
      "/ontology-query/v1/knowledge-networks/kn/object-types/order",
      { cursor: "current-page", limit: 20, need_total: false },
      expect.objectContaining({
        headers: { "Content-Type": "application/json", "X-HTTP-Method-Override": "GET" },
        params: { kn_version: "draft" },
      }),
    );
    expect(postSpy.mock.calls[0][0]).not.toContain("/agent-retrieval/");
  });

  it("searches all authorized relation instances with typed numeric identities and preserves the cursor", async () => {
    postSpy.mockResolvedValueOnce({ data: { datas: [{ id: 108 }], cursor: "next" } });
    const endpoint = {
      id: "supplier",
      name: "供应商",
      primary_keys: ["id"],
      data_properties: [
        { name: "id", type: "integer" },
        { name: "name", type: "string" },
      ],
    };
    const { listRelationCheckInstances } = await import("./case-form.service");
    expect(await listRelationCheckInstances("kn", endpoint, "108", "after-search")).toEqual({
      rows: [{ id: 108 }],
      nextCursor: "next",
    });
    expect(postSpy).toHaveBeenLastCalledWith(
      "/ontology-query/v1/knowledge-networks/kn/object-types/supplier",
      expect.objectContaining({
        cursor: "after-search",
        need_total: false,
        condition: {
          operation: "or",
          sub_conditions: [
            { field: "name", operation: "like", value_from: "const", value: "%108%" },
            { field: "id", operation: "==", value_from: "const", value: 108 },
          ],
        },
      }),
      expect.anything(),
    );
  });
  it("searches relation names by substring and treats LIKE metacharacters literally", async () => {
    postSpy.mockResolvedValueOnce({ data: { datas: [] } });
    const { listRelationCheckInstances } = await import("./case-form.service");
    await listRelationCheckInstances(
      "kn",
      {
        id: "supplier",
        name: "供应商",
        primary_keys: ["id"],
        data_properties: [{ name: "name", type: "string" }],
      },
      "a%_\\b",
    );
    expect(postSpy).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({
        condition: {
          operation: "or",
          sub_conditions: [
            { field: "name", operation: "like", value_from: "const", value: "%a\\%\\_\\\\b%" },
          ],
        },
      }),
      expect.anything(),
    );
  });
  it("searches complete composite identities as an exact conjunction", async () => {
    postSpy.mockResolvedValueOnce({ data: { datas: [] } });
    const { listRelationCheckInstances } = await import("./case-form.service");
    await listRelationCheckInstances(
      "kn",
      { id: "node", name: "节点", primary_keys: ["id", "site"], data_properties: [] },
      '{"id":0,"site":false}',
    );
    expect(postSpy).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({
        condition: {
          operation: "and",
          sub_conditions: [
            { field: "id", operation: "==", value_from: "const", value: 0 },
            { field: "site", operation: "==", value_from: "const", value: false },
          ],
        },
      }),
      expect.anything(),
    );
  });

  it("sends a precise numeric identity with its exact digits and reads no next page past the last", async () => {
    postSpy.mockImplementationOnce(
      (_url: string, body: unknown, config: { transformRequest: (data: unknown) => string }) => {
        expect(config.transformRequest(body)).toContain('"value":12345678901234567890');
        return Promise.resolve({ data: { datas: [] } });
      },
    );
    const { listRelationCheckInstances } = await import("./case-form.service");
    expect(
      await listRelationCheckInstances(
        "kn",
        { id: "node", name: "节点", primary_keys: ["id"], data_properties: [] },
        '{"id":12345678901234567890}',
      ),
    ).toEqual({ rows: [], nextCursor: undefined });
  });

  it("propagates a refused instance read instead of showing an empty list", async () => {
    postSpy.mockRejectedValueOnce(new Error("forbidden"));
    const { listCaseActionInstances } = await import("./case-form.service");
    await expect(listCaseActionInstances("kn", "order")).rejects.toThrow("forbidden");
  });
});
