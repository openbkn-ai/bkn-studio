/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { describe, expect, it } from "vitest";

import { logicPropertySourceSummary } from "./logic-property-source-summary";

describe("logicPropertySourceSummary", () => {
  it("shows a Cypher badge and the statement on one line", () => {
    expect(
      logicPropertySourceSummary({ statement: "MATCH (n:a)\nRETURN 1", type: "cypher" }),
    ).toEqual({ badge: "C", text: "MATCH (n:a) RETURN 1", title: "MATCH (n:a)\nRETURN 1" });
  });

  it("keeps a tool source as its name", () => {
    expect(logicPropertySourceSummary({ name: "Weather", type: "tool" })).toEqual({
      badge: "T",
      text: "Weather",
    });
    expect(logicPropertySourceSummary({ type: "tool" }).text).toBe("--");
  });
});
