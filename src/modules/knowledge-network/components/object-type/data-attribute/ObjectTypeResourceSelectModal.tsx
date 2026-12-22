/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import {
  AppstoreOutlined,
  CloseOutlined,
  DatabaseOutlined,
  DownOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import {
  Alert,
  Button,
  Checkbox,
  Dropdown,
  Empty,
  Input,
  Modal,
  Pagination,
  Splitter,
  Table,
} from "antd";
import type { DataNode } from "antd/es/tree";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { BusinessTree } from "@/framework/ui/common/BusinessTreePanel";
import { extractRequestErrorMessage } from "@/framework/request/error-message";
import {
  getObjectTypeResourcePreview,
  listObjectTypeResourceGroups,
  queryObjectTypeResources,
} from "@/modules/knowledge-network/services/knowledge-network.service";
import type {
  ObjectTypeDataSource,
  ObjectTypeResourceGroup,
  ObjectTypeResourcePreview,
} from "@/modules/knowledge-network/types/knowledge-network";

import styles from "./ObjectTypeResourceSelectModal.module.css";

const RESOURCE_SEARCH_DEBOUNCE_MS = 300;

type ObjectTypeResourceSelectModalProps = {
  networkId: string;
  onCancel: () => void;
  onOk: (resource: ObjectTypeDataSource) => void;
  open: boolean;
  selectedId?: string;
  className?: string;
  defaultExpandCatalogs?: boolean;
  /** Optional controlled selection for consumers that select multiple resources. */
  selection?: {
    allowedCatalogIds?: string[];
    category?:
      | "table"
      | "api"
      | "logical_view"
      | ((group: ObjectTypeResourceGroup) => "table" | "api" | "logical_view");
    emptyText?: string;
    initialCatalogId?: string;
    checked: (item: ObjectTypeDataSource) => boolean;
    disabled?: (item: ObjectTypeDataSource) => boolean;
    toggle: (item: ObjectTypeDataSource, group?: ObjectTypeResourceGroup) => void;
    groupAction?: (group: ObjectTypeResourceGroup) => ReactNode;
    listHeader?: (catalogId: string) => ReactNode;
  };
  footerContent?: ReactNode;
};

function getGroupIcon(group: ObjectTypeResourceGroup) {
  if (group.type === "other") {
    return <AppstoreOutlined className={styles.groupIconLogical} />;
  }

  if (group.type === "mysql" || group.type === "mariadb") {
    return <span className={`${styles.groupBadge} ${styles.groupBadgeMysql}`}>My</span>;
  }

  if (group.type === "postgresql" || group.type === "postgres") {
    return <span className={`${styles.groupBadge} ${styles.groupBadgeMysql}`}>PG</span>;
  }

  if (group.type === "opensearch" || group.type === "index_base") {
    return <DatabaseOutlined className={styles.groupIcon} />;
  }

  return <span className={`${styles.groupBadge} ${styles.groupBadgeDefault}`}>DB</span>;
}

export function ObjectTypeResourceSelectModal({
  networkId,
  onCancel,
  onOk,
  open,
  selectedId,
  selection,
  footerContent,
  className,
  defaultExpandCatalogs = true,
}: ObjectTypeResourceSelectModalProps) {
  const { t } = useTranslation();
  const allowedCatalogKey = JSON.stringify(selection?.allowedCatalogIds ?? null);
  const allowedCatalogIds = useMemo(
    () => JSON.parse(allowedCatalogKey) as string[] | null,
    [allowedCatalogKey],
  );
  const categorySelection = selection?.category;
  const hasCategorySelection = Boolean(categorySelection);
  const initialCatalogId = selection?.initialCatalogId ?? "";
  const [groups, setGroups] = useState<ObjectTypeResourceGroup[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState(initialCatalogId);
  const selectedGroup = groups.find((group) => group.id === selectedGroupId);
  const category =
    typeof categorySelection === "function"
      ? selectedGroup
        ? categorySelection(selectedGroup)
        : undefined
      : categorySelection;
  const [searchValue, setSearchValue] = useState("");
  const [debouncedSearchValue, setDebouncedSearchValue] = useState("");
  const [checkedItem, setCheckedItem] = useState<ObjectTypeDataSource | null>(null);
  const [groupError, setGroupError] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [previewId, setPreviewId] = useState("");
  const [preview, setPreview] = useState<ObjectTypeResourcePreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [listItems, setListItems] = useState<ObjectTypeDataSource[]>([]);
  const [listTotal, setListTotal] = useState(0);
  const [pagination, setPagination] = useState({ page: 1, pageSize: 10 });
  const listRequestIdRef = useRef(0);

  const renderGroupTitle = useCallback(
    (group: ObjectTypeResourceGroup) => {
      const displayName =
        group.id === "source-type:other"
          ? t("knowledgeNetwork.objectTypeLogicalDataCatalog")
          : group.name;

      return (
        <span className={styles.groupNodeTitle}>
          {selection?.groupAction?.(group)}
          <span className={styles.groupNodeIcon}>{getGroupIcon(group)}</span>
          <span className={styles.groupNodeText}>{displayName}</span>
        </span>
      );
    },
    [t, selection],
  );

  const treeData = useMemo<DataNode[]>(() => {
    const nodeMap = new Map<string, DataNode>();
    const roots: DataNode[] = [];

    groups.forEach((group) => {
      nodeMap.set(group.id, {
        children: [],
        key: group.id,
        selectable: group.selectable !== false,
        title: renderGroupTitle(group),
      });
    });

    groups.forEach((group) => {
      const node = nodeMap.get(group.id);
      if (!node) {
        return;
      }

      if (group.parentId) {
        const parent = nodeMap.get(group.parentId);
        if (parent) {
          const nextChildren = parent.children ?? [];
          nextChildren.push(node);
          parent.children = nextChildren;
          return;
        }
      }

      roots.push(node);
    });

    return roots;
  }, [groups, renderGroupTitle]);

  const dropdownItems = useMemo(() => {
    if (!checkedItem) {
      return [];
    }

    return [
      {
        key: "header",
        label: (
          <div className={styles.checkedBoxTitle} onClick={(event) => event.stopPropagation()}>
            <span>{t("knowledgeNetwork.objectTypeResourceCheckedCount", { count: 1 })}</span>
            <button
              className={styles.checkedBoxClear}
              onClick={() => setCheckedItem(null)}
              type="button"
            >
              {t("knowledgeNetwork.objectTypeResourceClearAll")}
            </button>
          </div>
        ),
      },
      {
        key: checkedItem.id,
        label: (
          <div className={styles.checkedBoxItem} onClick={(event) => event.stopPropagation()}>
            <span className={styles.checkedBoxText} title={checkedItem.name}>
              {checkedItem.name}
            </span>
            <CloseOutlined onClick={() => setCheckedItem(null)} />
          </div>
        ),
      },
    ];
  }, [checkedItem, t]);

  const loadGroups = useCallback(async () => {
    try {
      setGroupError(null);
      const nextGroups = await listObjectTypeResourceGroups(networkId);
      setGroups(
        allowedCatalogIds
          ? nextGroups.filter(
              (group) =>
                group.id.startsWith("source-type:") || allowedCatalogIds.includes(group.id),
            )
          : nextGroups,
      );
      if (hasCategorySelection && !allowedCatalogIds) {
        setSelectedGroupId(
          (current) => current || nextGroups.find((group) => group.selectable !== false)?.id || "",
        );
      }
    } catch (error) {
      setGroupError(extractRequestErrorMessage(error));
    }
  }, [networkId, allowedCatalogIds, hasCategorySelection]);

  const loadPreview = useCallback(
    async (resourceId: string) => {
      if (!resourceId) {
        setPreview(null);
        return;
      }

      setPreviewLoading(true);
      setPreviewError(null);
      try {
        const nextPreview = await getObjectTypeResourcePreview(networkId, resourceId);
        setPreview(nextPreview);
      } catch (error) {
        setPreview(null);
        setPreviewError(extractRequestErrorMessage(error));
      } finally {
        setPreviewLoading(false);
      }
    },
    [networkId],
  );

  useEffect(() => {
    if (!open) {
      return;
    }

    void loadGroups();
  }, [loadGroups, open]);

  useEffect(() => {
    if (!open) {
      return;
    }

    if (selectedId) {
      setPreviewId(selectedId);
    }
  }, [open, selectedId]);

  useEffect(() => {
    if (open) {
      return;
    }

    setCheckedItem(null);
    setPreviewId("");
    setPreview(null);
    setPreviewError(null);
    setSearchValue("");
    setDebouncedSearchValue("");
    setSelectedGroupId(initialCatalogId);
    setPagination({ page: 1, pageSize: 10 });
  }, [initialCatalogId, open]);

  useEffect(() => {
    if (!open) {
      return;
    }

    const timer = window.setTimeout(() => {
      setDebouncedSearchValue(searchValue.trim());
      setPagination((current) => (current.page === 1 ? current : { ...current, page: 1 }));
    }, RESOURCE_SEARCH_DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
  }, [open, searchValue]);

  useEffect(() => {
    if (!open) {
      listRequestIdRef.current += 1;
      return;
    }

    const requestId = ++listRequestIdRef.current;
    if (
      (allowedCatalogIds && !allowedCatalogIds.includes(selectedGroupId)) ||
      (hasCategorySelection && (!selectedGroupId || !category))
    ) {
      setListItems([]);
      setListTotal(0);
      return;
    }
    const loadList = async () => {
      setListError(null);
      const result = await queryObjectTypeResources(networkId, {
        category,
        dataSourceId: selectedGroupId || undefined,
        name: debouncedSearchValue,
        page: pagination.page,
        pageSize: pagination.pageSize,
      });
      if (requestId !== listRequestIdRef.current) {
        return;
      }

      setListItems(result.items);
      setListTotal(result.total);
    };

    void loadList().catch((error) => {
      if (requestId !== listRequestIdRef.current) return;
      setListItems([]);
      setListTotal(0);
      setListError(extractRequestErrorMessage(error));
    });

    return () => {
      listRequestIdRef.current += 1;
    };
  }, [
    debouncedSearchValue,
    networkId,
    open,
    pagination.page,
    pagination.pageSize,
    selectedGroupId,
    allowedCatalogIds,
    hasCategorySelection,
    category,
  ]);

  useEffect(() => {
    if (!open) {
      return;
    }

    void loadPreview(previewId);
  }, [loadPreview, open, previewId]);

  const handleToggleItem = (item: ObjectTypeDataSource) => {
    if (selection) {
      const group = groups.find((option) => option.id === item.dataSourceId);
      if (selection.category && group) selection.toggle(item, group);
      else selection.toggle(item);
      setPreviewId(item.id);
      return;
    }
    if (checkedItem?.id === item.id) {
      setCheckedItem(null);
      return;
    }

    setCheckedItem(item);
    setPreviewId(item.id);
  };

  const footer = (
    <div className={styles.footerBox}>
      {!checkedItem ? (
        <div className={styles.footerText}>
          {t("knowledgeNetwork.objectTypeResourceCheckedCount", { count: 0 })}
        </div>
      ) : (
        <Dropdown menu={{ items: dropdownItems }} trigger={["click"]}>
          <div className={styles.footerTextActive}>
            {t("knowledgeNetwork.objectTypeResourceCheckedCount", { count: 1 })}
            <DownOutlined />
          </div>
        </Dropdown>
      )}
      <div className={styles.footerActions}>
        <Button
          disabled={!checkedItem}
          onClick={() => {
            if (checkedItem) {
              onOk(checkedItem);
            }
          }}
          type="primary"
        >
          {t("common.ok")}
        </Button>
        <Button onClick={onCancel}>{t("common.cancel")}</Button>
      </div>
    </div>
  );

  // Keep the closed Portal out of the canvas's synchronous connection updates.
  if (!open) {
    return null;
  }

  return (
    <Modal
      className={[styles.modal, className].filter(Boolean).join(" ")}
      footer={footerContent ?? footer}
      maskClosable={false}
      onCancel={onCancel}
      open={open}
      title={
        <div className={styles.titleBox}>
          <span className={styles.titleText}>{t("knowledgeNetwork.objectTypeSelectResource")}</span>
        </div>
      }
      width={1080}
    >
      <Splitter className={styles.splitter}>
        <Splitter.Panel className={styles.panelBox} defaultSize={210} max={280} min={150}>
          <div className={styles.groupBox}>
            <div
              hidden={Boolean(selection)}
              className={`${styles.allItem} ${selectedGroupId ? "" : styles.allItemActive}`}
              onClick={() => {
                setSelectedGroupId("");
                setPagination((current) => ({ ...current, page: 1 }));
              }}
            >
              {t("knowledgeNetwork.objectTypeResourceAll")}
            </div>
            {groups.length > 0 && (
              <BusinessTree
                blockNode
                className={styles.groupTree}
                defaultExpandAll={defaultExpandCatalogs}
                onSelect={(keys, info) => {
                  if (info.node.selectable === false) {
                    return;
                  }

                  const nextGroupId = String(keys[0] ?? "");
                  if (!nextGroupId || nextGroupId.startsWith("source-type:")) {
                    return;
                  }

                  setSelectedGroupId(nextGroupId);
                  setPreviewId("");
                  setPreview(null);
                  setPagination((current) => ({ ...current, page: 1 }));
                }}
                selectedKeys={selectedGroupId ? [selectedGroupId] : []}
                switcherIcon={<DownOutlined style={{ fontSize: 12 }} />}
                treeData={treeData}
              />
            )}
          </div>
        </Splitter.Panel>

        <Splitter.Panel className={styles.panelBox} defaultSize={252} min={150}>
          <div className={styles.listBox}>
            <div className={styles.searchInput}>
              <Input
                allowClear
                onChange={(event) => {
                  setSearchValue(event.target.value);
                  setPagination((current) => ({ ...current, page: 1 }));
                }}
                placeholder={t("common.search")}
                prefix={
                  <SearchOutlined style={{ color: "var(--color-text-disabled)", fontSize: 16 }} />
                }
                value={searchValue}
              />
            </div>
            {selection?.listHeader?.(selectedGroupId)}
            <div className={styles.listContainer}>
              {groupError || listError ? (
                <Alert message={groupError || listError} showIcon type="error" />
              ) : listItems.length > 0 ? (
                listItems.map((item) => {
                  const isChecked = selection
                    ? selection.checked(item)
                    : checkedItem?.id === item.id;
                  const isDisabled = selection
                    ? Boolean(selection.disabled?.(item))
                    : selectedId === item.id;
                  return (
                    <div
                      className={`${styles.listItem} ${previewId === item.id ? styles.listItemActive : ""}`}
                      key={item.id}
                    >
                      {isDisabled ? (
                        <Checkbox
                          checked={selection ? isChecked : true}
                          disabled
                          aria-label={item.name}
                        />
                      ) : (
                        <Checkbox
                          checked={isChecked}
                          aria-label={item.name}
                          onChange={() => handleToggleItem(item)}
                        />
                      )}
                      <div
                        className={styles.listItemContent}
                        onClick={() => {
                          setPreviewId(item.id);
                          setPreview(null);
                        }}
                      >
                        <span className={styles.listItemIconBox}>
                          <span className={styles.listItemIconGrid}>
                            <span />
                            <span />
                            <span />
                            <span />
                            <span />
                            <span />
                          </span>
                        </span>
                        <div className={styles.listItemTitle}>{item.name}</div>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className={styles.previewEmpty}>
                  <Empty
                    description={
                      selection?.emptyText ?? t("knowledgeNetwork.objectTypeEmptyNoSearchResult")
                    }
                  />
                </div>
              )}
            </div>
            <div className={styles.paginationBox}>
              <Pagination
                current={pagination.page}
                onChange={(page, pageSize) => {
                  setPagination({ page, pageSize });
                }}
                pageSize={pagination.pageSize}
                showSizeChanger={false}
                simple
                total={listTotal}
              />
            </div>
          </div>
        </Splitter.Panel>

        <Splitter.Panel className={styles.panelBox}>
          {previewError ? (
            <Alert message={previewError} showIcon type="error" />
          ) : preview?.queryDenied ? (
            <Alert
              description={t("knowledgeNetwork.objectTypeProxyReadForbiddenDescription")}
              message={t("knowledgeNetwork.objectTypeProxyReadForbidden")}
              showIcon
              type="warning"
            />
          ) : preview ? (
            <div className={styles.previewContainer}>
              <div className={styles.previewTitle}>
                <span>{preview.name}</span>
                <span className={styles.previewTip}>
                  {t("knowledgeNetwork.objectTypeResourcePreviewTip")}
                </span>
              </div>
              <Table
                columns={preview.columns.map((column) => ({
                  ...column,
                  ellipsis: true,
                  width: 120,
                }))}
                dataSource={preview.rows.map((row, index) => ({
                  ...row,
                  key: String(index),
                }))}
                loading={previewLoading}
                pagination={false}
                scroll={{ x: 720, y: 380 }}
                size="small"
              />
            </div>
          ) : (
            <div className={styles.previewEmpty}>
              {t("knowledgeNetwork.objectTypeResourcePreviewEmpty")}
            </div>
          )}
        </Splitter.Panel>
      </Splitter>
    </Modal>
  );
}
