/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { ApartmentOutlined, BankOutlined, EllipsisOutlined, TeamOutlined } from "@ant-design/icons";
import { Dropdown, Tooltip } from "antd";
import type { MenuProps } from "antd";
import type { DataNode } from "antd/es/tree";
import type { TreeProps } from "antd/es/tree";
import type { ReactNode } from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { useAppServices } from "@/framework/context/use-app-services";
import { useDebouncedValue } from "@/framework/hooks/use-debounced-value";
import { hasPermissions } from "@/framework/permission/has-permissions";
import { AppButton } from "@/framework/ui/common/AppButton";
import { BusinessTree, BusinessTreePanel } from "@/framework/ui/common/BusinessTreePanel";
import type { AdminDepartment } from "@/modules/system-admin/types/admin";
import { buildDeptTree, departmentSubtreeIds } from "@/modules/system-admin/utils/admin-helpers";

import styles from "@/modules/system-admin/scenes/admin.module.css";
import navStyles from "@/modules/system-admin/components/DepartmentNavTree.module.css";

const EXPANDED_STORAGE_KEY = "bkn-studio.system-admin.dept-tree.expanded";

type DepartmentNavTreeProps = {
  departments: AdminDepartment[];
  headerPrimaryAction?: ReactNode;
  onAddChild?: (parentId: string) => void;
  onDelete?: (dept: AdminDepartment) => void;
  onEdit?: (dept: AdminDepartment) => void;
  onMembers?: (dept: AdminDepartment) => void;
  onReparent: (dragId: string, newParentId: string | null) => void;
  onSelect: (deptId: string | null) => void;
  /** Use the organization structure as a read-only navigation scope. */
  readOnly?: boolean;
  selectedDeptId: string | null;
};

function readExpandedKeys(): string[] | null {
  try {
    const raw = localStorage.getItem(EXPANDED_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.map(String) : null;
  } catch {
    return null;
  }
}

function highlightName(name: string, query: string) {
  if (!query) {
    return name;
  }
  const lowerName = name.toLowerCase();
  const lowerQuery = query.toLowerCase();
  const index = lowerName.indexOf(lowerQuery);
  if (index < 0) {
    return name;
  }
  return (
    <>
      {name.slice(0, index)}
      <mark className={navStyles.searchHit}>{name.slice(index, index + query.length)}</mark>
      {name.slice(index + query.length)}
    </>
  );
}

function DeptTypeIcon({ type }: { type: string }) {
  if (type === "org") {
    return <BankOutlined className={navStyles.nodeIcon} />;
  }
  return <ApartmentOutlined className={navStyles.nodeIcon} />;
}

export function DepartmentNavTree({
  departments,
  headerPrimaryAction,
  onAddChild,
  onDelete,
  onEdit,
  onMembers,
  onReparent,
  onSelect,
  readOnly = false,
  selectedDeptId,
}: DepartmentNavTreeProps) {
  const { t } = useTranslation();
  const { message, runtimeConfig } = useAppServices();
  const [deptSearch, setDeptSearch] = useState("");
  const debouncedDeptSearch = useDebouncedValue(deptSearch.trim().toLowerCase());
  const [expandedKeys, setExpandedKeys] = useState<string[]>(() => readExpandedKeys() ?? []);
  const [initialExpandDone, setInitialExpandDone] = useState(() => readExpandedKeys() !== null);

  const permissions = runtimeConfig.currentUser.permissions;
  const canEditDept =
    !readOnly &&
    hasPermissions({
      currentPermissions: permissions,
      requiredPermissions: "admin-dept:edit",
    });
  const canCreateDept =
    !readOnly &&
    hasPermissions({
      currentPermissions: permissions,
      requiredPermissions: "admin-dept:create",
    });
  const canDeleteDept =
    !readOnly &&
    hasPermissions({
      currentPermissions: permissions,
      requiredPermissions: "admin-dept:delete",
    });
  const canManageMembers =
    !readOnly &&
    hasPermissions({
      currentPermissions: permissions,
      requiredPermissions: "admin-dept:members",
    });

  const byId = useMemo(() => new Map(departments.map((dept) => [dept.id, dept])), [departments]);

  const visibleDeptIds = useMemo(() => {
    if (!debouncedDeptSearch) {
      return new Set(departments.map((dept) => dept.id));
    }
    const visible = new Set<string>();
    for (const dept of departments) {
      if (!dept.name.toLowerCase().includes(debouncedDeptSearch)) {
        continue;
      }
      let current: AdminDepartment | undefined = dept;
      const ancestors = new Set<string>();
      while (current && !ancestors.has(current.id)) {
        ancestors.add(current.id);
        visible.add(current.id);
        current = current.parentId ? byId.get(current.parentId) : undefined;
      }
      for (const id of departmentSubtreeIds(departments, dept.id)) {
        visible.add(id);
      }
    }
    return visible;
  }, [byId, debouncedDeptSearch, departments]);

  const persistExpandedKeys = useCallback((keys: string[]) => {
    setExpandedKeys(keys);
    localStorage.setItem(EXPANDED_STORAGE_KEY, JSON.stringify(keys));
  }, []);

  useEffect(() => {
    if (initialExpandDone || !departments.length) {
      return;
    }
    const roots = departments.filter((dept) => !dept.parentId).map((dept) => dept.id);
    persistExpandedKeys(roots);
    setInitialExpandDone(true);
  }, [departments, initialExpandDone, persistExpandedKeys]);

  useEffect(() => {
    if (!debouncedDeptSearch) {
      return;
    }
    setExpandedKeys((current) => {
      const next = [...new Set([...visibleDeptIds, ...current])];
      localStorage.setItem(EXPANDED_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }, [debouncedDeptSearch, visibleDeptIds]);

  const buildContextMenu = useCallback(
    (dept: AdminDepartment): MenuProps["items"] => {
      if (dept.source === "sso") return undefined;
      const items: NonNullable<MenuProps["items"]> = [];
      if (canCreateDept && onAddChild) {
        items.push({
          key: "add-child",
          label: t("systemAdmin.users.actions.addChild"),
          onClick: () => onAddChild(dept.id),
        });
      }
      if (canEditDept && onEdit) {
        items.push({
          key: "edit",
          label: t("systemAdmin.users.actions.edit"),
          onClick: () => onEdit(dept),
        });
      }
      if (canManageMembers && onMembers) {
        items.push({
          key: "members",
          label: t("systemAdmin.users.actions.members"),
          onClick: () => onMembers(dept),
        });
      }
      if (canDeleteDept && onDelete) {
        items.push({
          key: "delete",
          danger: true,
          label: t("systemAdmin.users.actions.delete"),
          onClick: () => onDelete(dept),
        });
      }
      return items.length ? items : undefined;
    },
    [
      canCreateDept,
      canDeleteDept,
      canEditDept,
      canManageMembers,
      onAddChild,
      onDelete,
      onEdit,
      onMembers,
      t,
    ],
  );

  const renderDeptTitle = useCallback(
    (dept: AdminDepartment) => {
      const row = (
        <span
          className={navStyles.nodeRow}
          onClick={() => onSelect(dept.id)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              onSelect(dept.id);
            }
          }}
          role="button"
          tabIndex={0}
        >
          <span className={navStyles.nodeLeading}>
            <DeptTypeIcon type={dept.type} />
            <Tooltip title={dept.name}>
              <span className={navStyles.nodeName}>
                {highlightName(dept.name, debouncedDeptSearch)}
              </span>
            </Tooltip>
            {dept.source === "sso" && (
              <span className={navStyles.orgBadge}>
                {t("systemAdmin.users.identitySources.sso")}
              </span>
            )}
            {dept.type === "org" ? (
              <span className={navStyles.orgBadge}>
                {t("systemAdmin.users.deptDrawer.typeOrg")}
              </span>
            ) : null}
          </span>
        </span>
      );
      const menuItems = buildContextMenu(dept);
      if (!menuItems) {
        return row;
      }
      const menu: MenuProps = {
        items: menuItems,
        onClick: ({ domEvent }) => domEvent.stopPropagation(),
      };
      return (
        <span className={navStyles.nodeWithActions}>
          <Dropdown menu={menu} trigger={["contextMenu"]}>
            {row}
          </Dropdown>
          <Dropdown menu={menu} trigger={["click"]}>
            <AppButton
              aria-label={t("systemAdmin.users.deptNode.actions", { name: dept.name })}
              className={navStyles.nodeActions}
              icon={<EllipsisOutlined />}
              onClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => event.stopPropagation()}
              size="small"
              type="text"
            />
          </Dropdown>
        </span>
      );
    },
    [buildContextMenu, debouncedDeptSearch, onSelect, t],
  );

  const treeData = useMemo(() => {
    const roots: DataNode[] = [];
    const nodes = new Map<string, DataNode>();
    for (const { dept } of buildDeptTree(departments)) {
      if (!visibleDeptIds.has(dept.id)) {
        continue;
      }
      const node: DataNode = { key: dept.id, title: renderDeptTitle(dept), children: [] };
      nodes.set(dept.id, node);
      const parent = dept.parentId ? nodes.get(dept.parentId) : undefined;
      if (parent) {
        parent.children?.push(node);
      } else {
        roots.push(node);
      }
    }
    return roots;
  }, [departments, renderDeptTitle, visibleDeptIds]);

  const handleSelect: TreeProps["onSelect"] = (keys, info) => {
    if (!info.selected) {
      return;
    }
    const key = String(keys[0] ?? "");
    if (key) {
      onSelect(key);
    }
  };

  const handleDrop: TreeProps["onDrop"] = (info) => {
    if (!canEditDept) {
      return;
    }
    const dragKey = String(info.dragNode.key);
    const dropKey = String(info.node.key);
    const newParentId = info.dropToGap ? (byId.get(dropKey)?.parentId ?? null) : dropKey;

    if (
      byId.get(dragKey)?.source === "sso" ||
      (newParentId && byId.get(newParentId)?.source === "sso")
    ) {
      return;
    }
    if (dragKey === newParentId) {
      return;
    }
    if ((byId.get(dragKey)?.parentId ?? null) === newParentId) {
      return;
    }

    const descendants = departmentSubtreeIds(departments, dragKey);
    if (newParentId && descendants.has(newParentId)) {
      void message.error(t("systemAdmin.users.deptNode.cycleError"));
      return;
    }
    onReparent(dragKey, newParentId);
  };

  const allUsersActive = !selectedDeptId;

  return (
    <BusinessTreePanel
      bodyClassName={navStyles.treeBody}
      className={navStyles.treePanel}
      headerClassName={navStyles.treeHeader}
      onSearchChange={setDeptSearch}
      scrollBody={false}
      searchPlaceholder={t("systemAdmin.users.deptNode.deptSearchPlaceholder")}
      searchValue={deptSearch}
      title={
        <div className={navStyles.treeHeaderTitle}>
          <span className={navStyles.treeHeaderTitleText}>
            {t("systemAdmin.users.deptTreeTitle")}
          </span>
          {headerPrimaryAction ? (
            <div className={navStyles.treeHeaderPrimaryAction}>{headerPrimaryAction}</div>
          ) : null}
        </div>
      }
    >
      <div className={navStyles.treeContent}>
        <button
          className={[navStyles.scopeItem, allUsersActive ? navStyles.scopeItemActive : ""].join(
            " ",
          )}
          onClick={() => onSelect(null)}
          type="button"
        >
          <span className={navStyles.scopeLeading}>
            <TeamOutlined className={navStyles.scopeIcon} />
            <span className={navStyles.scopeLabel}>{t("systemAdmin.users.allUsersNode")}</span>
          </span>
        </button>

        {treeData.length ? (
          <div className={navStyles.treeScroll}>
            <BusinessTree
              allowDrop={({ dropNode, dropPosition }) => {
                const target = byId.get(String(dropNode.key));
                const parent = dropPosition === 0 ? target : byId.get(target?.parentId ?? "");
                return parent?.source !== "sso";
              }}
              blockNode
              className={[styles.deptTree, navStyles.navTree].join(" ")}
              draggable={
                canEditDept
                  ? {
                      icon: false,
                      nodeDraggable: (node) => byId.get(String(node.key))?.source !== "sso",
                    }
                  : false
              }
              expandedKeys={expandedKeys}
              onDrop={handleDrop}
              onExpand={(keys) => persistExpandedKeys(keys.map(String))}
              onSelect={handleSelect}
              selectedKeys={selectedDeptId ? [selectedDeptId] : []}
              treeData={treeData}
            />
          </div>
        ) : debouncedDeptSearch ? (
          <p className={navStyles.emptySearch}>{t("systemAdmin.users.deptNode.searchEmpty")}</p>
        ) : (
          <p className={navStyles.emptySearch}>{t("systemAdmin.users.emptyDepts")}</p>
        )}
      </div>
    </BusinessTreePanel>
  );
}
