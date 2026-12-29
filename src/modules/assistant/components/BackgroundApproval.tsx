/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useState } from "react";

import { decideInChat, showThread } from "@/modules/assistant/lib/chat-store";
import { loadTasks } from "@/modules/assistant/lib/tasks-store";
import { useLoaded } from "@/modules/assistant/lib/use-loaded";
import { decideApproval, getApproval } from "@/modules/assistant/services/assistant.service";
import type { Decision } from "@/modules/assistant/types/assistant";

import { ApprovalCard } from "./ApprovalCard";
import { ReadError } from "./ReadError";

/** A card outside the conversation. A background run goes on by itself once it is decided. */
export function BackgroundApproval({
  approvalId,
  version,
}: {
  approvalId: string;
  version?: number;
}) {
  const {
    data: card,
    error,
    reload,
  } = useLoaded(() => getApproval(approvalId), `${approvalId}:${version}`);
  const [busy, setBusy] = useState(false);

  if (!card) return error ? <ReadError error={error} onRetry={reload} /> : null;

  const decide = async (decisions: Record<string, Decision>, sameActionNoAsk: boolean) => {
    if (!card.task_id) {
      // The answer goes on where the question was asked.
      await showThread(card.thread_id);
      await decideInChat(card, decisions);
      return;
    }
    setBusy(true);
    // What the server refuses is shown by the request layer.
    await decideApproval(card.approval_id, decisions, sameActionNoAsk).catch(() => undefined);
    await reload();
    await loadTasks();
    setBusy(false);
  };

  return <ApprovalCard approval={card} busy={busy} onDecide={(...args) => void decide(...args)} />;
}
