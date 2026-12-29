/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import {
  Alert,
  App,
  Button,
  Card,
  Form,
  InputNumber,
  Modal,
  Radio,
  Space,
  Table,
  Tag,
  Typography,
} from "antd";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { formatNumber } from "@/framework/i18n/format";
import { executionRequestError } from "@/modules/knowledge-network/services/bkn-agent-execution.service";
import {
  getAssistantQuotas,
  setAssistantQuota,
  type AssistantQuotas,
  type AssistantUserQuota,
} from "@/modules/knowledge-network/services/bkn-agent-settings.service";
import { DirectoryUserPicker } from "@/modules/system-admin/components/DirectoryUserPicker";
import { useAgentAdminParams } from "@/modules/system-admin/scenes/agent-config-admin";

const Q = "systemAdmin.agentConfig.quota";
const PAGE = 20;
const MAX = 1e12;

type Kind = "follow" | "none" | "limit";
/** Whose limit is being set: everybody's, that of someone in the list, or of someone to pick. */
type Editing = { of: "all" | "new" } | { of: "user"; user: AssistantUserQuota };

/** What each user used of the assistant, and how much they may use a day. */
export function AssistantQuotaCard() {
  const { t } = useTranslation();
  const { message } = App.useApp();
  const params = useAgentAdminParams();
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [quotas, setQuotas] = useState<AssistantQuotas>();
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<Editing>();
  const [accountId, setAccountId] = useState<string>();
  const [kind, setKind] = useState<Kind>("limit");
  const [tokens, setTokens] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    getAssistantQuotas({ ...params, limit: PAGE, offset: (page - 1) * PAGE }).then(
      (next) => {
        if (!active) return;
        setQuotas(next);
        setError("");
      },
      (cause: unknown) => active && setError(executionRequestError(cause).message),
    );
    return () => {
      active = false;
    };
  }, [page, params, revision]);

  const reload = () => setRevision((current) => current + 1);
  const failed = error ? (
    <Alert
      action={<Button onClick={reload}>{t("common.retry")}</Button>}
      message={error}
      showIcon
      style={{ marginBottom: 16 }}
      type="error"
    />
  ) : null;
  if (failed && !quotas) return failed;
  if (!quotas) return <Card loading style={{ marginBottom: 16 }} title={t(`${Q}.title`)} />;

  const limitText = (limit: number) =>
    limit ? t(`${Q}.tokens`, { count: limit, tokens: formatNumber(limit) }) : t(`${Q}.none`);
  const edit = (next: Editing) => {
    const now =
      next.of === "all" ? quotas.daily_tokens : next.of === "user" ? next.user.daily_tokens : null;
    setEditing(next);
    setAccountId(next.of === "user" ? next.user.account_id : undefined);
    setKind(now === null ? (next.of === "user" ? "follow" : "limit") : now ? "limit" : "none");
    setTokens(now || null);
  };
  const save = async () => {
    setSaving(true);
    try {
      await setAssistantQuota({
        ...params,
        accountId,
        dailyTokens: kind === "follow" ? null : kind === "none" ? 0 : tokens,
      });
      setEditing(undefined);
      message.success(t(`${Q}.saved`));
      reload();
    } catch (cause) {
      message.error(executionRequestError(cause).message);
    } finally {
      setSaving(false);
    }
  };
  const everybody = editing?.of === "all";
  const kinds: Kind[] =
    editing?.of === "new" || (everybody && quotas.daily_tokens === quotas.deployed_tokens)
      ? ["limit", "none"]
      : ["follow", "limit", "none"];

  return (
    <Card
      extra={<Button onClick={() => edit({ of: "new" })}>{t(`${Q}.add`)}</Button>}
      style={{ marginBottom: 16 }}
      title={t(`${Q}.title`)}
    >
      {failed}
      <Space style={{ marginBottom: 4 }} wrap>
        <span>{t(`${Q}.everybody`)}</span>
        <strong>{limitText(quotas.daily_tokens)}</strong>
        <Button onClick={() => edit({ of: "all" })} size="small" type="link">
          {t(`${Q}.change`)}
        </Button>
      </Space>
      <Typography.Paragraph type="secondary">{t(`${Q}.hint`)}</Typography.Paragraph>
      <Table
        columns={[
          {
            title: t(`${Q}.user`),
            dataIndex: "name",
            render: (name: string, user) => name || user.account_id,
          },
          {
            title: t(`${Q}.today`),
            dataIndex: "today_tokens",
            align: "right",
            render: (used: number, user) => {
              const limit = user.daily_tokens ?? quotas.daily_tokens;
              return (
                <Space>
                  {limit && used >= limit ? <Tag color="warning">{t(`${Q}.usedUp`)}</Tag> : null}
                  {formatNumber(used)}
                </Space>
              );
            },
          },
          {
            title: t(`${Q}.month`),
            dataIndex: "month_tokens",
            align: "right",
            render: (used: number) => formatNumber(used),
          },
          {
            title: t(`${Q}.limit`),
            dataIndex: "daily_tokens",
            align: "right",
            render: (limit: number | null) =>
              limit === null ? (
                <Typography.Text type="secondary">{t(`${Q}.follow`)}</Typography.Text>
              ) : (
                limitText(limit)
              ),
          },
          {
            key: "change",
            align: "right",
            render: (_, user) => (
              <Button
                aria-label={t(`${Q}.changeOf`, { name: user.name || user.account_id })}
                onClick={() => edit({ of: "user", user })}
                size="small"
                type="link"
              >
                {t(`${Q}.change`)}
              </Button>
            ),
          },
        ]}
        dataSource={quotas.entries}
        locale={{ emptyText: t(`${Q}.empty`) }}
        pagination={{
          current: page,
          hideOnSinglePage: true,
          onChange: setPage,
          pageSize: PAGE,
          showSizeChanger: false,
          total: quotas.total,
        }}
        rowKey="account_id"
        size="small"
      />
      <Modal
        confirmLoading={saving}
        destroyOnHidden
        okButtonProps={{
          disabled: (kind === "limit" && !tokens) || (editing?.of === "new" && !accountId),
        }}
        okText={t("common.save")}
        onCancel={() => setEditing(undefined)}
        onOk={() => void save()}
        open={Boolean(editing)}
        title={
          editing?.of === "user"
            ? t(`${Q}.changeOf`, { name: editing.user.name || editing.user.account_id })
            : t(everybody ? `${Q}.everybodyTitle` : `${Q}.add`)
        }
      >
        <Form layout="vertical">
          {editing?.of === "new" ? (
            <Form.Item label={t(`${Q}.user`)}>
              <DirectoryUserPicker
                ariaLabel={t(`${Q}.user`)}
                onChange={setAccountId}
                value={accountId}
              />
            </Form.Item>
          ) : null}
          <Form.Item>
            <Radio.Group
              onChange={(event) => setKind(event.target.value as Kind)}
              options={kinds.map((value) => ({
                value,
                label:
                  value === "follow"
                    ? t(everybody ? `${Q}.deployed` : `${Q}.follow`, {
                        limit: limitText(quotas.deployed_tokens),
                      })
                    : t(`${Q}.${value === "none" ? "none" : "atMost"}`),
              }))}
              value={kind}
            />
          </Form.Item>
          {kind === "limit" ? (
            <InputNumber
              aria-label={t(`${Q}.limit`)}
              formatter={(value) => (value ? formatNumber(Number(value)) : "")}
              max={MAX}
              min={1}
              onChange={(value) => setTokens(value)}
              parser={(value) => Number(value?.replace(/\D/g, "") || 0)}
              precision={0}
              step={100_000}
              style={{ width: "100%" }}
              suffix={t(`${Q}.unit`)}
              value={tokens}
            />
          ) : null}
        </Form>
      </Modal>
    </Card>
  );
}
