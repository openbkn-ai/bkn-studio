/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NetworkSchema } from "@/modules/knowledge-network/services/network-schema.service";
import type {
  ObjectMapping,
  PublishedPermissionModel,
  ValidateDataPermissionRelationInput,
} from "@/modules/knowledge-network/services/data-permission.service";
import {
  discoverRowRelationPaths,
  findRowRelationRecommendations,
} from "./row-permission-recommendations";

const mocks = vi.hoisted(() => ({
  model: vi.fn(),
  validate: vi.fn<(input: ValidateDataPermissionRelationInput) => Promise<{ version: string }>>(),
}));
vi.mock("@/modules/knowledge-network/services/data-permission.service", () => ({
  getDataPermissionModel: mocks.model,
  validateDataPermissionRelation: mocks.validate,
}));

const model = (id: string, ...properties: string[]): PublishedPermissionModel => ({
  object_type_ref: `network/${id}`,
  published: true,
  model_version: "1",
  properties: Object.fromEntries(
    properties.map((name) => [name, { exact_filterable: true, type: "string" }]),
  ),
});

const graph = (relationTypes: NetworkSchema["relationTypes"]): NetworkSchema => ({
  objectTypes: ["record", "order", "workshop", "department", "people"].map((id) => ({
    id,
    name: id,
  })),
  relationTypes,
});

const relation = (
  id: string,
  sourceId: string,
  targetId: string,
  sourceProperty = "id",
  targetProperty = "id",
) => ({ id, name: id, sourceId, targetId, join: { sourceProperty, targetProperty } });

const mapping: ObjectMapping = {
  object_type_ref: "network/record",
  model_version: "1",
  row_managed: false,
  column_managed: false,
  namespace: {
    source: "sso",
    provider_id: "casdoor",
    system_key: "feishu",
    organization: "company",
  },
  dimensions: {},
};

describe("row relation recommendations", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.model.mockImplementation((ref: string) =>
      Promise.resolve(model(ref.split("/")[1], "external_department_id")),
    );
    mocks.validate.mockResolvedValue({ version: "validated" });
  });

  it("preserves different paths to the same source and stops after three hops", () => {
    const schema = graph([
      relation("record-order", "record", "order", "work_order", "id"),
      relation("order-workshop", "order", "workshop"),
      relation("workshop-dept", "workshop", "department"),
      relation("record-dept", "department", "record", "id", "department_key"),
      relation("dept-people", "department", "people"),
      { id: "indirect", name: "indirect", sourceId: "record", targetId: "people" },
    ]);
    const { paths } = discoverRowRelationPaths(schema, "record");
    const departmentPaths = paths.filter((path) => path.objectIds.at(-1) === "department");
    expect(departmentPaths).toHaveLength(2);
    expect(departmentPaths[0]).toMatchObject({
      targetProperty: "department_key",
      edges: [{ relation_type_id: "record-dept", direction: "forward" }],
    });
    expect(departmentPaths[1]).toMatchObject({
      objectIds: ["record", "order", "workshop", "department"],
      targetProperty: "work_order",
      edges: [
        { relation_type_id: "workshop-dept", direction: "reverse" },
        { relation_type_id: "order-workshop", direction: "reverse" },
        { relation_type_id: "record-order", direction: "reverse" },
      ],
    });
    expect(
      paths.every(
        (path) =>
          path.edges.length <= 3 &&
          path.edges.every((edge) => edge.relation_type_id !== "indirect"),
      ),
    ).toBe(true);
  });

  it("keeps a validated longer path when the direct path fails validation", async () => {
    const schema = graph([
      relation("short", "workshop", "record", "id", "short_key"),
      relation("order-workshop", "order", "workshop"),
      relation("record-order", "record", "order", "order_key", "id"),
    ]);
    mocks.model.mockImplementation((ref: string) =>
      Promise.resolve(
        ref.endsWith("/workshop") ? model("workshop", "external_department_id") : model("order"),
      ),
    );
    mocks.validate.mockImplementation((input) => {
      if (input.property === "short_key") {
        return Promise.reject(
          Object.assign(new Error("Invalid relation"), {
            isAxiosError: true,
            response: { status: 400 },
          }),
        );
      }
      return Promise.resolve({ version: "checked-long" });
    });

    const { recommendations, budgetReached, checkFailed } = await findRowRelationRecommendations({
      schema,
      networkId: "network",
      target: model("record", "short_key", "order_key"),
      mapping,
      savedObjects: [],
      scope: "direct_departments",
      preferredIdentity: "external_department_id",
      identities: ["external_department_id", "department_id"],
      signal: new AbortController().signal,
    });

    expect(budgetReached).toBe(false);
    expect(checkFailed).toBe(false);
    expect(mocks.validate).toHaveBeenCalledTimes(2);
    expect(recommendations).toHaveLength(1);
    expect(recommendations[0]).toMatchObject({
      objectIds: ["record", "order", "workshop"],
      steps: [
        { from: "workshop", to: "order", fromProperty: "id", toProperty: "id" },
        { from: "order", to: "record", fromProperty: "id", toProperty: "order_key" },
      ],
      dimension: {
        property: "order_key",
        identity: "external_department_id",
        relation_path: { start_property: "external_department_id", version: "checked-long" },
      },
    });
  });

  it("reports partial results when the search budget is reached", async () => {
    const objects = Array.from({ length: 25 }, (_, index) => `source-${index}`);
    const schema = {
      objectTypes: ["record", ...objects].map((id) => ({ id, name: id })),
      relationTypes: objects.map((id) => relation(id, id, "record", "id", "join_key")),
    };
    const result = await findRowRelationRecommendations({
      schema,
      mapping,
      networkId: "network",
      target: model("record", "join_key"),
      savedObjects: [],
      scope: "direct_departments",
      preferredIdentity: "external_department_id",
      identities: ["external_department_id"],
      signal: new AbortController().signal,
    });

    expect(mocks.model).toHaveBeenCalledTimes(24);
    expect(mocks.validate).toHaveBeenCalledTimes(12);
    expect(result.recommendations).toHaveLength(12);
    expect(result.budgetReached).toBe(true);
    expect(result.checkFailed).toBe(false);
  });

  it.each([
    [400, "invalid"],
    [503, "pending"],
  ] as const)(
    "rechecks the selected path version and handles HTTP %i as %s",
    async (status, expected) => {
      const input = {
        schema: graph([relation("workshop-record", "workshop", "record", "id", "join_key")]),
        mapping,
        networkId: "network",
        target: model("record", "join_key"),
        savedObjects: [],
        scope: "direct_departments" as const,
        preferredIdentity: "external_department_id" as const,
        identities: ["external_department_id" as const],
        signal: new AbortController().signal,
      };
      const initial = await findRowRelationRecommendations(input);
      const selected = initial.recommendations[0];
      mocks.validate.mockRejectedValueOnce({ isAxiosError: true, response: { status } });
      const result = await findRowRelationRecommendations({ ...input, selected });
      expect(mocks.validate.mock.calls[1][0].path.version).toBe("validated");
      expect(result.selectedCheck).toBe(expected);
      expect(result.checkFailed).toBe(status === 503);
    },
  );

  it("marks a transient check failure separately from reaching the search budget", async () => {
    mocks.validate.mockRejectedValueOnce({ isAxiosError: true, response: { status: 503 } });
    const result = await findRowRelationRecommendations({
      schema: graph([
        relation("workshop-record", "workshop", "record", "id", "join_key"),
        relation("people-record", "people", "record", "id", "join_key"),
      ]),
      mapping,
      networkId: "network",
      target: model("record", "join_key"),
      savedObjects: [],
      scope: "direct_departments",
      preferredIdentity: "external_department_id",
      identities: ["external_department_id"],
      signal: new AbortController().signal,
    });
    expect(result.recommendations).toHaveLength(1);
    expect(result.budgetReached).toBe(false);
    expect(result.checkFailed).toBe(true);
  });

  it("checks an already configured path before filling the model-read budget with new paths", async () => {
    const sources = Array.from({ length: 25 }, (_, index) => `source-${index}`);
    const schema = {
      objectTypes: ["record", ...sources].map((id) => ({ id, name: id })),
      relationTypes: sources.map((id) => relation(id, id, "record", "id", "join_key")),
    };
    const savedMapping: ObjectMapping = {
      ...mapping,
      dimensions: {
        existing: {
          property: "join_key",
          type: "string",
          identity: "external_department_id",
          execution_mode: "relation_path",
          relation_path: {
            start_object_type_id: "source-24",
            start_property: "external_department_id",
            start_type: "string",
            edges: [{ relation_type_id: "source-24", direction: "forward" }],
            version: "validated",
          },
        },
      },
    };
    const result = await findRowRelationRecommendations({
      schema,
      mapping,
      networkId: "network",
      target: model("record", "join_key"),
      savedObjects: [savedMapping],
      scope: "direct_departments",
      preferredIdentity: "external_department_id",
      identities: ["external_department_id"],
      signal: new AbortController().signal,
    });
    expect(mocks.model).toHaveBeenCalledTimes(24);
    expect(result.recommendations[0]).toMatchObject({
      reason: "savedPath",
      objectIds: ["record", "source-24"],
    });
    expect(
      result.recommendations.filter((entry) => entry.objectIds.includes("source-24")),
    ).toHaveLength(1);
  });

  it("reuses mappings only in the selected identity namespace", async () => {
    const savedSource = {
      ...mapping,
      object_type_ref: "network/workshop",
      namespace: { ...mapping.namespace, system_key: "erp" },
      dimensions: {
        department: {
          property: "factory_code",
          type: "string",
          identity: "external_department_id",
        },
      },
    } satisfies ObjectMapping;
    mocks.model.mockResolvedValue(model("workshop", "factory_code"));
    const args = {
      schema: graph([relation("workshop-record", "workshop", "record", "id", "join_key")]),
      mapping,
      networkId: "network",
      target: model("record", "join_key"),
      savedObjects: [savedSource],
      scope: "direct_departments" as const,
      preferredIdentity: "external_department_id" as const,
      identities: ["external_department_id" as const],
      signal: new AbortController().signal,
    };
    expect((await findRowRelationRecommendations(args)).emptyReason).toBe("noField");
    const { recommendations } = await findRowRelationRecommendations({
      ...args,
      savedObjects: [{ ...savedSource, namespace: mapping.namespace }],
    });
    expect(recommendations[0]).toMatchObject({
      reason: "mappedField",
      sourceLabel: "factory_code",
    });
  });
});
