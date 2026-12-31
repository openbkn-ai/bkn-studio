/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Space, Tooltip, Typography } from "antd";
import { useTranslation } from "react-i18next";
import type { useDepartmentMatchValues } from "./useDepartmentMatchValues";
import styles from "./DataPermissionPanel.module.css";

export function DepartmentMatchValues({
  result,
  includeDescendants,
  byOrganization,
  fieldHint,
  sourceName,
}: {
  result: ReturnType<typeof useDepartmentMatchValues>;
  includeDescendants: boolean;
  byOrganization?: boolean;
  fieldHint?:
    | "knowledgeNetwork.dataPermissionNoDirectField"
    | "knowledgeNetwork.dataPermissionVerifySelectedField";
  sourceName: string;
}) {
  const { t } = useTranslation();
  const state = !result
    ? "Loading"
    : result === "unavailable"
      ? "Unavailable"
      : result.length === 0
        ? "Empty"
        : undefined;

  if (byOrganization && result && result !== "unavailable" && result.length) {
    const organizations = new Map(
      result.filter((item) => item.value).map((item) => [item.value, item]),
    );
    const missing = result.filter((item) => !item.value).map((item) => item.name);
    return (
      <div className={styles.departmentMatchValues} role="status">
        {organizations.size > 0 && (
          <Space wrap size={[8, 4]}>
            <Typography.Text type="secondary">
              {t("knowledgeNetwork.dataPermissionMatchedOrganizations")}
            </Typography.Text>
            {[...organizations.values()].map(({ id, organizationName, value }) => (
              <span className={styles.organizationMatch} key={id}>
                {organizationName} <Typography.Text type="secondary">({value})</Typography.Text>
              </span>
            ))}
          </Space>
        )}
        {missing.length > 0 && (
          <Typography.Text type="secondary">
            {t("knowledgeNetwork.dataPermissionUnmappedDepartments", {
              departments: missing.join("、"),
            })}
          </Typography.Text>
        )}
      </div>
    );
  }
  if (state === "Empty") {
    const noDirectField = fieldHint === "knowledgeNetwork.dataPermissionNoDirectField";
    return (
      <div className={styles.departmentMatchValues} role="status">
        <Typography.Text type="secondary">
          {t(
            noDirectField
              ? "knowledgeNetwork.dataPermissionDepartmentAndFieldMissing"
              : "knowledgeNetwork.dataPermissionDepartmentValuesEmpty",
            { source: sourceName },
          )}
        </Typography.Text>
      </div>
    );
  }

  return (
    <div className={styles.departmentMatchValues} role="status">
      {fieldHint && <Typography.Text type="secondary">{t(fieldHint)}</Typography.Text>}
      {state ? (
        <Typography.Text type="secondary">
          {t(`knowledgeNetwork.dataPermissionDepartmentValues${state}`)}
        </Typography.Text>
      ) : result && result !== "unavailable" ? (
        <Space wrap size={[8, 4]}>
          <Typography.Text type="secondary">
            {t("knowledgeNetwork.dataPermissionDepartmentValuesTitle", { count: result.length })}
          </Typography.Text>
          {result.map(({ id, name, value }) => (
            <Tooltip
              key={id}
              trigger={["hover", "focus", "click"]}
              title={
                <span className={styles.departmentMatchValue}>
                  {value || t("knowledgeNetwork.dataPermissionDepartmentValueMissing")}
                </span>
              }
            >
              <button
                type="button"
                className={styles.departmentMatchTag}
                aria-label={t("knowledgeNetwork.dataPermissionDepartmentValueLabel", { name })}
              >
                {name}
                {!value && <> · {t("knowledgeNetwork.dataPermissionDepartmentValueMissing")}</>}
              </button>
            </Tooltip>
          ))}
          {includeDescendants && (
            <Typography.Text type="secondary">
              {t("knowledgeNetwork.dataPermissionDepartmentValuesDescendants")}
            </Typography.Text>
          )}
        </Space>
      ) : null}
    </div>
  );
}
