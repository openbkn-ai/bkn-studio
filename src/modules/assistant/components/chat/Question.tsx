/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Icon } from "@/shared/assistant/kit";

import styles from "./chat.module.css";

/** Pixels, about seven lines. What is higher is shown by its first four. */
const HIGH = 160;

/** What the user said; a long text, such as one pasted in, is folded. */
export function Question({ files, text }: { files: string[]; text: string }) {
  const { t } = useTranslation();
  const said = useRef<HTMLSpanElement>(null);
  const [long, setLong] = useState(false);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    if ((said.current?.scrollHeight ?? 0) > HIGH) setLong(true);
  }, [text]);

  return (
    <div className={styles.question} data-pin>
      {files.map((name, at) => (
        <span className={styles.file} key={at}>
          <Icon name="document" size={15} />
          <span>{name}</span>
        </span>
      ))}
      <p>
        <span data-folded={(long && !open) || undefined} ref={said}>
          {text}
        </span>
        {long ? (
          <button aria-expanded={open} onClick={() => setOpen(!open)} type="button">
            {t(`globalAssistant.chat.${open ? "less" : "whole"}`)}
            <Icon name="chevron" size={13} />
          </button>
        ) : null}
      </p>
    </div>
  );
}
