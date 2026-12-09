/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

/**
 * The business rules and glossary terms that tool results handed the Agent. Context Loader
 * adds them (Professional) under `rules` and `terms`: search_schema at the top level,
 * get_object_types on each object type, get_action_info beside the action.
 *
 * Results reach the Agent as TOON text (`rules[#2]{id,text,title}:` rows, or `rules[#2]:`
 * followed by `- id: …` items) or as JSON. Only the `rules` and `terms` sections are read;
 * a result without them contributes nothing.
 */

export type RuleHit = { id: string; title: string; text: string };
export type TermHit = { term: string; matched: string; definition: string };
export type KnowledgeHits = { rules: RuleHit[]; terms: TermHit[] };

type Item = Record<string, string>;
type Sections = { rules: Item[]; terms: Item[] };

const MAX_DEPTH = 8;

function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

// ---- JSON ------------------------------------------------------------------

function flat(value: unknown): Item {
  const out: Item = {};
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      if (typeof child === "string") out[key] = child;
    }
  }
  return out;
}

function walkJson(value: unknown, depth: number, out: Sections): void {
  if (depth > MAX_DEPTH || !value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) walkJson(item, depth + 1, out);
    return;
  }
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if ((key === "rules" || key === "terms") && Array.isArray(child)) {
      out[key].push(...child.map(flat));
    } else {
      walkJson(child, depth + 1, out);
    }
  }
}

// ---- TOON ------------------------------------------------------------------

// `rules[#2]{id,text,title}:` or `terms[#3]:`, possibly as the first key of a list item.
const SECTION = /^(\s*)(- )?(rules|terms)\[#?(\d+)\](?:\{([^}]*)\})?:\s*$/;
// `key: value` inside a list item; array-valued keys such as `other_spellings[#3]` are skipped.
const FIELD = /^([A-Za-z_][\w]*):\s?(.*)$/;

function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

/** A TOON scalar: a quoted string is JSON-escaped; anything else is taken as written. */
function scalar(raw: string): string {
  const value = raw.trim();
  if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
    try {
      return JSON.parse(value) as string;
    } catch {
      return value.slice(1, -1);
    }
  }
  return value;
}

/** One tabular row, comma-delimited; quoted cells may hold commas and escapes. */
function cells(row: string): string[] {
  const out: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < row.length; i++) {
    const ch = row[i];
    if (quoted) {
      cell += ch;
      if (ch === "\\" && i + 1 < row.length) cell += row[++i];
      else if (ch === '"') quoted = false;
    } else if (ch === '"') {
      quoted = true;
      cell += ch;
    } else if (ch === ",") {
      out.push(scalar(cell));
      cell = "";
    } else {
      cell += ch;
    }
  }
  out.push(scalar(cell));
  return out;
}

function readField(text: string, item: Item): void {
  const match = FIELD.exec(text);
  if (match) item[match[1]] = scalar(match[2]);
}

function walkToon(text: string, out: Sections): void {
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const match = SECTION.exec(lines[i]);
    if (!match) continue;
    const keyIndent = match[1].length + (match[2] ? 2 : 0);
    const kind = match[3] as keyof Sections;
    const count = Number(match[4]);
    const fields = match[5]?.split(",").map((field) => field.trim());
    if (fields) {
      for (let row = 0; row < count && i + 1 < lines.length; row++) {
        const line = lines[i + 1];
        if (!line.trim() || indentOf(line) <= keyIndent) break;
        i++;
        const values = cells(line.trim());
        const item: Item = {};
        fields.forEach((field, index) => (item[field] = values[index] ?? ""));
        out[kind].push(item);
      }
      continue;
    }
    let item: Item | null = null;
    while (i + 1 < lines.length) {
      const line = lines[i + 1];
      if (!line.trim()) break;
      const indent = indentOf(line);
      if (indent <= keyIndent) break;
      i++;
      const body = line.trim();
      if (body.startsWith("- ")) {
        item = {};
        out[kind].push(item);
        readField(body.slice(2), item);
      } else if (item) {
        readField(body, item);
      }
    }
  }
}

// ---- hits ------------------------------------------------------------------

function sectionsOf(result: string): Sections {
  const out: Sections = { rules: [], terms: [] };
  // Cheap check first: most results carry neither key.
  if (!/(^|[\s"{,-])(rules|terms)(\[|"\s*:)/m.test(result)) return out;
  const trimmed = result.trimStart();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      walkJson(JSON.parse(trimmed), 0, out);
      return out;
    } catch {
      // Not JSON after all: read it as TOON.
    }
  }
  walkToon(result, out);
  return out;
}

// The pane re-renders on every streamed token and results can be large, while a finished
// result never changes: each result is read once.
const CACHE_LIMIT = 200;
const cache = new Map<string, Sections>();

function cachedSections(result: string): Sections {
  const cached = cache.get(result);
  if (cached) return cached;
  const sections = sectionsOf(result);
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
  cache.set(result, sections);
  return sections;
}

/** The rules and terms in these tool results, each once, in the order they appear. */
export function knowledgeHits(results: (string | undefined)[]): KnowledgeHits {
  const out: KnowledgeHits = { rules: [], terms: [] };
  const seen = new Set<string>();
  for (const result of results) {
    if (!result) continue;
    const { rules, terms } = cachedSections(result);
    for (const rule of rules) {
      const id = str(rule.id);
      if (!id || seen.has(`r:${id}`)) continue;
      seen.add(`r:${id}`);
      out.rules.push({ id, title: str(rule.title), text: str(rule.text) });
    }
    for (const term of terms) {
      const name = str(term.term);
      if (!name || seen.has(`t:${name}`)) continue;
      seen.add(`t:${name}`);
      out.terms.push({ term: name, matched: str(term.matched), definition: str(term.definition) });
    }
  }
  return out;
}
