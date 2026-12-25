/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */
import { Alert, Card, Empty, Space, Spin, Tag, Typography } from "antd";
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
      <Typography.Title level={5}>{label("title")}</Typography.Title>
      {error ? (
        <Alert type="error" showIcon message={error} />
      ) : !result ? (
        <Spin />
      ) : (
        <Space direction="vertical" style={{ width: "100%", maxHeight: 480, overflowY: "auto" }}>
          {result.providers.length === 0 && (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={label("empty")} />
          )}
          {result.providers.map((provider) => (
            <Space key={provider.provider_id} direction="vertical" style={{ width: "100%" }}>
              <Typography.Text strong>
                {provider.provider_name || provider.provider_id}
              </Typography.Text>
              {!provider.enabled && <Alert type="warning" message={label("disabled")} />}
              {provider.sync_state === "failed" && (
                <Alert type="warning" showIcon message={label("failed")} />
              )}
              {provider.last_success_at && (
                <Typography.Text type="secondary">
                  {label("lastSuccess")}{" "}
                  {new Date(provider.last_success_at).toLocaleString(i18n.language)}
                </Typography.Text>
              )}
              {provider.sync_state === "never_synced" ? (
                <Typography.Text type="secondary">{label("neverSynced")}</Typography.Text>
              ) : provider.systems.length === 0 ? (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={label("empty")} />
              ) : (
                provider.systems.map((system) => (
                  <Card
                    key={system.system_key}
                    size="small"
                    title={system.system_name || system.system_key}
                  >
                    <Space direction="vertical" style={{ width: "100%" }}>
                      {system.accounts.map((account) => (
                        <Typography.Text key={account.external_user_id} type="secondary">
                          {label("account")} {account.account_name || account.external_user_id}
                          {account.account_use && ` (${account.account_use})`}
                          {account.is_default && <Tag>{label("defaultAccount")}</Tag>}
                        </Typography.Text>
                      ))}
                      {system.departments.length === 0 ? (
                        <Typography.Text type="secondary">
                          {label("emptyDepartments")}
                        </Typography.Text>
                      ) : (
                        system.departments.map((department) => (
                          <div key={department.id}>
                            <Typography.Text>{department.path || department.name}</Typography.Text>
                            {department.is_primary_dept && <Tag>{label("primaryDepartment")}</Tag>}
                            {department.title && (
                              <Typography.Text type="secondary">
                                {" "}
                                {department.title}
                              </Typography.Text>
                            )}
                          </div>
                        ))
                      )}
                      {!!system.roles?.length && (
                        <Space direction="vertical" size={4}>
                          <Typography.Text strong>{label("roles")}</Typography.Text>
                          {system.roles.map((role) => {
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
                      )}
                    </Space>
                  </Card>
                ))
              )}
            </Space>
          ))}
        </Space>
      )}
    </section>
  );
}
