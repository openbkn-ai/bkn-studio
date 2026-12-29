/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useState } from "react";
import { useTranslation } from "react-i18next";

import { undo } from "@/modules/assistant/services/assistant.service";
import type { UndoCall } from "@/modules/assistant/types/assistant";
import { Action } from "@/shared/assistant/kit";

/** Takes one step back; what the server answers to a second time is shown by the request layer. */
export function UndoButton({ call, label }: { call: UndoCall; label?: string }) {
  const { t } = useTranslation();
  const [state, setState] = useState<"ready" | "busy" | "done">("ready");
  return (
    <Action
      disabled={state === "done"}
      icon={state === "done" ? "check" : "undo"}
      loading={state === "busy"}
      onClick={() => {
        setState("busy");
        undo(call).then(
          () => setState("done"),
          () => setState("ready"),
        );
      }}
      small
    >
      {state === "done" ? t("globalAssistant.undone") : (label ?? t("globalAssistant.undo"))}
    </Action>
  );
}
