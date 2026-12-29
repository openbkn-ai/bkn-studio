/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import type { ChatFailure } from "@/modules/assistant/lib/chat-reducer";
import { Action, Icon } from "@/shared/assistant/kit";

import panel from "../panel.module.css";

/** Where the user can do something about it, by what the code of the failure says. */
const HELP = [
  [".Model.", "models", "/model-resources/models"],
  [".Forbidden", "permission", "/account/permission-requests"],
] as const;

/** Why there is no answer, and what may help. */
export function Failure({ error, onRetry }: { error: ChatFailure; onRetry?: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const help = HELP.find(([part]) => error.code?.includes(part));
  const { code, message } = error.reason ?? {};
  const reason = [message, code && `(${code})`].filter(Boolean).join(" ");
  return (
    <div className={panel.failed} role="alert">
      <Icon name="warning" size={17} />
      <span>{error.text || t("globalAssistant.chat.failed")}</span>
      {reason ? <small>{t("globalAssistant.chat.reason", { reason })}</small> : null}
      <div>
        {onRetry ? (
          <Action onClick={onRetry} small>
            {t("globalAssistant.retry")}
          </Action>
        ) : null}
        {help ? (
          <Action onClick={() => void navigate(help[2])} small>
            {t(`globalAssistant.chat.help.${help[1]}`)}
          </Action>
        ) : null}
      </div>
    </div>
  );
}
