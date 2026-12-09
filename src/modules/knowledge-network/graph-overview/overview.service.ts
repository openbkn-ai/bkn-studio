/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import {
  runCypherQuery,
  type CypherRun,
} from "@/modules/knowledge-network/cypher/cypher-query.service";
import {
  buildInstanceId,
  pickDisplay,
  stringifyValue,
  type Rec,
} from "@/modules/knowledge-network/lib/instance-label";
import { getKnowledgeNetwork } from "@/modules/knowledge-network/services/network.service";
import {
  getObjectTypeDefinitions,
  loadNetworkSchema,
  type NetworkSchema,
} from "@/modules/knowledge-network/services/network-schema.service";
import {
  queryObjectTypeInstances,
  type ObjectTypeInstanceCondition,
} from "@/modules/knowledge-network/services/object-type.service";

/*
 * What the graph overview reads, all through the product routes: the network's lists and object
 * type definitions from bkn-backend, Cypher on bkn-backend's route, and one instance in full from
 * ontology-query for the drawer. These are page clicks, not agent turns: Context Loader's answers
 * are shaped for agents and narrow past their limits, so the page does not read them.
 */

export type PropertyMeta = { name: string; displayName?: string; type?: string };

export type ObjectTypeMeta = {
  id: string;
  name: string;
  primaryKeys: string[];
  properties: PropertyMeta[];
  /** Display property configured on the object type definition, when known. */
  displayKey?: string;
  /** Colour the object type definition sets, when it sets one. */
  color?: string;
};

/**
 * What the object type mapping fills in when the definition sets no colour. Taken as no colour:
 * a network whose types all carry it would otherwise be drawn in one blue.
 */
export const UNSET_OBJECT_TYPE_COLOR = "#1677ff";

export type CypherResult = {
  columns: { name: string; type?: string }[];
  entries: Record<string, unknown>[];
};

/** A query and the values it refers to as `$p0`, `$p1`, …, as the Cypher route takes them. */
export type CypherQuery = { query: string; parameters: Record<string, unknown> };

/** The Cypher route's ceiling on LIMIT. */
export const MAX_CYPHER_LIMIT = 10000;

/** One instance as the drawer shows it. */
export type OverviewInstance = {
  id: string;
  otId: string;
  otName: string;
  identity: Rec;
  display: string;
  props: Rec;
};

/**
 * Backtick-quotes an identifier. Real object type ids carry `-` (`01a08f67-…`,
 * `crm-management-rules`), so every label, relation type, property and alias is quoted.
 */
export function quoteIdentifier(id: string): string {
  if (!id || id.includes("`")) throw new Error(`identifier ${id} cannot be quoted`);
  return `\`${id}\``;
}

function isRecord(value: unknown): value is Rec {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Normalises one bkn-backend object type definition into what the overview needs. */
export function objectTypeMetaFrom(raw: unknown): ObjectTypeMeta | null {
  if (!isRecord(raw) || typeof raw.id !== "string" || !raw.id) return null;
  const primaryKeys = Array.isArray(raw.primary_keys)
    ? raw.primary_keys.filter((item): item is string => typeof item === "string" && item !== "")
    : [];
  const properties: PropertyMeta[] = Array.isArray(raw.data_properties)
    ? raw.data_properties
        .filter((item): item is Rec => isRecord(item) && typeof item.name === "string")
        .map((item) => ({
          name: item.name as string,
          displayName: typeof item.display_name === "string" ? item.display_name : undefined,
          type: typeof item.type === "string" ? item.type : undefined,
        }))
    : [];
  const displayKey = typeof raw.display_key === "string" ? raw.display_key : "";
  const color = typeof raw.color === "string" ? raw.color.trim() : "";
  return {
    id: raw.id,
    name: typeof raw.name === "string" && raw.name ? raw.name : raw.id,
    primaryKeys,
    properties,
    ...(displayKey ? { displayKey } : {}),
    ...(color && color.toLowerCase() !== UNSET_OBJECT_TYPE_COLOR ? { color } : {}),
  };
}

/** The network's name with its object and relation types. */
export type OverviewNetwork = NetworkSchema & { name?: string };

/**
 * The refusal as one string friendlyError can read: the backend's envelope when it sent one, so
 * the innermost cause still leads, else the message the Cypher service made of it.
 */
function cypherFailure(run: Extract<CypherRun, { ok: false }>): Error {
  const body = run.exchange.response;
  return new Error(isRecord(body) ? JSON.stringify(body) : run.error.message);
}

export type OverviewClient = {
  /** The network's name and lists; the name is left out when it cannot be read. */
  loadNetwork(): Promise<OverviewNetwork>;
  runCypher(
    query: string,
    signal?: AbortSignal,
    parameters?: Record<string, unknown>,
  ): Promise<CypherResult>;
  loadObjectTypes(ids: string[]): Promise<ObjectTypeMeta[]>;
  /** The instance with this identity in full, or null when none matches. */
  fetchInstance(
    meta: ObjectTypeMeta,
    identity: Rec,
    labelKey?: string,
  ): Promise<OverviewInstance | null>;
};

export function createOverviewClient(networkId: string): OverviewClient {
  return {
    async loadNetwork() {
      const [schema, network] = await Promise.all([
        loadNetworkSchema(networkId),
        // The name only labels the page; the lists decide whether it can draw.
        getKnowledgeNetwork(networkId, { skipErrorToast: true }).catch(() => null),
      ]);
      return { ...schema, ...(network?.name ? { name: network.name } : {}) };
    },
    async runCypher(query, signal, parameters) {
      const run = await runCypherQuery({ networkId, query, parameters, signal });
      if (!run.ok) throw cypherFailure(run);
      return {
        columns: run.result.columns.map((column) => ({
          name: stringifyValue(column.name),
          type: column.type,
        })),
        entries: run.result.entries,
      };
    },
    async loadObjectTypes(ids) {
      if (ids.length === 0) return [];
      const definitions = await getObjectTypeDefinitions(networkId, ids);
      return definitions
        .map(objectTypeMetaFrom)
        .filter((meta): meta is ObjectTypeMeta => meta !== null);
    },
    async fetchInstance(meta, identity, labelKey) {
      const leaves = meta.primaryKeys.map((field) => ({
        field,
        operation: "==" as const,
        // Keys come back from Cypher as scalars (large integers as precise numbers, sent as text).
        value: identity[field] as ObjectTypeInstanceCondition["value"],
      }));
      if (leaves.length === 0 || leaves.some((leaf) => leaf.value === undefined)) return null;
      const { rows } = await queryObjectTypeInstances(networkId, meta.id, {
        condition: leaves.length === 1 ? leaves[0] : { operation: "and", sub_conditions: leaves },
        limit: 1,
      });
      const row = rows.find(isRecord);
      if (!row) return null;
      const id = buildInstanceId(meta.id, meta.primaryKeys, identity);
      if (!id) return null;
      const props: Rec = { ...row };
      delete props._score;
      return {
        id,
        otId: meta.id,
        otName: meta.name,
        identity,
        display: pickDisplay(props, id, labelKey, meta.name),
        props,
      };
    },
  };
}

/**
 * Turns a backend error into one readable sentence. A backend wraps a downstream failure as
 * JSON whose `details` string embeds the downstream JSON, which may embed yet another one
 * (bkn-backend → ontology-query / vega). Every layer is unwrapped and the
 * innermost description — the actual cause — leads the message.
 */
export function friendlyError(error: unknown): string {
  const text = (error instanceof Error ? error.message : String(error)).trim();
  const outer = parseErrorEnvelope(text);
  if (!outer) return text;
  let deepest = outer;
  for (let depth = 0; depth < 6; depth += 1) {
    const next =
      parseErrorEnvelope(deepest.details) ?? parseErrorEnvelope(lastJsonObject(deepest.details));
    if (!next || (!next.description && !next.details)) break;
    deepest = next;
  }
  const head = outer.description || outer.details || text;
  const cause = deepest === outer ? "" : deepest.description || deepest.details;
  if (cause && cause !== head) return `${head}：${cause}`;
  if (!cause && outer.details && outer.details !== head) {
    const tail = outer.details.length > 160 ? `…${outer.details.slice(-160)}` : outer.details;
    return `${head}：${tail}`;
  }
  return head;
}

type ErrorEnvelope = { description: string; details: string };

function parseErrorEnvelope(text: string): ErrorEnvelope | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{")) return null;
  let parsed: unknown = tryParseJson(trimmed);
  // A downstream envelope embedded as a string arrives with escaped quotes ({\"error_code\":…});
  // unescape one level and try again before giving up.
  if (parsed === undefined && trimmed.includes('\\"'))
    parsed = tryParseJson(trimmed.replace(/\\"/g, '"').replace(/\\\\/g, "\\"));
  if (!isRecord(parsed)) return null;
  const body = isRecord(parsed.error) ? parsed.error : parsed;
  const pick = (...keys: string[]): string => {
    for (const key of keys) {
      const value = body[key];
      if (typeof value === "string" && value.trim()) return value.trim();
    }
    return "";
  };
  const code = pick("error_code", "code");
  const rawDetails = body.error_details ?? body.details;
  const details =
    typeof rawDetails === "string"
      ? rawDetails.trim()
      : rawDetails !== null && typeof rawDetails === "object"
        ? JSON.stringify(rawDetails)
        : typeof rawDetails === "number" || typeof rawDetails === "boolean"
          ? String(rawDetails)
          : "";
  return {
    description: pick("error_code")
      ? pick("description") || code
      : pick("description", "message") || code,
    details,
  };
}

function tryParseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** The last `{…}` block inside a string, for details that read `… error: {"error_code": …}`. */
function lastJsonObject(text: string): string {
  const start = text.lastIndexOf("{");
  if (start < 0) return "";
  let depth = 0;
  for (let index = start; index < text.length; index += 1) {
    if (text[index] === "{") depth += 1;
    if (text[index] === "}") {
      depth -= 1;
      if (depth === 0) return text.slice(start, index + 1);
    }
  }
  return "";
}
