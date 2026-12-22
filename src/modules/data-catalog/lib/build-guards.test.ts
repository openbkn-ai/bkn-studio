/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { describe, expect, it } from "vitest";
import { parsePrecisionPreservingJSON } from "@/framework/request/precision-safe-json";

import {
  buildKeyFieldValidators,
  decimalBuildSchemaIssues,
  invalidKeyFields,
  isIncrementalField,
  isPrimaryKeyField,
  excludedBuildSchemaFields,
} from "./build-guards";

const schema = [
  { name: "id", type: "integer" },
  { name: "updated_at", type: "timestamp" },
  { name: "body", type: "text" },
  { name: "interests", originalType: "_text", type: "other" },
];

describe("build guards", () => {
  it("distinguishes supported primary and incremental field types", () => {
    expect(isPrimaryKeyField(schema[0])).toBe(true);
    expect(isPrimaryKeyField(schema[1])).toBe(false);
    expect(isIncrementalField(schema[1])).toBe(true);
    expect(isIncrementalField(schema[2])).toBe(false);
  });

  it("identifies missing and unsupported configured key fields", () => {
    expect(invalidKeyFields(schema, ["id", "body", "missing"], isPrimaryKeyField)).toEqual([
      "body",
      "missing",
    ]);
  });

  it("uses valid zero- and negative-scale Decimal declarations for both table build keys", () => {
    const decimalSchema = [
      ...schema,
      { name: "zero_scale", originalName: "SOURCE_KEY", type: "decimal" },
      { name: "negative_scale", originalName: "ROUNDED", type: "decimal" },
      { name: "declared_attributes", attributes: { precision: 12, scale: -2 }, type: "decimal" },
      { name: "original_type", originalType: "numeric(12,0)", type: "decimal" },
      { name: "bare", originalName: "BARE", type: "decimal" },
      {
        name: "fraction",
        originalName: "FRACTION",
        attributes: { precision: 12, scale: 0 },
        originalType: "numeric(12,0)",
        type: "decimal",
      },
      {
        name: "missing_attribute_scale",
        attributes: { precision: 12 },
        originalType: "numeric(12,0)",
        type: "decimal",
      },
      { name: "bad_original_type", originalType: "numeric(12,-bad)", type: "decimal" },
      { name: "SOURCE_KEY", type: "decimal" },
    ];
    const sourceMetadata = {
      columns: [
        { name: "SOURCE_KEY", numPrecision: 38, numScale: 0 },
        { name: "ROUNDED", numPrecision: 12, numScale: -2 },
        { name: "BARE", numPrecision: 0, numScale: 0 },
        { name: "FRACTION", numPrecision: 12, numScale: 2 },
      ],
    };

    const eligibleDecimals = [
      "zero_scale",
      "negative_scale",
      "declared_attributes",
      "original_type",
    ];
    const table = buildKeyFieldValidators({ category: "table", sourceMetadata });
    expect(decimalSchema.filter(table.primary).map(({ name }) => name)).toEqual([
      "id",
      "updated_at",
      ...eligibleDecimals,
    ]);
    expect(decimalSchema.filter(table.incremental).map(({ name }) => name)).toEqual([
      "id",
      "updated_at",
      ...eligibleDecimals,
    ]);

    const index = buildKeyFieldValidators({ category: "index", sourceMetadata });
    expect(decimalSchema.filter(index.primary).map(({ name }) => name)).toEqual(["id"]);
    expect(decimalSchema.filter(index.incremental).map(({ name }) => name)).toEqual([
      "id",
      "updated_at",
    ]);
  });

  it("accepts date keys everywhere and date-time keys on tables only", () => {
    const temporal = [
      { name: "trade_day", type: "date" },
      { name: "booked_at", type: "datetime" },
      { name: "updated_at", type: "Timestamp" },
      { name: "opens_at", type: "time" },
    ];
    const table = buildKeyFieldValidators({ category: "table" });
    expect(temporal.filter(table.primary).map(({ name }) => name)).toEqual([
      "trade_day",
      "booked_at",
      "updated_at",
    ]);
    for (const category of ["api", "logical_view"] as const) {
      const validators = buildKeyFieldValidators({ category });
      expect(temporal.filter(validators.primary).map(({ name }) => name)).toEqual(["trade_day"]);
    }
  });

  it("identifies binary and other fields excluded from builds", () => {
    const binary = { name: "attachment", originalType: "bytea", type: "binary" };
    expect(excludedBuildSchemaFields([...schema, binary])).toEqual([schema[3], binary]);
  });
});

describe("decimal build readiness", () => {
  it.each([
    ["9007199254740993", "2", true],
    ["9223372036854775807", "308", true],
    ["9223372036854775808", "2", false],
    ["9007199254740993.0", "2", false],
    ['"9007199254740993"', "2", false],
    ["9007199254740993", "-2147483648", true],
    ["9007199254740993", "-2147483649", false],
    ["9007199254740993", "309", false],
  ])("validates exact decimal precision %s and scale %s", (precision, scale, supported) => {
    const field = {
      name: "price",
      type: "decimal",
      attributes: {
        precision: parsePrecisionPreservingJSON(precision, { preserveNumberLiterals: true }),
        scale: parsePrecisionPreservingJSON(scale, { preserveNumberLiterals: true }),
      },
    };
    expect(decimalBuildSchemaIssues({ schema: [field] })).toEqual(supported ? [] : [field]);
  });

  it.each([
    "decimal(12,2)",
    "NUMERIC(38,0)",
    "number(2,-3)",
    "decimal(38,18)",
    "numeric(3,5)",
    "decimal(12,13)",
  ])("allows declared decimal %s without guessing actual values", (originalType) => {
    expect(
      decimalBuildSchemaIssues({
        schema: [{ name: "price", type: "decimal", originalType }],
      }),
    ).toEqual([]);
  });
  it.each(["DECIMAL", "DECIMAL64", "decimal(0,13)", "decimal(1000,309)"])(
    "identifies unsupported declaration %s",
    (originalType) => {
      expect(
        decimalBuildSchemaIssues({
          schema: [{ name: "price", type: "decimal", originalType }],
        }),
      ).toEqual([{ name: "price", type: "decimal", originalType }]);
    },
  );
  it("uses authoritative column precision ahead of field attributes and raw type", () => {
    const resource = {
      schema: [
        {
          name: "price",
          originalName: "PRICE",
          type: "decimal",
          originalType: "DECIMALV3",
          attributes: { precision: 2, scale: 9 },
        },
      ],
      sourceMetadata: { columns: [{ name: "PRICE", numPrecision: 12, numScale: 2 }] },
    };
    expect(decimalBuildSchemaIssues(resource)).toEqual([]);
    resource.sourceMetadata.columns[0].numScale = 309;
    expect(decimalBuildSchemaIssues(resource)).toHaveLength(1);
  });
  it("keeps other and binary field exclusion independent", () => {
    expect(decimalBuildSchemaIssues({ schema })).toEqual([]);
  });
});
