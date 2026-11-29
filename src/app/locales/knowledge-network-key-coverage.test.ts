/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { enUS } from "@/app/locales/resources/en-US";
import { zhCN } from "@/app/locales/resources/zh-CN";

/**
 * Keys this build references but only renders when the Professional extension is assembled,
 * which brings their copy with it. Each one is guarded at the call site.
 */
const PROFESSIONAL_ONLY_KEYS = new Set([
  // WorkspaceOverviewSection shows the action type count only with the CreateActionTypeEntry slot.
  "knowledgeNetwork.actionTypes",
  // KnowledgeNetworkImportButton reports bound capabilities only when the import bound some.
  "knowledgeNetwork.packageImport.successBound",
]);

const SOURCE_ROOT = path.resolve(__dirname, "../..");
const KEY_LITERAL = /["'`](knowledgeNetwork\.[A-Za-z0-9_.]+)["'`]/g;

function referencedKeys(): Map<string, string> {
  const keys = new Map<string, string>();
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "locales" && entry.name !== "test") walk(file);
        continue;
      }
      if (!/\.tsx?$/.test(entry.name) || /\.test\.tsx?$/.test(entry.name)) continue;
      for (const match of fs.readFileSync(file, "utf8").matchAll(KEY_LITERAL)) {
        // A literal ending in "." is a prefix the caller completes at run time.
        if (!match[1].endsWith(".")) keys.set(match[1], path.relative(SOURCE_ROOT, file));
      }
    }
  };
  walk(SOURCE_ROOT);
  return keys;
}

function resolves(resources: unknown, key: string): boolean {
  const lookup = (candidate: string) =>
    candidate
      .split(".")
      .reduce<unknown>(
        (node, part) =>
          node && typeof node === "object" ? (node as Record<string, unknown>)[part] : undefined,
        resources,
      );
  // A key is a string, a namespace handed to useTranslation as keyPrefix, or a count-bearing
  // key i18next resolves through its plural forms.
  const node = lookup(key);
  if (typeof node === "string" || (node !== null && typeof node === "object")) return true;
  return [`${key}_one`, `${key}_other`].some((candidate) => typeof lookup(candidate) === "string");
}

describe("knowledge network locale coverage", () => {
  const keys = referencedKeys();

  it("finds the keys the source references", () => {
    expect(keys.size).toBeGreaterThan(500);
  });

  it.each([
    ["zh-CN", zhCN],
    ["en-US", enUS],
  ])(
    "defines every referenced knowledgeNetwork key in the %s core locale",
    (_locale, resources) => {
      const missing = [...keys]
        .filter(([key]) => !PROFESSIONAL_ONLY_KEYS.has(key) && !resolves(resources, key))
        .map(([key, file]) => `${key} (${file})`);
      expect(missing).toEqual([]);
    },
  );
});
