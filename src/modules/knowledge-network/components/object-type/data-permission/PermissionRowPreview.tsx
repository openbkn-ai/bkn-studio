/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Alert, Collapse, Space, Typography } from "antd";
import { useTranslation } from "react-i18next";
import type { PermissionPreview } from "@/modules/knowledge-network/services/data-permission.service";

type Predicate = {
  Kind: string;
  Property?: string;
  Values?: Array<{
    Type: string;
    String?: string;
    Integer?: number | string;
    Boolean?: boolean;
  }> | null;
  Predicates?: Predicate[] | null;
  Relation?: { stages: Array<{ object_type_id?: string; filter_field: string }>; values: string[] };
};

const operators: Record<string, string> = {
  in: "∈",
  not_in: "∉",
  gt: ">",
  gte: "≥",
  lt: "<",
  lte: "≤",
  between: "↔",
};

export function PermissionRowPreview({
  rows,
  propertyName,
  objectName,
}: {
  rows: PermissionPreview["rows"];
  propertyName: (name: string) => string;
  objectName: (id: string) => string;
}) {
  const { t } = useTranslation();
  const render = (predicate: Predicate): React.ReactNode => {
    const property = propertyName(predicate.Property ?? "");
    switch (predicate.Kind) {
      case "true":
        return (
          <Alert type="success" message={t("knowledgeNetwork.dataPermissionAllVisibleRows")} />
        );
      case "false":
        return <Alert type="warning" message={t("knowledgeNetwork.dataPermissionNoRows")} />;
      case "and":
      case "or":
        return (
          <div
            style={{
              borderInlineStart: "2px solid var(--ant-color-border, #d9d9d9)",
              paddingInlineStart: 12,
            }}
          >
            <Typography.Text strong>
              {t(
                predicate.Kind === "and"
                  ? "knowledgeNetwork.dataPermissionMatchAll"
                  : "knowledgeNetwork.dataPermissionMatchAny",
              )}
            </Typography.Text>
            <ul>
              {predicate.Predicates?.map((child, index) => (
                <li key={index}>{render(child)}</li>
              ))}
            </ul>
          </div>
        );
      case "relation_in":
        return (
          <Space direction="vertical" size={0}>
            <Typography.Text>
              {t("knowledgeNetwork.dataPermissionRowRelationCondition", { property })}
            </Typography.Text>
            <Typography.Text type="secondary">
              {predicate.Relation?.stages
                .map((stage) =>
                  stage.object_type_id ? objectName(stage.object_type_id) : stage.filter_field,
                )
                .join(" → ")}
            </Typography.Text>
            <Typography.Text>{predicate.Relation?.values.join(", ")}</Typography.Text>
          </Space>
        );
      default: {
        const values =
          predicate.Values?.map((item) =>
            item.Type === "string"
              ? item.String
              : item.Type === "integer"
                ? item.Integer
                : item.Boolean,
          ).join(", ") ?? "";
        if (!operators[predicate.Kind])
          return (
            <Typography.Text type="secondary">
              {t("knowledgeNetwork.dataPermissionUnknownCondition")}
            </Typography.Text>
          );
        return (
          <Typography.Text>
            {t("knowledgeNetwork.dataPermissionConditionValue", {
              property,
              operator: t(`knowledgeNetwork.rowFilterConditionOperator.${predicate.Kind}`),
              values,
            })}
          </Typography.Text>
        );
      }
    }
  };
  return (
    <Space direction="vertical" style={{ width: "100%" }}>
      {!rows.length && (
        <Alert type="warning" message={t("knowledgeNetwork.dataPermissionNoRows")} />
      )}
      {rows.map((row) => (
        <div key={row.ObjectTypeRef}>{render(row.Plan.Predicate as Predicate)}</div>
      ))}
      <Collapse
        size="small"
        items={[
          {
            key: "details",
            label: t("knowledgeNetwork.dataPermissionPreviewDetails"),
            children: (
              <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                {JSON.stringify(rows, null, 2)}
              </pre>
            ),
          },
        ]}
      />
    </Space>
  );
}
