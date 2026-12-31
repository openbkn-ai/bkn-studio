/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Alert, Drawer, Input, Select, Space, Tooltip } from "antd";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { supportsIndexBuild } from "@/modules/data-catalog/lib/resource-index-access";
import { useNavigate } from "react-router-dom";

import { useAppServices } from "@/framework/context/use-app-services";
import {
  extractRequestErrorDetails,
  extractRequestErrorMessage,
  type RequestErrorDetails,
} from "@/framework/request/error-message";
import { canonicalNumberLiteralJSON } from "@/framework/request/precision-safe-json";
import { AppButton } from "@/framework/ui/common/AppButton";
import { RequestErrorAlert } from "@/framework/ui/common/RequestErrorAlert";
import { TablePaginationBar } from "@/framework/ui/common/TablePaginationBar";
import { FieldIdentity } from "@/modules/data-catalog/components/FieldIdentity";
import { isLocalIndexReadable } from "@/modules/data-catalog/lib/index-state";
import { listBuildTaskPage } from "@/modules/data-catalog/services/build-task.service";
import {
  loadAnalyzerCapabilities,
  findUnavailableAnalyzers,
  getAnalyzerCapabilitiesError,
  resolveFulltextAnalyzers,
  type AnalyzerCapabilitiesLoadState,
} from "@/modules/data-catalog/utils/analyzer-capabilities";
import {
  getCatalogResource,
  updateCatalogResource,
} from "@/modules/data-catalog/services/resource.service";
import type {
  BuildTask,
  CatalogResource,
  EmbeddingModelOption,
  ResourceSchemaField,
  ResourceUpdateInput,
} from "@/modules/data-catalog/types/data-catalog";
import {
  applyIndexFormToSchema,
  hasPersistedBuildFeatures,
  indexFormValuesFromResource,
  isNativeIndexVectorField,
  ownsVectorFeature,
  type ResourceFeatureDraft,
} from "@/modules/data-catalog/utils/resource-index-config";
import {
  extractRequestStatus,
  isActiveBuildTask,
} from "@/modules/data-catalog/utils/build-task-guards";
import {
  findUnregisteredEmbeddingModel,
  loadEmbeddingModelOptions,
  type EmbeddingModelsLoadState,
} from "@/modules/data-catalog/utils/embedding-model-options";
import {
  buildKeyFieldValidators,
  decimalBuildSchemaIssues,
  invalidKeyFields,
} from "@/modules/data-catalog/lib/build-guards";

import formStyles from "./BuildTaskFormPanel.module.css";
import { useAssistantPage } from "@/shared/assistant";
import styles from "./shared.module.css";

export type IndexConfigFormPanelProps = {
  active: boolean;
  canViewTasks?: boolean;
  hideBuildControls?: boolean;
  getPublishedIndexVersion?: (current: CatalogResource) => Promise<number | undefined>;
  onSaved?: () => Promise<void> | void;
  readOnly?: boolean;
  resource: CatalogResource;
};

const INHERIT_VALUE = "__inherit__";
const FEATURE_FIELDS_PAGE_SIZE = 10;
const MIN_KEYWORD_IGNORE_ABOVE = 1;
const MAX_KEYWORD_IGNORE_ABOVE = 8191;
const DEFAULT_KEYWORD_IGNORE_ABOVE = "256";
type FeatureKind = "keyword" | "embedding" | "fulltext";

function isChineseAnalyzer(analyzer: string): boolean {
  return /^(?:ik|hanlp)(?:_|$)/.test(analyzer.trim().toLowerCase());
}

const normalizeFieldType = (type: string) => type.trim().toLowerCase();
const isFeatureConfigField = (type: string) =>
  ["string", "text"].includes(normalizeFieldType(type));
const isTextField = isFeatureConfigField;
const isTextType = (type: string) => normalizeFieldType(type) === "text";

const defaultFeatureNameOf = (kind: FeatureKind, index: number) => {
  const base = kind === "embedding" ? "vector" : kind;
  return index === 0 ? base : `${base}_${index + 1}`;
};

function coerceFeatureDrafts(
  kind: FeatureKind,
  groups: Array<ResourceFeatureDraft | string> = [],
): ResourceFeatureDraft[] {
  const normalized = groups.map((item, index) =>
    typeof item === "string"
      ? {
          isDefault: index === 0,
          name: defaultFeatureNameOf(kind, index),
          value: item,
        }
      : {
          ...item,
          isDefault: item.isDefault ?? index === 0,
          name: item.name?.trim() || defaultFeatureNameOf(kind, index),
          value: item.value ?? "",
        },
  );
  const defaultIndex = normalized.findIndex((item) => item.isDefault);
  return normalized.map((item, index) => ({
    ...item,
    isDefault: defaultIndex >= 0 ? index === defaultIndex : index === 0,
  }));
}

function coerceFeatureDraftRecord(
  kind: FeatureKind,
  groups?: Record<string, Array<ResourceFeatureDraft | string>>,
): Record<string, ResourceFeatureDraft[]> {
  return Object.fromEntries(
    Object.entries(groups ?? {}).map(([field, items]) => [field, coerceFeatureDrafts(kind, items)]),
  );
}

async function getCatalogPublishedIndexVersion(current: CatalogResource) {
  const latest = await getCatalogResource(current.id);
  if (
    !latest ||
    latest.expectedUpdateTime <= current.expectedUpdateTime ||
    !latest.localIndexName ||
    !isLocalIndexReadable(latest.localIndexStatus) ||
    (latest.localIndexName === current.localIndexName &&
      isLocalIndexReadable(current.localIndexStatus))
  ) {
    return;
  }

  const beforePublication = {
    ...latest,
    expectedUpdateTime: current.expectedUpdateTime,
    updateTime: current.updateTime,
    localIndexName: current.localIndexName,
    localIndexStatus: current.localIndexStatus,
    operations: latest.operations?.slice().sort(),
  };
  if (
    canonicalNumberLiteralJSON(beforePublication) ===
    canonicalNumberLiteralJSON({ ...current, operations: current.operations?.slice().sort() })
  ) {
    return latest.expectedUpdateTime;
  }
}

export function IndexConfigFormPanel({
  active,
  canViewTasks: canViewBuildTasks = true,
  hideBuildControls = false,
  getPublishedIndexVersion,
  onSaved,
  readOnly = false,
  resource,
}: IndexConfigFormPanelProps) {
  const { t } = useTranslation();
  const { message } = useAppServices();
  const navigate = useNavigate();
  const incrementalFieldsId = useId();

  const [activeTaskLookup, setActiveTaskLookup] = useState<{
    resourceId: string;
    status: "skipped" | "loading" | "ready" | "error";
    task: BuildTask | null;
  }>({ resourceId: resource.id, status: "loading", task: null });
  const [schema, setSchema] = useState<ResourceSchemaField[]>(resource.schema);
  const formResource = useRef(resource);
  const [schemaLoading, setSchemaLoading] = useState(false);
  const [primaryKeyFields, setPrimaryKeyFields] = useState<string[]>([]);
  const [incrementalFields, setIncrementalFields] = useState<string[]>([]);
  const isNativeIndex = resource.category === "index";
  const supportsBuild = supportsIndexBuild(resource, "full");
  const supportsIncrementalKey = supportsIndexBuild(resource, "incremental");
  const canViewTasks = supportsBuild && canViewBuildTasks;
  const [fieldEmbeddingModelGroups, setFieldEmbeddingModelGroups] = useState<
    Record<string, ResourceFeatureDraft[]>
  >({});
  const [fieldKeywordGroups, setFieldKeywordGroups] = useState<
    Record<string, ResourceFeatureDraft[]>
  >({});
  const [fieldFulltextAnalyzerGroups, setFieldFulltextAnalyzerGroups] = useState<
    Record<string, ResourceFeatureDraft[]>
  >({});
  const [featureFieldName, setFeatureFieldName] = useState<string | null>(null);
  const [defaultKeywordIgnoreAbove, setDefaultKeywordIgnoreAbove] = useState(
    DEFAULT_KEYWORD_IGNORE_ABOVE,
  );
  const [defaultFulltextAnalyzer, setDefaultFulltextAnalyzer] = useState<string>("");
  const [models, setModels] = useState<EmbeddingModelOption[]>([]);
  const [modelsLoadState, setModelsLoadState] = useState<EmbeddingModelsLoadState>("idle");
  const [modelsLoadError, setModelsLoadError] = useState<string | null>(null);
  const [analyzers, setAnalyzers] = useState<string[]>([]);
  const [analyzersLoadState, setAnalyzersLoadState] =
    useState<AnalyzerCapabilitiesLoadState>("idle");
  const [analyzersLoadError, setAnalyzersLoadError] = useState<string | null>(null);
  const analyzerResourceIdRef = useRef<string | null>(null);
  const analyzerRequestIdRef = useRef(0);
  const [defaultModelId, setDefaultModelId] = useState<string>();
  const [error, setError] = useState<RequestErrorDetails | null>(null);
  const [dirty, setDirty] = useState(false);
  useAssistantPage({ context: { dirty } });
  const [saving, setSaving] = useState(false);
  const [featureFieldsPage, setFeatureFieldsPage] = useState(1);

  const featureFieldsPageCount = Math.max(1, Math.ceil(schema.length / FEATURE_FIELDS_PAGE_SIZE));
  const pagedFeatureFields = useMemo(
    () =>
      schema.slice(
        (featureFieldsPage - 1) * FEATURE_FIELDS_PAGE_SIZE,
        featureFieldsPage * FEATURE_FIELDS_PAGE_SIZE,
      ),
    [featureFieldsPage, schema],
  );

  useEffect(() => {
    setFeatureFieldsPage((page) => Math.min(page, featureFieldsPageCount));
  }, [featureFieldsPageCount]);

  const analyzerOptions = useMemo(
    () =>
      analyzers.map((analyzer) => ({
        label: t(`dataCatalog.build.analyzers.${analyzer}`, { defaultValue: analyzer }),
        value: analyzer,
      })),
    [analyzers, t],
  );
  const enabledChineseAnalyzers = useMemo(() => analyzers.filter(isChineseAnalyzer), [analyzers]);

  const modelOptions = useMemo(
    () =>
      models.map((model) => ({
        label: `${model.name} - ${model.dimensions}d`,
        value: model.id,
      })),
    [models],
  );

  const markDirty = () => {
    setDirty(true);
    setError(null);
  };

  const inheritAnalyzerOption = useMemo(() => {
    const configured = defaultFulltextAnalyzer.trim();
    const displayValue =
      analyzerOptions.find((option) => option.value === configured)?.label ?? configured;
    return {
      label: displayValue
        ? t("dataCatalog.build.inheritDefaultWithValue", { value: displayValue })
        : t("dataCatalog.build.fulltextAnalyzerIndexDefault"),
      value: INHERIT_VALUE,
    };
  }, [analyzerOptions, defaultFulltextAnalyzer, t]);

  const inheritModelOption = useMemo(() => {
    const configured = defaultModelId ?? "";
    const displayValue =
      modelOptions.find((option) => option.value === configured)?.label ?? configured;
    return {
      label: displayValue
        ? t("dataCatalog.build.inheritDefaultWithValue", { value: displayValue })
        : t("dataCatalog.build.inheritDefaultMissing"),
      value: INHERIT_VALUE,
    };
  }, [defaultModelId, modelOptions, t]);

  const hydrateFromResource = useCallback((detail: CatalogResource) => {
    formResource.current = detail;
    setSchema(detail.schema);
    const form = indexFormValuesFromResource(detail, {
      inferEmbeddingModel: false,
      inferFulltextAnalyzer: false,
    });
    setPrimaryKeyFields(form.primaryKeyFields ?? []);
    setIncrementalFields(form.incrementalFields ?? []);
    setDefaultKeywordIgnoreAbove(String(form.defaultKeywordIgnoreAbove ?? 256));
    setDefaultModelId(form.embeddingModel || undefined);
    setFieldEmbeddingModelGroups(
      coerceFeatureDraftRecord("embedding", form.fieldEmbeddingModelGroups),
    );
    setFieldKeywordGroups(coerceFeatureDraftRecord("keyword", form.fieldKeywordGroups));
    setFieldFulltextAnalyzerGroups(
      coerceFeatureDraftRecord("fulltext", form.fieldFulltextAnalyzerGroups),
    );
    setDefaultFulltextAnalyzer(form.fulltextAnalyzer ?? "");
    setDirty(false);
  }, []);

  useEffect(() => {
    if (!active) {
      return;
    }
    // Keep analyzer reset scope aligned with the capability effect's resource.id dependency.
    const resourceChanged = analyzerResourceIdRef.current !== resource.id;
    analyzerResourceIdRef.current = resource.id;

    setPrimaryKeyFields([]);
    setIncrementalFields([]);
    setFieldEmbeddingModelGroups({});
    setFieldKeywordGroups({});
    setFieldFulltextAnalyzerGroups({});
    setFeatureFieldName(null);
    setDefaultKeywordIgnoreAbove(DEFAULT_KEYWORD_IGNORE_ABOVE);
    setDefaultFulltextAnalyzer("");
    setError(null);
    setDirty(false);
    setModelsLoadState("idle");
    setModelsLoadError(null);
    if (resourceChanged) {
      setAnalyzersLoadState("idle");
      setAnalyzersLoadError(null);
      setAnalyzers([]);
    }
    setModels([]);
    setSchema(resource.schema);
    setFeatureFieldsPage(1);

    let cancelled = false;
    void (async () => {
      setSchemaLoading(true);
      try {
        hydrateFromResource(resource);
      } finally {
        setSchemaLoading(false);
      }

      try {
        setModelsLoadState("loading");
        setModelsLoadError(null);
        const loaded = await loadEmbeddingModelOptions();
        if (cancelled) return;
        setModels(loaded.options);
        setModelsLoadState(loaded.state);
        setModelsLoadError(loaded.errorMessage);
      } catch (loadError) {
        if (cancelled) return;
        setModels([]);
        setModelsLoadState("error");
        setModelsLoadError(extractRequestErrorMessage(loadError));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [active, hydrateFromResource, readOnly, resource]);

  useEffect(() => {
    if (!active || readOnly || !canViewTasks) {
      setActiveTaskLookup({ resourceId: resource.id, status: "skipped", task: null });
      return;
    }

    let current = true;
    setActiveTaskLookup({ resourceId: resource.id, status: "loading", task: null });
    void listBuildTaskPage(
      {
        direction: "desc",
        limit: 1,
        resourceId: resource.id,
        sort: "create_time",
        statuses: ["pending", "running", "stopping"],
      },
      { skipErrorToast: true },
    )
      .then((result) => {
        if (current) {
          setActiveTaskLookup({
            resourceId: resource.id,
            status: "ready",
            task: result.items[0] ?? null,
          });
        }
      })
      .catch(() => {
        if (current) {
          setActiveTaskLookup({ resourceId: resource.id, status: "error", task: null });
        }
      });

    return () => {
      current = false;
    };
  }, [active, canViewTasks, readOnly, resource.id]);

  useEffect(() => {
    if (!active) {
      return;
    }
    void reloadAnalyzerCapabilities();
    return () => {
      analyzerRequestIdRef.current += 1;
    };
  }, [active, resource.id]);

  const reloadAnalyzerCapabilities = async () => {
    const requestId = analyzerRequestIdRef.current + 1;
    analyzerRequestIdRef.current = requestId;
    setAnalyzersLoadState("loading");
    setAnalyzersLoadError(null);
    const loaded = await loadAnalyzerCapabilities();
    if (requestId !== analyzerRequestIdRef.current) {
      return;
    }
    setAnalyzers(loaded.options);
    setAnalyzersLoadState(loaded.state);
    setAnalyzersLoadError(loaded.errorMessage);
  };

  const defaultModel = useMemo(
    () => models.find((item) => item.id === defaultModelId) ?? null,
    [defaultModelId, models],
  );
  const orphanSavedModel = findUnregisteredEmbeddingModel(models, [defaultModelId]);

  const taskLookupCurrent = activeTaskLookup.resourceId === resource.id;
  const activeTask = taskLookupCurrent ? activeTaskLookup.task : null;
  const taskStatusPending =
    !readOnly && canViewTasks && (!taskLookupCurrent || activeTaskLookup.status !== "ready");
  const activeTaskLocked = isActiveBuildTask(activeTask);
  const actionsLocked = readOnly || taskStatusPending || activeTaskLocked || saving;
  const streamingActive = activeTask?.mode === "streaming" && isActiveBuildTask(activeTask);
  const featureConfigFieldNames = useMemo(
    () =>
      new Set(
        schema.filter((field) => isFeatureConfigField(field.type)).map((field) => field.name),
      ),
    [schema],
  );
  const nativeVectorFieldNames = useMemo(
    () =>
      new Set(
        schema
          .filter((field) => isNativeIndexVectorField(resource.category, field))
          .map((field) => field.name),
      ),
    [resource.category, schema],
  );
  const eligibleEmbeddingModelGroups = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(fieldEmbeddingModelGroups).filter(
          ([field]) => featureConfigFieldNames.has(field) || nativeVectorFieldNames.has(field),
        ),
      ),
    [featureConfigFieldNames, fieldEmbeddingModelGroups, nativeVectorFieldNames],
  );
  const eligibleKeywordGroups = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(fieldKeywordGroups).filter(([field]) => featureConfigFieldNames.has(field)),
      ),
    [featureConfigFieldNames, fieldKeywordGroups],
  );
  const eligibleFulltextAnalyzerGroups = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(fieldFulltextAnalyzerGroups).filter(([field]) =>
          featureConfigFieldNames.has(field),
        ),
      ),
    [featureConfigFieldNames, fieldFulltextAnalyzerGroups],
  );
  const embeddingFields = useMemo(
    () =>
      Object.keys(eligibleEmbeddingModelGroups).filter(
        (field) => (eligibleEmbeddingModelGroups[field]?.length ?? 0) > 0,
      ),
    [eligibleEmbeddingModelGroups],
  );
  const embeddingModelSelections = useMemo(() => {
    const selections = Object.entries(eligibleEmbeddingModelGroups).flatMap(([field, groups]) => {
      const modelIds = groups.map((feature) => feature.value?.trim() ?? "");
      if (nativeVectorFieldNames.has(field)) {
        return modelIds.map((modelId) => modelId || defaultModelId?.trim() || "").filter(Boolean);
      }
      return modelIds;
    });
    for (const field of schema) {
      if (nativeVectorFieldNames.has(field.name)) {
        continue;
      }
      for (const feature of field.features ?? []) {
        if (feature.featureType !== "vector") {
          continue;
        }
        const retainsVectorOwner = feature.refProperty
          ? feature.refProperty === field.name
          : !featureConfigFieldNames.has(field.name);
        if (retainsVectorOwner) {
          const modelId = feature.config?.embedding_model;
          selections.push(typeof modelId === "string" ? modelId.trim() : "");
        }
      }
    }
    return selections;
  }, [
    defaultModelId,
    eligibleEmbeddingModelGroups,
    featureConfigFieldNames,
    nativeVectorFieldNames,
    schema,
  ]);
  const hasEmbeddingFeatures = embeddingModelSelections.length > 0;
  const fulltextFields = useMemo(
    () =>
      Object.keys(eligibleFulltextAnalyzerGroups).filter(
        (field) => (eligibleFulltextAnalyzerGroups[field]?.length ?? 0) > 0,
      ),
    [eligibleFulltextAnalyzerGroups],
  );
  const configurableFulltextAnalyzerGroups = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(eligibleFulltextAnalyzerGroups).map(([field, groups]) => [
          field,
          groups.filter((feature) => !feature.isSourceFeature),
        ]),
      ),
    [eligibleFulltextAnalyzerGroups],
  );
  const fulltextAnalyzerOverrides = useMemo(
    () =>
      Object.entries(configurableFulltextAnalyzerGroups).flatMap(([field, groups]) =>
        groups
          .map((feature) => feature.value?.trim())
          .filter((analyzer): analyzer is string => Boolean(analyzer))
          .map((analyzer) => `${field}: ${analyzer}`),
      ),
    [configurableFulltextAnalyzerGroups],
  );
  const effectiveFulltextAnalyzers = useMemo(
    () =>
      resolveFulltextAnalyzers(
        Object.values(configurableFulltextAnalyzerGroups).flatMap((groups) =>
          groups.map((feature) => feature.value),
        ),
        defaultFulltextAnalyzer,
      ),
    [configurableFulltextAnalyzerGroups, defaultFulltextAnalyzer],
  );
  const hasConfiguredAnalyzer = effectiveFulltextAnalyzers.length > 0;
  const unavailableSavedAnalyzers = useMemo(
    () => findUnavailableAnalyzers(analyzers, effectiveFulltextAnalyzers),
    [analyzers, effectiveFulltextAnalyzers],
  );
  const duplicateUnsupportedFeatureTypes = useMemo(() => {
    const duplicates: string[] = [];
    for (const [field, groups] of Object.entries(eligibleKeywordGroups)) {
      if (groups.filter((feature) => !feature.isSourceFeature).length > 1) {
        duplicates.push(`${field}: keyword`);
      }
    }
    for (const [field, groups] of Object.entries(eligibleEmbeddingModelGroups)) {
      if (groups.length > 1) {
        duplicates.push(`${field}: vector`);
      }
    }
    for (const [field, groups] of Object.entries(configurableFulltextAnalyzerGroups)) {
      if (groups.length > 1) {
        duplicates.push(`${field}: fulltext`);
      }
    }
    return duplicates;
  }, [configurableFulltextAnalyzerGroups, eligibleEmbeddingModelGroups, eligibleKeywordGroups]);
  const duplicateFeatureNames = useMemo(() => {
    const namesByField = new Map<string, string[]>();
    const collectNames = (
      kind: FeatureKind,
      groupsByField: Record<string, ResourceFeatureDraft[]>,
    ) => {
      for (const [field, groups] of Object.entries(groupsByField)) {
        const names = namesByField.get(field) ?? [];
        groups.forEach((feature, index) => {
          names.push(feature.name?.trim() || defaultFeatureNameOf(kind, index));
        });
        namesByField.set(field, names);
      }
    };

    collectNames("keyword", eligibleKeywordGroups);
    collectNames("fulltext", eligibleFulltextAnalyzerGroups);
    collectNames("embedding", eligibleEmbeddingModelGroups);

    return Array.from(namesByField.entries()).flatMap(([field, names]) => {
      const seen = new Set<string>();
      const duplicates = new Set<string>();
      for (const name of names) {
        if (seen.has(name)) {
          duplicates.add(name);
        }
        seen.add(name);
      }
      return Array.from(duplicates, (name) => `${field}: ${name}`);
    });
  }, [eligibleEmbeddingModelGroups, eligibleFulltextAnalyzerGroups, eligibleKeywordGroups]);
  const qualifiedFeatureNames = useMemo(() => {
    const qualified: string[] = [];
    for (const groupsByField of [
      eligibleKeywordGroups,
      eligibleFulltextAnalyzerGroups,
      eligibleEmbeddingModelGroups,
    ]) {
      for (const [field, groups] of Object.entries(groupsByField)) {
        for (const feature of groups) {
          const name = feature.name?.trim() ?? "";
          if (name.startsWith(`${field}.`)) {
            qualified.push(`${field}: ${name}`);
          }
        }
      }
    }
    return qualified;
  }, [eligibleEmbeddingModelGroups, eligibleFulltextAnalyzerGroups, eligibleKeywordGroups]);
  const keyFieldValidators = useMemo(() => buildKeyFieldValidators(resource), [resource]);
  const invalidSavedPrimaryKeyFields = useMemo(
    () =>
      supportsBuild ? invalidKeyFields(schema, primaryKeyFields, keyFieldValidators.primary) : [],
    [primaryKeyFields, schema, supportsBuild, keyFieldValidators],
  );
  const invalidSavedIncrementalFields = useMemo(
    () =>
      supportsIncrementalKey
        ? invalidKeyFields(schema, incrementalFields, keyFieldValidators.incremental)
        : [],
    [incrementalFields, schema, supportsIncrementalKey, keyFieldValidators],
  );

  const getFormValidationError = (includeCapabilityState = true): string | null => {
    const invalidKeyFields = [...invalidSavedPrimaryKeyFields, ...invalidSavedIncrementalFields];
    if (invalidKeyFields.length > 0) {
      return t("dataCatalog.build.invalidKeyFields", { fields: invalidKeyFields.join(", ") });
    }
    if (duplicateUnsupportedFeatureTypes.length > 0) {
      return t("dataCatalog.build.duplicateFeatureTypeUnsupported", {
        features: duplicateUnsupportedFeatureTypes.join(", "),
      });
    }
    if (duplicateFeatureNames.length > 0) {
      return t("dataCatalog.build.duplicateFeatureNames", {
        features: duplicateFeatureNames.join(", "),
      });
    }
    if (qualifiedFeatureNames.length > 0) {
      return t("dataCatalog.build.featureNameMustBeRelative", {
        features: qualifiedFeatureNames.join(", "),
      });
    }
    const keywordDefault = Number(defaultKeywordIgnoreAbove);
    if (
      !Number.isSafeInteger(keywordDefault) ||
      keywordDefault < MIN_KEYWORD_IGNORE_ABOVE ||
      keywordDefault > MAX_KEYWORD_IGNORE_ABOVE
    ) {
      return t("dataCatalog.build.defaultKeywordIgnoreAboveInvalid");
    }
    for (const groups of isNativeIndex ? [] : Object.values(eligibleKeywordGroups)) {
      for (const feature of groups) {
        if (!feature.value?.trim()) {
          continue;
        }
        const ignoreAbove = Number(feature.value);
        if (
          !Number.isSafeInteger(ignoreAbove) ||
          ignoreAbove < MIN_KEYWORD_IGNORE_ABOVE ||
          ignoreAbove > MAX_KEYWORD_IGNORE_ABOVE
        ) {
          return t("dataCatalog.build.keywordIgnoreAboveInvalid");
        }
      }
    }
    const hasKeywordFeature = Object.values(eligibleKeywordGroups).some(
      (groups) => groups.length > 0,
    );
    const requiresSearchFeatures =
      !isNativeIndex &&
      (!supportsBuild ||
        supportsIncrementalKey ||
        schema.some((field) => isFeatureConfigField(field.type)));
    if (
      requiresSearchFeatures &&
      !hasKeywordFeature &&
      !hasEmbeddingFeatures &&
      fulltextFields.length === 0
    ) {
      return t("dataCatalog.build.fieldsRequired");
    }
    if (embeddingModelSelections.includes("") && !defaultModelId?.trim()) {
      return t("dataCatalog.build.modelRequired");
    }
    if (!includeCapabilityState) {
      return null;
    }
    if (hasConfiguredAnalyzer) {
      const analyzerError = getAnalyzerCapabilitiesError(
        t,
        analyzersLoadState,
        analyzersLoadError,
        unavailableSavedAnalyzers,
      );
      if (analyzerError) return analyzerError;
    }
    if (hasEmbeddingFeatures) {
      if (modelsLoadState === "loading" || modelsLoadState === "idle") {
        return t("dataCatalog.build.modelsLoading");
      }
      if (modelsLoadState === "error") {
        return t("dataCatalog.build.modelsLoadError", {
          message: modelsLoadError ?? t("dataCatalog.build.modelsLoadErrorFallback"),
        });
      }
      if (modelsLoadState === "empty" || models.length === 0) {
        return t("dataCatalog.build.noModels");
      }
      const unavailableModel = findUnregisteredEmbeddingModel(
        models,
        embeddingModelSelections.map((modelId) => modelId || defaultModelId),
      );
      if (unavailableModel) {
        return t("dataCatalog.build.savedModelUnavailable", { model: unavailableModel });
      }
    }
    return null;
  };

  const validateForm = () => {
    const validationError = getFormValidationError();
    if (validationError) {
      setError({ description: validationError });
      return false;
    }
    return true;
  };

  const saveConfig = async () => {
    if (saving || !validateForm()) {
      return;
    }
    if (actionsLocked) {
      if (!readOnly) {
        setError({
          description: taskStatusPending
            ? t("dataCatalog.resourceWorkspace.taskStatusUnavailable")
            : streamingActive
              ? t("dataCatalog.build.streamingActiveLocked")
              : t("dataCatalog.build.activeTaskLocked"),
        });
      }
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const detail = formResource.current;
      // Full builds can already use these features. Preserve the persisted config on an unchanged save.
      const preserveSavedConfig =
        !dirty &&
        supportsBuild &&
        !supportsIncrementalKey &&
        !detail.indexConfig?.incrementalFields?.length &&
        hasPersistedBuildFeatures(detail, false);
      const { schema: nextSchema, indexConfig } = applyIndexFormToSchema(
        detail.schema,
        {
          defaultKeywordIgnoreAbove: Number(defaultKeywordIgnoreAbove),
          primaryKeyFields: supportsBuild ? primaryKeyFields : [],
          incrementalFields: supportsIncrementalKey ? incrementalFields : [],
          embeddingFields,
          embeddingModel: defaultModelId ?? "",
          fieldEmbeddingModels: {},
          fieldEmbeddingModelGroups: eligibleEmbeddingModelGroups,
          fieldKeywordGroups: eligibleKeywordGroups,
          fieldFulltextAnalyzers: {},
          fieldFulltextAnalyzerGroups: eligibleFulltextAnalyzerGroups,
          fulltextFields,
          fulltextAnalyzer: defaultFulltextAnalyzer,
        },
        // Managed builds resolve the resource default on the server. Dataset mappings read field config.
        { category: detail.category, materializeDefaultFulltextAnalyzer: !supportsBuild },
      );
      const savedIndexKeys = detail.category === "index" ? detail.indexConfig : undefined;
      const nextIndexConfig = {
        ...indexConfig,
        primaryKeyFields: supportsBuild
          ? indexConfig.primaryKeyFields
          : savedIndexKeys?.primaryKeyFields,
        incrementalFields: supportsIncrementalKey
          ? indexConfig.incrementalFields
          : savedIndexKeys?.incrementalFields,
      };
      const definition = detail.logicalViewDefinition;
      const schemaToSave = preserveSavedConfig ? detail.schema : nextSchema;

      const input: ResourceUpdateInput = {
        catalogId: detail.catalogId,
        category: detail.category,
        description: detail.description,
        enabled: detail.enabled ?? true,
        expectedUpdateTime: detail.expectedUpdateTime,
        name: detail.name,
        tags: detail.tags ?? [],
        sourceIdentifier: detail.sourceIdentifier,
        schema: schemaToSave,
        indexConfig: preserveSavedConfig ? detail.indexConfig : nextIndexConfig,
        ...(definition && detail.category === "logical_view" && supportsIndexBuild(detail, "full")
          ? { logicalViewDefinition: definition }
          : {}),
      };
      const loadPublishedVersion =
        detail.category === "api" ? getPublishedIndexVersion : getCatalogPublishedIndexVersion;
      const saved = await updateCatalogResource(detail.id, input, { skipErrorToast: true }).catch(
        async (error: unknown) => {
          if (
            !loadPublishedVersion ||
            !supportsIndexBuild(detail, "full") ||
            extractRequestStatus(error) !== 409 ||
            extractRequestErrorDetails(error).code !== "VegaBackend.Resource.UpdateConflict"
          ) {
            throw error;
          }

          const expectedUpdateTime = await loadPublishedVersion(detail).catch(() => undefined);
          if (expectedUpdateTime === undefined || formResource.current !== detail) throw error;

          return updateCatalogResource(
            detail.id,
            { ...input, expectedUpdateTime },
            { skipErrorToast: true },
          );
        },
      );

      if (formResource.current === detail) {
        if (saved) {
          hydrateFromResource(saved);
        } else {
          setSchema(schemaToSave);
          setDirty(false);
        }
      }
      message.success(t("dataCatalog.build.saveConfigSuccess"));
      await onSaved?.();
    } catch (persistError) {
      const backendError = extractRequestErrorDetails(persistError);
      const { code, description } = backendError;
      let errorMessage = description;
      if (extractRequestStatus(persistError) === 409) {
        let key = "configConflict";
        if (
          code === "VegaBackend.BuildTask.Exist" ||
          code === "VegaBackend.BuildTask.HasRunningExecution"
        ) {
          key = "activeTaskLocked";
        } else if (code === "VegaBackend.Resource.UpdateConflict") {
          key = "resourceUpdateConflict";
        } else if (
          resource.category === "dataset" &&
          code === "VegaBackend.InvalidParameter.RequestBody"
        ) {
          // The Resource update contract uses this 409 code for Dataset index/analyzer rebuild guards.
          key = "datasetRebuildRequired";
        }
        errorMessage = t(`dataCatalog.build.${key}`);
      }
      setError({
        ...backendError,
        description: errorMessage,
        details:
          errorMessage === description || description === code
            ? backendError.details
            : [...new Set([description, backendError.details].filter(Boolean))].join("\n"),
      });
      void message.error(errorMessage);
    } finally {
      setSaving(false);
    }
  };

  const primaryKeyOptions = useMemo(
    () =>
      schema.filter(keyFieldValidators.primary).map((field) => ({
        label: <FieldIdentity field={field} layout="inline" name={field.name} showNameWhenSame />,
        searchText: `${field.displayName ?? ""} ${field.name} ${field.type}`,
        value: field.name,
      })),
    [schema, keyFieldValidators],
  );
  const incrementalFieldOptions = useMemo(
    () =>
      schema.filter(keyFieldValidators.incremental).map((field) => ({
        label: <FieldIdentity field={field} layout="inline" name={field.name} showNameWhenSame />,
        searchText: `${field.displayName ?? ""} ${field.name} ${field.type}`,
        value: field.name,
      })),
    [schema, keyFieldValidators],
  );

  const removeInvalidKeyFields = () => {
    if (actionsLocked) {
      return;
    }
    const invalidPrimary = new Set(invalidSavedPrimaryKeyFields);
    const invalidIncremental = new Set(invalidSavedIncrementalFields);
    setPrimaryKeyFields((current) => current.filter((field) => !invalidPrimary.has(field)));
    setIncrementalFields((current) => current.filter((field) => !invalidIncremental.has(field)));
    markDirty();
  };

  const cx = (...parts: Array<string | false | undefined>) => parts.filter(Boolean).join(" ");

  const noModels =
    modelsLoadState === "empty" || (modelsLoadState === "ready" && models.length === 0);
  const modelsLoadFailed = modelsLoadState === "error";
  const modelsLoading = modelsLoadState === "loading" || modelsLoadState === "idle";
  const embeddingBlocked = noModels || modelsLoadFailed || modelsLoading;
  const analyzersLoading = analyzersLoadState === "loading" || analyzersLoadState === "idle";
  const analyzersLoadFailed = analyzersLoadState === "error";
  const analyzerSelectionDisabled =
    analyzersLoading || analyzersLoadFailed || analyzersLoadState === "empty";
  const analyzerBlocked = analyzerSelectionDisabled || unavailableSavedAnalyzers.length > 0;
  const embeddingSelectionDisabledReason = modelsLoading
    ? t("dataCatalog.build.modelsLoading")
    : modelsLoadFailed
      ? t("dataCatalog.build.modelsLoadError", {
          message: modelsLoadError ?? t("dataCatalog.build.modelsLoadErrorFallback"),
        })
      : t("dataCatalog.build.noModels");
  const analyzerSelectionDisabledReason = analyzersLoading
    ? t("dataCatalog.build.analyzersLoading")
    : analyzersLoadFailed
      ? t("dataCatalog.build.analyzersLoadError", {
          message: analyzersLoadError ?? t("dataCatalog.build.analyzersLoadErrorFallback"),
        })
      : t("dataCatalog.build.analyzerSelectionUnavailable");
  const formValidationError = getFormValidationError();
  const configurationValidationError = getFormValidationError(false);
  const configurationIssues = [
    ...(supportsBuild && primaryKeyFields.length === 0
      ? [t("dataCatalog.build.primaryKeyRequired")]
      : []),
    ...(supportsBuild && !hasPersistedBuildFeatures({ schema }, false)
      ? [t("dataCatalog.build.saveMissingBuildFeatures")]
      : []),
    ...(configurationValidationError ? [configurationValidationError] : []),
  ];
  const decimalIssues = decimalBuildSchemaIssues({ ...resource, schema });
  const decimalReadinessError =
    decimalIssues.length > 0
      ? t("dataCatalog.build.decimalSchemaUnsupported", {
          fields: decimalIssues
            .map(
              (field) =>
                `${field.name} (${field.type}${field.originalType ? `; ${field.originalType}` : ""})`,
            )
            .join(", "),
        })
      : null;
  const buildReadinessIssues = [
    ...(decimalReadinessError ? [decimalReadinessError] : []),
    ...configurationIssues,
    ...(formValidationError && !configurationIssues.includes(formValidationError)
      ? [formValidationError]
      : []),
  ];
  const canBuild = buildReadinessIssues.length === 0;
  const capabilityCheckPending =
    decimalIssues.length === 0 &&
    configurationIssues.length === 0 &&
    ((hasConfiguredAnalyzer && analyzersLoading) || (hasEmbeddingFeatures && modelsLoading));
  const summaryFieldLabel = (fieldName: string) => {
    const field = schema.find((item) => item.name === fieldName);
    const displayName = field?.displayName?.trim();
    return displayName && displayName !== fieldName ? `${displayName}（${fieldName}）` : fieldName;
  };
  const fullFieldSummary = (fields: string[]) => fields.map(summaryFieldLabel).join(", ");
  const renderKeyFieldSummary = (fieldNames: string[]) => {
    if (fieldNames.length === 0) return <b>{t("dataCatalog.build.notConfigured")}</b>;
    return (
      <div className={formStyles.configMetricFields} title={fullFieldSummary(fieldNames)}>
        {fieldNames.slice(0, 2).map((name) => {
          const field = schema.find((item) => item.name === name);
          return (
            <span className={formStyles.configMetricField} key={name}>
              {field ? (
                <FieldIdentity field={field} layout="inline" name={name} showNameWhenSame />
              ) : (
                name
              )}
            </span>
          );
        })}
        {fieldNames.length > 2 ? (
          <span className={formStyles.configMetricMore}>+{fieldNames.length - 2}</span>
        ) : null}
      </div>
    );
  };
  const featureField = schema.find((field) => field.name === featureFieldName);
  const configuresNativeVector = Boolean(
    featureField && nativeVectorFieldNames.has(featureField.name),
  );
  const nativeVectorDimension = featureField?.attributes?.dimension;
  const nativeVectorModelOption = defaultModelId?.trim()
    ? inheritModelOption
    : { value: INHERIT_VALUE, label: t("dataCatalog.build.nativeVectorNumericOnly") };
  const selectedEmbeddingGroups = featureField
    ? (eligibleEmbeddingModelGroups[featureField.name] ?? [])
    : [];
  const selectedKeywordGroups = featureField
    ? (eligibleKeywordGroups[featureField.name] ?? [])
    : [];
  const selectedFulltextGroups = featureField
    ? (eligibleFulltextAnalyzerGroups[featureField.name] ?? [])
    : [];
  const normalizeFeatureDrafts = (kind: FeatureKind, groups: ResourceFeatureDraft[]) => {
    return coerceFeatureDrafts(kind, groups);
  };
  const updateFeatureGroups = (
    kind: FeatureKind,
    fieldName: string,
    nextGroups: ResourceFeatureDraft[],
  ) => {
    if (actionsLocked) {
      return;
    }
    const setter =
      kind === "embedding"
        ? setFieldEmbeddingModelGroups
        : kind === "keyword"
          ? setFieldKeywordGroups
          : setFieldFulltextAnalyzerGroups;
    setter((current) => {
      const next = { ...current };
      const limited = normalizeFeatureDrafts(kind, nextGroups);
      if (limited.length === 0) {
        delete next[fieldName];
      } else {
        next[fieldName] = limited;
      }
      return next;
    });
    markDirty();
  };
  const featureCountOf = (fieldName: string) =>
    (eligibleKeywordGroups[fieldName]?.length ?? 0) +
    (eligibleEmbeddingModelGroups[fieldName]?.length ?? 0) +
    (eligibleFulltextAnalyzerGroups[fieldName]?.length ?? 0);
  const featureSummaryOf = (fieldName: string) => ({
    embedding: eligibleEmbeddingModelGroups[fieldName]?.length ?? 0,
    fulltext: eligibleFulltextAnalyzerGroups[fieldName]?.length ?? 0,
    keyword: eligibleKeywordGroups[fieldName]?.length ?? 0,
  });
  const renderFeatureRows = (
    kind: FeatureKind,
    title: string,
    groups: ResourceFeatureDraft[],
    options: Array<{ label: string; value: string }>,
    disabled = false,
    required = false,
  ) => {
    if (!featureField) {
      return null;
    }
    const isEmbedding = kind === "embedding";
    const isKeyword = kind === "keyword";
    const isNativeTextFeature = isNativeIndex && !isEmbedding;
    const featureNameEditable =
      (isKeyword && isTextType(featureField.type)) ||
      (kind === "fulltext" && !isTextType(featureField.type));
    const valueLabel = isKeyword
      ? t("dataCatalog.build.keywordIgnoreAbove")
      : isEmbedding
        ? t("dataCatalog.build.fieldEmbeddingModel")
        : t("dataCatalog.build.fieldFulltextAnalyzer");
    const selectOptions = [isEmbedding ? inheritModelOption : inheritAnalyzerOption, ...options];
    const disabledReason = isNativeTextFeature
      ? t("dataCatalog.build.nativeTextFeatureReadOnly")
      : !disabled
        ? ""
        : isEmbedding
          ? embeddingSelectionDisabledReason
          : !isTextField(featureField.type)
            ? t("dataCatalog.build.fulltextTypeHint")
            : analyzerSelectionDisabledReason;
    const addFeature = () => {
      updateFeatureGroups(kind, featureField.name, [
        ...groups,
        {
          description: "",
          isDefault: groups.length === 0,
          name: defaultFeatureNameOf(kind, groups.length),
          value: "",
        },
      ]);
    };
    return (
      <div
        className={cx(
          formStyles.featureSection,
          groups.length > 0 && formStyles.featureSectionActive,
        )}
        data-feature-type={kind}
      >
        <div className={formStyles.featureSectionHead}>
          <div>
            <div className={formStyles.featureSectionTitle}>
              {title}
              <span className={formStyles.featureStatus}>
                {groups.length > 0
                  ? t("dataCatalog.build.featureConfiguredCount")
                  : t("dataCatalog.build.featureNotEnabled")}
              </span>
            </div>
            <div className={formStyles.fieldHint}>
              {groups.length > 0 && !isNativeTextFeature
                ? t("dataCatalog.build.featureGroupHint")
                : disabledReason || t("dataCatalog.build.featureEnableHint")}
            </div>
          </div>
          {!readOnly ? (
            <AppButton
              disabled={disabled || groups.length > 0}
              onClick={addFeature}
              size="small"
              type={groups.length === 0 ? "primary" : "default"}
            >
              {t("dataCatalog.build.addFeature")}
            </AppButton>
          ) : null}
        </div>
        {groups.length === 0 ? (
          <div className={formStyles.featureEmpty}>
            <span>{t("dataCatalog.build.featureEmpty", { feature: title })}</span>
          </div>
        ) : (
          <div className={formStyles.featureRows}>
            <div className={formStyles.featureRowsHead}>
              <span>{t("dataCatalog.build.defaultFeature")}</span>
              <span>{valueLabel}</span>
              <span>{t("dataCatalog.build.featureNameLabel")}</span>
              <span>{t("dataCatalog.build.featureDescriptionLabel")}</span>
              <span />
            </div>
            {groups.map((feature, index) => (
              <div className={formStyles.featureRow} key={`${kind}-${index}`}>
                <div className={formStyles.featureIndex}>
                  <label className={formStyles.featureDefaultChoice}>
                    <input
                      checked={Boolean(feature.isDefault)}
                      disabled={disabled}
                      name={`${kind}-${featureField.name}-default`}
                      onChange={() => {
                        updateFeatureGroups(
                          kind,
                          featureField.name,
                          groups.map((item, cursor) => ({
                            ...item,
                            isDefault: cursor === index,
                          })),
                        );
                      }}
                      type="radio"
                    />
                  </label>
                </div>
                <div className={formStyles.featureEditGrid}>
                  {isKeyword ? (
                    <Input
                      disabled={disabled}
                      max={MAX_KEYWORD_IGNORE_ABOVE}
                      min={MIN_KEYWORD_IGNORE_ABOVE}
                      onChange={(event) => {
                        const copy = [...groups];
                        copy[index] = { ...feature, value: event.target.value };
                        updateFeatureGroups(kind, featureField.name, copy);
                      }}
                      placeholder={
                        isNativeTextFeature
                          ? undefined
                          : defaultKeywordIgnoreAbove.trim()
                            ? t("dataCatalog.build.inheritDefaultWithValue", {
                                value: defaultKeywordIgnoreAbove,
                              })
                            : t("dataCatalog.build.inheritDefaultMissing")
                      }
                      step={1}
                      type="number"
                      value={feature.value}
                    />
                  ) : (
                    <Select
                      disabled={disabled}
                      onChange={(nextValue) => {
                        const copy = [...groups];
                        copy[index] = {
                          ...feature,
                          value: nextValue === INHERIT_VALUE ? "" : nextValue,
                        };
                        updateFeatureGroups(kind, featureField.name, copy);
                      }}
                      options={selectOptions}
                      value={feature.value || (isNativeTextFeature ? undefined : INHERIT_VALUE)}
                    />
                  )}
                  <Tooltip
                    title={
                      !featureNameEditable ? t("dataCatalog.build.fixedFeatureNameHint") : undefined
                    }
                  >
                    <span>
                      <Input
                        disabled={disabled || !featureNameEditable}
                        onChange={(event) => {
                          const copy = [...groups];
                          copy[index] = { ...feature, name: event.target.value };
                          updateFeatureGroups(kind, featureField.name, copy);
                        }}
                        placeholder={t("dataCatalog.build.featureNamePlaceholder")}
                        value={feature.name}
                      />
                    </span>
                  </Tooltip>
                  <Input
                    disabled={disabled}
                    onChange={(event) => {
                      const copy = [...groups];
                      copy[index] = { ...feature, description: event.target.value };
                      updateFeatureGroups(kind, featureField.name, copy);
                    }}
                    placeholder={t("dataCatalog.build.featureDescriptionPlaceholder")}
                    value={feature.description}
                  />
                </div>
                {!readOnly ? (
                  <AppButton
                    disabled={disabled || required}
                    onClick={() => {
                      updateFeatureGroups(
                        kind,
                        featureField.name,
                        groups.filter((_, cursor) => cursor !== index),
                      );
                    }}
                    size="small"
                    title={
                      required
                        ? t(
                            isKeyword
                              ? "dataCatalog.build.keywordRequiredHint"
                              : "dataCatalog.build.fulltextRequiredHint",
                          )
                        : undefined
                    }
                    type="link"
                  >
                    {t("common.remove")}
                  </AppButton>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  if (!active) {
    return null;
  }

  return (
    <div className={formStyles.formCard}>
      {streamingActive ? (
        <Alert message={t("dataCatalog.build.streamingActiveLocked")} showIcon type="warning" />
      ) : null}
      {!streamingActive && activeTaskLocked ? (
        <Alert message={t("dataCatalog.build.activeTaskLocked")} showIcon type="warning" />
      ) : null}
      {taskLookupCurrent && activeTaskLookup.status === "error" && !readOnly && canViewTasks ? (
        <Alert
          message={t("dataCatalog.resourceWorkspace.taskStatusUnavailable")}
          showIcon
          type="warning"
        />
      ) : null}
      {hasConfiguredAnalyzer && analyzersLoading ? (
        <Alert message={t("dataCatalog.build.analyzersLoading")} showIcon type="info" />
      ) : hasConfiguredAnalyzer && analyzersLoadFailed ? (
        <Alert
          description={t("dataCatalog.resourceWorkspace.loadErrorRefreshHint")}
          message={t("dataCatalog.build.analyzersLoadError", {
            message: analyzersLoadError ?? t("dataCatalog.build.analyzersLoadErrorFallback"),
          })}
          showIcon
          type="error"
        />
      ) : hasConfiguredAnalyzer && analyzersLoadState === "empty" ? (
        <Alert message={t("dataCatalog.build.noAnalyzers")} showIcon type="error" />
      ) : unavailableSavedAnalyzers.length > 0 ? (
        <Alert
          message={t("dataCatalog.build.savedAnalyzerUnavailable", {
            analyzers: unavailableSavedAnalyzers.join(", "),
          })}
          showIcon
          type="error"
        />
      ) : duplicateUnsupportedFeatureTypes.length > 0 ? (
        <Alert
          message={t("dataCatalog.build.duplicateFeatureTypeUnsupported", {
            features: duplicateUnsupportedFeatureTypes.join(", "),
          })}
          showIcon
          type="error"
        />
      ) : duplicateFeatureNames.length > 0 ? (
        <Alert
          message={t("dataCatalog.build.duplicateFeatureNames", {
            features: duplicateFeatureNames.join(", "),
          })}
          showIcon
          type="error"
        />
      ) : qualifiedFeatureNames.length > 0 ? (
        <Alert
          message={t("dataCatalog.build.featureNameMustBeRelative", {
            features: qualifiedFeatureNames.join(", "),
          })}
          showIcon
          type="error"
        />
      ) : null}
      {invalidSavedPrimaryKeyFields.length + invalidSavedIncrementalFields.length > 0 ? (
        <Alert
          action={
            !readOnly ? (
              <AppButton
                disabled={actionsLocked}
                onClick={removeInvalidKeyFields}
                size="small"
                type="link"
              >
                {t("dataCatalog.build.removeInvalidKeyFields")}
              </AppButton>
            ) : undefined
          }
          message={t("dataCatalog.build.invalidKeyFields", {
            fields: [...invalidSavedPrimaryKeyFields, ...invalidSavedIncrementalFields].join(", "),
          })}
          showIcon
          type="warning"
        />
      ) : null}

      <div>
        {supportsBuild ? (
          <div
            className={cx(
              formStyles.configOverview,
              (hideBuildControls || !supportsIncrementalKey) && formStyles.configOverviewTwoColumns,
            )}
          >
            <div className={formStyles.configMetric}>
              <span>{t("dataCatalog.build.rolePrimaryKey")}</span>
              {renderKeyFieldSummary(primaryKeyFields)}
            </div>
            {supportsIncrementalKey ? (
              <div className={formStyles.configMetric}>
                <span>{t("dataCatalog.build.roleIncrementalKey")}</span>
                {renderKeyFieldSummary(incrementalFields)}
              </div>
            ) : null}
            {!hideBuildControls ? (
              <div className={formStyles.configMetric}>
                <span>{t("dataCatalog.build.configCanBuild")}</span>
                <b>
                  {capabilityCheckPending
                    ? t("dataCatalog.build.configChecking")
                    : canBuild
                      ? t("dataCatalog.build.configCanBuildYes")
                      : t("dataCatalog.build.configCannotBuild")}
                </b>
                {!canBuild ? (
                  <small
                    className={formStyles.configMetricHint}
                    title={buildReadinessIssues.join(" · ")}
                  >
                    {buildReadinessIssues.join(" · ")}
                  </small>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        <div className={formStyles.resourceDefaults}>
          <div className={formStyles.resourceDefaultsHead}>
            <div>
              <div className={formStyles.resourceDefaultsTitle}>
                {t("dataCatalog.build.resourceDefaultsTitle")}
              </div>
              <div className={formStyles.fieldHint}>
                {t("dataCatalog.build.resourceDefaultsHint")}
              </div>
            </div>
          </div>
          <div
            className={cx(
              formStyles.resourceDefaultsGrid,
              formStyles.resourceDefaultsGridThreeColumns,
            )}
          >
            <div className={formStyles.resourceDefaultItem}>
              <div className={formStyles.resourceDefaultItemHead}>
                <span>{t("dataCatalog.build.defaultKeywordIgnoreAbove")}</span>
              </div>
              <Input
                disabled={actionsLocked}
                max={MAX_KEYWORD_IGNORE_ABOVE}
                min={MIN_KEYWORD_IGNORE_ABOVE}
                onChange={(event) => {
                  setDefaultKeywordIgnoreAbove(event.target.value);
                  markDirty();
                }}
                step={1}
                type="number"
                value={defaultKeywordIgnoreAbove}
              />
              <div className={formStyles.fieldHint}>
                {t("dataCatalog.build.defaultKeywordIgnoreAboveHint")}
              </div>
            </div>
            <div className={formStyles.resourceDefaultItem}>
              <div className={formStyles.resourceDefaultItemHead}>
                <span>{t("dataCatalog.build.defaultFulltextAnalyzer")}</span>
              </div>
              <Select
                allowClear
                disabled={actionsLocked || analyzerSelectionDisabled}
                onChange={(value) => {
                  setDefaultFulltextAnalyzer(value ?? "");
                  markDirty();
                }}
                options={analyzerOptions}
                placeholder={t(
                  fulltextFields.length > 0
                    ? "dataCatalog.build.fulltextAnalyzerIndexDefault"
                    : "dataCatalog.build.defaultFulltextAnalyzer",
                )}
                style={{ width: "100%" }}
                value={defaultFulltextAnalyzer || undefined}
              />
              <div className={formStyles.fieldHint}>
                {t("dataCatalog.build.fulltextAnalyzerHint")}
              </div>
              <div className={formStyles.fieldHint}>
                {t("dataCatalog.build.fulltextAnalyzerEnglishHint")}
              </div>
              {fulltextFields.length > 0 && analyzersLoadState === "ready" ? (
                <div className={formStyles.fieldHint}>
                  {enabledChineseAnalyzers.length > 0
                    ? t("dataCatalog.build.fulltextChineseAnalyzerAvailableHint", {
                        analyzers: enabledChineseAnalyzers.join(", "),
                      })
                    : t("dataCatalog.build.fulltextChineseAnalyzerUnavailableHint")}
                </div>
              ) : null}
              {analyzerSelectionDisabled ? (
                <div className={formStyles.fieldHint}>{analyzerSelectionDisabledReason}</div>
              ) : null}
              {fulltextAnalyzerOverrides.length > 0 ? (
                <Alert
                  message={t("dataCatalog.build.fulltextAnalyzerOverrides", {
                    overrides: fulltextAnalyzerOverrides.join(", "),
                  })}
                  showIcon
                  type="info"
                />
              ) : null}
            </div>
            <div className={formStyles.resourceDefaultItem}>
              <div className={formStyles.resourceDefaultItemHead}>
                <span>{t("dataCatalog.build.defaultEmbeddingModel")}</span>
              </div>
              {modelsLoading ? (
                <Select
                  disabled
                  loading
                  placeholder={t("dataCatalog.build.modelsLoading")}
                  style={{ width: "100%" }}
                />
              ) : modelsLoadFailed ? (
                <Alert
                  description={t("dataCatalog.resourceWorkspace.loadErrorRefreshHint")}
                  message={t("dataCatalog.build.modelsLoadError", {
                    message: modelsLoadError ?? t("dataCatalog.build.modelsLoadErrorFallback"),
                  })}
                  showIcon
                  type="error"
                />
              ) : noModels ? (
                <Alert
                  action={
                    <AppButton
                      onClick={() => {
                        void navigate("/model-resources/models");
                      }}
                      size="small"
                      type="link"
                    >
                      {t("dataCatalog.build.goConnectModel")}
                    </AppButton>
                  }
                  message={t("dataCatalog.build.noModels")}
                  showIcon
                  type="warning"
                />
              ) : (
                <>
                  <Tooltip
                    title={
                      defaultModel ? (
                        <span aria-hidden="true">
                          {modelOptions.find((option) => option.value === defaultModel.id)?.label}
                        </span>
                      ) : undefined
                    }
                    trigger={["hover", "focus"]}
                  >
                    <Select
                      allowClear
                      aria-label={t("dataCatalog.build.defaultEmbeddingModel")}
                      disabled={actionsLocked}
                      onChange={(value) => {
                        setDefaultModelId(value);
                        markDirty();
                      }}
                      options={modelOptions}
                      placeholder={t("dataCatalog.build.defaultEmbeddingModel")}
                      style={{ width: "100%" }}
                      value={defaultModelId}
                    />
                  </Tooltip>
                  {orphanSavedModel ? (
                    <Alert
                      message={t("dataCatalog.build.savedModelUnavailable", {
                        model: orphanSavedModel,
                      })}
                      showIcon
                      type="warning"
                    />
                  ) : null}
                </>
              )}
              <div className={formStyles.fieldHint}>
                {t("dataCatalog.build.defaultEmbeddingModelHint")}
              </div>
              <div className={formStyles.fieldHint}>
                {t("dataCatalog.build.defaultEmbeddingModelUsageHint")}
              </div>
            </div>
          </div>
        </div>
        {supportsBuild && !hideBuildControls ? (
          <div className={formStyles.resourceDefaults}>
            <div className={formStyles.resourceDefaultsHead}>
              <div>
                <div className={formStyles.resourceDefaultsTitle}>
                  {t(
                    supportsIncrementalKey
                      ? "dataCatalog.build.keyFields"
                      : "dataCatalog.build.rolePrimaryKey",
                  )}
                </div>
                {supportsIncrementalKey ? (
                  <div className={formStyles.fieldHint}>{t("dataCatalog.build.keyFieldsHint")}</div>
                ) : null}
              </div>
            </div>
            <div className={formStyles.resourceDefaultsGrid}>
              <label className={formStyles.resourceDefaultItem}>
                <span className={formStyles.resourceDefaultItemHead}>
                  {t("dataCatalog.build.rolePrimaryKey")}
                </span>
                <Select
                  disabled={actionsLocked}
                  mode="multiple"
                  onChange={(values) => {
                    setPrimaryKeyFields(values);
                    markDirty();
                  }}
                  options={primaryKeyOptions}
                  optionFilterProp="searchText"
                  placeholder={t("dataCatalog.build.primaryKeyFieldsPlaceholder")}
                  style={{ width: "100%" }}
                  value={primaryKeyFields}
                />
                <span className={formStyles.fieldHint}>
                  {t(
                    supportsIncrementalKey
                      ? "dataCatalog.build.primaryKeyFieldsHint"
                      : "dataCatalog.build.fullBuildPrimaryKeyFieldsHint",
                  )}
                </span>
              </label>
              {supportsIncrementalKey ? (
                <label className={formStyles.resourceDefaultItem}>
                  <span
                    className={formStyles.resourceDefaultItemHead}
                    id={`${incrementalFieldsId}-label`}
                  >
                    {t("dataCatalog.build.roleIncrementalKey")}
                  </span>
                  <Select
                    aria-describedby={`${incrementalFieldsId}-hint`}
                    aria-labelledby={`${incrementalFieldsId}-label`}
                    disabled={actionsLocked}
                    mode="multiple"
                    onChange={(values) => {
                      setIncrementalFields(values);
                      markDirty();
                    }}
                    options={incrementalFieldOptions}
                    optionFilterProp="searchText"
                    placeholder={t("dataCatalog.build.incrementalFieldsPlaceholder")}
                    style={{ width: "100%" }}
                    value={incrementalFields}
                  />
                  <span className={formStyles.fieldHint} id={`${incrementalFieldsId}-hint`}>
                    {t("dataCatalog.build.incrementalFieldsHint")}
                    {incrementalFields.length === 0 ? (
                      <>
                        {" "}
                        <span>{t("dataCatalog.build.fullBuildWithoutIncrementalKey")}</span>
                      </>
                    ) : null}
                  </span>
                </label>
              ) : null}
            </div>
          </div>
        ) : null}
        <div className={formStyles.resourceDefaults}>
          <div className={formStyles.resourceDefaultsHead}>
            <div>
              <div className={formStyles.resourceDefaultsTitle}>
                {t("dataCatalog.build.fieldFeatureConfig")}
              </div>
              <div className={formStyles.fieldHint}>
                {t("dataCatalog.build.fieldFeatureConfigHint")}
              </div>
            </div>
          </div>
          <div className={styles.fieldRoleCard}>
            {schemaLoading ? (
              <div className={styles.frtEmpty}>{t("dataCatalog.build.schemaLoading")}</div>
            ) : schema.length === 0 ? (
              <div className={styles.frtEmpty}>{t("dataCatalog.build.schemaEmpty")}</div>
            ) : (
              <>
                <div className={styles.frtBar}>
                  <span className={styles.frtStat}>
                    {t("dataCatalog.build.fieldCount", { count: schema.length })}
                  </span>
                  <span className={styles.frtSummary}>
                    <span className={styles.frtStat}>
                      <span className={cx(styles.frtDot, styles.frtDotFt)} />
                      {t("dataCatalog.build.roleKeyword")}
                      <b>{Object.keys(eligibleKeywordGroups).length}</b>
                    </span>
                    <span className={styles.frtStat}>
                      <span className={cx(styles.frtDot, styles.frtDotFt)} />
                      {t("dataCatalog.build.roleFulltext")}
                      <b>{fulltextFields.length}</b>
                    </span>
                    <span className={styles.frtStat}>
                      <span className={cx(styles.frtDot, styles.frtDotEmb)} />
                      {t("dataCatalog.build.roleEmbedding")}
                      <b>{embeddingFields.length}</b>
                    </span>
                  </span>
                </div>
                <div className={styles.frtScroll}>
                  <table className={styles.frtTable}>
                    <colgroup>
                      <col className={styles.frtNameCol} />
                      <col className={styles.frtDisplayCol} />
                      <col className={styles.frtTypeCol} />
                      <col className={styles.frtDescriptionCol} />
                      <col className={styles.frtActionWidthCol} />
                    </colgroup>
                    <thead>
                      <tr>
                        <th>{t("dataCatalog.resource.fieldName")}</th>
                        <th>{t("dataCatalog.resource.fieldDisplayName")}</th>
                        <th>{t("dataCatalog.resource.fieldType")}</th>
                        <th>{t("dataCatalog.resource.fieldDescription")}</th>
                        <th className={cx(styles.frtActionCol, formStyles.featureActionHead)}>
                          {t("common.actions")}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {pagedFeatureFields.map((field) => {
                        const canConfigureFeature =
                          featureConfigFieldNames.has(field.name) ||
                          nativeVectorFieldNames.has(field.name);
                        const rowActive = featureCountOf(field.name) > 0;
                        const featureSummary = featureSummaryOf(field.name);
                        return (
                          <tr
                            className={rowActive ? styles.frtRowActive : undefined}
                            key={field.name}
                          >
                            <td className={styles.frtField}>
                              <code>{field.name}</code>
                            </td>
                            <td className={styles.frtFieldMeta}>{field.displayName || "-"}</td>
                            <td className={styles.frtFieldMeta}>{field.type}</td>
                            <td
                              className={styles.frtFieldMeta}
                              title={field.description || undefined}
                            >
                              {field.description || "-"}
                            </td>
                            <td className={cx(styles.frtFieldMeta, styles.frtActionCol)}>
                              <div className={formStyles.featureActionCell}>
                                {canConfigureFeature ? (
                                  <>
                                    <div className={formStyles.featureMiniSummary}>
                                      {featureSummary.keyword > 0 ? (
                                        <span
                                          className={formStyles.featureMiniTag}
                                          data-feature-type="keyword"
                                        >
                                          {t("dataCatalog.build.roleKeyword")}{" "}
                                          {featureSummary.keyword}
                                        </span>
                                      ) : null}
                                      {featureSummary.fulltext > 0 ? (
                                        <span
                                          className={formStyles.featureMiniTag}
                                          data-feature-type="fulltext"
                                        >
                                          {t("dataCatalog.build.roleFulltext")}{" "}
                                          {featureSummary.fulltext}
                                        </span>
                                      ) : null}
                                      {featureSummary.embedding > 0 ? (
                                        <span
                                          className={formStyles.featureMiniTag}
                                          data-feature-type="embedding"
                                        >
                                          {t("dataCatalog.build.roleEmbedding")}{" "}
                                          {featureSummary.embedding}
                                        </span>
                                      ) : null}
                                      {featureCountOf(field.name) === 0 ? (
                                        <span className={formStyles.featureMiniEmpty}>
                                          {t("dataCatalog.build.featureSummaryEmpty")}
                                        </span>
                                      ) : null}
                                    </div>
                                    <AppButton
                                      className={formStyles.featureConfigLink}
                                      onClick={() => setFeatureFieldName(field.name)}
                                      type="link"
                                    >
                                      {t("dataCatalog.build.featureConfig")}
                                    </AppButton>
                                  </>
                                ) : (
                                  <span className={formStyles.featureMiniEmpty}>
                                    {t("dataCatalog.build.featureUnsupported")}
                                  </span>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {schema.length > FEATURE_FIELDS_PAGE_SIZE ? (
                  <TablePaginationBar
                    current={featureFieldsPage}
                    onChange={setFeatureFieldsPage}
                    pageSize={FEATURE_FIELDS_PAGE_SIZE}
                    showSizeChanger={false}
                    total={schema.length}
                  />
                ) : null}
              </>
            )}
          </div>
        </div>
      </div>

      <Drawer
        destroyOnHidden
        onClose={() => setFeatureFieldName(null)}
        open={Boolean(
          featureField &&
          (featureConfigFieldNames.has(featureField.name) || configuresNativeVector),
        )}
        title={
          featureField
            ? `${t("dataCatalog.build.featureConfig")}: ${featureField.name}`
            : t("dataCatalog.build.featureConfig")
        }
        width={900}
      >
        {featureField ? (
          <div className={formStyles.featureDrawerBody}>
            <dl className={formStyles.featureFieldMeta}>
              <div className={formStyles.featureFieldMetaItem} data-field-meta="name">
                <dt>{t("dataCatalog.resource.fieldName")}</dt>
                <dd>
                  <code>{featureField.name}</code>
                </dd>
              </div>
              <div className={formStyles.featureFieldMetaItem} data-field-meta="display-name">
                <dt>{t("dataCatalog.resource.fieldDisplayName")}</dt>
                <dd>{featureField.displayName || "-"}</dd>
              </div>
              <div className={formStyles.featureFieldMetaItem} data-field-meta="type">
                <dt>{t("dataCatalog.resource.fieldType")}</dt>
                <dd>
                  <code>{featureField.type}</code>
                </dd>
              </div>
              <div
                className={cx(formStyles.featureFieldMetaItem, formStyles.featureFieldMetaItemWide)}
                data-field-meta="description"
              >
                <dt>{t("dataCatalog.resource.fieldDescription")}</dt>
                <dd>{featureField.description || "-"}</dd>
              </div>
              <div className={formStyles.featureFieldMetaItem} data-field-meta="original-name">
                <dt>{t("dataCatalog.resource.fieldOriginalName")}</dt>
                <dd>
                  <code>{featureField.originalName?.trim() || "-"}</code>
                </dd>
              </div>
              <div className={formStyles.featureFieldMetaItem} data-field-meta="original-type">
                <dt>{t("dataCatalog.resource.fieldOriginalType")}</dt>
                <dd>
                  <code>{featureField.originalType || "-"}</code>
                </dd>
              </div>
              {configuresNativeVector &&
              (typeof nativeVectorDimension === "number" ||
                typeof nativeVectorDimension === "string") ? (
                <div className={formStyles.featureFieldMetaItem}>
                  <dt>{t("dataCatalog.build.nativeVectorDimension")}</dt>
                  <dd>{nativeVectorDimension}</dd>
                </div>
              ) : null}
              <div
                className={cx(formStyles.featureFieldMetaItem, formStyles.featureFieldMetaItemWide)}
                data-field-meta="original-description"
              >
                <dt>{t("dataCatalog.resource.fieldOriginalDescription")}</dt>
                <dd>{featureField.originalDescription?.trim() || "-"}</dd>
              </div>
            </dl>
            {configuresNativeVector ? (
              <div className={formStyles.resourceDefaultItem}>
                <div className={formStyles.resourceDefaultItemHead}>
                  {t("dataCatalog.build.nativeVectorQueryModel")}
                </div>
                <Select
                  aria-label={t("dataCatalog.build.nativeVectorQueryModel")}
                  disabled={actionsLocked || modelsLoading}
                  onChange={(value) => {
                    const model = value === INHERIT_VALUE ? "" : value;
                    const { name: fieldName, features: savedFeatures = [] } = featureField;
                    const hasSavedBinding = savedFeatures.some((feature) =>
                      ownsVectorFeature(fieldName, feature),
                    );
                    updateFeatureGroups(
                      "embedding",
                      fieldName,
                      model || hasSavedBinding
                        ? [{ ...selectedEmbeddingGroups[0], value: model }]
                        : [],
                    );
                  }}
                  options={[nativeVectorModelOption, ...modelOptions]}
                  value={selectedEmbeddingGroups[0]?.value || INHERIT_VALUE}
                />
              </div>
            ) : (
              <>
                {renderFeatureRows(
                  "keyword",
                  t("dataCatalog.build.roleKeyword"),
                  selectedKeywordGroups,
                  [],
                  isNativeIndex || actionsLocked,
                  !isNativeIndex && isFeatureConfigField(featureField.type),
                )}
                {renderFeatureRows(
                  "fulltext",
                  t("dataCatalog.build.roleFulltext"),
                  selectedFulltextGroups,
                  analyzerOptions,
                  isNativeIndex ||
                    actionsLocked ||
                    !isTextField(featureField.type) ||
                    analyzerSelectionDisabled,
                  !isNativeIndex && isTextType(featureField.type),
                )}
                {renderFeatureRows(
                  "embedding",
                  t("dataCatalog.build.roleEmbedding"),
                  selectedEmbeddingGroups,
                  modelOptions,
                  readOnly || actionsLocked || embeddingBlocked,
                )}
                {!isTextField(featureField.type) ? (
                  <Alert message={t("dataCatalog.build.fulltextTypeHint")} showIcon type="info" />
                ) : null}
              </>
            )}
          </div>
        ) : null}
      </Drawer>

      {error ? <RequestErrorAlert error={error} onDismiss={() => setError(null)} /> : null}
      {dirty ? (
        <Alert message={t("dataCatalog.build.unsavedIndexConfig")} showIcon type="warning" />
      ) : null}

      {!readOnly ? (
        <div className={formStyles.footer}>
          <Space style={{ marginLeft: "auto" }}>
            <AppButton
              disabled={
                actionsLocked ||
                (hasConfiguredAnalyzer && analyzerBlocked) ||
                duplicateUnsupportedFeatureTypes.length > 0 ||
                (hasEmbeddingFeatures && embeddingBlocked)
              }
              loading={saving}
              onClick={() => void saveConfig()}
              type="primary"
            >
              {t("dataCatalog.build.saveIndexConfig")}
            </AppButton>
          </Space>
        </div>
      ) : null}
    </div>
  );
}
