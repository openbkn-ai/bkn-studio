/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { PlusOutlined } from "@ant-design/icons";
import type { ColumnsType } from "antd/es/table";
import { Input, Modal, Tooltip } from "antd";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { useAppServices } from "@/framework/context/use-app-services";
import { extractRequestErrorMessage } from "@/framework/request/error-message";
import { AppButton } from "@/framework/ui/common/AppButton";
import { AppTable } from "@/framework/ui/common/AppTable";
import { EmptyStatePanel } from "@/framework/ui/common/EmptyStatePanel";
import { TablePaginationBar } from "@/framework/ui/common/TablePaginationBar";
import { setRoleMember } from "@/modules/system-admin/services/admin.service";
import type { AdminDepartment, AdminRole, RoleMember } from "@/modules/system-admin/types/admin";
import { builtinRoleLabel, isSuperAdminRole, resolveBuiltinRoleKey } from "../utils/role-catalog";
import { deptPath } from "@/modules/system-admin/utils/admin-helpers";
import {
  getCachedUserSync,
  hydrateUserLookupDetails,
} from "@/modules/system-admin/utils/audit-lookup-cache";

import { DirectoryUserPicker } from "./DirectoryUserPicker";
import modalStyles from "@/modules/system-admin/components/RoleMembersModal.module.css";
import styles from "@/modules/system-admin/scenes/admin.module.css";

const DEFAULT_PAGE_SIZE = 10;

type RoleMembersModalProps = {
  departments: AdminDepartment[];
  onChanged: () => void;
  onClose: () => void;
  open: boolean;
  role: AdminRole;
};

type ResolvedRoleMember = RoleMember & {
  name?: string;
  account?: string;
  userLookup?: "loading" | "unresolved";
};

export function RoleMembersModal({
  departments,
  onChanged,
  onClose,
  open,
  role,
}: RoleMembersModalProps) {
  const { t } = useTranslation();
  const { message } = useAppServices();
  const [accessorIds, setAccessorIds] = useState<string[]>(role.accessorIds);
  const [userLabels, setUserLabels] = useState<Record<string, string>>({});
  const [unresolvedUserLabelIds, setUnresolvedUserLabelIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [userLookupRevision, setUserLookupRevision] = useState(0);
  const [candidates, setCandidates] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const readOnly = isSuperAdminRole(role);
  const roleKey = resolveBuiltinRoleKey(role);
  const roleName = roleKey ? builtinRoleLabel(roleKey) : role.name;
  const [memberSearch, setMemberSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const userLabelRequestSeq = useRef(0);
  const loadedUserLabelIds = useRef(new Set<string>());

  const deptIdSet = useMemo(() => new Set(departments.map((dept) => dept.id)), [departments]);

  useEffect(() => {
    if (!open) {
      setAccessorIds([]);
      setUserLabels({});
      setUnresolvedUserLabelIds(new Set());
      setCandidates([]);
      setAddOpen(false);
      setMemberSearch("");
      setPage(1);
      loadedUserLabelIds.current = new Set();
      return;
    }
    setAccessorIds(role.accessorIds);
  }, [open, role.accessorIds]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const userIds = accessorIds.filter((id) => !deptIdSet.has(id));
    const missing = userIds.filter((id) => !loadedUserLabelIds.current.has(id));
    if (!missing.length) {
      return;
    }
    const requestSeq = ++userLabelRequestSeq.current;
    const controller = new AbortController();
    void hydrateUserLookupDetails(missing, { signal: controller.signal }).then(() => {
      if (controller.signal.aborted) {
        return;
      }
      if (requestSeq !== userLabelRequestSeq.current) {
        return;
      }
      // Mark a member as handled only after the active subscription finishes.
      // A cancelled batch must stay eligible for the next member-list refresh.
      missing.forEach((id) => loadedUserLabelIds.current.add(id));
      setUserLabels((current) => {
        const next = { ...current };
        for (const id of missing) {
          const user = getCachedUserSync(id);
          if (user) {
            next[id] = `${user.name}（${user.account}）`;
          }
        }
        return next;
      });
      setUnresolvedUserLabelIds((current) => {
        const next = new Set(current);
        for (const id of missing) {
          if (getCachedUserSync(id)) {
            next.delete(id);
          } else {
            next.add(id);
          }
        }
        return next;
      });
    });
    return () => controller.abort();
  }, [accessorIds, deptIdSet, open, userLookupRevision]);

  const resolveMember = useCallback(
    (id: string): ResolvedRoleMember => {
      if (deptIdSet.has(id)) {
        return { id, type: "department", label: deptPath(departments, id) };
      }
      if (userLabels[id]) {
        const user = getCachedUserSync(id);
        return {
          id,
          type: "user",
          label: userLabels[id],
          name: user?.name,
          account: user?.account,
        };
      }
      if (unresolvedUserLabelIds.has(id)) {
        return {
          id,
          type: "user",
          label: t("systemAdmin.objectGrants.granteeUnresolved"),
          userLookup: "unresolved",
        };
      }
      return {
        id,
        type: "user",
        label: t("systemAdmin.objectGrants.granteeLoading"),
        userLookup: "loading",
      };
    },
    [departments, deptIdSet, t, unresolvedUserLabelIds, userLabels],
  );

  const retryUserLabelLookup = useCallback((id: string) => {
    loadedUserLabelIds.current.delete(id);
    setUnresolvedUserLabelIds((current) => {
      const next = new Set(current);
      next.delete(id);
      return next;
    });
    setUserLookupRevision((current) => current + 1);
  }, []);

  // Users only. bkn-safe accepts a department binding (204) but casbin holds no user→department
  // membership, so the policy never matches at enforce time — the binding looks applied and grants
  // nothing. Departments already bound stay listed, marked as ineffective, so they can be removed.
  const notifyChanged = useCallback(() => {
    onChanged();
  }, [onChanged]);

  const removeMember = useCallback(
    async (accessorId: string) => {
      if (readOnly) return;
      try {
        await setRoleMember(role.id, accessorId, false);
        setAccessorIds((current) => current.filter((id) => id !== accessorId));
        message.success(t("systemAdmin.roles.toast.memberRemoved"));
        notifyChanged();
      } catch (error) {
        void message.error(extractRequestErrorMessage(error));
      }
    },
    [message, notifyChanged, readOnly, role.id, t],
  );

  const handleAdd = async () => {
    if (readOnly || !candidates.length || adding) {
      return;
    }
    const addingIds = [...candidates];
    setCandidates([]);
    setAdding(true);
    try {
      await Promise.all(addingIds.map((id) => setRoleMember(role.id, id, true)));
      setAccessorIds((current) => {
        const next = new Set(current);
        for (const id of addingIds) {
          next.add(id);
        }
        return [...next];
      });
      message.success(t("systemAdmin.roles.toast.memberAdded"));
      notifyChanged();
    } catch (error) {
      void message.error(extractRequestErrorMessage(error));
    } finally {
      setAdding(false);
    }
  };

  const resolvedMembers = useMemo(
    () => accessorIds.map((id) => resolveMember(id)),
    [accessorIds, resolveMember],
  );

  const filteredMembers = useMemo(() => {
    const keyword = memberSearch.trim().toLowerCase();
    if (!keyword) {
      return resolvedMembers;
    }
    return resolvedMembers.filter((member) => {
      const haystack = `${member.label} ${member.type}`.toLowerCase();
      return haystack.includes(keyword);
    });
  }, [memberSearch, resolvedMembers]);

  useEffect(() => {
    setPage(1);
  }, [memberSearch, filteredMembers.length]);

  const pagedMembers = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredMembers.slice(start, start + pageSize);
  }, [filteredMembers, page, pageSize]);

  const muted = <span className={styles.mutedText}>—</span>;

  const columns = useMemo<ColumnsType<ResolvedRoleMember>>(
    () => [
      {
        title: t("systemAdmin.roles.membersModal.memberUser"),
        key: "member",
        width: 320,
        render: (_, member) => (
          <div className={styles.nameCell}>
            <Tooltip title={member.userLookup ? member.id : undefined}>
              <span className={styles.nameTitle}>{member.name || member.label}</span>
            </Tooltip>
            {member.type === "department" && (
              <span className={styles.subText}>
                {t("systemAdmin.roles.membersModal.memberDeptInactive")}
              </span>
            )}
            {member.userLookup === "unresolved" && (
              <AppButton type="link" onClick={() => retryUserLabelLookup(member.id)}>
                {t("systemAdmin.objectGrants.retryGranteeLookup")}
              </AppButton>
            )}
          </div>
        ),
      },
      {
        title: t("systemAdmin.users.drawer.account"),
        key: "account",
        width: 220,
        ellipsis: true,
        render: (_, member) => member.account || <span className={styles.mutedText}>—</span>,
      },
      {
        title: t("systemAdmin.roles.membersModal.columns.actions"),
        key: "actions",
        width: 140,
        fixed: "right",
        render: (_, member) => (
          <>
            <AppButton
              className={[styles.actionLink, styles.actionDanger].join(" ")}
              onClick={() => void removeMember(member.id)}
              type="link"
            >
              {t("systemAdmin.roles.membersModal.remove")}
            </AppButton>
          </>
        ),
      },
    ],
    [removeMember, retryUserLabelLookup, t],
  );

  return (
    <Modal
      className={modalStyles.modal}
      footer={null}
      onCancel={onClose}
      open={open}
      rootClassName={styles.adminOverlay}
      title={t("systemAdmin.roles.membersModal.title", { name: roleName })}
      width={760}
    >
      <div className={modalStyles.content}>
        {roleKey && <span className={modalStyles.note}>{role.name}</span>}
        {readOnly ? (
          <p className={modalStyles.note}>{t("systemAdmin.roles.membersModal.managedMembers")}</p>
        ) : (
          <>
            <div className={modalStyles.toolbarCard}>
              <Input
                allowClear
                className={modalStyles.searchInput}
                onChange={(event) => setMemberSearch(event.target.value)}
                placeholder={t("systemAdmin.roles.membersModal.searchPlaceholder")}
                value={memberSearch}
              />
              <Tooltip title={t("systemAdmin.roles.membersModal.note")}>
                <AppButton
                  type="primary"
                  icon={<PlusOutlined />}
                  onClick={() => setAddOpen((current) => !current)}
                  aria-expanded={addOpen}
                >
                  {t("systemAdmin.roles.membersModal.addMembers")}
                </AppButton>
              </Tooltip>
            </div>
            {addOpen && (
              <div className={modalStyles.addRow}>
                <DirectoryUserPicker
                  className={modalStyles.memberSelect}
                  departments={departments}
                  disabledUserIds={accessorIds}
                  mode="multiple"
                  onChange={setCandidates}
                  placeholder={t("systemAdmin.roles.membersModal.addPlaceholder")}
                  value={candidates}
                />
                <AppButton
                  disabled={!candidates.length}
                  loading={adding}
                  onClick={() => void handleAdd()}
                  type="primary"
                >
                  {t("systemAdmin.roles.membersModal.add")}
                </AppButton>
                <AppButton
                  onClick={() => {
                    setAddOpen(false);
                    setCandidates([]);
                  }}
                  disabled={adding}
                >
                  {t("common.cancel")}
                </AppButton>
              </div>
            )}
          </>
        )}

        <div className={modalStyles.memberPanel}>
          {filteredMembers.length ? (
            <AppTable<ResolvedRoleMember>
              className={modalStyles.memberTable}
              columns={readOnly ? columns.filter((column) => column.key !== "actions") : columns}
              dataSource={pagedMembers}
              locale={{ emptyText: muted }}
              pagination={false}
              rowKey="id"
              scroll={{ x: 560 }}
              tableLayout="fixed"
              size="small"
            />
          ) : (
            <EmptyStatePanel title={t("systemAdmin.roles.membersModal.empty")} />
          )}
        </div>
        {filteredMembers.length > DEFAULT_PAGE_SIZE && (
          <TablePaginationBar
            current={page}
            onChange={(nextPage, nextPageSize) => {
              setPage(nextPage);
              setPageSize(nextPageSize);
            }}
            pageSize={pageSize}
            showSizeChanger
            pageSizeOptions={[10, 20, 50]}
            showTotal={(total) => t("common.total", { total })}
            total={filteredMembers.length}
          />
        )}
      </div>
    </Modal>
  );
}
