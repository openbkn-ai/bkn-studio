/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { http } from "@/framework/request/http";
import type { EvalCaseResource } from "./m0-run.service";
import { parsePrecisionPreservingJSON } from "@/framework/request/precision-safe-json";
import {
  queryObjectTypeInstances,
  type ObjectTypeInstanceCondition,
} from "@/modules/knowledge-network/services/object-type.service";

export type CaseFormOptions = { version: number; predicates: string[] };
export type CaseSchema = Record<string, unknown>;
export type RelationEndpoint = {
  id: string;
  name: string;
  primary_keys: string[];
  data_properties: { name: string; type: string; display_name?: string }[];
};
export type RelationCheckInput = {
  policy_version?: string;
  policy_evidence_refs?: string[];
  rule: string;
  end?: string;
  limit?: number;
  source?: Record<string, unknown>;
  target?: Record<string, unknown>;
  via?: Record<string, unknown>;
  characteristic?: string;
  property?: string;
};
export type RelationCheckForm = {
  type: string;
  source: RelationEndpoint;
  target: RelationEndpoint;
  cardinality?: string;
  required: string[];
  characteristics: string[];
  properties: { name: string; type: string }[];
  checks: { id: string; rule_id?: string; title: string; applicable: boolean; reason?: string }[];
};
export type CaseTargetSchema = {
  action_checks?: Record<string, CaseSchema>;
  logical_properties?: {
    name: string;
    display_name: string;
    input: CaseSchema;
    output: CaseSchema;
  }[];
  rule_based?: boolean;
  relation?: RelationCheckForm;
  runner?: "direct_capability" | "resource_query";
  input?: CaseSchema;
  output?: CaseSchema;
  available?: boolean;
  reason?: string;
  help?: string;
  object_type_id?: string;
  metric_version?: number;
  metric_time_available?: boolean;
  metric_dimensions?: {
    object_type_id: string;
    property_name: string;
    relation_path_alias?: string;
  }[];
  system_arguments?: Record<string, unknown>;
};

export async function getCaseFormOptions(networkId: string): Promise<CaseFormOptions> {
  const response = await http.get<CaseFormOptions>(
    `/bkn-backend/v1/knowledge-networks/${encodeURIComponent(networkId)}/evals/case-form`,
    { skipErrorToast: true },
  );
  return response.data;
}

// The server resolves the selected resource and its current, authorized source
// contract. Credentials, source defaults and expected answers are not returned.
export async function getCaseTargetSchema(
  resource: EvalCaseResource,
  networkId: string,
): Promise<CaseTargetSchema> {
  const response = await http.get<{ target: CaseTargetSchema }>(
    `/bkn-backend/v1/knowledge-networks/${encodeURIComponent(networkId)}/evals/case-form`,
    { params: { resource_kind: resource.kind, resource_id: resource.id }, skipErrorToast: true },
  );
  return response.data.target;
}

// A page of instances to pick an action's or a check's target from. The counting is skipped:
// the pickers only need to know whether there is a next page.
export async function listCaseActionInstances(
  networkId: string,
  objectTypeId: string,
  cursor?: string,
) {
  const page = await queryObjectTypeInstances(networkId, objectTypeId, {
    cursor,
    limit: 20,
    needTotal: false,
  });
  return { rows: page.rows, nextCursor: page.nextCursor };
}

// Relation pickers search the authorized object query, not just the first page.
export async function listRelationCheckInstances(
  networkId: string,
  endpoint: RelationEndpoint,
  query = "",
  cursor?: string,
) {
  const needle = query.trim();
  const conditions: ObjectTypeInstanceCondition[] = [];
  if (needle) {
    let identity: Record<string, unknown> | undefined;
    try {
      const parsed = parsePrecisionPreservingJSON(needle);
      if (
        parsed &&
        typeof parsed === "object" &&
        !Array.isArray(parsed) &&
        endpoint.primary_keys.every((key) => Object.hasOwn(parsed, key))
      )
        identity = parsed as Record<string, unknown>;
    } catch {
      /* ordinary text search */
    }
    if (identity)
      for (const key of endpoint.primary_keys)
        conditions.push({ field: key, operation: "==", value: identity[key] });
    else {
      const textual = endpoint.data_properties.filter((p) =>
        ["string", "keyword", "text", "varchar", "char"].includes(p.type),
      );
      const preferred = textual
        .filter((p) => endpoint.primary_keys.includes(p.name) || /name|title|code/.test(p.name))
        .slice(0, 6);
      for (const p of preferred.length ? preferred : textual.slice(0, 3))
        conditions.push({
          field: p.name,
          operation: "like",
          value: `%${needle.replace(/[%_\\]/g, (char) => "\\" + char)}%`,
        });
      if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(needle))
        for (const key of endpoint.primary_keys) {
          const property = endpoint.data_properties.find((p) => p.name === key);
          if (property && !textual.includes(property))
            conditions.push({
              field: key,
              operation: "==",
              value: parsePrecisionPreservingJSON(needle),
            });
        }
    }
    if (!conditions.length) return { rows: [] as Record<string, unknown>[], nextCursor: undefined };
    const page = await queryObjectTypeInstances(networkId, endpoint.id, {
      condition: { operation: identity ? "and" : "or", sub_conditions: conditions },
      cursor,
      limit: 20,
      needTotal: false,
    });
    return { rows: page.rows, nextCursor: page.nextCursor };
  }
  return listCaseActionInstances(networkId, endpoint.id, cursor);
}
