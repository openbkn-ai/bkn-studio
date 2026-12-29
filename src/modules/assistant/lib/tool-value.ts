/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

/** The input or output of a step as text. */
export function toolValue(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  // MCP tools return content blocks; show their text rather than the escaped JSON.
  if (Array.isArray(value) && value.length) {
    const texts = value.map((block) => (block as { text?: unknown } | null)?.text);
    if (texts.every((text) => typeof text === "string")) return texts.join("\n");
  }
  return JSON.stringify(value, null, 2);
}
