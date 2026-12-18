/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { http } from "@/framework/request/http";
import {
  apiResourceChanges,
  apiResourceDefinitionForSchema,
  apiResourceFieldNameChanges,
  apiResourceFilterForSchema,
  apiResourceSchemaForSave,
  isInitialApiResourceDefinitionPart,
} from "../lib/api-resource";
import {
  parsePrecisionPreservingJSON,
  transformNumberLiteralJSONRequest,
  transformPrecisionSafeJSONResponse,
} from "@/framework/request/precision-safe-json";
import type {
  ApiResource,
  ApiResourceInput,
  ApiResourcePreview,
  ApiResourceQuery,
  ApiResourceResult,
  ApiResourceValidation,
} from "../types/api-resource";

function preciseDefinitionResponse(data: unknown): unknown {
  if (typeof data !== "string" || !data) return data;
  try {
    // Definitions keep JSON number/string identity; table data uses the safe display transformer.
    const precise = parsePrecisionPreservingJSON(data, {
      allowSpecialKeys: true,
      preserveNumberLiterals: true,
    }) as {
      entries?: ApiResource[];
    };
    const response = JSON.parse(data) as { entries?: ApiResource[] };
    response.entries?.forEach((entry, index) => {
      if (entry.category !== "api") return;
      const source = precise.entries?.[index];
      if (source) {
        entry.api_definition = source.api_definition;
        entry.schema_definition = source.schema_definition;
      }
    });
    return response;
  } catch {
    return data;
  }
}

/** Keep business numbers lossless; pagination counts retain the existing safe display type. */
function preciseResultResponse(data: unknown): unknown {
  const result = transformPrecisionSafeJSONResponse(data);
  if (typeof data !== "string" || !result || typeof result !== "object") return result;
  try {
    const precise = parsePrecisionPreservingJSON(data, {
      allowSpecialKeys: true,
    }) as ApiResourceResult;
    if (Array.isArray(precise.entries)) (result as ApiResourceResult).entries = precise.entries;
    return result;
  } catch {
    return result;
  }
}

function precisePreviewResponse(data: unknown): unknown {
  if (typeof data !== "string" || !data) return data;
  try {
    return parsePrecisionPreservingJSON(data, {
      allowSpecialKeys: true,
      preserveNumberLiterals: true,
    });
  } catch {
    return transformPrecisionSafeJSONResponse(data);
  }
}

const options = {
  skipErrorToast: true,
  transformRequest: transformNumberLiteralJSONRequest,
  transformResponse: preciseDefinitionResponse,
};

const saveOptions = { ...options, headers: { "Content-Type": "application/json" } };
const API_RESOURCE_UPSTREAM_TIMEOUT_MS = 150_000;
const upstreamOptions = { ...saveOptions, timeout: API_RESOURCE_UPSTREAM_TIMEOUT_MS };

export async function getApiResourceConnector(type: string, signal?: AbortSignal) {
  if (import.meta.env.VITE_USE_MOCK !== "false") {
    const { getMockApiResourceConnector } = await import("./api-resource-mock");
    return getMockApiResourceConnector(type, signal);
  }
  const response = await http.get<{ category: string; available: boolean; enabled: boolean }>(
    `/vega-backend/v1/connector-types/${encodeURIComponent(type)}`,
    { signal, skipErrorToast: true },
  );
  return response.data;
}

export async function getApiResource(id: string, signal?: AbortSignal): Promise<ApiResource> {
  if (import.meta.env.VITE_USE_MOCK !== "false") {
    const { getMockApiResource } = await import("./api-resource-mock");
    return getMockApiResource(id, signal);
  }
  const response = await http.get<{ entries: ApiResource[] }>(
    `/vega-backend/v1/resources/${encodeURIComponent(id)}`,
    { ...options, signal },
  );
  const resource = response.data.entries?.[0];
  if (!resource || resource.category !== "api" || resource.api_effect_type !== "read")
    throw new Error("dataCatalog.apiResource.errors.resource");
  return resource;
}

function apiResourceEditableMetadata(input: ApiResourceInput) {
  return {
    name: input.name,
    description: input.description,
    tags: input.tags,
  };
}

function apiResourceDraftMetadata(input: ApiResourceInput) {
  return {
    catalog_id: input.catalog_id,
    ...apiResourceEditableMetadata(input),
    category: "api",
    api_effect_type: "read",
    enabled: input.enabled,
  };
}

function apiValidationPayload(
  validation?: ApiResourceValidation,
  renamed?: ReadonlyMap<string, string>,
): ApiResourceValidation {
  return {
    ...(validation && Object.hasOwn(validation, "filter_condition")
      ? {
          filter_condition: renamed
            ? apiResourceFilterForSchema(validation.filter_condition, renamed)
            : validation.filter_condition,
        }
      : {}),
    ...(validation && Object.hasOwn(validation, "paging") ? { paging: validation.paging } : {}),
  };
}

function prepareApiResourceSave(
  input: ApiResourceInput,
  previous?: ApiResource,
  validation?: ApiResourceValidation,
) {
  const changes = apiResourceChanges(input, previous);
  const schema = changes.schema
    ? apiResourceSchemaForSave(input.schema_definition, previous)
    : undefined;
  const renamed = apiResourceFieldNameChanges(input.schema_definition, schema);
  const validationInput = apiValidationPayload(validation, renamed);
  // Omit unchanged sections so the server can reuse the stored definition and credentials.
  const payload = {
    ...(previous
      ? {
          id: previous.id,
          ...apiResourceEditableMetadata(input),
          expected_update_time: previous.update_time,
        }
      : apiResourceDraftMetadata(input)),
    ...(changes.definition
      ? { api_definition: apiResourceDefinitionForSchema(input.api_definition, renamed) }
      : {}),
    ...(schema ? { schema_definition: schema } : {}),
    ...(changes.requiresValidation && Object.keys(validationInput).length
      ? { api_validation: validationInput }
      : {}),
  };
  return { payload, requiresValidation: changes.requiresValidation };
}

export function apiResourcePayload(
  input: ApiResourceInput,
  previous?: ApiResource,
  validation?: ApiResourceValidation,
) {
  return prepareApiResourceSave(input, previous, validation).payload;
}

export async function previewApiResource(
  input: ApiResourceInput,
  previous?: ApiResource,
  validation?: ApiResourceValidation,
  signal?: AbortSignal,
): Promise<ApiResourcePreview> {
  const changes = apiResourceChanges(input, previous);
  const definition = changes.definition ? { ...input.api_definition } : undefined;
  if (definition && !previous) {
    // The create form's initial response and rule are placeholders for direct saves.
    for (const key of ["response", "success_rule"] as const) {
      if (isInitialApiResourceDefinitionPart(input, key)) delete definition[key];
    }
  }
  const schema =
    input.schema_definition.length || (previous && changes.schema)
      ? apiResourceSchemaForSave(input.schema_definition, previous)
      : undefined;
  const renamed = apiResourceFieldNameChanges(input.schema_definition, schema);
  const submittedDefinition = definition
    ? apiResourceDefinitionForSchema(definition, renamed)
    : undefined;
  const validationInput = apiValidationPayload(validation, renamed);
  if (import.meta.env.VITE_USE_MOCK !== "false") {
    const { previewMockApiResource } = await import("./api-resource-mock");
    signal?.throwIfAborted();
    return previewMockApiResource(
      schema ? { ...input, schema_definition: schema } : input,
      submittedDefinition,
      previous?.id,
      validationInput,
    );
  }
  const response = await http.post<ApiResourcePreview>(
    "/vega-backend/v1/resources/preview",
    {
      ...apiResourceDraftMetadata(input),
      ...(previous ? { id: previous.id } : {}),
      ...(submittedDefinition ? { api_definition: submittedDefinition } : {}),
      ...(schema ? { schema_definition: schema } : {}),
      ...(Object.keys(validationInput).length ? { api_validation: validationInput } : {}),
    },
    {
      ...upstreamOptions,
      transformResponse: precisePreviewResponse,
      signal,
    },
  );
  return response.data;
}

/** Creating/changing a definition invokes backend candidate validation before persistence. */
export async function saveApiResource(
  input: ApiResourceInput,
  previous?: ApiResource,
  validation?: ApiResourceValidation,
): Promise<string> {
  if (import.meta.env.VITE_USE_MOCK !== "false") {
    const { saveMockApiResource } = await import("./api-resource-mock");
    return saveMockApiResource(input, previous, validation);
  }
  const { payload, requiresValidation } = prepareApiResourceSave(input, previous, validation);
  if (previous) {
    await http.put(
      `/vega-backend/v1/resources/${encodeURIComponent(previous.id)}`,
      payload,
      requiresValidation ? upstreamOptions : saveOptions,
    );
    return previous.id;
  }
  const response = await http.post<{ id: string }>(
    "/vega-backend/v1/resources",
    payload,
    upstreamOptions,
  );
  return response.data.id;
}

/** Only saved resources can be tested; never call the business target in the browser. */
export async function queryApiResource(
  id: string,
  query: ApiResourceQuery,
  signal?: AbortSignal,
): Promise<ApiResourceResult> {
  if (import.meta.env.VITE_USE_MOCK !== "false") {
    const { queryMockApiResource } = await import("./api-resource-mock");
    return queryMockApiResource(id, query, signal);
  }
  const response = await http.post<ApiResourceResult>(
    `/vega-backend/v1/resources/${encodeURIComponent(id)}/data`,
    {
      ...(query.ignore_local_index ? { ignore_local_index: true } : {}),
      ...(Object.hasOwn(query, "filter_condition")
        ? { filter_condition: query.filter_condition }
        : {}),
      ...(Object.hasOwn(query, "paging") ? { paging: query.paging } : {}),
      ...(Object.hasOwn(query, "need_total") ? { need_total: query.need_total } : {}),
    },
    {
      ...options,
      transformResponse: preciseResultResponse,
      headers: { "Content-Type": "application/json", "X-HTTP-Method-Override": "GET" },
      signal,
    },
  );
  return response.data;
}
