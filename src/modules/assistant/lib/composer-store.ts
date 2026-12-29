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
  /** The page the user does not want to send along, until they move on. */
  withoutPage: string;
  /** Grows when something else asks for the cursor. */
  asked: number;
}>({ text: "", files: [], mentions: [], agent: "", withoutPage: "", asked: 0 });

export function addFiles(files: File[]) {
  composerStore.set({ files: [...composerStore.get().files, ...files].slice(0, MAX_FILES) });
}
