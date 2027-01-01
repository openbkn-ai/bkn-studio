/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { describe, expect, it } from "vitest";

import {
  createDefaultRelationTypeMappingValues,
  validateRelationTypeMappingValues,
  type RelationTypeMappingFormValues,
} from "./mapping-utils";

const t = (key: string) => key;

function values(
  mode: "direct" | "resource",
  rules: Partial<RelationTypeMappingFormValues["mappingRules"]> = {},
): RelationTypeMappingFormValues {
  const start = createDefaultRelationTypeMappingValues(mode);
  return {
    ...start,
    mappingRules: {
      ...start.mappingRules,
      sourceObjectTypeId: "orders",
      targetObjectTypeId: "customers",
      ...rules,
    },
  };
}

describe("validateRelationTypeMappingValues", () => {
  it.each(["direct", "resource"] as const)("accepts a %s relation without a mapping", (mode) => {
    expect(validateRelationTypeMappingValues(t, values(mode))).toBeNull();
  });

  it("still requires both ends", () => {
    expect(validateRelationTypeMappingValues(t, values("direct", { targetObjectTypeId: "" }))).toBe(
      "knowledgeNetwork.relationTypeTargetObjectRequired",
    );
  });

  it("refuses a property mapping filled in on one side only", () => {
    const half = { propertyMappings: [{ sourcePropertyName: "id", targetPropertyName: "" }] };
    expect(validateRelationTypeMappingValues(t, values("direct", half))).toBe(
      "knowledgeNetwork.relationTypePropertyMappingRequired",
    );
  });

  it("refuses a resource mapping that is begun but not complete", () => {
    expect(
      validateRelationTypeMappingValues(t, values("resource", { backingDataSourceId: "res-1" })),
    ).toBe("knowledgeNetwork.relationTypeResourceMappingRequired");
    const row = {
      resourceSourcePropertyName: "",
      resourceTargetPropertyName: "",
      sourceObjectPropertyName: "id",
      targetObjectPropertyName: "",
    };
    expect(
      validateRelationTypeMappingValues(t, values("resource", { resourceMappings: [row] })),
    ).toBe("knowledgeNetwork.relationTypeResourceRequired");
  });
});
