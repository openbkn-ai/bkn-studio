/**
 * Copyright (c) 2026 OpenBKN. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License. See LICENSE for the full text.
 */

import { Button, Tag, Typography } from "antd";
import { useTranslation } from "react-i18next";
import {
  RowMatchExpression,
  RowRelationPathPreview,
} from "../../components/object-type/data-permission/RowRelationRecommendationList";
import {
  resolveSteps,
  rowRuleEffect,
} from "../../components/object-type/data-permission/row-permission-recommendations";
import type { MatrixRule } from "@/modules/system-admin/types/authz";
import type { loadRuleDetails } from "./permissionMatrixConfiguration";
import styles from "./WorkspacePermissionMatrixSection.module.css";

export function MatrixRuleDetails({
  detail,
  objectId,
  objectName,
  networkId,
  recipient,
  sourceLabel,
  onOpenSource,
  effectiveFields,
}: {
  detail: NonNullable<Awaited<ReturnType<typeof loadRuleDetails>>>;
  objectId: string;
  objectName: string;
  networkId: string;
  recipient: string;
  sourceLabel: (rule: MatrixRule) => string;
  onOpenSource: (rule: MatrixRule) => void;
  effectiveFields?: ReadonlySet<string>;
}) {
  const { t } = useTranslation();
  const objects = new Map(detail.schema?.objectTypes.map((object) => [object.id, object.name]));
  const relations = new Map(
    detail.schema?.relationTypes.map((relation) => [relation.id, relation]),
  );
  const nameOf = (id: string) => objects.get(id) ?? (id === objectId ? objectName : id);
  const fieldName = (id: string, field: string) => {
    const model = detail.models.find((item) => item?.object_type_ref === `${networkId}/${id}`);
    return (
      model?.properties[field]?.display_name ||
      model?.all_properties?.[field]?.display_name ||
      field
    );
  };
  return (
    <div className={styles.ruleDetails}>
      {detail.rules.map((rule, index) => (
        <div className={styles.configuredGrant} key={index}>
          <div className={styles.ruleSource}>
            <strong>{sourceLabel(rule)}</strong>
            {rule.subject_type === "department" && (
              <Button type="link" size="small" onClick={() => onOpenSource(rule)}>
                {t("knowledgeNetwork.permissionMatrix.openDepartment")}
              </Button>
            )}
          </div>
          {rule.all_data && (
            <Typography.Text>{t("knowledgeNetwork.dataPermissionAllRows")}</Typography.Text>
          )}
          {rule.groups?.map((group, groupIndex) => (
            <div key={groupIndex} className={styles.ruleDetails}>
              {groupIndex > 0 && <strong>{t("knowledgeNetwork.rowFilterConditionGroupOr")}</strong>}
              {group.map((condition, conditionIndex) => {
                const path = condition.relation_path;
                const source = path?.start_object_type_id ?? objectId;
                const field = fieldName(source, path?.start_property ?? condition.property);
                const steps = path && resolveSteps(relations, source, path.edges);
                const scope = t(`knowledgeNetwork.dataPermissionRowScopes.${condition.scope}`, {
                  context: "single",
                });
                return (
                  <div key={conditionIndex} className={styles.ruleDetails}>
                    {conditionIndex > 0 && (
                      <strong>{t("knowledgeNetwork.rowFilterConditionGroupAnd")}</strong>
                    )}
                    {steps?.length ? (
                      <>
                        {rule.groups?.length === 1 && group.length === 1 && (
                          <strong>
                            {rowRuleEffect(
                              t,
                              recipient,
                              nameOf(source),
                              objectName,
                              scope,
                              field,
                              condition.scope,
                              steps,
                            )}
                          </strong>
                        )}
                        <RowRelationPathPreview
                          pathOnly
                          steps={steps}
                          objectName={nameOf}
                          fieldName={fieldName}
                        />
                      </>
                    ) : (
                      path && (
                        <Typography.Text type="secondary">
                          {[
                            objectName,
                            ...path.edges
                              .slice()
                              .reverse()
                              .map(
                                (edge) =>
                                  relations.get(edge.relation_type_id)?.name ||
                                  edge.relation_type_id,
                              ),
                            nameOf(source),
                          ].join(" → ")}
                        </Typography.Text>
                      )
                    )}
                    <RowMatchExpression
                      object={nameOf(source)}
                      field={field}
                      identity={condition.identity}
                      scope={condition.scope}
                      namespace={
                        condition.system_key
                          ? { source: "sso", system_key: condition.system_key }
                          : undefined
                      }
                    />
                  </div>
                );
              })}
            </div>
          ))}
          {Object.entries(rule.columns ?? {})
            .filter(([property]) => !effectiveFields?.has(property))
            .map(([property, level]) => (
              <div key={property} className={styles.ruleSource}>
                <span>{fieldName(objectId, property)}</span>
                <Tag>{t(`knowledgeNetwork.propertyAuthorizationLevel.${level}`)}</Tag>
              </div>
            ))}
        </div>
      ))}
    </div>
  );
}
