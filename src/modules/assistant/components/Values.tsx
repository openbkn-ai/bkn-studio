/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import styles from "./panel.module.css";

/** Longer data is quicker to read, and to draw, as it is. */
const LONG = 20_000;

/** The object or list a text is, its numbers to the digit. */
function dataOf(text: string): object | undefined {
  if (text.length > LONG || !/^\s*[[{]/.test(text)) return undefined;
  // A long number would lose its last digits when read, so it stays text.
  const exact = text.replace(/"(?:[^"\\]|\\.)*"|-?\d[\d.eE+-]*/g, (part) =>
    part.startsWith('"') || part === String(Number(part)) ? part : `"${part}"`,
  );
  try {
    return JSON.parse(exact) as object;
  } catch {
    return undefined;
  }
}

const isEmpty = (value: unknown) =>
  value === null || value === "" || (typeof value === "object" && !Object.keys(value).length);
const isDeep = (value: unknown): value is object => typeof value === "object" && !isEmpty(value);

function Value({ value }: { value: unknown }) {
  const { t } = useTranslation();
  if (isEmpty(value)) return <em>{t("globalAssistant.values.empty")}</em>;
  if (typeof value === "boolean") return t(`globalAssistant.values.${value ? "yes" : "no"}`);
  if (typeof value !== "object") return `${value as string | number}`;
  if (!Array.isArray(value)) return <Fields of={value as object} />;
  const plain = !value.some(isDeep);
  return (
    <ul data-plain={plain || undefined}>
      {value.map((entry: unknown, index) => (
        <li key={index}>
          <Value value={entry} />
        </li>
      ))}
    </ul>
  );
}

function Fields({ of }: { of: object }) {
  return (
    <dl>
      {Object.entries(of).map(([name, given]) => {
        // Tools hand on what they got as text.
        const value: unknown = (typeof given === "string" && dataOf(given)) || given;
        return (
          <div data-deep={isDeep(value) || undefined} key={name}>
            <dt>{name}</dt>
            <dd>
              <Value value={value} />
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

/** What a step takes or gives: names and values where the text is data, else the text itself. */
export function Values({ name, text }: { name?: string; text: string }) {
  const data = useMemo(() => dataOf(text), [text]);
  // The envelope tools take their input in; any other name may mean something.
  const { body, ...rest } = (data ?? {}) as { body?: unknown };
  const content = isDeep(body) && isEmpty(rest) ? body : data;
  // It may scroll, so the keyboard has to reach it.
  const box = { "aria-label": name, role: name ? "region" : undefined, tabIndex: 0 };
  return data && !isEmpty(data) ? (
    <div className={styles.values} {...box}>
      <Value value={content} />
    </div>
  ) : (
    <pre className={styles.raw} {...box}>
      {text}
    </pre>
  );
}
