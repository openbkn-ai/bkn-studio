/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { describe, expect, it } from "vitest";

import {
  parseDynamicParamValue,
  setNestedDynamicParamValue,
} from "@/modules/knowledge-network/utils/dynamic-param-value";

describe("dynamic param values", () => {
  it("parses array and object text, leaves other values alone", () => {
    expect(parseDynamicParamValue("array", "[1,2]")).toEqual([1, 2]);
    expect(parseDynamicParamValue("string", "[1,2]")).toBe("[1,2]");
  });

  it("sets nested values and refuses unsafe paths", () => {
    const target: Record<string, unknown> = {};
    setNestedDynamicParamValue(target, "a.b", 1);
    expect(target).toEqual({ a: { b: 1 } });
    expect(() => setNestedDynamicParamValue(target, "a.__proto__.x", 1)).toThrow();
  });
});
