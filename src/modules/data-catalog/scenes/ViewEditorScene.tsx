/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import {
  ApartmentOutlined,
  CheckOutlined,
  CodeOutlined,
  PartitionOutlined,
} from "@ant-design/icons";
import { Alert, Form, Input, Radio, Select, Spin, Steps, Switch, Tag, Tooltip } from "antd";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { useEntitlementContext } from "@/framework/entitlement/use-entitlement";

import { useAppServices } from "@/framework/context/use-app-services";
import {
  extractRequestErrorDetails,
  extractRequestErrorMessage,
  isRequestForbidden,
  isRequestNotFound,
  readErrorCode,
  readErrorDetails,
  type RequestErrorDetails,
} from "@/framework/request/error-message";
import { AppButton } from "@/framework/ui/common/AppButton";
import { SceneBackButton } from "@/framework/ui/common/SceneBackButton";
import { LimitedTagsSelect } from "@/framework/ui/common/LimitedTagsSelect";
import { CompositeViewEditor } from "@/modules/data-catalog/components/CompositeViewEditor";
import { LogicalViewPreviewRows } from "@/modules/data-catalog/components/LogicalViewPreviewRows";
import { compositeDraftFromDefinition } from "@/modules/data-catalog/lib/composite-view";
import { SourceFieldAdder } from "@/modules/data-catalog/components/SourceFieldAdder";
import { SqlQueryOutputFields } from "@/modules/data-catalog/components/SqlQueryOutputFields";
import {
  SqlQueryViewEditor,
  type GeneratedSqlProjections,
} from "@/modules/data-catalog/components/SqlQueryViewEditor";
import {
  ViewSourceIdentity,
  ViewSourceOption,
} from "@/modules/data-catalog/components/ViewSourceOption";
import { FilterTreeEditor } from "@/modules/data-catalog/components/FilterTreeEditor";
import { FieldIdentity } from "@/modules/data-catalog/components/FieldIdentity";
import { OutputFieldActions } from "@/modules/data-catalog/components/OutputFieldActions";
import { isCustomResourceFieldName } from "@/modules/data-catalog/lib/resource-field-names";
import { isLocalIndexReadable } from "@/modules/data-catalog/lib/index-state";
import {
  canEnableFieldFiltering,
  findUnsupportedFilterableField,
} from "@/modules/data-catalog/lib/field-filterability";
import {
  emptyFilterGroup,
  filterToBackend,
  filterValidationError,
  parseFilterTree,
  hasUnsupportedFilterNodes,
  type FilterGroup,
} from "@/modules/data-catalog/lib/filter-tree";
import {
  createCompositeView,
  createDerivedView,
  createQueryView,
  getCatalogResource,
  listCatalogResourcePage,
  previewCompositeView,
  previewDerivedView,
  previewQueryView,
  updateCompositeView,
  updateDerivedView,
  updateQueryView,
} from "@/modules/data-catalog/services/resource.service";
import type {
  CatalogResource,
  CompositeViewDefinition,
  DerivedViewInput,
  QueryViewDraftInput,
  QueryViewSchemaField,
  ResourceSchemaField,
  SqlViewPreview,
} from "@/modules/data-catalog/types/data-catalog";
import { hasCatalogResourceOperation } from "@/modules/data-catalog/utils/resource-operations";
import { canManageDerivedViews } from "@/modules/data-catalog/lib/view-access";
import {
  duplicateFieldNames,
  findDerivedOutputNameConflict,
  queryViewFieldDisplayName,
} from "@/modules/data-catalog/lib/view-field-names";
import {
  DERIVED_VIEW_SOURCE_CATEGORIES,
  isQueryableViewSourceField,
  isUsableSource,
  sourceFilterQueryPath,
} from "@/modules/data-catalog/lib/view-query-source";
import { getCatalog, hasCatalogOperation } from "@/shared/catalog";
import {
  normalizeVegaTag,
  validateVegaTag,
  validateVegaTags,
  VEGA_TAGS_MAX_NUMBER,
  type VegaTagError,
} from "@/shared/catalog/vega-tags";

import styles from "./ViewEditorScene.module.css";
import { useAssistantPage } from "@/shared/assistant";

const SOURCE_PAGE_SIZE = 30;
const MAX_OUTPUT_NAME_LENGTH = 255;
const MAX_DESCRIPTION_LENGTH = 1000;
const fieldNameCount = {
  max: MAX_OUTPUT_NAME_LENGTH,
  strategy: (value: string) => Array.from(value).length,
  exceedFormatter: (value: string, { max }: { max: number }) =>
    Array.from(value).slice(0, max).join(""),
};
const descriptionCount = {
  max: MAX_DESCRIPTION_LENGTH,
  strategy: (value: string) => Array.from(value).length,
  exceedFormatter: (value: string, { max }: { max: number }) =>
    Array.from(value).slice(0, max).join(""),
};

async function loadEditorCatalog(catalogId: string, view: CatalogResource | null) {
  const canEditDefinition = view?.logicalType === "query" || view?.logicalType === "composite";
  const canModify = hasCatalogResourceOperation(view, "modify");
  try {
    const target = await getCatalog(catalogId, { skipErrorToast: true });
    if (!target) return null;
    return {
      id: target.id,
      name: target.name,
      category: target.category,
      canEdit:
        !target.builtin &&
        target.enabled &&
        target.status === "enabled" &&
        (canEditDefinition ? canModify : hasCatalogOperation(target, "resource_manage")),
    };
  } catch (cause) {
    // A directly granted view can be edited even if its parent catalog is hidden.
    if (canEditDefinition && canModify && isRequestForbidden(cause)) {
      return { id: catalogId, canEdit: true };
    }
    throw cause;
  }
}

function sourceFieldName(field: ResourceSchemaField) {
  return field.originalName || field.name;
}

function draftField(field: ResourceSchemaField): ResourceSchemaField {
  return {
    name: field.name,
    originalName: sourceFieldName(field),
    type: field.type,
    filterable: field.filterable,
    displayName: field.displayName || field.name,
  };
}

function datasetOutputName(
  name: string,
  assignedNames: ReadonlySet<string>,
  sourceNames: ReadonlySet<string>,
) {
  if (isCustomResourceFieldName(name) && !assignedNames.has(name)) return name;

  const sanitized = name.replace(/[^A-Za-z0-9_]/g, "_");
  const base = /^[A-Za-z]/.test(sanitized) ? sanitized : `field_${sanitized}`;
  let candidate = base.slice(0, MAX_OUTPUT_NAME_LENGTH);
  // Reserve legal source names before assigning aliases to dotted paths.
  for (let index = 2; assignedNames.has(candidate) || sourceNames.has(candidate); index++) {
    const suffix = `_${index}`;
    candidate = `${base.slice(0, MAX_OUTPUT_NAME_LENGTH - suffix.length)}${suffix}`;
  }
  return candidate;
}

function draftDatasetFields(fields: ResourceSchemaField[]) {
  const sourceNames = new Set(fields.map(({ name }) => name));
  const assignedNames = new Set<string>();
  return fields.filter(isQueryableViewSourceField).map((field) => {
    const name = datasetOutputName(field.name, assignedNames, sourceNames);
    assignedNames.add(name);
    return { ...draftField(field), name };
  });
}

function sameQueryField(left: ResourceSchemaField, right: ResourceSchemaField) {
  return left.name === right.name && left.type === right.type;
}

function isSourceIndependentFilterError(error: ReturnType<typeof filterValidationError>) {
  return (
    error === "unsupportedCondition" ||
    error === "emptyGroup" ||
    error === "tooMany" ||
    error === "sameField" ||
    error === "invalidLikePattern"
  );
}

export function ViewEditorScene({
  catalogId,
  resourceId,
}: {
  catalogId?: string;
  resourceId?: string;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { message, modal } = useAppServices();
  const { snapshot } = useEntitlementContext();
  const [catalog, setCatalog] = useState<Awaited<ReturnType<typeof loadEditorCatalog>>>(null);
  const [view, setView] = useState<CatalogResource | null>(null);
  const [source, setSource] = useState<CatalogResource | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const tagErrorMessage = (error: VegaTagError) => t(`dataCatalog.viewEditor.tagErrors.${error}`);
  const [fields, setFields] = useState<ResourceSchemaField[]>([]);
  const [sqlFieldEdits, setSqlFieldEdits] = useState<QueryViewSchemaField[]>([]);
  const [sql, setSql] = useState("");
  // The wizard can unmount the editor while keeping its SQL draft.
  const generatedSqlProjections = useRef<GeneratedSqlProjections>({ query: "", projections: [] });
  const [selectedQueryFormat, setSelectedQueryFormat] =
    useState<QueryViewDraftInput["queryFormat"]>();
  const [sqlTables, setSqlTables] = useState<CatalogResource[]>([]);
  const [filter, setFilter] = useState<FilterGroup>(emptyFilterGroup);
  const unsupportedFilter = hasUnsupportedFilterNodes(filter);
  const [filterNeedsReview, setFilterNeedsReview] = useState(false);
  const [fieldToAdd, setFieldToAdd] = useState("");
  const [keyword, setKeyword] = useState("");
  const [sourcePage, setSourcePage] = useState(0);
  const [candidates, setCandidates] = useState<CatalogResource[]>([]);
  const [hasMoreSources, setHasMoreSources] = useState(false);
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentStep, setCurrentStep] = useState(resourceId ? 1 : 0);
  const [selectedType, setSelectedType] = useState<CatalogResource["logicalType"] | null>(null);
  const [compositeDraft, setCompositeDraft] = useState(() => compositeDraftFromDefinition());
  const enabled = view?.enabled !== false;
  const viewType = view?.logicalType ?? selectedType;
  const sqlMode = viewType === "query";
  const compositeMode = viewType === "composite";
  const derivedMode = !sqlMode && !compositeMode;
  const isTableCatalog = catalog?.category === "table";
  const viewDefinition = view?.logicalViewDefinition;
  const queryFormat =
    view && viewDefinition && "queryFormat" in viewDefinition
      ? viewDefinition.queryFormat
      : selectedQueryFormat;
  const initialDraft = useRef("");
  const searchGeneration = useRef(0);
  const sourceGeneration = useRef(0);
  const pendingSave = useRef<symbol | null>(null);

  const draftMetadata = useMemo(
    () => ({
      catalogId: catalog?.id ?? "",
      description: description.trim(),
      enabled,
      name: name.trim(),
      tags: tags.map(normalizeVegaTag),
    }),
    [catalog?.id, description, enabled, name, tags],
  );
  const sqlDefinition = useMemo(
    () => (queryFormat ? { catalogId: catalog?.id ?? "", queryFormat, query: sql } : undefined),
    [catalog?.id, queryFormat, sql],
  );
  const sqlDraft = sqlDefinition ? { ...draftMetadata, ...sqlDefinition } : undefined;
  const [sqlPreviewRequest, setSqlPreviewRequest] = useState<{
    definition: typeof sqlDefinition;
    preview?: SqlViewPreview;
    error?: RequestErrorDetails;
    loading: boolean;
  }>();
  const currentSqlPreview =
    sqlPreviewRequest?.definition === sqlDefinition ? sqlPreviewRequest : undefined;
  const [compositePreviewRequest, setCompositePreviewRequest] = useState<{
    draft: typeof compositeDraft;
    definition: CompositeViewDefinition;
    preview?: SqlViewPreview;
    error?: RequestErrorDetails & { nodeId?: string };
    loading: boolean;
  }>();
  const currentCompositePreview =
    compositePreviewRequest?.draft === compositeDraft ? compositePreviewRequest : undefined;
  const derivedPreviewKey = useMemo(() => ({ source, fields, filter }), [source, fields, filter]);
  const activeDerivedPreviewKey = useRef<typeof derivedPreviewKey | null>(null);
  const [derivedPreviewRequest, setDerivedPreviewRequest] = useState<{
    key: typeof derivedPreviewKey;
    preview?: SqlViewPreview;
    error?: RequestErrorDetails;
    loading: boolean;
  }>();
  const currentDerivedPreview =
    derivedPreviewRequest &&
    derivedPreviewRequest.key.source === source &&
    derivedPreviewRequest.key.fields === fields &&
    derivedPreviewRequest.key.filter === filter
      ? derivedPreviewRequest
      : undefined;
  const previewSchema = (compositeMode ? currentCompositePreview : currentSqlPreview)?.preview
    ?.schema;
  const sqlFields: QueryViewSchemaField[] = (previewSchema ?? fields).map((field) => {
    const savedField = fields.find((item) => sameQueryField(item, field));
    const previous = sqlFieldEdits.find((item) => sameQueryField(item, field)) ?? savedField;
    return {
      name: field.name,
      type: field.type,
      displayName: previous?.displayName ?? field.displayName,
      description: previous?.description ?? field.description,
      ...(savedField?.features ? { features: savedField.features } : {}),
      filterable:
        canEnableFieldFiltering(field.type) &&
        field.filterable !== false &&
        (previous?.filterable ?? true),
    };
  });
  const duplicateSqlDisplayNames = duplicateFieldNames(sqlFields.map(queryViewFieldDisplayName));

  const savedSourceId = view?.logicalViewDefinition?.sourceResourceId;
  const sourceNeedsReplacement = savedSourceId && (!source || source.catalogId !== catalog?.id);
  const sourceLocked = derivedMode && unsupportedFilter && !sourceNeedsReplacement;
  const sourceFields = useMemo(() => source?.schema ?? [], [source]);
  const availableSourceFields = useMemo(() => {
    const boundFields = new Set(fields.map(sourceFieldName));
    return sourceFields.filter(
      (field) => isQueryableViewSourceField(field) && !boundFields.has(sourceFieldName(field)),
    );
  }, [fields, sourceFields]);
  const selectedFieldToAdd = availableSourceFields.find(
    (field) => sourceFieldName(field) === fieldToAdd,
  );
  const sourceSelectionLabel = (resource: CatalogResource) => (
    <span className={styles.sourceSelection}>
      <ViewSourceIdentity source={resource} />
      <Tag>{t(`dataCatalog.categories.${resource.category}`)}</Tag>
    </span>
  );
  const visibleCandidates = useMemo(() => {
    const normalized = keyword.trim().toLocaleLowerCase();
    return candidates.filter(
      (candidate) =>
        candidate.catalogId === catalog?.id &&
        (candidate.name.toLocaleLowerCase().includes(normalized) ||
          candidate.sourceIdentifier.toLocaleLowerCase().includes(normalized)),
    );
  }, [candidates, catalog?.id, keyword]);
  const sourceByName = useMemo(
    () => new Map(sourceFields.map((field) => [sourceFieldName(field), field])),
    [sourceFields],
  );
  const duplicateNames = useMemo(
    () => ({
      output: duplicateFieldNames(fields.map((field) => field.name.trim())),
      display: duplicateFieldNames(fields.map((field) => field.displayName?.trim())),
    }),
    [fields],
  );
  const dirty =
    initialDraft.current !==
    JSON.stringify({
      name,
      description,
      enabled,
      tags,
      sourceId: derivedMode ? source?.id : undefined,
      fields,
      sqlFieldEdits,
      filter,
      sqlMode,
      compositeDraft: compositeMode ? compositeDraft : undefined,
      queryFormat: sqlMode ? queryFormat : undefined,
      sql,
    });
  useAssistantPage({ context: { dirty: dirty } });

  useLayoutEffect(() => {
    activeDerivedPreviewKey.current = derivedPreviewKey;
    return () => {
      activeDerivedPreviewKey.current = null;
    };
  }, [derivedPreviewKey]);

  useLayoutEffect(
    () => () => {
      pendingSave.current = null;
    },
    [catalogId, resourceId],
  );

  useEffect(() => {
    ++sourceGeneration.current;
    let cancelled = false;
    setLoading(true);
    setSaving(false);
    setError(null);
    void (async () => {
      try {
        const currentView = resourceId ? await getCatalogResource(resourceId) : null;
        const targetId = currentView?.catalogId ?? catalogId;
        const target = targetId ? await loadEditorCatalog(targetId, currentView) : null;
        const sourceResourceId = currentView?.logicalViewDefinition?.sourceResourceId;
        let currentSource: CatalogResource | null = null;
        if (target?.canEdit && sourceResourceId) {
          currentSource = await getCatalogResource(sourceResourceId).catch((cause: unknown) => {
            if (isRequestForbidden(cause) || isRequestNotFound(cause)) return null;
            throw cause;
          });
        }
        if (cancelled) return;
        setCatalog(target);
        setView(currentView);
        setSource(currentSource);
        setName(currentView?.name ?? "");
        setDescription(currentView?.description ?? "");
        setTags(currentView?.tags ?? []);
        const viewFields =
          currentView?.schema.map((field) => ({
            ...field,
            ...(sourceResourceId ? { originalName: sourceFieldName(field) } : {}),
            displayName: field.displayName || field.name,
          })) ?? [];
        setFields(viewFields);
        setSqlFieldEdits([]);
        setSqlPreviewRequest(undefined);
        setCompositePreviewRequest(undefined);
        setDerivedPreviewRequest(undefined);
        const existingComposite = currentView?.logicalViewDefinition?.composite;
        const nextCompositeDraft = compositeDraftFromDefinition(existingComposite);
        setCompositeDraft(nextCompositeDraft);
        const existingDefinition = currentView?.logicalViewDefinition;
        const existingSql = existingDefinition?.query;
        const existingFormat =
          existingDefinition && "queryFormat" in existingDefinition
            ? existingDefinition.queryFormat
            : undefined;
        setSelectedQueryFormat(undefined);
        setSqlTables([]);
        generatedSqlProjections.current = { query: "", projections: [] };
        setSql(existingSql ?? "");
        const existingFilter = currentView?.logicalViewDefinition?.filterCondition;
        const parsed = parseFilterTree(existingFilter, sourceFilterQueryPath(currentSource));
        const existingFilterError = currentSource
          ? filterValidationError(
              parsed,
              currentSource.schema,
              sourceFilterQueryPath(currentSource),
            )
          : null;
        setFilter(parsed);
        setFilterNeedsReview(
          Boolean(existingFilter) &&
            (!currentSource ||
              existingFilterError === "invalidField" ||
              existingFilterError === "unsupportedOperation"),
        );
        initialDraft.current = JSON.stringify({
          name: currentView?.name ?? "",
          description: currentView?.description ?? "",
          enabled: currentView?.enabled !== false,
          tags: currentView?.tags ?? [],
          sourceId: currentSource?.id,
          fields: viewFields,
          sqlFieldEdits: [],
          filter: parsed,
          sqlMode: currentView?.logicalType === "query",
          compositeDraft: existingComposite ? nextCompositeDraft : undefined,
          queryFormat: existingFormat,
          sql: existingSql ?? "",
        });
      } catch (cause) {
        if (!cancelled) setError(extractRequestErrorMessage(cause));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [catalogId, resourceId]);

  useEffect(() => {
    const generation = ++searchGeneration.current;
    if (!catalog?.id || !derivedMode || (!resourceId && currentStep === 0)) return;
    const currentCatalogId = catalog.id;
    const timer = window.setTimeout(
      () => {
        setSearching(true);
        const offset = sourcePage * SOURCE_PAGE_SIZE;
        void Promise.all(
          DERIVED_VIEW_SOURCE_CATEGORIES.map((category) =>
            listCatalogResourcePage({
              catalogId: currentCatalogId,
              category,
              keyword,
              limit: SOURCE_PAGE_SIZE,
              offset,
            }),
          ),
        )
          .then((pages) => {
            if (generation !== searchGeneration.current) return;
            const normalized = keyword.trim().toLocaleLowerCase();
            const found = pages
              .flatMap((page) => page.items)
              .filter(
                (item) =>
                  item.catalogId === currentCatalogId &&
                  (item.name.toLocaleLowerCase().includes(normalized) ||
                    item.sourceIdentifier.toLocaleLowerCase().includes(normalized)),
              );
            setCandidates((current) => {
              const merged = sourcePage === 0 ? found : [...current, ...found];
              return [...new Map(merged.map((item) => [item.id, item])).values()];
            });
            setHasMoreSources(pages.some((page) => page.total > offset + SOURCE_PAGE_SIZE));
          })
          .catch((cause) => {
            if (generation === searchGeneration.current)
              setError(extractRequestErrorMessage(cause));
          })
          .finally(() => {
            if (generation === searchGeneration.current) setSearching(false);
          });
      },
      keyword ? 250 : 0,
    );
    return () => {
      window.clearTimeout(timer);
    };
  }, [catalog?.id, currentStep, derivedMode, keyword, resourceId, sourcePage]);

  const changeSource = useCallback(
    async (candidate: CatalogResource) => {
      if (
        candidate.id === source?.id ||
        candidate.catalogId !== catalog?.id ||
        !isUsableSource(candidate) ||
        sourceLocked
      )
        return;
      const generation = ++sourceGeneration.current;
      try {
        const detail = await getCatalogResource(candidate.id);
        if (generation !== sourceGeneration.current) return;
        if (
          !detail ||
          detail.catalogId !== catalog?.id ||
          !isUsableSource(detail) ||
          !detail.schema.length
        ) {
          setError(t("dataCatalog.viewEditor.invalidSource"));
          return;
        }
        const defaultFields =
          detail.category === "dataset"
            ? draftDatasetFields(detail.schema)
            : detail.schema.filter(isQueryableViewSourceField).map(draftField);
        if (!defaultFields.length) {
          setError(t("dataCatalog.viewEditor.noSelectableSourceFields"));
          return;
        }
        const apply = () => {
          if (generation !== sourceGeneration.current) return;
          setSource(detail);
          setError(null);
          setFields(defaultFields);
          setFilter(emptyFilterGroup());
          setFilterNeedsReview(false);
          setFieldToAdd("");
        };
        if ((source && fields.length) || sourceNeedsReplacement) {
          void modal.confirm({
            title: t("dataCatalog.viewEditor.sourceChangeTitle"),
            content: t("dataCatalog.viewEditor.sourceChangeHint"),
            onOk: apply,
          });
        } else apply();
      } catch (cause) {
        if (generation === sourceGeneration.current) setError(extractRequestErrorMessage(cause));
      }
    },
    [catalog?.id, fields.length, modal, source, sourceLocked, sourceNeedsReplacement, t],
  );

  const selectViewType = (type: NonNullable<CatalogResource["logicalType"]>) => {
    if (selectedType === type) return;
    ++sourceGeneration.current;
    setSelectedType(type);
    setSource(null);
    setKeyword("");
    setSourcePage(0);
    setFields([]);
    setSqlFieldEdits([]);
    setSqlPreviewRequest(undefined);
    setCompositeDraft(compositeDraftFromDefinition());
    setCompositePreviewRequest(undefined);
    setDerivedPreviewRequest(undefined);
    setFilter(emptyFilterGroup());
    setFilterNeedsReview(false);
    setFieldToAdd("");
  };

  const updateField = (index: number, patch: Partial<ResourceSchemaField>) => {
    setFields((current) =>
      current.map((field, position) => (position === index ? { ...field, ...patch } : field)),
    );
  };

  const moveField = (index: number, direction: -1 | 1) => {
    const next = [...fields];
    const target = index + direction;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setFields(next);
  };

  const addField = () => {
    if (!selectedFieldToAdd) return;
    const newField = draftField(selectedFieldToAdd);
    setFields((current) => {
      if (current.some((field) => sourceFieldName(field) === newField.originalName)) return current;
      if (source?.category === "dataset") {
        const assignedNames = new Set(current.map(({ name }) => name.trim()));
        const sourceNames = new Set(source.schema.map(({ name }) => name));
        return [
          ...current,
          { ...newField, name: datasetOutputName(newField.name, assignedNames, sourceNames) },
        ];
      }
      let alias = newField.name;
      for (let suffix = 2; current.some((field) => field.name === alias); suffix++)
        alias = `${newField.name}_${suffix}`;
      return [...current, { ...newField, name: alias }];
    });
    setFieldToAdd("");
  };

  const returnToPrevious = () => {
    const destination = resourceId
      ? `/data-catalog/resource/${resourceId}`
      : `/data-catalog/catalog/${catalogId}`;
    const leave = () => {
      void navigate(destination);
    };
    if (dirty) {
      void modal.confirm({
        title: t("dataCatalog.viewEditor.discardTitle"),
        content: t("dataCatalog.viewEditor.discardHint"),
        onOk: leave,
      });
    } else leave();
  };

  const runSqlPreview = async () => {
    if (!sqlDraft?.query.trim()) return;
    if (!resourceId && !isTableCatalog) {
      setError(t("dataCatalog.viewEditor.sqlRequiresTableCatalog"));
      return;
    }
    setError(null);
    const pending = { definition: sqlDefinition, loading: true };
    setSqlPreviewRequest(pending);
    try {
      const preview = await previewQueryView(sqlDraft, resourceId);
      setSqlPreviewRequest((latest) =>
        latest === pending ? { ...pending, loading: false, preview } : latest,
      );
    } catch (cause) {
      const error = extractRequestErrorDetails(cause);
      setSqlPreviewRequest((latest) =>
        latest === pending ? { ...pending, loading: false, error } : latest,
      );
    }
  };

  const runCompositePreview = async (definition: CompositeViewDefinition) => {
    setError(null);
    const pending = { draft: compositeDraft, definition, loading: true };
    setCompositePreviewRequest(pending);
    try {
      const preview = await previewCompositeView({ ...draftMetadata, definition }, resourceId);
      setCompositePreviewRequest((latest) =>
        latest === pending ? { ...pending, loading: false, preview } : latest,
      );
    } catch (cause) {
      const error = extractRequestErrorDetails(cause);
      const details = readErrorDetails(cause) as
        { node_id?: unknown; field?: unknown; message?: unknown } | null | undefined;
      const nodeId = typeof details?.node_id === "string" ? details.node_id : undefined;
      if (typeof details?.message === "string") {
        const field = typeof details.field === "string" ? details.field : undefined;
        error.details = [field, details.message].filter(Boolean).join(" · ");
      }
      setCompositePreviewRequest((latest) =>
        latest === pending ? { ...pending, loading: false, error: { ...error, nodeId } } : latest,
      );
    }
  };

  const derivedInput = (selectedSource: CatalogResource): DerivedViewInput => ({
    ...draftMetadata,
    sourceResourceId: selectedSource.id,
    schema: fields.map((field) => ({
      name: field.name.trim(),
      originalName: field.originalName,
      type: field.type,
      filterable: field.filterable,
      displayName: field.displayName?.trim(),
    })),
    filterCondition: filterToBackend(
      filter,
      selectedSource.schema,
      sourceFilterQueryPath(selectedSource),
    ),
  });

  const derivedOutputNameError = (schema: readonly ResourceSchemaField[]) => {
    const name = findDerivedOutputNameConflict(fields, schema);
    return name ? t("dataCatalog.viewEditor.sourceFieldNameConflict", { name }) : undefined;
  };

  const derivedFilterError = (selectedSource: CatalogResource) =>
    filterValidationError(filter, selectedSource.schema, sourceFilterQueryPath(selectedSource));

  const runDerivedPreview = async () => {
    if (!source || source.catalogId !== catalog?.id || !isUsableSource(source) || !fields.length)
      return;
    const invalidField = fields.find((field) => !isCustomResourceFieldName(field.name.trim()));
    if (invalidField) {
      setError(t("dataCatalog.resource.invalidFieldName", { name: invalidField.name }));
      return;
    }
    setError(null);
    let pending = { key: derivedPreviewKey, loading: true };
    setDerivedPreviewRequest(pending);
    try {
      let previewSource = source;
      let filterError = derivedFilterError(source);
      if (
        derivedOutputNameError(source.schema) ||
        (filterError && !isSourceIndependentFilterError(filterError))
      ) {
        const generation = sourceGeneration.current;
        const latestSource = await getCatalogResource(source.id);
        if (
          activeDerivedPreviewKey.current !== derivedPreviewKey ||
          sourceGeneration.current !== generation
        ) {
          return;
        }
        if (
          !latestSource ||
          latestSource.catalogId !== catalog?.id ||
          !isUsableSource(latestSource)
        ) {
          setError(t("dataCatalog.viewEditor.invalidSource"));
          return;
        }
        setSource(latestSource);
        filterError = derivedFilterError(latestSource);
        if (!filterError) setFilterNeedsReview(false);
        const nameError = derivedOutputNameError(latestSource.schema);
        if (nameError) {
          setError(nameError);
          return;
        }
        previewSource = latestSource;
        pending = { key: { ...derivedPreviewKey, source: latestSource }, loading: true };
        setDerivedPreviewRequest(pending);
      }
      if (filterError) {
        setError(t(`dataCatalog.filter.errors.${filterError}`));
        return;
      }
      const preview = await previewDerivedView(derivedInput(previewSource), resourceId);
      setDerivedPreviewRequest((latest) =>
        latest === pending ? { ...pending, loading: false, preview } : latest,
      );
    } catch (cause) {
      const error = extractRequestErrorDetails(cause);
      setDerivedPreviewRequest((latest) =>
        latest === pending ? { ...pending, loading: false, error } : latest,
      );
    } finally {
      setDerivedPreviewRequest((latest) => (latest === pending ? undefined : latest));
    }
  };

  function updateSqlField(
    index: number,
    patch: Partial<Pick<QueryViewSchemaField, "displayName" | "description" | "filterable">>,
  ) {
    const field = sqlFields[index];
    setSqlFieldEdits((current) => {
      const previous = current.find((item) => sameQueryField(item, field));
      return previous
        ? current.map((item) => (item === previous ? { ...item, ...patch } : item))
        : [...current, { ...field, ...patch }];
    });
  }

  const save = async () => {
    if (pendingSave.current) return;
    if (!canManageDerivedViews(snapshot)) {
      setError(t("dataCatalog.viewEditor.noAccess"));
      return;
    }
    if (!name.trim()) {
      setError(t("dataCatalog.viewEditor.invalidName"));
      return;
    }
    if (Array.from(name.trim()).length > MAX_OUTPUT_NAME_LENGTH) {
      setError(t("dataCatalog.viewEditor.nameLengthLimit"));
      return;
    }
    if (Array.from(description.trim()).length > MAX_DESCRIPTION_LENGTH) {
      setError(t("dataCatalog.viewEditor.descriptionLengthLimit"));
      return;
    }
    if (!catalog) return;
    if (derivedMode && (!source || source.catalogId !== catalog.id || !isUsableSource(source))) {
      setError(t("dataCatalog.viewEditor.invalidSource"));
      return;
    }
    const tagError = validateVegaTags(tags);
    if (tagError) {
      setError(tagErrorMessage(tagError));
      return;
    }
    if (sqlMode && !sqlDraft?.query.trim()) {
      setError(t("dataCatalog.viewEditor.sqlRequired"));
      return;
    }
    if (!derivedMode && !previewSchema?.length) {
      setError(
        t(
          compositeMode
            ? "dataCatalog.viewEditor.composite.previewRequired"
            : "dataCatalog.viewEditor.sqlPreviewRequired",
        ),
      );
      return;
    }
    if (!derivedMode && duplicateSqlDisplayNames.size > 0) {
      setError(t("dataCatalog.viewEditor.invalidFields"));
      return;
    }
    const invalidField = (derivedMode ? fields : sqlFields).find(
      (field) => !isCustomResourceFieldName(derivedMode ? field.name.trim() : field.name),
    );
    if (invalidField) {
      setError(t("dataCatalog.resource.invalidFieldName", { name: invalidField.name }));
      return;
    }
    const cachedFilterError = derivedMode && source ? derivedFilterError(source) : null;
    if (derivedMode) {
      const unsupported = findUnsupportedFilterableField(fields);
      if (unsupported) {
        setError(
          t("dataCatalog.resource.unsupportedFilterableField", {
            name: unsupported.name,
            type: unsupported.type,
          }),
        );
        return;
      }
      const names = fields.map((field) => field.name.trim());
      const displayNames = fields.map((field) => field.displayName?.trim() ?? "");
      if (
        !fields.length ||
        new Set(names).size !== names.length ||
        new Set(displayNames).size !== displayNames.length ||
        fields.some(
          (field) =>
            !field.displayName?.trim() ||
            Array.from(field.displayName).length > MAX_OUTPUT_NAME_LENGTH,
        )
      ) {
        setError(t("dataCatalog.viewEditor.invalidFields"));
        return;
      }
      if (cachedFilterError && isSourceIndependentFilterError(cachedFilterError)) {
        setError(t(`dataCatalog.filter.errors.${cachedFilterError}`));
        return;
      }
    }
    const attempt = Symbol();
    pendingSave.current = attempt;
    const editorPath = window.location.pathname;
    // The URL can change before a lazy destination unmounts this editor.
    const isActiveSave = () =>
      pendingSave.current === attempt && window.location.pathname === editorPath;
    setSaving(true);
    setError(null);
    try {
      const target = await loadEditorCatalog(catalog.id, view);
      if (!isActiveSave()) return;
      if (!target?.canEdit) {
        setError(t("dataCatalog.viewEditor.noAccess"));
        return;
      }
      let saved: Pick<CatalogResource, "id">;
      if (compositeMode && currentCompositePreview?.preview) {
        if (!view && target.category !== "table") {
          setError(t("dataCatalog.viewEditor.composite.tableCatalogOnly"));
          return;
        }
        const input = {
          ...draftMetadata,
          definition: currentCompositePreview.definition,
          schema: sqlFields,
        };
        saved =
          view && resourceId
            ? await updateCompositeView(resourceId, {
                ...input,
                expectedUpdateTime: view.expectedUpdateTime,
              })
            : await createCompositeView(input);
      } else if (sqlMode && sqlDraft) {
        if (!view && target.category !== "table") {
          setError(t("dataCatalog.viewEditor.sqlRequiresTableCatalog"));
          return;
        }
        const input = { ...sqlDraft, schema: sqlFields };
        saved =
          view && resourceId
            ? await updateQueryView(resourceId, {
                ...input,
                expectedUpdateTime: view.expectedUpdateTime,
              })
            : await createQueryView(input);
      } else {
        if (!source) return;
        const latestSource = await getCatalogResource(source.id);
        if (!isActiveSave()) return;
        if (
          !latestSource ||
          latestSource.catalogId !== target.id ||
          !isUsableSource(latestSource)
        ) {
          setError(t("dataCatalog.viewEditor.invalidSource"));
          return;
        }
        const nameError = derivedOutputNameError(latestSource.schema);
        if (nameError) {
          setSource(latestSource);
          setError(nameError);
          return;
        }
        const latestFields = new Map(
          latestSource.schema.map((field) => [field.originalName || field.name, field]),
        );
        const outputBindingChanged = fields.some((field) => {
          const latest = latestFields.get(field.originalName || field.name);
          return !latest || latest.type !== field.type;
        });
        const filterError = derivedFilterError(latestSource);
        if (outputBindingChanged || filterError) {
          setSource(latestSource);
          const messageKey =
            !outputBindingChanged && filterError && filterError === cachedFilterError
              ? `dataCatalog.filter.errors.${filterError}`
              : "dataCatalog.viewEditor.sourceSchemaChanged";
          setError(t(messageKey));
          return;
        }
        const input = derivedInput(latestSource);
        saved =
          view && resourceId
            ? await updateDerivedView(resourceId, {
                ...input,
                expectedUpdateTime: view.expectedUpdateTime,
              })
            : await createDerivedView(input);
      }
      if (!isActiveSave()) return;
      if (view?.id === saved.id && isLocalIndexReadable(view.localIndexStatus)) {
        const latest = await getCatalogResource(saved.id).catch(() => null);
        if (!isActiveSave()) return;
        if (latest?.localIndexStatus === "stale") {
          void message.warning(t("dataCatalog.resource.localIndexStaleHint"));
        }
      }
      void message.success(t("dataCatalog.viewEditor.saved"));
      void navigate(`/data-catalog/resource/${saved.id}`);
    } catch (cause) {
      if (!isActiveSave()) return;
      if (!derivedMode && readErrorCode(cause) === "VegaBackend.LogicalView.SchemaMismatch") {
        setCompositePreviewRequest((latest) =>
          latest === currentCompositePreview ? undefined : latest,
        );
        setSqlPreviewRequest((latest) => (latest === currentSqlPreview ? undefined : latest));
        setError(
          t(
            compositeMode
              ? "dataCatalog.viewEditor.composite.schemaChanged"
              : "dataCatalog.viewEditor.sqlSchemaChanged",
          ),
        );
      } else {
        setError(extractRequestErrorMessage(cause));
      }
    } finally {
      if (pendingSave.current === attempt) {
        pendingSave.current = null;
        setSaving(false);
      }
    }
  };

  if (loading)
    return (
      <section className={styles.loading}>
        <Spin />
      </section>
    );
  if (!canManageDerivedViews(snapshot) || !catalog?.canEdit) {
    return (
      <section className={styles.page}>
        <Alert message={error || t("dataCatalog.viewEditor.noAccess")} showIcon type="warning" />
      </section>
    );
  }
  if (
    resourceId &&
    (!view ||
      view.category !== "logical_view" ||
      (view.logicalType !== "derived" &&
        view.logicalType !== "query" &&
        view.logicalType !== "composite") ||
      !view.logicalViewDefinition)
  ) {
    return (
      <section className={styles.page}>
        <Alert message={t("dataCatalog.viewEditor.unsupported")} showIcon type="warning" />
      </section>
    );
  }

  const catalogNameOrId = catalog.name || catalog.id;
  const catalogLabel =
    resourceId && derivedMode
      ? "dataCatalog.viewEditor.catalog"
      : "dataCatalog.resource.saveCatalog";
  const catalogSummary = (
    <div className={styles.catalogSummary}>
      <strong title={catalogNameOrId}>{catalogNameOrId}</strong>
      <span>
        {t(resourceId && !catalog.name ? "dataCatalog.viewEditor.saveCatalogId" : catalogLabel)}
      </span>
    </div>
  );

  return (
    <section className={styles.page}>
      <header className={`${styles.header} ${resourceId ? "" : styles.headerWithSteps}`}>
        <SceneBackButton disabled={saving} onClick={returnToPrevious} />
        <div className={styles.headerCopy}>
          <h1 className={styles.pageTitle}>
            {t(
              resourceId
                ? "dataCatalog.viewEditor.titleEdit"
                : "dataCatalog.viewEditor.titleCreate",
            )}
          </h1>
          <p className={styles.pageDescription}>
            {t(
              resourceId
                ? "dataCatalog.viewEditor.subtitleEdit"
                : "dataCatalog.viewEditor.subtitleCreate",
            )}
          </p>
        </div>
        {!resourceId ? (
          <div className={styles.headerTrailing}>
            <div className={styles.headerSteps}>
              <Steps
                current={currentStep}
                items={[
                  { title: t("dataCatalog.viewEditor.typeStep") },
                  { title: t("dataCatalog.viewEditor.configStep") },
                ]}
              />
            </div>
          </div>
        ) : null}
      </header>
      <div className={styles.formShell}>
        {error ? <Alert message={error} showIcon type="error" /> : null}
        {!resourceId && currentStep === 0 ? (
          <div className={styles.typePanel}>
            <Form layout="vertical">
              <div className={styles.panelHeading}>
                <div className={styles.panelIntro}>
                  <h3>{t("dataCatalog.viewEditor.typeTitle")}</h3>
                  <p>{t("dataCatalog.viewEditor.typeDescription")}</p>
                </div>
                {catalogSummary}
              </div>
              <div className={styles.typeChoices}>
                <button
                  aria-pressed={selectedType === "derived"}
                  className={`${styles.typeChoice} ${selectedType === "derived" ? styles.typeChoiceSelected : ""}`}
                  onClick={() => selectViewType("derived")}
                  type="button"
                >
                  <span className={styles.typeChoiceIcon}>
                    <PartitionOutlined />
                  </span>
                  <span className={styles.typeChoiceCopy}>
                    <strong>{t("dataCatalog.viewEditor.derivedType")}</strong>
                    <span>{t("dataCatalog.viewEditor.derivedTypeDescription")}</span>
                  </span>
                  <span aria-hidden="true" className={styles.typeChoiceCheck}>
                    {selectedType === "derived" ? <CheckOutlined /> : null}
                  </span>
                </button>
                <button
                  aria-pressed={selectedType === "query"}
                  className={`${styles.typeChoice} ${selectedType === "query" ? styles.typeChoiceSelected : ""}`}
                  disabled={!isTableCatalog}
                  onClick={() => selectViewType("query")}
                  type="button"
                >
                  <span className={styles.typeChoiceIcon}>
                    <CodeOutlined />
                  </span>
                  <span className={styles.typeChoiceCopy}>
                    <strong>{t("dataCatalog.viewEditor.queryType")}</strong>
                    <span>
                      {t(
                        isTableCatalog
                          ? "dataCatalog.viewEditor.queryTypeDescription"
                          : "dataCatalog.viewEditor.sqlRequiresTableCatalog",
                      )}
                    </span>
                  </span>
                  <span aria-hidden="true" className={styles.typeChoiceCheck}>
                    {selectedType === "query" ? <CheckOutlined /> : null}
                  </span>
                </button>
                <button
                  aria-pressed={selectedType === "composite"}
                  className={`${styles.typeChoice} ${selectedType === "composite" ? styles.typeChoiceSelected : ""}`}
                  disabled={!isTableCatalog}
                  onClick={() => selectViewType("composite")}
                  type="button"
                >
                  <span className={styles.typeChoiceIcon}>
                    <ApartmentOutlined />
                  </span>
                  <span className={styles.typeChoiceCopy}>
                    <strong>{t("dataCatalog.viewEditor.compositeType")}</strong>
                    <span>
                      {t(
                        isTableCatalog
                          ? "dataCatalog.viewEditor.compositeTypeDescription"
                          : "dataCatalog.viewEditor.composite.tableCatalogOnly",
                      )}
                    </span>
                  </span>
                  <span aria-hidden="true" className={styles.typeChoiceCheck}>
                    {selectedType === "composite" ? <CheckOutlined /> : null}
                  </span>
                </button>
              </div>
              {selectedType === "query" && (
                <fieldset className={styles.queryFormat}>
                  <legend>{t("dataCatalog.viewEditor.queryFormat")}</legend>
                  <Radio.Group
                    aria-label={t("dataCatalog.viewEditor.queryFormat")}
                    className={styles.queryFormatGroup}
                    value={queryFormat}
                    onChange={() => {
                      setSelectedQueryFormat("sql");
                      setError(null);
                    }}
                  >
                    <Radio className={styles.queryFormatOption} value="sql">
                      SQL
                    </Radio>
                  </Radio.Group>
                </fieldset>
              )}
            </Form>
          </div>
        ) : (
          <>
            <div className={styles.configPanel} inert={saving}>
              <Form disabled={saving} layout="vertical">
                <div className={styles.configWrapper}>
                  <div className={styles.panelHeading}>
                    <div className={styles.panelIntro}>
                      <h3>
                        {t(
                          resourceId
                            ? "dataCatalog.viewEditor.editConfigTitle"
                            : "dataCatalog.viewEditor.configTitle",
                        )}
                      </h3>
                      <p>{t("dataCatalog.viewEditor.configDescription")}</p>
                    </div>
                    {catalogSummary}
                  </div>
                  <section className={styles.configSection}>
                    <h2>{t("dataCatalog.viewEditor.basic")}</h2>
                    <div className={styles.basicGrid}>
                      <label className={styles.basicField}>
                        <span className={styles.basicLabel}>
                          <span aria-hidden="true" className={styles.requiredMark}>
                            *
                          </span>
                          {t("dataCatalog.viewEditor.name")}
                        </span>
                        <span className={styles.basicControl}>
                          <Input
                            aria-label={t("dataCatalog.viewEditor.name")}
                            count={fieldNameCount}
                            onChange={(event) => setName(event.target.value)}
                            required
                            value={name}
                          />
                        </span>
                      </label>
                      <label className={styles.basicField}>
                        <span className={styles.basicLabel}>{t("common.status")}</span>
                        <span className={styles.basicControl}>
                          <Switch
                            aria-label={t("common.status")}
                            checked={enabled}
                            checkedChildren={t("common.enabled")}
                            disabled
                            unCheckedChildren={t("common.disabled")}
                          />
                        </span>
                      </label>
                      <label className={`${styles.basicField} ${styles.basicFieldFull}`}>
                        <span className={styles.basicLabel}>
                          {t("dataCatalog.viewEditor.description")}
                        </span>
                        <span className={styles.basicControl}>
                          <Input.TextArea
                            autoSize={{ minRows: 2, maxRows: 4 }}
                            count={descriptionCount}
                            onChange={(event) => setDescription(event.target.value)}
                            value={description}
                          />
                        </span>
                      </label>
                      <label className={`${styles.basicField} ${styles.basicFieldFull}`}>
                        <span className={styles.basicLabel}>
                          {t("dataCatalog.viewEditor.tags")}
                        </span>
                        <span className={styles.basicControl}>
                          <LimitedTagsSelect
                            limit={VEGA_TAGS_MAX_NUMBER}
                            limitMessage={tagErrorMessage("count")}
                            normalizeTag={normalizeVegaTag}
                            onChange={setTags}
                            open={false}
                            tokenSeparators={[","]}
                            value={tags}
                            validateTag={(tag) => {
                              const error = validateVegaTag(tag);
                              return error ? tagErrorMessage(error) : null;
                            }}
                          />
                          <small>{t("dataCatalog.viewEditor.tagsHint")}</small>
                        </span>
                      </label>
                    </div>
                  </section>
                  {derivedMode && (
                    <section className={`${styles.configSection} ${styles.configGroup}`}>
                      <h2>{t("dataCatalog.viewEditor.source")}</h2>
                      {sourceNeedsReplacement && (
                        <Alert
                          message={t("dataCatalog.viewEditor.replaceSavedSource", {
                            source: savedSourceId,
                          })}
                          role="status"
                          showIcon
                          type="warning"
                        />
                      )}
                      {sourceLocked ? (
                        <Alert
                          message={t("dataCatalog.viewEditor.sourceLocked")}
                          showIcon
                          type="info"
                        />
                      ) : null}
                      <Select
                        aria-label={t("dataCatalog.viewEditor.sourceSearch")}
                        className={styles.sourceSelect}
                        disabled={sourceLocked}
                        filterOption={false}
                        labelInValue
                        loading={searching}
                        notFoundContent={
                          searching ? (
                            <Spin size="small" />
                          ) : (
                            t("dataCatalog.viewEditor.sourceEmpty")
                          )
                        }
                        onChange={(selection) => {
                          const candidate = candidates.find((item) => item.id === selection.value);
                          setKeyword("");
                          setSourcePage(0);
                          if (candidate) void changeSource(candidate);
                        }}
                        onOpenChange={(open) => {
                          if (!open) {
                            setKeyword("");
                            setSourcePage(0);
                          }
                        }}
                        onSearch={(value) => {
                          setKeyword(value);
                          setSourcePage(0);
                        }}
                        optionRender={(option) => {
                          const candidate = visibleCandidates.find(
                            (item) => item.id === option.value,
                          );
                          if (!candidate) return option.label;
                          return (
                            <ViewSourceOption source={candidate} disabled={option.data.disabled} />
                          );
                        }}
                        options={visibleCandidates.map((candidate) => ({
                          disabled: !isUsableSource(candidate),
                          label: sourceSelectionLabel(candidate),
                          value: candidate.id,
                        }))}
                        placeholder={t("dataCatalog.viewEditor.sourceSearch")}
                        popupRender={(menu) => (
                          <>
                            {menu}
                            {hasMoreSources ? (
                              <div
                                className={styles.sourcePopupFooter}
                                onMouseDown={(event) => event.preventDefault()}
                              >
                                <AppButton
                                  loading={searching}
                                  onClick={() => {
                                    setSearching(true);
                                    setSourcePage((page) => page + 1);
                                  }}
                                >
                                  {t("dataCatalog.viewEditor.sourceMore")}
                                </AppButton>
                              </div>
                            ) : null}
                          </>
                        )}
                        searchValue={keyword}
                        showSearch
                        value={
                          source
                            ? { label: sourceSelectionLabel(source), value: source.id }
                            : undefined
                        }
                      />
                    </section>
                  )}
                  {compositeMode ? (
                    <>
                      <CompositeViewEditor
                        key={catalog.id + "/" + (resourceId ?? "")}
                        catalogId={catalog.id}
                        draft={compositeDraft}
                        savedDefinition={viewDefinition?.composite}
                        savedSchema={view?.schema}
                        savedSources={view?.sourceResources}
                        outputMetadata={{
                          fields: sqlFields,
                          previewSchema,
                          duplicateDisplayNames: duplicateSqlDisplayNames,
                          onChange: updateSqlField,
                        }}
                        onChange={setCompositeDraft}
                        onPreview={(definition) => void runCompositePreview(definition)}
                        previewError={currentCompositePreview?.error}
                        previewLoading={currentCompositePreview?.loading}
                        previewStale={Boolean(
                          compositePreviewRequest?.preview && !currentCompositePreview,
                        )}
                      />
                      <div className={styles.compositePreview}>
                        {currentCompositePreview?.preview && (
                          <LogicalViewPreviewRows preview={currentCompositePreview.preview} />
                        )}
                      </div>
                    </>
                  ) : sqlMode ? (
                    sqlDraft && (
                      <>
                        <SqlQueryViewEditor
                          key={catalog.id + "/" + (resourceId ?? "")}
                          catalogId={catalog.id}
                          query={sqlDraft.query}
                          generatedProjections={generatedSqlProjections}
                          preview={currentSqlPreview?.preview}
                          previewError={currentSqlPreview?.error}
                          previewLoading={currentSqlPreview?.loading}
                          savedSources={view?.sourceResources}
                          selectedTables={sqlTables}
                          onTableAdded={(table) => setSqlTables((tables) => [...tables, table])}
                          onChange={setSql}
                          onPreview={() => void runSqlPreview()}
                        />
                        <SqlQueryOutputFields
                          duplicateDisplayNames={duplicateSqlDisplayNames}
                          fields={sqlFields}
                          previewSchema={previewSchema}
                          onChange={updateSqlField}
                        />
                      </>
                    )
                  ) : (
                    <>
                      <section className={`${styles.configSection} ${styles.configGroup}`}>
                        <h2>{t("dataCatalog.viewEditor.fields")}</h2>
                        <div className={styles.tableScroll}>
                          <table className={styles.fieldTable}>
                            <thead>
                              <tr>
                                <th>{t("dataCatalog.viewEditor.sourceField")}</th>
                                <th>{t("dataCatalog.viewEditor.outputName")}</th>
                                <th>{t("dataCatalog.viewEditor.displayName")}</th>
                                <th>{t("dataCatalog.viewEditor.fieldType")}</th>
                                <th>{t("dataCatalog.resource.fieldFilterable")}</th>
                                <th aria-label="Actions" />
                              </tr>
                            </thead>
                            <tbody>
                              {fields.map((field, index) => {
                                const sourceField = sourceByName.get(sourceFieldName(field));
                                const duplicateOutputName = duplicateNames.output.has(
                                  field.name.trim(),
                                );
                                const duplicateDisplayName = duplicateNames.display.has(
                                  field.displayName?.trim() ?? "",
                                );
                                return (
                                  <tr key={`${field.originalName || field.name}-${index}`}>
                                    <td>
                                      <FieldIdentity
                                        field={sourceField}
                                        layout="inline"
                                        name={sourceField?.name || field.originalName || field.name}
                                        showNameWhenSame
                                      />
                                    </td>
                                    <td>
                                      <Input
                                        aria-describedby={
                                          duplicateOutputName
                                            ? `view-output-name-error-${index}`
                                            : undefined
                                        }
                                        aria-invalid={duplicateOutputName || undefined}
                                        aria-label={`${t("dataCatalog.viewEditor.outputName")} ${index + 1}`}
                                        count={fieldNameCount}
                                        onChange={(event) =>
                                          updateField(index, { name: event.target.value })
                                        }
                                        status={duplicateOutputName ? "error" : undefined}
                                        value={field.name}
                                      />
                                      {duplicateOutputName ? (
                                        <small
                                          className={styles.fieldError}
                                          id={`view-output-name-error-${index}`}
                                          role="alert"
                                        >
                                          {t("dataCatalog.viewEditor.duplicateOutputName", {
                                            name: field.name.trim(),
                                          })}
                                        </small>
                                      ) : null}
                                    </td>
                                    <td>
                                      <Input
                                        aria-describedby={
                                          duplicateDisplayName
                                            ? `view-display-name-error-${index}`
                                            : undefined
                                        }
                                        aria-invalid={duplicateDisplayName || undefined}
                                        aria-label={`${t("dataCatalog.viewEditor.displayName")} ${index + 1}`}
                                        count={fieldNameCount}
                                        onChange={(event) =>
                                          updateField(index, { displayName: event.target.value })
                                        }
                                        status={duplicateDisplayName ? "error" : undefined}
                                        value={field.displayName}
                                      />
                                      {duplicateDisplayName ? (
                                        <small
                                          className={styles.fieldError}
                                          id={`view-display-name-error-${index}`}
                                          role="alert"
                                        >
                                          {t("dataCatalog.viewEditor.duplicateDisplayName", {
                                            name: field.displayName?.trim(),
                                          })}
                                        </small>
                                      ) : null}
                                    </td>
                                    <td>{field.type}</td>
                                    <td>
                                      <Tooltip
                                        title={
                                          !canEnableFieldFiltering(field.type)
                                            ? t("dataCatalog.resource.filterableTypeUnsupported", {
                                                type: field.type,
                                              })
                                            : undefined
                                        }
                                      >
                                        <span>
                                          <Switch
                                            aria-label={t(
                                              "dataCatalog.resource.fieldFilterableLabel",
                                              {
                                                name: field.name,
                                              },
                                            )}
                                            checked={field.filterable === true}
                                            disabled={
                                              saving ||
                                              (!canEnableFieldFiltering(field.type) &&
                                                field.filterable !== true)
                                            }
                                            onChange={(filterable) =>
                                              updateField(index, { filterable })
                                            }
                                            size="small"
                                          />
                                        </span>
                                      </Tooltip>
                                    </td>
                                    <td className={styles.fieldActions}>
                                      <OutputFieldActions
                                        canMoveUp={index > 0}
                                        canMoveDown={index < fields.length - 1}
                                        onMove={(direction) => moveField(index, direction)}
                                        onRemove={() =>
                                          setFields((current) =>
                                            current.filter((_, position) => position !== index),
                                          )
                                        }
                                      />
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                        <SourceFieldAdder
                          fields={availableSourceFields}
                          fieldValue={sourceFieldName}
                          onChange={setFieldToAdd}
                          onAdd={addField}
                          placeholder={t(
                            sourceFields.length && !availableSourceFields.length
                              ? "dataCatalog.viewEditor.allSourceFieldsAdded"
                              : "dataCatalog.viewEditor.sourceField",
                          )}
                          value={selectedFieldToAdd ? fieldToAdd : undefined}
                        />
                      </section>
                      <section className={`${styles.configSection} ${styles.configGroup}`}>
                        <h2>{t("dataCatalog.viewEditor.fixedFilter")}</h2>
                        {unsupportedFilter ? (
                          <Alert
                            message={t("dataCatalog.viewEditor.unsupportedFilter")}
                            showIcon
                            type="error"
                          />
                        ) : null}
                        {filterNeedsReview ? (
                          <Alert
                            message={t("dataCatalog.viewEditor.filterNeedsReview")}
                            showIcon
                            type="warning"
                          />
                        ) : null}
                        <FilterTreeEditor
                          fields={sourceFields}
                          onChange={(next) => {
                            setFilter(next);
                            setFilterNeedsReview(false);
                          }}
                          queryPath={sourceFilterQueryPath(source)}
                          value={filter}
                        />
                      </section>
                      <section className={`${styles.configSection} ${styles.configGroup}`}>
                        <AppButton
                          htmlType="button"
                          disabled={
                            !source ||
                            !isUsableSource(source) ||
                            source.catalogId !== catalog.id ||
                            !fields.length
                          }
                          loading={currentDerivedPreview?.loading}
                          onClick={() => void runDerivedPreview()}
                        >
                          {t("dataCatalog.viewEditor.composite.preview")}
                        </AppButton>
                        {currentDerivedPreview?.error && (
                          <Alert
                            role="alert"
                            type="error"
                            showIcon
                            message={currentDerivedPreview.error.description}
                          />
                        )}
                        {derivedPreviewRequest?.preview && !currentDerivedPreview && (
                          <Alert
                            type="info"
                            message={t("dataCatalog.viewEditor.composite.previewStale")}
                          />
                        )}
                        {currentDerivedPreview?.preview && (
                          <LogicalViewPreviewRows preview={currentDerivedPreview.preview} />
                        )}
                      </section>
                    </>
                  )}
                </div>
              </Form>
            </div>
          </>
        )}
      </div>
      <footer className={styles.footer}>
        {!resourceId && currentStep === 1 ? (
          <AppButton
            disabled={saving}
            onClick={() => {
              setCurrentStep(0);
              setError(null);
            }}
          >
            {t("common.previous")}
          </AppButton>
        ) : null}
        <AppButton disabled={saving} onClick={returnToPrevious}>
          {t("dataCatalog.viewEditor.cancel")}
        </AppButton>
        <AppButton
          disabled={
            saving || sourceLocked || (!resourceId && currentStep === 0 && selectedType === null)
          }
          loading={saving}
          onClick={() => {
            if (!resourceId && currentStep === 0) {
              if (selectedType === "query") {
                if (!isTableCatalog) {
                  setError(t("dataCatalog.viewEditor.sqlRequiresTableCatalog"));
                  return;
                }
                if (!queryFormat) {
                  setError(t("dataCatalog.viewEditor.queryFormatRequired"));
                  return;
                }
              }
              setCurrentStep(1);
              setError(null);
            } else void save();
          }}
          type="primary"
        >
          {t(
            resourceId
              ? "dataCatalog.viewEditor.save"
              : currentStep === 0
                ? "common.next"
                : "dataCatalog.viewEditor.create",
          )}
        </AppButton>
      </footer>
    </section>
  );
}
