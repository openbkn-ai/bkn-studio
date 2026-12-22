/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

// Copyright openbkn.ai
// Licensed under the OpenBKN License. See LICENSE for the full text.

import { Alert, Select, Space, Table, Tag, Typography } from "antd";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { AppButton } from "@/framework/ui/common/AppButton";
import { useAppServices } from "@/framework/context/use-app-services";
import {
  GrantableRolePicker,
  GrantableUserPicker,
  PermissionRecipientLabel,
} from "@/modules/system-admin";
import {
  listObjectRowPolicies,
  patchRowFilterPolicy,
} from "../../../services/row-filter-authorization.service";
import {
  listObjectPropertyGrants,
  patchPropertyGrants,
} from "../../../services/property-authorization.service";
import type { Selector } from "../../../services/data-permission.service";
import type { PropertyGrantSnapshot } from "../../../types/property-authorization";
import type { RowFilterSnapshot, RowFilterSubject } from "../../../types/row-filter-authorization";

export type PermissionListRow = {
  id: string;
  subjectType: Selector["type"] | "public";
  subjectId: string;
  subject: ReactNode;
  rule: ReactNode;
  matching?: ReactNode;
  status?: ReactNode;
  actions: ReactNode;
  mode: "manual" | "automatic";
};

const pageSize = 10;

export function PermissionRuleList({
  section,
  objectTypeRef,
  automaticRows,
  baseRows,
  manualRevision,
  onEditManual,
  canWriteUser,
  canWriteRole,
  propertyName,
}: {
  section: "base" | "row" | "column";
  objectTypeRef: string;
  automaticRows: PermissionListRow[];
  baseRows: PermissionListRow[];
  manualRevision: number;
  onEditManual: (subject: RowFilterSubject) => void;
  canWriteUser: boolean;
  canWriteRole: boolean;
  propertyName: (name: string) => string;
}) {
  const { t } = useTranslation();
  const { modal } = useAppServices();
  const [mode, setMode] = useState<"all" | "manual" | "automatic">("all");
  const [subjectType, setSubjectType] = useState<string>();
  const [subjectId, setSubjectId] = useState<string>();
  const [page, setPage] = useState(1);
  const [remote, setRemote] = useState<{
    rowEntries?: RowFilterSnapshot[];
    propertyEntries?: PropertyGrantSnapshot[];
    total: number;
  }>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const matches = (row: PermissionListRow) =>
    (!subjectType || row.subjectType === subjectType) &&
    (!subjectId || row.subjectId === subjectId);
  const automatic = mode === "manual" ? [] : automaticRows.filter(matches);
  const manual = mode === "automatic" ? [] : baseRows.filter(matches);
  const offset = (page - 1) * pageSize;
  const autoPage = automatic.slice(offset, offset + pageSize);
  const manualOffset = Math.max(0, offset - automatic.length);
  const manualLimit = pageSize - autoPage.length;
  const loadRemote =
    section !== "base" &&
    mode !== "automatic" &&
    (!subjectType || subjectType === "user" || subjectType === "role");
  useEffect(() => {
    setRemote(undefined);
    setLoadFailed(false);
    if (!loadRemote) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    const options = {
      offset: manualOffset,
      limit: Math.max(1, manualLimit),
      subjectType,
      subjectId,
      signal: controller.signal,
    };
    const request =
      section === "row"
        ? listObjectRowPolicies(objectTypeRef, options).then(({ entries, total }) => ({
            rowEntries: entries,
            total,
          }))
        : listObjectPropertyGrants(objectTypeRef, options).then(({ entries, total }) => ({
            propertyEntries: entries,
            total,
          }));
    void request
      .then((result) => {
        if (!controller.signal.aborted) setRemote(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoadFailed(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [
    loadRemote,
    section,
    objectTypeRef,
    manualOffset,
    manualLimit,
    subjectType,
    subjectId,
    manualRevision,
    refresh,
  ]);
  const edit = (subject: RowFilterSubject) => onEditManual(subject);
  const canWrite = (subject: RowFilterSubject) =>
    subject.type === "user" ? canWriteUser : canWriteRole;
  const rowEntries = remote?.rowEntries ?? [];
  const propertyEntries = remote?.propertyEntries ?? [];
  const remoteRows =
    section === "row"
      ? rowEntries.map((entry): PermissionListRow => ({
          id: `manual:${entry.subject.type}:${entry.subject.id}`,
          subjectType: entry.subject.type,
          subjectId: entry.subject.id,
          mode: "manual",
          subject: <PermissionRecipientLabel subject={entry.subject} />,
          rule: entry.policy?.conditions
            .map(
              (condition) =>
                `${entry.availableFields.find((field) => field.name === condition.propertyName)?.displayName || propertyName(condition.propertyName)} ${t(`knowledgeNetwork.rowFilterConditionOperator.${condition.operator}`)} ${condition.values.join("、")}`,
            )
            .join(
              ` ${t(entry.policy?.relation === "and" ? "knowledgeNetwork.rowFilterConditionGroupAnd" : "knowledgeNetwork.rowFilterConditionGroupOr")} `,
            ),
          matching: entry.policy?.conditions
            .map((condition) => propertyName(condition.propertyName))
            .join("、"),
          actions: (
            <Space>
              <AppButton type="link" onClick={() => edit(entry.subject)}>
                {canWrite(entry.subject) ? t("common.edit") : t("common.viewDetails")}
              </AppButton>
              <AppButton
                type="link"
                danger
                disabled={!canWrite(entry.subject)}
                onClick={() =>
                  void modal.confirm({
                    title: t("knowledgeNetwork.dataPermissionDeleteAuthorization"),
                    onOk: async () => {
                      await patchRowFilterPolicy({
                        objectTypeRef,
                        subject: entry.subject,
                        expectedRevision: entry.revision,
                        policy: null,
                        reason: "removed-from-object-type-authorization",
                      });
                      setRefresh((current) => current + 1);
                    },
                  })
                }
              >
                {t("common.delete")}
              </AppButton>
            </Space>
          ),
        }))
      : propertyEntries.map((entry): PermissionListRow => ({
          id: `manual:${entry.accessor.type}:${entry.accessor.id}`,
          subjectType: entry.accessor.type,
          subjectId: entry.accessor.id,
          mode: "manual",
          subject: <PermissionRecipientLabel subject={entry.accessor} />,
          status: entry.entries.every(
            (grant) => grant.expiresAt && Date.parse(grant.expiresAt) <= Date.now(),
          )
            ? t("knowledgeNetwork.dataPermissionExpired")
            : t("knowledgeNetwork.dataPermissionConfigured"),
          rule: (
            <Space wrap>
              {entry.entries.slice(0, 5).map((grant) => (
                <Tag key={grant.propertyName}>
                  {propertyName(grant.propertyName)} ·{" "}
                  {t(`knowledgeNetwork.dataPermissionLevels.${grant.level}`)}
                  {grant.expiresAt && Date.parse(grant.expiresAt) <= Date.now()
                    ? ` · ${t("knowledgeNetwork.dataPermissionExpired")}`
                    : ""}
                </Tag>
              ))}
              {entry.entries.length > 5 && (
                <Typography.Text type="secondary">+{entry.entries.length - 5}</Typography.Text>
              )}
            </Space>
          ),
          actions: (
            <Space>
              <AppButton type="link" onClick={() => edit(entry.accessor)}>
                {canWrite(entry.accessor) ? t("common.edit") : t("common.viewDetails")}
              </AppButton>
              <AppButton
                type="link"
                danger
                disabled={!canWrite(entry.accessor) || entry.entries.length > 200}
                onClick={() =>
                  void modal.confirm({
                    title: t("knowledgeNetwork.dataPermissionDeleteAuthorization"),
                    onOk: async () => {
                      await patchPropertyGrants({
                        objectTypeRef,
                        accessor: entry.accessor,
                        changes: entry.entries.map((grant) => ({
                          propertyName: grant.propertyName,
                          level: "inherit",
                        })),
                        reason: "removed-from-object-type-authorization",
                      });
                      setRefresh((current) => current + 1);
                    },
                  })
                }
              >
                {t("common.delete")}
              </AppButton>
            </Space>
          ),
        }));
  const total =
    automatic.length + (section === "base" ? manual.length : loadRemote ? (remote?.total ?? 0) : 0);
  const data = [
    ...autoPage,
    ...(section === "base"
      ? manual.slice(manualOffset, manualOffset + manualLimit)
      : loadRemote
        ? remoteRows.slice(0, manualLimit)
        : []),
  ];
  useEffect(() => {
    if (
      !loading &&
      (section === "base" || !loadRemote || remote) &&
      page > Math.max(1, Math.ceil(total / pageSize))
    )
      setPage(Math.max(1, Math.ceil(total / pageSize)));
  }, [total, page, loading, section, loadRemote, remote]);
  return (
    <>
      <Space wrap>
        <Select
          aria-label={t("knowledgeNetwork.dataPermissionGrantMethod")}
          value={mode}
          onChange={(value) => {
            setMode(value);
            setPage(1);
          }}
          options={[
            { value: "all", label: t("knowledgeNetwork.dataPermissionAllMethods") },
            { value: "manual", label: t("knowledgeNetwork.dataPermissionManual") },
            { value: "automatic", label: t("knowledgeNetwork.dataPermissionTab") },
          ]}
        />
        <Select
          allowClear
          aria-label={t("knowledgeNetwork.dataPermissionSubjectType")}
          placeholder={t("knowledgeNetwork.dataPermissionSubjectType")}
          value={subjectType}
          onChange={(value) => {
            setSubjectType(value);
            setSubjectId(undefined);
            setPage(1);
          }}
          options={[
            "user",
            "role",
            "department",
            "organization",
            "position",
            ...(section === "base" ? ["public"] : []),
          ].map((value) => ({
            value,
            label: t(`knowledgeNetwork.dataPermissionSubjects.${value}`, { defaultValue: value }),
          }))}
        />
        {subjectType && subjectType !== "user" && subjectType !== "role" && (
          <Select
            allowClear
            showSearch
            optionFilterProp="label"
            placeholder={t("knowledgeNetwork.dataPermissionSubjectId")}
            value={subjectId}
            onChange={(value) => {
              setSubjectId(value);
              setPage(1);
            }}
            options={[
              ...new Map(
                [...automaticRows, ...baseRows]
                  .filter((row) => row.subjectType === subjectType)
                  .map((row) => [row.subjectId, { value: row.subjectId, label: row.subject }]),
              ).values(),
            ]}
          />
        )}
        {subjectType === "user" && (
          <GrantableUserPicker
            resourceType="object_type"
            resourceId={objectTypeRef}
            value={subjectId}
            onChange={(value) => {
              setSubjectId(value);
              setPage(1);
            }}
          />
        )}
        {subjectType === "role" && (
          <GrantableRolePicker
            resourceType="object_type"
            resourceId={objectTypeRef}
            value={subjectId}
            onChange={(value) => {
              setSubjectId(value);
              setPage(1);
            }}
          />
        )}
      </Space>
      {loadFailed && (
        <Alert
          type="warning"
          message={t("knowledgeNetwork.dataPermissionManualLoadFailed")}
          action={
            <AppButton onClick={() => setRefresh((current) => current + 1)}>
              {t("common.retry")}
            </AppButton>
          }
        />
      )}
      <Table<PermissionListRow>
        rowKey="id"
        size="middle"
        dataSource={data}
        loading={loading}
        pagination={{ current: page, pageSize, total, onChange: setPage, showSizeChanger: false }}
        columns={[
          { title: t("knowledgeNetwork.dataPermissionSubjectId"), dataIndex: "subject" },
          { title: t("knowledgeNetwork.dataPermissionRule"), dataIndex: "rule" },
          ...(section === "row"
            ? [
                {
                  title: t("knowledgeNetwork.dataPermissionMatchingProperty"),
                  dataIndex: "matching",
                },
              ]
            : []),
          {
            title: t("knowledgeNetwork.dataPermissionGrantMethod"),
            render: (_, row) => (
              <Tag>
                {t(
                  row.mode === "manual"
                    ? "knowledgeNetwork.dataPermissionManual"
                    : "knowledgeNetwork.dataPermissionTab",
                )}
              </Tag>
            ),
          },
          {
            title: t("common.status"),
            render: (_, row) => row.status ?? t("knowledgeNetwork.dataPermissionConfigured"),
            width: 110,
          },
          { title: t("common.actions"), dataIndex: "actions", width: 160 },
        ]}
      />
    </>
  );
}
