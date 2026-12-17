/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { describe, expect, it } from "vitest";

import { pickAskExample } from "./ask-placeholder";

const objects = [
  { id: "event", name: "报废率超标" },
  { id: "machine", name: "生产设备" },
  { id: "material", name: "物料" },
  { id: "supplier", name: " 供应商 " },
  { id: "receipt", name: "收货记录" },
  { id: "bare" },
];

const rel = (sourceId: string, targetId: string) => ({
  id: `${sourceId}-${targetId}`,
  sourceId,
  targetId,
});

describe("pickAskExample", () => {
  it("pairs the most connected type with its best-connected neighbour, not the first relation", () => {
    expect(
      pickAskExample({
        object_types: objects,
        relation_types: [
          rel("event", "supplier"),
          rel("receipt", "material"),
          rel("material", "supplier"),
          rel("receipt", "supplier"),
          rel("machine", "material"),
          rel("bare", "material"),
          rel("material", "material"),
        ],
      }),
    ).toEqual({ kind: "pair", subject: "物料", related: "供应商" });
  });

  it("keeps the network's order on ties", () => {
    expect(
      pickAskExample({ object_types: objects, relation_types: [rel("receipt", "supplier")] }),
    ).toEqual({ kind: "pair", subject: "供应商", related: "收货记录" });
  });

  it("falls back to a named object type when no named pair is related", () => {
    expect(
      pickAskExample({
        object_types: [{ id: "bare" }, ...objects],
        relation_types: [rel("bare", "material"), rel("machine", "machine")],
      }),
    ).toEqual({ kind: "object", type: "报废率超标" });
  });

  it("suggests nothing for a missing or unnamed schema", () => {
    expect(pickAskExample(null)).toBeNull();
    expect(pickAskExample({ object_types: [{ id: "bare" }], relation_types: [] })).toBeNull();
  });
});
