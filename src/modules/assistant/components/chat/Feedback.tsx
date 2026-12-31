/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Input } from "antd";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { markAnswer, unmarkAnswer } from "@/modules/assistant/services/assistant.service";
import type { Mark } from "@/modules/assistant/types/assistant";
import { Action, Icon } from "@/shared/assistant/kit";

import panel from "../panel.module.css";

/** Whether the answer helped; of a wrong one the user may say what is wrong. */
export function Feedback({ given, runId }: { given?: Mark | null; runId: string }) {
  const { t } = useTranslation();
  const [mark, setMark] = useState(given ?? null);
  const [asking, setAsking] = useState(false);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);

  // The request layer shows what the server refuses; the buttons stay as they were then.
  const change = (call: Promise<Mark | null>) => {
    setBusy(true);
    void call
      .then(
        (next) => {
          setMark(next);
          setAsking(false);
        },
        () => undefined,
      )
      .finally(() => setBusy(false));
  };
  const press = (rating: Mark["rating"]) => {
    if (mark?.rating === rating) change(unmarkAnswer(mark.feedback_id).then(() => null));
    else if (rating === "wrong") setAsking(true);
    else change(markAnswer(runId, rating));
  };

  if (!asking) {
    return (
      <>
        {(["right", "wrong"] as const).map((rating) => (
          <button
            aria-label={t(`globalAssistant.chat.${rating}`)}
            aria-pressed={mark?.rating === rating}
            className={panel.icon}
            disabled={busy}
            key={rating}
            onClick={() => press(rating)}
            title={t(`globalAssistant.chat.${rating}`)}
            type="button"
          >
            <Icon name={rating === "right" ? "thumbUp" : "thumbDown"} size={15} />
          </button>
        ))}
        {mark ? (
          <span className={panel.quiet} role="status">
            {t(`globalAssistant.chat.marked.${mark.rating}`)}
          </span>
        ) : null}
      </>
    );
  }
  const submit = () => change(markAnswer(runId, "wrong", comment.trim()));
  return (
    <span className={panel.inline}>
      <Input
        aria-label={t("globalAssistant.chat.wrongComment")}
        autoFocus
        maxLength={500}
        onChange={(event) => setComment(event.target.value)}
        onKeyDown={(event) => event.key === "Escape" && setAsking(false)}
        onPressEnter={submit}
        placeholder={t("globalAssistant.chat.wrongComment")}
        value={comment}
      />
      <Action loading={busy} onClick={submit} primary small>
        {t("globalAssistant.submit")}
      </Action>
    </span>
  );
}
