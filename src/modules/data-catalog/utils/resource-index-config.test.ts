/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { describe, expect, it } from "vitest";

import {
  applyIndexFormToSchema,
  hasPersistedBuildFeatures,
  indexFormValuesFromResource,
} from "@/modules/data-catalog/utils/resource-index-config";

describe("resource-index-config", () => {
  it("distinguishes persisted build features from editor defaults", () => {
    expect(
      hasPersistedBuildFeatures({
        schema: [{ name: "content", type: "text" }],
      }),
    ).toBe(false);
    expect(
      hasPersistedBuildFeatures({
        schema: [
          {
            features: [
              { config: { ignore_above: 256 }, featureType: "keyword" },
              { featureType: "fulltext" },
            ],
            name: "content",
            type: "text",
          },
        ],
      }),
    ).toBe(true);
    expect(
      hasPersistedBuildFeatures({
        schema: [
          {
            features: [{ config: { ignore_above: 256 }, featureType: "keyword" }],
            name: "code",
            type: "string",
          },
        ],
      }),
    ).toBe(true);
  });

  it("writes defaults and per-field overrides into schema features", () => {
    const result = applyIndexFormToSchema(
      [
        { name: "id", type: "string", features: [{ featureType: "keyword" }] },
        { name: "title", type: "string" },
        {
          name: "body",
          type: "string",
          features: [
            {
              config: { dimension: 512, embedding_model: "old-model", space_type: "l2" },
              featureType: "vector",
            },
          ],
        },
        { name: "note", type: "string" },
        { name: "summary", type: "string" },
      ],
      {
        primaryKeyFields: ["id"],
        incrementalFields: ["id"],
        embeddingFields: ["body", "note", "summary"],
        embeddingModel: "embed-default",
        fieldEmbeddingModels: { note: "embed-special" },
        fulltextFields: ["title", "body"],
        fulltextAnalyzer: "standard",
        fieldFulltextAnalyzers: { title: "ik_max_word" },
      },
    );

    expect(result.indexConfig).toEqual({
      primaryKeyFields: ["id"],
      incrementalFields: ["id"],
      defaultFulltextAnalyzer: "standard",
      defaultEmbeddingModel: "embed-default",
    });
    expect(result.schema.find((f) => f.name === "title")?.features).toEqual([
      {
        name: "fulltext",
        displayName: "fulltext",
        featureType: "fulltext",
        isDefault: true,
        isNative: true,
        config: { analyzer: "ik_max_word" },
      },
    ]);
    expect(result.schema.find((f) => f.name === "body")?.features).toEqual([
      {
        name: "fulltext",
        displayName: "fulltext",
        featureType: "fulltext",
        isDefault: true,
        isNative: true,
        config: { analyzer: "standard" },
      },
      {
        name: "vector",
        displayName: "vector",
        featureType: "vector",
        isDefault: true,
        isNative: true,
        config: { embedding_model: "", space_type: "l2" },
      },
    ]);
    expect(result.schema.find((f) => f.name === "note")?.features).toEqual([
      {
        name: "vector",
        displayName: "vector",
        featureType: "vector",
        isDefault: true,
        isNative: true,
        config: { embedding_model: "embed-special" },
      },
    ]);
    const inherited = result.schema.find((f) => f.name === "summary")?.features?.[0];
    expect(inherited?.featureType).toBe("vector");
    expect(inherited?.config).toBeUndefined();
  });

  it("writes one feature per type", () => {
    const result = applyIndexFormToSchema([{ name: "body", type: "string", displayName: "Body" }], {
      primaryKeyFields: [],
      incrementalFields: [],
      embeddingFields: ["body"],
      embeddingModel: "embed-default",
      fieldEmbeddingModels: {},
      fieldEmbeddingModelGroups: {
        body: ["embed-a", "embed-b", "embed-c", "embed-d"],
      },
      fulltextFields: ["body"],
      fulltextAnalyzer: "standard",
      fieldFulltextAnalyzers: {},
      fieldFulltextAnalyzerGroups: {
        body: ["ik_max_word", "", "standard", "hanlp_index"],
      },
    });

    expect(result.schema[0].features).toEqual([
      {
        name: "fulltext",
        displayName: "fulltext",
        featureType: "fulltext",
        isDefault: true,
        isNative: true,
        config: { analyzer: "ik_max_word" },
      },
      {
        name: "vector",
        displayName: "vector",
        featureType: "vector",
        isDefault: true,
        isNative: true,
        config: { embedding_model: "embed-a" },
      },
    ]);
  });

  it.each([
    { materializeDefaultFulltextAnalyzer: false, defaultAnalyzer: "standard", inherited: "" },
    { materializeDefaultFulltextAnalyzer: false, defaultAnalyzer: undefined, inherited: "" },
    {
      materializeDefaultFulltextAnalyzer: true,
      defaultAnalyzer: "standard",
      inherited: "standard",
    },
    { materializeDefaultFulltextAnalyzer: true, defaultAnalyzer: undefined, inherited: "" },
  ])("preserves the analyzer configuration key when returning to the default (%j)", (testCase) => {
    const { materializeDefaultFulltextAnalyzer, defaultAnalyzer, inherited } = testCase;
    const result = applyIndexFormToSchema(
      [
        {
          name: "body",
          type: "text",
          features: [{ featureType: "fulltext", config: { analyzer: "english" } }],
        },
        { name: "notes", type: "text" },
      ],
      {
        embeddingFields: [],
        embeddingModel: "",
        fieldEmbeddingModels: {},
        fieldFulltextAnalyzers: {},
        fulltextAnalyzer: defaultAnalyzer,
        fulltextFields: ["body", "notes"],
      },
      { materializeDefaultFulltextAnalyzer },
    );

    expect(result.schema[0].features?.[0].config).toEqual({ analyzer: inherited });
    expect(result.schema[1].features?.[0].config).toEqual(
      inherited ? { analyzer: inherited } : undefined,
    );
  });

  it("writes and reads keyword feature name and ignore_above", () => {
    const result = applyIndexFormToSchema(
      [
        {
          features: [
            { featureType: "keyword", name: "legacy_keyword", config: { ignore_above: 64 } },
          ],
          name: "body",
          type: "text",
        },
      ],
      {
        defaultKeywordIgnoreAbove: 512,
        primaryKeyFields: [],
        incrementalFields: [],
        embeddingFields: [],
        embeddingModel: "",
        fieldEmbeddingModels: {},
        fieldKeywordGroups: {
          body: [{ isDefault: true, name: "exact", value: "" }],
        },
        fulltextFields: [],
        fieldFulltextAnalyzers: {},
      },
    );

    expect(result.schema[0].features).toEqual([
      {
        config: { ignore_above: 512 },
        displayName: "exact",
        featureType: "keyword",
        isDefault: true,
        name: "exact",
      },
    ]);
    expect(indexFormValuesFromResource(result).fieldKeywordGroups).toEqual({
      body: [
        {
          description: undefined,
          isDefault: true,
          name: "exact",
          value: "512",
        },
      ],
    });
  });

  it("preserves an explicit keyword limit that equals the resource default", () => {
    const values = indexFormValuesFromResource({
      indexConfig: { defaultKeywordIgnoreAbove: 256 },
      schema: [
        {
          features: [{ config: { ignore_above: 256 }, featureType: "keyword" }],
          name: "code",
          type: "string",
        },
      ],
    });

    const keyword = values.fieldKeywordGroups?.code?.[0];
    expect(typeof keyword === "string" ? keyword : keyword?.value).toBe("256");
  });

  it("reads defaults and per-field overrides from resource", () => {
    const values = indexFormValuesFromResource({
      indexConfig: {
        primaryKeyFields: ["id"],
        incrementalFields: ["id"],
        defaultEmbeddingModel: "embed-default",
        defaultFulltextAnalyzer: "standard",
      },
      schema: [
        {
          name: "title",
          type: "string",
          features: [{ featureType: "fulltext", config: { analyzer: "ik_max_word" } }],
        },
        {
          name: "body",
          type: "string",
          features: [
            { featureType: "fulltext", config: { analyzer: "standard" } },
            { featureType: "vector", config: { embedding_model: "embed-default" } },
          ],
        },
        {
          name: "note",
          type: "string",
          features: [{ featureType: "vector", config: { embedding_model: "embed-special" } }],
        },
      ],
    });

    expect(values).toEqual({
      defaultKeywordIgnoreAbove: 256,
      primaryKeyFields: ["id"],
      incrementalFields: ["id"],
      embeddingFields: ["body", "note"],
      embeddingModel: "embed-default",
      fieldEmbeddingModelGroups: {
        body: [{ value: "", name: undefined, description: undefined, isDefault: undefined }],
        note: [
          { value: "embed-special", name: undefined, description: undefined, isDefault: undefined },
        ],
      },
      fieldEmbeddingModels: { note: "embed-special" },
      fieldKeywordGroups: {
        body: [{ isDefault: true, name: "keyword", value: "" }],
        note: [{ isDefault: true, name: "keyword", value: "" }],
        title: [{ isDefault: true, name: "keyword", value: "" }],
      },
      fieldFulltextAnalyzerGroups: {
        body: [{ value: "", name: undefined, description: undefined, isDefault: undefined }],
        title: [
          { value: "ik_max_word", name: undefined, description: undefined, isDefault: undefined },
        ],
      },
      fieldFulltextAnalyzers: { title: "ik_max_word" },
      fulltextFields: ["title", "body"],
      fulltextAnalyzer: "standard",
    });
  });

  it("keeps explicit field models when editing a resource without a saved default", () => {
    const vector = { featureType: "vector" as const, config: { embedding_model: "model-1" } };
    const resource = {
      schema: [
        { name: "title", type: "string", features: [vector] },
        { name: "description", type: "string", features: [vector] },
      ],
    };
    const values = indexFormValuesFromResource(resource, { inferEmbeddingModel: false });
    const result = applyIndexFormToSchema(resource.schema, values);

    expect(result.indexConfig.defaultEmbeddingModel).toBeUndefined();
    for (const { features } of result.schema) {
      const embedding = features?.find((feature) => feature.featureType === "vector");
      expect(embedding?.config).toEqual(vector.config);
    }
  });

  it("keeps a field override matching the previous resource model when the default changes", () => {
    const resource = {
      indexConfig: { defaultEmbeddingModel: "model-1" },
      schema: [
        {
          name: "title",
          type: "string",
          features: [{ featureType: "vector" as const, config: { embedding_model: "model-1" } }],
        },
        {
          name: "summary",
          type: "string",
          features: [{ featureType: "vector" as const, config: { embedding_model: "" } }],
        },
      ],
    };
    const values = indexFormValuesFromResource(resource, { inferEmbeddingModel: false });
    const result = applyIndexFormToSchema(resource.schema, {
      ...values,
      embeddingModel: "model-2",
    });

    expect(result.indexConfig.defaultEmbeddingModel).toBe("model-2");
    expect(
      result.schema.map(
        ({ features }) => features?.find((feature) => feature.featureType === "vector")?.config,
      ),
    ).toEqual([{ embedding_model: "model-1" }, { embedding_model: "" }]);
  });

  it("adds the default keyword and full-text features implied by field types", () => {
    const values = indexFormValuesFromResource({
      schema: [
        { name: "code", type: "string" },
        { name: "content", type: "text" },
      ],
    });

    expect(values.fieldKeywordGroups).toEqual({
      code: [{ isDefault: true, name: "keyword", value: "" }],
      content: [{ isDefault: true, name: "keyword", value: "" }],
    });
    expect(values.fieldFulltextAnalyzerGroups).toEqual({
      content: [{ isDefault: true, name: "fulltext", value: "" }],
    });
    expect(values.fulltextFields).toEqual(["content"]);
  });

  it("preserves a referenced vector without turning it into a native vector", () => {
    const resource = {
      schema: [
        {
          features: [
            {
              featureType: "vector" as const,
              refProperty: "content_embedding",
            },
          ],
          name: "content",
          type: "string",
        },
      ],
    };
    const values = indexFormValuesFromResource(resource);

    expect(values.embeddingFields).toEqual([]);
    expect(values.fieldEmbeddingModelGroups).toEqual({});

    const result = applyIndexFormToSchema(resource.schema, values);
    expect(result.schema[0]).toEqual({
      ...resource.schema[0],
      features: [
        {
          featureType: "vector",
          refProperty: "content_embedding",
        },
        {
          config: { ignore_above: 256 },
          displayName: "keyword",
          featureType: "keyword",
          isDefault: true,
          name: "keyword",
        },
      ],
    });
  });

  it("preserves the vector result owner's model and leaves its dimension to the backend", () => {
    const embeddingConfig = { dimension: 1024, embedding_model: "embed-default" };
    const resource = {
      schema: [
        {
          features: [{ featureType: "vector" as const, refProperty: "content_embedding" }],
          name: "content",
          type: "text",
        },
        {
          features: [
            {
              config: embeddingConfig,
              featureType: "vector" as const,
              name: "embedding",
            },
          ],
          name: "content_embedding",
          type: "vector",
        },
      ],
    };
    const values = indexFormValuesFromResource(resource);
    values.embeddingFields = values.embeddingFields.filter((name) => name !== "content_embedding");
    if (values.fieldEmbeddingModelGroups) {
      delete values.fieldEmbeddingModelGroups.content_embedding;
    }
    delete values.fieldEmbeddingModels.content_embedding;

    const result = applyIndexFormToSchema(resource.schema, values);

    expect(result.schema[0].features).toContainEqual({
      featureType: "vector",
      refProperty: "content_embedding",
    });
    expect(result.schema[1]).toEqual({
      ...resource.schema[1],
      features: [
        {
          config: { embedding_model: "embed-default" },
          featureType: "vector",
          name: "embedding",
        },
      ],
    });
    expect(embeddingConfig.dimension).toBe(1024);
  });
});
