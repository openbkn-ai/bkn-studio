/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { ColumnsType } from "antd/es/table";
import { InfoCircleOutlined, PlusOutlined } from "@ant-design/icons";
import { Drawer, Input, Modal, Popconfirm, Tag, Tooltip } from "antd";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { useAppServices } from "@/framework/context/use-app-services";
import { AppButton } from "@/framework/ui/common/AppButton";
import { AppTable } from "@/framework/ui/common/AppTable";
import { TablePaginationBar } from "@/framework/ui/common/TablePaginationBar";
import {
  listDepartmentMembers,
  setDepartmentMembers,
} from "@/modules/system-admin/services/admin.service";
import type { AdminDepartment, AdminUser } from "@/modules/system-admin/types/admin";
import { deptPath } from "@/modules/system-admin/utils/admin-helpers";
import { extractSystemAdminErrorMessage } from "@/modules/system-admin/utils/system-admin-error-message";

import { DirectoryUserPicker } from "./DirectoryUserPicker";
import drawerStyles from "@/modules/system-admin/components/DeptMembersDrawer.module.css";
import styles from "@/modules/system-admin/scenes/admin.module.css";

const DEFAULT_MEMBER_PAGE_SIZE = 10;

type DeptMembersDrawerProps = {
  department: AdminDepartment;
  departments: AdminDepartment[];
  onChanged: () => void;
  onClose: () => void;
  open: boolean;
};

export function DeptMembersDrawer({
  department,
  departments,
  onChanged,
  onClose,
  open,
}: DeptMembersDrawerProps) {
  const { t } = useTranslation();
  const { message } = useAppServices();
  const [members, setMembers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [candidates, setCandidates] = useState<string[]>([]);
  const [memberSearch, setMemberSearch] = useState("");
  const [memberPage, setMemberPage] = useState(1);
  const [memberPageSize, setMemberPageSize] = useState(DEFAULT_MEMBER_PAGE_SIZE);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setMembers(await listDepartmentMembers(department.id, { skipErrorToast: true }));
    } catch (error) {
      void message.error(extractSystemAdminErrorMessage(error));
    } finally {
      setLoading(false);
    }
  }, [department.id, message]);

  useEffect(() => {
    if (open) {
      setMemberSearch("");
      setAddOpen(false);
      setCandidates([]);
      setMemberPage(1);
      setMemberPageSize(DEFAULT_MEMBER_PAGE_SIZE);
      void load();
    }
  }, [load, open]);

  const memberIds = useMemo(() => members.map((user) => user.id), [members]);

  const filteredMembers = useMemo(() => {
    const keyword = memberSearch.trim().toLowerCase();
    if (!keyword) {
      return members;
    }
    return members.filter((user) => {
      const haystack = [
        user.name,
        user.account,
        user.email,
        user.telephone,
        ...(user.roleNames ?? []),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(keyword);
    });
  }, [memberSearch, members]);

  useEffect(() => {
    setMemberPage(1);
  }, [memberSearch, members.length]);

  const pagedMembers = useMemo(() => {
    const start = (memberPage - 1) * memberPageSize;
    return filteredMembers.slice(start, start + memberPageSize);
  }, [filteredMembers, memberPage, memberPageSize]);

  const removeMember = useCallback(
    async (userId: string) => {
      setSaving(true);
      try {
        await setDepartmentMembers(department.id, [userId], false, { skipErrorToast: true });
        setMembers((current) => current.filter((user) => user.id !== userId));
        message.success(t("systemAdmin.users.deptMembers.removed"));
        onChanged();
      } catch (error) {
        void message.error(extractSystemAdminErrorMessage(error));
      } finally {
        setSaving(false);
      }
    },
    [department.id, message, onChanged, t],
  );

  const columns = useMemo<ColumnsType<AdminUser>>(
    () => [
      {
        title: t("systemAdmin.users.columns.user"),
        key: "user",
        width: 200,
        ellipsis: true,
        render: (_, user) =>
          user.builtin ? `${user.name}（${t("systemAdmin.users.builtin")}）` : user.name,
      },
      {
        title: t("systemAdmin.users.drawer.account"),
        dataIndex: "account",
        width: 200,
        ellipsis: true,
      },
      {
        title: t("systemAdmin.users.columns.roles"),
        key: "roles",
        ellipsis: true,
        render: (_, user) =>
          user.roleNames?.length ? (
            user.roleNames.join("、")
          ) : (
            <span className={styles.mutedText}>{t("systemAdmin.users.rolesEmpty")}</span>
          ),
      },
      {
        title: t("systemAdmin.users.columns.status"),
        key: "status",
        width: 88,
        render: (_, user) => (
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
        title: t("systemAdmin.users.columns.actions"),
        key: "actions",
        width: 80,
        render: (_, user) => (
          <Popconfirm
            title={t("systemAdmin.users.deptMembers.removeConfirm", {
              name: user.name,
              department: department.name,
            })}
            description={t("systemAdmin.users.deptMembers.removeHint")}
            okText={t("systemAdmin.users.deptMembers.remove")}
            cancelText={t("common.cancel")}
            okButtonProps={{ danger: true }}
            onConfirm={() => void removeMember(user.id)}
          >
            <AppButton className={styles.actionLink} disabled={saving || loading} type="link">
              {t("systemAdmin.users.deptMembers.remove")}
            </AppButton>
          </Popconfirm>
        ),
      },
    ],
    [department.name, loading, removeMember, saving, t],
  );

  const closePicker = () => {
    setAddOpen(false);
    setCandidates([]);
  };

  const addMembers = async () => {
    if (!candidates.length) {
      return;
    }
    const adding = [...candidates];
    setSaving(true);
    try {
      await setDepartmentMembers(department.id, adding, true, { skipErrorToast: true });
      closePicker();
      message.success(
        adding.length > 1
          ? t("systemAdmin.users.deptMembers.batchAdded", { count: adding.length })
          : t("systemAdmin.users.deptMembers.added"),
      );
      await load();
      onChanged();
    } catch (error) {
      void message.error(extractSystemAdminErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const departmentPath = deptPath(departments, department.id) || department.name;

  return (
    <>
      <Drawer
        destroyOnHidden
        keyboard={!addOpen && !saving}
        maskClosable={!addOpen && !saving}
        closable={!saving}
        onClose={onClose}
        open={open}
        rootClassName={styles.adminOverlay}
        title={t("systemAdmin.users.deptMembers.title", { name: departmentPath })}
        width={760}
      >
        <div className={drawerStyles.summary}>
          <span>{t("systemAdmin.users.deptMembers.memberCount", { count: members.length })}</span>
          <Tooltip title={t("systemAdmin.users.deptMembers.note")}>
            <InfoCircleOutlined tabIndex={0} aria-label={t("systemAdmin.users.deptMembers.note")} />
          </Tooltip>
          {memberSearch.trim() && (
            <span className={drawerStyles.matchCount}>
              {t("systemAdmin.users.deptMembers.matchCount", { count: filteredMembers.length })}
            </span>
          )}
        </div>
        <div className={drawerStyles.toolbar}>
          <Input
            allowClear
            className={drawerStyles.searchInput}
            disabled={loading || saving}
            onChange={(event) => setMemberSearch(event.target.value)}
            placeholder={t("systemAdmin.users.deptMembers.memberSearchPlaceholder")}
            value={memberSearch}
          />
          <AppButton
            disabled={loading || saving}
            icon={<PlusOutlined />}
            onClick={() => setAddOpen(true)}
            type="primary"
          >
            {t("systemAdmin.users.deptMembers.addMembers")}
          </AppButton>
        </div>
        <div className={drawerStyles.memberPanel}>
          <AppTable<AdminUser>
            className={drawerStyles.memberTable}
            columns={columns}
            dataSource={pagedMembers}
            loading={loading || saving}
            locale={{
              emptyText: memberSearch.trim()
                ? t("systemAdmin.userPicker.empty")
                : t("systemAdmin.users.deptMembers.empty"),
            }}
            pagination={false}
            rowKey="id"
            scroll={{ x: 700 }}
            tableLayout="fixed"
            size="small"
          />
        </div>
        {filteredMembers.length > DEFAULT_MEMBER_PAGE_SIZE && (
          <TablePaginationBar
            current={memberPage}
            onChange={(page, pageSize) => {
              setMemberPage(page);
              setMemberPageSize(pageSize);
            }}
            pageSize={memberPageSize}
            showSizeChanger
            pageSizeOptions={[10, 20, 50]}
            total={filteredMembers.length}
          />
        )}
      </Drawer>
      <Modal
        centered
        closable={!saving}
        destroyOnHidden
        footer={
          <div className={styles.drawerFooter}>
            <span className={drawerStyles.selectionCount} aria-live="polite">
              {t("systemAdmin.userPicker.selectedCount", { count: candidates.length })}
            </span>
            <AppButton disabled={saving} onClick={closePicker}>
              {t("common.cancel")}
            </AppButton>
            <AppButton
              disabled={!candidates.length || saving}
              loading={saving}
              onClick={() => void addMembers()}
              type="primary"
            >
              {t("systemAdmin.users.deptMembers.add")}
            </AppButton>
          </div>
        }
        keyboard={!saving}
        maskClosable={!saving}
        onCancel={closePicker}
        open={open && addOpen}
        rootClassName={styles.adminOverlay}
        styles={{ footer: { paddingTop: 12 } }}
        title={t("systemAdmin.users.deptMembers.addTitle", { name: departmentPath })}
        width={800}
      >
        <DirectoryUserPicker
          ariaLabel={t("systemAdmin.users.deptMembers.addMembers")}
          departments={departments}
          disabled={saving}
          disabledUserIds={memberIds}
          disabledUserLabel={t("systemAdmin.users.deptMembers.alreadyMember")}
          mode="multiple"
          onChange={setCandidates}
          presentation="panel"
          value={candidates}
        />
      </Modal>
    </>
  );
}
