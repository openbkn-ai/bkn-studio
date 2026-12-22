/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { PlusOutlined, QuestionCircleOutlined, ReloadOutlined } from "@ant-design/icons";
import { Alert, Segmented, Space, Tabs, Tooltip } from "antd";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router-dom";

import { CAPABILITIES } from "@/framework/entitlement/capabilities";
import { useCapability } from "@/framework/entitlement/use-entitlement";
import { useAppServices } from "@/framework/context/use-app-services";
import { hasPermissions } from "@/framework/permission/has-permissions";
import { PermissionTemplateManager } from "@/modules/system-admin/components/PermissionTemplateManager";
import { PermissionGate } from "@/framework/permission/PermissionGate";
import { extractRequestErrorMessage } from "@/framework/request/error-message";
import { AppButton } from "@/framework/ui/common/AppButton";
import { ObjectAuthorizeDrawer } from "@/modules/system-admin/components/ObjectAuthorizeDrawer";
import { MemberAuthorizationPanel } from "@/modules/system-admin/components/MemberAuthorizationPanel";
import { TopResourceAuthorizationPanel } from "@/modules/system-admin/components/TopResourceAuthorizationPanel";
import { authzPoints } from "@/modules/system-admin/permissions";
import type { AdminDepartment } from "@/modules/system-admin/types/admin";
import { getCachedDepartments } from "@/modules/system-admin/utils/audit-lookup-cache";

import styles from "./admin.module.css";

type WorkspaceView = "resource" | "user";
type ManagementTab = "configuration" | "templates";

type DrawerTarget = {
  id: string;
  name: string;
  sub?: string;
  type: string;
};

export function ObjectAuthorizationScene() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { runtimeConfig } = useAppServices();
  const enterprise = useCapability(CAPABILITIES.PERM_OBJECT_LEVEL) === "available";
  const permissions = runtimeConfig.currentUser.permissions;
  const canReviewTemplates =
    enterprise &&
    hasPermissions({ currentPermissions: permissions, requiredPermissions: authzPoints.review });
  const canWriteTemplates = hasPermissions({
    currentPermissions: permissions,
    requiredPermissions: [authzPoints.grant, authzPoints.revoke],
  });
  const fineGrained = useCapability(CAPABILITIES.PERM_FINE_GRAINED) === "available";
  const [departments, setDepartments] = useState<AdminDepartment[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [workspaceRevision, setWorkspaceRevision] = useState(0);
  const [activeTab, setActiveTab] = useState<ManagementTab>(
    params.get("tab") === "templates" && canReviewTemplates ? "templates" : "configuration",
  );
  const [workspaceView, setWorkspaceView] = useState<WorkspaceView>("resource");
  const [visitedUserWorkspace, setVisitedUserWorkspace] = useState(false);
  const [drawer, setDrawer] = useState<{ open: boolean; target: DrawerTarget | null }>({
    open: false,
    target: null,
  });

  // Refresh reloads the mounted workbench and refreshes the organization navigator without
  // downloading the retired flattened permission-record list.
  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const departmentList = await getCachedDepartments();
      setDepartments(departmentList);
      setWorkspaceRevision((current) => current + 1);
    } catch (error) {
      setLoadError(extractRequestErrorMessage(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openDrawer = useCallback((target: DrawerTarget) => {
    setDrawer({ open: true, target });
  }, []);

  const workspaceSwitcher = (
    <Segmented<WorkspaceView>
      aria-label={t("systemAdmin.objectGrants.tabConfiguration")}
      value={workspaceView}
      options={[
        { value: "resource", label: t("systemAdmin.objectGrants.tabResource") },
        { value: "user", label: t("systemAdmin.objectGrants.tabUser") },
      ]}
      onChange={(next) => {
        setWorkspaceView(next);
        if (next === "user") setVisitedUserWorkspace(true);
      }}
    />
  );

  const globalActions = (
    <div className={styles.authzGlobalActions}>
      <PermissionGate permissions={authzPoints.grant}>
        <AppButton
          icon={<PlusOutlined />}
          onClick={() => void navigate("/system/authorizations/new")}
          type="primary"
        >
          {t("systemAdmin.objectGrants.create")}
        </AppButton>
      </PermissionGate>
      <AppButton icon={<ReloadOutlined />} loading={loading} onClick={() => void loadData()}>
        {t("common.refresh")}
      </AppButton>
    </div>
  );

  const renderWorkspace = (workspace: WorkspaceView) => {
    if (workspace === "user" && loadError) {
      return (
        <Alert
          action={
            <AppButton onClick={() => void loadData()} type="link">
              {t("common.retry")}
            </AppButton>
          }
          message={loadError}
          showIcon
          type="error"
        />
      );
    }
    if (workspace === "resource") {
      return (
        <TopResourceAuthorizationPanel
          fineGrained={fineGrained}
          key={`resource-${workspaceRevision}`}
          toolbarLeading={workspaceSwitcher}
          toolbarActions={globalActions}
          onManage={(target) =>
            openDrawer({
              id: target.id,
              name: target.name,
              sub: target.sub,
              type: target.type,
            })
          }
        />
      );
    }
    return <MemberAuthorizationPanel key={`user-${workspaceRevision}`} departments={departments} />;
  };

  return (
    <>
      <section className={[styles.contentSurface, styles.contentSurfacePlain].join(" ")}>
        <Tabs
          activeKey={activeTab}
          className={styles.authzWorkspaceTabs}
          items={[
            {
              key: "configuration",
              label: t("systemAdmin.objectGrants.tabConfiguration"),
              children: (
                <div className={styles.authzWorkspacePane}>
                  <div hidden={workspaceView !== "resource"}>
                    <div className={styles.objectWorkbenchSurface}>
                      {renderWorkspace("resource")}
                    </div>
                  </div>
                  {visitedUserWorkspace && (
                    <div hidden={workspaceView !== "user"}>
                      <div className={styles.authzWorkspaceToolbar}>
                        {workspaceSwitcher}
                        {globalActions}
                      </div>
                      <div className={`${styles.tableSurface} ${styles.authzMemberSurface}`}>
                        {renderWorkspace("user")}
                      </div>
                    </div>
                  )}
                </div>
              ),
            },
            ...(canReviewTemplates
              ? [
                  {
                    key: "templates",
                    label: (
                      <Space size={4}>
                        {t("knowledgeNetwork.dataPermissionGlobalTemplates")}
                        <Tooltip
                          title={t("knowledgeNetwork.dataPermissionGlobalHint")}
                          trigger={["hover", "focus", "click"]}
                        >
                          <span
                            aria-label={t("knowledgeNetwork.dataPermissionGlobalHelp")}
                            tabIndex={0}
                            style={{ cursor: "help", fontWeight: "normal" }}
                          >
                            <QuestionCircleOutlined aria-hidden="true" />
                          </span>
                        </Tooltip>
                      </Space>
                    ),
                    children: (
                      <div className={styles.authzTemplatePane}>
                        <PermissionTemplateManager canWrite={canWriteTemplates} />
                      </div>
                    ),
                  },
                ]
              : []),
          ]}
          onChange={(key) => setActiveTab(key as ManagementTab)}
        />
      </section>

      {drawer.target ? (
        <ObjectAuthorizeDrawer
          objId={drawer.target.id}
          objName={drawer.target.name}
          objSub={drawer.target.sub}
          objType={drawer.target.type}
          onChanged={() => void loadData()}
          onClose={() => setDrawer({ open: false, target: null })}
          open={drawer.open}
        />
      ) : null}
    </>
  );
}
