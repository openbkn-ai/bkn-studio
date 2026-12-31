/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { InfoCircleOutlined, SearchOutlined } from "@ant-design/icons";
import { Alert, Checkbox, Drawer, Input, Radio, Spin, Tooltip } from "antd";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { useAppServices } from "@/framework/context/use-app-services";
import { extractRequestErrorMessage } from "@/framework/request/error-message";
import { AppButton } from "@/framework/ui/common/AppButton";
import { getUser, syncUserRoleBindings } from "@/modules/system-admin/services/admin.service";
import type { AdminRole, AdminUser } from "@/modules/system-admin/types/admin";
import { rolesOfUser } from "@/modules/system-admin/utils/admin-helpers";
import {
  builtinRoleLabel,
  resolveBuiltinRoleKey,
  hasThreeAdminConflict,
  isAssignableRole,
  isSuperAdminRole,
  isThreeAdminRole,
  roleDescription,
  threeAdminConflictLabels,
} from "@/modules/system-admin/utils/role-catalog";

import drawerStyles from "@/modules/system-admin/components/UserFormDrawer.module.css";
import styles from "@/modules/system-admin/scenes/admin.module.css";

type UserRolesDrawerProps = {
  onClose: () => void;
  onSaved: () => void;
  open: boolean;
  roles: AdminRole[];
  user: AdminUser;
};

function displayRoleName(role: AdminRole) {
  const key = resolveBuiltinRoleKey(role);
  return key ? builtinRoleLabel(key) : role.name;
}

function matchesRoleKeyword(role: AdminRole, keyword: string) {
  if (!keyword) {
    return true;
  }
  const haystack = `${role.name} ${displayRoleName(role)} ${roleDescription(role)}`.toLowerCase();
  return haystack.includes(keyword);
}

export function UserRolesDrawer({ onClose, onSaved, open, roles, user }: UserRolesDrawerProps) {
  const { t } = useTranslation();
  const { message } = useAppServices();
  const [roleIds, setRoleIds] = useState<string[]>([]);
  const [roleKeyword, setRoleKeyword] = useState("");
  const [onlySelected, setOnlySelected] = useState(false);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const directRoleIds = useMemo(
    () => rolesOfUser(roles, user.id).map((role) => role.id),
    [roles, user.id],
  );
  const assignableRoles = useMemo(() => roles.filter(isAssignableRole), [roles]);
  const systemRoles = useMemo(
    () => assignableRoles.filter((role) => isThreeAdminRole(role)),
    [assignableRoles],
  );
  const businessRoles = useMemo(
    () =>
      assignableRoles.filter(
        (role) => !systemRoles.some((systemRole) => systemRole.id === role.id),
      ),
    [assignableRoles, systemRoles],
  );
  const roleSearch = roleKeyword.trim().toLowerCase();
  const selectedRoles = useMemo(
    () => roles.filter((role) => roleIds.includes(role.id)),
    [roleIds, roles],
  );
  const selectedAssignableRoleCount = useMemo(
    () => selectedRoles.filter(isAssignableRole).length,
    [selectedRoles],
  );
  const controlledRoles = useMemo(
    () => selectedRoles.filter((role) => !isAssignableRole(role)),
    [selectedRoles],
  );
  const hasControlledSuperAdmin = controlledRoles.some(isSuperAdminRole);
  const canConfigureAssignableRoles = !hasControlledSuperAdmin;
  const hasDutyConflict = hasThreeAdminConflict(selectedRoles);
  const dutyConflictRoles = useMemo(() => threeAdminConflictLabels(selectedRoles), [selectedRoles]);
  const dutyConflictText = dutyConflictRoles.join(" + ");

  const filteredBusinessRoles = useMemo(
    () =>
      businessRoles.filter(
        (role) =>
          matchesRoleKeyword(role, roleSearch) && (!onlySelected || roleIds.includes(role.id)),
      ),
    [businessRoles, roleSearch, onlySelected, roleIds],
  );
  const hasCompleteBusinessOrigins = businessRoles.every(
    (role) =>
      role.identitySource || role.builtin || role.source === "business" || role.source === "system",
  );
  const businessGroups: Array<[string, AdminRole[]]> = hasCompleteBusinessOrigins
    ? [
        [
          "platformBusinessRoles",
          filteredBusinessRoles.filter((role) => role.identitySource !== "sso"),
        ],
        [
          "externalBusinessRoles",
          filteredBusinessRoles.filter((role) => role.identitySource === "sso"),
        ],
      ]
    : [["businessRoles", filteredBusinessRoles]];
  const filteredSystemRoles = useMemo(
    () =>
      systemRoles.filter(
        (role) =>
          matchesRoleKeyword(role, roleSearch) && (!onlySelected || roleIds.includes(role.id)),
      ),
    [roleSearch, systemRoles, onlySelected, roleIds],
  );

  useEffect(() => {
    if (!open) {
      return;
    }
    setRoleKeyword("");
    setOnlySelected(false);
    setRoleIds(directRoleIds);
    setLoading(true);
    void getUser(user.id)
      .then((detail) => {
        setRoleIds(detail.roleIds?.length ? detail.roleIds : directRoleIds);
      })
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, [directRoleIds, open, user.id]);

  const toggleRole = (roleId: string) => {
    setRoleIds((current) => {
      if (current.includes(roleId)) {
        return current.filter((id) => id !== roleId);
      }
      return [...current, roleId];
    });
  };

  const handleSubmit = () => {
    if (hasDutyConflict && canConfigureAssignableRoles) {
      return;
    }
    setSubmitting(true);
    void syncUserRoleBindings(user.id, roleIds)
      .then(() => {
        message.success(t("systemAdmin.users.toast.rolesSaved"));
        onSaved();
        onClose();
      })
      .catch((error) => {
        void message.error(extractRequestErrorMessage(error));
      })
      .finally(() => setSubmitting(false));
  };

  const selectSystemRole = (id?: string) => {
    setRoleIds((current) => [
      ...current.filter((value) => !systemRoles.some((role) => role.id === value)),
      ...(id ? [id] : []),
    ]);
  };
  const roleChip = (role: AdminRole) => (
    <label
      className={[
        drawerStyles.roleOption,
        roleIds.includes(role.id) ? drawerStyles.roleOptionSelected : "",
      ].join(" ")}
      key={role.id}
    >
      {isThreeAdminRole(role) ? (
        <Radio
          name="system-management-role"
          aria-label={
            resolveBuiltinRoleKey(role) ? `${displayRoleName(role)} (${role.name})` : role.name
          }
          checked={roleIds.includes(role.id)}
          onChange={() => selectSystemRole(role.id)}
        />
      ) : (
        <Checkbox
          aria-label={
            resolveBuiltinRoleKey(role) ? `${displayRoleName(role)} (${role.name})` : role.name
          }
          checked={roleIds.includes(role.id)}
          className={drawerStyles.roleOptionCheck}
          onChange={() => toggleRole(role.id)}
        />
      )}
      <span className={drawerStyles.roleOptionContent}>
        <span className={drawerStyles.roleIdentity}>
          <span className={drawerStyles.roleOptionName} title={displayRoleName(role)}>
            {displayRoleName(role)}
          </span>
          {resolveBuiltinRoleKey(role) && (
            <span className={drawerStyles.roleCode}>{role.name}</span>
          )}
        </span>
        {roleDescription(role) ? (
          <span className={drawerStyles.roleOptionDesc} title={roleDescription(role)}>
            {roleDescription(role)}
          </span>
        ) : null}
      </span>
    </label>
  );

  return (
    <Drawer
      className={`${drawerStyles.drawer} ${drawerStyles.rolesDrawer}`}
      destroyOnHidden
      footer={
        <div className={drawerStyles.drawerFooter}>
          {canConfigureAssignableRoles && (
            <span className={drawerStyles.footerHint} aria-live="polite">
              {t("systemAdmin.users.drawer.rolesSelected", { count: selectedAssignableRoleCount })}
              {controlledRoles.length
                ? ` · ${t("systemAdmin.users.drawer.controlledRolesSelected", { count: controlledRoles.length })}`
                : ""}
            </span>
          )}
          <div className={drawerStyles.footerActions}>
            <AppButton onClick={onClose}>
              {t(canConfigureAssignableRoles ? "common.cancel" : "common.close")}
            </AppButton>
            {canConfigureAssignableRoles ? (
              <AppButton
                disabled={hasDutyConflict}
                loading={submitting}
                onClick={handleSubmit}
                type="primary"
              >
                {t("common.save")}
              </AppButton>
            ) : null}
          </div>
        </div>
      }
      maskClosable={false}
      onClose={onClose}
      open={open}
      rootClassName={styles.adminOverlay}
      styles={{
        body: { padding: 16 },
        header: { padding: "12px 16px" },
      }}
      title={t("systemAdmin.users.rolesDrawer.title", { name: user.name })}
      width={680}
    >
      <Spin spinning={loading}>
        <div className={drawerStyles.drawerBody}>
          <section className={drawerStyles.formSectionCard}>
            <div className={drawerStyles.formSectionBody}>
              {hasDutyConflict && canConfigureAssignableRoles ? (
                <Alert
                  message={t("systemAdmin.users.drawer.threeAdminConflictTitle")}
                  showIcon
                  type="warning"
                  description={t("systemAdmin.users.drawer.threeAdminConflictDesc", {
                    roles: dutyConflictText,
                  })}
                />
              ) : null}
              {canConfigureAssignableRoles && (
                <div className={drawerStyles.roleToolbar}>
                  <Input
                    allowClear
                    className={drawerStyles.roleSearch}
                    onChange={(event) => setRoleKeyword(event.target.value)}
                    placeholder={t("systemAdmin.users.drawer.roleSearchPlaceholder")}
                    prefix={<SearchOutlined />}
                    value={roleKeyword}
                  />
                  <Checkbox
                    checked={onlySelected}
                    onChange={(event) => setOnlySelected(event.target.checked)}
                  >
                    {t("systemAdmin.users.drawer.onlySelectedRoles")}
                  </Checkbox>
                </div>
              )}
              {controlledRoles.length > 0 && (
                <section>
                  {controlledRoles.map((role) => (
                    <div className={drawerStyles.readonlyRole} key={role.id}>
                      <div className={drawerStyles.rolePanelHead}>
                        <h3 className={drawerStyles.rolePanelTitle}>{displayRoleName(role)}</h3>
                        <span className={drawerStyles.roleCode}>
                          {t("systemAdmin.users.drawer.systemBuiltin")}
                        </span>
                      </div>
                      <div className={drawerStyles.roleCode}>{role.name}</div>
                      <p className={drawerStyles.readonlyRoleDescription}>
                        {isSuperAdminRole(role)
                          ? t("systemAdmin.users.drawer.superAdminManagedDescription")
                          : roleDescription(role)}
                      </p>
                    </div>
                  ))}
                </section>
              )}
              {canConfigureAssignableRoles ? (
                <>
                  {businessGroups.map(
                    ([group, items]) =>
                      items.length > 0 && (
                        <div className={drawerStyles.rolePanel} key={group}>
                          <div className={drawerStyles.rolePanelHead}>
                            <p className={drawerStyles.rolePanelTitle}>
                              {t(`systemAdmin.users.drawer.${group}`)}
                            </p>
                            <span className={drawerStyles.rolePanelCount}>
                              {t("common.total", { total: items.length })}
                            </span>
                          </div>
                          <div className={drawerStyles.roleGrid}>{items.map(roleChip)}</div>
                        </div>
                      ),
                  )}
                  {systemRoles.length ? (
                    <div className={drawerStyles.rolePanel}>
                      <div className={drawerStyles.rolePanelHead}>
                        <p className={drawerStyles.rolePanelTitle}>
                          {t("systemAdmin.users.drawer.systemRoles")}{" "}
                          <Tooltip
                            title={t("systemAdmin.users.drawer.roleExclusiveHint")}
                            trigger={["hover", "focus", "click"]}
                          >
                            <span
                              tabIndex={0}
                              aria-label={t("systemAdmin.users.drawer.systemRoleHelp")}
                            >
                              <InfoCircleOutlined />
                            </span>
                          </Tooltip>
                        </p>
                        <span className={drawerStyles.rolePanelCount}>
                          {t("common.total", { total: filteredSystemRoles.length })}
                        </span>
                      </div>
                      {!onlySelected && !roleSearch && (
                        <label className={drawerStyles.roleOption}>
                          <Radio
                            name="system-management-role"
                            checked={!systemRoles.some((role) => roleIds.includes(role.id))}
                            onChange={() => selectSystemRole()}
                          />
                          <span>{t("systemAdmin.users.drawer.noSystemRole")}</span>
                        </label>
                      )}
                      {filteredSystemRoles.length ? (
                        <div className={drawerStyles.roleGrid}>
                          {filteredSystemRoles.map(roleChip)}
                        </div>
                      ) : (
                        <p className={drawerStyles.roleEmpty}>
                          {t("systemAdmin.users.drawer.rolesSearchEmpty")}
                        </p>
                      )}
                    </div>
                  ) : null}
                  {!businessRoles.length && !systemRoles.length ? (
                    <p className={drawerStyles.roleEmpty}>
                      {t("systemAdmin.users.drawer.rolesEmpty")}
                    </p>
                  ) : null}
                </>
              ) : null}
            </div>
          </section>
        </div>
      </Spin>
    </Drawer>
  );
}
