/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import {
  ApiOutlined,
  AppstoreOutlined,
  EllipsisOutlined,
  ReloadOutlined,
  SearchOutlined,
  UnorderedListOutlined,
} from "@ant-design/icons";
import {
  Alert,
  Dropdown,
  Input,
  Segmented,
  Select,
  Space,
  Spin,
  Tooltip,
  type MenuProps,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import type { DataConnectListSceneProps } from "@/modules/data-connect/contracts/scenes";
import { useAppServices } from "@/framework/context/use-app-services";
import { usePageState } from "@/framework/hooks/use-page-state";
import { useDebouncedValue } from "@/framework/hooks/use-debounced-value";
import { PermissionGate } from "@/framework/permission/PermissionGate";
import { extractRequestErrorMessage } from "@/framework/request/error-message";
import { AppButton } from "@/framework/ui/common/AppButton";
import { AppTable } from "@/framework/ui/common/AppTable";
import { EmptyStatePanel } from "@/framework/ui/common/EmptyStatePanel";
import { LightStatusTag, type LightStatusTone } from "@/framework/ui/common/LightStatusTag";
import { TablePaginationBar } from "@/framework/ui/common/TablePaginationBar";
import { getLastTablePage } from "@/framework/ui/common/table-pagination";
import { TableSurface } from "@/framework/ui/common/TableSurface";
import {
  deleteDataConnectRecord,
  listDataConnectConnectorTypes,
  listDataConnectRecords,
  setDataConnectRecordEnabled,
  testDataConnectRecord,
} from "@/modules/data-connect/services/data-connect.service";
import type {
  DataConnectConnectorType,
  DataConnectListQuery,
  DataConnectRecord,
} from "@/modules/data-connect/types/data-connect";
import { DataConnectDetailDrawer } from "@/modules/data-connect/components/DataConnectDetailDrawer";
import { DeleteImpactAlert, useDangerDelete } from "@/framework/safety/DangerDeleteModal";
import {
  previewCatalogDeletion,
  hasCatalogOperation,
  isCatalogSummaryOnly,
  type CatalogDeletionImpact,
} from "@/shared/catalog";

import { ConnectorLogo } from "../components/ConnectorLogo";
import { supportsCatalogDiscovery } from "../lib/catalog-discovery";
import { formatCatalogTime } from "../utils/format-catalog-time";

import styles from "./DataConnectListScene.module.css";
import { useAssistantPage, useAssistantRefresh } from "@/shared/assistant";
import { filterByNameAction, openDetailAction } from "@/shared/assistant/actions";

type DataConnectView = "list" | "cards";

const SORT_OPTIONS = {
  updateNewest: { sort: "update_time", direction: "desc" },
  updateOldest: { sort: "update_time", direction: "asc" },
  createNewest: { sort: "create_time", direction: "desc" },
  createOldest: { sort: "create_time", direction: "asc" },
  nameAsc: { sort: "name", direction: "asc" },
  nameDesc: { sort: "name", direction: "desc" },
} as const satisfies Record<string, Required<Pick<DataConnectListQuery, "sort" | "direction">>>;

type DataConnectSort = keyof typeof SORT_OPTIONS;

const VIEW_STORAGE_KEY = "studio:data-connect:view";

function readStoredView(): DataConnectView {
  try {
    return window.localStorage.getItem(VIEW_STORAGE_KEY) === "cards" ? "cards" : "list";
  } catch {
    return "list";
  }
}

const HEALTH_STATUS_TONES: Record<DataConnectRecord["healthStatus"], LightStatusTone> = {
  degraded: "warning",
  healthy: "success",
  offline: "error",
  unchecked: "neutral",
  unhealthy: "error",
};

function hasCascadeImpact(impact: CatalogDeletionImpact) {
  return (
    impact.resources > 0 ||
    impact.catalogHealthCheckSchedules > 0 ||
    impact.discoverSchedules > 0 ||
    impact.buildSchedules === undefined ||
    impact.buildSchedules > 0 ||
    impact.buildTasks.willDelete > 0 ||
    impact.discoverTasks.willDelete > 0 ||
    impact.semanticUnderstandingTasks.willDelete > 0
  );
}

function CatalogDeletionImpactDetails({
  impact,
  name,
}: {
  impact: CatalogDeletionImpact;
  name: string;
}) {
  const { t } = useTranslation();

  return (
    <div>
      <div>{t("dataConnect.dangerDelete.catalogImpact", { name })}</div>
      <ul style={{ marginBottom: 0, marginTop: 8, paddingInlineStart: 20 }}>
        <li>
          {t("dataConnect.dangerDelete.resources", {
            count: impact.resources,
            protected: impact.protectedResources,
          })}
        </li>
        <li>
          {t(
            impact.buildSchedules === undefined
              ? "dataConnect.dangerDelete.schedulesWithoutBuild"
              : "dataConnect.dangerDelete.schedules",
            {
              discover: impact.discoverSchedules,
              health: impact.catalogHealthCheckSchedules,
              build: impact.buildSchedules,
            },
          )}
        </li>
        <li>
          {t("dataConnect.dangerDelete.buildTasks", {
            count: impact.buildTasks.willDelete,
            blocking: impact.buildTasks.blocking,
          })}
        </li>
        <li>
          {t("dataConnect.dangerDelete.discoverTasks", {
            count: impact.discoverTasks.willDelete,
            blocking: impact.discoverTasks.blocking,
          })}
        </li>
        <li>
          {t("dataConnect.dangerDelete.semanticUnderstandingTasks", {
            count: impact.semanticUnderstandingTasks.willDelete,
            blocking: impact.semanticUnderstandingTasks.blocking,
          })}
        </li>
      </ul>
    </div>
  );
}

export function DataConnectListScene({
  defaultConnectorType,
  defaultKeyword,
  onCreate,
  onEdit,
  onOpenDetail,
  onOpenDiscovers,
}: DataConnectListSceneProps) {
  const { t } = useTranslation();
  const { message, modal } = useAppServices();
  const danger = useDangerDelete();
  const navigate = useNavigate();
  const { pageState, query, setKeyword, setPagination } = usePageState();
  const [view, setView] = useState(readStoredView);
  const [sortOption, setSortOption] = useState<DataConnectSort>("nameAsc");
  const cardTimeField =
    SORT_OPTIONS[sortOption].sort === "create_time" ? "createTime" : "updateTime";
  const debouncedKeyword = useDebouncedValue(pageState.keyword.trim());
  const [connectorTypes, setConnectorTypes] = useState<DataConnectConnectorType[]>([]);
  const [selectedConnectorType, setSelectedConnectorType] = useState<string>();
  const [selectedEnabled, setSelectedEnabled] = useState<boolean>();
  const [selectedHealthStatus, setSelectedHealthStatus] =
    useState<DataConnectRecord["healthStatus"]>();
  const [items, setItems] = useState<DataConnectRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [detailRecordId, setDetailRecordId] = useState<string | null>(null);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [connectorTypesRefreshVersion, setConnectorTypesRefreshVersion] = useState(0);
  const dataRequestIdRef = useRef(0);

  useEffect(() => {
    if (defaultKeyword) {
      setKeyword(defaultKeyword);
    }
  }, [defaultKeyword, setKeyword]);

  useEffect(() => {
    if (defaultConnectorType) {
      setSelectedConnectorType(defaultConnectorType);
    }
  }, [defaultConnectorType]);

  const listQuery = useMemo(
    () => ({
      page: query.page,
      pageSize: query.pageSize,
      keyword: debouncedKeyword,
      connectorType: selectedConnectorType,
      enabled: selectedEnabled,
      healthStatus: selectedHealthStatus,
      ...SORT_OPTIONS[sortOption],
    }),
    [
      debouncedKeyword,
      query.page,
      query.pageSize,
      selectedConnectorType,
      selectedEnabled,
      selectedHealthStatus,
      sortOption,
    ],
  );

  const connectorTypeMap = useMemo(
    () => new Map(connectorTypes.map((item) => [item.type, item.name])),
    [connectorTypes],
  );

  useEffect(() => {
    let cancelled = false;
    void listDataConnectConnectorTypes()
      .then((nextTypes) => {
        if (!cancelled) setConnectorTypes(nextTypes);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [connectorTypesRefreshVersion]);

  const loadData = useCallback(async () => {
    const requestId = ++dataRequestIdRef.current;
    setLoading(true);
    setLoadError(null);

    try {
      const listResult = await listDataConnectRecords(listQuery, { skipErrorToast: true });
      if (requestId === dataRequestIdRef.current) {
        setItems(listResult.items);
        setTotal(listResult.total);
        const lastPage = getLastTablePage(listResult.total, listQuery.pageSize);
        if (listQuery.page > lastPage) setPagination(lastPage, listQuery.pageSize);
      }
    } catch (error) {
      if (requestId === dataRequestIdRef.current) {
        setItems([]);
        setTotal(0);
        setLoadError(extractRequestErrorMessage(error));
      }
    } finally {
      if (requestId === dataRequestIdRef.current) setLoading(false);
    }
  }, [listQuery, setPagination]);

  useEffect(() => {
    void loadData();
    return () => {
      dataRequestIdRef.current += 1;
    };
  }, [loadData, refreshVersion]);

  const openDetail = useCallback(
    (record: DataConnectRecord) => {
      onOpenDetail?.(record.id);
      setDetailRecordId(record.id);
    },
    [onOpenDetail],
  );

  useAssistantPage({
    context: {
      selection: detailRecordId ? [{ type: "catalog", id: detailRecordId }] : [],
    },
    actions: [filterByNameAction(setKeyword), openDetailAction(setDetailRecordId)],
  });
  useAssistantRefresh([{ type: "catalog" }], () => setRefreshVersion((current) => current + 1));

  const openDiscovers = useCallback(
    (record: DataConnectRecord) => {
      if (onOpenDiscovers) {
        onOpenDiscovers(record.id);
        return;
      }
      void navigate(`/data-connect/${record.id}/discover`);
    },
    [navigate, onOpenDiscovers],
  );

  const openEdit = useCallback(
    (record: DataConnectRecord) => {
      if (onEdit) {
        onEdit(record.id);
        return;
      }
      void navigate(`/data-connect/${record.id}/edit`);
    },
    [navigate, onEdit],
  );

  const testConnection = useCallback(
    (record: DataConnectRecord) => {
      void (async () => {
        try {
          await testDataConnectRecord(record.id);
          message.success(t("dataConnect.testConnectionSuccess"));
        } catch (error) {
          void message.error(extractRequestErrorMessage(error));
        } finally {
          setRefreshVersion((version) => version + 1);
        }
      })();
    },
    [message, t],
  );

  const toggleEnabled = useCallback(
    (record: DataConnectRecord) => {
      const nextEnabled = !record.enabled;
      void modal.confirm({
        title: nextEnabled
          ? t("dataConnect.enableConfirmTitle")
          : t("dataConnect.disableConfirmTitle"),
        content: nextEnabled
          ? t("dataConnect.enableConfirmDescription", { name: record.name })
          : t("dataConnect.disableConfirmDescription", { name: record.name }),
        okText: nextEnabled ? t("common.enable") : t("common.disable"),
        cancelText: t("common.cancel"),
        okButtonProps: nextEnabled ? undefined : { danger: true },
        onOk: async () => {
          try {
            await setDataConnectRecordEnabled(record.id, nextEnabled);
            message.success(t("common.success"));
            setRefreshVersion((version) => version + 1);
          } catch (error) {
            void message.error(extractRequestErrorMessage(error));
            throw error;
          }
        },
      });
    },
    [message, modal, t],
  );

  const deleteRecord = useCallback(
    (record: DataConnectRecord) => {
      void (async () => {
        let impact: CatalogDeletionImpact;
        try {
          impact = await previewCatalogDeletion(record.id);
        } catch (error) {
          void message.error(extractRequestErrorMessage(error));
          return;
        }

        const details = <CatalogDeletionImpactDetails impact={impact} name={record.name} />;
        if (!impact.canDelete) {
          void modal.warning({
            content: (
              <DeleteImpactAlert
                detail={details}
                warning={t("dataConnect.dangerDelete.blockedWarning")}
              />
            ),
            okText: t("common.confirm"),
            title: t("dataConnect.dangerDelete.blockedTitle"),
          });
          return;
        }

        const highRisk = hasCascadeImpact(impact);
        danger.open({
          title: t("dataConnect.deleteConfirmTitle"),
          targetName: record.name,
          requireTypeName: highRisk,
          impact: (
            <DeleteImpactAlert
              detail={
                highRisk
                  ? details
                  : t("dataConnect.dangerDelete.catalogEmpty", { name: record.name })
              }
              warning={highRisk ? t("dataConnect.dangerDelete.impactWarning") : undefined}
            />
          ),
          onOk: async () => {
            try {
              await deleteDataConnectRecord(record.id);
            } catch (error) {
              void message.error(extractRequestErrorMessage(error));
              throw error;
            }
            void message.success(t("common.success"));
            setRefreshVersion((version) => version + 1);
          },
        });
      })();
    },
    [danger, message, modal, t],
  );

  const buildActionMoreMenu = useCallback(
    (record: DataConnectRecord): MenuProps => {
      const items: NonNullable<MenuProps["items"]> = [];

      if (!isCatalogSummaryOnly(record)) {
        items.push({
          key: "detail",
          label: t("common.detail"),
        });
      }

      if (
        hasCatalogOperation(record, "task_manage") &&
        supportsCatalogDiscovery(record, connectorTypes)
      ) {
        items.push({
          key: "discover",
          label: t("dataConnect.discoverManage"),
        });
      }
      if (hasCatalogOperation(record, "modify")) {
        items.push({
          key: "edit",
          label: t("common.edit"),
        });
        items.push({
          key: "test",
          label: t("common.testConnection"),
        });
        items.push({
          key: "toggle",
          label: record.enabled ? t("common.disable") : t("common.enable"),
        });
      }
      if (hasCatalogOperation(record, "delete")) {
        items.push({
          danger: true,
          key: "delete",
          label: t("common.delete"),
        });
      }

      return {
        items,
        onClick: ({ key, domEvent }) => {
          domEvent.stopPropagation();
          if (key === "detail") {
            openDetail(record);
            return;
          }
          if (key === "discover") {
            openDiscovers(record);
            return;
          }
          if (key === "edit") {
            openEdit(record);
            return;
          }
          if (key === "test") {
            testConnection(record);
            return;
          }
          if (key === "toggle") {
            toggleEnabled(record);
            return;
          }
          if (key === "delete") {
            deleteRecord(record);
          }
        },
      };
    },
    [
      connectorTypes,
      deleteRecord,
      openDetail,
      openDiscovers,
      openEdit,
      t,
      testConnection,
      toggleEnabled,
    ],
  );

  function changeView(nextView: DataConnectView) {
    setView(nextView);
    try {
      window.localStorage.setItem(VIEW_STORAGE_KEY, nextView);
    } catch {
      // Keep the selected view usable when browser storage is unavailable.
    }
  }

  function renderRecordName(record: DataConnectRecord, tooltip: string) {
    return (
      <Tooltip title={tooltip}>
        {isCatalogSummaryOnly(record) ? (
          <span className={styles.cellEllipsis}>{record.name}</span>
        ) : (
          <AppButton className={styles.ellipsisLink} onClick={() => openDetail(record)} type="link">
            <span className={styles.cellEllipsis}>{record.name}</span>
          </AppButton>
        )}
      </Tooltip>
    );
  }

  function renderEnabledStatus(enabled: boolean) {
    return (
      <LightStatusTag tone={enabled ? "success" : "neutral"}>
        {enabled ? t("common.enabled") : t("common.disabled")}
      </LightStatusTag>
    );
  }

  function renderHealthStatus(status: DataConnectRecord["healthStatus"]) {
    return (
      <LightStatusTag tone={HEALTH_STATUS_TONES[status]}>
        {t(`dataConnect.healthStatuses.${status}`)}
      </LightStatusTag>
    );
  }

  function renderActions(record: DataConnectRecord) {
    const moreMenu = buildActionMoreMenu(record);
    if (moreMenu.items?.length === 0) {
      return null;
    }

    return (
      <Space className={styles.actionGroup}>
        <Dropdown menu={moreMenu} trigger={["click"]}>
          <AppButton
            aria-label={t("dataConnect.moreActions")}
            className={[styles.actionLink, styles.actionMore].join(" ")}
            icon={<EllipsisOutlined />}
            onClick={(event) => event.stopPropagation()}
            type="link"
          />
        </Dropdown>
      </Space>
    );
  }

  const columns: ColumnsType<DataConnectRecord> = [
    {
      dataIndex: "name",
      title: t("dataConnect.name"),
      width: 200,
      render: (_, record) => renderRecordName(record, record.description || "-"),
    },
    {
      dataIndex: "connectorType",
      title: t("dataConnect.connectorType"),
      width: 150,
      render: (value: string) => <span>{connectorTypeMap.get(value) ?? value}</span>,
    },
    {
      dataIndex: "mode",
      title: t("common.mode"),
      width: 96,
      render: (value: string) => (
        <span className={styles.modeText}>{t(`dataConnect.modes.${value}`)}</span>
      ),
    },
    {
      dataIndex: "status",
      title: t("common.status"),
      width: 96,
      render: (_, record) => renderEnabledStatus(record.enabled),
    },
    {
      dataIndex: "healthStatus",
      title: t("common.healthStatus"),
      width: 112,
      render: renderHealthStatus,
    },
    {
      dataIndex: "createTime",
      title: t("dataConnect.createTime"),
      width: 176,
      render: formatCatalogTime,
    },
    {
      dataIndex: "updateTime",
      title: t("dataConnect.updateTime"),
      width: 176,
      render: formatCatalogTime,
    },
    {
      key: "actions",
      title: t("common.actions"),
      align: "center",
      fixed: "right",
      width: 84,
      render: (_, record) => renderActions(record),
    },
  ];

  return (
    <>
      {danger.node}
      <section className={styles.contentSurface}>
        <div className={styles.operationBar}>
          <PermissionGate permissions="catalog:create">
            <AppButton
              onClick={() => {
                if (onCreate) {
                  onCreate();
                  return;
                }
                void navigate("/data-connect/new");
              }}
              type="primary"
            >
              {t("common.create")}
            </AppButton>
          </PermissionGate>
          <Tooltip title={t("common.refresh")}>
            <AppButton
              aria-label={t("common.refresh")}
              icon={<ReloadOutlined aria-hidden />}
              onClick={() => {
                setConnectorTypesRefreshVersion((version) => version + 1);
                setRefreshVersion((version) => version + 1);
              }}
            />
          </Tooltip>
          <Input
            allowClear
            aria-label={t("dataConnect.searchPlaceholder")}
            className={styles.searchInput}
            onChange={(event) => setKeyword(event.target.value)}
            onPressEnter={(event) => setKeyword(event.currentTarget.value)}
            placeholder={t("dataConnect.searchPlaceholder")}
            prefix={<SearchOutlined aria-hidden className={styles.searchIcon} />}
            value={pageState.keyword}
          />
          <Select
            aria-label={t("dataConnect.connectorType")}
            className={styles.filterSelect}
            onChange={(value) => {
              setSelectedConnectorType(value || undefined);
              setPagination(1, pageState.pageSize);
            }}
            options={[
              { label: t("dataConnect.categoryAll"), value: "" },
              ...connectorTypes.map((item) => ({
                label: item.name,
                value: item.type,
              })),
            ]}
            popupMatchSelectWidth={false}
            prefix={<span aria-hidden>{t("dataConnect.connectorType")}</span>}
            value={selectedConnectorType ?? ""}
          />
          <Select
            aria-label={t("common.status")}
            className={styles.filterSelect}
            onChange={(value) => {
              setSelectedEnabled(value === "" ? undefined : value === "true");
              setPagination(1, pageState.pageSize);
            }}
            options={[
              { label: t("dataConnect.categoryAll"), value: "" },
              { label: t("common.enabled"), value: "true" },
              { label: t("common.disabled"), value: "false" },
            ]}
            popupMatchSelectWidth={false}
            prefix={<span aria-hidden>{t("common.status")}</span>}
            value={selectedEnabled === undefined ? "" : String(selectedEnabled)}
          />
          <Select
            aria-label={t("common.healthStatus")}
            className={styles.filterSelect}
            onChange={(value) => {
              setSelectedHealthStatus(
                value ? (value as DataConnectRecord["healthStatus"]) : undefined,
              );
              setPagination(1, pageState.pageSize);
            }}
            options={[
              { label: t("dataConnect.categoryAll"), value: "" },
              ...(["healthy", "degraded", "unhealthy", "offline", "unchecked"] as const).map(
                (value) => ({
                  label: t(`dataConnect.healthStatuses.${value}`),
                  value,
                }),
              ),
            ]}
            popupMatchSelectWidth={false}
            prefix={<span aria-hidden>{t("common.healthStatus")}</span>}
            value={selectedHealthStatus ?? ""}
          />
          <div className={styles.toolbarView}>
            <Select<DataConnectSort>
              aria-label={t("dataConnect.sort.label")}
              className={styles.filterSelect}
              onChange={(value) => {
                setSortOption(value);
                setPagination(1, pageState.pageSize);
              }}
              options={(Object.keys(SORT_OPTIONS) as DataConnectSort[]).map((value) => ({
                label: t(`dataConnect.sort.${value}`),
                value,
              }))}
              popupMatchSelectWidth={false}
              prefix={<span aria-hidden>{t("dataConnect.sort.label")}</span>}
              value={sortOption}
            />
            <Segmented<DataConnectView>
              aria-label={t("dataConnect.view.label")}
              className={styles.viewSwitch}
              onChange={changeView}
              options={[
                {
                  label: (
                    <>
                      <UnorderedListOutlined aria-hidden className={styles.viewSwitchIcon} />
                      <span className={styles.viewSwitchLabel}>{t("dataConnect.view.list")}</span>
                    </>
                  ),
                  title: t("dataConnect.view.list"),
                  value: "list",
                },
                {
                  label: (
                    <>
                      <AppstoreOutlined aria-hidden className={styles.viewSwitchIcon} />
                      <span className={styles.viewSwitchLabel}>{t("dataConnect.view.cards")}</span>
                    </>
                  ),
                  title: t("dataConnect.view.cards"),
                  value: "cards",
                },
              ]}
              tabIndex={-1}
              value={view}
            />
          </div>
        </div>
        <TableSurface className={styles.tableSurface}>
          {loadError ? (
            <Alert
              description={t("dataConnect.loadErrorRefreshHint")}
              message={loadError}
              showIcon
              type="error"
            />
          ) : !loading && items.length === 0 ? (
            <EmptyStatePanel
              action={
                <PermissionGate permissions="catalog:create">
                  <AppButton
                    onClick={() => {
                      void navigate("/data-connect/new");
                    }}
                    type="primary"
                  >
                    {t("common.create")}
                  </AppButton>
                </PermissionGate>
              }
              description={t("dataConnect.emptyDescription")}
              icon={<ApiOutlined />}
              title={t("dataConnect.empty")}
            />
          ) : view === "cards" ? (
            <Spin spinning={loading}>
              <ul aria-label={t("dataConnect.title")} className={styles.cardList} role="list">
                {items.map((record) => (
                  <li className={styles.connectionCard} key={record.id}>
                    <div className={styles.cardHeader}>
                      <ConnectorLogo
                        className={styles.cardLogo}
                        connectorType={record.connectorType}
                      />
                      <div className={styles.cardIdentity}>
                        <div className={styles.cardName}>
                          {renderRecordName(record, record.name)}
                        </div>
                        <div className={styles.cardMeta}>
                          <span>
                            {connectorTypeMap.get(record.connectorType) ?? record.connectorType}
                          </span>
                          <span>{t(`dataConnect.modes.${record.mode}`)}</span>
                        </div>
                      </div>
                      {renderActions(record)}
                    </div>
                    {record.description ? (
                      <p className={styles.cardDescription} title={record.description}>
                        {record.description}
                      </p>
                    ) : null}
                    <div className={styles.cardFooter}>
                      <div className={styles.cardStatuses}>
                        {renderEnabledStatus(record.enabled)}
                        {renderHealthStatus(record.healthStatus)}
                      </div>
                      <div className={styles.cardTime}>
                        <span>{t(`dataConnect.${cardTimeField}`)}</span>
                        <span>{formatCatalogTime(record[cardTimeField])}</span>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </Spin>
          ) : (
            <AppTable<DataConnectRecord>
              columns={columns}
              dataSource={items}
              loading={loading}
              locale={{ emptyText: t("dataConnect.empty") }}
              pagination={false}
              rowKey="id"
              scroll={{ x: 1120 }}
            />
          )}
        </TableSurface>
        {total > 0 ? (
          <TablePaginationBar
            current={pageState.page}
            onChange={setPagination}
            pageSize={pageState.pageSize}
            showSizeChanger
            showTotal={(count) => t("common.total", { total: count })}
            total={total}
          />
        ) : null}
      </section>
      {detailRecordId ? (
        <DataConnectDetailDrawer
          connectorTypes={connectorTypes}
          onClose={() => setDetailRecordId(null)}
          open={Boolean(detailRecordId)}
          recordId={detailRecordId}
        />
      ) : null}
    </>
  );
}
