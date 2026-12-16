/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

export function isCustomResourceFieldName(name: string): boolean {
  return /^[A-Za-z][A-Za-z0-9_]{0,254}$/.test(name);
}

export function isDatasetFieldName(name: string): boolean {
  return name.length <= 255 && name.split(".").every(isCustomResourceFieldName);
}

export function findDatasetFieldPathConflict(
  fieldNames: readonly string[],
): { name: string; parent: string } | undefined {
  const declaredNames = new Set(fieldNames);
  for (const name of fieldNames) {
    for (let dot = name.indexOf("."); dot !== -1; dot = name.indexOf(".", dot + 1)) {
      const parent = name.slice(0, dot);
      if (declaredNames.has(parent)) {
        return { name, parent };
      }
    }
  }
  return undefined;
}

export function isReservedResourceFieldName(name: string): boolean {
  return name === "_id" || name === "_score";
}
