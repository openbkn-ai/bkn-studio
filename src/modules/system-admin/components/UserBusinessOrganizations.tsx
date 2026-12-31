/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */
import { Alert, Empty, Space, Spin, Table, Tag, Typography } from "antd";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { CAPABILITIES } from "@/framework/entitlement/capabilities";
import { useCapability } from "@/framework/entitlement/use-entitlement";
import { extractRequestErrorMessage } from "@/framework/request/error-message";
import {
  getBusinessOrganizations,
  type BusinessOrganizations,
} from "../services/business-organization.service";

export function UserBusinessOrganizations({ userId }: { userId: string }) {
  const available = useCapability(CAPABILITIES.SSO, "enterprise") === "available";
  return available ? <BusinessOrganizationsContent key={userId} userId={userId} /> : null;
}

function BusinessOrganizationsContent({ userId }: { userId: string }) {
  const { t, i18n } = useTranslation();
  const label = (key: string) => t(`systemAdmin.businessOrganizations.${key}`);
  const [result, setResult] = useState<BusinessOrganizations>();
  const [error, setError] = useState("");
  const hasRoles = result?.providers.some((provider) =>
    provider.systems.some((system) => system.roles?.length),
  );
  useEffect(() => {
    let active = true;
    void getBusinessOrganizations(userId)
      .then((data) => {
        if (active) setResult(data);
      })
      .catch((reason: unknown) => {
        if (active) setError(extractRequestErrorMessage(reason));
      });
    return () => {
      active = false;
    };
  }, [userId]);
  return (
    <section aria-label={label("title")}>
      {error ? (
        <Alert type="error" showIcon message={error} />
      ) : !result ? (
        <Spin />
      ) : (
        <Space direction="vertical" style={{ width: "100%" }}>
          {result.providers.length === 0 && (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={label("empty")} />
          )}
          {result.providers.map((provider) => (
            <Space key={provider.provider_id} direction="vertical" style={{ width: "100%" }}>
              <Space wrap size={[12, 4]}>
                <Typography.Text strong>
                  {provider.provider_name || provider.provider_id}
                </Typography.Text>
                {provider.last_success_at && (
                  <Typography.Text type="secondary">
                    {label("lastSuccess")}{" "}
                    {new Date(provider.last_success_at).toLocaleString(i18n.language)}
                  </Typography.Text>
                )}
              </Space>
              {!provider.enabled && <Alert type="warning" message={label("disabled")} />}
              {provider.sync_state === "failed" && (
                <Alert type="warning" showIcon message={label("failed")} />
              )}
              {provider.sync_state === "never_synced" ? (
                <Typography.Text type="secondary">{label("neverSynced")}</Typography.Text>
              ) : provider.systems.length === 0 ? (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={label("empty")} />
              ) : (
                <Table
                  size="small"
                  pagination={false}
                  rowKey="key"
                  tableLayout="fixed"
                  scroll={{ x: hasRoles ? 900 : 680 }}
                  dataSource={provider.systems.flatMap((system) => {
                    const departments = system.departments.length
                      ? system.departments
                      : [undefined];
                    return departments.map((department, index) => ({
                      key: JSON.stringify([system.system_key, index]),
                      system,
                      department,
                      rowSpan: index === 0 ? departments.length : 0,
                    }));
                  })}
                  columns={[
                    {
                      title: label("system"),
                      width: 120,
                      onCell: (row) => ({ rowSpan: row.rowSpan }),
                      render: (_, row) => (
                        <Typography.Text
                          ellipsis
                          title={row.system.system_name || row.system.system_key}
                        >
                          {row.system.system_name || row.system.system_key}
                        </Typography.Text>
                      ),
                    },
                    {
                      title: label("account"),
                      width: 140,
                      onCell: (row) => ({ rowSpan: row.rowSpan }),
                      render: (_, row) => (
                        <Space direction="vertical" size={4}>
                          {row.system.accounts.length
                            ? row.system.accounts.map((account) => (
                                <div key={account.external_user_id}>
                                  <Typography.Text title={account.external_user_id}>
                                    {account.account_name || account.external_user_id}
                                  </Typography.Text>
                                  {account.account_use && (
                                    <Typography.Text type="secondary">
                                      {" "}
                                      ({account.account_use})
                                    </Typography.Text>
                                  )}
                                  {account.is_default && <Tag>{label("defaultAccount")}</Tag>}
                                </div>
                              ))
                            : "—"}
                        </Space>
                      ),
                    },
                    {
                      title: label("department"),
                      render: (_, row) =>
                        row.department ? (
                          <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
                            <Typography.Text
                              style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}
                              title={row.department.path || row.department.name}
                            >
                              {row.department.path || row.department.name}
                            </Typography.Text>
                            {row.department.is_primary_dept && (
                              <Tag style={{ flexShrink: 0, marginInlineEnd: 0 }}>
                                {label("primaryDepartment")}
                              </Tag>
                            )}
                          </div>
                        ) : (
                          <Typography.Text type="secondary">
                            {label("emptyDepartments")}
                          </Typography.Text>
                        ),
                    },
                    {
                      title: label("position"),
                      width: 120,
                      render: (_, row) => (
                        <Typography.Text type="secondary">
                          {row.department?.title || "—"}
                        </Typography.Text>
                      ),
                    },
                    {
                      title: label("roles"),
                      hidden: !hasRoles,
                      width: 220,
                      onCell: (row) => ({ rowSpan: row.rowSpan }),
                      render: (_, row) =>
                        row.system.roles?.length ? (
                          <Space direction="vertical" size={4}>
                            {row.system.roles.map((role) => {
                              const scoped = role.scope_unified_node_id !== "0";
                              const scope =
                                role.scope_unified_path ||
                                role.scope_external_dept_id ||
                                role.scope_unified_node_id;
                              return (
                                <Space
                                  key={JSON.stringify([role.role_code, role.scope_unified_node_id])}
                                  wrap
                                >
                                  <Typography.Text>
                                    {role.role_name || role.role_code}
                                  </Typography.Text>
                                  {scoped && (
                                    <Typography.Text type="secondary">{scope}</Typography.Text>
                                  )}
                                  {scoped && role.include_descendants && (
                                    <Tag>{label("includesSubdepartments")}</Tag>
                                  )}
                                </Space>
                              );
                            })}
                          </Space>
                        ) : (
                          "—"
                        ),
                    },
                  ]}
                />
              )}
            </Space>
          ))}
        </Space>
      )}
    </section>
  );
}
