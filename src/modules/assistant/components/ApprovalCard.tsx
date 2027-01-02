/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Checkbox, Input } from "antd";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import { isPlatformPath } from "@/modules/assistant/lib/platform-path";
import { toolValue } from "@/modules/assistant/lib/tool-value";
import { fullTime } from "@/modules/assistant/lib/when";
import type {
  Approval,
  ApprovalItem,
  AssistantResult,
  Decision,
} from "@/modules/assistant/types/assistant";
import {
  Action,
  Card,
  Field,
  Fold,
  Lines,
  Note,
  Receipt,
  ReviewList,
  type StepState,
  Tabs,
} from "@/shared/assistant/kit";

import {
  approvalOf,
  asText,
  firstText,
  isComplete,
  needsRecipients,
  RECIPIENTS,
  recipientsOf,
  typedFields,
  type Edits,
} from "./approval-values";
import styles from "./panel.module.css";
import { RecipientPicker } from "./RecipientPicker";
import { TimeField } from "./TimeField";
import { UndoButton } from "./UndoButton";
import { Values } from "./Values";

/** What the picker or the server's own words say already, and what only the platform reads. */
const SAID = new Set(["recipient_hint", "to", RECIPIENTS, "idempotency_key", "response_format"]);
/** What these do is all in the server's words; their parameters are only there to check. */
const TOLD = new Set([
  "start_task",
  "create_schedule",
  "manage_schedules",
  "change_network",
  "add_properties",
  "set_relation",
  "call_api",
  "stop_task",
]);
/** More lines of impact than this are folded. */
const LINES = 12;

/** Plain text and numbers can be read on a card; ids, objects and the rest are for checking. */
function readable([field, value]: [string, unknown]) {
  const plain = (one: unknown) => typeof one === "string" || typeof one === "number";
  return !/(^|_)ids?$/.test(field) && (Array.isArray(value) ? value.every(plain) : plain(value));
}

const OUTCOMES: Record<ApprovalItem["state"], StepState> = {
  waiting: "waiting",
  running: "running",
  done: "done",
  failed: "failed",
  unknown: "asks",
};

/** The lines of the server, those of the form "name: value" set out as such. */
function impactOf(lines: string[]) {
  const named: [string, string][] = [];
  const plain: string[] = [];
  for (const line of lines) {
    const parts = /^(?!https?:)([^：:\d]{1,24})[：:]\s*(\S[\s\S]*)$/.exec(line);
    if (parts) named.push([parts[1], parts[2]]);
    else if (line) plain.push(line);
  }
  return { named, plain };
}

/** What one step would do, and the fields the user may change first. */
function Step({
  edits,
  editing,
  item,
  onEdit,
}: {
  edits: Edits;
  editing: boolean;
  item: ApprovalItem;
  onEdit?: (field: string, value: unknown) => void;
}) {
  const { t } = useTranslation();
  const [all, setAll] = useState(false);
  const { named, plain } = impactOf(all ? item.impact : item.impact.slice(0, LINES));
  const label = (field: string) =>
    t(`globalAssistant.approval.fields.${field}`, { defaultValue: field });
  const typed = editing ? typedFields(item) : [];
  const values = TOLD.has(item.tool)
    ? []
    : Object.entries(item.args).filter(
        (arg) =>
          !SAID.has(arg[0]) &&
          !typed.includes(arg[0]) &&
          readable(arg) &&
          // Said as the target already, as what is to be remembered is.
          !["", item.target].includes(asText(arg[1])),
      );

  return (
    <>
      <Lines
        items={[
          [t("globalAssistant.approval.target"), item.target],
          ...named,
          ...values.map(([field, value]): [string, ReactNode] => [label(field), asText(value)]),
        ]}
      />
      {plain.map((line, index) => (
        <Note key={index}>{line}</Note>
      ))}
      {item.whole.map(([name, said]) => (
        <section className={styles.said} key={name}>
          <h5>{name}</h5>
          <Values name={name} text={said} />
        </section>
      ))}
      {!all && item.impact.length > LINES ? (
        <button className={styles.link} onClick={() => setAll(true)} type="button">
          {t("globalAssistant.approval.showAll", { count: item.impact.length })}
        </button>
      ) : null}
      {typed.map((field) => {
        const value = (edits[field] as string | undefined) ?? firstText(item, field);
        return (
          <Field key={field} label={label(field)}>
            {field === "cron" || field === "run_at" ? (
              <TimeField field={field} onChange={(next) => onEdit?.(field, next)} value={value} />
            ) : (
              <Input.TextArea
                autoSize={{ minRows: 1, maxRows: 8 }}
                onChange={(event) => onEdit?.(field, event.target.value)}
                value={value}
              />
            )}
          </Field>
        );
      })}
      {onEdit && needsRecipients(item) ? (
        <RecipientPicker
          hint={item.args.recipient_hint as string | undefined}
          onChange={(ids) => onEdit(RECIPIENTS, ids)}
          value={recipientsOf(item, edits)}
        />
      ) : null}
      {item.agent_reason ? (
        <Note>{t("globalAssistant.approval.byAgent", { reason: item.agent_reason })}</Note>
      ) : null}
    </>
  );
}

/** What became of a step once the card was decided, with its way back. */
function Outcome({ item, result }: { item: ApprovalItem; result?: AssistantResult }) {
  const { t } = useTranslation();
  const undo = result?.undo?.find((call) => call.tool_call_id === item.item_id);
  if (item.decision?.type === "reject") {
    return (
      <Receipt state="stopped" title={item.title}>
        {t("globalAssistant.approval.outcome.rejected")}
      </Receipt>
    );
  }
  return (
    <Receipt
      action={undo ? <UndoButton call={undo} /> : null}
      state={OUTCOMES[item.state]}
      title={item.title}
    >
      {item.state === "unknown"
        ? t("globalAssistant.approval.outcome.unknown")
        : (item.state === "failed" && item.result) || item.target}
      {isPlatformPath(item.record_link) ? (
        <Link to={item.record_link}> {t("globalAssistant.look")}</Link>
      ) : null}
      {item.state === "done" && item.result ? (
        <Fold label={t("globalAssistant.approval.result")}>
          <Values text={toolValue(item.result)} />
        </Fold>
      ) : null}
    </Receipt>
  );
}

/** What became of each step the user decided on. */
export function Outcomes({ items, result }: { items: ApprovalItem[]; result?: AssistantResult }) {
  return items.map((item) => <Outcome item={item} key={item.item_id} result={result} />);
}

function Reason({
  onChange,
  onEnter,
  value = "",
}: {
  onChange: (value: string) => void;
  onEnter?: () => void;
  value?: string;
}) {
  const { t } = useTranslation();
  return (
    <Input
      aria-label={t("globalAssistant.approval.reason")}
      autoFocus={Boolean(onEnter)}
      className={styles.reason}
      maxLength={500}
      onChange={(event) => onChange(event.target.value)}
      onPressEnter={(event) => {
        if (!event.nativeEvent.isComposing) onEnter?.();
      }}
      placeholder={t("globalAssistant.approval.reason")}
      value={value}
    />
  );
}

/** The reason that holds for every step without one of its own. */
const EVERY = "";

/** Whether the card can still be answered, on time to the second. */
function usePending({ status, expires_at }: Approval) {
  const [, setRound] = useState(0);
  const left = expires_at - Date.now();
  useEffect(() => {
    if (status !== "pending" || left <= 0) return undefined;
    // A timer holds no more than 24 days.
    const timer = window.setTimeout(
      () => setRound((round) => round + 1),
      Math.min(left, 2 ** 31 - 1),
    );
    return () => window.clearTimeout(timer);
  });
  return status === "pending" && left > 0;
}

/** A step the assistant asks about, or several at once, in the conversation and elsewhere alike. */
export function ApprovalCard({
  approval,
  busy,
  onDecide,
  result,
}: {
  approval: Approval;
  busy?: boolean;
  onDecide: (decisions: Record<string, Decision>, sameActionNoAsk: boolean) => void;
  /** Of the answer the card belongs to: what can be taken back. */
  result?: AssistantResult;
}) {
  const { t } = useTranslation();
  const { items } = approval;
  const [chosen, setChosen] = useState(() => items.map((item) => item.item_id));
  const [edits, setEdits] = useState<Record<string, Edits>>({});
  const [editing, setEditing] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [noAsk, setNoAsk] = useState(false);
  const [at, setAt] = useState(0);
  const [seen, setSeen] = useState([0]);
  const pending = usePending(approval);
  const buttons = useRef<HTMLSpanElement>(null);
  // The fields that open push the buttons down, below what is on screen.
  useEffect(() => {
    if (editing || declining) buttons.current?.scrollIntoView?.({ block: "nearest" });
  }, [editing, declining]);

  if (approval.status === "decided") {
    return <Outcomes items={items} result={result} />;
  }

  const single = items.length === 1;
  const shown = items[at];
  // Tabs that all say "Call a tool" are told apart by what they are for.
  const alike = new Set(items.map((item) => item.title)).size < items.length;
  const taken = items.filter((item) => chosen.includes(item.item_id));
  const missing = (item: ApprovalItem) =>
    taken.includes(item) && !isComplete(item, edits[item.item_id]);
  const show = (index: number) => {
    setAt(index);
    setSeen((all) => (all.includes(index) ? all : [...all, index]));
  };
  // Nothing is done before every step was in view and has what it needs.
  const next = [...items.keys()]
    .map((step) => (at + step) % items.length)
    .find((index) => index !== at && (!seen.includes(index) || missing(items[index])));
  const decline = (item: ApprovalItem): Decision => {
    const message = (reasons[item.item_id] || reasons[EVERY])?.trim();
    return message ? { type: "reject", message } : { type: "reject" };
  };
  const reasonFor = (key: string, onEnter?: () => void) => (
    <Reason
      onChange={(reason) => setReasons((all) => ({ ...all, [key]: reason }))}
      onEnter={onEnter}
      value={reasons[key]}
    />
  );
  const decide = (approved: ApprovalItem[]) =>
    onDecide(
      Object.fromEntries(
        items.map((item) => [
          item.item_id,
          approved.includes(item) ? approvalOf(item, edits[item.item_id]) : decline(item),
        ]),
      ),
      noAsk,
    );
  const body = (item: ApprovalItem) => (
    <Step
      edits={edits[item.item_id] ?? {}}
      editing={editing && pending}
      item={item}
      onEdit={
        pending
          ? (field, value) =>
              setEdits((all) => ({
                ...all,
                [item.item_id]: { ...all[item.item_id], [field]: value },
              }))
          : undefined
      }
    />
  );

  return (
    <Card
      actions={
        <>
          {next === undefined ? (
            <Action
              disabled={!taken.length || taken.some(missing)}
              loading={busy}
              onClick={({ detail }) => {
                // The second half of a double click was meant for the button that was here before.
                if (single || detail < 2) decide(taken);
              }}
              primary
            >
              {single
                ? t("globalAssistant.approval.approve")
                : t("globalAssistant.approval.approveSome", { count: taken.length })}
            </Action>
          ) : (
            <Action disabled={busy} onClick={() => show(next)} primary>
              {t("globalAssistant.next")}
            </Action>
          )}
          {/* The first press asks why, which may stay empty. */}
          <Action disabled={busy} onClick={() => (declining ? decide([]) : setDeclining(true))}>
            {t(
              `globalAssistant.approval.${declining ? "rejectNow" : single ? "reject" : "rejectAll"}`,
            )}
          </Action>
          {!editing && typedFields(shown).length ? (
            <Action onClick={() => setEditing(true)}>{t("globalAssistant.approval.edit")}</Action>
          ) : null}
          <span className={styles.buttonsEnd} ref={buttons} />
        </>
      }
      closed={!pending}
      more={{
        label: t("globalAssistant.approval.parameters"),
        content: <Values text={asText(shown.args)} />,
      }}
      title={
        single
          ? t("globalAssistant.approval.ask", { title: items[0].title })
          : t("globalAssistant.approval.askSome", { count: items.length })
      }
    >
      {single ? (
        body(shown)
      ) : (
        <Tabs
          items={items.map((item, index) => ({
            key: String(index),
            title: (alike && item.target) || item.title,
            mark: !taken.includes(item)
              ? "off"
              : seen.includes(index) && !missing(item)
                ? "done"
                : undefined,
          }))}
          onChange={(key) => show(Number(key))}
          value={String(at)}
        >
          <ReviewList
            chosen={chosen}
            items={[
              {
                key: shown.item_id,
                title: shown.title,
                detail: (
                  <>
                    {body(shown)}
                    {pending && !declining && !taken.includes(shown)
                      ? reasonFor(shown.item_id)
                      : null}
                  </>
                ),
                disabled: !pending,
              },
            ]}
            onChange={setChosen}
            whole
          />
        </Tabs>
      )}
      {pending && approval.same_action_allowed ? (
        <Checkbox checked={noAsk} onChange={(event) => setNoAsk(event.target.checked)}>
          {t("globalAssistant.approval.sameActionNoAsk")}{" "}
          {approval.same_action_used
            ? t("globalAssistant.approval.sameActionUsed", { used: approval.same_action_used })
            : null}
        </Checkbox>
      ) : null}
      {pending && declining ? reasonFor(EVERY, () => decide([])) : null}
      <Note>
        {pending
          ? t("globalAssistant.approval.validUntil", { time: fullTime(approval.expires_at) })
          : t(
              `globalAssistant.approval.${approval.status === "superseded" ? "superseded" : "expired"}`,
            )}
      </Note>
    </Card>
  );
}
