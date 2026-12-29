/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { showThread } from "./chat-store";
import { openView, type AssistantFocus } from "./panel-store";

/** Where links from outside the platform lead. */
const PATH = "/account/assistant";

const KINDS: AssistantFocus["kind"][] = ["task", "approval", "group", "schedule", "message"];

/** Opens the panel at what a query such as `task=<id>` names; false when it names nothing. */
export function openTarget(params: URLSearchParams) {
  const threadId = params.get("thread");
  if (threadId) {
    void showThread(threadId);
    return true;
  }
  const kind = KINDS.find((one) => params.get(one));
  if (!kind) return false;
  openView(kind === "task" ? "task" : "activity", { kind, id: params.get(kind) as string });
  return true;
}

/** Opens the panel at the item a link of the assistant names; false for any other link. */
export function openAssistantLink(link: string) {
  const [path, query] = link.split("?");
  return path === PATH && openTarget(new URLSearchParams(query));
}
