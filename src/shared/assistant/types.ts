/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { ExecutionEvent } from "@/shared/agent-stream";

/** Declared on a route as `handle.assistant`, the way the assistant names a page. */
export type AssistantRouteMeta = {
  /** An id of the assistant's page directory, or one of its own for a page it cannot open. */
  pageId: string;
  purposeKey?: string;
  /** The directory's names for the path parameters, in path order. */
  params?: string[];
  /** The query parameters it can be opened with. */
  query?: string[];
  /** The page has an assistant of its own: opening it waits until that one is registered. */
  agents?: true;
};

export type AssistantSelected = { type: string; id: string };

/** Something a page can do that changes only what it shows. */
export type AssistantPageAction = {
  id: string;
  description: string;
  /** JSON Schema of the arguments. */
  params: {
    type: "object";
    properties?: Record<string, { type: string; description?: string; enum?: unknown[] }>;
    required?: string[];
  };
  run(args: Record<string, unknown>): void | Promise<void>;
};

/** Whether a model thinks before every step or never; left out, as it does by default. */
export type AssistantThinking = "enabled" | "disabled";

export type AssistantAgentRequest = {
  /** Names the turn: what the page draws in `<AssistantSlot id={turnId}>` shows under its answer. */
  turnId: string;
  /** The conversation of the panel; another one starts the agent afresh. */
  threadId: string;
  text: string;
  files: File[];
  /** What was said in the conversation before, oldest first. */
  history?: { role: "user" | "assistant"; content: string }[];
  /** The model chosen in the panel, by its name, for an agent that `takesModel`. */
  model?: string;
  thinking?: AssistantThinking;
  signal: AbortSignal;
  /** Shows the agent's text and steps in the answer while it works. */
  emit: (event: ExecutionEvent) => void;
  /**
   * Keeps something small with the answer, such as the id of a plan. `useAssistantRecords` tells it
   * from then on, also when the conversation is opened again; the last one kept counts.
   */
  keep: (record: Record<string, unknown>) => void;
};

/** A conversation the agent had without the panel, or before it. */
export type AssistantPast = { id: string; title: string; at: number };

export type AssistantPastTurn = {
  question: string;
  answer: string;
  at: number;
  steps?: { name: string; input?: unknown; output?: unknown; ok: boolean }[];
  /** As if the page had kept it with this answer. */
  record: Record<string, unknown>;
};

/** An assistant of the page: it does its work there, and the panel is where one talks to it. */
export type AssistantAgent = {
  id: string;
  /** Shown to the user. */
  name: string;
  /** Tells the model what to hand over to it. */
  description: string;
  /** Things to ask it, shown while the conversation is empty. */
  suggestions?: string[];
  /** The answer, as Markdown. A thrown error says why there is none. */
  run: (request: AssistantAgentRequest) => Promise<string>;
  /** Its own earlier conversations: listed by the panel, and shown and gone on with there. */
  past?: {
    list: () => Promise<AssistantPast[]>;
    read: (id: string) => Promise<AssistantPastTurn[]>;
    remove?: (id: string) => Promise<void>;
  };
  /**
   * While it is the only one on the page, what is written there goes to it, unless the user turns
   * to the assistant itself.
   */
  byDefault?: boolean;
  /** It answers with the model and the thinking chosen in the panel; others have a choice of their own. */
  takesModel?: boolean;
  /** It waits for the user to decide something: what is queued is not sent before. */
  waits?: boolean;
  /** Hands words to the work going on; absent while it takes none. */
  addToRun?: (text: string) => void;
};

export type AssistantPageOptions = {
  context?: {
    /** What the page is about, such as the name of the open app; the menu's name otherwise. */
    title?: string;
    knId?: string;
    projectId?: string;
    selection?: AssistantSelected[];
    dirty?: boolean;
  };
  actions?: AssistantPageAction[];
  agents?: AssistantAgent[];
};

/** The `page` of the assistant API. */
export type AssistantPagePayload = {
  route_id: string;
  path: string;
  title: string;
  kn_id: string | null;
  project_id: string | null;
  selection: AssistantSelected[];
  dirty: boolean;
  actions: Array<Pick<AssistantPageAction, "id" | "description" | "params">>;
  agents: Array<Pick<AssistantAgent, "id" | "name" | "description">>;
  /** IANA name, for the times the user speaks of. */
  timezone: string;
};

/** Something a page shows. Without `knId` or `id` it covers every one of the type. */
export type AssistantResource = { type: string; knId?: string; id?: string };

/** Something that changed, as the server names it. */
export type AssistantChange = {
  type: string;
  kn_id?: string | null;
  id?: string;
  /** The identities of the instances that changed, for the page to mark itself. */
  instances?: Record<string, unknown>[];
};

export type AssistantClientAction = {
  client_action_id?: string;
  kind: string;
  page_id?: string;
  action_id?: string;
  agent_id?: string;
  request?: string;
  params?: Record<string, unknown>;
};
