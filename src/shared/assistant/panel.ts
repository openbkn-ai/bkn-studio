/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { createContext, useContext, useSyncExternalStore } from "react";

import { onPageChange, pageRevision, registeredAgents } from "./registry";

/** What a page asks of the panel. */
export type AssistantAsk = {
  /** Sent at once, unless `draft` is set. */
  text?: string;
  draft?: boolean;
  /** An assistant of the page: what the user writes next goes to it directly. */
  agent?: string;
  files?: File[];
};

const PanelContext = createContext(false);

export const AssistantPanelProvider = PanelContext.Provider;

/**
 * Whether the platform's assistant is there. A page then registers its own assistant and leaves
 * the conversation to the panel; without it, as in an embedded build, the page shows its own.
 */
export const useAssistantPanel = () => useContext(PanelContext);

let panel: ((ask: AssistantAsk) => void) | null = null;
/** Asked before the panel's code had loaded. */
let waiting: AssistantAsk | null = null;

/** Opens the panel, and says something in it when the page has something to say. */
export function askAssistant(ask: AssistantAsk = {}) {
  if (panel) panel(ask);
  else waiting = ask;
}

export function attachPanel(next: (ask: AssistantAsk) => void) {
  panel = next;
  if (waiting) next(waiting);
  waiting = null;
  return () => {
    panel = null;
  };
}

/** The assistants of the page on screen, kept up to date. */
export function useAssistantAgents() {
  useSyncExternalStore(onPageChange, pageRevision);
  return registeredAgents();
}
