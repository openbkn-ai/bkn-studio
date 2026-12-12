/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { QueryViewSchemaField } from "@/modules/data-catalog/types/data-catalog";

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
