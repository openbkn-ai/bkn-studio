/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import BigNumber from "bignumber.js";
import {
  precisionPreservingValueText,
  transformNumberLiteralJSONRequest,
} from "@/framework/request/precision-safe-json";
import { CopyOutlined } from "@ant-design/icons";
import { Alert, Button, Checkbox, Modal, Select, Spin, Tooltip } from "antd";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { writeTextToClipboard } from "@/framework/compat/clipboard";
import { useAppServices } from "@/framework/context/use-app-services";
import {
  extractRequestErrorDetails,
  isRequestForbidden,
  type RequestErrorDetails,
} from "@/framework/request/error-message";
import { TablePaginationBar } from "@/framework/ui/common/TablePaginationBar";
import { FieldIdentity } from "@/modules/data-catalog/components/FieldIdentity";
import { FilterTreeEditor } from "@/modules/data-catalog/components/FilterTreeEditor";
import {
  apiFilterOperationsForField,
  emptyFilterGroup,
  filterToBackend,
  filterValidationError,
  type FilterGroup,
  type FilterQueryPath,
} from "@/modules/data-catalog/lib/filter-tree";
import { isLocalIndexReadable } from "@/modules/data-catalog/lib/index-state";
import { supportsIndexBuild } from "@/modules/data-catalog/lib/resource-index-access";
import {
  resourceCountAsBigInt,
  resourceCountForPagination,
} from "@/modules/data-catalog/lib/resource-count";
import { resourceQueryBlockReason } from "@/modules/data-catalog/lib/resource-query-availability";
import {
  fixedFilterSourceBlockReason,
  isDerivedViewSourceCategory,
} from "@/modules/data-catalog/lib/view-query-source";
import {
  closeCatalogResourcePreviewCursor,
  previewCatalogResource,
} from "@/modules/data-catalog/services/resource.service";
import type {
  CatalogResource,
  ResourcePreviewQuery,
  ResourcePreviewResult,
} from "@/modules/data-catalog/types/data-catalog";
import { hasCatalogResourceOperation } from "@/modules/data-catalog/utils/resource-operations";

import styles from "./ResourcePreviewPanel.module.css";

export type ResourcePreviewData = ResourcePreviewResult & {
  warnings?: unknown[];
};

type ResourcePreviewPanelProps = {
  active: boolean;
  disabled?: boolean;
  disabledMessage?: string;
  connectorType?: string;
  resource: CatalogResource;
  loadPreview?: (
    id: string,
    query: ResourcePreviewQuery,
    signal: AbortSignal,
  ) => Promise<ResourcePreviewData | null>;
  initialPageSize?: number;
  pageSizeOptions?: string[];
  apiPagingEnabled?: boolean;
};

const DEFAULT_PAGE_SIZE = 10;
const INDEX_PREVIEW_PAGE_LIMIT = 10_000;
const PREVIEW_CONTENT_LENGTH = 20;
// Bound cell rendering separately from the original value used by the dialog and clipboard.
const MAX_TEXT_PREVIEW_LENGTH = 10_000;
const PREVIEW_COLUMN_MIN_WIDTH = 160;
const ROW_INDEX_WIDTH = 84;
const EMPTY_APPLIED_FILTER = emptyFilterGroup();
// These local Vega connectors keep a read session open for table and SQL view cursors.
const SQL_READ_SESSION_CONNECTORS = new Set([
  "mysql",
  "mariadb",
  "postgresql",
  "starrocks",
  "doris",
  "oracle",
  "hana",
  "sqlserver",
]);

type PreviewPagingMode = "single" | "cursor";

const PAGING_OPTIONS = [
  {
    mode: "cursor",
    title: "dataCatalog.preview.paging.sequential",
    description: "dataCatalog.preview.paging.sequentialHint",
  },
  {
    mode: "single",
    title: "dataCatalog.preview.paging.numbered",
    description: "dataCatalog.preview.paging.numberedHint",
  },
] as const;

function releasePreviewCursor(cursor: string) {
  // The server also expires the cursor if cleanup cannot reach it.
  void closeCatalogResourcePreviewCursor(cursor).catch(() => undefined);
}

const PROJECTION_ERROR_MESSAGES = new Map([
  ["VegaBackend.Query.InvalidParameter.OutputField", "dataCatalog.preview.invalidOutputField"],
  ["VegaBackend.Query.UnsupportedOutputField", "dataCatalog.preview.unsupportedOutputField"],
  ["VegaBackend.Query.NoQueryableFields", "dataCatalog.preview.noQueryableFields"],
]);

function isNumericType(type: string) {
  const lowered = type.toLowerCase();
  return (
    lowered.startsWith("int") ||
    lowered.startsWith("bigint") ||
    lowered === "large_integer" ||
    lowered.startsWith("decimal") ||
    lowered.startsWith("numeric") ||
    lowered.startsWith("float") ||
    lowered.startsWith("double")
  );
}

function isTextPreviewType(type: string) {
  const lowered = type.trim().toLowerCase();
  return lowered === "string" || lowered === "text";
}

function readDatasetFieldValue(value: unknown, name: string): unknown {
  if (Array.isArray(value)) {
    const matches = value
      .map((item) => readDatasetFieldValue(item, name))
      .filter((item) => item !== undefined);
    return matches.length ? matches : undefined;
  }
  if (value === null || typeof value !== "object") return undefined;

  const record = value as Record<string, unknown>;
  if (Object.hasOwn(record, name)) return record[name];

  for (let dot = name.lastIndexOf("."); dot > 0; dot = name.lastIndexOf(".", dot - 1)) {
    const parent = name.slice(0, dot);
    if (!Object.hasOwn(record, parent)) continue;

    const child = readDatasetFieldValue(record[parent], name.slice(dot + 1));
    if (child !== undefined) return child;
  }
  return undefined;
}

function formatPreviewCell(value: unknown) {
  if (value === null || value === undefined) {
    return "NULL";
  }
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (BigNumber.isBigNumber(value)) return precisionPreservingValueText(value);
  try {
    return transformNumberLiteralJSONRequest(value);
  } catch {
    return "";
  }
}

type PreviewCellDisplay = {
  text: string;
  tooltip?: string;
  fullText?: string;
};

function formatTextPreviewCell(value: unknown): PreviewCellDisplay {
  const text = formatPreviewCell(value);
  if (typeof value !== "string") {
    return { text };
  }
  if (text.length <= MAX_TEXT_PREVIEW_LENGTH) {
    return { text, tooltip: text, fullText: text };
  }
  if (typeof Intl.Segmenter !== "function") {
    // Keep the full-value control without risking a partial grapheme on older browsers.
    return { text: "…", tooltip: text, fullText: text };
  }
  // Stop at a complete grapheme so the rendering budget cannot split emoji or combining marks.
  let end = 0;
  for (const part of new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)) {
    const nextEnd = part.index + part.segment.length;
    if (nextEnd > MAX_TEXT_PREVIEW_LENGTH) break;
    end = nextEnd;
  }
  return { text: `${text.slice(0, end)}…`, tooltip: text, fullText: text };
}

function formatExpandablePreviewCell(value: unknown): PreviewCellDisplay {
  const text = formatPreviewCell(value);
  if (text.length <= PREVIEW_CONTENT_LENGTH) {
    return { text, tooltip: text };
  }
  return {
    text: `${text.slice(0, PREVIEW_CONTENT_LENGTH)}…`,
    tooltip: text,
    fullText: text,
  };
}

function formatBinaryPreviewCell(
  value: unknown,
  t: (key: string, options?: Record<string, unknown>) => string,
): PreviewCellDisplay {
  if (value === null || value === undefined) {
    return { text: "NULL" };
  }
  if (typeof value === "object" && value !== null) {
    const binaryValue = value as { byte_length?: unknown; data?: unknown; mode?: unknown };
    if (binaryValue.mode === "content" && typeof binaryValue.data === "string") {
      const content = binaryValue.data;
      if (content.length <= PREVIEW_CONTENT_LENGTH) {
        return { text: content, tooltip: content };
      }
      return {
        text: `${content.slice(0, PREVIEW_CONTENT_LENGTH)}…`,
        tooltip: content,
        fullText: content,
      };
    }
    const length = binaryValue.byte_length;
    if (typeof length === "number") {
      return { text: t("dataCatalog.preview.binaryContent", { count: length }) };
    }
  }
  return { text: t("dataCatalog.preview.binaryContentUnavailable") };
}

export function ResourcePreviewPanel(props: ResourcePreviewPanelProps) {
  // Query choices, results and in-flight requests belong to one resource.
  return <ResourcePreviewContent key={props.resource.id} {...props} />;
}

function ResourcePreviewContent({
  active,
  disabled = false,
  disabledMessage,
  connectorType,
  resource,
  loadPreview,
  initialPageSize = DEFAULT_PAGE_SIZE,
  pageSizeOptions,
  apiPagingEnabled = false,
}: ResourcePreviewPanelProps) {
  const { t } = useTranslation();
  const { message } = useAppServices();
  const [pageSize, setPageSize] = useState(initialPageSize);
  const acceptedPageSize = useRef(initialPageSize);
  const [page, setPage] = useState(1);
  const [pagingChoice, setPagingChoice] = useState<PreviewPagingMode>("cursor");
  const [pagingMode, setPagingMode] = useState<PreviewPagingMode | null>(null);
  const [result, setResult] = useState<ResourcePreviewData | null>(null);
  const [fullValue, setFullValue] = useState<{ field: string; text: string }>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<{
    message: string;
    description?: ReactNode;
    invalidResponse?: boolean;
    retryPage?: { page: number; pageSize: number };
    restartCursor?: boolean;
  } | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [sourceReadDetails, setSourceReadDetails] = useState<RequestErrorDetails | null>(null);
  const [sourceSelected, setSourceSelected] = useState(false);
  const [viewHasLocalIndex, setViewHasLocalIndex] = useState(false);
  const [binaryContent, setBinaryContent] = useState(false);
  const [filterDraft, setFilterDraft] = useState<FilterGroup>(emptyFilterGroup);
  const [appliedFilter, setAppliedFilter] = useState<FilterGroup>(emptyFilterGroup);
  const [reloadVersion, setReloadVersion] = useState(0);
  const [settingsPanel, setSettingsPanel] = useState<"filter" | "paging" | null>("paging");
  const [filterError, setFilterError] = useState<string | null>(null);
  const filterHintId = useId();
  const filterPanelId = useId();
  const filterToggle = useRef<HTMLButtonElement>(null);
  const pagingChoiceId = useId();
  const pagingPanelId = useId();
  const pagingToggle = useRef<HTMLButtonElement>(null);
  const requestVersionRef = useRef(0);
  const requestController = useRef<AbortController | null>(null);
  const cursorPages = useRef<ResourcePreviewData[]>([]);
  const liveCursor = useRef<string | undefined>(undefined);
  const queryBlockReason = resourceQueryBlockReason(resource);
  const resourceDisabled = queryBlockReason === "disabled";
  const resourceMissing = queryBlockReason === "missing";
  const resourceStale = queryBlockReason === "stale";
  const previewUnavailable = queryBlockReason !== null;
  const canQueryData = hasCatalogResourceOperation(resource, "query_data");
  const isApiResource = resource.category === "api";
  const hasLocalIndex =
    supportsIndexBuild(resource, "full") &&
    isLocalIndexReadable(resource.localIndexStatus) &&
    Boolean(resource.localIndexName);
  const isDerivedView = resource.category === "logical_view" && resource.logicalType === "derived";
  const sourceId = resource.logicalViewDefinition?.sourceResourceId;
  const invalidViewMetadata =
    resource.category === "logical_view" &&
    ((resource.logicalType !== "derived" &&
      resource.logicalType !== "composite" &&
      resource.logicalType !== "query") ||
      (isDerivedView &&
        (typeof sourceId !== "string" ||
          !sourceId.trim() ||
          !isDerivedViewSourceCategory(resource.sourceMetadata?.sourceCategory))));
  const isTableView = isDerivedView && resource.sourceMetadata?.sourceCategory === "table";
  const isDatasetView = isDerivedView && resource.sourceMetadata?.sourceCategory === "dataset";
  const sourceBlockReason = isTableView
    ? fixedFilterSourceBlockReason(resource.logicalViewDefinition?.filterCondition)
    : null;
  const canSwitchSource =
    hasLocalIndex ||
    (isTableView &&
      (viewHasLocalIndex || sourceSelected || Boolean(error || forbidden || sourceReadDetails)));
  const sourceSelectionAllowed =
    !invalidViewMetadata && canSwitchSource && sourceBlockReason === null;
  const sourceSwitchDisabled = !sourceSelectionAllowed || Boolean(error?.invalidResponse);
  const ignoreLocalIndex = sourceSelected && sourceSelectionAllowed;
  let sourceSwitchHintKey: string | undefined;
  if (sourceSwitchDisabled) {
    if (invalidViewMetadata) {
      sourceSwitchHintKey = "dataCatalog.preview.invalidViewMetadata";
    } else if (sourceBlockReason) {
      sourceSwitchHintKey =
        sourceBlockReason === "indexRequired"
          ? "dataCatalog.preview.fixedFilterRequiresIndex"
          : "dataCatalog.preview.fixedFilterSourceUnknown";
    } else if (isTableView && (error || forbidden || sourceReadDetails)) {
      sourceSwitchHintKey = "dataCatalog.preview.queryOriginalFailed";
    } else if (isTableView && (loading || !result)) {
      sourceSwitchHintKey = "dataCatalog.preview.queryOriginalLoading";
    } else if (result?.querySource === "source") {
      sourceSwitchHintKey = "dataCatalog.preview.queryOriginalAlreadyActive";
    } else {
      sourceSwitchHintKey = "dataCatalog.preview.queryOriginalUnavailable";
    }
  }
  const hasBinaryField =
    resource.category === "table" &&
    resource.schema.some((field) => field.type.trim().toLowerCase() === "binary");
  const queriesSource = !hasLocalIndex || ignoreLocalIndex;
  const isApiSource = isApiResource && queriesSource;
  const apiFilterUnavailable =
    isApiSource && !resource.schema.some((field) => apiFilterOperationsForField(field).length > 0);
  // Field-configured derived views use a separate paging runner that can reissue offsets.
  const isSQLView =
    resource.category === "logical_view" &&
    (resource.logicalType === "composite" || resource.logicalType === "query");
  const sqlReadSession = Boolean(connectorType && SQL_READ_SESSION_CONNECTORS.has(connectorType));
  const canChoosePaging =
    sqlReadSession && queriesSource && (isSQLView || resource.category === "table");
  const choosingPaging = canChoosePaging && pagingMode === null;
  const cursorPaging = canChoosePaging && pagingMode === "cursor";
  const editingFilters = settingsPanel === "filter" && !apiFilterUnavailable;
  const editingPaging = settingsPanel === "paging" && canChoosePaging && !invalidViewMetadata;
  const queryPath: FilterQueryPath =
    !queriesSource ||
    isDatasetView ||
    (resource.category === "dataset" &&
      isLocalIndexReadable(resource.localIndexStatus) &&
      Boolean(resource.localIndexName)) ||
    (isTableView &&
      !ignoreLocalIndex &&
      (viewHasLocalIndex || result?.querySource === "local_index"))
      ? "managed_local_index"
      : resource.category === "dataset" ||
          resource.category === "index" ||
          (resource.category === "logical_view" &&
            resource.sourceMetadata?.sourceCategory === "index")
        ? "local_index"
        : "source";
  const activeFilter =
    !apiFilterUnavailable &&
    filterValidationError(appliedFilter, resource.schema, queryPath, isApiSource) === null
      ? appliedFilter
      : EMPTY_APPLIED_FILTER;
  // An unfiltered request does not depend on the query path learned from its response.
  const filterQueryPath = activeFilter.children.length ? queryPath : "source";

  const load = useCallback(
    async (
      nextOffset: number,
      nextLimit: number,
      pendingPage?: number,
      cursor?: string,
      limitToIndexWindow = (hasLocalIndex || isDatasetView) && !ignoreLocalIndex,
    ) => {
      if (invalidViewMetadata || (cursor && requestController.current)) return;
      const requestVersion = ++requestVersionRef.current;
      requestController.current?.abort();
      const controller = new AbortController();
      requestController.current = controller;
      setLoading(true);
      setError(null);
      setForbidden(false);
      setSourceReadDetails(null);
      const hasFilter = activeFilter.children.length > 0;
      let targetPage = pendingPage;
      try {
        const query: ResourcePreviewQuery = {
          ...(hasBinaryField && queriesSource
            ? { binaryMode: binaryContent ? "content" : "metadata" }
            : {}),
          // The index can become readable between choosing a source cursor and opening it.
          ...(ignoreLocalIndex || (isSQLView && cursorPaging && !cursor)
            ? { ignoreLocalIndex: true }
            : {}),
          ...(hasFilter
            ? { filterCondition: filterToBackend(activeFilter, resource.schema, filterQueryPath) }
            : {}),
          limit: nextLimit,
          offset: nextOffset,
          ...(cursorPaging ? { paging: { mode: "cursor", ...(cursor ? { cursor } : {}) } } : {}),
        };
        const readPage = (pageQuery: ResourcePreviewQuery) => {
          const request =
            limitToIndexWindow && !cursorPaging
              ? {
                  ...pageQuery,
                  limit: Math.min(pageQuery.limit, INDEX_PREVIEW_PAGE_LIMIT - pageQuery.offset),
                }
              : pageQuery;
          return loadPreview
            ? loadPreview(resource.id, request, controller.signal)
            : previewCatalogResource(resource.id, request);
        };
        let data = await readPage(query);
        if (!data) return;
        if (requestVersion !== requestVersionRef.current) {
          // The request can still open or advance a cursor after the client changes views.
          if (cursorPaging && data.nextCursor) {
            releasePreviewCursor(data.nextCursor);
          }
          return;
        }
        if (
          !cursorPaging &&
          targetPage !== undefined &&
          nextOffset > 0 &&
          data.total !== undefined &&
          (isApiResource || data.rows.length === 0)
        ) {
          const total = resourceCountAsBigInt(data.total);
          if (BigInt(nextOffset) >= total) {
            targetPage = 1;
            // The first page also stays in range if the source shrinks again.
            if (total > 0n) {
              data = await readPage({ ...query, offset: 0 });
              if (!data || requestVersion !== requestVersionRef.current) return;
            } else {
              data = { ...data, rows: [] };
            }
          }
        }
        if (
          isDerivedView &&
          data.querySource !== "local_index" &&
          (isDatasetView || data.querySource !== "source")
        ) {
          setError({ message: t("dataCatalog.preview.invalidQuerySource"), invalidResponse: true });
          setResult(null);
          return;
        }
        if (cursorPaging) {
          liveCursor.current = data.nextCursor;
          cursorPages.current.push(data);
        }
        setResult(data);
        if (targetPage !== undefined) {
          acceptedPageSize.current = nextLimit;
          setPage(targetPage);
          setPageSize(nextLimit);
        }
        if (isTableView && !ignoreLocalIndex) {
          // A forced source response must not remove the option to switch back to the index.
          setViewHasLocalIndex(data.querySource === "local_index");
        }
      } catch (loadError) {
        if (controller.signal.aborted) return;
        if (requestVersion !== requestVersionRef.current) {
          return;
        }
        // Reading rows is granted separately from seeing the table's structure. The panel loads on
        // its own, so a bare 403 leaves the user guessing whether the table, the connection or
        // their own access is the problem — name it instead.
        const details = extractRequestErrorDetails(loadError);
        const sourceDenied = details.code === "VegaBackend.Resource.SourceReadForbidden";
        const forbiddenResponse = isRequestForbidden(loadError);
        if (cursor) {
          releasePreviewCursor(cursor);
          liveCursor.current = undefined;
          if (!sourceDenied && !forbiddenResponse) {
            // A failed response can arrive after the server has advanced the cursor.
            const last = cursorPages.current.at(-1);
            if (last) {
              const cachedPage = { ...last, nextCursor: undefined };
              cursorPages.current[cursorPages.current.length - 1] = cachedPage;
              setResult(cachedPage);
            }
            setError({
              message: t("dataCatalog.preview.paging.continuationFailed"),
              description: details.description,
              restartCursor: true,
            });
            return;
          }
          cursorPages.current = [];
        }
        const retryPage =
          !sourceDenied && !forbiddenResponse
            ? { page: targetPage ?? 1, pageSize: nextLimit }
            : undefined;
        setSourceReadDetails(sourceDenied ? details : null);
        setForbidden(!sourceDenied && forbiddenResponse);
        if (targetPage === undefined || !retryPage) setResult(null);
        if (details.code === "VegaBackend.Resource.QueryValueExceedsKeywordLimit") {
          const field = details.metadata?.field;
          const limit = details.metadata?.limit;
          const validParameters =
            typeof field === "string" &&
            field.trim().length > 0 &&
            typeof limit === "number" &&
            Number.isSafeInteger(limit) &&
            limit > 0;
          setError({
            retryPage,
            message: validParameters
              ? t("dataCatalog.preview.keywordLimitExceeded", { field, limit })
              : t("dataCatalog.preview.keywordLimitExceededGeneric"),
            description: t(
              !ignoreLocalIndex && (hasLocalIndex || (isTableView && sourceBlockReason === null))
                ? "dataCatalog.preview.keywordLimitSourceHint"
                : "dataCatalog.preview.keywordLimitShortenHint",
            ),
          });
          return;
        }
        if (
          isApiResource &&
          hasFilter &&
          details.code === "VegaBackend.Query.InvalidParameter" &&
          details.metadata?.stage === "request" &&
          details.metadata.upstream_status === 0 &&
          details.details
        ) {
          setError({
            retryPage,
            message: details.description,
            description: (
              <>
                <div>{details.details}</div>
                <div>{t("dataCatalog.preview.apiFilterRequestHint")}</div>
              </>
            ),
          });
          return;
        }
        const projectionMessage = PROJECTION_ERROR_MESSAGES.get(details.code ?? "");
        const explanation = projectionMessage ? t(projectionMessage) : details.description;
        setError({
          retryPage,
          message: explanation,
          ...(projectionMessage &&
          details.descriptionSource === "response" &&
          details.description !== explanation
            ? { description: details.description }
            : {}),
        });
      } finally {
        if (requestVersion === requestVersionRef.current) {
          requestController.current = null;
          setLoading(false);
        }
      }
    },
    [
      resource.id,
      loadPreview,
      resource.schema,
      ignoreLocalIndex,
      binaryContent,
      hasBinaryField,
      hasLocalIndex,
      invalidViewMetadata,
      isApiResource,
      isDatasetView,
      isDerivedView,
      isSQLView,
      isTableView,
      sourceBlockReason,
      queriesSource,
      filterQueryPath,
      activeFilter,
      cursorPaging,
      t,
    ],
  );

  useEffect(() => {
    if (active) return;
    setFilterDraft(emptyFilterGroup());
    setAppliedFilter(emptyFilterGroup());
    setSettingsPanel(pagingMode === null ? "paging" : null);
  }, [active, pagingMode]);

  useEffect(() => {
    // Recheck existing feedback without validating an untouched draft or applying it automatically.
    setFilterError((current) => {
      if (current === null) return null;
      const validation = filterValidationError(
        filterDraft,
        resource.schema,
        queryPath,
        isApiSource,
      );
      return validation ? t(`dataCatalog.filter.errors.${validation}`) : null;
    });
  }, [filterDraft, isApiSource, queryPath, resource.schema, t]);

  useEffect(() => {
    if (!appliedFilter.children.length || activeFilter.children.length) return;
    setAppliedFilter(emptyFilterGroup());
    setFilterError(t("dataCatalog.preview.filterUnavailableForSource"));
    setSettingsPanel("filter");
  }, [activeFilter.children.length, appliedFilter.children.length, t]);

  useEffect(() => {
    if (canChoosePaging) {
      setSettingsPanel((current) => current ?? "paging");
    } else {
      setPagingMode(null);
    }
  }, [canChoosePaging]);

  useEffect(() => {
    if (!active || disabled || previewUnavailable || !canQueryData || invalidViewMetadata) {
      requestVersionRef.current += 1;
      return;
    }
    if (choosingPaging) {
      setResult(null);
      setError(null);
      setForbidden(false);
      setSourceReadDetails(null);
      setLoading(false);
      return;
    }
    if (!isApiResource) {
      setPage(1);
      setPageSize(initialPageSize);
    }
    if (cursorPaging) setResult(null);
    const closeLiveCursor = () => {
      const cursor = liveCursor.current;
      liveCursor.current = undefined;
      if (cursor) releasePreviewCursor(cursor);
    };
    const closeOnPageHide = (event: PageTransitionEvent) => {
      if (event.persisted) return;
      requestVersionRef.current += 1;
      closeLiveCursor();
    };
    if (cursorPaging) window.addEventListener("pagehide", closeOnPageHide);
    const firstPageSize =
      isApiResource &&
      (!pageSizeOptions || pageSizeOptions.includes(String(acceptedPageSize.current)))
        ? acceptedPageSize.current
        : initialPageSize;
    void load(0, firstPageSize, isApiResource || cursorPaging ? 1 : undefined);
    return () => {
      if (cursorPaging) window.removeEventListener("pagehide", closeOnPageHide);
      requestVersionRef.current += 1;
      requestController.current?.abort();
      requestController.current = null;
      closeLiveCursor();
      cursorPages.current = [];
    };
  }, [
    active,
    isApiResource,
    initialPageSize,
    pageSizeOptions,
    canQueryData,
    choosingPaging,
    cursorPaging,
    disabled,
    reloadVersion,
    invalidViewMetadata,
    load,
    previewUnavailable,
    resource.id,
  ]);

  const offset = (page - 1) * pageSize;

  if (disabled) {
    return (
      <Alert
        message={disabledMessage ?? t("dataCatalog.gate.catalogDisabledShort")}
        showIcon
        type="warning"
      />
    );
  }

  if (previewUnavailable) {
    const discoveryFailed =
      resource.category !== "dataset" && resource.lastDiscoverStatus === "error";
    return (
      <Alert
        description={t(
          resourceDisabled
            ? "dataCatalog.preview.resourceDisabledDescription"
            : resourceMissing
              ? "dataCatalog.preview.resourceMissingDescription"
              : resourceStale
                ? "dataCatalog.preview.resourceStaleDescription"
                : discoveryFailed
                  ? "dataCatalog.preview.metadataDiscoveryFailedDescription"
                  : "dataCatalog.preview.metadataUnavailableDescription",
        )}
        message={t(
          resourceDisabled
            ? "dataCatalog.preview.resourceDisabled"
            : resourceMissing
              ? "dataCatalog.preview.resourceMissing"
              : resourceStale
                ? "dataCatalog.preview.resourceStale"
                : discoveryFailed
                  ? "dataCatalog.preview.metadataDiscoveryFailed"
                  : "dataCatalog.preview.metadataUnavailable",
        )}
        showIcon
        type="error"
      />
    );
  }

  if (!canQueryData) {
    return (
      <Alert
        description={t("dataCatalog.preview.noQueryPermissionDescription")}
        message={t("dataCatalog.preview.noQueryPermission")}
        showIcon
        type="warning"
      />
    );
  }

  const backendTotal = result?.total ?? 0;
  const rows = result?.rows ?? [];
  const isEmptyPage = result?.rows.length === 0;
  const fetched = offset + rows.length;
  const totalUnreliable =
    !appliedFilter.children.length &&
    !resource.logicalViewDefinition?.filterCondition &&
    rows.length === pageSize &&
    resourceCountAsBigInt(backendTotal) < BigInt(fetched);
  const usesApiPaging = isApiSource && apiPagingEnabled;
  const total = usesApiPaging
    ? resourceCountForPagination(backendTotal)
    : resourceCountForPagination(backendTotal, fetched, totalUnreliable ? resource.rowCount : null);
  const usesIndexPaging =
    result?.querySource === "local_index" ||
    resource.category === "index" ||
    resource.category === "dataset" ||
    isDatasetView ||
    (isDerivedView && resource.sourceMetadata?.sourceCategory === "index");
  const indexWindowLimited =
    usesIndexPaging && result?.total !== undefined && total > INDEX_PREVIEW_PAGE_LIMIT;
  const paginationTotal = indexWindowLimited ? INDEX_PREVIEW_PAGE_LIMIT : total;
  const unknownTotalPagingEnabled = !isApiSource || apiPagingEnabled;
  const nextPageExceedsIndexWindow =
    usesIndexPaging && offset + 2 * pageSize > INDEX_PREVIEW_PAGE_LIMIT;
  const warnAboutNumberedPaging =
    !choosingPaging &&
    !editingPaging &&
    !cursorPaging &&
    !invalidViewMetadata &&
    (resource.category === "table" || resource.category === "logical_view" || usesIndexPaging);
  const canReadNextPage = isApiSource
    ? !isEmptyPage
    : rows.length === pageSize && !nextPageExceedsIndexWindow;
  const showTotal = (count: number) =>
    t("common.total", { total: usesApiPaging ? backendTotal : count });
  const columns =
    resource.category === "table" || resource.category === "logical_view"
      ? resource.schema.filter((field) => field.type.trim().toLowerCase() !== "other")
      : resource.schema;

  const handlePaginationChange = (nextPage: number, nextPageSize: number) => {
    const resolvedPageSize = nextPageSize || pageSize;
    const resolvedPage = resolvedPageSize !== pageSize ? 1 : nextPage;
    const nextOffset = (resolvedPage - 1) * resolvedPageSize;
    const limitToIndexWindow = !ignoreLocalIndex && usesIndexPaging;
    if (limitToIndexWindow && nextOffset >= INDEX_PREVIEW_PAGE_LIMIT) return;
    void load(nextOffset, resolvedPageSize, resolvedPage, undefined, limitToIndexWindow);
  };

  const handleCursorPageChange = (nextPage: number) => {
    if (requestController.current) return;
    const cached = cursorPages.current[nextPage - 1];
    if (cached) {
      setPage(nextPage);
      setResult(cached);
      return;
    }
    if (nextPage === cursorPages.current.length + 1 && liveCursor.current) {
      void load((nextPage - 1) * pageSize, pageSize, nextPage, liveCursor.current);
    }
  };

  const failedPage = error?.retryPage;
  const showPreviousPage = Boolean((failedPage || error?.restartCursor) && result);
  const queryError = error ? (
    <Alert
      role="alert"
      description={error.description}
      message={error.message}
      showIcon
      type="error"
      action={
        error.restartCursor ? (
          <Button onClick={() => setReloadVersion((version) => version + 1)}>
            {t("dataCatalog.preview.paging.restart")}
          </Button>
        ) : failedPage ? (
          <Button onClick={() => handlePaginationChange(failedPage.page, failedPage.pageSize)}>
            {t("common.retry")}
          </Button>
        ) : undefined
      }
    />
  ) : null;

  const copyFullValue = () => {
    if (!fullValue) return;
    void writeTextToClipboard(fullValue.text)
      .then(() => message.success(t("dataCatalog.preview.copyFullValueSuccess")))
      .catch(() => message.error(t("dataCatalog.preview.copyFullValueFailed")));
  };

  const finishFilterEditing = () => {
    if (choosingPaging) {
      setSettingsPanel("paging");
      filterToggle.current?.focus();
    }
  };

  return (
    <div className={styles.panel}>
      <div className={styles.metaRow}>
        <div className={styles.previewControls}>
          {canChoosePaging ? (
            <Button
              aria-controls={editingPaging ? pagingPanelId : undefined}
              aria-expanded={editingPaging}
              className={styles.settingsToggle}
              disabled={invalidViewMetadata}
              onClick={() => {
                if (!editingPaging && pagingMode) setPagingChoice(pagingMode);
                setSettingsPanel(editingPaging ? null : "paging");
              }}
              ref={pagingToggle}
            >
              {t(
                editingPaging
                  ? "dataCatalog.preview.paging.collapse"
                  : "dataCatalog.preview.paging.change",
              )}
            </Button>
          ) : null}
          <Button
            aria-controls={editingFilters ? filterPanelId : undefined}
            aria-expanded={editingFilters}
            aria-describedby={apiFilterUnavailable ? filterHintId : undefined}
            className={styles.settingsToggle}
            disabled={invalidViewMetadata || apiFilterUnavailable}
            onClick={() =>
              setSettingsPanel(editingFilters ? (choosingPaging ? "paging" : null) : "filter")
            }
            ref={filterToggle}
          >
            {t(
              editingFilters ? "dataCatalog.preview.collapseFilter" : "dataCatalog.preview.filter",
            )}
            {activeFilter.children.length ? ` (${activeFilter.children.length})` : ""}
          </Button>
          {apiFilterUnavailable ? (
            <span id={filterHintId} className={styles.dataSource}>
              {t("dataCatalog.apiResource.invocation.noFilterableFields")}
            </span>
          ) : null}
          {!isApiResource || hasLocalIndex ? (
            <Tooltip
              title={sourceSwitchHintKey ? t(sourceSwitchHintKey) : undefined}
              trigger={["hover", "focus"]}
            >
              <span tabIndex={sourceSwitchDisabled ? 0 : undefined}>
                <Checkbox
                  checked={ignoreLocalIndex}
                  disabled={sourceSwitchDisabled}
                  onChange={(event) => {
                    setSourceSelected(event.target.checked);
                    if (!event.target.checked) {
                      setBinaryContent(false);
                    }
                  }}
                >
                  {t("dataCatalog.preview.queryOriginalSource")}
                </Checkbox>
              </span>
            </Tooltip>
          ) : null}
          {hasBinaryField ? (
            <Checkbox
              checked={binaryContent}
              disabled={!queriesSource}
              onChange={(event) => setBinaryContent(event.target.checked)}
            >
              {t("dataCatalog.preview.loadBinaryContent")}
            </Checkbox>
          ) : null}
          {!invalidViewMetadata && result?.querySource ? (
            <span className={styles.dataSource}>
              {t(
                result.querySource === "local_index"
                  ? "dataCatalog.preview.dataSourceIndex"
                  : "dataCatalog.preview.dataSourceOriginal",
              )}
            </span>
          ) : null}
        </div>
      </div>
      {editingFilters ? (
        <div className={styles.previewSettings} id={filterPanelId}>
          <FilterTreeEditor
            apiFilter={isApiSource}
            fields={resource.schema}
            queryPath={queryPath}
            onChange={(next) => {
              setFilterDraft(next);
              setFilterError(null);
            }}
            value={filterDraft}
          />
          {filterError ? <Alert message={filterError} showIcon type="error" /> : null}
          <div className={styles.filterActions}>
            <Button
              type="primary"
              onClick={() => {
                const validation = filterValidationError(
                  filterDraft,
                  resource.schema,
                  queryPath,
                  isApiSource,
                );
                if (validation) {
                  setFilterError(t(`dataCatalog.filter.errors.${validation}`));
                  return;
                }
                setFilterError(null);
                if (filterDraft === appliedFilter && error) {
                  setReloadVersion((version) => version + 1);
                } else {
                  if (isApiResource && filterDraft !== appliedFilter) setResult(null);
                  setAppliedFilter(filterDraft);
                }
                finishFilterEditing();
              }}
            >
              {t("dataCatalog.preview.applyFilter")}
            </Button>
            <Button
              onClick={() => {
                if (isApiResource && appliedFilter.children.length) setResult(null);
                setFilterDraft(emptyFilterGroup());
                setAppliedFilter(emptyFilterGroup());
                setFilterError(null);
                finishFilterEditing();
              }}
            >
              {t("dataCatalog.preview.clearFilter")}
            </Button>
          </div>
        </div>
      ) : null}
      {editingPaging ? (
        <form
          className={styles.previewSettings}
          id={pagingPanelId}
          onSubmit={(event) => {
            event.preventDefault();
            if (pagingChoice !== pagingMode) {
              setResult(null);
              setPagingMode(pagingChoice);
            } else if (!result && failedPage?.page === 1 && !loading) {
              setReloadVersion((version) => version + 1);
            }
            setSettingsPanel(null);
            pagingToggle.current?.focus();
          }}
        >
          <fieldset className={styles.pagingChoices}>
            <legend className={styles.pagingTitle}>{t("dataCatalog.preview.paging.title")}</legend>
            <div className={styles.pagingOptions}>
              {PAGING_OPTIONS.map(({ mode, title, description }) => {
                const titleId = `${pagingChoiceId}-${mode}-title`;
                const hintId = `${pagingChoiceId}-${mode}-hint`;
                return (
                  <label className={styles.pagingOption} key={mode}>
                    <input
                      aria-describedby={hintId}
                      aria-labelledby={titleId}
                      checked={pagingChoice === mode}
                      name={pagingChoiceId}
                      onChange={() => setPagingChoice(mode)}
                      type="radio"
                      value={mode}
                    />
                    <span className={styles.pagingOptionText}>
                      <span className={styles.pagingOptionTitle} id={titleId}>
                        {t(title)}
                      </span>
                      <span className={styles.pagingHint} id={hintId}>
                        {t(description)}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
          <Button className={styles.pagingSubmit} htmlType="submit" type="primary">
            {t("dataCatalog.preview.paging.start")}
          </Button>
        </form>
      ) : null}
      {warnAboutNumberedPaging ? (
        <Alert
          message={t("dataCatalog.preview.paging.numberedWarning")}
          role="note"
          showIcon
          type="warning"
        />
      ) : null}
      {showPreviousPage ? queryError : null}
      {invalidViewMetadata ? (
        <Alert message={t("dataCatalog.preview.invalidViewMetadata")} showIcon type="error" />
      ) : choosingPaging ? (
        !editingPaging && !editingFilters ? (
          <div className={styles.emptyCell}>{t("dataCatalog.preview.paging.selectToView")}</div>
        ) : null
      ) : sourceReadDetails ? (
        <Alert
          description={
            <>
              <div>
                {t(
                  resource.category === "table"
                    ? "dataCatalog.preview.sourceReadForbiddenDescription"
                    : "dataCatalog.preview.sourceReadForbiddenGenericDescription",
                )}
              </div>
              {sourceReadDetails.descriptionSource === "response" ? (
                <div>{sourceReadDetails.description}</div>
              ) : null}
            </>
          }
          message={
            resource.category === "table"
              ? t("dataCatalog.preview.sourceReadForbidden", {
                  source: resource.sourceIdentifier || resource.name,
                })
              : t("dataCatalog.preview.sourceReadForbiddenGeneric")
          }
          showIcon
          type="warning"
        />
      ) : forbidden ? (
        <Alert
          description={t("dataCatalog.preview.noQueryPermissionDescription")}
          message={t("dataCatalog.preview.noQueryPermission")}
          showIcon
          type="warning"
        />
      ) : error && !showPreviousPage ? (
        queryError
      ) : (
        <Spin spinning={loading} wrapperClassName={styles.tableSection}>
          <div className={styles.tableWrap}>
            <table
              className={styles.table}
              style={{ minWidth: ROW_INDEX_WIDTH + columns.length * PREVIEW_COLUMN_MIN_WIDTH }}
            >
              <colgroup>
                <col style={{ width: ROW_INDEX_WIDTH }} />
                {columns.map((field) => (
                  <col key={field.name} />
                ))}
              </colgroup>
              <thead>
                <tr>
                  <th className={[styles.rowIndexHead, styles.rowIndex].join(" ")}>#</th>
                  {columns.map((field) => {
                    const displayName = field.displayName?.trim() || field.name;
                    const description = field.description?.trim();
                    return (
                      <th key={field.name}>
                        <Tooltip
                          classNames={{ root: styles.previewValueTooltip }}
                          trigger={["hover", "focus", "click"]}
                          title={
                            <>
                              <div aria-hidden="true">{displayName}</div>
                              {displayName !== field.name ? (
                                <div aria-hidden="true">{field.name}</div>
                              ) : null}
                              {description ? <div>{description}</div> : null}
                            </>
                          }
                        >
                          <button className={styles.previewFieldButton} type="button">
                            <FieldIdentity
                              field={{ ...field, description: undefined }}
                              name={field.name}
                            />
                          </button>
                        </Tooltip>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, rowIndex) => (
                  <tr key={offset + rowIndex}>
                    <td className={styles.rowIndex}>{offset + rowIndex + 1}</td>
                    {columns.map((field) => {
                      const value =
                        resource.category === "dataset"
                          ? readDatasetFieldValue(row, field.name)
                          : Object.hasOwn(row, field.name)
                            ? row[field.name]
                            : undefined;
                      const isNull = value === null;
                      const unavailable =
                        (field.type.trim().toLowerCase() === "binary" ||
                          (field.type.trim().toLowerCase() === "other" &&
                            result?.querySource === "local_index")) &&
                        value !== null &&
                        typeof value === "object" &&
                        "mode" in value &&
                        value.mode === "unavailable";
                      const stateDisplay: PreviewCellDisplay | undefined =
                        value === undefined
                          ? {
                              text: t("dataCatalog.preview.fieldNotReturned"),
                              tooltip: t("dataCatalog.preview.fieldNotReturnedHint"),
                            }
                          : unavailable
                            ? {
                                text: t(
                                  field.type.trim().toLowerCase() === "binary"
                                    ? "dataCatalog.preview.binaryContentUnavailable"
                                    : "dataCatalog.preview.fieldContentUnavailable",
                                ),
                                tooltip: t(
                                  "reason" in value && value.reason === "not_requested"
                                    ? "dataCatalog.preview.contentNotRequested"
                                    : field.type.trim().toLowerCase() === "binary"
                                      ? "dataCatalog.preview.binaryContentUnavailableHint"
                                      : "dataCatalog.preview.fieldContentUnavailableHint",
                                ),
                              }
                            : undefined;
                      const binaryDisplay =
                        field.type.trim().toLowerCase() === "binary"
                          ? formatBinaryPreviewCell(value, t)
                          : undefined;
                      const otherDisplay =
                        field.type.trim().toLowerCase() === "other"
                          ? formatExpandablePreviewCell(value)
                          : undefined;
                      const textDisplay = isTextPreviewType(field.type)
                        ? formatTextPreviewCell(value)
                        : undefined;
                      const display = stateDisplay ?? binaryDisplay ?? otherDisplay ?? textDisplay;
                      const text = display?.text ?? formatPreviewCell(value);
                      const tooltip = display?.tooltip ?? text;
                      const fullText = display?.fullText;
                      return (
                        <td
                          className={[
                            isNumericType(field.type) ? styles.numericCell : "",
                            isNull ? styles.nullCell : "",
                          ]
                            .filter(Boolean)
                            .join(" ")}
                          key={field.name}
                        >
                          <Tooltip
                            classNames={fullText ? { root: styles.previewValueTooltip } : undefined}
                            title={tooltip}
                          >
                            {fullText ? (
                              <button
                                aria-label={
                                  text.trim()
                                    ? undefined
                                    : t("dataCatalog.preview.fullValue", { field: field.name })
                                }
                                className={[
                                  styles.previewValueButton,
                                  textDisplay ? styles.textPreviewValue : "",
                                ]
                                  .filter(Boolean)
                                  .join(" ")}
                                onClick={() => setFullValue({ field: field.name, text: fullText })}
                                type="button"
                              >
                                {text}
                              </button>
                            ) : (
                              <span className={styles.previewValueText}>{text}</span>
                            )}
                          </Tooltip>
                        </td>
                      );
                    })}
                  </tr>
                ))}
                {rows.length === 0 && !loading ? (
                  <tr>
                    <td colSpan={columns.length + 1} className={styles.emptyCell}>
                      {t("dataCatalog.preview.empty")}
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </Spin>
      )}
      {indexWindowLimited ? (
        <Alert
          message={t("dataCatalog.preview.indexPageLimit", {
            limit: INDEX_PREVIEW_PAGE_LIMIT,
            total,
          })}
          showIcon
          type="info"
        />
      ) : null}
      {result?.warnings?.length ? (
        <Alert type="warning" showIcon message={t("dataCatalog.apiResource.warnings")} />
      ) : null}
      {result && (cursorPaging || result.total === undefined) ? (
        <div className={styles.unknownPagination}>
          {result.total === undefined ? (
            <span>
              {t("dataCatalog.apiResource.total")}: {t("dataCatalog.apiResource.unknown")}
            </span>
          ) : (
            <span>{t("common.total", { total: result.total })}</span>
          )}
          {unknownTotalPagingEnabled ? (
            <div className={styles.unknownPaginationStatus} role="status">
              <span>{t("dataCatalog.apiResource.currentPage", { page })}</span>
              {isEmptyPage ? <span>{t("dataCatalog.apiResource.endOfResults")}</span> : null}
            </div>
          ) : null}
          <Button
            disabled={loading || !unknownTotalPagingEnabled || page === 1}
            onClick={() =>
              cursorPaging
                ? handleCursorPageChange(page - 1)
                : handlePaginationChange(page - 1, pageSize)
            }
          >
            {t("dataCatalog.apiResource.previousPage")}
          </Button>
          <Button
            disabled={
              loading ||
              !unknownTotalPagingEnabled ||
              (cursorPaging ? !result.nextCursor : !canReadNextPage)
            }
            onClick={() =>
              cursorPaging
                ? handleCursorPageChange(page + 1)
                : handlePaginationChange(page + 1, pageSize)
            }
          >
            {t("dataCatalog.apiResource.nextPage")}
          </Button>
          {pageSizeOptions && !cursorPaging ? (
            <Select
              aria-label={t("dataCatalog.apiResource.pageSize")}
              value={String(pageSize)}
              options={pageSizeOptions.map((value) => ({ value, label: value }))}
              onChange={(value) => handlePaginationChange(1, Number(value))}
            />
          ) : null}
        </div>
      ) : result && usesApiPaging && paginationTotal === 0 ? (
        <div className={styles.metaRow} role="status">
          {showTotal(0)}
        </div>
      ) : paginationTotal > 0 && (!usesApiPaging || result) ? (
        <TablePaginationBar
          current={page}
          onChange={handlePaginationChange}
          pageSize={pageSize}
          pageSizeOptions={pageSizeOptions}
          showSizeChanger
          showTotal={showTotal}
          total={paginationTotal}
        />
      ) : null}
      <Modal
        footer={
          <Button
            aria-label={t("dataCatalog.preview.copyFullValue")}
            icon={<CopyOutlined />}
            onClick={copyFullValue}
          >
            {t("dataCatalog.preview.copyFullValue")}
          </Button>
        }
        onCancel={() => setFullValue(undefined)}
        open={Boolean(fullValue)}
        title={
          fullValue ? t("dataCatalog.preview.fullValue", { field: fullValue.field }) : undefined
        }
        width={720}
      >
        <pre className={styles.fullPreviewValue}>{fullValue?.text}</pre>
      </Modal>
    </div>
  );
}
