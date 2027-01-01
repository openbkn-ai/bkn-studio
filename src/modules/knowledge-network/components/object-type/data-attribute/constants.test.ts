/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { describe, expect, it } from "vitest";

import { validateObjectTypeDataProperties } from "./constants";

const required = { messageKey: "objectTypeDataPropertyRequired", valid: false };

describe("validateObjectTypeDataProperties", () => {
  it("accepts an object type without properties", () => {
    expect(validateObjectTypeDataProperties([], {})).toEqual({ valid: true, value: [] });
  });

  it("requires a property once something relies on it, or when that is not known", () => {
    expect(validateObjectTypeDataProperties([])).toEqual(required);
    expect(validateObjectTypeDataProperties([], { newDataset: { name: "orders" } })).toEqual(
      required,
    );
    expect(validateObjectTypeDataProperties([], { dataSource: { id: "res-1" } })).toEqual(required);
    expect(validateObjectTypeDataProperties([], { logicProperties: ["total"] })).toEqual(required);
  });

  it("still requires a primary key once there are properties", () => {
    const property = {
      displayKey: true,
      displayName: "ID",
      incrementalKey: false,
      name: "id",
      primaryKey: false,
      type: "string",
    };

    expect(validateObjectTypeDataProperties([property])).toEqual({
      messageKey: "objectTypePrimaryKeyRequired",
      valid: false,
    });
  });
});
