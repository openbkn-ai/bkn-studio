/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  parsePrecisionPreservingJSON,
  transformPrecisionSafeJSONRequest,
} from "@/framework/request/precision-safe-json";
import {
  applyApiResourcePreviewFields,
  createApiResourceInput,
  validateApiResourceInput,
} from "../lib/api-resource";
import type { ApiResource } from "../types/api-resource";

type RequestOptions = {
  transformRequest: (data: unknown) => string;
  transformResponse: (data: unknown) => unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  timeout?: number;
};
const { get, post, put } = vi.hoisted(() => ({
  get: vi.fn<(url: string, options: RequestOptions) => Promise<{ data: unknown }>>(),
  post: vi.fn<
    (url: string, data: unknown, options: RequestOptions) => Promise<{ data: unknown }>
  >(),
  put: vi.fn<(url: string, data: unknown, options: RequestOptions) => Promise<{ data: unknown }>>(),
}));
vi.mock("@/framework/request/http", () => ({ http: { get, post, put } }));
import {
  apiResourcePayload,
  getApiResource,
  previewApiResource,
  queryApiResource,
  saveApiResource,
} from "./api-resource.service";

function saved(): ApiResource {
  const input = createApiResourceInput("catalog");
  return {
    ...input,
    id: "resource",
    category: "api",
    api_effect_type: "read",
    name: "Orders",
    source_identifier: "orders",
    update_time: 100,
    status: "active",
    operations: ["query_data"],
    schema_definition: [
      {
        name: "amount",
        original_name: "amount",
        display_name: "Amount",
        type: "decimal",
        attributes: { precision: 30, scale: 0, extension: "keep" },
        condition_constraints: { operations: ["eq"] },
      },
    ],
  };
}

describe("API Resource service", () => {
  afterEach(() => vi.unstubAllEnvs());
  beforeEach(() => {
    vi.stubEnv("VITE_USE_MOCK", "false");
    vi.clearAllMocks();
    get.mockResolvedValue({ data: { entries: [saved()] } });
    post.mockResolvedValue({ data: { id: "new", entries: [] } });
    put.mockResolvedValue({ data: {} });
  });

  it("preserves exact literals, source mappings, scale=0 and unknown metadata across read/edit/write", async () => {
    await getApiResource("resource");
    const transform = get.mock.calls[0][1].transformResponse;
    const raw =
      '{"entries":[{"id":"resource","category":"api","api_effect_type":"read","update_time":1795000000000000,"api_definition":{"variables":{"amount":{"value":1234567890.123456789},"id":{"value":9007199254740993},"text":{"value":"9007199254740993"}}},"schema_definition":[{"name":"AMOUNT","original_name":"AMOUNT","type":"decimal","attributes":{"precision":30,"scale":0},"condition_constraints":{"operations":["eq"],"value":{"minimum":1234567890.123456789}}}]}]}';
    const resource = (transform(raw) as { entries: ApiResource[] }).entries[0];
    const payload = apiResourcePayload(
      {
        ...resource,
        api_definition: { ...resource.api_definition, request: { method: "POST", path: "orders" } },
        schema_definition: [{ ...resource.schema_definition[0], description: "Updated field" }],
      },
      resource,
    );
    const text = transformPrecisionSafeJSONRequest(payload);
    expect(text).toContain('"value":1234567890.123456789');
    expect(text).toContain('"value":9007199254740993');
    expect(text).toContain('"value":"9007199254740993"');
    expect(text).toContain('"minimum":1234567890.123456789');
    expect(text).toContain('"scale":0');
    expect(text).toContain('"original_name":"AMOUNT"');
    expect(payload).toMatchObject({ expected_update_time: 1795000000000000 });
    expect(payload).not.toHaveProperty("logical_type");
    expect(payload).not.toHaveProperty("logical_view_definition");
  });

  it("submits only the changed part of the saved resource with the exact definition", async () => {
    const previous = { ...saved(), id: "resource/part" };
    const draft = { ...previous, id: "stale-draft-id", name: "New name" };
    await saveApiResource(draft, previous);
    expect(put.mock.calls[0][0]).toBe("/vega-backend/v1/resources/resource%2Fpart");
    expect(put.mock.calls[0][1]).toEqual({
      id: previous.id,
      name: "New name",
      description: previous.description,
      tags: previous.tags,
      expected_update_time: previous.update_time,
    });
    expect(put.mock.calls[0][2].timeout).toBeUndefined();
    await saveApiResource(
      {
        ...previous,
        api_definition: {
          ...previous.api_definition,
          variables: { amount: { value: parsePrecisionPreservingJSON("1234567890.123456789") } },
        },
      },
      previous,
    );
    expect(put.mock.calls[1][1]).toEqual({
      id: previous.id,
      name: previous.name,
      description: previous.description,
      tags: previous.tags,
      expected_update_time: previous.update_time,
      api_definition: {
        ...previous.api_definition,
        variables: { amount: { value: parsePrecisionPreservingJSON("1234567890.123456789") } },
      },
    });
    expect(put.mock.calls[1][1]).not.toHaveProperty("schema_definition");
    expect(put.mock.calls[1][2].timeout).toBe(150_000);
    expect(put.mock.calls[1][2].transformRequest(put.mock.calls[1][1])).toContain(
      "1234567890.123456789",
    );
  });

  it("retains original Query, Body and variable number spellings when only a Header changes", async () => {
    const raw =
      '{"entries":[{"id":"resource","category":"api","api_effect_type":"read","update_time":100,"schema_definition":[],"api_definition":{"request":{"method":"POST","path":"orders","parameters":[{"name":"price","value":1.2300}],"body":{"type":"array","value":[-0,9.123456789012E+02]}},"variables":{"limit":{"value":1e3},"wide":{"value":9007199254740993.000},"label":{"value":"1e3"}}}}]}';
    get.mockImplementationOnce((_path, options) =>
      Promise.resolve({ data: options.transformResponse(raw) }),
    );
    const resource = await getApiResource("resource");
    await saveApiResource(
      {
        ...resource,
        api_definition: {
          ...resource.api_definition,
          request: {
            ...(resource.api_definition.request as Record<string, unknown>),
            headers: { "X-Demo": "updated" },
          },
        },
      },
      resource,
    );
    const [, payload, options] = put.mock.calls[0];
    expect(options.headers).toEqual({ "Content-Type": "application/json" });
    const wire = options.transformRequest(payload);
    expect(wire).toContain('"headers":{"X-Demo":"updated"}');
    expect(wire).toContain('"price","value":1.2300');
    expect(wire).toContain('"value":[-0,9.123456789012E+02]');
    expect(wire).toContain('"limit":{"value":1e3}');
    expect(wire).toContain('"wide":{"value":9007199254740993.000}');
    expect(wire).toContain('"label":{"value":"1e3"}');
  });

  it("sends a schema-only update without submitting the redacted API definition", async () => {
    const previous = saved();
    previous.api_definition.variables = { credential: { sensitive: true } };
    const schema = previous.schema_definition.map((field) => ({ ...field, display_name: "Label" }));
    await saveApiResource({ ...previous, schema_definition: schema }, previous);
    expect(put.mock.calls[0][1]).toMatchObject({ schema_definition: schema });
    expect(put.mock.calls[0][1]).not.toHaveProperty("api_definition");
  });

  it.each([
    { type: "decimal", supportedTypes: [], hasDraftFeatures: true },
    { type: "large_integer", supportedTypes: ["keyword"], hasDraftFeatures: true },
    { type: "large_integer", supportedTypes: ["keyword"], hasDraftFeatures: false },
    { type: "text", supportedTypes: ["keyword", "fulltext", "vector"], hasDraftFeatures: true },
  ])(
    "sends only supported features when changing an API field to $type (draft features: $hasDraftFeatures)",
    async ({ type, supportedTypes, hasDraftFeatures }) => {
      const original = saved();
      const features = [
        { name: "search_key", feature_type: "keyword", config: { ignore_above: 512 } },
        { name: "search_text", feature_type: "fulltext", config: { analyzer: "standard" } },
        { name: "semantic", feature_type: "vector", config: { embedding_model: "model-1" } },
      ];
      const field = { ...original.schema_definition[0], type: "string" };
      const previous = { ...original, schema_definition: [{ ...field, features }] };
      const draft = {
        ...previous,
        schema_definition: [{ ...field, type, ...(hasDraftFeatures ? { features } : {}) }],
      };
      const expected = [
        {
          ...field,
          type,
          features: features.filter(({ feature_type }) => supportedTypes.includes(feature_type)),
        },
      ];

      await previewApiResource(draft, previous);
      await saveApiResource(draft, previous);

      expect(post.mock.calls[0][1]).toMatchObject({ schema_definition: expected });
      expect(put.mock.calls[0][1]).toMatchObject({ schema_definition: expected });
      expect(previous.schema_definition[0].features).toHaveLength(3);
    },
  );

  it("creates through the existing Resource API and propagates a failed candidate without a second request", async () => {
    const paging = { mode: "single" as const, limit: 10 };
    await expect(saveApiResource(saved(), undefined, { paging })).resolves.toBe("new");
    expect(post.mock.calls[0][0]).toBe("/vega-backend/v1/resources");
    expect(post.mock.calls[0][1]).toMatchObject({
      category: "api",
      api_effect_type: "read",
      api_validation: { paging },
    });
    expect(post.mock.calls[0][1]).not.toHaveProperty("id");
    expect(post.mock.calls[0][1]).not.toHaveProperty("validation");
    expect(post.mock.calls[0][1]).not.toHaveProperty("source_identifier");
    expect(post.mock.calls[0][2].headers).toEqual({ "Content-Type": "application/json" });
    expect(post.mock.calls[0][2].timeout).toBe(150_000);
    post.mockRejectedValueOnce(new Error("validation failed"));
    await expect(saveApiResource(saved())).rejects.toThrow("validation failed");
    expect(post).toHaveBeenCalledTimes(2);
  });

  it("previews a new draft with exact numeric input and omits untouched response and success defaults", async () => {
    const input = createApiResourceInput("catalog");
    input.api_definition.request = {
      method: "POST",
      path: "orders",
      body: parsePrecisionPreservingJSON('{"amount":9007199254740993.25}'),
    };
    const signal = new AbortController().signal;
    post.mockImplementationOnce((_url, _body, options) =>
      Promise.resolve({
        data: options.transformResponse(
          '{"schema_definition":[],"entries":[{"id":9007199254740993}],"api_preview":{"status_code":201,"content_type":"application/json","state":"ready"}}',
        ),
      }),
    );

    const result = await previewApiResource(
      input,
      undefined,
      {
        paging: { mode: "single", offset: 0, limit: 10 },
        need_total: true,
      } as never,
      signal,
    );

    const [url, body, options] = post.mock.calls[0];
    expect(url).toBe("/vega-backend/v1/resources/preview");
    expect(body).toMatchObject({
      catalog_id: "catalog",
      category: "api",
      api_effect_type: "read",
      api_definition: { request: input.api_definition.request },
      api_validation: { paging: { mode: "single", offset: 0, limit: 10 } },
    });
    expect(body).not.toHaveProperty("api_definition.response");
    expect(body).not.toHaveProperty("api_definition.success_rule");
    expect(body).not.toHaveProperty("validation");
    expect(body).not.toHaveProperty("api_validation.need_total");
    expect(body).not.toHaveProperty("schema_definition");
    expect(body).not.toHaveProperty("expected_update_time");
    expect(options).toMatchObject({
      signal,
      timeout: 150_000,
      headers: { "Content-Type": "application/json" },
    });
    expect(options.transformRequest(body)).toContain('"amount":9007199254740993.25');
    expect(result.api_preview.status_code).toBe(201);
    expect(options.transformRequest(result.entries[0])).toBe('{"id":9007199254740993}');
    expect(put).not.toHaveBeenCalled();
  });

  it("reuses the stored definition for edit preview and sends an author's explicit row path", async () => {
    const previous = saved();
    previous.api_definition.variables = { credential: { sensitive: true } };
    await previewApiResource({ ...previous, name: "Renamed" }, previous);
    expect(post.mock.calls[0][1]).toMatchObject({
      id: previous.id,
      schema_definition: previous.schema_definition,
    });
    expect(post.mock.calls[0][1]).not.toHaveProperty("api_definition");
    expect(post.mock.calls[0][1]).not.toHaveProperty("api_validation");

    const response = { statuses: { "200": { result_rows: "" } } };
    await previewApiResource(
      { ...previous, api_definition: { ...previous.api_definition, response } },
      previous,
    );
    expect(post.mock.calls[1][1]).toMatchObject({
      id: previous.id,
      api_definition: { response, success_rule: { http_status: [200] } },
    });

    await previewApiResource({ ...previous, schema_definition: [] }, previous);
    expect(post.mock.calls[2][1]).toHaveProperty("schema_definition", []);
    expect(post.mock.calls[2][1]).not.toHaveProperty("api_definition");
  });

  it("uses ResourceData GET override, preserves explicit zero/conditions and never adds destination or credential inputs", async () => {
    const filter = {
      field: "amount",
      operation: "eq",
      value: parsePrecisionPreservingJSON("1234567890.123456789"),
    };
    const signal = new AbortController().signal;
    await queryApiResource(
      "id/part",
      {
        filter_condition: filter,
        paging: { mode: "single", offset: 0, limit: 0 },
        need_total: true,
        ignore_local_index: true,
        target: "forbidden",
        credentials: "forbidden",
      } as never,
      signal,
    );
    const [url, body, config] = post.mock.calls[0];
    expect(url).toBe("/vega-backend/v1/resources/id%2Fpart/data");
    expect(body).toEqual({
      filter_condition: filter,
      paging: { mode: "single", offset: 0, limit: 0 },
      need_total: true,
      ignore_local_index: true,
    });
    expect(config).toMatchObject({ signal, headers: { "X-HTTP-Method-Override": "GET" } });
    expect(config.transformRequest(body)).toContain("1234567890.123456789");
    const response = config.transformResponse(
      '{"entries":[{"id":9007199254740993,"amount":1234567890.123456789,"date":"2026-01-01T00:00:00.123456789Z"}]}',
    ) as { entries: Record<string, unknown>[] };
    expect(transformPrecisionSafeJSONRequest(response.entries[0])).toBe(
      '{"id":9007199254740993,"amount":1234567890.123456789,"date":"2026-01-01T00:00:00.123456789Z"}',
    );
    expect(response.entries[0].date).toBe("2026-01-01T00:00:00.123456789Z");
    expect(response).not.toHaveProperty("total_count");
    expect(response).not.toHaveProperty("paging");
  });

  it("keeps preview rows and total when an arbitrary JSON field exceeds the exact numeric range", async () => {
    await queryApiResource("resource", {});
    const { transformResponse } = post.mock.calls[0][2];
    expect(
      transformResponse(
        '{"entries":[{"id":"row-1","payload":{"number":1e-1000000000}}],"total_count":1}',
      ),
    ).toEqual({
      entries: [{ id: "row-1", payload: { number: "1e-1000000000" } }],
      total_count: 1,
    });
  });

  it("does not invent paging, totals or filters for a no-filter validation and preserves legal empty entries", async () => {
    post.mockResolvedValueOnce({
      data: { entries: [], query_source: "source", is_approximate: false },
    });
    expect(await queryApiResource("resource", {})).toEqual({
      entries: [],
      query_source: "source",
      is_approximate: false,
    });
    expect(post.mock.calls[0][1]).toEqual({});
  });

  it("propagates unsupported filters, permission, edition and concurrency errors without retry/fallback", async () => {
    for (const status of [400, 403, 409, 429]) {
      const error = { response: { status, data: { error_code: "Rejected" } } };
      post.mockRejectedValueOnce(error);
      await expect(
        queryApiResource("resource", { filter_condition: { operation: "unsupported" } }),
      ).rejects.toBe(error);
    }
    expect(post).toHaveBeenCalledTimes(4);
  });

  it.each(["name", "display_name"])(
    "requires a nonblank output field %s when saving the schema",
    (key) => {
      const input = saved();
      input.schema_definition[0] = { ...input.schema_definition[0], [key]: " " };
      expect(validateApiResourceInput(input, { definition: false, schema: true })).toBe(
        "dataCatalog.apiResource.errors.mapping",
      );
      expect(validateApiResourceInput(input, { definition: false, schema: false })).toBeUndefined();
    },
  );

  it("validates API source names and protects system names from rebinding", () => {
    const input = saved();
    const field = { ...input.schema_definition[0], type: "string" };
    const changes = { definition: false, schema: true };
    for (const name of ["raw.path", "long.".repeat(70), "_id", "_score"]) {
      expect(
        validateApiResourceInput(
          {
            ...input,
            schema_definition: [{ ...field, name, original_name: name }],
          },
          changes,
          input,
        ),
      ).toBeUndefined();
    }
    expect(validateApiResourceInput(input, changes, input)).toBeUndefined();
    const reserved = {
      ...input,
      schema_definition: [{ ...field, name: "field_score_3", original_name: "_score" }],
    };
    expect(validateApiResourceInput(reserved, changes, reserved)).toBeUndefined();
    expect(
      validateApiResourceInput(
        {
          ...reserved,
          schema_definition: [{ ...reserved.schema_definition[0], original_name: "field_score_3" }],
        },
        changes,
        reserved,
      ),
    ).toBe("dataCatalog.apiResource.errors.fieldName");
    expect(
      validateApiResourceInput(
        { ...input, schema_definition: [{ ...field, name: "renamed" }] },
        changes,
        input,
      ),
    ).toBe("dataCatalog.apiResource.errors.fieldName");
    expect(
      validateApiResourceInput(
        { ...input, schema_definition: [{ ...field, name: "renamed", original_name: "source" }] },
        changes,
      ),
    ).toBe("dataCatalog.apiResource.errors.fieldName");
  });

  it("uses the literal response key for preview and save validation despite an unsupported saved spelling", () => {
    const input = saved();
    const field = {
      ...input.schema_definition[0],
      name: "preview.total",
      original_name: "preview.total",
    };
    const invalid = {
      ...input,
      schema_definition: [{ ...field, name: "preview_total" }],
    };
    const preview = applyApiResourcePreviewFields(
      { ...input, schema_definition: [] },
      [field],
      invalid,
    );
    const changes = { definition: false, schema: true };
    expect(preview.schema_definition).toEqual([field]);
    expect(validateApiResourceInput(preview, changes, invalid)).toBeUndefined();
    expect(validateApiResourceInput(invalid, changes, invalid)).toBe(
      "dataCatalog.apiResource.errors.fieldName",
    );
  });

  it.each([false, true])(
    "keeps an existing draft name or applies a new observed name (draft field exists: %s)",
    async (existingDraftField) => {
      const input = saved();
      const reservedField = {
        name: "field_id_3",
        original_name: "_id",
        type: "string",
        display_name: "Observed identifier",
      };
      const rawField = { ...reservedField, name: "_id", display_name: "Custom identifier" };
      const draft = existingDraftField
        ? { ...input, schema_definition: [...input.schema_definition, rawField] }
        : input;
      const added = applyApiResourcePreviewFields(draft, [reservedField], input);
      const boundField = existingDraftField ? rawField : reservedField;
      expect(added.schema_definition).toEqual([input.schema_definition[0], boundField]);
      expect(
        validateApiResourceInput(added, { definition: false, schema: true }, input),
      ).toBeUndefined();

      const validation = {
        filter_condition: { operation: "eq", field: boundField.name, value: "test-id" },
      };
      const submittedSchema = [input.schema_definition[0], { ...boundField, name: "_id" }];
      const submittedValidation = {
        filter_condition: { ...validation.filter_condition, field: "_id" },
      };
      expect(apiResourcePayload(added, input, validation)).toMatchObject({
        schema_definition: submittedSchema,
        api_validation: submittedValidation,
      });
      await previewApiResource(added, input, validation);
      expect(post.mock.calls[0]?.[1]).toMatchObject({
        schema_definition: submittedSchema,
        api_validation: submittedValidation,
      });
    },
  );

  it("binds temporary filter references to the reserved source after removing a preview collision", async () => {
    const field = { name: "field_score", original_name: "field_score", type: "integer" };
    const projected = { ...field, name: "field_score_2", original_name: "_score" };
    const savedID = { ...field, name: "field_id_2", original_name: "_id" };
    const previous = { ...saved(), schema_definition: [savedID] };
    const previewed = applyApiResourcePreviewFields(previous, [field, projected], previous);
    const selected = {
      ...previewed,
      schema_definition: previewed.schema_definition.filter(({ name }) => name !== field.name),
    };
    const constant = { field: "field_score_2", operation: "==", value: "field_score_2" };
    const comparison = {
      field: savedID.name,
      operation: "<",
      value_from: "field",
      value: constant.field,
    };
    const literal = { field: "metrics.cpu", operation: "==", value: "field_score_2" };
    const filter_condition = {
      operation: "and",
      sub_conditions: [{ operation: "or", sub_conditions: [constant, comparison] }, literal],
    };
    const paging = { mode: "single" as const, offset: 0, limit: 3 };
    const expectedFilter = {
      ...filter_condition,
      sub_conditions: [
        {
          operation: "or",
          sub_conditions: [
            { ...constant, field: "_score" },
            { ...comparison, value: "_score" },
          ],
        },
        literal,
      ],
    };

    await previewApiResource(selected, previous, { filter_condition, paging });
    await saveApiResource(selected, previous, { filter_condition, paging });
    for (const payload of [post.mock.calls[0][1], put.mock.calls[0][1]]) {
      expect(payload).toMatchObject({
        schema_definition: [savedID, { ...projected, name: "_score" }],
        api_validation: { filter_condition: expectedFilter, paging },
      });
    }
    expect(selected.schema_definition[1].name).toBe("field_score_2");
    expect(constant.field).toBe("field_score_2");
    expect(comparison.value).toBe("field_score_2");
  });

  it("keeps request template bindings aligned with the temporary schema sent to preview and save", async () => {
    const field = { name: "field_score", original_name: "field_score", type: "integer" };
    const projected = { ...field, name: "field_score_2", original_name: "_score" };
    const previewed = applyApiResourcePreviewFields(createApiResourceInput("catalog"), [
      field,
      projected,
    ]);
    const binding = "{{ __filter_values.field_score_2 }}";
    const quotedBinding = String.raw`{{ ["__filter_values"]["field_score_\u0032"] }}`;
    const submittedBinding = "{{ __filter_values._score }}";
    const other = "{{ __variables.field_score_2 }}";
    const sql = {
      type: "string",
      value: "{{ __filter_condition }}",
      serialize: "sql",
      serialize_options: { fields: { field_score_2: "upstream_score" } },
    };
    const request = {
      method: "POST",
      path: `orders/${binding}`,
      headers: { "X-Score": `${quotedBinding} ${other}` },
      parameters: [
        {
          name: "field_score_2",
          value: '{{ __filter_values["field_score_2"] }}',
          default_value: binding,
        },
      ],
      body: {
        type: "object",
        properties: {
          scores: { type: "array", value: [binding, "field_score_2", other] },
          metadata: { type: "string", description: binding },
          sql,
        },
      },
    };
    const definition = {
      ...previewed.api_definition,
      request,
      variables: { label: { value: binding } },
      response: {
        content_type: "application/json",
        statuses: { "200": { description: binding, schema: true } },
      },
    };
    const selected = {
      ...previewed,
      api_definition: definition,
      schema_definition: previewed.schema_definition.filter(({ name }) => name !== field.name),
    };
    const reapplied = applyApiResourcePreviewFields(selected, [
      { ...projected, name: "field_score" },
    ]);
    const filter_condition = { field: projected.name, operation: "==", value: 42 };

    expect(reapplied.schema_definition).toEqual(selected.schema_definition);
    await previewApiResource(reapplied, undefined, { filter_condition });
    await saveApiResource(reapplied, undefined, { filter_condition });

    for (const [, payload] of post.mock.calls) {
      expect(payload).toMatchObject({
        schema_definition: [{ ...projected, name: "_score" }],
        api_validation: { filter_condition: { ...filter_condition, field: "_score" } },
        api_definition: {
          response: definition.response,
          variables: definition.variables,
          request: {
            ...request,
            path: `orders/${submittedBinding}`,
            headers: { "X-Score": `${submittedBinding} ${other}` },
            parameters: [
              { name: "field_score_2", value: submittedBinding, default_value: submittedBinding },
            ],
            body: {
              ...request.body,
              properties: {
                ...request.body.properties,
                scores: { type: "array", value: [submittedBinding, "field_score_2", other] },
                sql: { ...sql, serialize_options: { fields: { _score: "upstream_score" } } },
              },
            },
          },
        },
      });
    }
    expect(request.path).toBe(`orders/${binding}`);
    expect(request.body.properties.scores.value).toEqual([binding, "field_score_2", other]);
    expect(sql.serialize_options.fields).toEqual({ field_score_2: "upstream_score" });
    const conflictingFields = { field_score_2: "upstream_score", _score: "other_score" };
    const conflicting = apiResourcePayload({
      ...selected,
      api_definition: {
        ...definition,
        request: { ...request, body: { ...sql, serialize_options: { fields: conflictingFields } } },
      },
    });
    expect(conflicting).toHaveProperty(
      "api_definition.request.body.serialize_options.fields",
      conflictingFields,
    );
  });

  it("rejects another category/read effect and validates required decimal metadata without replacing scale zero", async () => {
    get.mockResolvedValueOnce({ data: { entries: [{ ...saved(), category: "table" }] } });
    await expect(getApiResource("resource")).rejects.toThrow(
      "dataCatalog.apiResource.errors.resource",
    );
    const input = saved();
    input.api_definition = { ...input.api_definition, request: { method: "POST", path: "orders" } };
    expect(validateApiResourceInput(input, undefined, input)).toBeUndefined();
    for (const [precision, scale] of [
      [2, -3],
      [3, 5],
    ]) {
      expect(
        validateApiResourceInput(
          {
            ...input,
            schema_definition: [
              { ...input.schema_definition[0], attributes: { precision, scale } },
            ],
          },
          undefined,
          input,
        ),
      ).toBeUndefined();
    }
    expect(
      validateApiResourceInput(
        {
          ...input,
          schema_definition: [{ ...input.schema_definition[0], attributes: { precision: 30 } }],
        },
        undefined,
        input,
      ),
    ).toBe("dataCatalog.apiResource.errors.decimal");
  });

  it("accepts non-null JSON variable values and requires a string for sensitive values", () => {
    const input = saved();
    const withVariable = (declaration: Record<string, unknown>) => ({
      ...input,
      api_definition: {
        ...input.api_definition,
        request: { method: "GET", path: "orders" },
        variables: { setting: declaration },
      },
    });
    const number = parsePrecisionPreservingJSON("9007199254740993.12345");
    for (const value of [
      "",
      0,
      false,
      number,
      { optional: null, nested: [number] },
      [null, false],
    ]) {
      expect(validateApiResourceInput(withVariable({ value }), undefined, input)).toBeUndefined();
    }
    expect(
      validateApiResourceInput(
        withVariable({ value: "example", sensitive: true }),
        undefined,
        input,
      ),
    ).toBeUndefined();
    expect(
      validateApiResourceInput(withVariable({ value: false, sensitive: null }), undefined, input),
    ).toBeUndefined();
    for (const invalid of [
      {},
      { value: null },
      { value: number, sensitive: true },
      { value: {}, sensitive: true },
      { sensitive: true },
    ]) {
      expect(validateApiResourceInput(withVariable(invalid), undefined, input)).toBe(
        "dataCatalog.apiResource.errors.variables",
      );
    }
  });
  it("sends precise validation input only with candidate changes and never in stored definitions", async () => {
    const previous = saved();
    const validation = {
      filter_condition: {
        field: "amount",
        operation: "eq",
        value: parsePrecisionPreservingJSON("1234567890123456.78"),
      },
      paging: { mode: "single" as const, offset: 0, limit: 10 },
    };
    const changed = {
      ...previous,
      api_definition: { ...previous.api_definition, request: { method: "GET", path: "changed" } },
    };
    await saveApiResource(changed, previous, {
      ...validation,
      target: "forbidden",
      credentials: "forbidden",
    } as never);
    const payload = put.mock.calls[0][1];
    expect(payload).toMatchObject({ api_validation: validation });
    expect(payload).not.toHaveProperty("validation");
    expect(payload).not.toHaveProperty("api_validation.target");
    expect(payload).not.toHaveProperty("api_validation.credentials");
    expect(put.mock.calls[0][2].transformRequest(put.mock.calls[0][1])).toContain(
      '"value":1234567890123456.78',
    );
    expect(payload).not.toHaveProperty("api_definition.api_validation");
    const metadata = apiResourcePayload({ ...previous, name: "Renamed" }, previous, validation);
    expect(metadata).not.toHaveProperty("api_validation");
  });

  it("adds timeout and validation for output mapping changes and uses defaults for field labels and descriptions", async () => {
    const previous = saved();
    const validation = { paging: { mode: "single" as const, limit: 10 } };
    const field = { ...previous.schema_definition[0], display_name: "Cost", description: "Total" };
    const labels = { ...previous, schema_definition: [field] };
    await saveApiResource(labels, previous, validation);
    expect(put.mock.calls[0][1]).toMatchObject({ schema_definition: [field] });
    expect(put.mock.calls[0][1]).not.toHaveProperty("api_validation");
    expect(put.mock.calls[0][2].timeout).toBeUndefined();

    const mapping = { ...labels, schema_definition: [{ ...field, original_name: "COST" }] };
    await saveApiResource(mapping, previous, validation);
    expect(put.mock.calls[1][1]).toMatchObject({
      schema_definition: mapping.schema_definition,
      api_validation: validation,
    });
    expect(put.mock.calls[1][2].timeout).toBe(150_000);
  });

  it.each([
    ["_id", true],
    ["_score", true],
    ["field_score", false],
  ])(
    "validates a field label change when the submitted %s requires a system rename",
    async (name, requiresValidation) => {
      const originalName = name === "field_score" ? "_score" : name;
      const field = { name, original_name: originalName, type: "integer", filterable: true };
      const previous = {
        ...saved(),
        schema_definition: [field],
        api_definition: {
          request: { method: "GET", path: `orders/{{ __filter_values.${name} }}` },
        },
      };
      const updatedField = { ...field, display_name: "Updated label" };
      const validation = { filter_condition: { field: name, operation: "==", value: 42 } };

      await saveApiResource({ ...previous, name: "Renamed resource" }, previous, validation);
      expect(put.mock.calls[0][1]).not.toHaveProperty("schema_definition");
      expect(put.mock.calls[0][1]).not.toHaveProperty("api_validation");
      expect(put.mock.calls[0][2].timeout).toBeUndefined();

      await saveApiResource(
        { ...previous, schema_definition: [updatedField] },
        previous,
        validation,
      );
      expect(put.mock.calls[1][1]).toMatchObject({ schema_definition: [updatedField] });
      expect(put.mock.calls[1][1]).not.toHaveProperty("api_definition");
      if (requiresValidation) {
        expect(put.mock.calls[1][1]).toHaveProperty("api_validation", validation);
        expect(put.mock.calls[1][2].timeout).toBe(150_000);
      } else {
        expect(put.mock.calls[1][1]).not.toHaveProperty("api_validation");
        expect(put.mock.calls[1][2].timeout).toBeUndefined();
      }
    },
  );
});
