/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import {
  LeftOutlined,
  RightOutlined,
  EllipsisOutlined,
  PlusOutlined,
  ReloadOutlined,
} from "@ant-design/icons";
import { Alert, Drawer, Dropdown, Input, Select, Tag, Tooltip } from "antd";
import type { MenuProps } from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import { CAPABILITIES } from "@/framework/entitlement/capabilities";
import { useSearchParams } from "react-router-dom";

import { UserBusinessOrganizations } from "../components/UserBusinessOrganizations";
import { useCapability } from "@/framework/entitlement/use-entitlement";
import { useAppServices } from "@/framework/context/use-app-services";
import { useDebouncedValue } from "@/framework/hooks/use-debounced-value";
import { PermissionGate } from "@/framework/permission/PermissionGate";
import { hasPermissions } from "@/framework/permission/has-permissions";
import { extractRequestErrorMessage } from "@/framework/request/error-message";
import { AppButton } from "@/framework/ui/common/AppButton";
import { AppTable } from "@/framework/ui/common/AppTable";
import { TablePaginationBar } from "@/framework/ui/common/TablePaginationBar";
import { DepartmentFormDrawer } from "@/modules/system-admin/components/DepartmentFormDrawer";
import { DepartmentNavTree } from "@/modules/system-admin/components/DepartmentNavTree";
import { DeptMembersDrawer } from "@/modules/system-admin/components/DeptMembersDrawer";
import { ResetPasswordModal } from "@/modules/system-admin/components/ResetPasswordModal";
import { extensionSlot } from "@/framework/extension/registry";
import { UserFormDrawer } from "@/modules/system-admin/components/UserFormDrawer";
import { UserRolesDrawer } from "@/modules/system-admin/components/UserRolesDrawer";
import {
  deleteDepartment,
  deleteUser,
  listDepartments,
  listRoles,
  listUsersPage,
  setUserEnabled,
  updateDepartment,
} from "@/modules/system-admin/services/admin.service";
import type { AdminDepartment, AdminRole, AdminUser } from "@/modules/system-admin/types/admin";
import { departmentInputFrom } from "@/modules/system-admin/utils/admin-helpers";
import { extractSystemAdminErrorMessage } from "@/modules/system-admin/utils/system-admin-error-message";
import {
  applyUserManagementFilters,
  readUserManagementFilters,
  type UserManagementStatusFilter,
} from "@/modules/system-admin/utils/user-management-url";
import { authzPoints } from "@/modules/system-admin/permissions";

import { useAssistantPage } from "@/shared/assistant";
import { filterByNameAction, openDetailAction } from "@/shared/assistant/actions";
import styles from "./admin.module.css";
import layoutStyles from "./UserManagementScene.module.css";

type StatusFilter = UserManagementStatusFilter;

const DEPT_PANEL_DEFAULT_WIDTH = 280;
const DEPT_PANEL_MIN_WIDTH = 220;
const DEPT_PANEL_MAX_WIDTH = 520;
const USER_PANEL_MIN_WIDTH = 480;

function formatTime(value: number | undefined, locale: string) {
  if (!value) {
    return "—";
  }
  return new Intl.DateTimeFormat(locale, {
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  })
    .format(value)
    .replace(/\//g, "-");
}

function renderSummaryNameList(
  names: string[] | undefined,
  empty: ReactNode,
  moreLabel: (preview: string, count: number) => string,
  maxVisible = 2,
) {
  if (!names?.length) {
    return empty;
  }
  const fullText = names.join("、");
  const preview =
    names.length <= maxVisible
      ? fullText
      : moreLabel(names.slice(0, maxVisible).join("、"), names.length);
  return (
    <Tooltip title={fullText}>
      <span className={layoutStyles.ellipsisCell}>{preview}</span>
    </Tooltip>
  );
}

export function UserManagementScene() {
  const AccountExpiryStatus = extensionSlot("userAccountExpiryStatus");
  const { t, i18n } = useTranslation();
  const { message, modal, runtimeConfig } = useAppServices();
  const userPermissions = runtimeConfig.currentUser.permissions;
  const businessOrganizationsAvailable =
    useCapability(CAPABILITIES.SSO, "enterprise") === "available";
  const canViewBusinessOrganizations =
    businessOrganizationsAvailable &&
    hasPermissions({
      currentPermissions: userPermissions,
      requiredPermissions: "admin-user:view",
    });
  const [businessUser, setBusinessUser] = useState<AdminUser | null>(null);
  const canEditUser = hasPermissions({
    currentPermissions: userPermissions,
    requiredPermissions: "admin-user:edit",
  });
  const canResetPassword = hasPermissions({
    currentPermissions: userPermissions,
    requiredPermissions: "admin-user:reset-password",
  });
  const canToggleUser = hasPermissions({
    currentPermissions: userPermissions,
    requiredPermissions: "admin-user:toggle",
  });
  const canDeleteUser = hasPermissions({
    currentPermissions: userPermissions,
    requiredPermissions: "admin-user:delete",
  });
  const canManageRoleMembers = hasPermissions({
    currentPermissions: userPermissions,
    requiredPermissions: authzPoints.roleMembers,
  });
  const [searchParams, setSearchParams] = useSearchParams();
  const urlFilters = useMemo(() => readUserManagementFilters(searchParams), [searchParams]);
  const selectedDeptId = urlFilters.deptId;
  const statusFilter = urlFilters.status;
  const roleFilter = urlFilters.roleId;
  const pageState = useMemo(
    () => ({ page: urlFilters.page, pageSize: urlFilters.pageSize }),
    [urlFilters.page, urlFilters.pageSize],
  );

  const [users, setUsers] = useState<AdminUser[]>([]);
  const [totalUsers, setTotalUsers] = useState(0);
  const [scopeCount, setScopeCount] = useState<{ deptId: string | null; total: number }>();
  const [departments, setDepartments] = useState<AdminDepartment[]>([]);
  const [roles, setRoles] = useState<AdminRole[]>([]);
  const [loading, setLoading] = useState(false);
  const [metaLoading, setMetaLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [keywordDraft, setKeywordDraft] = useState(urlFilters.keyword);
  const debouncedKeyword = useDebouncedValue(keywordDraft.trim());
  const explorerRef = useRef<HTMLDivElement>(null);
  const [deptPanelCollapsed, setDeptPanelCollapsed] = useState(false);
  const [deptPanelWidth, setDeptPanelWidth] = useState(DEPT_PANEL_DEFAULT_WIDTH);
  const resizeState = useRef<{ pointerId: number; startWidth: number; startX: number } | null>(
    null,
  );
  const usersRequestSeq = useRef(0);
  const scopeRequestSeq = useRef(0);

  const [userDrawer, setUserDrawer] = useState<{ open: boolean; user: AdminUser | null }>({
    open: false,
    user: null,
  });
  const [rolesUser, setRolesUser] = useState<AdminUser | null>(null);
  const [deptDrawer, setDeptDrawer] = useState<{
    department: AdminDepartment | null;
    open: boolean;
    presetParentId?: string;
  }>({ department: null, open: false });
  const [resetUser, setResetUser] = useState<AdminUser | null>(null);
  const [membersDept, setMembersDept] = useState<AdminDepartment | null>(null);

  const updateUrlFilters = useCallback(
    (patch: Partial<typeof urlFilters>) => {
      setSearchParams(
        (prev) =>
          applyUserManagementFilters(prev, {
            ...readUserManagementFilters(prev),
            ...patch,
          }),
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const listQuery = useMemo(
    () => ({
      search: urlFilters.keyword || undefined,
      enabled: statusFilter === "enabled" ? true : statusFilter === "disabled" ? false : undefined,
      departmentId: selectedDeptId ?? undefined,
      includeSubtree: Boolean(selectedDeptId),
      roleId: roleFilter || undefined,
      offset: (pageState.page - 1) * pageState.pageSize,
      limit: pageState.pageSize,
    }),
    [
      pageState.page,
      pageState.pageSize,
      roleFilter,
      selectedDeptId,
      statusFilter,
      urlFilters.keyword,
    ],
  );

  const selectedDepartment = departments.find((dept) => dept.id === selectedDeptId);
  const scopeName = selectedDeptId ? selectedDepartment?.name : t("systemAdmin.users.allUsersNode");
  const hasFilters = Boolean(
    listQuery.search || listQuery.roleId || listQuery.enabled !== undefined,
  );
  const subtreeTotal = selectedDepartment?.subtreeMemberCount;
  const scopeTotal =
    (hasFilters ? subtreeTotal : undefined) ??
    (scopeCount?.deptId === selectedDeptId ? scopeCount.total : undefined);

  const loadScopeCount = useCallback(async () => {
    const requestSeq = ++scopeRequestSeq.current;
    if (!hasFilters || subtreeTotal !== undefined || (selectedDeptId && !selectedDepartment)) {
      return;
    }
    try {
      const { total } = await listUsersPage(
        {
          departmentId: selectedDeptId ?? undefined,
          includeSubtree: Boolean(selectedDeptId),
          limit: 1,
        },
        { skipErrorToast: true },
      );
      if (requestSeq === scopeRequestSeq.current) {
        setScopeCount({ deptId: selectedDeptId, total });
      }
    } catch {
      if (requestSeq === scopeRequestSeq.current) {
        setScopeCount(undefined);
      }
    }
  }, [hasFilters, selectedDeptId, selectedDepartment, subtreeTotal]);

  const loadMeta = useCallback(async () => {
    setMetaLoading(true);
    try {
      const [deptList, roleList] = await Promise.all([listDepartments(), listRoles()]);
      setDepartments(deptList);
      setRoles(roleList);
    } catch (error) {
      setLoadError(extractRequestErrorMessage(error));
    } finally {
      setMetaLoading(false);
    }
  }, []);

  const loadUsersPage = useCallback(async () => {
    const requestSeq = ++usersRequestSeq.current;
    setLoading(true);
    setLoadError(null);
    try {
      const result = await listUsersPage(listQuery);
      if (requestSeq !== usersRequestSeq.current) {
        return;
      }
      setUsers(result.users);
      setTotalUsers(result.total);
      if (!hasFilters) {
        setScopeCount({ deptId: selectedDeptId, total: result.total });
      }
    } catch (error) {
      if (requestSeq !== usersRequestSeq.current) {
        return;
      }
      setUsers([]);
      setTotalUsers(0);
      setLoadError(extractRequestErrorMessage(error));
    } finally {
      if (requestSeq === usersRequestSeq.current) {
        setLoading(false);
      }
    }
  }, [hasFilters, listQuery, selectedDeptId]);

  const reloadUsers = useCallback(async () => {
    await loadUsersPage();
  }, [loadUsersPage]);

  const reloadAll = useCallback(async () => {
    await Promise.all([loadMeta(), loadUsersPage(), loadScopeCount()]);
  }, [loadMeta, loadScopeCount, loadUsersPage]);

  useEffect(() => {
    void loadScopeCount();
  }, [loadScopeCount]);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    void loadUsersPage();
  }, [loadUsersPage]);

  useEffect(() => {
    setKeywordDraft(urlFilters.keyword);
  }, [urlFilters.keyword]);

  useEffect(() => {
    if (debouncedKeyword === urlFilters.keyword) {
      return;
    }
    updateUrlFilters({ keyword: debouncedKeyword, page: 1 });
  }, [debouncedKeyword, updateUrlFilters, urlFilters.keyword]);

  useEffect(() => {
    if (!selectedDeptId || !departments.length) {
      return;
    }
    if (!departments.some((dept) => dept.id === selectedDeptId)) {
      updateUrlFilters({ deptId: null, page: 1 });
    }
  }, [departments, selectedDeptId, updateUrlFilters]);

  const handleSelectDept = useCallback(
    (deptId: string | null) => {
      updateUrlFilters({ deptId, page: 1 });
    },
    [updateUrlFilters],
  );

  const setPagination = useCallback(
    (page: number, pageSize: number) => {
      updateUrlFilters({ page, pageSize });
    },
    [updateUrlFilters],
  );

  useAssistantPage({
    actions: [
      filterByNameAction(setKeywordDraft),
      ...(canEditUser
        ? [
            openDetailAction((id) => {
              const user = users.find((item) => item.id === id);
              if (!user) throw new Error("No such user in the list.");
              setUserDrawer({ open: true, user });
            }),
          ]
        : []),
    ],
  });

  const handleDeleteUser = useCallback(
    (user: AdminUser) => {
      void modal.confirm({
        title: t("systemAdmin.users.deleteUserTitle"),
        content: t(
          user.source === "sso"
            ? "systemAdmin.users.deleteExternalUserConfirm"
            : "systemAdmin.users.deleteUserConfirm",
          {
            name: user.name,
            account: user.account,
          },
        ),
        okText: t("common.delete"),
        cancelText: t("common.cancel"),
        okButtonProps: { danger: true },
        onOk: async () => {
          await deleteUser(user.id);
          message.success(t("systemAdmin.users.toast.userDeleted", { name: user.name }));
          await reloadAll();
        },
      });
    },
    [message, modal, reloadAll, t],
  );

  const handleToggle = useCallback(
    (user: AdminUser) => {
      if (user.builtin) {
        return;
      }
      if (user.enabled) {
        void modal.confirm({
          title: t("systemAdmin.users.disableUserTitle"),
          content: t("systemAdmin.users.disableUserConfirm", {
            name: user.name,
            account: user.account,
          }),
          okText: t("systemAdmin.users.disableUser"),
          cancelText: t("common.cancel"),
          onOk: async () => {
            try {
              await setUserEnabled(user.id, false);
              message.success(t("systemAdmin.users.toast.disabled", { name: user.name }));
              await reloadUsers();
            } catch (error) {
              void message.error(extractRequestErrorMessage(error));
            }
          },
        });
        return;
      }
      void (async () => {
        try {
          await setUserEnabled(user.id, true);
          message.success(t("systemAdmin.users.toast.enabled", { name: user.name }));
          await reloadUsers();
        } catch (error) {
          void message.error(extractRequestErrorMessage(error));
        }
      })();
    },
    [message, modal, reloadUsers, t],
  );

  const buildUserMoreMenu = useCallback(
    (user: AdminUser): MenuProps => {
      const items: NonNullable<MenuProps["items"]> = [];

      if (canEditUser) {
        items.push({
          key: "edit",
          label: t("systemAdmin.users.actions.edit"),
        });
      }
      if (canManageRoleMembers) {
        items.push({
          key: "configureRoles",
          label: t("systemAdmin.users.actions.configureRoles"),
        });
      }
      if (canResetPassword && user.source === "local") {
        items.push({
          key: "resetPassword",
          label: t("systemAdmin.users.actions.resetPassword"),
        });
      }
      if (canToggleUser) {
        items.push({
          disabled: user.builtin,
          key: "toggle",
          label: user.enabled
            ? t("systemAdmin.users.actions.disable")
            : t("systemAdmin.users.actions.enable"),
        });
      }
      if (canDeleteUser) {
        items.push({
          danger: true,
          disabled: user.builtin,
          key: "delete",
          label: t("systemAdmin.users.actions.delete"),
        });
      }
      if (canViewBusinessOrganizations && user.source === "sso") {
        items.push({
          key: "businessOrganizations",
          label: t("systemAdmin.businessOrganizations.title"),
        });
      }

      return {
        items,
        onClick: ({ key, domEvent }) => {
          domEvent.stopPropagation();
          if (key === "businessOrganizations") {
            setBusinessUser(user);
            return;
          }
          if (key === "edit") {
            setUserDrawer({ open: true, user });
            return;
          }
          if (key === "configureRoles") {
            setRolesUser(user);
            return;
          }
          if (key === "resetPassword") {
            setResetUser(user);
            return;
          }
          if (key === "toggle") {
            handleToggle(user);
            return;
          }
          if (key === "delete") {
            handleDeleteUser(user);
            return;
          }
        },
      };
    },
    [
      canDeleteUser,
      canEditUser,
      canManageRoleMembers,
      canResetPassword,
      canToggleUser,
      canViewBusinessOrganizations,
      handleDeleteUser,
      handleToggle,
      t,
    ],
  );

  const muted = <span className={styles.mutedText}>—</span>;

  const userColumns: ColumnsType<AdminUser> = [
    {
      title: t("systemAdmin.users.columns.user"),
      key: "user",
      width: 260,
      render: (_, user) => (
        <div className={layoutStyles.userIdentity}>
          <div className={layoutStyles.userIdentityHeading}>
            <span
              className={layoutStyles.userDisplayName}
              title={user.name + (user.builtin ? `（${t("systemAdmin.users.builtin")}）` : "")}
            >
              {user.name}
              {user.builtin ? `（${t("systemAdmin.users.builtin")}）` : ""}
            </span>
            {user.source && (
              <Tag className={layoutStyles.userSourceTag}>
                {t(
                  `systemAdmin.users.identitySources.${user.source === "local" || user.source === "ldap" || user.source === "sso" ? user.source : "external"}`,
                )}
              </Tag>
            )}
          </div>
          <span
            className={layoutStyles.userAccount}
            title={[user.account, user.email].filter(Boolean).join(" · ")}
          >
            {user.account}
            {user.email ? ` · ${user.email}` : ""}
          </span>
        </div>
      ),
    },
    {
      title: t("systemAdmin.users.columns.actions"),
      key: "actions",
      align: "center",
      width: 84,
      render: (_, user) => {
        const moreMenu = buildUserMoreMenu(user);
        const hasMoreActions = Boolean(moreMenu.items?.length);

        if (!hasMoreActions) {
          return muted;
        }

        return (
          <Dropdown menu={moreMenu} trigger={["click"]}>
            <AppButton
              aria-label={t("systemAdmin.users.columns.actions")}
              className={styles.actionMore}
              icon={<EllipsisOutlined />}
              onClick={(event) => event.stopPropagation()}
              type="text"
            />
          </Dropdown>
        );
      },
    },
    {
      title: t("systemAdmin.users.columns.telephone"),
      dataIndex: "telephone",
      width: 120,
      render: (value: string) => value?.trim() || muted,
    },
    {
      title: t("systemAdmin.users.columns.department"),
      key: "department",
      width: 148,
      ellipsis: true,
      render: (_, user) =>
        renderSummaryNameList(user.departmentNames, muted, (preview, count) =>
          t("systemAdmin.users.nameListMore", { preview, count }),
        ),
    },
    {
      title: t("systemAdmin.users.columns.roles"),
      key: "roles",
      width: 168,
      ellipsis: true,
      render: (_, user) =>
        renderSummaryNameList(
          user.roleNames,
          <span className={styles.mutedText}>{t("systemAdmin.users.rolesEmpty")}</span>,
          (preview, count) => t("systemAdmin.users.nameListMore", { preview, count }),
        ),
    },
    {
      title: t("systemAdmin.users.columns.status"),
      key: "status",
      width: AccountExpiryStatus ? 152 : 88,
      render: (_, user) =>
        AccountExpiryStatus && user.expiresAt ? (
          <AccountExpiryStatus user={user} />
        ) : (
          <Tag
            className={[
              styles.statusTag,
              user.enabled ? styles.statusEnabled : styles.statusDisabled,
            ].join(" ")}
          >
            {user.enabled
              ? t("systemAdmin.users.statusEnabled")
              : t("systemAdmin.users.statusDisabled")}
          </Tag>
        ),
    },
    {
      title: t("systemAdmin.users.columns.updateTime"),
      dataIndex: "updatedAt",
      width: 132,
      render: (value?: number) => (
        <span className={styles.subText}>{formatTime(value, i18n.language)}</span>
      ),
    },
  ];

  const handleDeleteDept = (dept: AdminDepartment) => {
    void modal.confirm({
      title: t("systemAdmin.users.deleteDeptTitle"),
      content: t("systemAdmin.users.deleteDeptConfirm", { name: dept.name }),
      okText: t("common.delete"),
      cancelText: t("common.cancel"),
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await deleteDepartment(dept.id);
          message.success(t("systemAdmin.users.toast.deptDeleted", { name: dept.name }));
          if (selectedDeptId === dept.id) {
            updateUrlFilters({ deptId: null, page: 1 });
          }
          await reloadAll();
        } catch (error) {
          void message.error(extractSystemAdminErrorMessage(error));
        }
      },
    });
  };

  const handleReparent = (dragId: string, newParentId: string | null) => {
    const dept = departments.find((item) => item.id === dragId);
    if (!dept) {
      return;
    }
    void (async () => {
      try {
        await updateDepartment(dragId, { ...departmentInputFrom(dept), parentId: newParentId });
        message.success(t("systemAdmin.users.toast.deptSaved"));
        await reloadAll();
      } catch (error) {
        void message.error(extractRequestErrorMessage(error));
      }
    })();
  };

  const clampDeptPanelWidth = useCallback((width: number) => {
    const explorerWidth = explorerRef.current?.clientWidth ?? Number.POSITIVE_INFINITY;
    const maxWidth = Math.max(
      DEPT_PANEL_MIN_WIDTH,
      Math.min(DEPT_PANEL_MAX_WIDTH, explorerWidth - USER_PANEL_MIN_WIDTH),
    );
    return Math.min(Math.max(width, DEPT_PANEL_MIN_WIDTH), maxWidth);
  }, []);

  const handleSplitterPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    resizeState.current = {
      pointerId: event.pointerId,
      startWidth: deptPanelWidth,
      startX: event.clientX,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handleSplitterPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const resize = resizeState.current;
    if (!resize || resize.pointerId !== event.pointerId) {
      return;
    }
    setDeptPanelWidth(clampDeptPanelWidth(resize.startWidth + event.clientX - resize.startX));
  };

  const stopSplitterResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (resizeState.current?.pointerId !== event.pointerId) {
      return;
    }
    resizeState.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const roleFilterOptions = useMemo(
    () => [
      { label: t("systemAdmin.users.roleAll"), value: "" },
      ...roles.map((role) => ({ label: role.name, value: role.id })),
    ],
    [roles, t],
  );

  return (
    <>
      <section className={[styles.contentSurface, layoutStyles.pageSurface].join(" ")}>
        <div
          className={[layoutStyles.explorer, deptPanelCollapsed && layoutStyles.explorerCollapsed]
            .filter(Boolean)
            .join(" ")}
          ref={explorerRef}
          style={{ "--dept-panel-width": `${deptPanelWidth}px` } as CSSProperties}
        >
          <aside
            id="user-department-panel"
            className={layoutStyles.deptPanel}
            hidden={deptPanelCollapsed}
          >
            <div className={layoutStyles.deptTreeWrap}>
              <DepartmentNavTree
                departments={departments}
                headerPrimaryAction={
                  <div className={layoutStyles.deptHeaderActions}>
                    <PermissionGate permissions="admin-dept:create">
                      <AppButton
                        icon={<PlusOutlined />}
                        onClick={() =>
                          setDeptDrawer({
                            department: null,
                            open: true,
                          })
                        }
                        size="small"
                        type="primary"
                      >
                        {t("systemAdmin.users.createDept")}
                      </AppButton>
                    </PermissionGate>
                    <Tooltip title={t("systemAdmin.users.collapseDeptTree")}>
                      <AppButton
                        className={layoutStyles.deptPanelCollapse}
                        aria-label={t("systemAdmin.users.collapseDeptTree")}
                        aria-expanded={true}
                        aria-controls="user-department-panel"
                        icon={<LeftOutlined />}
                        onClick={() => setDeptPanelCollapsed(true)}
                      />
                    </Tooltip>
                  </div>
                }
                onAddChild={(parentId) =>
                  setDeptDrawer({ department: null, open: true, presetParentId: parentId })
                }
                onDelete={handleDeleteDept}
                onEdit={(dept) => setDeptDrawer({ department: dept, open: true })}
                onMembers={setMembersDept}
                onReparent={handleReparent}
                onSelect={handleSelectDept}
                selectedDeptId={selectedDeptId}
              />
            </div>
          </aside>

          <div className={layoutStyles.deptPanelDivider} hidden={deptPanelCollapsed}>
            <div
              hidden={deptPanelCollapsed}
              aria-label={t("systemAdmin.users.deptTreeTitle")}
              aria-orientation="vertical"
              aria-valuemax={DEPT_PANEL_MAX_WIDTH}
              aria-valuemin={DEPT_PANEL_MIN_WIDTH}
              aria-valuenow={Math.round(deptPanelWidth)}
              className={layoutStyles.deptPanelSplitter}
              onKeyDown={(event) => {
                if (event.key === "ArrowLeft") {
                  event.preventDefault();
                  setDeptPanelWidth((width) => clampDeptPanelWidth(width - 16));
                }
                if (event.key === "ArrowRight") {
                  event.preventDefault();
                  setDeptPanelWidth((width) => clampDeptPanelWidth(width + 16));
                }
              }}
              onLostPointerCapture={stopSplitterResize}
              onPointerCancel={stopSplitterResize}
              onPointerDown={handleSplitterPointerDown}
              onPointerMove={handleSplitterPointerMove}
              onPointerUp={stopSplitterResize}
              role="separator"
              tabIndex={deptPanelCollapsed ? -1 : 0}
            />
          </div>

          <div className={layoutStyles.userPanel}>
            <div className={layoutStyles.userPanelHead}>
              <div className={layoutStyles.userPanelToolbar}>
                <div className={layoutStyles.userPanelLeading}>
                  <div className={styles.toolbarActions}>
                    {deptPanelCollapsed && (
                      <AppButton
                        type="text"
                        aria-expanded={false}
                        aria-controls="user-department-panel"
                        icon={<RightOutlined />}
                        onClick={() => setDeptPanelCollapsed(false)}
                      >
                        {t("systemAdmin.users.expandDeptTree")}
                      </AppButton>
                    )}
                    <PermissionGate permissions="admin-user:create">
                      <Tooltip title={t("systemAdmin.users.userToolbarHint")}>
                        <AppButton
                          icon={<PlusOutlined />}
                          onClick={() => setUserDrawer({ open: true, user: null })}
                          type="primary"
                        >
                          {t("systemAdmin.users.createUser")}
                        </AppButton>
                      </Tooltip>
                    </PermissionGate>
                    <AppButton
                      icon={<ReloadOutlined />}
                      loading={loading || metaLoading}
                      onClick={() => void reloadAll()}
                    >
                      {t("common.refresh")}
                    </AppButton>
                  </div>
                </div>
                <div className={[layoutStyles.userPanelFilters, styles.filtersInline].join(" ")}>
                  <Input.Search
                    allowClear
                    className={styles.searchInput}
                    onChange={(event) => setKeywordDraft(event.target.value)}
                    placeholder={t("systemAdmin.users.searchPlaceholder")}
                    value={keywordDraft}
                  />
                  <Select
                    className={styles.filterSelect}
                    onChange={(value: StatusFilter) => {
                      updateUrlFilters({ status: value, page: 1 });
                    }}
                    options={[
                      { label: t("systemAdmin.users.statusAll"), value: "" },
                      { label: t("systemAdmin.users.statusEnabled"), value: "enabled" },
                      { label: t("systemAdmin.users.statusDisabled"), value: "disabled" },
                    ]}
                    value={statusFilter}
                  />
                  <Select
                    className={styles.filterSelect}
                    onChange={(value) => {
                      updateUrlFilters({ roleId: value, page: 1 });
                    }}
                    options={roleFilterOptions}
                    placeholder={t("systemAdmin.users.roleFilter")}
                    value={roleFilter || undefined}
                  />
                </div>
              </div>
            </div>

            {scopeName && (
              <div className={layoutStyles.userScopeLabel}>
                <span className={layoutStyles.userScopeName} title={scopeName}>
                  {scopeName}
                </span>
                {scopeTotal !== undefined && (
                  <span
                    className={layoutStyles.userScopeCount}
                    title={
                      selectedDeptId ? t("systemAdmin.users.scopeIncludesChildren") : undefined
                    }
                  >
                    · {t("systemAdmin.users.scopeCount", { count: scopeTotal })}
                  </span>
                )}
              </div>
            )}

            <div className={[layoutStyles.tableSection, layoutStyles.userTableSection].join(" ")}>
              {loadError ? (
                <Alert
                  action={
                    <AppButton onClick={() => void reloadAll()} type="link">
                      {t("common.retry")}
                    </AppButton>
                  }
                  message={loadError}
                  showIcon
                  type="error"
                />
              ) : (
                <AppTable<AdminUser>
                  columns={userColumns}
                  dataSource={users}
                  loading={loading}
                  locale={{ emptyText: t("systemAdmin.users.emptyUsers") }}
                  pagination={false}
                  rowKey="id"
                  scroll={{ x: 1080 }}
                  sticky
                />
              )}
            </div>
            {totalUsers > 0 ? (
              <TablePaginationBar
                current={pageState.page}
                onChange={setPagination}
                pageSize={pageState.pageSize}
                showSizeChanger
                showTotal={(count) => t("common.total", { total: count })}
                total={totalUsers}
              />
            ) : null}
          </div>
        </div>
      </section>

      <Drawer
        open={!!businessUser}
        destroyOnHidden
        onClose={() => setBusinessUser(null)}
        title={[businessUser?.name, t("systemAdmin.businessOrganizations.membershipTitle")]
          .filter(Boolean)
          .join(" · ")}
        width={800}
      >
        {businessUser && (
          <UserBusinessOrganizations key={businessUser.id} userId={businessUser.id} />
        )}
      </Drawer>
      <UserFormDrawer
        departments={departments}
        onClose={() => setUserDrawer({ open: false, user: null })}
        onSaved={() => void reloadAll()}
        open={userDrawer.open}
        user={userDrawer.user}
      />
      {rolesUser ? (
        <UserRolesDrawer
          onClose={() => setRolesUser(null)}
          onSaved={() => void reloadUsers()}
          open={Boolean(rolesUser)}
          roles={roles}
          user={rolesUser}
        />
      ) : null}
      <DepartmentFormDrawer
        department={deptDrawer.department}
        departments={departments}
        onClose={() => setDeptDrawer({ department: null, open: false })}
        onSaved={() => void reloadAll()}
        open={deptDrawer.open}
        presetParentId={deptDrawer.presetParentId}
      />
      {resetUser ? (
        <ResetPasswordModal
          onClose={() => setResetUser(null)}
          open={Boolean(resetUser)}
          user={resetUser}
        />
      ) : null}
      {membersDept && membersDept.source !== "sso" ? (
        <DeptMembersDrawer
          department={membersDept}
          departments={departments}
          onChanged={() => void reloadAll()}
          onClose={() => setMembersDept(null)}
          open={Boolean(membersDept)}
        />
      ) : null}
    </>
  );
}
