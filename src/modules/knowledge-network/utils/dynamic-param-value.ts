/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

const JSON_PARAM_TYPES = new Set(["array", "object"]);
const UNSAFE_PATH_SEGMENTS = new Set(["__proto__", "constructor", "prototype"]);

export function parseDynamicParamValue(type: string | undefined, value: unknown) {
  if (!JSON_PARAM_TYPES.has(type?.toLowerCase() ?? "") || typeof value !== "string") {
    return value;
  }

  return JSON.parse(value) as unknown;
}

export function setNestedDynamicParamValue(
  target: Record<string, unknown>,
  path: string,
  value: unknown,
) {
  const segments = path.split(".").filter(Boolean);
  if (segments.length === 0 || segments.some((segment) => UNSAFE_PATH_SEGMENTS.has(segment))) {
    throw new Error(`Invalid dynamic parameter path: ${path}`);
  }

  let current = target;
  for (const [index, segment] of segments.entries()) {
    if (index === segments.length - 1) {
      current[segment] = value;
      return;
    }

    const existing = current[segment];
    if (!existing || typeof existing !== "object" || Array.isArray(existing)) {
      current[segment] = {};
    }
    current = current[segment] as Record<string, unknown>;
  }
}
