/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useTranslation } from "react-i18next";

import type { ToolCall } from "@/modules/assistant/lib/chat-reducer";
import { useStepName } from "@/modules/assistant/lib/step-name";
import { toolValue } from "@/modules/assistant/lib/tool-value";
import { duration } from "@/modules/assistant/lib/when";
import { Icon } from "@/shared/assistant/kit";

import { Values } from "../Values";
import styles from "./chat.module.css";

/** Below this it did not take any time the user would notice. */
const SHORT_MS = 1000;

/** The steps between two parts of an answer: one quiet line, with each step's data inside. */
export function Steps({ calls }: { calls: ToolCall[] }) {
  const { t } = useTranslation();
  const nameOf = useStepName();
  if (!calls.length) return null;
  // Of several only the count: the sum of their times is far less than the user has waited.
  const ms = calls.length > 1 ? 0 : (calls[0].ms ?? 0);
  const did =
    calls.length > 1 ? t("globalAssistant.chat.steps", { count: calls.length }) : nameOf(calls[0]);

  return (
    <details className={styles.steps}>
      <summary>
        {ms >= SHORT_MS ? t("globalAssistant.chat.took", { did, time: duration(ms) }) : did}
        <Icon name="right" size={13} />
      </summary>
      <ol>
        {calls.map((call) => (
          <li data-state={call.status} key={call.id}>
            <details>
              <summary>
                <span>{nameOf(call)}</span>
                <em>
                  {call.status === "failed"
                    ? t("globalAssistant.chat.stepFailed")
                    : (call.ms ?? 0) >= SHORT_MS
                      ? duration(call.ms ?? 0)
                      : null}
                </em>
              </summary>
              {call.args === undefined ? null : <Values text={toolValue(call.args)} />}
              {call.output ? <Values text={call.output} /> : null}
            </details>
          </li>
        ))}
      </ol>
    </details>
  );
}
