/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { atLeast, parseEdition } from "@/framework/entitlement/edition";
import {
  throwMockRequestError,
  validateMockExpectedUpdateTime,
} from "@/framework/request/mock-error";
import {
  parsePrecisionPreservingJSON,
  transformNumberLiteralJSONRequest,
} from "@/framework/request/precision-safe-json";
import { filterMockOperations } from "@/framework/runtime/mock-user";
import { objectValue } from "@/shared/api-definition/model";
import { findMockCatalog } from "@/shared/catalog/catalog-mock";
import { hasCatalogOperation } from "@/shared/catalog/catalog-operations";
import {
  apiResourceChanges,
  apiResourceDefinitionForSchema,
  apiResourceFieldNameChanges,
  apiResourceFilterForSchema,
  apiResourceSchemaForSave,
  apiResourcePagingRule,
  apiResourceStatusResponse,
  apiResourceSupportsTotal,
  validateApiResourceInput,
} from "../lib/api-resource";
import type {
  ApiResource,
  ApiResourceInput,
  ApiResourcePreview,
  ApiResourceQuery,
  ApiResourceResult,
  ApiResourceValidation,
} from "../types/api-resource";
import { hasCatalogResourceOperation } from "../utils/resource-operations";
import { isLocalIndexReadable } from "../lib/index-state";
import {
  assertMockFilterSupported,
  mapIndexConfigToBackend,
  mapResource,
  mapSchemaFieldUpdateToBackend,
  mockFilterMatches,
} from "./resource.service";
import { mockApiOrderRows, mockApiResourceFixtures } from "./api-resource-mock-data";
import {
  emitMockChange,
  mockApiDefinitions,
  mockApiIndexes,
  mockResources,
  mockSlug,
} from "./mock-db";

/** Use the wire transform to preserve BigNumber literals when copying editable definitions. */
function copyDefinition<T>(value: T): T {
  return parsePrecisionPreservingJSON(transformNumberLiteralJSONRequest(value), {
    allowSpecialKeys: true,
    preserveNumberLiterals: true,
  }) as T;
}
function privateResource(id: string): ApiResource {
  const summary = mockResources.find(
    (resource) => resource.id === id && resource.category === "api",
  );
  const definition = mockApiDefinitions.get(id);
  if (!summary || !definition)
    throwMockRequestError(404, "VegaBackend.Resource.NotFound", "API Resource not found.");
  return {
    ...definition,
    id,
    category: "api",
    api_effect_type: "read",
    catalog_id: summary.catalogId,
    name: summary.name,
    description: summary.description,
    source_identifier: summary.sourceIdentifier,
    enabled: summary.enabled === true,
    status: summary.status ?? "active",
    local_status: summary.localIndexStatus,
    index_name: summary.localIndexName,
    index_config: mapIndexConfigToBackend(summary.indexConfig),
    ...(summary.indexConfig
      ? {
          schema_definition: definition.schema_definition.map((field) => {
            const configured = summary.schema.find(({ name }) => name === field.name);
            return configured
              ? { ...field, features: mapSchemaFieldUpdateToBackend(configured, "api").features }
              : field;
          }),
        }
      : {}),
    tags: summary.tags ?? [],
    operations: filterMockOperations(summary.operations ?? []),
    update_time: summary.expectedUpdateTime,
  };
}
function catalogFor(resource: Pick<ApiResourceInput, "catalog_id">) {
  const catalog = findMockCatalog(resource.catalog_id);
  if (!catalog || catalog.category !== "api" || catalog.builtin || catalog.connectorType !== "http")
    throwMockRequestError(
      400,
      "VegaBackend.Resource.InvalidParameter",
      "A compatible API Catalog is required.",
    );
  if (!atLeast(parseEdition(import.meta.env.VITE_MOCK_EDITION), "professional"))
    throwMockRequestError(403, "VegaBackend.Resource.Forbidden", "API capability is unavailable.");
  return catalog;
}
function requireQueryable(resource: ApiResource) {
  const catalog = catalogFor(resource);
  if (
    !catalog.enabled ||
    catalog.status !== "enabled" ||
    !resource.enabled ||
    resource.status !== "active" ||
    !hasCatalogResourceOperation(resource, "query_data")
  )
    throwMockRequestError(
      403,
      "VegaBackend.Resource.QueryUnavailable",
      "Resource or Catalog is disabled or lacks query permission.",
    );
}

export function getMockApiResourceConnector(type: string, signal?: AbortSignal) {
  signal?.throwIfAborted();
  if (type !== "http")
    throwMockRequestError(404, "VegaBackend.ConnectorType.NotFound", "API connector not found.");
  return {
    category: "api",
    enabled: true,
    available: atLeast(parseEdition(import.meta.env.VITE_MOCK_EDITION), "professional"),
  };
}
export function getMockApiResource(id: string, signal?: AbortSignal): ApiResource {
  signal?.throwIfAborted();
  const resource = privateResource(id);
  if (!hasCatalogResourceOperation(resource, "view_detail"))
    throwMockRequestError(
      403,
      "VegaBackend.Resource.Forbidden",
      "Resource detail permission is required.",
    );
  const result = copyDefinition(resource);
  const variables = objectValue(result.api_definition.variables);
  if (Object.hasOwn(result.api_definition, "variables"))
    result.api_definition.variables = Object.fromEntries(
      Object.entries(variables).map(([name, entry]) => {
        const variable = objectValue(entry);
        return [
          name,
          variable.sensitive === true
            ? Object.fromEntries(Object.entries(variable).filter(([key]) => key !== "value"))
            : variable,
        ];
      }),
    );
  return result;
}

export function saveMockApiResource(
  input: ApiResourceInput,
  previous?: ApiResource,
  validation?: ApiResourceValidation,
): string {
  const current = previous ? privateResource(previous.id) : undefined;
  const catalog = catalogFor(current ?? input);
  const allowed = current
    ? hasCatalogResourceOperation(current, "modify")
    : hasCatalogOperation(
        { operations: filterMockOperations(catalog.operations) },
        "resource_manage",
      );
  if (!allowed)
    throwMockRequestError(
      403,
      "VegaBackend.Resource.Forbidden",
      "API Resource management permission is required.",
    );
  if (previous && current) {
    validateMockExpectedUpdateTime(previous.update_time);
    if (previous.update_time !== current.update_time)
      throwMockRequestError(409, "VegaBackend.Resource.UpdateConflict", "Resource has changed.");
    if (input.catalog_id !== current.catalog_id)
      throwMockRequestError(
        400,
        "VegaBackend.Resource.InvalidParameter",
        "A Resource cannot change Catalog.",
      );
  }
  const changes = apiResourceChanges(input, previous);
  if (changes.requiresValidation && (!catalog.enabled || catalog.status !== "enabled"))
    throwMockRequestError(403, "VegaBackend.Resource.QueryUnavailable", "Catalog is disabled.");
  if (changes.requiresValidation && current && !hasCatalogResourceOperation(current, "query_data"))
    throwMockRequestError(
      403,
      "VegaBackend.Resource.QueryUnavailable",
      "Query permission is required to validate changes.",
    );
  const id = current?.id ?? `res-api-${mockSlug(10)}`;
  const candidate: ApiResource = {
    ...copyDefinition(input),
    ...(!changes.definition && current ? { api_definition: current.api_definition } : {}),
    ...(!changes.schema && current ? { schema_definition: current.schema_definition } : {}),
    id,
    source_identifier: current?.source_identifier ?? id,
    category: "api",
    api_effect_type: "read",
    operations: current?.operations ?? ["view_detail", "query_data", "modify", "delete"],
    status: current?.status ?? "active",
    index_config: current?.index_config,
    index_name: current?.index_name,
    local_status:
      changes.requiresValidation && isLocalIndexReadable(current?.local_status)
        ? "stale"
        : current?.local_status,
    update_time: Math.max(Date.now(), (current?.update_time ?? 0) + 1),
  };
  const invalid = validateApiResourceInput(candidate, changes, current);
  if (invalid) throwMockRequestError(400, "VegaBackend.Resource.DefinitionInvalid", invalid);
  if (changes.schema) {
    const fields = apiResourceSchemaForSave(candidate.schema_definition, current);
    const usedNames = new Set([
      ...fields.map((field) => field.name),
      ...(current?.schema_definition.map((field) => field.name) ?? []),
    ]);
    candidate.schema_definition = fields.map((field) => {
      if (field.name !== "_id" && field.name !== "_score") return field;
      const base = `field${field.name}`;
      let name = base;
      for (let suffix = 2; usedNames.has(name); suffix++) name = `${base}_${suffix}`;
      usedNames.add(name);
      return { ...field, name };
    });
  }
  const renamed = apiResourceFieldNameChanges(input.schema_definition, candidate.schema_definition);
  if (changes.definition) {
    candidate.api_definition = apiResourceDefinitionForSchema(candidate.api_definition, renamed);
  }
  if (changes.requiresValidation && (validation?.filter_condition || validation?.paging)) {
    executeMockApiRequest(candidate, {
      ...validation,
      filter_condition: apiResourceFilterForSchema(validation.filter_condition, renamed),
    });
  }
  if (
    mockResources.some(
      (resource) =>
        resource.id !== candidate.id &&
        resource.catalogId === candidate.catalog_id &&
        (resource.name === candidate.name ||
          resource.sourceIdentifier === candidate.source_identifier),
    )
  )
    throwMockRequestError(
      409,
      "VegaBackend.Resource.AlreadyExists",
      "Resource name or source identifier already exists in this Catalog.",
    );
  const summary = mapResource(candidate);
  const index = mockResources.findIndex((resource) => resource.id === candidate.id);
  if (index < 0) mockResources.unshift(summary);
  else mockResources[index] = summary;
  mockApiDefinitions.set(
    candidate.id,
    copyDefinition({
      api_definition: candidate.api_definition,
      schema_definition: candidate.schema_definition,
    }),
  );
  emitMockChange();
  return candidate.id;
}

function unsupportedMockFilter(): never {
  throwMockRequestError(
    400,
    "VegaBackend.Resource.UnsupportedFilter",
    "Mock order filters require string equality on distinct fields bound to the request.",
  );
}

type MockInvocation = Pick<ApiResourceInput, "api_definition" | "schema_definition">;

function mockOrderFilters(resource: MockInvocation, condition: Record<string, unknown>) {
  const request = objectValue(resource.api_definition.request);
  const parameters = Array.isArray(request.parameters) ? request.parameters.map(objectValue) : [];
  const rules = condition.operation === "and" ? condition.sub_conditions : [condition];
  if (!Array.isArray(rules) || rules.length === 0) unsupportedMockFilter();

  const values = new Map<string, string>();
  for (const raw of rules) {
    const rule = objectValue(raw);
    const field = resource.schema_definition.find(({ name }) => name === rule.field);
    if (
      !field?.filterable ||
      field.type !== "string" ||
      (rule.operation !== "==" && rule.operation !== "eq") ||
      (rule.value_from !== undefined && rule.value_from !== "const") ||
      typeof rule.value !== "string" ||
      values.has(field.original_name) ||
      !parameters.some(
        (parameter) =>
          parameter.name === field.original_name &&
          parameter.value === `{{ __filter_values.${field.name} }}`,
      )
    ) {
      unsupportedMockFilter();
    }
    values.set(field.original_name, rule.value);
  }
  return [...values];
}

function mockApiFixture(definition: ApiResourceInput["api_definition"]) {
  const path = objectValue(definition.request).path;
  return mockApiResourceFixtures.find(
    (resource) => objectValue(resource.api_definition.request).path === path,
  );
}

function declaresArrayAtPath(schema: unknown, path: string[]): boolean {
  const node = objectValue(schema);
  const [member, ...rest] = path;
  const declared =
    member === undefined
      ? node.type === "array"
      : declaresArrayAtPath(objectValue(node.properties)[member], rest);
  return (
    declared ||
    (Array.isArray(node.allOf) &&
      node.allOf.some((branch: unknown) => declaresArrayAtPath(branch, path)))
  );
}

export function validateMockApiFullBuild(id: string) {
  const { api_definition: definition } = privateResource(id);
  const fixture = mockApiFixture(definition);
  const response = apiResourceStatusResponse(
    objectValue(objectValue(definition.response).statuses),
    200,
  );
  const fixtureResponse = apiResourceStatusResponse(
    objectValue(objectValue(fixture?.api_definition.response).statuses),
    200,
  );
  const path = response.result_rows;
  if (typeof path === "string" && path === fixtureResponse.result_rows) {
    const members = path === "" ? [] : path.split(".");
    if (
      declaresArrayAtPath(response.schema, members) &&
      declaresArrayAtPath(fixtureResponse.schema, members)
    )
      return;
  }
  throwMockRequestError(
    400,
    "VegaBackend.Resource.InvalidParameter",
    "HTTP API full scan requires result_rows to identify an array in the response schema.",
  );
}

export function buildMockApiIndex(id: string, primaryKeyFields: string[]): ApiResourceResult {
  const index = executeMockApiRequest(privateResource(id), {}, true);
  const seen = new Set<string>();
  for (const row of index.entries) {
    const values = primaryKeyFields.map((field) => row[field]);
    if (values.some((value) => value == null)) {
      throw new Error("A full build row is missing a primary key value.");
    }
    const key = transformNumberLiteralJSONRequest(values);
    if (seen.has(key)) throw new Error("A full build returned duplicate primary key values.");
    seen.add(key);
  }
  return index;
}

/** Fixed demonstration data, never an HTTP/template interpreter or a live-call fallback. */
export function queryMockApiResource(
  id: string,
  query: ApiResourceQuery,
  signal?: AbortSignal,
): ApiResourceResult {
  signal?.throwIfAborted();
  const resource = privateResource(id);
  requireQueryable(resource);
  if (
    !query.ignore_local_index &&
    resource.index_name &&
    isLocalIndexReadable(resource.local_status)
  ) {
    assertMockFilterSupported(query.filter_condition);
    const indexed = mockApiIndexes.get(id);
    if (!indexed) {
      throwMockRequestError(
        409,
        "VegaBackend.Resource.NotQueryable",
        "The published mock index is unavailable.",
      );
    }
    const schema = mapResource(resource).schema;
    const rows = indexed.entries.filter((row) =>
      mockFilterMatches(query.filter_condition, row, schema, true),
    );
    const offset = query.paging?.offset ?? 0;
    const limit = query.paging?.limit ?? rows.length;
    return {
      ...indexed,
      entries: structuredClone(rows.slice(offset, offset + limit)),
      ...(query.need_total ? { total_count: rows.length } : {}),
    };
  }
  return executeMockApiRequest(resource, query);
}

export function previewMockApiResource(
  input: ApiResourceInput,
  definition: ApiResourceInput["api_definition"] | undefined,
  id: string | undefined,
  validation: ApiResourceValidation,
): ApiResourcePreview {
  const current = id ? privateResource(id) : undefined;
  const catalog = catalogFor(input);
  const allowed = current
    ? current.catalog_id === input.catalog_id &&
      hasCatalogResourceOperation(current, "modify") &&
      hasCatalogResourceOperation(current, "query_data")
    : hasCatalogOperation(
        { operations: filterMockOperations(catalog.operations) },
        "resource_manage",
      );
  if (!allowed || !catalog.enabled || catalog.status !== "enabled")
    throwMockRequestError(
      403,
      "VegaBackend.Resource.QueryUnavailable",
      "The demonstration resource cannot be previewed under this Catalog.",
    );
  const api_definition = definition ?? current?.api_definition ?? {};
  const fixture = mockApiFixture(api_definition);
  if (!fixture)
    throwMockRequestError(
      400,
      "VegaBackend.Resource.MockUnsupportedRequest",
      "Mock calls support only the demonstration orders and orders/detail paths.",
    );

  const status = (response: unknown) => objectValue(objectValue(response).statuses)["200"];
  const candidate = objectValue(status(fixture.api_definition.response));
  const resultRows = typeof candidate.result_rows === "string" ? candidate.result_rows : "";
  const configured = objectValue(status(api_definition.response)).result_rows;
  if (configured !== undefined && configured !== resultRows)
    throwMockRequestError(
      400,
      "VegaBackend.Resource.MappingInvalid",
      "The demonstration response does not contain the configured rows path.",
    );
  const schema = input.schema_definition.length
    ? input.schema_definition
    : fixture.schema_definition;
  const { entries } = executeMockApiRequest(
    { api_definition, schema_definition: schema },
    validation,
  );
  const inferred = entries.length > 0 || input.schema_definition.length > 0;
  return copyDefinition({
    schema_definition: inferred ? schema : [],
    entries: entries.slice(0, 20),
    api_definition: {
      response: {
        content_type: "application/json",
        statuses: {
          "200": {
            description: candidate.description,
            schema: candidate.schema,
            result_rows: resultRows,
          },
        },
      },
    },
    api_preview: {
      status_code: 200,
      content_type: "application/json",
      state: inferred ? "ready" : "provide_schema",
      result_rows_candidates: [resultRows],
    },
  });
}

function executeMockApiRequest(
  resource: MockInvocation,
  query: ApiResourceQuery,
  localIndex = false,
): ApiResourceResult {
  const request = objectValue(resource.api_definition.request);
  if (query.need_total && !apiResourceSupportsTotal(resource.api_definition))
    throwMockRequestError(
      400,
      "VegaBackend.Resource.InvalidPaging",
      "Totals require paging and a total path for every successful API response.",
    );
  const rule = localIndex ? undefined : apiResourcePagingRule(resource.api_definition);
  const offset = query.paging?.offset ?? 0;
  const requestedLimit = query.paging?.limit ?? 0;
  if (!rule && (offset !== 0 || requestedLimit !== 0)) {
    throwMockRequestError(
      400,
      "VegaBackend.Resource.InvalidPaging",
      "This API Resource does not support paging.",
    );
  }
  const variables = objectValue(resource.api_definition.variables);
  let rows: Record<string, unknown>[];
  if (request.path === "orders") {
    const status = objectValue(variables.order_status).value;
    rows = mockApiOrderRows.filter((row) => !status || row.status === status);
  } else if (request.path === "orders/detail") {
    const number = objectValue(variables.order_number).value;
    rows = mockApiOrderRows.filter((row) => row.order_no === number);
    if (!rows.length)
      throwMockRequestError(
        404,
        "VegaBackend.Resource.MockOrderNotFound",
        "The demonstration order was not found.",
      );
  } else {
    throwMockRequestError(
      400,
      "VegaBackend.Resource.MockUnsupportedRequest",
      "Mock calls support only the demonstration orders and orders/detail paths.",
    );
  }
  if (query.filter_condition) {
    const filters = mockOrderFilters(resource, query.filter_condition);
    rows = rows.filter((row) => filters.every(([name, value]) => row[name] === value));
  }
  const limit = requestedLimit === 0 ? (rule ? rule.default_limit : rows.length) : requestedLimit;
  if (
    (query.paging && query.paging.mode !== "single") ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    typeof limit !== "number" ||
    !Number.isSafeInteger(limit) ||
    limit < 0 ||
    (rule && limit === 0) ||
    (typeof rule?.max_limit === "number" && limit > rule.max_limit)
  )
    throwMockRequestError(
      400,
      "VegaBackend.Resource.InvalidPaging",
      "Mock paging requires nonnegative safe integers within the saved limit.",
    );
  if (rule?.mode === "page" && offset % limit !== 0)
    throwMockRequestError(
      400,
      "VegaBackend.Resource.InvalidPaging",
      "The offset must align with the page size.",
    );
  const page = rows.slice(offset, offset + limit);
  const entries = page.map((row) =>
    Object.fromEntries(
      resource.schema_definition.map((field) => {
        if (!Object.hasOwn(row, field.original_name))
          throwMockRequestError(
            400,
            "VegaBackend.Resource.MappingInvalid",
            "The demonstration response does not contain a mapped source field.",
          );
        return [field.name, structuredClone(row[field.original_name])];
      }),
    ),
  );
  return {
    entries,
    query_source: localIndex ? "local_index" : "source",
    is_approximate: false,
    ...(query.need_total ? { total_count: rows.length } : {}),
    paging: { next_cursor: null, expires_at_sec: null },
  };
}
