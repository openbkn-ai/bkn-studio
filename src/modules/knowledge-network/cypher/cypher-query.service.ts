/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import axios from "axios";

import { formatErrorDetails } from "@/framework/request/error-message";
import { http } from "@/framework/request/http";
import { parsePrecisionSafeJSON } from "@/framework/request/precision-safe-json";
import { cypherPlanFrom } from "@/modules/knowledge-network/cypher/cypher-plan";
import type { CypherResult } from "@/modules/knowledge-network/cypher/graph-values";
import type {
  BackendListResponse,
  BackendObjectType,
} from "@/modules/knowledge-network/services/mappers/backend-types";
import { resolveKnReadParams } from "@/modules/knowledge-network/services/shared/kn-version-context";

/** bkn-backend's Cypher route of a network, relative to the API base. */
export function cypherQueriesPath(networkId: string): string {
  return `/bkn-backend/v1/knowledge-networks/${encodeURIComponent(networkId)}/cypher-queries`;
}

type Rec = Record<string, unknown>;

function isRec(value: unknown): value is Rec {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** One call as sent and received, for the frame's raw view. */
export type CypherExchange = {
  url: string;
  request: Rec;
  status: number;
  latencyMs: number;
  /** Parsed JSON when the body was JSON, else the text. */
  response: unknown;
};

export type CypherRun =
  | { ok: true; result: CypherResult; exchange: CypherExchange }
  | { ok: false; error: CypherRunError; exchange: CypherExchange };

/** The backend's refusal: code, description, and diagnostic details. */
export type CypherRunError = {
  message: string;
  code?: string;
  /** Properties whose mapped field is gone from the resource (`metadata.stale_mappings`). */
  staleMappings?: StaleMapping[];
};

/** Reads run_cypher's body into a result. */
export function cypherResultFrom(payload: unknown): CypherResult | null {
  if (!isRec(payload)) return null;
  // Some routes wrap the business payload under `data`.
  const body = isRec(payload.data) && !("entries" in payload) ? payload.data : payload;
  if (!Array.isArray(body.entries) && !Array.isArray(body.columns)) return null;
  const columns = Array.isArray(body.columns)
    ? body.columns.filter(isRec).map((column) => ({
        name: typeof column.name === "string" ? column.name : String(column.name),
        ...(typeof column.type === "string" ? { type: column.type } : {}),
      }))
    : [];
  const execution = isRec(body.execution) ? body.execution : undefined;
  const plan = cypherPlanFrom(body.plan);
  return {
    columns,
    entries: Array.isArray(body.entries) ? body.entries.filter(isRec) : [],
    ...(isRec(body.value_types) ? { valueTypes: body.value_types } : {}),
    ...(plan ? { plan } : {}),
    ...(body.limited === true ? { limited: true } : {}),
    ...(execution
      ? {
          execution: {
            ...(typeof execution.match_rows === "number"
              ? { match_rows: execution.match_rows }
              : {}),
            ...(typeof execution.match_complete === "boolean"
              ? { match_complete: execution.match_complete }
              : {}),
            ...(typeof execution.conclusions_limited === "boolean"
              ? { conclusions_limited: execution.conclusions_limited }
              : {}),
          },
        }
      : {}),
  };
}

/** A property the backend says maps to a field the bound resource no longer has. */
export type StaleMapping = { objectTypeId: string; property: string };

function staleMappingsOf(envelope: Rec): StaleMapping[] {
  const list = isRec(envelope.metadata) ? envelope.metadata.stale_mappings : undefined;
  if (!Array.isArray(list)) return [];
  return list
    .filter(isRec)
    .flatMap((item) =>
      typeof item.object_type_id === "string" &&
      item.object_type_id &&
      typeof item.property === "string" &&
      item.property
        ? [{ objectTypeId: item.object_type_id, property: item.property }]
        : [],
    );
}

/** The `error_details` of an envelope when it is itself an error envelope (object or JSON text). */
function innerEnvelopeOf(envelope: Rec): Rec | null {
  let inner: unknown = envelope.error_details;
  if (typeof inner === "string") {
    try {
      inner = JSON.parse(inner);
    } catch {
      return null;
    }
  }
  return isRec(inner) && typeof inner.error_code === "string" && inner.error_code.trim()
    ? inner
    : null;
}

/**
 * The backend's error envelope, whichever field names it uses. A Context Loader that predates
 * passing bkn-backend's errors through wraps its envelope in `error_details` (as an object or as
 * JSON text): that inner envelope gives the message, details, code and stale mappings.
 */
export function cypherErrorFrom(payload: unknown, status: number, text: string): CypherRunError {
  if (isRec(payload)) {
    const envelope = innerEnvelopeOf(payload) ?? payload;
    const staleMappings = staleMappingsOf(envelope);
    const pick = (...names: string[]) => {
      for (const name of names) {
        const value = envelope[name];
        if (typeof value === "string" && value.trim()) return value.trim();
      }
      return undefined;
    };
    const code = pick("error_code", "code");
    const message = envelope.error_code
      ? pick("description") || code
      : pick("description", "message", "error") || code;
    const rawDetails = envelope.error_details ?? envelope.details ?? envelope.detail;
    const detailText =
      isRec(rawDetails) &&
      Object.keys(rawDetails).length === 1 &&
      typeof rawDetails.message === "string" &&
      rawDetails.message.trim()
        ? rawDetails.message.trim()
        : formatErrorDetails(rawDetails);
    return {
      message: [message, detailText].filter(Boolean).join(": ") || text || `HTTP ${status}`,
      ...(code ? { code } : {}),
      ...(staleMappings.length > 0 ? { staleMappings } : {}),
    };
  }
  return { message: text || `HTTP ${status}` };
}

/**
 * The display property of each given object type, keyed by id ("" when it has none). Only the
 * bkn-backend definition carries it: neither Context Loader nor the list returns it. One call
 * reads them all, and an unknown id fails the whole call, so pass ids from the network's schema.
 * Failures leave nodes named by their keys, so no toast.
 */
export async function getObjectTypeDisplayKeys(
  networkId: string,
  objectTypeIds: readonly string[],
): Promise<Record<string, string>> {
  if (objectTypeIds.length === 0) return {};
  const response = await http.get<BackendListResponse<BackendObjectType>>(
    `/bkn-backend/v1/knowledge-networks/${encodeURIComponent(networkId)}/object-types/${objectTypeIds.map(encodeURIComponent).join(",")}`,
    { skipErrorToast: true },
  );
  const keys: Record<string, string> = Object.fromEntries(objectTypeIds.map((id) => [id, ""]));
  for (const entry of response.data.entries ?? []) {
    if (entry.id) keys[entry.id] = entry.display_key ?? "";
  }
  return keys;
}

export type ObjectTypeProperty = {
  name: string;
  displayName?: string;
  type?: string;
  /** Whether the property maps to a column of the bound data; Cypher cannot read one that does not. */
  mapped: boolean;
};

/** A property is mapped when its `mapped_field` names a column. */
function hasMappedColumn(property: Rec): boolean {
  const field = property.mapped_field;
  return isRec(field) && typeof field.name === "string" && field.name.trim() !== "";
}

/**
 * The property and object type a Cypher refusal says have no mapped column, or null when the
 * refusal is about something else.
 */
export function unmappedPropertyFrom(
  message: string,
): { property: string; objectType: string } | null {
  const match = /property "([^"]+)" of object type "([^"]+)" has no mapped column/i.exec(message);
  return match ? { property: match[1], objectType: match[2] } : null;
}

/**
 * The properties of the given object types, keyed by id, from their bkn-backend definitions.
 * Context Loader's get_object_types is shaped for agents and may narrow its answer, so the page
 * does not read it. An unknown id fails the whole call, so pass ids from the network's lists.
 */
export async function getObjectTypeProperties(params: {
  networkId: string;
  objectTypeIds: readonly string[];
}): Promise<Record<string, ObjectTypeProperty[]>> {
  if (params.objectTypeIds.length === 0) return {};
  const response = await http.get<BackendListResponse<BackendObjectType>>(
    `/bkn-backend/v1/knowledge-networks/${encodeURIComponent(params.networkId)}/object-types/${params.objectTypeIds.map(encodeURIComponent).join(",")}`,
    { skipErrorToast: true },
  );
  const properties: Record<string, ObjectTypeProperty[]> = {};
  for (const item of response.data.entries ?? []) {
    if (!item.id) continue;
    properties[item.id] = (item.data_properties ?? [])
      .filter((property) => typeof property.name === "string")
      .map((property) => ({
        name: property.name,
        ...(property.display_name ? { displayName: property.display_name } : {}),
        ...(typeof property.type === "string" ? { type: property.type } : {}),
        mapped: hasMappedColumn(property),
      }));
  }
  return properties;
}

/** Whether the backend refused only because of the object_properties the page added. */
function refusedObjectProperties(error: CypherRunError): boolean {
  return /object_properties/i.test(error.message);
}

async function post(networkId: string, body: Rec, signal?: AbortSignal): Promise<CypherRun> {
  const path = cypherQueriesPath(networkId);
  // A Cypher query reads: the version on screen, never the write handling of a POST.
  const params = await resolveKnReadParams(networkId);
  const started = performance.now();
  let status: number;
  let text: string;
  try {
    const response = await http.post<string>(path, body, {
      _knSkip: true,
      params,
      responseType: "text",
      signal,
      skipErrorToast: true,
      // A statement runs as long as bkn-backend allows; the page cancels it, not a client timer.
      timeout: 0,
      // Kept as text so large integers survive and the raw view shows what came back.
      transformResponse: [(data: unknown) => data],
    });
    status = response.status;
    text = typeof response.data === "string" ? response.data : JSON.stringify(response.data);
  } catch (error) {
    if (axios.isCancel(error)) throw new DOMException("Aborted", "AbortError");
    if (!axios.isAxiosError(error) || !error.response) throw error;
    status = error.response.status;
    const data: unknown = error.response.data;
    text = typeof data === "string" ? data : JSON.stringify(data ?? "");
  }
  let payload: unknown = text;
  try {
    payload = parsePrecisionSafeJSON(text);
  } catch {
    // Not JSON; the text is the answer.
  }
  const query = new URLSearchParams(params).toString();
  const exchange: CypherExchange = {
    url: `${path}${query ? `?${query}` : ""}`,
    request: body,
    status,
    latencyMs: Math.round(performance.now() - started),
    response: payload,
  };
  if (status < 200 || status >= 300) {
    return { ok: false, error: cypherErrorFrom(payload, status, text), exchange };
  }
  const result = cypherResultFrom(payload);
  if (!result)
    return { ok: false, error: { message: text || "cypher query returned no result" }, exchange };
  return { ok: true, result, exchange };
}

/**
 * Runs one query as written against the network's bkn-backend Cypher route. `objectProperties`
 * asks returned nodes to carry their display property; the page guesses the returned node
 * variables from the text, so when the backend refuses them the query runs again without.
 * `explain` returns the plan in place of rows.
 */
export async function runCypherQuery(params: {
  /** bkn-backend id of the network. */
  networkId: string;
  query: string;
  objectProperties?: Record<string, string[]>;
  /** Check and plan the query without reading any data. */
  explain?: boolean;
  /** Values for the query's `$name` parameters. */
  parameters?: Record<string, unknown>;
  signal?: AbortSignal;
}): Promise<CypherRun> {
  const body: Rec = {
    query: params.query,
    ...(params.explain ? { explain: true } : {}),
    ...(params.parameters && Object.keys(params.parameters).length > 0
      ? { parameters: params.parameters }
      : {}),
  };
  // A plan returns no nodes, so there is nothing to name.
  const extra = params.explain ? {} : (params.objectProperties ?? {});
  if (Object.keys(extra).length === 0) return post(params.networkId, body, params.signal);
  const first = await post(params.networkId, { ...body, object_properties: extra }, params.signal);
  if (first.ok || !refusedObjectProperties(first.error)) return first;
  return post(params.networkId, body, params.signal);
}
