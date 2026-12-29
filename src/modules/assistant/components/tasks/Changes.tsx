/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Input, Popconfirm, Table } from "antd";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import { isPlatformPath } from "@/modules/assistant/lib/platform-path";
import { useLoaded } from "@/modules/assistant/lib/use-loaded";
import {
  actOnTask,
  getTaskResult,
  revertTaskItem,
} from "@/modules/assistant/services/assistant.service";
import type { OptimizationItem, Task } from "@/modules/assistant/types/assistant";
import { Action, Card, Note } from "@/shared/assistant/kit";

import styles from "../panel.module.css";
import { ReadError } from "../ReadError";

function ChangeCard({
  item,
  onRevert,
}: {
  item: OptimizationItem;
  onRevert?: (reason: string) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const drop = (
    <Action
      danger={asking}
      onClick={() =>
        asking ? void onRevert?.(reason.trim()).then(() => setAsking(false)) : setAsking(true)
      }
      small
    >
      {t("globalAssistant.tasks.actions.revert")}
    </Action>
  );

  return (
    <Card
      actions={onRevert ? drop : null}
      closed={item.reverted}
      more={
        item.diff
          ? {
              label: t("globalAssistant.tasks.diff"),
              content: <pre className={styles.raw}>{item.diff}</pre>,
            }
          : undefined
      }
      title={item.title}
    >
      {item.reverted ? <Note>{t("globalAssistant.tasks.reverted")}</Note> : null}
      {item.explanation ? (
        <>
          <p className={styles.written}>{item.explanation}</p>
          <Note>{t("globalAssistant.tasks.byAgent")}</Note>
        </>
      ) : null}
      {item.evidence?.map(({ label, link }, index) => (
        <Note key={index}>
          {isPlatformPath(link) ? <Link to={link}>{label ?? link}</Link> : (label ?? link)}
        </Note>
      ))}
      {asking ? (
        <Input
          aria-label={t("globalAssistant.tasks.reason")}
          autoFocus
          maxLength={500}
          onChange={(event) => setReason(event.target.value)}
          placeholder={t("globalAssistant.tasks.reason")}
          value={reason}
        />
      ) : null}
    </Card>
  );
}

/** The changes of an optimization run, to keep or take back one by one or all together. */
export function Changes({ onChanged, task }: { onChanged: () => Promise<void>; task: Task }) {
  const { t } = useTranslation();
  const { data, error, reload } = useLoaded(
    () => getTaskResult(task.task_id),
    `${task.task_id}:${task.updated_at}`,
  );
  if (!data) return error ? <ReadError error={error} onRetry={reload} /> : null;
  const done = async () => {
    await reload();
    await onChanged();
  };

  return (
    <>
      {data.note ? <p className={styles.written}>{data.note}</p> : null}
      {data.validation?.length ? (
        <Table
          columns={[
            { title: t("globalAssistant.tasks.metric"), dataIndex: "metric" },
            { title: t("globalAssistant.tasks.before"), dataIndex: "before" },
            { title: t("globalAssistant.tasks.after"), dataIndex: "after" },
          ]}
          dataSource={data.validation}
          pagination={false}
          rowClassName={({ before, after }) =>
            typeof before === "number" && typeof after === "number" && after < before
              ? styles.worse
              : ""
          }
          rowKey="metric"
          size="small"
        />
      ) : null}
      {data.items?.map((item) => (
        <ChangeCard
          item={item}
          key={item.item_id}
          onRevert={
            task.actions.includes("revert") && item.undoable !== false
              ? (reason) => revertTaskItem(task.task_id, item.item_id, reason).then(done)
              : undefined
          }
        />
      ))}
      <div className={styles.actions}>
        {isPlatformPath(data.link) ? (
          <Link to={data.link}>{t("globalAssistant.tasks.actions.open")}</Link>
        ) : null}
        {task.actions.includes("abandon") ? (
          <Popconfirm
            onConfirm={() => void actOnTask(task.task_id, "abandon").then(done)}
            title={t("globalAssistant.tasks.abandonConfirm")}
          >
            <span>
              <Action danger small>
                {t("globalAssistant.tasks.actions.abandon")}
              </Action>
            </span>
          </Popconfirm>
        ) : null}
      </div>
    </>
  );
}
