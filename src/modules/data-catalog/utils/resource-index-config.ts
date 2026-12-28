/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type {
  ResourceCategory,
  ResourceFieldFeature,
  ResourceIndexConfig,
  ResourceSchemaField,
} from "@/modules/data-catalog/types/data-catalog";

export type ResourceIndexFormValues = {
  defaultKeywordIgnoreAbove?: number;
  incrementalFields?: string[];
  primaryKeyFields?: string[];
  embeddingFields: string[];
  /** Resource-level default embedding model (required when embeddingFields non-empty). */
  embeddingModel: string;
  /** Per-field embedding model override; empty = inherit resource default. */
  fieldEmbeddingModels: Record<string, string>;
  /** Per-field embedding feature list; empty value = inherit resource default. */
  fieldEmbeddingModelGroups?: Record<string, ResourceFeatureDraftInput[]>;
  /** Per-field keyword feature list; value is ignore_above. */
  fieldKeywordGroups?: Record<string, ResourceFeatureDraftInput[]>;
  /** Per-field analyzer override; empty = use the resource or index default. */
  fieldFulltextAnalyzers: Record<string, string>;
  /** Per-field fulltext feature list; empty value = use the resource or index default. */
  fieldFulltextAnalyzerGroups?: Record<string, ResourceFeatureDraftInput[]>;
  /** Optional resource-level default analyzer. */
  fulltextAnalyzer?: string;
  fulltextFields: string[];
};

export type ResourceFeatureDraft = {
  description?: string;
  isDefault?: boolean;
  isSourceFeature?: boolean;
  name?: string;
  value?: string;
};

export type ResourceFeatureDraftInput = ResourceFeatureDraft | string;

export function isNativeIndexVectorField(
  category: ResourceCategory | undefined,
  field: ResourceSchemaField,
): boolean {
  return category === "index" && field.type === "vector" && field.originalType === "knn_vector";
}

export function ownsVectorFeature(fieldName: string, feature: ResourceFieldFeature): boolean {
  return (
    feature.featureType === "vector" && (!feature.refProperty || feature.refProperty === fieldName)
  );
}

/** Reports whether persisted features satisfy the backend build contract. */
export function hasPersistedBuildFeatures(
  resource: { schema: ResourceSchemaField[] },
  requireSearchFeature = true,
): boolean {
  let hasIndexFeature = false;
  for (const field of resource.schema) {
    const features = field.features ?? [];
    if (
      features.some((feature) => ["keyword", "fulltext", "vector"].includes(feature.featureType))
    ) {
      hasIndexFeature = true;
    }

    const fieldType = field.type.trim().toLowerCase();
    if (fieldType !== "string" && fieldType !== "text") {
      continue;
    }
    const keyword = features.find((feature) => feature.featureType === "keyword");
    const ignoreAbove = keyword?.config?.ignore_above;
    if (
      typeof ignoreAbove !== "number" ||
      !Number.isSafeInteger(ignoreAbove) ||
      ignoreAbove < 1 ||
      ignoreAbove > 8191
    ) {
      return false;
    }
    if (fieldType === "text" && !features.some((feature) => feature.featureType === "fulltext")) {
      return false;
    }
  }
  return hasIndexFeature || !requireSearchFeature;
}

function readStringConfig(config: Record<string, unknown> | undefined, key: string): string {
  const value = config?.[key];
  return typeof value === "string" ? value : "";
}

function featureName(type: "keyword" | "fulltext" | "vector", index: number): string {
  return index === 0 ? type : `${type}_${index + 1}`;
}

function featureDisplayName(
  field: ResourceSchemaField,
  type: "keyword" | "fulltext" | "vector",
  index: number,
): string {
  const base = field.displayName?.trim() || field.name;
  return `${base} ${type} ${index + 1}`;
}

function normalizeDraft(
  item: ResourceFeatureDraftInput,
  type: "keyword" | "fulltext" | "vector",
  index: number,
): ResourceFeatureDraft {
  if (typeof item === "string") {
    return {
      isDefault: index === 0,
      name: featureName(type, index),
      value: item,
    };
  }
  return {
    ...item,
    isDefault: item.isDefault ?? index === 0,
    name: item.name?.trim() || featureName(type, index),
    value: item.value ?? "",
  };
}

function normalizeDefaultFeature(
  items: ResourceFeatureDraftInput[],
  type: "keyword" | "fulltext" | "vector",
): ResourceFeatureDraft[] {
  const drafts = items.slice(0, 1).map((item, index) => normalizeDraft(item, type, index));
  const defaultIndex = drafts.findIndex((item) => item.isDefault);
  return drafts.map((item, index) => ({
    ...item,
    isDefault: defaultIndex >= 0 ? index === defaultIndex : index === 0,
  }));
}

/**
 * Merge UI field-role selections into schema features + resource index_config.
 * Preserves feature types that are not managed by the supplied form values.
 */
export function applyIndexFormToSchema(
  schema: ResourceSchemaField[],
  values: ResourceIndexFormValues,
  {
    category,
    materializeDefaultFulltextAnalyzer = true,
  }: { category?: ResourceCategory; materializeDefaultFulltextAnalyzer?: boolean } = {},
): { indexConfig: ResourceIndexConfig; schema: ResourceSchemaField[] } {
  const embeddingSet = new Set(values.embeddingFields);
  const fulltextSet = new Set(values.fulltextFields);
  const managesFulltext = category !== "index";
  const managesKeyword = category !== "index" && values.fieldKeywordGroups !== undefined;
  const defaultKeywordIgnoreAbove = values.defaultKeywordIgnoreAbove ?? 256;
  const defaultAnalyzer = values.fulltextAnalyzer?.trim() ?? "";
  const defaultFieldAnalyzer = materializeDefaultFulltextAnalyzer ? defaultAnalyzer : "";
  const defaultModel = values.embeddingModel.trim();

  const nextSchema = schema.map((field) => {
    const managesTextFeatures = ["string", "text"].includes(field.type.trim().toLowerCase());
    const savedFeatures = field.features ?? [];
    const kept = savedFeatures.filter(
      (feature) =>
        !managesTextFeatures ||
        ((feature.featureType !== "vector" || Boolean(feature.refProperty)) &&
          (!managesFulltext || feature.featureType !== "fulltext") &&
          (!managesKeyword || feature.featureType !== "keyword")),
    );
    const features: ResourceFieldFeature[] = [...kept];

    if (managesTextFeatures && managesKeyword) {
      const savedKeyword = savedFeatures.find((feature) => feature.featureType === "keyword");
      for (const [index, item] of normalizeDefaultFeature(
        values.fieldKeywordGroups?.[field.name] ?? [],
        "keyword",
      ).entries()) {
        const configuredIgnoreAbove = item.value?.trim();
        const ignoreAbove = configuredIgnoreAbove
          ? Number(configuredIgnoreAbove)
          : defaultKeywordIgnoreAbove;
        const name = item.name?.trim() || featureName("keyword", index);
        features.push({
          name,
          displayName: name || featureDisplayName(field, "keyword", index),
          featureType: "keyword",
          ...(item.description?.trim() ? { description: item.description.trim() } : {}),
          isDefault: item.isDefault,
          config: { ...savedKeyword?.config, ignore_above: ignoreAbove },
        });
      }
    }

    if (managesTextFeatures && managesFulltext && fulltextSet.has(field.name)) {
      const savedFulltext = savedFeatures.find((feature) => feature.featureType === "fulltext");
      const analyzers = values.fieldFulltextAnalyzerGroups?.[field.name] ?? [
        values.fieldFulltextAnalyzers[field.name] ?? "",
      ];
      for (const [index, item] of normalizeDefaultFeature(analyzers, "fulltext").entries()) {
        const analyzer = item.value?.trim() || defaultFieldAnalyzer;
        const config = { ...savedFulltext?.config };
        if (analyzer || Object.hasOwn(config, "analyzer")) {
          config.analyzer = analyzer;
        }
        const name = item.name?.trim() || featureName("fulltext", index);
        features.push({
          name,
          displayName: name || featureDisplayName(field, "fulltext", index),
          featureType: "fulltext",
          ...(item.description?.trim() ? { description: item.description.trim() } : {}),
          isDefault: item.isDefault,
          isNative: true,
          config: Object.keys(config).length > 0 ? config : undefined,
        });
      }
    }

    if (managesTextFeatures && embeddingSet.has(field.name)) {
      const savedVector = savedFeatures.find(
        (feature) => feature.featureType === "vector" && !feature.refProperty,
      );
      const models = values.fieldEmbeddingModelGroups?.[field.name] ?? [
        values.fieldEmbeddingModels[field.name] ?? "",
      ];
      for (const [index, item] of normalizeDefaultFeature(models, "vector").entries()) {
        const embeddingModel = item.value?.trim() ?? "";
        const config = { ...savedVector?.config };
        if (embeddingModel || Object.hasOwn(config, "embedding_model")) {
          config.embedding_model = embeddingModel;
        }
        const name = item.name?.trim() || featureName("vector", index);
        features.push({
          name,
          displayName: name || featureDisplayName(field, "vector", index),
          featureType: "vector",
          ...(item.description?.trim() ? { description: item.description.trim() } : {}),
          isDefault: item.isDefault,
          isNative: true,
          config: Object.keys(config).length > 0 ? config : undefined,
        });
      }
    }

    if (isNativeIndexVectorField(category, field) && embeddingSet.has(field.name)) {
      const inputs = values.fieldEmbeddingModelGroups?.[field.name] ?? [
        values.fieldEmbeddingModels[field.name] ?? "",
      ];
      const [item] = normalizeDefaultFeature(inputs, "vector");
      const embeddingModel = item?.value?.trim() ?? "";
      const existingIndex = features.findIndex((feature) => ownsVectorFeature(field.name, feature));
      const existing = features[existingIndex];
      if (existing && (embeddingModel || Object.hasOwn(existing.config ?? {}, "embedding_model"))) {
        features[existingIndex] = {
          ...existing,
          config: { ...existing.config, embedding_model: embeddingModel },
        };
      } else if (!existing && embeddingModel) {
        features.push({
          name: "vector",
          featureType: "vector",
          isNative: false,
          config: { embedding_model: embeddingModel },
        });
      }
    }

    // Native vector dimensions come from the source attributes. Vega derives managed dimensions.
    const featuresToSave = features.map((feature) => {
      if (
        !ownsVectorFeature(field.name, feature) ||
        !feature.config ||
        !Object.hasOwn(feature.config, "dimension")
      ) {
        return feature;
      }
      const config = { ...feature.config };
      delete config.dimension;
      return { ...feature, config: Object.keys(config).length > 0 ? config : undefined };
    });

    return {
      ...field,
      features: featuresToSave.length > 0 ? featuresToSave : undefined,
    };
  });

  return {
    schema: nextSchema,
    indexConfig: {
      ...(values.defaultKeywordIgnoreAbove !== undefined ? { defaultKeywordIgnoreAbove } : {}),
      incrementalFields: values.incrementalFields ?? [],
      primaryKeyFields: values.primaryKeyFields ?? [],
      defaultFulltextAnalyzer: defaultAnalyzer || undefined,
      defaultEmbeddingModel: defaultModel || undefined,
    },
  };
}

/** Derive flat field lists from resource schema features for form/display. */
export function indexFormValuesFromResource(
  resource: {
    category?: ResourceCategory;
    indexConfig?: ResourceIndexConfig;
    schema: ResourceSchemaField[];
  },
  { inferEmbeddingModel = true, inferFulltextAnalyzer = true } = {},
): ResourceIndexFormValues {
  const embeddingFields: string[] = [];
  const fulltextFields: string[] = [];
  const fieldEmbeddingModels: Record<string, string> = {};
  const fieldFulltextAnalyzers: Record<string, string> = {};
  const fieldEmbeddingModelGroups: Record<string, ResourceFeatureDraft[]> = {};
  const fieldKeywordGroups: Record<string, ResourceFeatureDraft[]> = {};
  const fieldFulltextAnalyzerGroups: Record<string, ResourceFeatureDraft[]> = {};

  let embeddingModel = resource.indexConfig?.defaultEmbeddingModel ?? "";
  let fulltextAnalyzer = resource.indexConfig?.defaultFulltextAnalyzer ?? "";
  const defaultKeywordIgnoreAbove = resource.indexConfig?.defaultKeywordIgnoreAbove ?? 256;
  const isNativeIndex = resource.category === "index";

  for (const field of resource.schema) {
    const isNativeVector = isNativeIndexVectorField(resource.category, field);
    for (const feature of field.features ?? []) {
      const isSourceFeature = isNativeIndex && feature.isNative;
      if (feature.featureType === "keyword") {
        const ignoreAbove = feature.config?.ignore_above;
        fieldKeywordGroups[field.name] = [
          ...(fieldKeywordGroups[field.name] ?? []),
          {
            description: feature.description,
            isDefault: feature.isDefault,
            ...(isSourceFeature ? { isSourceFeature } : {}),
            name: feature.name,
            value:
              typeof ignoreAbove === "number" || typeof ignoreAbove === "string"
                ? String(ignoreAbove)
                : "",
          },
        ];
      }
      const hasOwnVectorModel = isNativeVector
        ? ownsVectorFeature(field.name, feature)
        : feature.featureType === "vector" && !feature.refProperty;
      if (hasOwnVectorModel) {
        if (!embeddingFields.includes(field.name)) {
          embeddingFields.push(field.name);
        }
        const model = readStringConfig(feature.config, "embedding_model");
        const override = !inferEmbeddingModel || model !== embeddingModel ? model : "";
        fieldEmbeddingModelGroups[field.name] = [
          ...(fieldEmbeddingModelGroups[field.name] ?? []),
          {
            description: feature.description,
            isDefault: feature.isDefault,
            name: feature.name,
            value: override,
          },
        ];
        if (override) {
          if (inferEmbeddingModel && !embeddingModel) {
            embeddingModel = override;
          } else {
            fieldEmbeddingModels[field.name] = override;
          }
        }
      }
      if (feature.featureType === "fulltext") {
        if (!fulltextFields.includes(field.name)) {
          fulltextFields.push(field.name);
        }
        const analyzer = readStringConfig(feature.config, "analyzer");
        const override =
          isSourceFeature || !inferFulltextAnalyzer || analyzer !== fulltextAnalyzer
            ? analyzer
            : "";
        fieldFulltextAnalyzerGroups[field.name] = [
          ...(fieldFulltextAnalyzerGroups[field.name] ?? []),
          {
            description: feature.description,
            isDefault: feature.isDefault,
            ...(isSourceFeature ? { isSourceFeature } : {}),
            name: feature.name,
            value: override,
          },
        ];
        if (override && !isSourceFeature) {
          if (inferFulltextAnalyzer && !fulltextAnalyzer) {
            fulltextAnalyzer = override;
          } else {
            fieldFulltextAnalyzers[field.name] = override;
          }
        }
      }
    }

    if (isNativeIndex) {
      continue;
    }
    const fieldType = field.type.trim().toLowerCase();
    if (
      (fieldType === "string" || fieldType === "text") &&
      !fieldKeywordGroups[field.name]?.length
    ) {
      fieldKeywordGroups[field.name] = [
        {
          isDefault: true,
          name: "keyword",
          value: "",
        },
      ];
    }
    if (fieldType === "text" && !fieldFulltextAnalyzerGroups[field.name]?.length) {
      fieldFulltextAnalyzerGroups[field.name] = [
        {
          isDefault: true,
          name: "fulltext",
          value: "",
        },
      ];
      fulltextFields.push(field.name);
    }
  }

  return {
    defaultKeywordIgnoreAbove,
    incrementalFields: resource.indexConfig?.incrementalFields ?? [],
    primaryKeyFields: resource.indexConfig?.primaryKeyFields ?? [],
    embeddingFields,
    embeddingModel,
    fieldEmbeddingModels,
    fieldEmbeddingModelGroups,
    fieldKeywordGroups,
    fieldFulltextAnalyzers,
    fieldFulltextAnalyzerGroups,
    fulltextFields,
    fulltextAnalyzer: fulltextAnalyzer || undefined,
  };
}
