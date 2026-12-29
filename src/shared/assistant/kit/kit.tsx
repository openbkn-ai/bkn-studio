/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import {
  useState,
  useEffect,
  useId,
  useRef,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";

import { Icon, type IconName } from "./icons";
import styles from "./kit.module.css";

// The pieces an answer in the assistant is made of, whether the panel or a page's own assistant
// puts them there. They carry no text of their own.

export function Action({
  children,
  danger,
  disabled,
  icon,
  loading,
  onClick,
  primary,
  small,
}: {
  children: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  icon?: IconName;
  loading?: boolean;
  onClick?: (event: MouseEvent) => void;
  /** At most one in a card; the others are quiet. */
  primary?: boolean;
  small?: boolean;
}) {
  return (
    <button
      className={[
        styles.action,
        primary && styles.primary,
        danger && styles.danger,
        small && styles.small,
      ]
        .filter(Boolean)
        .join(" ")}
      disabled={disabled || loading}
      onClick={onClick}
      type="button"
    >
      {loading ? <i className={styles.spin} /> : icon ? <Icon name={icon} size={14} /> : null}
      {children}
    </button>
  );
}

/** Details behind a quiet link. */
export function Fold({ children, label }: { children: ReactNode; label: ReactNode }) {
  return (
    <details className={styles.fold}>
      <summary>
        {label}
        <Icon name="right" size={13} />
      </summary>
      {children}
    </details>
  );
}

/** Something to decide or to fill in: what it is, what it says, and the buttons below. */
export function Card({
  actions,
  children,
  closed,
  more,
  title,
}: {
  actions?: ReactNode;
  children?: ReactNode;
  /** Decided already or out of date: drawn back, without its buttons. */
  closed?: boolean;
  /** Details for those who want them, behind a quiet link. */
  more?: { label: string; content: ReactNode };
  title: ReactNode;
}) {
  return (
    <section className={closed ? `${styles.card} ${styles.closed}` : styles.card}>
      <h4>{title}</h4>
      {children}
      {closed || !actions ? null : <div className={styles.actions}>{actions}</div>}
      {more ? (
        <div className={styles.more}>
          <Fold label={more.label}>{more.content}</Fold>
        </div>
      ) : null}
    </section>
  );
}

export type Tab = {
  key: string;
  title: string;
  /** Seen to: its number becomes a tick, or a cross when it was left out. */
  mark?: "done" | "off";
};

/** Several steps or questions, one of them in view. */
export function Tabs({
  children,
  items,
  onChange,
  value,
}: {
  /** What belongs to the one in view. */
  children: ReactNode;
  items: Tab[];
  onChange: (key: string) => void;
  value: string;
}) {
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const at = items.findIndex(({ key }) => key === value);
  useEffect(() => {
    // Only the row of tabs moves, not the conversation around it.
    const row = list.current;
    const tab = row?.children[at] as HTMLElement | undefined;
    if (row && tab) {
      row.scrollLeft = tab.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2;
    }
  }, [at]);
  const move = (event: KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!by) return;
    event.preventDefault();
    const next = (at + by + items.length) % items.length;
    onChange(items[next].key);
    (list.current?.children[next] as HTMLElement | undefined)?.focus();
  };
  return (
    <div className={styles.tabs}>
      <div onKeyDown={move} ref={list} role="tablist">
        {items.map(({ key, mark, title }, index) => (
          <button
            aria-controls={`${id}panel`}
            aria-selected={key === value}
            data-mark={mark}
            id={`${id}${key}`}
            key={key}
            onClick={() => onChange(key)}
            role="tab"
            tabIndex={key === value ? 0 : -1}
            title={title}
            type="button"
          >
            <i>
              {mark ? <Icon name={mark === "done" ? "check" : "close"} size={11} /> : index + 1}
            </i>
            <span>{title}</span>
          </button>
        ))}
      </div>
      <div aria-labelledby={`${id}${value}`} id={`${id}panel`} key={value} role="tabpanel">
        {children}
      </div>
    </div>
  );
}

/** What a card says, as name and value. Empty values are left out. */
export function Lines({ items }: { items: Array<[label: ReactNode, value: ReactNode]> }) {
  return (
    <dl className={styles.lines}>
      {items
        .filter(([, value]) => value !== undefined && value !== null && value !== "")
        .map(([label, value], index) => (
          <div key={index}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
    </dl>
  );
}

export type StepState =
  "waiting" | "running" | "done" | "failed" | "stopped" | "scheduled" | "asks";

const STATE_ICONS: Record<Exclude<StepState, "running" | "waiting" | "asks">, IconName> = {
  done: "check",
  failed: "warning",
  scheduled: "clock",
  stopped: "close",
};

export function StateIcon({ state }: { state: StepState }) {
  if (state === "running") return <i className={styles.spin} />;
  if (state === "waiting") return <i className={styles.pending} />;
  if (state === "asks") return <i className={styles.asks} />;
  return (
    <span className={`${styles.state} ${styles[state]}`}>
      <Icon name={STATE_ICONS[state]} />
    </span>
  );
}

/** One line on what was done or is under way, with a way back when there is one. */
export function Receipt({
  action,
  children,
  progress,
  state = "done",
  title,
}: {
  action?: ReactNode;
  children?: ReactNode;
  /** From 0 to 1, for work under way. */
  progress?: number;
  state?: StepState;
  title: ReactNode;
}) {
  return (
    <div className={styles.receipt}>
      <StateIcon state={state} />
      <b>{title}</b>
      {action ? <span className={styles.aside}>{action}</span> : null}
      {children ? <div className={styles.detail}>{children}</div> : null}
      {progress === undefined ? null : (
        <div className={styles.progress}>
          <i style={{ width: `${Math.round(Math.min(1, Math.max(0, progress)) * 100)}%` }} />
        </div>
      )}
    </div>
  );
}

export type BoardRow = {
  key: string;
  state: StepState;
  name: ReactNode;
  text?: ReactNode;
  aside?: ReactNode;
};

/** Work in several parts, such as the steps of a build, with where each part is. */
export function Board({
  aside,
  footer,
  rows,
  title,
}: {
  aside?: ReactNode;
  footer?: ReactNode;
  rows: BoardRow[];
  title: ReactNode;
}) {
  return (
    <section className={styles.board}>
      <header>
        <b>{title}</b>
        <span>{aside}</span>
      </header>
      <ul>
        {rows.map((row) => (
          <li data-state={row.state} key={row.key}>
            <StateIcon state={row.state} />
            <b>{row.name}</b>
            <span>{row.text}</span>
            <em>{row.aside}</em>
          </li>
        ))}
      </ul>
      {footer ? <footer>{footer}</footer> : null}
    </section>
  );
}

export type ReviewItem = {
  key: string;
  title: ReactNode;
  detail?: ReactNode;
  /** The words of the source it was taken from. */
  quote?: ReactNode;
  /** What to look at before accepting it. */
  warning?: ReactNode;
  disabled?: boolean;
  /** Inputs to correct it with, in place of its title and detail while it is edited. */
  editor?: ReactNode;
};

/** Whether a click on a row was meant for the row, not for something in it or to select text. */
function isForRow({ currentTarget, target }: MouseEvent) {
  const inner = (target as Element).closest("a, button, input, label, select, summary, textarea");
  return currentTarget.contains(target as Node) && !inner && !window.getSelection()?.toString();
}

/** Proposals to keep or drop one by one; the card around it carries the buttons. */
export function ReviewList({
  chosen,
  editLabel,
  items,
  onChange,
  whole,
}: {
  chosen: string[];
  /** Names the button that opens and closes an item's editor. */
  editLabel?: string;
  items: ReviewItem[];
  onChange: (keys: string[]) => void;
  /** Shown to its end instead of scrolling, where nothing may be missed. */
  whole?: boolean;
}) {
  const id = useId();
  const [editing, setEditing] = useState("");
  return (
    <ul className={styles.review} data-whole={whole || undefined}>
      {items.map((item) => {
        const on = chosen.includes(item.key);
        const turn = () =>
          onChange(on ? chosen.filter((key) => key !== item.key) : [...chosen, item.key]);
        return (
          <li
            data-off={on ? undefined : true}
            data-open={item.disabled ? undefined : true}
            key={item.key}
            onClick={(event) => {
              if (!item.disabled && isForRow(event)) turn();
            }}
          >
            <input
              aria-labelledby={`${id}${item.key}`}
              checked={on}
              disabled={item.disabled}
              onChange={turn}
              type="checkbox"
            />
            <div>
              {item.editor ? (
                <button
                  aria-expanded={editing === item.key}
                  aria-label={editLabel}
                  onClick={() => setEditing(editing === item.key ? "" : item.key)}
                  title={editLabel}
                  type="button"
                >
                  <Icon name={editing === item.key ? "check" : "edit"} size={14} />
                </button>
              ) : null}
              <b hidden={editing === item.key} id={`${id}${item.key}`}>
                {item.title}
              </b>
              {editing === item.key ? (
                item.editor
              ) : item.detail ? (
                <div className={styles.reviewDetail}>{item.detail}</div>
              ) : null}
              {item.quote ? <blockquote>{item.quote}</blockquote> : null}
              {item.warning ? <small>{item.warning}</small> : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** A value before and after a change. */
export function Change({ after, before }: { after: ReactNode; before?: ReactNode }) {
  return (
    <span className={styles.change}>
      {before ? <s>{before}</s> : null}
      <ins>{after}</ins>
    </span>
  );
}

export type Finding = {
  level: "bad" | "warn" | "good" | "info";
  text: ReactNode;
  detail?: ReactNode;
};

export function Findings({
  items,
  labels,
}: {
  items: Finding[];
  labels: Record<Finding["level"], string>;
}) {
  return (
    <ul className={styles.findings}>
      {items.map((item, index) => (
        <li key={index}>
          <Tag level={item.level}>{labels[item.level]}</Tag>
          <span>
            {item.text}
            {item.detail ? <small>{item.detail}</small> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function Tag({ children, level }: { children: ReactNode; level: Finding["level"] }) {
  return (
    <span className={styles.tag} data-level={level}>
      {children}
    </span>
  );
}

/** The line under some choices for an answer that is none of them. */
export function OwnAnswer({
  label,
  onChange,
  onEnter,
  send,
  value,
}: {
  label: string;
  onChange: (value: string) => void;
  onEnter: () => void;
  /** Names the button that sends it; without one, a button elsewhere does. */
  send?: string;
  value: string;
}) {
  return (
    <div className={styles.own}>
      <Icon name="edit" size={14} />
      <input
        aria-label={label}
        maxLength={2000}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          // Enter may only end a word that is still being composed.
          if (event.key === "Enter" && !event.nativeEvent.isComposing) onEnter();
        }}
        placeholder={label}
        value={value}
      />
      {send ? (
        <button aria-label={send} disabled={!value.trim()} onClick={onEnter} type="button">
          <Icon name="send" size={14} />
        </button>
      ) : null}
    </div>
  );
}

/** Ways to go on, to pick one or several of. */
export function Options({
  children,
  chosen = [],
  disabled,
  items,
  onPick,
  several,
}: {
  /** Goes below them, such as a line for an answer of one's own. */
  children?: ReactNode;
  chosen?: string[];
  disabled?: boolean;
  items: Array<{ text: string; detail?: string }>;
  onPick: (text: string) => void;
  several?: boolean;
}) {
  return (
    <div className={styles.options}>
      {items.map(({ text, detail }) => {
        const on = chosen.includes(text);
        const said = (
          <>
            <b>{text}</b>
            {detail ? <span>{detail}</span> : null}
          </>
        );
        return several ? (
          <label data-picked={on || undefined} key={text}>
            <input checked={on} disabled={disabled} onChange={() => onPick(text)} type="checkbox" />
            {said}
          </label>
        ) : (
          <button
            data-picked={on || undefined}
            disabled={disabled}
            key={text}
            onClick={() => onPick(text)}
            type="button"
          >
            {said}
            {on ? <Icon name="check" size={15} /> : null}
          </button>
        );
      })}
      {children}
    </div>
  );
}

/** A value the user corrects before it is used; `children` is the input. */
export function Field({
  children,
  hint,
  label,
  missing,
}: {
  children: ReactNode;
  hint?: ReactNode;
  label: ReactNode;
  missing?: boolean;
}) {
  return (
    <label className={styles.field} data-missing={missing || undefined}>
      <span>{label}</span>
      {children}
      {hint ? <small>{hint}</small> : null}
    </label>
  );
}

/** Small print under an answer or in a card. */
export const Note = ({ children }: { children: ReactNode }) => (
  <p className={styles.note}>{children}</p>
);

/** A quiet choice above the composer, such as the model a page's assistant uses. */
export function Choice<Value extends string>({
  label,
  onChange,
  options,
  value,
}: {
  label: string;
  onChange: (value: Value) => void;
  options: Array<{ value: Value; label: string }>;
  value: Value;
}) {
  return (
    <span className={styles.choice}>
      <select
        aria-label={label}
        onChange={(event) => onChange(event.target.value as Value)}
        title={label}
        value={value}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <Icon name="chevron" size={12} />
    </span>
  );
}
