/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

// Copyright openbkn.ai
// Licensed under the OpenBKN License. See LICENSE for the full text.

import { ApartmentOutlined, TeamOutlined, UserOutlined } from "@ant-design/icons";
import {
  Alert,
  Drawer,
  Empty,
  Pagination,
  Select,
  Space,
  Spin,
  Table,
  Tag,
  Typography,
} from "antd";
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
import type {
  BaseGrantSource,
  BasePermissionEffect,
  Selector,
  TemplateBinding,
} from "../../../services/data-permission.service";
import type { PropertyGrantSnapshot } from "../../../types/property-authorization";
import type { RowFilterSnapshot, RowFilterSubject } from "../../../types/row-filter-authorization";

import { grantSubjectTypes } from "./data-permission-config";
import styles from "./DataPermissionPanel.module.css";

function subjectKey(row: PermissionListRow) {
  const directory = row.departmentDirectory;
  return directory
    ? JSON.stringify([
        directory.source,
        directory.provider_id,
        directory.system_key,
        directory.organization,
        row.subjectId,
        row.includeDescendants,
      ])
    : row.subjectId;
}

export type GrantRecipient =
  RowFilterSubject | { type: "department"; id: string; descendants: boolean };

type DataRule = {
  label: string;
  denied?: boolean;
  result: string;
  source: string;
  actor?: string;
  createdAt?: string;
  grantId?: string;
};

export type PermissionListRow = {
  id: string;
  subjectType: Selector["type"] | "public";
  subjectId: string;
  departmentDirectory?: TemplateBinding["namespace"];
  includeDescendants?: boolean;
  subject: ReactNode;
  subjectDetail?: string;
  subjectLimit?: ReactNode;
  rule?: ReactNode;
  baseRules?: {
    operation: string;
    effect: BasePermissionEffect;
    inherited?: boolean;
    source?: BaseGrantSource;
  }[];
  dataRules?: DataRule[];
  actions: ReactNode | ((edit: (subject: GrantRecipient) => void) => ReactNode);
};

export function GrantSourceDrawer({
  open,
  onClose,
  subject,
  summary,
  children,
}: {
  open: boolean;
  onClose: () => void;
  subject: ReactNode;
  summary?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <Drawer
      open={open}
      onClose={onClose}
      destroyOnHidden
      width="min(960px, 100vw)"
      rootClassName={styles.authorizationDrawer}
      title={
        <>
          {subject} / {t("systemAdmin.objectGrants.grantSource")}
        </>
      }
    >
      {summary && <div className={styles.ruleSummary}>{summary}</div>}
      {children}
    </Drawer>
  );
}

export function Grantor({ name, createdAt }: { name?: string | null; createdAt?: string }) {
  const { t } = useTranslation();
  return (
    <div className={styles.grantSubject}>
      <span>{name || t("knowledgeNetwork.dataPermissionGrantorNameUnavailable")}</span>
      {createdAt && <small>{new Date(createdAt).toLocaleString()}</small>}
    </div>
  );
}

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
  users,
  operationLabel,
  toolbarActions,
  toolbarExtra,
  compact,
}: {
  section: "base" | "row" | "column";
  objectTypeRef: string;
  automaticRows: PermissionListRow[];
  baseRows: PermissionListRow[];
  manualRevision: number;
  onEditManual: (subject: GrantRecipient) => void;
  canWriteUser: boolean;
  canWriteRole: boolean;
  propertyName: (name: string) => string;
  users?: { id: string; name?: string }[];
  operationLabel?: (operation: string) => string;
  toolbarActions?: ReactNode;
  toolbarExtra?: ReactNode;
  compact?: {
    kind: GrantRecipient["type"];
    selected?: GrantRecipient;
    disabled: boolean;
  };
}) {
  const { t } = useTranslation();
  const { modal, runtimeConfig } = useAppServices();
  const actorName = (id?: string) =>
    id && id === runtimeConfig.currentUser.id
      ? runtimeConfig.currentUser.name
      : users?.find((user) => user.id === id)?.name;
  const [details, setDetails] = useState<PermissionListRow>();
  useEffect(() => {
    setDetails(undefined);
  }, [objectTypeRef, section, manualRevision]);
  const [filterType, setSubjectType] = useState<string>();
  const subjectType = compact?.kind ?? filterType;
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
    (!subjectId || subjectKey(row) === subjectId);
  const automatic = automaticRows.filter(matches);
  const manual = baseRows.filter(matches);
  const offset = (page - 1) * pageSize;
  const autoPage = automatic.slice(offset, offset + pageSize);
  const manualOffset = Math.max(0, offset - automatic.length);
  const manualLimit = pageSize - autoPage.length;
  const loadRemote =
    section !== "base" && (!subjectType || subjectType === "user" || subjectType === "role");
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
  const edit = (subject: GrantRecipient) => onEditManual(subject);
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
          subject: <PermissionRecipientLabel subject={entry.subject} showType={false} />,
          subjectDetail: entry.subject.type === "user" ? entry.subject.id : undefined,
          dataRules: (entry.policy?.conditions ?? []).map((condition) => ({
            label:
              entry.availableFields.find((field) => field.name === condition.propertyName)
                ?.displayName || propertyName(condition.propertyName),
            result: `${t(`knowledgeNetwork.rowFilterConditionOperator.${condition.operator}`)} ${condition.values.join("、")}`,
            source: t("knowledgeNetwork.dataPermissionFixedConditions"),
            grantId: entry.grantId,
            actor: entry.grantedBy,
            createdAt: entry.grantedAt,
          })),
          rule:
            (entry.policy?.conditions.length ?? 0) > 1
              ? t(
                  entry.policy?.relation === "and"
                    ? "knowledgeNetwork.rowFilterConditionGroupAnd"
                    : "knowledgeNetwork.rowFilterConditionGroupOr",
                )
              : undefined,
          actions: (
            <Space>
              <AppButton
                type="link"
                disabled={!canWrite(entry.subject)}
                onClick={() => edit(entry.subject)}
              >
                {t("common.edit")}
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
          subject: <PermissionRecipientLabel subject={entry.accessor} showType={false} />,
          subjectDetail: entry.accessor.type === "user" ? entry.accessor.id : undefined,
          dataRules: entry.entries.map((grant) => ({
            label: grant.displayName || propertyName(grant.propertyName),
            result:
              t(`knowledgeNetwork.dataPermissionLevels.${grant.level}`) +
              (grant.expiresAt && Date.parse(grant.expiresAt) <= Date.now()
                ? ` · ${t("knowledgeNetwork.dataPermissionExpired")}`
                : ""),
            source: t("knowledgeNetwork.dataPermissionFixedProperties"),
            denied: grant.level === "none",
            actor: grant.createdBy,
            grantId: grant.grantId,
            createdAt: grant.createdAt,
          })),
          actions: (
            <Space>
              <AppButton
                type="link"
                disabled={!canWrite(entry.accessor)}
                onClick={() => edit(entry.accessor)}
              >
                {t("common.edit")}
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
  if (compact) {
    const subjects = new Map<string, PermissionListRow>();
    for (const row of data) {
      if (row.subjectType === "department" && row.departmentDirectory?.source === "sso") continue;
      subjects.set(`${row.subjectId}:${!!row.includeDescendants}`, row);
    }
    return (
      <div className={styles.compactList}>
        {loadFailed ? (
          <Alert
            type="warning"
            message={t("knowledgeNetwork.dataPermissionManualLoadFailed")}
            action={
              <AppButton onClick={() => setRefresh((current) => current + 1)}>
                {t("common.retry")}
              </AppButton>
            }
          />
        ) : loading ? (
          <Spin />
        ) : !subjects.size ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={t("knowledgeNetwork.dataPermissionNoConfiguredSubjects")}
          />
        ) : (
          <div role="listbox" aria-label={t("knowledgeNetwork.dataPermissionGrantedSubjects")}>
            {[...subjects.values()].map((row) => {
              const type = compact.kind;
              const subject: GrantRecipient =
                type === "department"
                  ? { type, id: row.subjectId, descendants: !!row.includeDescendants }
                  : { type, id: row.subjectId };
              const selected =
                compact.selected?.type === type &&
                compact.selected.id === row.subjectId &&
                (compact.selected.type !== "department" ||
                  compact.selected.descendants === !!row.includeDescendants);
              return (
                <button
                  key={row.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  disabled={compact.disabled}
                  onClick={() => onEditManual(subject)}
                >
                  {type === "department" ? (
                    <ApartmentOutlined aria-hidden />
                  ) : type === "user" ? (
                    <UserOutlined aria-hidden />
                  ) : (
                    <TeamOutlined aria-hidden />
                  )}
                  <span>{row.subject}</span>
                  {type === "department" && (
                    <small>
                      {t(
                        row.includeDescendants
                          ? "knowledgeNetwork.dataPermissionDescendants"
                          : "knowledgeNetwork.dataPermissionDirectMembers",
                      )}
                    </small>
                  )}
                </button>
              );
            })}
          </div>
        )}
        {total > pageSize && (
          <Pagination
            size="small"
            simple
            current={page}
            pageSize={pageSize}
            total={total}
            onChange={setPage}
          />
        )}
      </div>
    );
  }
  return (
    <>
      <div className={styles.grantToolbar}>
        <Space wrap>
          {toolbarActions}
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
              ...grantSubjectTypes,
              ...["organization", "position", "public"].filter(
                (type) =>
                  automaticRows.some((row) => row.subjectType === type) ||
                  baseRows.some((row) => row.subjectType === type),
              ),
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
                    .map((row) => [
                      subjectKey(row),
                      {
                        value: subjectKey(row),
                        label: (
                          <span>
                            {row.subject}
                            {row.subjectDetail && ` · ${row.subjectDetail}`}
                          </span>
                        ),
                      },
                    ]),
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
        {toolbarExtra}
      </div>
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
          {
            title: t("knowledgeNetwork.dataPermissionSubjectId"),
            dataIndex: "subject",
            width: "32%",
            render: (_, row) => (
              <div className={styles.grantSubject}>
                <div className={styles.grantSubjectHeading}>
                  {row.subjectType !== "public" && (
                    <span className={styles.grantSubjectType}>
                      {t(`knowledgeNetwork.dataPermissionSubjects.${row.subjectType}`)}
                    </span>
                  )}
                  <span className={styles.grantSubjectName}>{row.subject}</span>
                </div>
                {(row.subjectDetail || row.subjectLimit) && (
                  <div className={styles.grantSubjectMeta}>
                    {row.subjectDetail && <span>{row.subjectDetail}</span>}
                    {row.subjectLimit}
                  </div>
                )}
              </div>
            ),
          },
          {
            title: t("knowledgeNetwork.dataPermissionRule"),
            dataIndex: "rule",
            render: (_, row) => (
              <Space wrap>
                {row.baseRules?.map(({ operation, effect, inherited }) => (
                  <Tag key={`${operation}:${effect}`} color={effect === "deny" ? "red" : undefined}>
                    {operationLabel?.(operation) ?? operation} ·{" "}
                    {t(`systemAdmin.objectGrants.effect.${effect}`)}
                    {inherited ? ` · ${t("knowledgeNetwork.dataPermissionInherited")}` : ""}
                  </Tag>
                ))}
                {row.dataRules?.slice(0, 5).map((rule, index) => (
                  <Tag key={index} color={rule.denied ? "red" : undefined}>
                    {rule.label} · {rule.result}
                  </Tag>
                ))}
                {row.dataRules && row.dataRules.length > 5 && (
                  <Typography.Text type="secondary">+{row.dataRules.length - 5}</Typography.Text>
                )}
                {row.rule}
              </Space>
            ),
          },
          {
            title: t("common.actions"),
            render: (_, row) => (
              <Space>
                {section !== "base" && (
                  <AppButton type="link" onClick={() => setDetails(row)}>
                    {t("common.viewDetails")}
                  </AppButton>
                )}
                {typeof row.actions === "function" ? row.actions(onEditManual) : row.actions}
              </Space>
            ),
            width: 300,
          },
        ]}
      />
      {section !== "base" && (
        <GrantSourceDrawer
          open={!!details}
          onClose={() => setDetails(undefined)}
          subject={details?.subject}
          summary={
            details && (
              <>
                <span>
                  {t(`knowledgeNetwork.dataPermissionSubjects.${details.subjectType}`)} ·{" "}
                  {details.subjectDetail || details.subjectId}
                </span>
                {details.subjectLimit}
                {details.rule}
              </>
            )
          }
        >
          {details && (
            <Table<DataRule & { key: string }>
              dataSource={details.dataRules?.map((rule, index) => ({
                ...rule,
                key: String(index),
              }))}
              size="small"
              pagination={false}
              className={styles.table}
              tableLayout="fixed"
              columns={[
                {
                  title: t(
                    section === "row"
                      ? "knowledgeNetwork.dataPermissionMatchingProperty"
                      : "knowledgeNetwork.dataPermissionProperty",
                  ),
                  dataIndex: "label",
                  width: "18%",
                },
                {
                  title: t("systemAdmin.objectGrants.sourceDecision"),
                  dataIndex: "result",
                  width: "22%",
                },
                {
                  title: t("systemAdmin.objectGrants.grantSource"),
                  dataIndex: "source",
                  width: "14%",
                },
                {
                  title: t("systemAdmin.objectGrants.actualGrantor"),
                  width: "21%",
                  render: (_, rule) => {
                    const name = actorName(rule.actor);
                    return (
                      <Grantor
                        name={name !== rule.actor ? name : undefined}
                        createdAt={rule.createdAt}
                      />
                    );
                  },
                },
                {
                  title: t("systemAdmin.objectGrants.grantId"),
                  dataIndex: "grantId",
                  width: "25%",
                  render: (id?: string) => (id ? <code title={id}>{id}</code> : "—"),
                },
              ]}
            />
          )}
        </GrantSourceDrawer>
      )}
    </>
  );
}
