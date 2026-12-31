/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Alert, Drawer, Form, Input, Spin, Tag, TreeSelect } from "antd";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { useAppServices } from "@/framework/context/use-app-services";
import { extensionSlot } from "@/framework/extension/registry";
import { AppButton } from "@/framework/ui/common/AppButton";
import { createUser, getUser, updateUser } from "@/modules/system-admin/services/admin.service";
import type {
  AccountValidityInput,
  AdminDepartment,
  AdminUser,
} from "@/modules/system-admin/types/admin";
import { extractSystemAdminErrorMessage } from "@/modules/system-admin/utils/system-admin-error-message";

import { UserBusinessOrganizations } from "./UserBusinessOrganizations";

import drawerStyles from "@/modules/system-admin/components/UserFormDrawer.module.css";
import styles from "@/modules/system-admin/scenes/admin.module.css";

type UserFormValues = {
  account: string;
  email: string;
  name: string;
  password: string;
  telephone: string;
  validity?: AccountValidityInput;
};

type UserFormDrawerProps = {
  departments: AdminDepartment[];
  onClose: () => void;
  onSaved: () => void;
  open: boolean;
  user: AdminUser | null;
};

type DeptTreeNode = {
  title: string;
  value: string;
  key: string;
  disabled: boolean;
  children?: DeptTreeNode[];
};

function buildDeptTreeData(
  departments: AdminDepartment[],
  parentId: string | null,
): DeptTreeNode[] {
  return departments
    .filter((dept) => dept.parentId === parentId)
    .map((dept) => ({
      disabled: dept.source === "sso",
      key: dept.id,
      title: dept.name,
      value: dept.id,
      children: buildDeptTreeData(departments, dept.id),
    }));
}

function FormSection({
  children,
  description,
  title,
}: {
  children: ReactNode;
  description?: string;
  title: string;
}) {
  return (
    <section className={drawerStyles.formSectionCard}>
      <div className={drawerStyles.formSectionHead}>
        <h3 className={drawerStyles.formSectionTitle}>{title}</h3>
        {description && <p className={drawerStyles.formSectionDesc}>{description}</p>}
      </div>
      <div className={drawerStyles.formSectionBody}>{children}</div>
    </section>
  );
}

export function UserFormDrawer({ departments, onClose, onSaved, open, user }: UserFormDrawerProps) {
  const { t } = useTranslation();
  const { message } = useAppServices();
  const [form] = Form.useForm<UserFormValues>();
  const [deptIds, setDeptIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const isEdit = Boolean(user);
  const external = Boolean(user && user.source !== "local");
  const AccountValidityField = extensionSlot("userAccountValidityField");
  const AccountExpiryStatus = extensionSlot("userAccountExpiryStatus");
  const [deadline, setDeadline] = useState<string | null | undefined>(undefined);

  // TreeSelect uses a real tree (not flat indents).
  const deptTreeData = useMemo(() => buildDeptTreeData(departments, null), [departments]);
  const syncedDepartments = departments.filter(
    (dept) => dept.source === "sso" && deptIds.includes(dept.id),
  );
  const syncedIds = syncedDepartments.map((dept) => dept.id);

  useEffect(() => {
    if (!open) {
      return;
    }
    form.setFieldsValue({
      account: user?.account ?? "",
      name: user?.name ?? "",
      email: user?.email ?? "",
      telephone: user?.telephone ?? "",
      password: "",
    });
    form.resetFields(["validity"]);
    setDeadline(user?.expiresAt);
    setDeptIds(user?.departmentIds ?? []);
    if (user) {
      setSeeding(true);
      void getUser(user.id)
        .then((detail) => {
          form.setFieldsValue({
            account: detail.account,
            name: detail.name,
            email: detail.email,
            telephone: detail.telephone,
          });
          setDeptIds(detail.departmentIds ?? []);
          setDeadline(detail.expiresAt);
        })
        .catch(() => undefined)
        .finally(() => setSeeding(false));
    }
  }, [form, open, user]);

  const handleSubmit = () => {
    if (submitting) {
      return;
    }

    void form
      .validateFields()
      .then(async (values) => {
        setSubmitting(true);
        try {
          if (isEdit && user) {
            await updateUser(
              user.id,
              {
                ...(external
                  ? {}
                  : {
                      name: values.name.trim(),
                      email: values.email.trim(),
                      telephone: values.telephone.trim(),
                    }),
                departmentIds: deptIds,
                ...values.validity,
              },
              { skipErrorToast: true },
            );
            message.success(t("systemAdmin.users.toast.userSaved"));
          } else {
            await createUser(
              {
                account: values.account.trim(),
                name: values.name.trim(),
                email: values.email.trim(),
                telephone: values.telephone.trim(),
                password: values.password,
                departmentIds: deptIds,
                roleIds: [],
                ...values.validity,
              },
              { skipErrorToast: true },
            );
            message.success(t("systemAdmin.users.toast.userCreated"));
          }
          onSaved();
          onClose();
        } catch (error) {
          void message.error(extractSystemAdminErrorMessage(error));
        } finally {
          setSubmitting(false);
        }
      })
      .catch(() => undefined);
  };

  const optionalSuffix = (
    <span className={drawerStyles.optionalMark}>{t("systemAdmin.users.drawer.optional")}</span>
  );

  const watchedName = Form.useWatch("name", form);
  const displayName = watchedName || user?.name || "";

  return (
    <Drawer
      className={`${drawerStyles.drawer} ${drawerStyles.compactDrawer}`}
      destroyOnHidden
      footer={
        <div className={drawerStyles.drawerFooter}>
          {!isEdit ? (
            <span className={drawerStyles.footerHint}>
              {t("systemAdmin.users.drawer.createPasswordHint")}
            </span>
          ) : null}
          <div className={drawerStyles.footerActions}>
            <AppButton onClick={onClose}>{t("common.cancel")}</AppButton>
            <AppButton loading={submitting} onClick={handleSubmit} type="primary">
              {isEdit ? t("common.save") : t("common.create")}
            </AppButton>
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
      title={
        isEdit
          ? t("systemAdmin.users.drawer.editTitle", { name: user?.name })
          : t("systemAdmin.users.drawer.createTitle")
      }
      width={560}
    >
      <Spin spinning={seeding}>
        <div className={drawerStyles.drawerBody}>
          {isEdit && user ? (
            <div className={drawerStyles.summaryCard}>
              <div className={drawerStyles.summaryMain}>
                <div className={drawerStyles.summaryTopRow}>
                  <h3 className={drawerStyles.summaryTitle}>{displayName}</h3>
                  <div className={drawerStyles.summaryMeta}>
                    {AccountExpiryStatus && user.expiresAt ? (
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
                    )}
                    {user.builtin ? (
                      <Tag className={styles.roleTag}>{t("systemAdmin.users.builtin")}</Tag>
                    ) : null}
                  </div>
                </div>
                <div className={drawerStyles.summaryBottomRow}>
                  <span className={drawerStyles.summaryAccountInline}>
                    {t("systemAdmin.users.drawer.account")}：{user.account}
                  </span>
                </div>
              </div>
            </div>
          ) : null}

          {external && (
            <Alert type="info" showIcon message={t("systemAdmin.users.externalProfileHint")} />
          )}
          <Form
            className={drawerStyles.formStack}
            form={form}
            layout="vertical"
            requiredMark={false}
          >
            <FormSection title={t("systemAdmin.users.drawer.sectionBasic")}>
              <div className={drawerStyles.fieldGrid}>
                <Form.Item
                  hidden={isEdit}
                  label={t("systemAdmin.users.drawer.account")}
                  name="account"
                  rules={isEdit ? undefined : [{ required: true, message: t("common.required") }]}
                >
                  <Input
                    disabled={isEdit}
                    placeholder={t("systemAdmin.users.drawer.accountPlaceholder")}
                  />
                </Form.Item>
                <Form.Item
                  label={t("systemAdmin.users.drawer.displayName")}
                  name="name"
                  rules={[{ required: true, message: t("common.required") }]}
                >
                  <Input
                    disabled={external}
                    placeholder={t("systemAdmin.users.drawer.displayNamePlaceholder")}
                  />
                </Form.Item>
              </div>
              {!isEdit ? (
                <Form.Item
                  label={t("systemAdmin.users.drawer.password")}
                  name="password"
                  rules={[
                    { required: true, message: t("common.required") },
                    { min: 8, message: t("systemAdmin.users.drawer.passwordMinLength") },
                  ]}
                >
                  <Input.Password
                    autoComplete="new-password"
                    placeholder={t("systemAdmin.users.drawer.passwordPlaceholder")}
                  />
                </Form.Item>
              ) : null}
              <div className={drawerStyles.fieldGroup}>
                <div className={drawerStyles.contactGrid}>
                  <Form.Item
                    label={
                      <>
                        {t("systemAdmin.users.drawer.email")}
                        {optionalSuffix}
                      </>
                    }
                    name="email"
                    rules={[
                      { type: "email", message: t("systemAdmin.users.deptDrawer.emailInvalid") },
                    ]}
                  >
                    <Input
                      disabled={external}
                      placeholder={t("systemAdmin.users.drawer.emailPlaceholder")}
                    />
                  </Form.Item>
                  <Form.Item
                    label={
                      <>
                        {t("systemAdmin.users.drawer.telephone")}
                        {optionalSuffix}
                      </>
                    }
                    name="telephone"
                  >
                    <Input
                      disabled={external}
                      placeholder={t("systemAdmin.users.drawer.telephonePlaceholder")}
                    />
                  </Form.Item>
                </div>
              </div>
            </FormSection>

            <FormSection
              description={t("systemAdmin.users.drawer.sectionOrganizationDesc")}
              title={t("systemAdmin.users.drawer.sectionOrganization")}
            >
              {syncedDepartments.length > 0 && (
                <Form.Item label={t("systemAdmin.users.drawer.syncedDepartments")}>
                  {syncedDepartments.map((dept) => (
                    <Tag key={dept.id}>{dept.name}</Tag>
                  ))}
                </Form.Item>
              )}
              <Form.Item label={t("systemAdmin.users.drawer.department")}>
                <TreeSelect
                  allowClear
                  multiple
                  onChange={(ids) => setDeptIds([...syncedIds, ...ids])}
                  placeholder={t("systemAdmin.users.drawer.departmentPlaceholder")}
                  showSearch
                  treeData={deptTreeData}
                  treeDefaultExpandAll
                  treeNodeFilterProp="title"
                  value={deptIds.filter((id) => !syncedIds.includes(id))}
                />
              </Form.Item>
            </FormSection>
            {AccountValidityField && !external && !user?.builtin && user?.accountType !== "app" && (
              <Form.Item
                name="validity"
                rules={[
                  {
                    validator: (_, value?: AccountValidityInput) => {
                      if (value?.expiresAt === "") {
                        return Promise.reject(new Error(t("common.required")));
                      }
                      if (value?.expiresAt && !(Date.parse(value.expiresAt) > Date.now())) {
                        return Promise.reject(
                          new Error(t("systemAdmin.users.drawer.expiryMustBeFuture")),
                        );
                      }
                      return Promise.resolve();
                    },
                  },
                ]}
              >
                <AccountValidityField deadline={deadline} />
              </Form.Item>
            )}
          </Form>
          {user?.source === "sso" && <UserBusinessOrganizations key={user.id} userId={user.id} />}
        </div>
      </Spin>
    </Drawer>
  );
}
