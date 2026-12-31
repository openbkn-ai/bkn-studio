/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { AppstoreOutlined } from "@ant-design/icons";
import { Select, Space, Typography } from "antd";
import { useTranslation } from "react-i18next";
import { viewerFieldText, matchOperatorText } from "./row-permission-recommendations";
import { AppButton } from "@/framework/ui/common/AppButton";
import type { NetworkSchema } from "@/modules/knowledge-network/services/network-schema.service";
import type {
  DimensionIdentity,
  Namespace,
  PermissionScope,
} from "@/modules/knowledge-network/services/data-permission.service";
import {
  findRowRelationRecommendations,
  rowRecommendationKey,
  type RowRelationRecommendation,
  type RowRelationRecommendations,
} from "./row-permission-recommendations";
import styles from "./DataPermissionPanel.module.css";

type SearchInput = Omit<Parameters<typeof findRowRelationRecommendations>[0], "signal" | "schema">;

export function RowMatchExpression({
  object,
  field,
  identity,
  scope,
  namespace,
}: {
  object: string;
  field: string;
  identity: DimensionIdentity;
  scope: PermissionScope;
  namespace?: Pick<Namespace, "source" | "system_key">;
}) {
  const { t } = useTranslation();
  return (
    <div className={styles.matchExpression}>
      <div>
        <span>{object}</span>
        <strong>{field}</strong>
      </div>
      <span className={styles.conditionOperator}>{matchOperatorText(t, scope)}</span>
      <div>
        <span>{t("knowledgeNetwork.dataPermissionViewer")}</span>
        <strong>{viewerFieldText(t, identity, scope, namespace, true)}</strong>
      </div>
    </div>
  );
}

export function RowRelationPathPreview({
  steps,
  objectName,
  fieldName,
  recordField,
  viewer,
  identityField,
  operator,
  pathOnly = false,
}: {
  pathOnly?: boolean;
  steps: RowRelationRecommendation["steps"];
  objectName: (id: string) => string;
  fieldName: (objectId: string, property: string) => string;
  recordField?: ReactNode;
  viewer?: string;
  identityField?: ReactNode;
  operator?: ReactNode;
}) {
  const { t } = useTranslation();
  // The stored path runs from the source to the authorized object. Show the lookup in reverse.
  const lookup = steps.slice().reverse();
  const target = lookup[0];
  if (!target) return null;
  const multiple = lookup.length > 1;
  const source = lookup[lookup.length - 1];
  const joinField = (field: string) => (
    <span className={styles.joinField}>
      {t("knowledgeNetwork.dataPermissionJoinField")} <b>{field}</b>
    </span>
  );
  const connector = (step: (typeof lookup)[number]) => {
    const left = step.toLabel || fieldName(step.to, step.toProperty);
    const right = step.fromLabel || fieldName(step.from, step.fromProperty);
    return (
      <div className={styles.pathConnector}>
        <strong>{step.name}</strong>
        <span className={styles.pathArrow} aria-hidden />
        <span>
          {left === right
            ? t("knowledgeNetwork.dataPermissionJoinBy", { field: left })
            : `${left} = ${right}`}
        </span>
      </div>
    );
  };
  if (multiple || pathOnly) {
    return (
      <div className={styles.pathFlow} data-multiple="true">
        <ol className={styles.pathSteps} data-hops={lookup.length}>
          <li>
            <div className={styles.pathNode}>
              <AppstoreOutlined aria-hidden />
              <strong>{objectName(target.to)}</strong>
            </div>
          </li>
          {lookup.map((step) => (
            <li key={step.id}>
              {connector(step)}
              <div className={styles.pathNode} data-source={step === source}>
                <AppstoreOutlined aria-hidden />
                <strong>{objectName(step.from)}</strong>
              </div>
            </li>
          ))}
        </ol>
        {!pathOnly && (
          <div className={styles.matchFields}>
            {recordField}
            {operator}
            {identityField}
          </div>
        )}
      </div>
    );
  }
  return (
    <div className={styles.pathFlow} data-multiple="false">
      <div className={styles.pathNode}>
        <strong>{objectName(target.to)}</strong>
        {joinField(target.toLabel || fieldName(target.to, target.toProperty))}
      </div>
      {connector(target)}
      <div className={styles.pathNode} data-source="true">
        <strong>{objectName(source.from)}</strong>
        {joinField(source.fromLabel || fieldName(source.from, source.fromProperty))}
        {recordField}
      </div>
      {operator}
      <div className={styles.viewerNode}>
        <strong>{t("knowledgeNetwork.dataPermissionViewer")}</strong>
        <span>{viewer}</span>
        {identityField}
      </div>
    </div>
  );
}

type DirectMatch = { property: string; identity: DimensionIdentity };
type Match = { direct: DirectMatch } | { path: RowRelationRecommendation };

export function RowMatchSuggestions({
  children,
  schema,
  input,
  direct,
  identityLabel,
  propertyLabel,
  onSelect,
}: {
  children: ReactNode;
  schema?: NetworkSchema;
  input: SearchInput;
  direct: DirectMatch[];
  identityLabel: (identity: DimensionIdentity) => string;
  propertyLabel: (property: string) => string;
  onSelect: (match: Match, automatic: boolean) => void;
}) {
  const { t } = useTranslation();
  // The editor keys this component by the scope and mapping of the search.
  const [search] = useState(input);
  const [fields] = useState(direct);
  const [result, setResult] = useState<RowRelationRecommendations>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [selected, setSelected] = useState<string>();
  const complete = useEffectEvent((next: RowRelationRecommendations) => {
    setResult(next);
    if (next.checkFailed || next.budgetReached || fields.length + next.recommendations.length !== 1)
      return;
    onSelect(fields.length ? { direct: fields[0] } : { path: next.recommendations[0] }, true);
  });

  useEffect(() => {
    if (search.mapping.mixed_source) {
      complete({ recommendations: [], checkFailed: false, budgetReached: false });
      return;
    }
    if (!schema) return;
    const controller = new AbortController();
    setResult(undefined);
    setFailed(false);
    void findRowRelationRecommendations({ ...search, schema, signal: controller.signal }).then(
      (next) => {
        if (!controller.signal.aborted) complete(next);
      },
      () => {
        if (!controller.signal.aborted) setFailed(true);
      },
    );
    return () => controller.abort();
    // Effect Events read the latest form callbacks without restarting the search.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schema, retry, search]);

  const objectNames = new Map(schema?.objectTypes.map(({ id, name }) => [id, name]));
  const options = [
    ...fields.map((field) => ({
      value: JSON.stringify([field.property, field.identity]),
      label: `${propertyLabel(field.property)} = ${identityLabel(field.identity)}`,
      match: { direct: field },
    })),
    ...(result?.recommendations ?? []).map((path) => ({
      value: rowRecommendationKey(path),
      label: `${path.steps
        .slice()
        .reverse()
        .map((step) => step.name)
        .join(
          " → ",
        )} · ${objectNames.get(path.dimension.relation_path.start_object_type_id) || path.dimension.relation_path.start_object_type_id} · ${path.sourceLabel} = ${identityLabel(path.dimension.identity)}`,
      match: { path },
    })),
  ];
  const partial = failed || result?.checkFailed || result?.budgetReached;
  if (!result && !failed) {
    return (
      <div className={styles.matchLoading} role="status">
        {t("knowledgeNetwork.dataPermissionPathSearchLoading")}
      </div>
    );
  }
  if (!partial && options.length === 1) return children;
  return (
    <>
      <div className={styles.matchSuggestions}>
        {partial && (
          <Space wrap>
            <Typography.Text type="secondary" role="status">
              {t(
                failed
                  ? "knowledgeNetwork.dataPermissionPathSearchFailed"
                  : result?.checkFailed
                    ? "knowledgeNetwork.dataPermissionPathChecksFailed"
                    : "knowledgeNetwork.dataPermissionPathSearchBudgetReached",
              )}
            </Typography.Text>
            {!selected && !result?.budgetReached && (
              <AppButton type="link" onClick={() => setRetry((value) => value + 1)}>
                {t("common.retry")}
              </AppButton>
            )}
          </Space>
        )}
        {options.length ? (
          <Select
            aria-label={t("knowledgeNetwork.dataPermissionSelectSuggestion")}
            placeholder={t("knowledgeNetwork.dataPermissionSelectSuggestion")}
            value={selected}
            options={options}
            onChange={(value) => {
              const option = options.find((item) => item.value === value);
              if (!option) return;
              setSelected(value);
              onSelect(option.match, false);
            }}
          />
        ) : (
          !partial && (
            <Typography.Text type="secondary" role="status">
              {t(
                search.mapping.mixed_source
                  ? "knowledgeNetwork.dataPermissionPathMixedSource"
                  : "knowledgeNetwork.dataPermissionNoMatchHint",
              )}
            </Typography.Text>
          )
        )}
      </div>
      {children}
    </>
  );
}
