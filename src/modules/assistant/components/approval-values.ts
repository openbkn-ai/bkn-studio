/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import dayjs from "dayjs";

import type { ApprovalItem, Decision } from "@/modules/assistant/types/assistant";

/** Values of editable fields as typed. */
export type Edits = Record<string, unknown>;

export const RECIPIENTS = "recipient_ids";

/** A message to colleagues cannot go until the user picked them. */
export function needsRecipients(item: ApprovalItem) {
  return item.editable.includes(RECIPIENTS) && item.args.to === "colleagues";
}

/**
 * The fields the user can type into. A schedule has one time, repeating or not; one that waits
 * for something to happen has none.
 */
export function typedFields({ args, editable, tool }: ApprovalItem): string[] {
  if (tool === "create_schedule") {
    return (args.trigger ?? "time") === "time" ? [args.cron ? "cron" : "run_at"] : [];
  }
  return editable.filter((field) => field !== RECIPIENTS && asText(args[field]));
}

/** What such a field starts with. */
export function firstText({ args }: ApprovalItem, field: string) {
  // "In 20 minutes" is a moment too.
  return field === "run_at" && !args.run_at
    ? dayjs()
        .add(Number(args.in_minutes ?? 0), "minute")
        .format("YYYY-MM-DDTHH:mm")
    : asText(args[field]);
}

/** A list of strings is typed one per line, anything else that is not text or a number as JSON. */
export function asText(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === undefined || value === null) return "";
  if (Array.isArray(value) && value.every((entry) => typeof entry === "string")) {
    return value.join("\n");
  }
  return JSON.stringify(value, null, 2);
}

function typed(before: unknown, text: string): unknown {
  if (typeof before === "string") return text;
  if (before === undefined || Array.isArray(before)) {
    return text
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

export function recipientsOf(item: ApprovalItem, edits: Edits = {}): string[] {
  return (edits[RECIPIENTS] ?? item.args[RECIPIENTS] ?? []) as string[];
}

/** Whether a step says all it needs to go ahead. */
export const isComplete = (item: ApprovalItem, edits?: Edits) =>
  !needsRecipients(item) || recipientsOf(item, edits).length > 0;

/** The yes to a step, with what the user changed in it. */
export function approvalOf(item: ApprovalItem, edits: Edits = {}): Decision {
  const changed = Object.entries(edits).flatMap(([field, value]) => {
    const next =
      field === RECIPIENTS || field === "run_at" ? value : typed(item.args[field], value as string);
    return JSON.stringify(next) === JSON.stringify(item.args[field]) ? [] : [[field, next]];
  });
  return changed.length
    ? { type: "edit", args: Object.fromEntries(changed) as Record<string, unknown> }
    : { type: "approve" };
}
