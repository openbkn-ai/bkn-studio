/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { cypherParameterReference } from "@/modules/knowledge-network/cypher/cypher-parameters";
import { cypherLiteral, cypherName } from "@/modules/knowledge-network/cypher/cypher-samples";

/**
 * The form a logic property can be built from instead of written in Cypher. Each kind compiles to
 * one fixed statement shape, and a statement in one of those shapes reads back into the form, so
 * what is saved stays a plain Cypher statement and nothing else.
 *
 * - aggregate: `MATCH (n:T)-[:R]->(m:U) WHERE <key> [AND <filter>…] RETURN count(m) AS value`
 * - lookup: the same match, `RETURN m.p AS value [ORDER BY m.q DESC] LIMIT 1`
 * - peers: the instances of the same object type, all of them or those sharing properties with
 *   the current one: `MATCH (n:T) WHERE <key> MATCH (m:T) [WHERE m.g = n.g …] RETURN count(m)`
 * - expression: `MATCH (n:T) WHERE <key> RETURN <expression> AS value`, the expression either
 *   arithmetic on two of its properties, a condition, or written out
 */
export type LogicBuilderKind = "aggregate" | "lookup" | "peers" | "expression";

export type LogicAggregateFunction = "count" | "countDistinct" | "sum" | "avg" | "max" | "min";

export type LogicFilterOperator =
  "eq" | "ne" | "gt" | "gte" | "lt" | "lte" | "contains" | "startsWith" | "isNull" | "isNotNull";

/** `out` follows the relation from its source (the current instance) to its target. */
export type LogicHopDirection = "out" | "in";

/** One step from the current instance (`n`) along a relation type to the related objects (`m`). */
export type LogicHop = {
  direction: LogicHopDirection;
  objectTypeId: string;
  relationTypeId: string;
};

/** A condition on the related objects; the value is kept as typed. */
export type LogicFilter = {
  /**
   * How a value read back from a statement was written there, when not as a string. It decides
   * how the value is written again while the property's type is not known.
   */
  literal?: "boolean" | "number";
  operator: LogicFilterOperator;
  property?: string;
  value?: string;
};

/** How an expression on the instance is given: picked from its parts, or written out. */
export type LogicExpressionMode = "arithmetic" | "condition" | "custom";

export type LogicArithmeticOperator = "+" | "-" | "*" | "/";

/** `n.<left> <operator> <right>`, optionally rounded to `decimals` places. */
export type LogicArithmetic = {
  decimals?: number;
  left?: string;
  operator: LogicArithmeticOperator;
  /** A property, or the text of a number when `rightIsNumber`. */
  right?: string;
  rightIsNumber: boolean;
};

/** `CASE WHEN <when> THEN <then> [ELSE <otherwise>] END`, both results numbers or both text. */
export type LogicCondition = { otherwise: string; then: string; when: LogicFilter };

/** A statistic over the instances of the current object type itself (`m`, beside `n`). */
export type LogicPeers = {
  aggregate: LogicAggregateFunction;
  /** Leaves the current instance out of what is counted. */
  excludeSelf: boolean;
  filters: LogicFilter[];
  /** Properties the counted instances share with the current one; none counts them all. */
  keys: string[];
  property?: string;
};

/** Every field of every kind, so switching kinds keeps what was chosen. */
export type LogicBuilderSpec = {
  aggregate: LogicAggregateFunction;
  arithmetic: LogicArithmetic;
  condition: LogicCondition;
  /** The expression as written, for the custom mode. */
  expression: string;
  expressionMode: LogicExpressionMode;
  filters: LogicFilter[];
  hop?: LogicHop;
  kind: LogicBuilderKind;
  order: "asc" | "desc";
  orderBy?: string;
  peers: LogicPeers;
  /** The related property aggregated (aggregate) or returned (lookup). */
  property?: string;
};

export type LogicStatementContext = {
  /** The object type's id, which is its label; "" before it is saved. */
  objectTypeId: string;
  /**
   * The parameters as bound so far. A parameter listed here finds the current instance only when
   * it is bound to that key; one not listed only when named for the key (`id` for a single key).
   */
  parameters?: ReadonlyArray<{ name: string; value?: unknown; valueFrom?: string }>;
  primaryKeys: readonly string[];
};

export const LOGIC_AGGREGATE_FUNCTIONS: LogicAggregateFunction[] = [
  "count",
  "countDistinct",
  "sum",
  "avg",
  "max",
  "min",
];

export const LOGIC_FILTER_OPERATORS: LogicFilterOperator[] = [
  "eq",
  "ne",
  "gt",
  "gte",
  "lt",
  "lte",
  "contains",
  "startsWith",
  "isNull",
  "isNotNull",
];

const NUMERIC_TYPES = new Set([
  "integer",
  "unsigned integer",
  "int",
  "long",
  "float",
  "double",
  "decimal",
  "number",
]);

export function isNumericPropertyType(type?: string) {
  return Boolean(type && NUMERIC_TYPES.has(type.toLowerCase()));
}

/** sum and avg take numbers; the other aggregates take any property. */
export function aggregateTakesNumbers(fn: LogicAggregateFunction) {
  return fn === "sum" || fn === "avg";
}

export function aggregateTakesProperty(fn: LogicAggregateFunction) {
  return fn !== "count";
}

export function filterTakesValue(operator: LogicFilterOperator) {
  return operator !== "isNull" && operator !== "isNotNull";
}

export function emptyLogicSpec(kind: LogicBuilderKind): LogicBuilderSpec {
  return {
    aggregate: "count",
    arithmetic: { operator: "-", rightIsNumber: false },
    condition: { otherwise: "", then: "", when: { operator: "eq" } },
    expression: "",
    expressionMode: "arithmetic",
    filters: [],
    kind,
    order: "desc",
    peers: { aggregate: "count", excludeSelf: false, filters: [], keys: [] },
  };
}

export const LOGIC_ARITHMETIC_OPERATORS: LogicArithmeticOperator[] = ["+", "-", "*", "/"];

/** Decimal places an arithmetic result can be rounded to. */
export const LOGIC_DECIMALS = [0, 1, 2, 3, 4, 5, 6];

/** The label a statement matches: the object type's id, or a stand-in before it has one. */
export function logicLabel(objectTypeId: string) {
  return objectTypeId || "ObjectType";
}

/** The keys that find the current instance, each with its parameter: `$id` for a single key. */
function anchorKeys(primaryKeys: readonly string[]) {
  if (primaryKeys.length <= 1) return [{ key: primaryKeys[0] ?? "id", parameter: "id" }];
  return primaryKeys.map((key) => ({ key, parameter: key }));
}

/** The condition that finds the current instance: `n.<key> = $id`, one per key. */
export function anchorCondition(primaryKeys: readonly string[]) {
  return anchorKeys(primaryKeys)
    .map(({ key, parameter }) => `n.${cypherName(key)} = ${cypherParameterReference(parameter)}`)
    .join(" AND ");
}

const OPERATOR_TEXT: Record<Exclude<LogicFilterOperator, "isNull" | "isNotNull">, string> = {
  contains: "CONTAINS",
  eq: "=",
  gt: ">",
  gte: ">=",
  lt: "<",
  lte: "<=",
  ne: "<>",
  startsWith: "STARTS WITH",
};

const NUMBER_TEXT = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

/**
 * A filter value as a literal: a number or boolean for a property of that type when it reads as
 * one, a string otherwise. While the type is not known (its object type not read yet, or not
 * readable), a value read back from a statement is written as it was there. Numbers keep their
 * text so a long integer loses no digits.
 */
function filterLiteral(filter: LogicFilter, propertyType?: string): string | null {
  const text = filter.value ?? "";
  if (text.trim() === "") return null;
  if (filter.operator !== "contains" && filter.operator !== "startsWith") {
    const trimmed = text.trim();
    const numeric = propertyType
      ? isNumericPropertyType(propertyType)
      : filter.literal === "number";
    if (numeric && NUMBER_TEXT.test(trimmed)) return trimmed;
    const boolean = propertyType
      ? propertyType.toLowerCase() === "boolean"
      : filter.literal === "boolean";
    if (boolean && (trimmed === "true" || trimmed === "false")) return trimmed;
  }
  return cypherLiteral(text);
}

function filterCondition(
  filter: LogicFilter,
  propertyTypes?: Readonly<Record<string, string>>,
  variable = "m",
) {
  if (!filter.property) return null;
  const subject = `${variable}.${cypherName(filter.property)}`;
  if (filter.operator === "isNull") return `${subject} IS NULL`;
  if (filter.operator === "isNotNull") return `${subject} IS NOT NULL`;
  const literal = filterLiteral(filter, propertyTypes?.[filter.property]);
  return literal === null ? null : `${subject} ${OPERATOR_TEXT[filter.operator]} ${literal}`;
}

/**
 * The expression on the instance the form gives, or null while it is incomplete. `propertyTypes`
 * are the instance's property types, which decide how a condition's value is written.
 */
export function compileInstanceExpression(
  spec: LogicBuilderSpec,
  propertyTypes?: Readonly<Record<string, string>>,
): string | null {
  if (spec.expressionMode === "custom") return spec.expression.trim() || null;
  if (spec.expressionMode === "arithmetic") {
    const { decimals, left, operator, right, rightIsNumber } = spec.arithmetic;
    const operand = right?.trim() ?? "";
    if (!left || !operand) return null;
    if (rightIsNumber && !NUMBER_TEXT.test(operand)) return null;
    const leftText = `n.${cypherName(left)}`;
    const rightText = rightIsNumber ? operand : `n.${cypherName(operand)}`;
    // Two integers divided are refused; a decimal on the left makes the quotient one.
    const body =
      operator === "/"
        ? `${leftText} * 1.0 / ${rightText}`
        : `${leftText} ${operator} ${rightText}`;
    if (decimals === undefined) return body;
    return decimals === 0 ? `round(${body})` : `round(${body}, ${decimals})`;
  }
  const { otherwise, then, when } = spec.condition;
  const test = filterCondition(when, propertyTypes, "n");
  if (!test || !then.trim()) return null;
  // Both results are numbers or both text: a number and a text cannot be mixed.
  const numbers =
    NUMBER_TEXT.test(then.trim()) && (!otherwise.trim() || NUMBER_TEXT.test(otherwise.trim()));
  const result = (text: string) => (numbers ? text.trim() : cypherLiteral(text));
  const fallback = otherwise.trim() ? ` ELSE ${result(otherwise)}` : "";
  return `CASE WHEN ${test} THEN ${result(then)}${fallback} END`;
}

/** `RETURN <aggregate>(m.<property>) AS value`, or null while the property is missing. */
function aggregateReturn(aggregate: LogicAggregateFunction, property?: string) {
  if (!aggregateTakesProperty(aggregate)) return "RETURN count(m) AS value";
  if (!property) return null;
  const subject = `m.${cypherName(property)}`;
  const call =
    aggregate === "countDistinct" ? `count(DISTINCT ${subject})` : `${aggregate}(${subject})`;
  return `RETURN ${call} AS value`;
}

/** The condition that leaves the current instance out: `m.<key> <> n.<key>`, or NOT of all keys. */
function selfExclusion(primaryKeys: readonly string[]) {
  const keys = anchorKeys(primaryKeys).map(({ key }) => cypherName(key));
  if (keys.length === 1) return `m.${keys[0]} <> n.${keys[0]}`;
  return `NOT (${keys.map((key) => `m.${key} = n.${key}`).join(" AND ")})`;
}

/**
 * The statement a form compiles to, or null while it is incomplete. `propertyTypes` are the
 * property types of the object type the form reads (the related one, or the current one for an
 * expression or peers), which decide how values are written.
 */
export function compileLogicSpec(
  spec: LogicBuilderSpec,
  context: LogicStatementContext & { propertyTypes?: Readonly<Record<string, string>> },
): string | null {
  const label = cypherName(logicLabel(context.objectTypeId));
  const anchor = anchorCondition(context.primaryKeys);
  if (spec.kind === "expression") {
    const expression = compileInstanceExpression(spec, context.propertyTypes);
    return expression ? `MATCH (n:${label})\nWHERE ${anchor}\nRETURN ${expression} AS value` : null;
  }
  if (spec.kind === "peers") {
    const { aggregate, excludeSelf, filters, keys, property } = spec.peers;
    const conditions = keys.map((key) => `m.${cypherName(key)} = n.${cypherName(key)}`);
    if (excludeSelf) conditions.push(selfExclusion(context.primaryKeys));
    for (const filter of filters) {
      const condition = filterCondition(filter, context.propertyTypes);
      if (condition === null) return null;
      conditions.push(condition);
    }
    const returned = aggregateReturn(aggregate, property);
    if (!returned) return null;
    const lines = [`MATCH (n:${label})`, `WHERE ${anchor}`, `MATCH (m:${label})`];
    if (conditions.length > 0) lines.push(`WHERE ${conditions.join("\n  AND ")}`);
    lines.push(returned);
    return lines.join("\n");
  }
  const hop = spec.hop;
  if (!hop) return null;
  const relation = cypherName(hop.relationTypeId);
  const related = cypherName(hop.objectTypeId);
  const pattern =
    hop.direction === "out"
      ? `(n:${label})-[:${relation}]->(m:${related})`
      : `(n:${label})<-[:${relation}]-(m:${related})`;
  const conditions = [anchor];
  for (const filter of spec.filters) {
    const condition = filterCondition(filter, context.propertyTypes);
    if (condition === null) return null;
    conditions.push(condition);
  }
  const lines = [`MATCH ${pattern}`, `WHERE ${conditions.join("\n  AND ")}`];
  if (spec.kind === "aggregate") {
    const returned = aggregateReturn(spec.aggregate, spec.property);
    if (!returned) return null;
    lines.push(returned);
    return lines.join("\n");
  }
  if (!spec.property) return null;
  lines.push(`RETURN m.${cypherName(spec.property)} AS value`);
  if (spec.orderBy) {
    lines.push(`ORDER BY m.${cypherName(spec.orderBy)} ${spec.order === "asc" ? "ASC" : "DESC"}`);
  }
  lines.push("LIMIT 1");
  return lines.join("\n");
}

/** A property as a list shows it: its display name with its name, or its name alone. */
export function logicPropertyLabel(property: { displayName?: string; name: string }) {
  return property.displayName && property.displayName !== property.name
    ? `${property.displayName} (${property.name})`
    : property.name;
}

/** Whether a select option matches what was typed, by its label or its value. */
export function matchesOption(input: string, option?: { label?: unknown; value?: unknown }) {
  const needle = input.toLowerCase();
  const text = (value: unknown) => (typeof value === "string" ? value.toLowerCase() : "");
  return text(option?.label).includes(needle) || text(option?.value).includes(needle);
}

/** A value read from an instance as text: what a sample field or a table cell shows. */
export function cellText(value: unknown) {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
    return String(value);
  }
  try {
    return JSON.stringify(value);
  } catch {
    return "";
  }
}

/* ---------------- reading a statement back ---------------- */

type Token =
  | { kind: "name"; quoted: boolean; value: string; start: number; end: number }
  | { kind: "string"; value: string; start: number; end: number }
  | { kind: "number"; value: string; start: number; end: number }
  | { kind: "param"; value: string; start: number; end: number }
  | { kind: "symbol"; value: string; start: number; end: number };

const SYMBOLS = [
  "<-",
  "->",
  "<>",
  ">=",
  "<=",
  "(",
  ")",
  "[",
  "]",
  ":",
  ".",
  "=",
  "<",
  ">",
  "-",
  ",",
  ";",
  "*",
  "+",
  "/",
  "%",
  "{",
  "}",
  "|",
  "^",
];
const NAME = /[\p{L}_][\p{L}\p{N}_]*/uy;
const NUMBER = /\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const ESCAPES: Record<string, string> = { n: "\n", r: "\r", t: "\t" };

/** The end of a backtick-quoted name that starts at `start`, or -1 when it is not closed. */
function backtickEnd(text: string, start: number) {
  let i = start + 1;
  while (i < text.length) {
    if (text[i] === "`") {
      if (text[i + 1] === "`") {
        i += 2;
        continue;
      }
      return i + 1;
    }
    i += 1;
  }
  return -1;
}

function matchAt(pattern: RegExp, text: string, index: number) {
  pattern.lastIndex = index;
  return pattern.exec(text)?.[0] ?? null;
}

/** The statement's tokens, or null for anything a form statement never holds, such as comments. */
function tokenize(text: string): Token[] | null {
  const tokens: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (/\s/.test(c)) {
      i += 1;
      continue;
    }
    if (c === "/" && (text[i + 1] === "/" || text[i + 1] === "*")) return null;
    if (c === "'" || c === '"') {
      let j = i + 1;
      let value = "";
      while (j < text.length && text[j] !== c) {
        if (text[j] === "\\") {
          if (j + 1 >= text.length) return null;
          const escaped = text[j + 1];
          value += ESCAPES[escaped] ?? escaped;
          j += 2;
        } else {
          value += text[j];
          j += 1;
        }
      }
      if (j >= text.length) return null;
      tokens.push({ end: j + 1, kind: "string", start: i, value });
      i = j + 1;
      continue;
    }
    if (c === "`") {
      const end = backtickEnd(text, i);
      if (end < 0) return null;
      const value = text.slice(i + 1, end - 1).replace(/``/g, "`");
      tokens.push({ end, kind: "name", quoted: true, start: i, value });
      i = end;
      continue;
    }
    if (c === "$") {
      if (text[i + 1] === "`") {
        const end = backtickEnd(text, i + 1);
        if (end < 0) return null;
        const value = text.slice(i + 2, end - 1).replace(/``/g, "`");
        tokens.push({ end, kind: "param", start: i, value });
        i = end;
        continue;
      }
      const name = matchAt(NAME, text, i + 1);
      if (!name) return null;
      tokens.push({ end: i + 1 + name.length, kind: "param", start: i, value: name });
      i += 1 + name.length;
      continue;
    }
    const number = matchAt(NUMBER, text, i);
    if (number) {
      tokens.push({ end: i + number.length, kind: "number", start: i, value: number });
      i += number.length;
      continue;
    }
    const name = matchAt(NAME, text, i);
    if (name) {
      tokens.push({ end: i + name.length, kind: "name", quoted: false, start: i, value: name });
      i += name.length;
      continue;
    }
    const symbol = SYMBOLS.find((item) => text.startsWith(item, i));
    if (!symbol) return null;
    tokens.push({ end: i + symbol.length, kind: "symbol", start: i, value: symbol });
    i += symbol.length;
  }
  return tokens;
}

/** Words that end an expression or start another clause; an expression holding one is no form. */
const CLAUSE_WORDS = new Set([
  "AS",
  "CALL",
  "LIMIT",
  "MATCH",
  "OPTIONAL",
  "ORDER",
  "RETURN",
  "SKIP",
  "UNION",
  "UNWIND",
  "WHERE",
  "WITH",
]);

class Cursor {
  position = 0;
  constructor(readonly tokens: Token[]) {}

  peek(offset = 0): Token | undefined {
    return this.tokens[this.position + offset];
  }

  done() {
    return this.position >= this.tokens.length;
  }

  /** Takes an unquoted keyword, in any case. */
  keyword(word: string) {
    const token = this.peek();
    if (token?.kind !== "name" || token.quoted || token.value.toUpperCase() !== word) return false;
    this.position += 1;
    return true;
  }

  symbol(value: string) {
    const token = this.peek();
    if (token?.kind !== "symbol" || token.value !== value) return false;
    this.position += 1;
    return true;
  }

  name(): string | null {
    const token = this.peek();
    if (token?.kind !== "name") return null;
    this.position += 1;
    return token.value;
  }

  param(): string | null {
    const token = this.peek();
    if (token?.kind !== "param") return null;
    this.position += 1;
    return token.value;
  }

  /** `<any variable>.<property>`. */
  access(): { property: string; variable: string } | null {
    const token = this.peek();
    if (token?.kind !== "name") return null;
    if (this.peek(1)?.kind !== "symbol" || this.peek(1)?.value !== ".") return null;
    this.position += 2;
    const property = this.name();
    return property === null ? null : { property, variable: token.value };
  }

  /** `<variable>.<property>`, answering the property. */
  property(variable: string): string | null {
    const token = this.peek();
    if (token?.kind !== "name" || token.value !== variable) return null;
    if (this.peek(1)?.kind !== "symbol" || this.peek(1)?.value !== ".") return null;
    this.position += 2;
    return this.name();
  }

  /** A string, number or boolean literal, as the text a filter keeps. */
  literal(): string | null {
    const token = this.peek();
    if (token?.kind === "string") {
      this.position += 1;
      return token.value;
    }
    if (token?.kind === "number") {
      this.position += 1;
      return token.value;
    }
    if (token?.kind === "symbol" && token.value === "-" && this.peek(1)?.kind === "number") {
      this.position += 2;
      return `-${this.tokens[this.position - 1].value}`;
    }
    if (token?.kind === "name" && !token.quoted && /^(true|false)$/i.test(token.value)) {
      this.position += 1;
      return token.value.toLowerCase();
    }
    return null;
  }

  /** The end of the statement, after an optional `;`. */
  end() {
    this.symbol(";");
    return this.done();
  }
}

const COMPARISONS: Record<string, LogicFilterOperator> = {
  "<": "lt",
  "<=": "lte",
  "<>": "ne",
  "=": "eq",
  ">": "gt",
  ">=": "gte",
};

/** A condition on one variable's property, against a parameter, a literal, another's property, or null. */
type Condition = {
  /** How a literal value was written, when not as a string. */
  literal?: "boolean" | "number";
  operator: LogicFilterOperator;
  /** The property of another variable it compares with, as in `m.g = n.g`. */
  other?: { property: string; variable: string };
  parameter?: string;
  property: string;
  value?: string;
  variable: string;
};

/**
 * `<variable>.<property> <operator> <parameter, literal or variable.property>`, or an
 * `IS [NOT] NULL` check.
 */
function parseCondition(cursor: Cursor): Condition | null {
  const access = cursor.access();
  if (!access) return null;
  const { property, variable } = access;
  if (cursor.keyword("IS")) {
    const negated = cursor.keyword("NOT");
    if (!cursor.keyword("NULL")) return null;
    return { operator: negated ? "isNotNull" : "isNull", property, variable };
  }
  let operator: LogicFilterOperator | undefined;
  if (cursor.keyword("CONTAINS")) operator = "contains";
  else if (cursor.keyword("STARTS")) {
    if (!cursor.keyword("WITH")) return null;
    operator = "startsWith";
  } else {
    const token = cursor.peek();
    operator = token?.kind === "symbol" ? COMPARISONS[token.value] : undefined;
    if (!operator) return null;
    cursor.position += 1;
  }
  const parameter = cursor.param();
  if (parameter !== null) return { operator, parameter, property, variable };
  const other = cursor.access();
  if (other) return { operator, other, property, variable };
  const literal = literalKind(cursor.peek());
  const value = cursor.literal();
  if (value === null) return null;
  return { ...(literal ? { literal } : {}), operator, property, value, variable };
}

/** How the literal starting at `token` is written, when not as a string. */
function literalKind(token?: Token): LogicFilter["literal"] {
  if (!token || token.kind === "string") return undefined;
  return token.kind === "name" ? "boolean" : "number";
}

/** A condition with a literal value as the form keeps it. */
function filterOf(condition: Condition): LogicFilter {
  return {
    ...(condition.literal ? { literal: condition.literal } : {}),
    operator: condition.operator,
    property: condition.property,
    ...(condition.value === undefined ? {} : { value: condition.value }),
  };
}

type NodePattern = { conditions: Condition[]; label: string; variable: string };

/** `(<variable>:<label> [{<property>: <parameter or literal>, …}])`. */
function parseNode(cursor: Cursor): NodePattern | null {
  if (!cursor.symbol("(")) return null;
  const variable = cursor.name();
  if (!variable || !cursor.symbol(":")) return null;
  const label = cursor.name();
  if (!label) return null;
  const conditions: Condition[] = [];
  if (cursor.symbol("{")) {
    do {
      const property = cursor.name();
      if (!property || !cursor.symbol(":")) return null;
      const parameter = cursor.param();
      const literal = literalKind(cursor.peek());
      const value = parameter === null ? cursor.literal() : null;
      if (parameter === null && value === null) return null;
      conditions.push({
        operator: "eq",
        property,
        variable,
        ...(parameter === null
          ? { value: value ?? "", ...(literal ? { literal } : {}) }
          : { parameter }),
      });
    } while (cursor.symbol(","));
    if (!cursor.symbol("}")) return null;
  }
  return cursor.symbol(")") ? { conditions, label, variable } : null;
}

/** `-[[<variable>]:<relation>]->` or `<-[…]-`, as whether it points right. */
function parseRelation(cursor: Cursor): { relationTypeId: string; right: boolean } | null {
  const arrow = cursor.peek();
  if (arrow?.kind !== "symbol" || (arrow.value !== "<-" && arrow.value !== "-")) return null;
  cursor.position += 1;
  const left = arrow.value === "<-";
  if (!cursor.symbol("[")) return null;
  // A relationship variable is allowed; the rest of the parse refuses any use of it.
  if (cursor.peek()?.kind === "name") cursor.position += 1;
  if (!cursor.symbol(":")) return null;
  const relationTypeId = cursor.name();
  if (!relationTypeId || !cursor.symbol("]")) return null;
  if (!cursor.symbol(left ? "-" : "->")) return null;
  return { relationTypeId, right: !left };
}

/** `AS <name>` at the cursor, which the form does without: a logic property has one column. */
function skipAlias(cursor: Cursor) {
  if (!cursor.keyword("AS")) return true;
  return cursor.name() !== null;
}

/** Whether `name` may find the current instance by `key`: bound to it, or named for it. */
function anchorParameterFits(name: string, key: string, context: LogicStatementContext) {
  const binding = context.parameters?.find((item) => item.name === name);
  if (binding) return binding.valueFrom === "property" && binding.value === key;
  return name === key || (context.primaryKeys.length === 1 && name === "id");
}

/** The expression after RETURN, its variable renamed to the form's `n`, or null when it is no form. */
function parseExpression(statement: string, cursor: Cursor, variable: string): string | null {
  const tokens = cursor.tokens;
  let end = tokens.length;
  if (tokens[end - 1]?.kind === "symbol" && tokens[end - 1].value === ";") end -= 1;
  const as = tokens[end - 2];
  if (as?.kind === "name" && !as.quoted && as.value.toUpperCase() === "AS") {
    if (tokens[end - 1]?.kind !== "name") return null;
    end -= 2;
  }
  const inner = tokens.slice(cursor.position, end);
  if (inner.length === 0) return null;
  let depth = 0;
  for (const token of inner) {
    if (token.kind === "name" && !token.quoted && CLAUSE_WORDS.has(token.value.toUpperCase())) {
      return null;
    }
    if (token.kind !== "symbol") continue;
    if (token.value === "(" || token.value === "[" || token.value === "{") depth += 1;
    if (token.value === ")" || token.value === "]" || token.value === "}") depth -= 1;
    // A comma outside brackets returns a second column.
    if (token.value === "," && depth === 0) return null;
  }
  let text = "";
  let from = inner[0].start;
  inner.forEach((token, index) => {
    const previous = inner[index - 1];
    const isProperty = previous?.kind === "symbol" && previous.value === ".";
    if (token.kind === "name" && !token.quoted && token.value === variable && !isProperty) {
      text += `${statement.slice(from, token.start)}n`;
      from = token.end;
    }
  });
  text += statement.slice(from, inner[inner.length - 1].end);
  return text.trim();
}

/** A number literal at the cursor, as its text. */
function readNumber(cursor: Cursor): string | null {
  const token = cursor.peek();
  if (token?.kind === "number") {
    cursor.position += 1;
    return token.value;
  }
  if (token?.kind === "symbol" && token.value === "-" && cursor.peek(1)?.kind === "number") {
    cursor.position += 2;
    return `-${cursor.tokens[cursor.position - 1].value}`;
  }
  return null;
}

/** `[round(] n.a <op> (n.b | number) [, places)]`, with `n.a * 1.0 / x` read as division. */
function readArithmetic(cursor: Cursor): LogicArithmetic | null {
  const head = cursor.peek();
  const rounded =
    head?.kind === "name" &&
    !head.quoted &&
    head.value.toLowerCase() === "round" &&
    cursor.peek(1)?.kind === "symbol" &&
    cursor.peek(1)?.value === "(";
  if (rounded) cursor.position += 2;
  const left = cursor.property("n");
  if (!left) return null;
  const operand = () => {
    const property = cursor.property("n");
    if (property) return { right: property, rightIsNumber: false };
    const number = readNumber(cursor);
    return number === null ? null : { right: number, rightIsNumber: true };
  };
  const token = cursor.peek();
  if (token?.kind !== "symbol" || !LOGIC_ARITHMETIC_OPERATORS.includes(token.value as never)) {
    return null;
  }
  cursor.position += 1;
  let operator = token.value as LogicArithmeticOperator;
  let right = operand();
  if (!right) return null;
  if (
    operator === "*" &&
    right.rightIsNumber &&
    /^1(\.0+)?$/.test(right.right) &&
    cursor.symbol("/")
  ) {
    operator = "/";
    right = operand();
    if (!right) return null;
  }
  let decimals: number | undefined;
  if (rounded) {
    decimals = 0;
    if (cursor.symbol(",")) {
      const places = cursor.peek();
      if (places?.kind !== "number" || !LOGIC_DECIMALS.includes(Number(places.value))) return null;
      decimals = Number(places.value);
      cursor.position += 1;
    }
    if (!cursor.symbol(")")) return null;
  }
  return cursor.done() ? { decimals, left, operator, ...right } : null;
}

/** A CASE result: a number or a string literal. */
function readResult(cursor: Cursor): { number: boolean; text: string } | null {
  const number = readNumber(cursor);
  if (number !== null) return { number: true, text: number };
  const token = cursor.peek();
  if (token?.kind !== "string") return null;
  cursor.position += 1;
  return { number: false, text: token.value };
}

/** `CASE WHEN n.p <op> <literal> THEN <result> [ELSE <result>] END`, as the form writes it. */
function readCondition(cursor: Cursor): LogicCondition | null {
  if (!cursor.keyword("CASE") || !cursor.keyword("WHEN")) return null;
  const condition = parseCondition(cursor);
  if (!condition || condition.variable !== "n") return null;
  if (condition.parameter !== undefined || condition.other) return null;
  if (!cursor.keyword("THEN")) return null;
  const then = readResult(cursor);
  if (!then) return null;
  const otherwise = cursor.keyword("ELSE") ? readResult(cursor) : undefined;
  if (otherwise === null || !cursor.keyword("END") || !cursor.done()) return null;
  // The form writes both results as numbers when both read as numbers, else both as text.
  const results = otherwise ? [then, otherwise] : [then];
  const numbers = results.every((item) => item.number);
  const texts = results.every((item) => !item.number);
  if (!numbers && !texts) return null;
  if (texts && results.every((item) => NUMBER_TEXT.test(item.text.trim()))) return null;
  return {
    otherwise: otherwise?.text ?? "",
    then: then.text,
    when: filterOf(condition),
  };
}

/** Which mode of the form an expression on the instance reads as, with its parts. */
export function readInstanceExpression(
  expression: string,
): Pick<LogicBuilderSpec, "expressionMode"> & Partial<LogicBuilderSpec> {
  const tokens = tokenize(expression);
  if (tokens) {
    const arithmetic = readArithmetic(new Cursor(tokens));
    if (arithmetic) return { arithmetic, expressionMode: "arithmetic" };
    const condition = readCondition(new Cursor(tokens));
    if (condition) return { condition, expressionMode: "condition" };
  }
  return { expressionMode: "custom" };
}

const AGGREGATES: Record<string, LogicAggregateFunction> = {
  avg: "avg",
  max: "max",
  min: "min",
  sum: "sum",
};

/** `WHERE <condition> AND …`, where a condition may be `NOT (<condition> AND …)`. */
function parseWhere(cursor: Cursor, conditions: Condition[], negated: Condition[][]) {
  if (!cursor.keyword("WHERE")) return true;
  do {
    if (cursor.keyword("NOT")) {
      if (!cursor.symbol("(")) return false;
      const group: Condition[] = [];
      do {
        const condition = parseCondition(cursor);
        if (!condition) return false;
        group.push(condition);
      } while (cursor.keyword("AND"));
      if (!cursor.symbol(")")) return false;
      negated.push(group);
      continue;
    }
    const condition = parseCondition(cursor);
    if (!condition) return false;
    conditions.push(condition);
  } while (cursor.keyword("AND"));
  return true;
}

/** `<aggregate>(<variable>[.<property>])` at the cursor, or null when it is no aggregate. */
function parseAggregate(
  cursor: Cursor,
  variable: string,
): { aggregate: LogicAggregateFunction; property?: string } | null {
  const head = cursor.peek();
  const call = head?.kind === "name" && !head.quoted ? head.value.toLowerCase() : "";
  if (cursor.peek(1)?.kind !== "symbol" || cursor.peek(1)?.value !== "(") return null;
  cursor.position += 2;
  let aggregate: LogicAggregateFunction;
  let property: string | undefined;
  if (call === "count") {
    if (cursor.keyword("DISTINCT")) {
      aggregate = "countDistinct";
      property = cursor.property(variable) ?? undefined;
      if (!property) return null;
    } else {
      aggregate = "count";
      if (!cursor.symbol("*") && cursor.name() !== variable) return null;
    }
  } else if (AGGREGATES[call]) {
    aggregate = AGGREGATES[call];
    property = cursor.property(variable) ?? undefined;
    if (!property) return null;
  } else {
    return null;
  }
  if (!cursor.symbol(")") || !skipAlias(cursor) || !cursor.end()) return null;
  return { aggregate, property };
}

/**
 * The form a statement was built from, or null when it is not one the form can show, so it is
 * edited as Cypher. Besides what the form writes, it reads the same statement written otherwise:
 * any spacing, keyword case, quoting and variable names; the related node on either side; the key
 * in a property map or in WHERE, in any order; the column with any name or none; for peers, the
 * second node after a comma or in its own MATCH, and `n.g = m.g` either way round.
 */
export function parseLogicStatement(
  statement: string,
  context: LogicStatementContext,
): LogicBuilderSpec | null {
  const tokens = tokenize(statement);
  if (!tokens) return null;
  const cursor = new Cursor(tokens);
  if (!cursor.keyword("MATCH")) return null;
  const first = parseNode(cursor);
  if (!first) return null;
  const label = logicLabel(context.objectTypeId);

  let second: NodePattern | null = null;
  const relation = cursor.peek()?.kind === "symbol" ? parseRelation(cursor) : null;
  if (relation || cursor.symbol(",")) {
    second = parseNode(cursor);
    if (!second || second.variable === first.variable) return null;
  }
  const conditions = [...first.conditions, ...(second?.conditions ?? [])];
  const negated: Condition[][] = [];
  if (!parseWhere(cursor, conditions, negated)) return null;
  if (!second && cursor.keyword("MATCH")) {
    // Peers: the second node in a MATCH of its own.
    second = parseNode(cursor);
    if (!second || second.variable === first.variable) return null;
    conditions.push(...second.conditions);
    if (!parseWhere(cursor, conditions, negated)) return null;
  }
  if (!cursor.keyword("RETURN")) return null;

  // The current instance is the node with the object type's label that the key finds.
  const anchored = (node: NodePattern) =>
    node.label === label &&
    conditions.some((item) => item.variable === node.variable && item.parameter !== undefined);
  let current = first;
  let related: NodePattern | undefined;
  let hop: LogicHop | undefined;
  if (relation && second) {
    const currentIsFirst =
      first.label === label && (second.label !== label || anchored(first) || !anchored(second));
    current = currentIsFirst ? first : second;
    related = currentIsFirst ? second : first;
    hop = {
      direction: relation.right === currentIsFirst ? "out" : "in",
      objectTypeId: related.label,
      relationTypeId: relation.relationTypeId,
    };
  } else if (second) {
    // Without a relation both nodes are instances of this object type, one of them the current.
    if (first.label !== label || second.label !== label) return null;
    if (anchored(first) === anchored(second)) return null;
    current = anchored(first) ? first : second;
    related = anchored(first) ? second : first;
  }
  if (current.label !== label) return null;
  const peers = Boolean(related && !hop);

  // Conditions on the current instance find it by its keys; those on the related objects filter;
  // for peers, those between the two name the shared properties or leave the current one out.
  const keys = anchorKeys(context.primaryKeys).map((item) => item.key);
  const anchors = new Map<string, string>();
  const filters: LogicFilter[] = [];
  const shared: string[] = [];
  let excludeSelf = false;
  const between = (condition: Condition) => {
    const { other: partner } = condition;
    if (!peers || !related || !partner || partner.property !== condition.property) return null;
    const pair = [condition.variable, partner.variable];
    return pair.includes(current.variable) && pair.includes(related.variable)
      ? condition.property
      : null;
  };
  for (const condition of conditions) {
    if (condition.other) {
      const property = between(condition);
      if (property === null) return null;
      if (condition.operator === "eq") {
        if (!shared.includes(property)) shared.push(property);
      } else if (condition.operator === "ne" && keys.length === 1 && property === keys[0]) {
        excludeSelf = true;
      } else {
        return null;
      }
    } else if (condition.variable === current.variable) {
      if (condition.operator !== "eq" || condition.parameter === undefined) return null;
      if (anchors.has(condition.property)) return null;
      anchors.set(condition.property, condition.parameter);
    } else if (related && condition.variable === related.variable) {
      if (condition.parameter !== undefined) return null;
      filters.push(filterOf(condition));
    } else {
      return null;
    }
  }
  // `NOT (m.k = n.k AND …)` over exactly the keys leaves the current instance out.
  for (const group of negated) {
    const properties = group.map((condition) =>
      condition.operator === "eq" ? between(condition) : null,
    );
    if (properties.some((property) => property === null)) return null;
    if (
      new Set(properties).size !== keys.length ||
      !keys.every((key) => properties.includes(key))
    ) {
      return null;
    }
    excludeSelf = true;
  }
  if (anchors.size !== keys.length) return null;
  for (const key of keys) {
    const parameter = anchors.get(key);
    if (parameter === undefined || !anchorParameterFits(parameter, key, context)) return null;
  }

  if (!related) {
    const expression = parseExpression(statement, cursor, current.variable);
    if (expression === null) return null;
    return { ...emptyLogicSpec("expression"), expression, ...readInstanceExpression(expression) };
  }
  const other = related.variable;

  const next = cursor.peek(1);
  if (next?.kind === "symbol" && next.value === "(") {
    const read = parseAggregate(cursor, other);
    if (!read) return null;
    if (peers) {
      const spec = emptyLogicSpec("peers");
      return { ...spec, peers: { ...spec.peers, ...read, excludeSelf, filters, keys: shared } };
    }
    return { ...emptyLogicSpec("aggregate"), ...read, filters, hop };
  }
  if (peers || !hop) return null;

  const property = cursor.property(other);
  if (!property || !skipAlias(cursor)) return null;
  let orderBy: string | undefined;
  let order: "asc" | "desc" = "desc";
  if (cursor.keyword("ORDER")) {
    if (!cursor.keyword("BY")) return null;
    orderBy = cursor.property(other) ?? undefined;
    if (!orderBy) return null;
    if (cursor.keyword("DESC") || cursor.keyword("DESCENDING")) order = "desc";
    else {
      // ASC is the default when no direction is written.
      if (!cursor.keyword("ASC")) cursor.keyword("ASCENDING");
      order = "asc";
    }
  }
  if (!cursor.keyword("LIMIT")) return null;
  const limit = cursor.peek();
  if (limit?.kind !== "number" || limit.value !== "1") return null;
  cursor.position += 1;
  if (!cursor.end()) return null;
  return { ...emptyLogicSpec("lookup"), filters, hop, order, orderBy, property };
}

/* ---------------- choosing a relation ---------------- */

export type LogicRelationType = {
  id: string;
  name: string;
  sourceObjectTypeId: string;
  sourceObjectTypeName?: string;
  targetObjectTypeId: string;
  targetObjectTypeName?: string;
};

export type LogicHopOption = {
  hop: LogicHop;
  key: string;
  objectTypeName: string;
  relationName: string;
};

export function logicHopKey(hop: LogicHop) {
  return `${hop.direction}:${hop.relationTypeId}:${hop.objectTypeId}`;
}

/**
 * Every step the current object type can take: along each relation it is the source of, and back
 * along each it is the target of. A relation from the type to itself gives both.
 */
export function logicHopOptions(
  objectTypeId: string,
  relations: readonly LogicRelationType[],
): LogicHopOption[] {
  const options: LogicHopOption[] = [];
  for (const relation of relations) {
    const relationName = relation.name || relation.id;
    if (relation.sourceObjectTypeId === objectTypeId) {
      const hop: LogicHop = {
        direction: "out",
        objectTypeId: relation.targetObjectTypeId,
        relationTypeId: relation.id,
      };
      options.push({
        hop,
        key: logicHopKey(hop),
        objectTypeName: relation.targetObjectTypeName || relation.targetObjectTypeId,
        relationName,
      });
    }
    if (relation.targetObjectTypeId === objectTypeId) {
      const hop: LogicHop = {
        direction: "in",
        objectTypeId: relation.sourceObjectTypeId,
        relationTypeId: relation.id,
      };
      options.push({
        hop,
        key: logicHopKey(hop),
        objectTypeName: relation.sourceObjectTypeName || relation.sourceObjectTypeId,
        relationName,
      });
    }
  }
  return options;
}

/* ---------------- asking the Cypher Agent ---------------- */

export type LogicAgentTexts = {
  answer: string;
  /** Introduces the statement the property has now. */
  current: string;
  contract: string;
  rules: string[];
  request: string;
};

/** The message that asks the Cypher Agent for a logic property's statement. */
export function logicAgentMessage(texts: LogicAgentTexts, statement?: string): string {
  const lines = [texts.request, texts.contract, ...texts.rules.map((rule) => `- ${rule}`)];
  lines.push(`- ${texts.answer}`);
  if (statement?.trim()) lines.push(`${texts.current}\n\`\`\`cypher\n${statement.trim()}\n\`\`\``);
  return lines.join("\n");
}

/** Keeps what the user typed from being read as a LIKE pattern. */
export function likeLiteral(text: string) {
  return text.replace(/[\\%_]/g, (char) => `\\${char}`);
}
