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
  PlusOutlined,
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
  type RequestErrorDetails,
} from "@/framework/request/error-message";
import { AppButton } from "@/framework/ui/common/AppButton";
import { SceneBackButton } from "@/framework/ui/common/SceneBackButton";
import { LimitedTagsSelect } from "@/framework/ui/common/LimitedTagsSelect";
import { SqlQueryOutputFields } from "@/modules/data-catalog/components/SqlQueryOutputFields";
import { SqlQueryViewEditor } from "@/modules/data-catalog/components/SqlQueryViewEditor";
import { FilterTreeEditor } from "@/modules/data-catalog/components/FilterTreeEditor";
import { FieldIdentity } from "@/modules/data-catalog/components/FieldIdentity";
import { OutputFieldActions } from "@/modules/data-catalog/components/OutputFieldActions";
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
  createDerivedView,
  createQueryView,
  getCatalogResource,
  listCatalogResourcePage,
  previewQueryView,
  updateDerivedView,
  updateQueryView,
} from "@/modules/data-catalog/services/resource.service";
import type {
  CatalogResource,
  QueryViewDraftInput,
  QueryViewSchemaField,
  ResourceSchemaField,
  SqlViewPreview,
} from "@/modules/data-catalog/types/data-catalog";
import { hasCatalogResourceOperation } from "@/modules/data-catalog/utils/resource-operations";
import { canManageDerivedViews } from "@/modules/data-catalog/lib/view-access";
import {
  duplicateFieldNames,
  queryViewFieldDisplayName,
} from "@/modules/data-catalog/lib/view-field-names";
import {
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
  const sqlView = view?.logicalType === "query";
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
        (sqlView ? canModify : hasCatalogOperation(target, "resource_manage")),
    };
  } catch (cause) {
    // A directly granted view can be edited even if its parent catalog is hidden.
    if (sqlView && canModify && isRequestForbidden(cause)) {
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

function sameQueryField(left: ResourceSchemaField, right: ResourceSchemaField) {
  return left.name === right.name && left.type === right.type;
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
  const [selectedType, setSelectedType] = useState<"derived" | "query" | null>(null);
  const enabled = view?.enabled !== false;
  const sqlMode = (view?.logicalType ?? selectedType) === "query";
  const canCreateSqlView = catalog?.category === "table";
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
  const previewSchema = currentSqlPreview?.preview?.schema;
  const sqlFields: QueryViewSchemaField[] = (previewSchema ?? fields).map((field) => {
    const previous =
      sqlFieldEdits.find((item) => sameQueryField(item, field)) ??
      fields.find((item) => sameQueryField(item, field));
    return {
      name: field.name,
      type: field.type,
      displayName: previous?.displayName ?? field.displayName,
      description: previous?.description ?? field.description,
      filterable:
        canEnableFieldFiltering(field.type) &&
        field.filterable !== false &&
        (previous?.filterable ?? true),
    };
  });
  const duplicateSqlDisplayNames = duplicateFieldNames(sqlFields.map(queryViewFieldDisplayName));

  const savedSourceId = view?.logicalViewDefinition?.sourceResourceId;
  const sourceNeedsReplacement = savedSourceId && (!source || source.catalogId !== catalog?.id);
  const sourceLocked = !sqlMode && unsupportedFilter && !sourceNeedsReplacement;
  const sourceFields = useMemo(() => source?.schema ?? [], [source]);
  const availableSourceFields = useMemo(() => {
    const boundFields = new Set(fields.map(sourceFieldName));
    return sourceFields.filter((field) => !boundFields.has(sourceFieldName(field)));
  }, [fields, sourceFields]);
  const selectedFieldToAdd = availableSourceFields.find(
    (field) => sourceFieldName(field) === fieldToAdd,
  );
  const sourceIdentity = (resource: CatalogResource) => (
    <span className={styles.sourceIdentity}>
      <strong>{resource.name}</strong>
      <small>{resource.sourceIdentifier}</small>
    </span>
  );
  const sourceSelectionLabel = (resource: CatalogResource) => (
    <span className={styles.sourceSelection}>
      {sourceIdentity(resource)}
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
      sourceId: sqlMode ? undefined : source?.id,
      fields,
      sqlFieldEdits,
      filter,
      sqlMode,
      queryFormat: sqlMode ? queryFormat : undefined,
      sql,
    });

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
        let currentSource: CatalogResource | null = null;
        if (target?.canEdit && currentView?.logicalViewDefinition?.sourceResourceId) {
          currentSource = await getCatalogResource(
            currentView.logicalViewDefinition.sourceResourceId,
          ).catch((cause: unknown) => {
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
            displayName: field.displayName || field.name,
          })) ?? [];
        setFields(viewFields);
        setSqlFieldEdits([]);
        setSqlPreviewRequest(undefined);
        const existingDefinition = currentView?.logicalViewDefinition;
        const existingSql = existingDefinition?.query;
        const existingFormat =
          existingDefinition && "queryFormat" in existingDefinition
            ? existingDefinition.queryFormat
            : undefined;
        setSelectedQueryFormat(undefined);
        setSqlTables([]);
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
    if (!catalog?.id || sqlMode || (!resourceId && currentStep === 0)) return;
    const currentCatalogId = catalog.id;
    const timer = window.setTimeout(
      () => {
        setSearching(true);
        const offset = sourcePage * SOURCE_PAGE_SIZE;
        void Promise.all(
          (["table", "index"] as const).map((category) =>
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
  }, [catalog?.id, currentStep, keyword, resourceId, sourcePage, sqlMode]);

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
        const apply = () => {
          if (generation !== sourceGeneration.current) return;
          setSource(detail);
          setError(null);
          setFields(detail.schema.map(draftField));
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

  const selectViewType = (type: "derived" | "query") => {
    if (selectedType === type) return;
    ++sourceGeneration.current;
    setSelectedType(type);
    setSource(null);
    setKeyword("");
    setSourcePage(0);
    setFields([]);
    setSqlFieldEdits([]);
    setSqlPreviewRequest(undefined);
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
    if (!resourceId && !canCreateSqlView) {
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
    if (!sqlMode && (!source || source.catalogId !== catalog.id || !isUsableSource(source))) {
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
    if (sqlMode && !previewSchema?.length) {
      setError(t("dataCatalog.viewEditor.sqlPreviewRequired"));
      return;
    }
    if (sqlMode && duplicateSqlDisplayNames.size > 0) {
      setError(t("dataCatalog.viewEditor.invalidFields"));
      return;
    }
    if (!sqlMode) {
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
        names.some((field) => !field || Array.from(field).length > MAX_OUTPUT_NAME_LENGTH) ||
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
      const filterError = filterValidationError(
        filter,
        sourceFields,
        sourceFilterQueryPath(source),
      );
      if (filterError) {
        setError(t(`dataCatalog.filter.errors.${filterError}`));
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
      if (sqlMode && sqlDraft) {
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
        const latestFields = new Map(
          latestSource.schema.map((field) => [field.originalName || field.name, field]),
        );
        const outputBindingChanged = fields.some((field) => {
          const latest = latestFields.get(field.originalName || field.name);
          return !latest || latest.type !== field.type;
        });
        const filterBindingChanged =
          filterValidationError(
            filter,
            latestSource.schema,
            sourceFilterQueryPath(latestSource),
          ) !== null;
        if (outputBindingChanged || filterBindingChanged) {
          setSource(latestSource);
          setError(t("dataCatalog.viewEditor.sourceSchemaChanged"));
          return;
        }
        const input = {
          ...draftMetadata,
          sourceResourceId: latestSource.id,
          schema: fields.map((field) => ({
            name: field.name.trim(),
            originalName: field.originalName,
            type: field.type,
            filterable: field.filterable,
            displayName: field.displayName?.trim(),
          })),
          filterCondition: filterToBackend(
            filter,
            latestSource.schema,
            sourceFilterQueryPath(latestSource),
          ),
        };
        saved =
          view && resourceId
            ? await updateDerivedView(resourceId, {
                ...input,
                expectedUpdateTime: view.expectedUpdateTime,
              })
            : await createDerivedView(input);
      }
      if (!isActiveSave()) return;
      void message.success(t("dataCatalog.viewEditor.saved"));
      void navigate(`/data-catalog/resource/${saved.id}`);
    } catch (cause) {
      if (!isActiveSave()) return;
      if (sqlMode && readErrorCode(cause) === "VegaBackend.LogicalView.SchemaMismatch") {
        setSqlPreviewRequest((latest) => (latest === currentSqlPreview ? undefined : latest));
        setError(t("dataCatalog.viewEditor.sqlSchemaChanged"));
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
      (view.logicalType !== "derived" && view.logicalType !== "query") ||
      !view.logicalViewDefinition)
  ) {
    return (
      <section className={styles.page}>
        <Alert message={t("dataCatalog.viewEditor.unsupported")} showIcon type="warning" />
      </section>
    );
  }

  const catalogNameOrId = catalog.name || catalog.id;
  const catalogLabel = sqlMode
    ? "dataCatalog.viewEditor.saveCatalog"
    : "dataCatalog.viewEditor.catalog";
  const catalogSummary = (
    <div className={styles.catalogSummary}>
      <strong title={catalogNameOrId}>{catalogNameOrId}</strong>
      <span>{t(catalog.name ? catalogLabel : "dataCatalog.viewEditor.saveCatalogId")}</span>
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
                  disabled={!canCreateSqlView}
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
                        canCreateSqlView
                          ? "dataCatalog.viewEditor.queryTypeDescription"
                          : "dataCatalog.viewEditor.sqlRequiresTableCatalog",
                      )}
                    </span>
                  </span>
                  <span aria-hidden="true" className={styles.typeChoiceCheck}>
                    {selectedType === "query" ? <CheckOutlined /> : null}
                  </span>
                </button>
                <button className={styles.typeChoice} disabled type="button">
                  <span className={styles.typeChoiceIcon}>
                    <ApartmentOutlined />
                  </span>
                  <span className={styles.typeChoiceCopy}>
                    <strong>{t("dataCatalog.viewEditor.compositeType")}</strong>
                    <span>{t("dataCatalog.viewEditor.compositeTypeDescription")}</span>
                  </span>
                  <span className={styles.typeChoiceUnavailable}>
                    {t("dataCatalog.viewEditor.typeUnavailable")}
                  </span>
                </button>
              </div>
              {selectedType === "query" && (
                <fieldset className={styles.queryFormat}>
                  <legend>{t("dataCatalog.viewEditor.queryFormat")}</legend>
                  <Radio.Group
                    aria-label={t("dataCatalog.viewEditor.queryFormat")}
                    value={queryFormat}
                    onChange={() => {
                      setSelectedQueryFormat("sql");
                      setError(null);
                    }}
                  >
                    <Radio value="sql">SQL</Radio>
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
                  {!sqlMode && (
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
                          const disabled = option.data.disabled;
                          return (
                            <div
                              className={
                                disabled
                                  ? `${styles.sourceOption} ${styles.sourceOptionDisabled}`
                                  : styles.sourceOption
                              }
                            >
                              {sourceIdentity(candidate)}
                              <Tag>{t(`dataCatalog.categories.${candidate.category}`)}</Tag>
                              {disabled ? (
                                <small>{t("dataCatalog.viewEditor.sourceBlocked")}</small>
                              ) : null}
                            </div>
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
                  {sqlMode ? (
                    sqlDraft && (
                      <>
                        <SqlQueryViewEditor
                          key={catalog.id + "/" + (resourceId ?? "")}
                          catalog={catalog}
                          query={sqlDraft.query}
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
                                          updateField(index, {
                                            name: event.target.value,
                                            originalName: sourceFieldName(field),
                                          })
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
                        <div className={styles.addField}>
                          <Select
                            aria-label={t("dataCatalog.viewEditor.sourceField")}
                            disabled={!availableSourceFields.length}
                            onChange={setFieldToAdd}
                            options={availableSourceFields.map((field) => ({
                              label: (
                                <FieldIdentity
                                  field={field}
                                  layout="inline"
                                  name={field.name}
                                  showNameWhenSame
                                />
                              ),
                              searchText: `${field.displayName ?? ""} ${field.name} ${field.originalName ?? ""} ${field.type}`,
                              value: sourceFieldName(field),
                            }))}
                            optionFilterProp="searchText"
                            placeholder={t(
                              sourceFields.length && !availableSourceFields.length
                                ? "dataCatalog.viewEditor.allSourceFieldsAdded"
                                : "dataCatalog.viewEditor.sourceField",
                            )}
                            showSearch
                            value={selectedFieldToAdd ? fieldToAdd : undefined}
                          />
                          <AppButton
                            disabled={!selectedFieldToAdd}
                            icon={<PlusOutlined aria-hidden="true" />}
                            onClick={addField}
                          >
                            {t("dataCatalog.viewEditor.addField")}
                          </AppButton>
                        </div>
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
                if (!canCreateSqlView) {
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
