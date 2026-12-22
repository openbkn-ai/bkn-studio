/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type {
  QueryViewSchemaField,
  ResourceSchemaField,
} from "@/modules/data-catalog/types/data-catalog";

export function findDerivedOutputNameConflict(
  fields: readonly ResourceSchemaField[],
  sourceFields: readonly ResourceSchemaField[],
) {
  for (const field of fields) {
    const name = field.name.trim();
    const conflicts = sourceFields.some((sourceField) => {
      const binding = sourceField.originalName || sourceField.name;
      return field.originalName !== binding && (name === sourceField.name || name === binding);
    });
    if (conflicts) return name;
  }
  return undefined;
}

export function queryViewFieldDisplayName({
  displayName,
  name,
}: Pick<QueryViewSchemaField, "displayName" | "name">) {
  if (displayName === name) return name;
  return displayName?.trim() || name;
}

export function duplicateFieldNames(names: readonly (string | undefined)[]) {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const name of names) {
    if (!name) continue;
    if (seen.has(name)) duplicates.add(name);
    seen.add(name);
  }
  return duplicates;
}
