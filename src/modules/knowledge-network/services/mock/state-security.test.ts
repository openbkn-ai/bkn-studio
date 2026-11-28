/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { describe, expect, it } from "vitest";

import {
  mockObjectTypeDataProperties,
  mockRelationTypeMappings,
  mockRelationTypeResourceMappings,
  removeMockObjectTypeProperties,
  removeMockRelationTypeMappings,
  removeMockRelationTypeResourceMappings,
} from "./state";

describe("mock state store keys", () => {
  it("does not apply reserved keys to mutable stores", () => {
    const objectProperties = mockObjectTypeDataProperties["kn-domain-risk"];
    const relationMappings = mockRelationTypeMappings["kn-domain-risk"];
    const resourceMappings = mockRelationTypeResourceMappings["kn-domain-supply"];

    removeMockObjectTypeProperties("kn-domain-risk", "__proto__");
    removeMockRelationTypeMappings("kn-domain-risk", "constructor");
    removeMockRelationTypeResourceMappings("kn-domain-supply", "prototype");

    expect(mockObjectTypeDataProperties["kn-domain-risk"]).toBe(objectProperties);
    expect(mockRelationTypeMappings["kn-domain-risk"]).toBe(relationMappings);
    expect(mockRelationTypeResourceMappings["kn-domain-supply"]).toBe(resourceMappings);
    expect(Object.prototype).not.toHaveProperty("polluted");
  });
});
