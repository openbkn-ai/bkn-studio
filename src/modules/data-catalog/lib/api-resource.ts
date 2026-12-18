/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { transformNumberLiteralJSONRequest } from "@/framework/request/precision-safe-json";
import { validateApiLoginDefinition } from "@/shared/api-definition";
import { isDefinitionObject, objectValue } from "@/shared/api-definition/model";
import BigNumber from "bignumber.js";
import type { CatalogResource } from "../types/data-catalog";
import { formatDateTimeYmdHms } from "@/framework/i18n/format";
import type {
  ApiResource,
  ApiResourceField,
  ApiResourceInput,
  ApiResourcePreview,
} from "../types/api-resource";
import { isReservedResourceFieldName } from "./resource-field-names";

export function createApiResourceInput(catalogId: string): ApiResourceInput {
  return {
    catalog_id: catalogId,
    name: "",
    description: "",
    tags: [],
    enabled: true,
    schema_definition: [],
    api_definition: {
      request: { method: "GET", path: "", headers: {} },
      response: {
        content_type: "application/json",
        statuses: {
          "200": {
            description: "Response",
            schema: { type: "array", items: { type: "object", properties: {} } },
            result_rows: "",
          },
        },
      },
      success_rule: { http_status: [200] },
    },
  };
}

export function isInitialApiResourceDefinitionPart(
  input: ApiResourceInput,
  key: "response" | "success_rule",
) {
  const defaults = createApiResourceInput(input.catalog_id).api_definition;
  return (
    transformNumberLiteralJSONRequest(input.api_definition[key]) ===
    transformNumberLiteralJSONRequest(defaults[key])
  );
}

function outputMapping(fields: ApiResourceInput["schema_definition"]) {
  return fields.map(({ name, original_name, type, attributes, filterable }) => ({
    name,
    original_name,
    type,
    attributes,
    filterable,
  }));
}

export function apiResourceChanges(input: ApiResourceInput, saved?: ApiResource) {
  if (!saved) return { definition: true, schema: true, requiresValidation: true };

  const definition =
    transformNumberLiteralJSONRequest(input.api_definition) !==
    transformNumberLiteralJSONRequest(saved.api_definition);
  const schema =
    transformNumberLiteralJSONRequest(input.schema_definition) !==
    transformNumberLiteralJSONRequest(saved.schema_definition);
  // Saving a schema that still uses a reserved name triggers a backend rename and validation.
  const requiresValidation =
    definition ||
    (schema &&
      (input.schema_definition.some(
        ({ name, original_name }) => name === original_name && isReservedResourceFieldName(name),
      ) ||
        transformNumberLiteralJSONRequest(outputMapping(input.schema_definition)) !==
          transformNumberLiteralJSONRequest(outputMapping(saved.schema_definition))));
  return { definition, schema, requiresValidation };
}

function isGeneratedApiFieldName(name: string, reservedName: string): boolean {
  if (!isReservedResourceFieldName(reservedName)) return false;
  const base = `field${reservedName}`;
  return (
    name === base ||
    (name.startsWith(base) && /^_(?:[2-9]|[1-9][0-9]+)$/.test(name.slice(base.length)))
  );
}

export function apiResourceSavedFieldNames(fields: readonly ApiResourceField[] = []) {
  const names = new Map<string, string>();
  for (const { name, original_name } of fields) {
    if (name === original_name || isGeneratedApiFieldName(name, original_name)) {
      names.set(original_name, name);
    }
  }
  return names;
}

function isApiFieldFeatureSupported(type: string, feature: unknown): boolean {
  const { feature_type: featureType } = objectValue(feature);
  switch (type) {
    case "string":
    case "text":
      return featureType === "keyword" || featureType === "fulltext" || featureType === "vector";
    case "large_integer":
      return featureType === "keyword";
    default:
      return false;
  }
}

export function apiResourceSchemaForSave(
  schema: ApiResourceInput["schema_definition"],
  saved?: ApiResource,
) {
  const savedNames = apiResourceSavedFieldNames(saved?.schema_definition);
  // The final submitted schema determines which aliases are available on the server.
  return schema.map((field) => {
    const publishedName = savedNames.get(field.original_name) ?? field.original_name;
    const submitted = isGeneratedApiFieldName(field.name, publishedName)
      ? { ...field, name: publishedName }
      : field;
    const features =
      submitted.features ??
      saved?.schema_definition.find(
        (item) => item.name === submitted.name && item.original_name === submitted.original_name,
      )?.features;
    if (!Array.isArray(features)) return submitted;
    return {
      ...submitted,
      features: features.filter((feature: unknown) =>
        isApiFieldFeatureSupported(submitted.type, feature),
      ),
    };
  });
}

export function apiResourceFieldNameChanges(
  draftSchema: ApiResourceField[],
  submittedSchema = draftSchema,
): Map<string, string> {
  const renamed = new Map<string, string>();
  if (draftSchema === submittedSchema) return renamed;
  const submittedNames = new Map(submittedSchema.map((field) => [field.original_name, field.name]));
  for (const { name, original_name } of draftSchema) {
    const submittedName = submittedNames.get(original_name);
    if (submittedName && name !== submittedName) renamed.set(name, submittedName);
  }
  return renamed;
}

/** Keep temporary filter references aligned with the field names used to validate a schema. */
export function apiResourceFilterForSchema(
  condition: Record<string, unknown> | undefined,
  renamed: ReadonlyMap<string, string>,
): Record<string, unknown> | undefined {
  if (!condition || !renamed.size) return condition;

  function remap(node: Record<string, unknown>): Record<string, unknown> {
    const { field, value, value_from: valueFrom, sub_conditions: children } = node;
    const renamedField = typeof field === "string" ? renamed.get(field) : undefined;
    const renamedValue =
      valueFrom === "field" && typeof value === "string" ? renamed.get(value) : undefined;
    return {
      ...node,
      ...(renamedField ? { field: renamedField } : {}),
      ...(renamedValue ? { value: renamedValue } : {}),
      ...(Array.isArray(children)
        ? {
            sub_conditions: children.map((child: unknown) =>
              isDefinitionObject(child) ? remap(child) : child,
            ),
          }
        : {}),
    };
  }
  return remap(condition);
}

function directFilterReference(expression: string): string | undefined {
  const match =
    /^(?:__filter_values|\[("(?:[^"\\]|\\.)*")\])(?:\.([a-zA-Z0-9_]+)|\[("(?:[^"\\]|\\.)*")\])$/.exec(
      expression.trim(),
    );
  if (!match) return undefined;
  const [, quotedRoot, bareName, quotedName] = match;
  try {
    const root: unknown = quotedRoot === undefined ? "__filter_values" : JSON.parse(quotedRoot);
    const name: unknown = bareName ?? JSON.parse(quotedName);
    if (root === "__filter_values" && typeof name === "string") return name;
  } catch {
    // The server validates malformed expressions.
  }
  return undefined;
}

/** Match the request values that the connector evaluates, leaving definition metadata intact. */
export function apiResourceDefinitionForSchema(
  definition: ApiResourceInput["api_definition"],
  renamed: ReadonlyMap<string, string>,
): ApiResourceInput["api_definition"] {
  if (!renamed.size || !isDefinitionObject(definition.request)) return definition;

  function remapTemplate(value: unknown): unknown {
    if (typeof value !== "string") return value;
    return value.replace(/\{\{([\s\S]*?)\}\}/g, (template: string, expression: string) => {
      const name = directFilterReference(expression);
      const replacement = name && renamed.get(name);
      return replacement ? `{{ __filter_values.${replacement} }}` : template;
    });
  }

  function remapValue(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(remapValue);
    return isDefinitionObject(value) ? remapConstruction(value) : remapTemplate(value);
  }

  function remapConstruction(node: Record<string, unknown>): Record<string, unknown> {
    if (Object.hasOwn(node, "value")) {
      const options = node.serialize_options;
      if (
        node.serialize === "sql" &&
        isDefinitionObject(options) &&
        isDefinitionObject(options.fields)
      ) {
        const fields = new Map(Object.entries(options.fields));
        for (const [name, newName] of renamed) {
          if (fields.has(name) && !fields.has(newName)) {
            fields.set(newName, fields.get(name));
            fields.delete(name);
          }
        }
        return {
          ...node,
          value: remapValue(node.value),
          serialize_options: { ...options, fields: Object.fromEntries(fields) },
        };
      }
      return { ...node, value: remapValue(node.value) };
    }
    if (node.type !== "object" || !isDefinitionObject(node.properties)) return node;
    const properties = Object.entries(node.properties).map(([key, child]) => [
      key,
      isDefinitionObject(child) ? remapConstruction(child) : child,
    ]);
    return { ...node, properties: Object.fromEntries(properties) };
  }

  const request = definition.request;
  return {
    ...definition,
    request: {
      ...request,
      ...(Object.hasOwn(request, "path") ? { path: remapTemplate(request.path) } : {}),
      ...(isDefinitionObject(request.headers)
        ? {
            headers: Object.fromEntries(
              Object.entries(request.headers).map(([key, value]) => [key, remapTemplate(value)]),
            ),
          }
        : {}),
      ...(Array.isArray(request.parameters)
        ? {
            parameters: request.parameters.map((parameter: unknown) =>
              isDefinitionObject(parameter)
                ? {
                    ...parameter,
                    ...(Object.hasOwn(parameter, "value")
                      ? { value: remapValue(parameter.value) }
                      : {}),
                    ...(Object.hasOwn(parameter, "default_value")
                      ? { default_value: remapValue(parameter.default_value) }
                      : {}),
                  }
                : parameter,
            ),
          }
        : {}),
      ...(isDefinitionObject(request.body) ? { body: remapConstruction(request.body) } : {}),
    },
  };
}

export function apiResourcePagingRule(
  definition: ApiResourceInput["api_definition"],
): (Record<string, unknown> & { mode: "offset" | "page" }) | undefined {
  const rule = objectValue(definition.paging_rule);
  const { mode } = rule;
  return mode === "offset" || mode === "page" ? { ...rule, mode } : undefined;
}

export function apiResourceStatusResponse(responses: Record<string, unknown>, status: number) {
  const exact = String(status);
  const statusClass = `${Math.floor(status / 100)}XX`;
  if (Object.hasOwn(responses, exact)) return objectValue(responses[exact]);
  if (Object.hasOwn(responses, statusClass)) return objectValue(responses[statusClass]);
  return objectValue(responses.default);
}

export function applyApiResourcePreviewResponse(
  input: ApiResourceInput,
  preview: ApiResourcePreview,
  creating: boolean,
  selection?: { result_rows: string },
): ApiResourceInput {
  const definition = input.api_definition;
  const usesDefaultSuccessRule =
    creating && isInitialApiResourceDefinitionPart(input, "success_rule");
  const response =
    usesDefaultSuccessRule && isInitialApiResourceDefinitionPart(input, "response")
      ? {}
      : objectValue(definition.response);
  const statuses = objectValue(response.statuses);
  const status = preview.api_preview.status_code;
  const candidate = preview.api_definition?.response;
  const current = apiResourceStatusResponse(statuses, status);
  const suggested = candidate?.statuses[status];
  if (!selection && !suggested) return input;

  const { description, schema, result_rows } = suggested ?? {};
  const patch = selection ?? {
    ...(description !== undefined && !current.description ? { description } : {}),
    ...(schema === undefined ? {} : { schema }),
    ...(result_rows === undefined ? {} : { result_rows }),
  };
  return {
    ...input,
    api_definition: {
      ...definition,
      ...(!selection && usesDefaultSuccessRule && status !== 200
        ? { success_rule: { http_status: [status] } }
        : {}),
      response: {
        ...response,
        content_type: candidate?.content_type || response.content_type,
        statuses: { ...statuses, [status]: { ...current, ...patch } },
      },
    },
  };
}

export function applyApiResourcePreviewFields(
  input: ApiResourceInput,
  fields: ApiResourcePreview["schema_definition"],
  saved?: ApiResource,
): ApiResourceInput {
  const savedNames = apiResourceSavedFieldNames(saved?.schema_definition);
  // Draft names may already be referenced by validation filters and request templates.
  const schema = [...input.schema_definition];
  const nameInUse = new Set(schema.map((field) => field.name));
  const originalNameInUse = new Set(schema.map((field) => field.original_name));
  for (const field of fields) {
    const publishedName = savedNames.get(field.original_name) ?? field.original_name;
    const name = isGeneratedApiFieldName(field.name, publishedName) ? field.name : publishedName;
    if (nameInUse.has(name) || originalNameInUse.has(field.original_name)) continue;
    nameInUse.add(name);
    originalNameInUse.add(field.original_name);
    schema.push({ ...field, name, display_name: field.display_name || name });
  }
  return { ...input, schema_definition: schema };
}

export function apiResourceSupportsTotal(definition: ApiResourceInput["api_definition"]): boolean {
  if (!apiResourcePagingRule(definition)) return false;

  const successStatuses = objectValue(definition.success_rule).http_status;
  if (!Array.isArray(successStatuses) || successStatuses.length === 0) return false;

  const responses = objectValue(objectValue(definition.response).statuses);
  return successStatuses.every((status: unknown) => {
    if (typeof status !== "number" || !Number.isInteger(status) || status < 100 || status > 599)
      return false;

    // Match the server's exact, class, and default precedence, including explicitly empty entries.
    const { schema, result_total: totalPath } = apiResourceStatusResponse(responses, status);
    return (schema === true || isDefinitionObject(schema)) && typeof totalPath === "string";
  });
}

export function validateApiResourceInput(
  input: ApiResourceInput,
  changes: Pick<ReturnType<typeof apiResourceChanges>, "definition" | "schema"> = {
    definition: true,
    schema: true,
  },
  saved?: ApiResource,
): string | undefined {
  if (!input.name.trim()) return "dataCatalog.apiResource.errors.metadata";
  if (changes.schema) {
    const error = validateApiResourceSchema(input.schema_definition, saved);
    if (error) return error;
  }
  if (!changes.definition) return;
  for (const [name, variable] of Object.entries(objectValue(input.api_definition.variables))) {
    if (
      !/^[A-Za-z][A-Za-z0-9_]*$/.test(name) ||
      !isDefinitionObject(variable) ||
      variable.value == null ||
      (variable.sensitive != null && typeof variable.sensitive !== "boolean") ||
      (variable.sensitive === true && typeof variable.value !== "string")
    )
      return "dataCatalog.apiResource.errors.variables";
  }
  return validateApiLoginDefinition(input.api_definition);
}

function validateApiResourceSchema(
  fields: ApiResourceInput["schema_definition"],
  saved?: ApiResource,
) {
  const submittedFields = apiResourceSchemaForSave(fields, saved);
  const savedNames = apiResourceSavedFieldNames(saved?.schema_definition);
  if (
    !fields.length ||
    new Set(submittedFields.map((f) => f.name)).size !== fields.length ||
    new Set(fields.map((f) => f.original_name)).size !== fields.length ||
    fields.some(
      (f) => !f.name.trim() || !f.display_name?.trim() || !f.original_name.trim() || !f.type,
    )
  )
    return "dataCatalog.apiResource.errors.mapping";
  const savedSources = new Map([...savedNames].map(([source, name]) => [name, source]));
  if (
    submittedFields.some(
      ({ name, original_name }) =>
        name !== (savedNames.get(original_name) ?? original_name) ||
        (savedSources.has(name) && savedSources.get(name) !== original_name),
    )
  )
    return "dataCatalog.apiResource.errors.fieldName";
  for (const field of fields) {
    if (field.type !== "decimal") continue;
    const precision = field.attributes?.precision;
    const scale = field.attributes?.scale;
    const p = new BigNumber(String(precision));
    const s = new BigNumber(String(scale));
    if (
      (typeof precision !== "number" && !BigNumber.isBigNumber(precision)) ||
      (typeof scale !== "number" && !BigNumber.isBigNumber(scale)) ||
      !p.isInteger() ||
      !s.isInteger() ||
      !p.isPositive() ||
      p.isZero() ||
      p.isGreaterThan("9223372036854775807") ||
      s.isLessThan("-9223372036854775808") ||
      s.isGreaterThan("9223372036854775807")
    )
      return "dataCatalog.apiResource.errors.decimal";
  }
}

/** Adapt API detail fields for the common Resource detail and preview components. */
export function apiResourceView(resource: ApiResource): CatalogResource {
  return {
    id: resource.id,
    catalogId: resource.catalog_id,
    name: resource.name,
    category: "api",
    sourceIdentifier: resource.source_identifier,
    description: resource.description,
    tags: [...resource.tags],
    status: resource.status as CatalogResource["status"],
    enabled: resource.enabled,
    operations: [...resource.operations],
    localIndexStatus: "unavailable",
    schema: resource.schema_definition.map((field) => ({
      name: field.name,
      originalName: field.original_name,
      displayName: field.display_name ?? field.name,
      description: field.description ?? "",
      originalType: typeof field.original_type === "string" ? field.original_type : undefined,
      originalDescription:
        typeof field.original_description === "string" ? field.original_description : undefined,
      type: field.type,
      attributes: field.attributes,
      filterable: field.filterable,
      raw: field,
    })),
    columnCount: resource.schema_definition.length,
    rowCount: null,
    creatorName: resource.creator?.name ?? resource.creator?.id,
    updaterName: resource.updater?.name ?? resource.updater?.id,
    createTime: resource.create_time ? formatDateTimeYmdHms(resource.create_time) : undefined,
    expectedUpdateTime: resource.update_time,
    updateTime: formatDateTimeYmdHms(resource.update_time),
  };
}
