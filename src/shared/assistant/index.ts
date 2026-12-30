/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

export { AssistantPageBridge } from "./AssistantPageBridge";
export { useAssistantPage, useAssistantPageId, useAssistantRefresh } from "./hooks";
export {
  askAssistant,
  AssistantPanelProvider,
  attachPanel,
  useAssistantAgents,
  useAssistantPanel,
  type AssistantAsk,
} from "./panel";
export { AssistantPlace } from "./AssistantPlace";
export { getAssistantPlace, useAssistantPlace } from "./place";
export { setAssistantRecords, useAssistantRecords, type AssistantRecord } from "./records";
export {
  announceChanges,
  continueOnPage,
  getAssistantPage,
  onPageChange,
  registeredAgents,
  runClientAction,
} from "./registry";
export { pagePath, routeDirectory } from "./route-directory";
export { setPageTight, useSideBarFolded } from "./side-bar";
export { AssistantSlot, AssistantSlotOutlet } from "./slots";
export type {
  AssistantAgent,
  AssistantAgentRequest,
  AssistantChange,
  AssistantClientAction,
  AssistantPageAction,
  AssistantPageOptions,
  AssistantPagePayload,
  AssistantPast,
  AssistantPastTurn,
  AssistantResource,
  AssistantRouteMeta,
  AssistantSelected,
  AssistantThinking,
} from "./types";
