/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import BigNumber from "bignumber.js";
import { precisionPreservingValueText } from "@/framework/request/precision-safe-json";
import type {
  CatalogResource,
  ResourceSchemaField,
} from "@/modules/data-catalog/types/data-catalog";

const PRIMARY_KEY_TYPES = new Set(["integer", "unsigned integer", "string", "date"]);

// Table resources also accept date-time keys. Vega checks that the source column carries no
// time zone when the build task is created.
const TABLE_DATETIME_KEY_TYPES = new Set(["datetime", "timestamp"]);

const INCREMENTAL_FIELD_TYPES = new Set([
  ...PRIMARY_KEY_TYPES,
  "date",
  "time",
  "datetime",
  "timestamp",
]);

export function isPrimaryKeyField(field: ResourceSchemaField): boolean {
  return PRIMARY_KEY_TYPES.has(field.type.trim().toLowerCase());
}

export function isIncrementalField(field: ResourceSchemaField): boolean {
  return INCREMENTAL_FIELD_TYPES.has(field.type.trim().toLowerCase());
}

export function buildKeyFieldValidators({
  category,
  sourceMetadata,
}: Pick<CatalogResource, "category" | "sourceMetadata">) {
  if (category !== "table") {
    return { primary: isPrimaryKeyField, incremental: isIncrementalField };
  }

  const columns = new Map(sourceMetadata?.columns?.map((column) => [column.name, column]));
  const isIntegerDecimalField = (field: ResourceSchemaField): boolean => {
    if (field.type.trim().toLowerCase() !== "decimal") return false;
    const scale = decimalBuildScale(field, columns.get(field.originalName ?? ""));
    return scale !== undefined && scale <= 0;
  };

  return {
    primary: (field: ResourceSchemaField) =>
      isPrimaryKeyField(field) ||
      isIntegerDecimalField(field) ||
      TABLE_DATETIME_KEY_TYPES.has(field.type.trim().toLowerCase()),
    incremental: (field: ResourceSchemaField) =>
      isIncrementalField(field) || isIntegerDecimalField(field),
  };
}

export function invalidKeyFields(
  schema: ResourceSchemaField[],
  keyFields: string[],
  isSupported: (field: ResourceSchemaField) => boolean,
): string[] {
  const fieldsByName = new Map(schema.map((field) => [field.name, field]));
  return keyFields.filter(
    (name) => !fieldsByName.get(name) || !isSupported(fieldsByName.get(name)!),
  );
}

export function excludedBuildSchemaFields(schema: ResourceSchemaField[]): ResourceSchemaField[] {
  return schema.filter((field) => {
    const type = field.type.trim().toLowerCase();
    return type === "binary" || type === "other";
  });
}

/** Checks declarations only; every actual Decimal value is validated by the build worker. */
export function decimalBuildSchemaIssues(
  resource: Pick<CatalogResource, "schema" | "sourceMetadata">,
): ResourceSchemaField[] {
  const columns = new Map(resource.sourceMetadata?.columns?.map((column) => [column.name, column]));
  return resource.schema.filter(
    (field) =>
      field.type.trim().toLowerCase() === "decimal" &&
      decimalBuildScale(field, columns.get(field.originalName ?? "")) === undefined,
  );
}

function decimalMetadataInteger(value: unknown): bigint | undefined {
  if (typeof value === "number" && Number.isSafeInteger(value)) return BigInt(value);
  if (BigNumber.isBigNumber(value)) {
    const literal = precisionPreservingValueText(value);
    if (/^-?[0-9]+$/.test(literal)) return BigInt(literal);
  }
  return undefined;
}

function decimalBuildScale(
  field: ResourceSchemaField,
  column?: { numPrecision: number; numScale: number },
): number | undefined {
  let precision: bigint | undefined;
  let scale: bigint | undefined;
  if (column && column.numPrecision > 0) {
    precision = decimalMetadataInteger(column.numPrecision);
    scale = decimalMetadataInteger(column.numScale);
  } else if (field.attributes && ("precision" in field.attributes || "scale" in field.attributes)) {
    precision = decimalMetadataInteger(field.attributes.precision);
    scale = decimalMetadataInteger(field.attributes.scale);
  } else {
    const match = field.originalType?.match(
      /^\s*(?:decimal|numeric|number|dec|fixed)\s*\(\s*([0-9]+)\s*,\s*(-?[0-9]+)\s*\)(?:\s+unsigned)?\s*$/i,
    );
    precision = match ? BigInt(match[1]) : undefined;
    scale = match ? BigInt(match[2]) : undefined;
  }
  if (
    precision === undefined ||
    precision < 1n ||
    precision > 9223372036854775807n ||
    scale === undefined ||
    scale < -2147483648n ||
    scale > 308n
  ) {
    return undefined;
  }
  return Number(scale);
}
