/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useSyncExternalStore } from "react";

/** What a page kept with an answer of its assistant, to draw that answer's own parts again. */
export type AssistantRecord = { turnId: string; record: Record<string, unknown> };

let records: AssistantRecord[] = [];
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Told by the panel: the records of the conversation on screen, in its order. */
export function setAssistantRecords(next: AssistantRecord[]) {
  if (JSON.stringify(next) === JSON.stringify(records)) return;
  records = next;
  listeners.forEach((listener) => listener());
}

/**
 * The records of the conversation in the panel, those of other pages among them. The last one of
 * a page says where its assistant goes on.
 */
export const useAssistantRecords = () => useSyncExternalStore(subscribe, () => records);
