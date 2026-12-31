/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { AssistantSelected } from "@/shared/assistant";

import { createStore } from "./store";

export const MAX_FILES = 5;

export type Mention = AssistantSelected & { name: string };

/** What the user is writing; kept while the panel is closed or shows something else. */
export const composerStore = createStore<{
  text: string;
  files: File[];
  mentions: Mention[];
  /** The assistant of the page the message goes to directly. */
  agent: string;
  /** The page whose own assistant the user turned away from, by its path. */
  withoutAgent: string | null;
  /** The page the user does not want to send along, until they move on. */
  withoutPage: string;
  /** Grows when something else asks for the cursor. */
  asked: number;
  /** More files were given last than go with one message. */
  tooMany: boolean;
}>({
  text: "",
  files: [],
  mentions: [],
  agent: "",
  withoutAgent: null,
  withoutPage: "",
  asked: 0,
  tooMany: false,
});

export function addFiles(files: File[]) {
  const all = [...composerStore.get().files, ...files];
  composerStore.set({ files: all.slice(0, MAX_FILES), tooMany: all.length > MAX_FILES });
}

/** What was last put before the user in the box, by a page or the panel. */
let draft = "";

/** Puts words before the user to go on writing; what they have written themselves stays. */
export function putDraft(text: string) {
  const { text: written } = composerStore.get();
  const own = Boolean(written.trim()) && written !== draft;
  draft = own ? "" : text;
  return own ? `${written}\n${text}` : text;
}
