/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { InfoCircleOutlined } from "@ant-design/icons";
import { Checkbox, Segmented, Tooltip } from "antd";
import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { AppButton } from "@/framework/ui/common/AppButton";
import type { BasePermissionEffect } from "../services/data-permission.service";
import styles from "./BaseOperationPermissionEditor.module.css";

export type OperationChoice<T extends string> = {
  value: T;
  label: string;
  requires?: T[];
  description?: string;
};

export function BaseOperationPermissionEditor<T extends string>({
  choices,
  directOnly = false,
  scopeControl,
  effect,
  selected,
  disabled = false,
  onEffectChange,
  onChange,
}: {
  choices: OperationChoice<T>[];
  directOnly?: boolean;
  scopeControl?: ReactNode;
  effect: BasePermissionEffect;
  selected: T[];
  disabled?: boolean;
  onEffectChange: (effect: BasePermissionEffect, selected: T[]) => void;
  onChange: (selected: T[]) => void;
}) {
  const { t } = useTranslation();
  const labelId = useId();
  const withRequirements = (operations: T[]) => [
    ...new Set([
      ...operations,
      ...choices
        .filter((choice) => operations.includes(choice.value))
        .flatMap((choice) => choice.requires ?? []),
    ]),
  ];
  const requirements =
    effect === "allow"
      ? choices.flatMap((requirement) => {
          const dependents = choices.filter(
            (choice) =>
              selected.includes(choice.value) && choice.requires?.includes(requirement.value),
          );
          return dependents.length ? [{ requirement, dependents }] : [];
        })
      : [];
  return (
    <section className={styles.editor}>
      <div className={styles.options}>
        <Segmented<BasePermissionEffect>
          aria-label={t("systemAdmin.objectGrants.effectLabel")}
          disabled={disabled}
          options={[
            { label: t("systemAdmin.objectGrants.effectAllow"), value: "allow" },
            { label: t("systemAdmin.objectGrants.effectDeny"), value: "deny" },
          ]}
          value={effect}
          onChange={(next) =>
            onEffectChange(next, next === "allow" ? withRequirements(selected) : selected)
          }
        />
        {scopeControl}
      </div>
      <div className={styles.header}>
        <div className={styles.title} id={labelId}>
          <strong>
            {t(
              effect === "deny"
                ? "systemAdmin.objectGrants.grantDeniedOperationsLabel"
                : "systemAdmin.objectGrants.grantOperationsLabel",
            )}
            {directOnly && <span> · {t("knowledgeNetwork.dataPermissionDirectBase")}</span>}
          </strong>
          <span className={styles.count}>
            {t("systemAdmin.objectGrants.selectedOperationCount", {
              selected: selected.length,
              total: choices.length,
            })}
          </span>
        </div>
        <div className={styles.actions}>
          <AppButton
            type="link"
            size="small"
            disabled={disabled || selected.length === choices.length}
            onClick={() => onChange(choices.map((choice) => choice.value))}
          >
            {t("systemAdmin.objectGrants.selectAllOperations")}
          </AppButton>
          <AppButton
            type="link"
            size="small"
            disabled={disabled || !selected.length}
            onClick={() => onChange([])}
          >
            {t("systemAdmin.objectGrants.clearOperations")}
          </AppButton>
        </div>
      </div>
      <div className={styles.choices} role="group" aria-labelledby={labelId}>
        {choices.map((choice) => (
          <Tooltip key={choice.value} title={choice.description}>
            <Checkbox
              checked={selected.includes(choice.value)}
              disabled={
                disabled ||
                requirements.some(({ requirement }) => requirement.value === choice.value)
              }
              onChange={(event) => {
                const next = event.target.checked
                  ? [...selected, choice.value]
                  : selected.filter((value) => value !== choice.value);
                onChange(effect === "allow" ? withRequirements(next) : next);
              }}
            >
              {choice.label}
            </Checkbox>
          </Tooltip>
        ))}
      </div>
      {!!requirements.length && (
        <div className={styles.notice}>
          <InfoCircleOutlined />
          {requirements.map(({ requirement, dependents }) => (
            <span key={requirement.value}>
              {t("systemAdmin.objectGrants.requiredSelectionNotice", {
                dependents: dependents.map((dependent) => dependent.label).join("、"),
                requirement: requirement.label,
              })}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
