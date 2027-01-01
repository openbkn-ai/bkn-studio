/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

type SqlSpan = { start: number; end: number };
type SqlReference = SqlSpan & { resourceId: string };
type SqlProjection = SqlSpan & { name?: string };
export type SqlSourceBinding = { resourceId: string; alias?: string };
type SelectBranch = SqlSpan & {
  tokenIndex: number;
  depth: number;
  bindings: SqlSourceBinding[];
  subqueryAliases: string[];
};

type SqlToken = {
  text: string;
  start: number;
  reference?: SqlReference;
  quoted?: boolean;
  word?: string;
};

// Match Vega's resource references and quoting, while allowing unfinished strings and comments.
const SQL_TOKENS =
  /(?<comment>--(?=[ \t\r\n]|$)[^\r\n]*|#[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$))|(?<string>'(?:''|\\[\s\S]|[^'\\])*(?:'|$)|"(?:""|\\[\s\S]|[^"\\])*(?:"|$))|(?<quoted>`(?:``|[^`])*(?:`|$))|\{\{\s*(?<resource>[a-z0-9][a-z0-9_-]*)\s*\}\}|(?<word>[\p{L}_][\p{L}\p{N}_$]*)|[^\s]/gu;
const RELATION_KEYWORDS = new Set([
  "AS",
  "SELECT",
  "FROM",
  "WHERE",
  "GROUP",
  "BY",
  "HAVING",
  "ORDER",
  "LIMIT",
  "OFFSET",
  "UNION",
  "DISTINCT",
  "JOIN",
  "INNER",
  "LEFT",
  "RIGHT",
  "OUTER",
  "CROSS",
  "ON",
]);
const AFTER_RELATION = new Set(["WHERE", "GROUP", "HAVING", "ORDER", "LIMIT", "UNION"]);
const INCOMPLETE_RELATION = new Set([
  "FROM",
  "AS",
  "JOIN",
  "INNER",
  "LEFT",
  "RIGHT",
  "OUTER",
  "CROSS",
  "ON",
]);
const QUALIFIED_FIELD =
  /(?<qualifier>`(?:``|[^`])+`|[\p{L}_][\p{L}\p{N}_$]*)\s*\.\s*(?<prefix>[\p{L}\p{N}_$]*)$/u;

export function quoteSqlIdentifier(name: string): string {
  return "`" + name.replaceAll("`", "``") + "`";
}

function readIdentifier(text: string, quoted: boolean): string {
  return quoted ? text.slice(1, -1).replaceAll("``", "`") : text;
}

function aliasAfter(tokens: SqlToken[], index: number): string | undefined {
  const next = tokens[index + 1];
  const alias = next?.word === "AS" ? tokens[index + 2] : next;
  if (alias?.quoted) return readIdentifier(alias.text, true);
  return alias?.word && !RELATION_KEYWORDS.has(alias.word) ? alias.text : undefined;
}

function joinPlacement(tokens: SqlToken[], branch: SelectBranch) {
  let depth = 0;
  let relation: SqlToken | undefined;
  const projections: SqlProjection[] = [];
  let projectionStart = branch.tokenIndex + 1;
  for (let index = projectionStart; index < tokens.length; index++) {
    const token = tokens[index];
    if (token.start >= branch.end) break;
    if (token.text === "(") {
      depth++;
    } else if (token.text === ")") {
      if (depth === 0) break;
      depth--;
    }
    if (depth > 0) continue;
    if (!relation) {
      if (token.text !== "," && token.word !== "FROM") continue;
      if (projectionStart < index) {
        const last = tokens[index - 1];
        projections.push({
          start: tokens[projectionStart].start,
          end: last.start + last.text.length,
          name:
            last.word || last.quoted ? readIdentifier(last.text, Boolean(last.quoted)) : undefined,
        });
      }
      projectionStart = index + 1;
      if (token.text === ",") continue;
      let first = index + 1;
      while (tokens[first]?.text === "(") first++;
      const subquery = first > index + 1 && tokens[first]?.word === "SELECT";
      if (!tokens[first]?.reference && !subquery) return;
      relation = token;
    } else {
      if (token.text === ";" || (token.word && AFTER_RELATION.has(token.word))) break;
      relation = token;
    }
  }
  if (!relation || depth !== 0 || (relation.word && INCOMPLETE_RELATION.has(relation.word))) return;
  const aliases = new Set(branch.subqueryAliases.map((alias) => alias.toLowerCase()));
  for (const { alias } of branch.bindings) {
    if (alias) aliases.add(alias.toLowerCase());
  }
  let number = 1;
  while (aliases.has("t" + number)) number++;
  return {
    offset: relation.start + relation.text.length,
    alias: "t" + number,
    projections,
    sources: branch.bindings,
  };
}

export function analyzeSqlQuery(sql: string) {
  const tokens: SqlToken[] = [];
  const references: SqlReference[] = [];
  const nonCode: SqlSpan[] = [];
  for (const match of sql.matchAll(SQL_TOKENS)) {
    const { index, groups } = match;
    const text = match[0];
    const span = { start: index, end: index + text.length };
    if (groups?.comment || groups?.string || groups?.quoted) nonCode.push(span);
    if (groups?.comment) continue;
    const quoted = groups?.quoted && text.length > 1 && text.endsWith("`");
    const reference = groups?.resource ? { ...span, resourceId: groups.resource } : undefined;
    if (reference) references.push(reference);
    tokens.push({
      start: index,
      text,
      reference,
      word: groups?.word?.toUpperCase(),
      quoted: Boolean(quoted),
    });
  }

  const branches: SelectBranch[] = [];
  const active: SelectBranch[] = [];
  const relationGroups: (SelectBranch | undefined)[] = [];
  for (const [index, token] of tokens.entries()) {
    const branch = active.at(-1);
    const depth = relationGroups.length;
    if (token.word === "SELECT") {
      if (branch?.depth === depth) {
        branch.end = token.start;
        active.pop();
      }
      const next: SelectBranch = {
        start: token.start,
        end: sql.length + 1,
        tokenIndex: index,
        depth,
        bindings: [],
        subqueryAliases: [],
      };
      active.push(next);
      branches.push(next);
    } else if (token.text === "(") {
      const previous = tokens[index - 1];
      // Track the branch that owns the alias after a parenthesized source.
      if (previous?.word === "FROM" || previous?.word === "JOIN") relationGroups.push(branch);
      else relationGroups.push(previous?.text === "(" ? relationGroups.at(-1) : undefined);
    } else if (token.text === ")") {
      if (branch?.depth === depth) {
        branch.end = token.start + 1;
        active.pop();
      }
      const owner = relationGroups.pop();
      if (owner) {
        const alias = aliasAfter(tokens, index);
        if (alias) owner.subqueryAliases.push(alias);
      }
    } else if (token.word === "UNION" && branch?.depth === depth) {
      branch.end = token.start;
      active.pop();
    } else if (token.text === ";") {
      for (const item of active) item.end = token.start + 1;
      active.length = 0;
      relationGroups.length = 0;
    } else if (token.reference && branch) {
      // A relation can be parenthesized, including a group of joined tables.
      let previous = index - 1;
      while (tokens[previous]?.text === "(") previous--;
      const keyword = tokens[previous]?.word;
      if (keyword === "FROM" || keyword === "JOIN") {
        branch.bindings.push({
          resourceId: token.reference.resourceId,
          alias: aliasAfter(tokens, index),
        });
      }
    }
  }

  branches.reverse();
  function branchAt(offset: number) {
    return branches.find(({ start, end }) => start <= offset && offset < end);
  }

  function sourcesAt(offset: number): SqlSourceBinding[] {
    // A SELECT's projection precedes its FROM clause, so inspect the whole branch.
    return branchAt(offset)?.bindings ?? [];
  }

  const lastToken = tokens.at(-1);
  return {
    references,
    statementEnd: lastToken
      ? lastToken.start + (lastToken.text === ";" ? 0 : lastToken.text.length)
      : 0,
    sourcesAt,
    joinInsertionAt(offset: number) {
      // A newly opened editor can have its cursor before leading whitespace or comments.
      const branch =
        branchAt(offset) ?? (offset <= (tokens[0]?.start ?? 0) ? branches.at(-1) : undefined);
      return branch && joinPlacement(tokens, branch);
    },
    hasUnqualifiedReferenceAfter(offset: number, name: string) {
      const branch = branchAt(offset);
      if (!branch) return false;
      for (let index = branch.tokenIndex + 1; index < tokens.length; index++) {
        const token = tokens[index];
        if (token.start >= branch.end) break;
        if (token.start < offset || (!token.word && !token.quoted)) continue;
        const previous = tokens[index - 1];
        const next = tokens[index + 1];
        if (previous.text === "." || previous.word === "AS" || previous.reference) continue;
        if (next?.text === "." || next?.text === "(") continue;
        if (readIdentifier(token.text, Boolean(token.quoted)) === name) return true;
      }
      return false;
    },
    fieldCompletionAt(offset: number) {
      if (nonCode.some(({ start, end }) => start < offset && offset <= end)) return;
      const match = QUALIFIED_FIELD.exec(sql.slice(0, offset));
      if (!match?.groups) return;
      const { qualifier, prefix } = match.groups;
      const name = readIdentifier(qualifier, qualifier.startsWith("`")).toLowerCase();
      const bindings = sourcesAt(offset).filter((binding) => binding.alias?.toLowerCase() === name);
      if (bindings.length === 1) {
        return { resourceId: bindings[0].resourceId, start: offset - prefix.length };
      }
    },
  };
}
