/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Alert, Space, Tabs } from "antd";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { extractRequestErrorDetails, isRequestConflict } from "@/framework/request/error-message";
import { canonicalNumberLiteralJSON } from "@/framework/request/precision-safe-json";
import { SceneBackButton } from "@/framework/ui/common/SceneBackButton";
import type { CatalogRecord } from "@/shared/catalog";
import type { ApiResourceTab } from "../contracts/api-resource";
import { apiResourcePagingRule, apiResourceSupportsTotal } from "../lib/api-resource";
import type { ResourceIndexView } from "../lib/index-build-filters";
import { isLocalIndexReadable } from "../lib/index-state";
import { canViewResourceIndexTasks } from "../lib/resource-index-access";
import { getApiResource, queryApiResource } from "../services/api-resource.service";
import { listBuildTaskPage } from "../services/build-task.service";
import { mapResource } from "../services/resource.service";
import type { ApiResource } from "../types/api-resource";
import type { BuildTask, ResourcePreviewQuery } from "../types/data-catalog";
import { hasCatalogResourceOperation } from "../utils/resource-operations";
import { ResourceDetailPanel } from "./ResourceDetailPanel";
import { ApiResourceDefinitionTables } from "./ApiResourceDefinitionTables";
import { ResourceIndexPanel } from "./ResourceIndexPanel";
import { ResourcePreviewPanel, type ResourcePreviewData } from "./ResourcePreviewPanel";
import workspaceStyles from "../scenes/ResourceWorkspaceScene.module.css";
import styles from "./ApiResourceWorkspaceView.module.css";

type Props = {
  resource: ApiResource;
  catalog: CatalogRecord | null;
  canEdit: boolean;
  canQuery: boolean;
  actions: ReactNode;
  feedback: ReactNode;
  tab?: ApiResourceTab;
  onTabChange?: (tab: ApiResourceTab) => void;
  indexView?: ResourceIndexView;
  indexViewExplicit?: boolean;
  onIndexViewChange?: (view: ResourceIndexView) => void;
  onIndexPublished: (resource: ApiResource) => void;
  onRefresh?: () => Promise<void>;
  onBack?: () => void;
  onEdit: () => void;
  onConflict: () => void;
};

export function ApiResourceWorkspaceView({
  resource,
  catalog,
  canEdit,
  canQuery,
  actions,
  feedback,
  tab: requestedTab,
  onTabChange,
  indexView: requestedIndexView,
  indexViewExplicit,
  onIndexViewChange,
  onIndexPublished,
  onRefresh,
  onBack,
  onEdit,
  onConflict,
}: Props) {
  const { t } = useTranslation();
  const [localTab, setLocalTab] = useState<ApiResourceTab>("detail");
  const [localIndexView, setLocalIndexView] = useState<ResourceIndexView>("config");
  const [tasks, setTasks] = useState<BuildTask[]>([]);
  const [taskStatusUnavailable, setTaskStatusUnavailable] = useState(false);
  const [refreshingPreview, setRefreshingPreview] = useState(false);
  const taskRequestId = useRef(0);
  const nextTaskRequestId = useCallback(() => ++taskRequestId.current, []);
  const tab = requestedTab ?? localTab;
  const view = useMemo(() => mapResource(resource), [resource]);
  const canViewTasks = canViewResourceIndexTasks(view, catalog);
  const refreshTasks = useCallback(async () => {
    if (!canViewTasks) return;
    const requestId = nextTaskRequestId();
    try {
      const { items } = await listBuildTaskPage(
        { resourceId: resource.id, sort: "create_time", direction: "desc", limit: 1 },
        { skipErrorToast: true },
      );
      if (taskRequestId.current !== requestId) return;
      setTasks(items);
      setTaskStatusUnavailable(false);
    } catch {
      if (taskRequestId.current === requestId) setTaskStatusUnavailable(true);
    }
  }, [canViewTasks, nextTaskRequestId, resource.id]);
  useEffect(() => {
    if (tab === "index") void refreshTasks();
    return () => {
      nextTaskRequestId();
    };
  }, [nextTaskRequestId, refreshTasks, tab]);
  const handleLatestTaskLoaded = useCallback((_: string, task: BuildTask | null) => {
    setTasks(task ? [task] : []);
  }, []);
  const rule = apiResourcePagingRule(resource.api_definition);
  const hasPaging = rule !== undefined;
  const supportsTotal = apiResourceSupportsTotal(resource.api_definition);
  const defaultLimit = typeof rule?.default_limit === "number" ? rule.default_limit : 10;
  const maxLimit = typeof rule?.max_limit === "number" ? rule.max_limit : 100;
  const pageSizes = useMemo(
    () =>
      [...new Set([defaultLimit, 10, 20, 50, 100])]
        .filter((value) => value > 0 && value <= maxLimit)
        .sort((a, b) => a - b)
        .map(String),
    [defaultLimit, maxLimit],
  );
  const loadPreview = useCallback(
    async (
      id: string,
      query: ResourcePreviewQuery,
      signal: AbortSignal,
    ): Promise<ResourcePreviewData | null> => {
      const checkVersion = async () => {
        const latest = await getApiResource(id, signal);
        signal.throwIfAborted();
        if (String(latest.update_time) !== String(resource.update_time)) {
          if (isIndexPublication(resource, latest)) {
            onIndexPublished(latest);
            // The updated resource restarts the preview query with the current filters and source.
            return null;
          }
          onConflict();
          throw new Error(t("dataCatalog.apiResource.conflict"));
        }
        return latest;
      };
      const latest = await checkVersion();
      if (!latest) return null;
      if (
        !latest.enabled ||
        latest.status !== "active" ||
        !hasCatalogResourceOperation(latest, "query_data")
      ) {
        throw new Error(t("dataCatalog.apiResource.errors.queryUnavailable"));
      }
      const useLocalIndex =
        !query.ignoreLocalIndex &&
        isLocalIndexReadable(latest.local_status) &&
        Boolean(latest.index_name);
      const data = await queryApiResource(
        id,
        {
          ...(query.filterCondition ? { filter_condition: query.filterCondition } : {}),
          ...(query.ignoreLocalIndex ? { ignore_local_index: true } : {}),
          ...(hasPaging || useLocalIndex
            ? { paging: { mode: "single" as const, offset: query.offset, limit: query.limit } }
            : {}),
          ...(supportsTotal || useLocalIndex ? { need_total: true } : {}),
        },
        signal,
      ).catch(async (error: unknown) => {
        if (
          !signal.aborted &&
          isRequestConflict(error) &&
          extractRequestErrorDetails(error).code === "VegaBackend.Resource.UpdateConflict"
        ) {
          if (!(await checkVersion())) return null;
          onConflict();
        }
        throw error;
      });
      if (!data || !(await checkVersion())) return null;
      return {
        rows: data.entries,
        querySource: data.query_source ?? (useLocalIndex ? undefined : "source"),
        ...(data.total_count !== undefined ? { total: data.total_count } : {}),
        ...(data.warnings?.length ? { warnings: data.warnings } : {}),
      };
    },
    [resource, onConflict, onIndexPublished, t, hasPaging, supportsTotal],
  );
  return (
    <section className={workspaceStyles.contentSurface}>
      <div className={workspaceStyles.pageHeader}>
        {onBack ? <SceneBackButton onClick={onBack} /> : null}
        <div className={workspaceStyles.pageHeaderMain}>
          <div className={workspaceStyles.contextBar}>
            <span className={workspaceStyles.contextLabel}>
              {t("dataCatalog.resourceWorkspace.currentResource")}
            </span>
            <strong className={workspaceStyles.contextName}>{resource.name}</strong>
            {catalog ? (
              <>
                <span className={workspaceStyles.contextDivider}>·</span>
                <span className={workspaceStyles.contextMeta}>
                  {t("dataCatalog.resource.headerCatalog")}{" "}
                  <Link
                    className={workspaceStyles.textLink}
                    to={`/data-catalog/catalog/${encodeURIComponent(catalog.id)}`}
                  >
                    {catalog.name}
                  </Link>
                </span>
              </>
            ) : null}
          </div>
        </div>
        <Space className={workspaceStyles.pageHeaderActions} wrap>
          {actions}
        </Space>
      </div>
      {feedback}
      <Tabs
        activeKey={tab}
        onChange={(key) => {
          const nextTab = key === "preview" || key === "index" ? key : "detail";
          if (tab === "index" && nextTab === "preview" && onRefresh && !refreshingPreview) {
            setRefreshingPreview(true);
            void onRefresh().finally(() => setRefreshingPreview(false));
          }
          setLocalTab(nextTab);
          onTabChange?.(nextTab);
        }}
        className={`${workspaceStyles.pageTabs} ${styles.tabs}`}
        items={[
          {
            key: "detail",
            label: t("dataCatalog.resourceWorkspace.tabDetail"),
            children: (
              <div className={workspaceStyles.tabPanel}>
                <ResourceDetailPanel
                  active={tab === "detail"}
                  resource={view}
                  catalog={catalog}
                  canEdit={canEdit}
                  onEdit={onEdit}
                  sourceMetadataContent={
                    <ApiDefinitionDetails definition={resource.api_definition} />
                  }
                />
              </div>
            ),
          },
          {
            key: "preview",
            label: t("dataCatalog.resourceWorkspace.tabPreview"),
            children: (
              <div className={`${workspaceStyles.tabPanel} ${workspaceStyles.tabPanelPreview}`}>
                {import.meta.env.VITE_USE_MOCK !== "false" ? (
                  <Alert
                    className={styles.previewHint}
                    type="info"
                    showIcon
                    message={t("dataCatalog.apiResource.mockTestHint")}
                  />
                ) : null}
                <ResourcePreviewPanel
                  active={tab === "preview" && !refreshingPreview}
                  resource={view}
                  disabled={!canQuery}
                  disabledMessage={t("dataCatalog.apiResource.errors.queryUnavailable")}
                  loadPreview={loadPreview}
                  initialPageSize={defaultLimit}
                  pageSizeOptions={hasPaging ? pageSizes : undefined}
                  apiPagingEnabled={hasPaging}
                />
              </div>
            ),
          },
          {
            key: "index",
            label: t("dataCatalog.resourceWorkspace.tabIndex"),
            children: (
              <div className={workspaceStyles.tabPanel}>
                <ResourceIndexPanel
                  active={tab === "index"}
                  catalog={catalog}
                  getPublishedIndexVersion={async (current) => {
                    if (
                      current.id !== resource.id ||
                      current.expectedUpdateTime !== resource.update_time
                    ) {
                      return;
                    }
                    const latest = await getApiResource(current.id);
                    return isIndexPublication(resource, latest) ? latest.update_time : undefined;
                  }}
                  indexView={requestedIndexView ?? localIndexView}
                  indexViewExplicit={indexViewExplicit}
                  onIndexViewChange={onIndexViewChange ?? setLocalIndexView}
                  onLatestTaskLoaded={handleLatestTaskLoaded}
                  onRefresh={async () => {
                    await Promise.all([onRefresh?.(), refreshTasks()]);
                  }}
                  resource={view}
                  taskStatusUnavailable={taskStatusUnavailable}
                  tasks={tasks}
                />
              </div>
            ),
          },
        ]}
      />
    </section>
  );
}

function isIndexPublication(current: ApiResource, latest: ApiResource) {
  if (
    latest.update_time <= current.update_time ||
    !latest.index_name ||
    !isLocalIndexReadable(latest.local_status) ||
    (latest.index_name === current.index_name && isLocalIndexReadable(current.local_status))
  ) {
    return false;
  }
  return (
    canonicalNumberLiteralJSON({
      ...latest,
      index_name: current.index_name,
      local_status: current.local_status,
      operations: [...latest.operations].sort(),
      update_time: current.update_time,
    }) === canonicalNumberLiteralJSON({ ...current, operations: [...current.operations].sort() })
  );
}

function ApiDefinitionDetails({ definition }: { definition: Record<string, unknown> }) {
  const { t } = useTranslation();
  const labels: Record<string, string> = {
    variables: "variables",
    request: "request",
    response: "response",
    success_rule: "success",
    paging_rule: "paging",
  };
  const names = [
    ...Object.keys(labels),
    ...Object.keys(definition).filter((name) => !Object.hasOwn(labels, name)),
  ];
  return (
    <Tabs
      className={`${styles.definition} ${styles.tabs}`}
      defaultActiveKey="request"
      size="small"
      items={names.map((name) => ({
        key: name,
        label: Object.hasOwn(labels, name) ? t(`dataCatalog.apiResource.${labels[name]}`) : name,
        forceRender: true,
        children:
          Object.hasOwn(definition, name) && definition[name] !== undefined ? (
            <div className={styles.definitionContent}>
              <ApiResourceDefinitionTables name={name} value={definition[name]} />
            </div>
          ) : (
            <p className={styles.definitionEmpty}>{t("dataCatalog.apiResource.notConfigured")}</p>
          ),
      }))}
    />
  );
}
