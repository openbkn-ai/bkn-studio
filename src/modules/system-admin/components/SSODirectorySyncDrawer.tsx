/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */
import {
  Alert,
  Descriptions,
  Drawer,
  Form,
  Input,
  InputNumber,
  Space,
  Switch,
  Typography,
} from "antd";
import { useEffect, useId, useRef, useState, type ComponentRef } from "react";
import { useTranslation } from "react-i18next";
import { useAppServices } from "@/framework/context/use-app-services";
import { hasPermissions } from "@/framework/permission/has-permissions";
import { extractRequestErrorMessage } from "@/framework/request/error-message";
import { AppButton } from "@/framework/ui/common/AppButton";
import styles from "../scenes/admin.module.css";
import { authzPoints } from "../permissions";
import {
  getDirectorySync,
  saveDirectorySync,
  runDirectorySync,
  type DirectorySyncInput,
  type DirectorySyncView,
  type SSOProvider,
} from "../services/sso-provider.service";

export function SSODirectorySyncDrawer({
  provider,
  onClose,
}: {
  provider?: SSOProvider;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { message, runtimeConfig } = useAppServices();
  const unified = provider?.adapter === "casdoor_unified";
  const supportsRoleSync = provider?.adapter !== "generic";
  const canSyncRoles =
    supportsRoleSync &&
    hasPermissions({
      currentPermissions: runtimeConfig.currentUser.permissions,
      requiredPermissions: unified
        ? [authzPoints.roleCreate, authzPoints.roleEdit, authzPoints.roleMembers]
        : [authzPoints.roleCreate, authzPoints.roleEdit],
    });
  const label = (key: string) => t(`systemAdmin.sso.sync.${key}`);
  const formId = useId();
  const formRef = useRef<ComponentRef<typeof Form<DirectorySyncInput>>>(null);
  const [loadedView, setView] = useState<DirectorySyncView>();
  const view = provider && loadedView?.config.provider_id === provider.id ? loadedView : undefined;
  const [error, setError] = useState("");
  const [operationError, setOperationError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setView(undefined);
    if (!provider) return;
    let active = true;
    setError("");
    setOperationError("");
    const load = async () => {
      try {
        const value = await getDirectorySync(provider.id);
        if (!active) return;
        setView(value);
        setError("");
      } catch (e) {
        if (active) setError(extractRequestErrorMessage(e));
      }
    };
    void load();
    const timer = window.setInterval(() => {
      void load();
    }, 5000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [provider]);
  const save = async (input: DirectorySyncInput) => {
    const submittedForm = formRef.current;
    if (!provider || !submittedForm) return;
    setOperationError("");
    setBusy(true);
    try {
      const payload = { ...input };
      // A directory administrator without role-management permissions can
      // update the schedule without changing the saved role-sync setting.
      if (!canSyncRoles) delete payload.role_sync_enabled;
      setView(await saveDirectorySync(provider.id, payload));
      if (formRef.current?.nativeElement === submittedForm.nativeElement) {
        submittedForm.setFieldValue("webhook_secret", undefined);
      }
      void message.success(label("saved"));
    } catch (e) {
      setOperationError(extractRequestErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const run = async () => {
    if (!provider) return;
    setOperationError("");
    setBusy(true);
    try {
      await runDirectorySync(provider.id);
      void message.success(label("queued"));
    } catch (e) {
      setOperationError(extractRequestErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  let origin = window.location.origin;
  try {
    if (provider?.redirect_uri) origin = new URL(provider.redirect_uri).origin;
  } catch {
    /* Keep the browser origin if a stored URI is malformed. */
  }
  return (
    <Drawer
      rootClassName={styles.adminOverlay}
      open={!!provider}
      title={
        provider ? `${label("title")} · ${provider.display_name || provider.id}` : label("title")
      }
      width={680}
      keyboard={!busy}
      maskClosable={!busy}
      closable={!busy}
      onClose={() => {
        if (!busy) onClose();
      }}
      destroyOnHidden
      footer={
        <div className={styles.drawerFooter}>
          <AppButton
            disabled={
              (!view?.config.enabled && !(supportsRoleSync && view?.config.role_sync_enabled)) ||
              !provider?.enabled ||
              !view ||
              view.running
            }
            loading={busy}
            onClick={() => {
              void run();
            }}
          >
            {label("run")}
          </AppButton>
          <span style={{ flex: 1 }} />
          <AppButton disabled={busy} onClick={onClose}>
            {label("close")}
          </AppButton>
          <AppButton type="primary" disabled={!view} loading={busy} form={formId} htmlType="submit">
            {label("save")}
          </AppButton>
        </div>
      }
    >
      <Space direction="vertical" style={{ width: "100%" }}>
        <Alert
          type="info"
          showIcon
          message={label(
            provider?.adapter === "casdoor_unified" ? "unifiedScopeHint" : "scopeHint",
          )}
        />
        {error && <Alert type="error" message={error} />}
        {operationError && <Alert type="error" message={operationError} />}
        {view && (
          <>
            <Form<DirectorySyncInput>
              id={formId}
              ref={formRef}
              initialValues={{
                enabled: view.config.enabled,
                role_sync_enabled: view.config.role_sync_enabled ?? false,
                organization: view.config.organization,
                interval_seconds: view.config.interval_seconds,
              }}
              disabled={busy}
              layout="vertical"
              onFinish={(values: DirectorySyncInput) => {
                void save(values);
              }}
            >
              <Form.Item
                name="organization"
                label={label("organization")}
                dependencies={supportsRoleSync ? ["enabled", "role_sync_enabled"] : ["enabled"]}
                rules={[
                  ({ getFieldValue }) => ({
                    required:
                      !!getFieldValue("enabled") ||
                      (supportsRoleSync && !!getFieldValue("role_sync_enabled")),
                  }),
                  { pattern: /^[a-zA-Z0-9_.-]{1,100}$/, message: label("organizationFormat") },
                ]}
              >
                <Input disabled={!!view.config.organization} />
              </Form.Item>
              <Form.Item
                name="interval_seconds"
                label={label("interval")}
                rules={[{ required: true }]}
              >
                <InputNumber min={60} max={86400} precision={0} />
              </Form.Item>
              <Form.Item
                name="webhook_secret"
                label={label("secret")}
                extra={label(view.has_webhook_secret ? "secretKept" : "secretHint")}
                dependencies={supportsRoleSync ? ["enabled", "role_sync_enabled"] : ["enabled"]}
                rules={[
                  ({ getFieldValue }) => ({
                    required:
                      !view.has_webhook_secret &&
                      (!!getFieldValue("enabled") ||
                        (supportsRoleSync && !!getFieldValue("role_sync_enabled"))),
                  }),
                  { min: 32, max: 256 },
                ]}
              >
                <Input.Password autoComplete="new-password" />
              </Form.Item>
              <AppButton
                disabled={busy}
                onClick={() => {
                  const bytes = crypto.getRandomValues(new Uint8Array(32));
                  formRef.current?.setFieldValue(
                    "webhook_secret",
                    Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(""),
                  );
                }}
              >
                {label("generate")}
              </AppButton>
              <div style={{ display: "flex", flexWrap: "wrap", columnGap: 48, marginTop: 24 }}>
                <Form.Item
                  name="enabled"
                  label={label(
                    provider?.adapter === "casdoor_unified" ? "unifiedEnabled" : "enabled",
                  )}
                  valuePropName="checked"
                >
                  <Switch />
                </Form.Item>
                {supportsRoleSync && (
                  <Form.Item
                    name="role_sync_enabled"
                    label={label(unified ? "unifiedRoleSyncEnabled" : "roleSyncEnabled")}
                    valuePropName="checked"
                  >
                    <Switch disabled={!canSyncRoles} />
                  </Form.Item>
                )}
              </div>
              {supportsRoleSync && (
                <Typography.Paragraph type="secondary">
                  {label(unified ? "unifiedRoleSyncHint" : "roleSyncHint")}
                </Typography.Paragraph>
              )}
            </Form>
            <Typography.Paragraph copyable={{ text: origin + view.webhook_path }}>
              {label("webhook")}: {origin + view.webhook_path}
            </Typography.Paragraph>
            <Typography.Paragraph>{label("webhookHint")}</Typography.Paragraph>
            <Descriptions
              size="small"
              column={1}
              items={[
                {
                  key: "state",
                  label: label("state"),
                  children: label(view.running ? "running" : "idle"),
                },
                {
                  key: "success",
                  label: label("lastSuccess"),
                  children: view.config.last_success_at || "—",
                },
                {
                  key: "error",
                  label: label("lastError"),
                  children: view.config.last_error_code
                    ? t(`systemAdmin.sso.sync.${view.config.last_error_code}`, {
                        defaultValue: label("unknownError"),
                      })
                    : "—",
                },
                { key: "users", label: label("users"), children: view.config.users },
                {
                  key: "departments",
                  label: label("departments"),
                  children: view.config.departments,
                },
                ...(view.config.roles == null
                  ? []
                  : [{ key: "roles", label: label("roles"), children: view.config.roles }]),
                {
                  key: "disabled",
                  label: label("disabledUsers"),
                  children: view.config.disabled_users,
                },
                {
                  key: "retained",
                  label: label("retainedDepartments"),
                  children: view.config.retained_departments,
                },
              ]}
            />
          </>
        )}
      </Space>
    </Drawer>
  );
}
