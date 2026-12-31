/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import {
  DatabaseOutlined,
  EllipsisOutlined,
  KeyOutlined,
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import { Alert, Dropdown, Input, Select, Space, Spin, Tag, Tooltip, type MenuProps } from "antd";
import type { ColumnsType } from "antd/es/table";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router-dom";

import { useAppServices } from "@/framework/context/use-app-services";
import { CAPABILITIES } from "@/framework/entitlement/capabilities";
import { CapabilityUpgradeDialog } from "@/framework/entitlement/CapabilityUpgradeDialog";
import { EditionBadge } from "@/framework/entitlement/EditionBadge";
import { atLeast } from "@/framework/entitlement/edition";
import { isCommunityBuild } from "@/framework/entitlement/types";
import { useEntitlement } from "@/framework/entitlement/use-entitlement";
import { useEntitlementContext } from "@/framework/entitlement/use-entitlement";
import { hasPermissions } from "@/framework/permission/has-permissions";
import { extractRequestErrorMessage } from "@/framework/request/error-message";
import { AppButton } from "@/framework/ui/common/AppButton";
import { AppTable } from "@/framework/ui/common/AppTable";
import { EmptyStatePanel } from "@/framework/ui/common/EmptyStatePanel";
import { getLastTablePage } from "@/framework/ui/common/table-pagination";
import { TablePaginationBar } from "@/framework/ui/common/TablePaginationBar";
import { TableSurface } from "@/framework/ui/common/TableSurface";
import {
  isResourceDeletionEligible,
  useResourceDeletion,
} from "@/modules/data-catalog/hooks/use-resource-deletion";
import { dataCatalogCreationAvailable } from "@/modules/data-catalog/lib/creation-availability";
import { hasResourceIndexTab } from "@/modules/data-catalog/lib/resource-index-access";
import { canManageDerivedViews } from "@/modules/data-catalog/lib/view-access";
import { ObjectAuthorizeDrawer } from "@/modules/system-admin/components/ObjectAuthorizeDrawer";
import { ResourcePermissionRequestAction } from "@/modules/knowledge-network/components/shared/ResourcePermissionRequestAction";
import { canRequestResourcePermission } from "@/modules/knowledge-network/components/shared/resource-permission-request";
import { authzPoints } from "@/modules/system-admin/permissions";
import { resourceQueryBlockReason } from "@/modules/data-catalog/lib/resource-query-availability";
import { isCatalogPhysical } from "@/modules/data-catalog/lib/index-state";
import { listCatalogResourcePage } from "@/modules/data-catalog/services/resource.service";
import type {
  CatalogResource,
  ResourceDiscoverStatus,
} from "@/modules/data-catalog/types/data-catalog";
import { hasCatalogResourceOperation } from "@/modules/data-catalog/utils/resource-operations";
import { useCatalogDiscoverySupport } from "@/modules/data-connect";
import { hasCatalogOperation, type CatalogRecord } from "@/shared/catalog";

import styles from "./ResourceListPanel.module.css";
import { useAssistantPage, useAssistantRefresh } from "@/shared/assistant";
import { filterByNameAction, openDetailAction } from "@/shared/assistant/actions";

const CATEGORY_FILTERS = ["table", "index", "logical_view", "dataset", "api"] as const;
const RESOURCE_SORT_OPTIONS = {
  nameAsc: { field: "common.name", sort: "name", direction: "asc" },
  nameDesc: { field: "common.name", sort: "name", direction: "desc" },
  createTimeAsc: {
    field: "dataCatalog.resource.createTime",
    sort: "create_time",
    direction: "asc",
  },
  createTimeDesc: {
    field: "dataCatalog.resource.createTime",
    sort: "create_time",
    direction: "desc",
  },
  updateTimeAsc: { field: "common.updateTime", sort: "update_time", direction: "asc" },
  updateTimeDesc: { field: "common.updateTime", sort: "update_time", direction: "desc" },
} as const;
type ResourceSortOption = keyof typeof RESOURCE_SORT_OPTIONS;

const RESOURCE_STATUS_FILTERS = ["active", "deprecated", "stale"] as const;
const DISCOVER_STATUS_FILTERS = [
  "error",
  "missing",
  "new",
  "restored",
  "unchanged",
  "updated",
] as const;

const DISCOVER_STATUS_CLASSES: Record<ResourceDiscoverStatus, string> = {
  error: styles.statusTagError,
  missing: styles.statusTagError,
  new: styles.statusTagProcessing,
  restored: styles.statusTagSuccess,
  unchanged: styles.statusTagSuccess,
  updated: styles.statusTagProcessing,
};

function deriveDisplayName(resource: CatalogResource, connectorType: string) {
  const rawName = (resource.name ?? "").trim();
  const rawIdentifier = (resource.sourceIdentifier ?? "").trim();

  if (connectorType === "opensearch") {
    if (rawName && rawIdentifier && rawName !== rawIdentifier) {
      return `${rawName} / ${rawIdentifier}`;
    }
    return rawName || rawIdentifier || "-";
  }

  if (resource.category === "table" && rawName && rawName !== rawIdentifier) {
    return rawName;
  }
  const byName = rawName.includes(".") ? rawName.split(".").filter(Boolean).at(-1) : rawName;
  if (byName) {
    return byName;
  }

  const fromMatch = rawIdentifier.match(/\bfrom\s+([A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+){0,2})/i);
  const candidate = (fromMatch?.[1] ?? rawIdentifier).trim();
  const byIdentifier = candidate.includes(".")
    ? candidate.split(".").filter(Boolean).at(-1)
    : candidate;
  return byIdentifier || "-";
}

function EllipsisText({ text }: { text: string }) {
  return (
    <Tooltip title={text}>
      <span className={styles.cellEllipsis}>{text}</span>
    </Tooltip>
  );
}

function getResourceNameTooltip(
  resource: CatalogResource,
  connectorType: string,
  displayName: string,
) {
  if (connectorType === "opensearch") {
    return displayName;
  }

  if (resource.sourceIdentifier && resource.sourceIdentifier !== resource.name) {
    return `${resource.name}\n${resource.sourceIdentifier}`;
  }

  return resource.name || displayName;
}

type ResourceListPanelProps = {
  catalog: CatalogRecord;
  onCreateResource: (catalogId: string) => void;
  onResourceDeleted: () => void;
  onOpenResource: (
    resourceId: string,
    tab?: "detail" | "index" | "preview" | "semantic-understanding",
    indexView?: "config",
  ) => void;
};

export function ResourceListPanel({
  catalog,
  onCreateResource,
  onOpenResource,
  onResourceDeleted,
}: ResourceListPanelProps) {
  const { t } = useTranslation();
  const { runtimeConfig } = useAppServices();
  const { confirmDeleteResource } = useResourceDeletion();
  const permissionRequestsEnabled = !isCommunityBuild(useEntitlement());
  const { snapshot } = useEntitlementContext();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const activeSchema = searchParams.get("schema")?.trim() || "";
  const [resourceKeyword, setResourceKeyword] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<CatalogResource["category"] | "">("");
  const [statusFilter, setStatusFilter] = useState<CatalogResource["status"] | "">("");
  const [enabledFilter, setEnabledFilter] = useState<"" | "true" | "false">("");
  const [discoverStatusFilter, setDiscoverStatusFilter] = useState<
    CatalogResource["lastDiscoverStatus"] | ""
  >("");
  const [sortOption, setSortOption] = useState<ResourceSortOption>("nameAsc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [resources, setResources] = useState<CatalogResource[]>([]);
  const [resourceTotal, setResourceTotal] = useState(0);
  const [resourcesLoading, setResourcesLoading] = useState(false);
  const [resourceRevision, setResourceRevision] = useState(0);
  const [resourceLoadError, setResourceLoadError] = useState<string | null>(null);
  const [authorizeOpen, setAuthorizeOpen] = useState(false);
  const [viewUpgradeOpen, setViewUpgradeOpen] = useState(false);
  const [apiResourceUpgradeOpen, setApiResourceUpgradeOpen] = useState(false);
  const [authorizeResource, setAuthorizeResource] = useState<CatalogResource | null>(null);
  useAssistantPage({
    actions: [
      filterByNameAction((name) => {
        setResourceKeyword(name);
        setPage(1);
      }),
      openDetailAction((id) => onOpenResource(id)),
    ],
  });
  useAssistantRefresh([{ type: "resource" }], () => setResourceRevision((value) => value + 1));
  const physical = isCatalogPhysical(catalog);
  const canManageResourceTasks = hasCatalogOperation(catalog, "task_manage");
  const canDiscover = useCatalogDiscoverySupport(catalog, physical && canManageResourceTasks);
  const canManageResources = hasCatalogOperation(catalog, "resource_manage");
  const canShowCreateResource =
    dataCatalogCreationAvailable && !physical && !catalog.builtin && canManageResources;
  const canShowCreateApiResource =
    catalog.category === "api" &&
    snapshot !== null &&
    canManageResources &&
    !catalog.builtin &&
    catalog.enabled &&
    catalog.status === "enabled";
  const canCreateApiResource =
    snapshot?.licensed === true && atLeast(snapshot.edition, "professional");
  const canShowCreateView =
    catalog.category !== "api" &&
    snapshot !== null &&
    !catalog.builtin &&
    catalog.enabled &&
    catalog.status === "enabled" &&
    canManageResources;
  const canCreateView = canManageDerivedViews(snapshot);
  const hasFilters = Boolean(
    categoryFilter || statusFilter || enabledFilter || discoverStatusFilter,
  );
  const hasResourceQuery = resourceKeyword.trim().length > 0 || hasFilters;
  const canAuthorizeGrants = hasPermissions({
    currentPermissions: runtimeConfig.currentUser.permissions,
    requiredPermissions: authzPoints.grant,
  });
  // Two ways to earn the button, and they are different questions. `authorize` on THIS catalog is
  // what its creator holds (vega writes it at create time); admin-authz:grant is the platform-wide
  // point. Asking only the second one hid the button from every person who built a data connection.
  const ownsCatalogAuthorize = hasCatalogOperation(catalog, "authorize");
  const canAuthorizeCatalog = !catalog.builtin && (ownsCatalogAuthorize || canAuthorizeGrants);
  const canRequestCatalogPermission = canRequestResourcePermission(
    "catalog",
    catalog.operations,
    permissionRequestsEnabled,
  );
  const canShowCatalogActions =
    canAuthorizeCatalog ||
    canRequestCatalogPermission ||
    canShowCreateResource ||
    canShowCreateApiResource ||
    canShowCreateView;

  useEffect(() => {
    setPage(1);
  }, [activeSchema, catalog.id]);

  useEffect(() => {
    let cancelled = false;
    setResourcesLoading(true);
    setResourceLoadError(null);

    const { sort, direction } = RESOURCE_SORT_OPTIONS[sortOption];
    void listCatalogResourcePage({
      catalogId: catalog.id,
      category: categoryFilter || undefined,
      status: statusFilter || undefined,
      enabled: enabledFilter === "" ? undefined : enabledFilter === "true",
      lastDiscoverStatus: discoverStatusFilter || undefined,
      schema: activeSchema || undefined,
      keyword: resourceKeyword,
      limit: pageSize,
      offset: (page - 1) * pageSize,
      sort,
      direction,
    })
      .then((result) => {
        if (cancelled) {
          return;
        }
        setResources(result.items);
        setResourceTotal(result.total);
        const lastPage = getLastTablePage(result.total, pageSize);
        if (page > lastPage) {
          setPage(lastPage);
        }
      })
      .catch((error) => {
        if (cancelled) {
          return;
        }
        setResources([]);
        setResourceTotal(0);
        setResourceLoadError(extractRequestErrorMessage(error));
      })
      .finally(() => {
        if (!cancelled) {
          setResourcesLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    activeSchema,
    catalog.id,
    categoryFilter,
    discoverStatusFilter,
    enabledFilter,
    page,
    pageSize,
    resourceKeyword,
    resourceRevision,
    sortOption,
    statusFilter,
  ]);

  const resourceColumns: ColumnsType<CatalogResource> = [
    {
      dataIndex: "name",
      ellipsis: true,
      key: "name",
      width: 260,
      title: t("dataCatalog.resource.name"),
      render: (_, record) => {
        const displayName = deriveDisplayName(record, catalog.connectorType);
        const tooltip = getResourceNameTooltip(record, catalog.connectorType, displayName);
        return (
          <div className={styles.resourceNameCell}>
            <Tooltip classNames={{ root: styles.resourceNameTooltip }} title={tooltip}>
              <AppButton
                className={styles.ellipsisLink}
                onClick={() => openResource(record, "detail")}
                type="link"
              >
                <span className={styles.cellEllipsis}>{displayName}</span>
              </AppButton>
            </Tooltip>
            {record.sourceIdentifier ? (
              <Tooltip
                classNames={{ root: styles.resourceNameTooltip }}
                title={record.sourceIdentifier}
              >
                <span className={styles.sourceIdentifier}>{record.sourceIdentifier}</span>
              </Tooltip>
            ) : null}
          </div>
        );
      },
    },
    {
      dataIndex: "category",
      ellipsis: true,
      title: t("dataCatalog.resource.category"),
      width: 108,
      render: (value: CatalogResource["category"]) => (
        <EllipsisText text={t(`dataCatalog.categories.${value}`)} />
      ),
    },
    {
      dataIndex: "tags",
      ellipsis: true,
      title: t("dataCatalog.resource.tags"),
      width: 168,
      render: (tags: string[] = []) => {
        if (tags.length === 0) {
          return "—";
        }
        const visibleTags = tags.slice(0, 2);
        return (
          <Tooltip title={tags.join(", ")}>
            <Space size={4}>
              {visibleTags.map((tag) => (
                <Tag key={tag}>{tag}</Tag>
              ))}
              {tags.length > visibleTags.length ? (
                <Tag>+{tags.length - visibleTags.length}</Tag>
              ) : null}
            </Space>
          </Tooltip>
        );
      },
    },
    {
      dataIndex: "status",
      title: t("dataCatalog.resource.resourceStatus"),
      onHeaderCell: () => ({ className: styles.wrappingHeader }),
      width: 128,
      render: (value: CatalogResource["status"], record) => {
        if (record.category === "dataset" || !value) {
          return "—";
        }
        const tag = (
          <Tag
            className={
              value === "active"
                ? styles.statusTagSuccess
                : value === "stale"
                  ? styles.statusTagWarning
                  : styles.statusTagNeutral
            }
          >
            {t(`dataCatalog.resourceStatuses.${value}`)}
          </Tag>
        );
        return record.statusMessage ? <Tooltip title={record.statusMessage}>{tag}</Tooltip> : tag;
      },
    },
    {
      dataIndex: "enabled",
      title: t("dataCatalog.resource.enabledStatus"),
      width: 128,
      render: (value: boolean | undefined) => {
        const enabled = value !== false;
        return (
          <Tag className={enabled ? styles.statusTagSuccess : styles.statusTagNeutral}>
            {t(enabled ? "common.enabled" : "common.disabled")}
          </Tag>
        );
      },
    },
    {
      dataIndex: "lastDiscoverStatus",
      title: t("dataCatalog.resource.discoverStatus"),
      onHeaderCell: () => ({ className: styles.wrappingHeader }),
      width: 160,
      render: (value: ResourceDiscoverStatus | undefined, record) =>
        record.category !== "dataset" && value ? (
          <Tag className={DISCOVER_STATUS_CLASSES[value]}>
            {t(`dataCatalog.discoverStatuses.${value}`)}
          </Tag>
        ) : (
          "—"
        ),
    },
    {
      dataIndex: "localIndexStatus",
      title: t("dataCatalog.resource.indexState"),
      onHeaderCell: () => ({ className: styles.wrappingHeader }),
      width: 160,
      render: (value: CatalogResource["localIndexStatus"], record) =>
        hasResourceIndexTab(record) ? (
          <Tag
            className={
              value === "available"
                ? styles.statusTagSuccess
                : value === "readonly" || value === "stale"
                  ? styles.statusTagWarning
                  : styles.statusTagNeutral
            }
          >
            {t(`dataCatalog.resource.localIndexStatuses.${value}`)}
          </Tag>
        ) : (
          "—"
        ),
    },
    {
      dataIndex: "createTime",
      title: t("dataCatalog.resource.createTime"),
      className: styles.monoText,
      width: 176,
      render: (value: CatalogResource["createTime"]) => value || "—",
    },
    {
      dataIndex: "updateTime",
      title: t("common.updateTime"),
      className: styles.monoText,
      width: 176,
      render: (value: CatalogResource["updateTime"]) => value || "—",
    },
    {
      key: "actions",
      title: t("common.actions"),
      align: "center",
      fixed: "right",
      width: 84,
      render: (_, record) => {
        const blockedByDisabledCatalog = physical && !catalog.enabled;
        // List responses intentionally omit schema and scale fields. Metadata availability is
        // checked after the resource detail has been loaded; list actions only use known states.
        const queryBlockReason = resourceQueryBlockReason(record, null);
        const previewDisabled = blockedByDisabledCatalog || queryBlockReason !== null;
        const previewLabel = t("dataCatalog.actions.preview");
        const indexLabel = t("dataCatalog.actions.dataIndex");
        const moreItems: NonNullable<MenuProps["items"]> = [
          {
            key: "detail",
            label: t("common.detail"),
          },
        ];
        if (hasCatalogResourceOperation(record, "query_data")) {
          moreItems.push({
            disabled: previewDisabled,
            key: "preview",
            label: previewDisabled ? (
              <Tooltip
                title={
                  blockedByDisabledCatalog
                    ? t("dataCatalog.gate.catalogDisabledShort")
                    : t(
                        queryBlockReason === "missing"
                          ? "dataCatalog.actions.previewMissingHint"
                          : queryBlockReason === "disabled"
                            ? "dataCatalog.actions.previewDisabledHint"
                            : queryBlockReason === "stale"
                              ? "dataCatalog.actions.previewStaleHint"
                              : "dataCatalog.actions.previewMetadataUnavailableHint",
                      )
                }
              >
                <span>{previewLabel}</span>
              </Tooltip>
            ) : (
              previewLabel
            ),
          });
        }
        if (hasResourceIndexTab(record)) {
          moreItems.push({
            key: "index",
            label: indexLabel,
          });
        }
        if (!catalog.builtin && canAuthorizeGrants) {
          // 读这张表的数据是表一级的授权,和目录一级的管理动词分开(bkn-foundry#986)。
          moreItems.push({
            key: "authorize",
            label: (
              <span className="console-tab-with-tier">
                {t("dataCatalog.catalog.authorize")}
                <EditionBadge capability={CAPABILITIES.PERM_FINE_GRAINED} edition="professional" />
              </span>
            ),
          });
        }
        if (!catalog.builtin && catalog.category !== "api" && canManageResourceTasks) {
          moreItems.push({
            key: "semantic-understanding",
            label: t("dataCatalog.resourceWorkspace.tabSemanticUnderstanding"),
          });
        }
        if (!catalog.builtin && isResourceDeletionEligible(record)) {
          moreItems.push({ danger: true, key: "delete", label: t("common.delete") });
        }
        if (
          canRequestResourcePermission("resource", record.operations, permissionRequestsEnabled)
        ) {
          moreItems.push({
            key: "request-permission",
            label: (
              <ResourcePermissionRequestAction
                operations={record.operations}
                resourceID={record.id}
                resourceName={deriveDisplayName(record, catalog.connectorType)}
                resourceType="resource"
              />
            ),
          });
        }

        return (
          <Space className={styles.actionGroup} size={4}>
            <Dropdown
              menu={{
                items: moreItems,
                onClick: ({ key, domEvent }) => {
                  domEvent.stopPropagation();
                  if (key === "detail") {
                    openResource(record, "detail");
                    return;
                  }
                  if (key === "preview") {
                    openResource(record, "preview");
                    return;
                  }
                  if (key === "index") {
                    openResource(record, "index");
                    return;
                  }
                  if (key === "authorize") {
                    setAuthorizeResource(record);
                    return;
                  }
                  if (key === "semantic-understanding") {
                    onOpenResource(record.id, "semantic-understanding");
                    return;
                  }
                  if (key === "delete") {
                    confirmDeleteResource(record, catalog, () => {
                      onResourceDeleted();
                      setResourceRevision((value) => value + 1);
                    });
                  }
                },
              }}
              trigger={["click"]}
            >
              <AppButton
                aria-label={t("dataCatalog.actions.more")}
                className={styles.actionMore}
                icon={<EllipsisOutlined />}
                onClick={(event) => event.stopPropagation()}
                title={
                  blockedByDisabledCatalog ? t("dataCatalog.gate.catalogDisabledShort") : undefined
                }
                type="link"
              />
            </Dropdown>
          </Space>
        );
      },
    },
  ];

  const clearFilters = () => {
    setPage(1);
    setCategoryFilter("");
    setStatusFilter("");
    setEnabledFilter("");
    setDiscoverStatusFilter("");
  };

  const openResource = (record: CatalogResource, tab: "detail" | "preview" | "index") => {
    if (record.category === "api") {
      const search = tab === "detail" ? "" : `?tab=${tab}`;
      void navigate(`/data-catalog/api-resource/${encodeURIComponent(record.id)}${search}`);
    } else onOpenResource(record.id, tab);
  };

  const createViewButton = canShowCreateView ? (
    <AppButton
      aria-haspopup={canCreateView ? undefined : "dialog"}
      icon={<PlusOutlined aria-hidden />}
      onClick={() => {
        if (canCreateView) {
          void navigate(`/data-catalog/catalog/${catalog.id}/views/new`);
        } else {
          setViewUpgradeOpen(true);
        }
      }}
      type="primary"
    >
      {t("dataCatalog.viewEditor.create")}
      <EditionBadge capability={CAPABILITIES.VEGA_LOGICAL_VIEW} edition="professional" />
    </AppButton>
  ) : null;

  return (
    <section className={styles.contentSurface}>
      {canShowCatalogActions ? (
        <div aria-label={t("common.actions")} className={styles.catalogActions} role="group">
          {canShowCreateResource ? (
            <AppButton onClick={() => onCreateResource(catalog.id)} type="primary">
              {t("dataCatalog.resource.create")}
            </AppButton>
          ) : null}
          {/*
            授权在抽屉里当场做完,走 /me/object-grants 自助面。原先这里跳系统管理的对象授权页,
            那张页面打的是 /admin/object-grants,整组挂在 RequireAdmin 后面——建这个连接的人
            够不到,而按钮本身又门控在 admin-authz:grant 上,于是"自己建的目录自己授不了"。
            判定改成问这个目录自己的 operations:建目录时创建者就拿到了 authorize,
            管理员则继续走平台点位。
          */}
          {canAuthorizeCatalog ? (
            <AppButton icon={<KeyOutlined />} onClick={() => setAuthorizeOpen(true)}>
              {t("dataCatalog.catalog.authorize")}
            </AppButton>
          ) : null}
          {canShowCreateApiResource ? (
            <AppButton
              aria-haspopup={canCreateApiResource ? undefined : "dialog"}
              icon={<PlusOutlined aria-hidden />}
              type="primary"
              onClick={() => {
                if (canCreateApiResource) {
                  void navigate(`/data-catalog/catalog/${encodeURIComponent(catalog.id)}/api/new`);
                } else {
                  setApiResourceUpgradeOpen(true);
                }
              }}
            >
              {t("dataCatalog.apiResource.create")}
              {!canCreateApiResource ? <EditionBadge alwaysShow edition="professional" /> : null}
            </AppButton>
          ) : null}
          {createViewButton}
          {canRequestCatalogPermission ? (
            <ResourcePermissionRequestAction
              operations={catalog.operations}
              resourceID={catalog.id}
              resourceName={catalog.name}
              resourceType="catalog"
              trigger="button"
            />
          ) : null}
        </div>
      ) : null}
      <div
        aria-label={t("dataCatalog.catalog.resourceSection")}
        className={styles.operationBar}
        role="group"
      >
        <Tooltip title={t("common.refresh")}>
          <AppButton
            aria-label={t("common.refresh")}
            icon={<ReloadOutlined aria-hidden />}
            onClick={() => setResourceRevision((value) => value + 1)}
          />
        </Tooltip>
        <Input
          allowClear
          aria-label={t("dataCatalog.resource.searchPlaceholder")}
          className={styles.searchInput}
          onChange={(event) => {
            setResourceKeyword(event.target.value);
            setPage(1);
          }}
          placeholder={t("dataCatalog.resource.searchPlaceholder")}
          prefix={<SearchOutlined aria-hidden className={styles.searchIcon} />}
          value={resourceKeyword}
        />
        <Select
          aria-label={t("dataCatalog.resource.category")}
          className={styles.filterSelect}
          onChange={(value) => {
            setCategoryFilter(value);
            setPage(1);
          }}
          options={[
            { label: t("common.all"), value: "" },
            ...CATEGORY_FILTERS.map((key) => ({
              label: t(`dataCatalog.categories.${key}`),
              value: key,
            })),
          ]}
          popupMatchSelectWidth={false}
          prefix={<span aria-hidden>{t("dataCatalog.resource.category")}</span>}
          value={categoryFilter}
        />
        <Select
          aria-label={t("dataCatalog.resource.enabledStatus")}
          className={styles.filterSelect}
          onChange={(value) => {
            setEnabledFilter(value);
            setPage(1);
          }}
          options={[
            { label: t("common.all"), value: "" },
            { label: t("common.enabled"), value: "true" },
            { label: t("common.disabled"), value: "false" },
          ]}
          popupMatchSelectWidth={false}
          prefix={<span aria-hidden>{t("dataCatalog.resource.enabledStatus")}</span>}
          value={enabledFilter}
        />
        <Select
          aria-label={t("dataCatalog.resource.resourceStatus")}
          className={styles.filterSelect}
          onChange={(value) => {
            setStatusFilter(value);
            setPage(1);
          }}
          options={[
            { label: t("common.all"), value: "" },
            ...RESOURCE_STATUS_FILTERS.map((key) => ({
              label: t(`dataCatalog.resourceStatuses.${key}`),
              value: key,
            })),
          ]}
          popupMatchSelectWidth={false}
          prefix={<span aria-hidden>{t("dataCatalog.resource.resourceStatus")}</span>}
          value={statusFilter}
        />
        <Select
          aria-label={t("dataCatalog.resource.discoverStatus")}
          className={styles.filterSelect}
          onChange={(value) => {
            setDiscoverStatusFilter(value);
            setPage(1);
          }}
          options={[
            { label: t("common.all"), value: "" },
            ...DISCOVER_STATUS_FILTERS.map((key) => ({
              label: t(`dataCatalog.discoverStatuses.${key}`),
              value: key,
            })),
          ]}
          popupMatchSelectWidth={false}
          prefix={<span aria-hidden>{t("dataCatalog.resource.discoverStatus")}</span>}
          value={discoverStatusFilter}
        />
        {hasFilters ? (
          <AppButton onClick={clearFilters} type="link">
            {t("dataCatalog.resource.clearFilters")}
          </AppButton>
        ) : null}
        <Select<ResourceSortOption>
          aria-label={t("dataCatalog.taskManagement.sort.label")}
          className={`${styles.filterSelect} ${styles.sortSelect}`}
          onChange={(value) => {
            setSortOption(value);
            setPage(1);
          }}
          options={(Object.keys(RESOURCE_SORT_OPTIONS) as ResourceSortOption[]).map((value) => {
            const { direction, field } = RESOURCE_SORT_OPTIONS[value];
            return {
              label: t(`dataCatalog.taskManagement.sort.${direction}`, { field: t(field) }),
              value,
            };
          })}
          popupMatchSelectWidth={false}
          prefix={<span aria-hidden>{t("dataCatalog.taskManagement.sort.label")}</span>}
          value={sortOption}
        />
      </div>

      <TableSurface className={styles.tableSurface}>
        {resourcesLoading ? (
          <div className={styles.tableLoading}>
            <Spin />
          </div>
        ) : resourceLoadError ? (
          <Alert
            description={t("dataCatalog.resource.loadErrorRefreshHint")}
            message={resourceLoadError}
            showIcon
            type="error"
          />
        ) : resourceTotal === 0 && !hasResourceQuery ? (
          <EmptyStatePanel
            action={
              canDiscover ? (
                <AppButton
                  onClick={() => {
                    void navigate(`/data-connect/${catalog.id}/discover`);
                  }}
                  type="primary"
                >
                  {t("dataCatalog.catalog.goDiscoverToDiscover")}
                </AppButton>
              ) : !physical && !catalog.builtin ? (
                canShowCreateResource ? (
                  <AppButton onClick={() => onCreateResource(catalog.id)} type="primary">
                    {t("dataCatalog.resource.create")}
                  </AppButton>
                ) : (
                  createViewButton
                )
              ) : null
            }
            description={
              catalog.category === "api"
                ? t("dataCatalog.apiResource.emptyCatalog")
                : physical
                  ? t("dataCatalog.catalog.emptyResourcesPhysical")
                  : t("dataCatalog.catalog.emptyResourcesLogical")
            }
            icon={<DatabaseOutlined />}
            title={t("dataCatalog.catalog.resourceSection")}
          />
        ) : resources.length === 0 ? (
          <EmptyStatePanel
            description={t("dataCatalog.resource.noMatch")}
            icon={<DatabaseOutlined />}
            title={t("dataCatalog.catalog.resourceSection")}
          />
        ) : (
          <AppTable<CatalogResource>
            columns={resourceColumns}
            dataSource={resources}
            locale={{ emptyText: t("dataCatalog.resource.noMatch") }}
            pagination={false}
            rowKey="id"
            scroll={{ x: 1548 }}
            tableLayout="fixed"
          />
        )}
      </TableSurface>

      {resourceTotal > 0 ? (
        <TablePaginationBar
          current={page}
          onChange={(nextPage, nextPageSize) => {
            setPage(nextPage);
            setPageSize(nextPageSize);
          }}
          pageSize={pageSize}
          showSizeChanger
          showTotal={(count) => t("common.total", { total: count })}
          total={resourceTotal}
        />
      ) : null}

      {viewUpgradeOpen && canShowCreateView && !canCreateView ? (
        <CapabilityUpgradeDialog
          capability={CAPABILITIES.VEGA_LOGICAL_VIEW}
          minEdition="professional"
          onClose={() => setViewUpgradeOpen(false)}
          open
        />
      ) : null}

      {apiResourceUpgradeOpen && canShowCreateApiResource && !canCreateApiResource ? (
        <CapabilityUpgradeDialog
          capability={CAPABILITIES.CONNECTOR_CERTIFIED}
          minEdition="professional"
          onClose={() => setApiResourceUpgradeOpen(false)}
          open
        />
      ) : null}

      <ObjectAuthorizeDrawer
        objectAuthorized={ownsCatalogAuthorize}
        objId={catalog.id}
        objName={catalog.name}
        objType="catalog"
        onClose={() => setAuthorizeOpen(false)}
        open={authorizeOpen}
      />
      {authorizeResource ? (
        <ObjectAuthorizeDrawer
          objId={authorizeResource.id}
          objName={deriveDisplayName(authorizeResource, catalog.connectorType)}
          objSub={catalog.name}
          objType="resource"
          onClose={() => setAuthorizeResource(null)}
          open
        />
      ) : null}
    </section>
  );
}

export default ResourceListPanel;
