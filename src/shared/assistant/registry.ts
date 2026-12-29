/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type {
  AssistantAgentRequest,
  AssistantChange,
  AssistantClientAction,
  AssistantPageAction,
  AssistantPageOptions,
  AssistantPagePayload,
  AssistantResource,
} from "./types";

type Ref<T> = { current: T };

export type ShownResources = {
  resources: AssistantResource[];
  reload: (changes: AssistantChange[]) => void | Promise<void>;
  dirty?: boolean;
};

export type CurrentRoute = {
  pageId: string;
  path: string;
  title?: string;
  knId?: string;
  projectId?: string;
  /** The page brings an assistant of its own. */
  agents?: boolean;
};

/** What the mounted bridge does for the registry: it alone can reach the router. */
type Bridge = {
  /** Opens a page of the route table; the answer is why it could not. */
  open: (pageId: string, params: Record<string, unknown>) => Promise<string | undefined>;
  changed: (changes: AssistantChange[]) => void | Promise<void>;
};

const WAIT_MS = 3000;
/** A page with an assistant loads its code and data first. */
const AGENT_WAIT_MS = 10_000;
/** For an assistant that is asked: an app's builder reads its whole network before it can answer. */
const ASKED_WAIT_MS = 30_000;
const CHANNEL = "bkn-studio:assistant-changes";

const pages = new Set<Ref<AssistantPageOptions>>();
export const shown = new Set<Ref<ShownResources>>();

let route: CurrentRoute = { pageId: "", path: "" };
let bridge: Bridge | null = null;
let channel: BroadcastChannel | null = null;
/** Grows each time a page registers or tells something new. */
let revision = 0;
/** Grows with every call of the listeners, also when a page leaves. */
let version = 0;

const pageListeners = new Set<() => void>();

function notify() {
  version += 1;
  pageListeners.forEach((listener) => listener());
}

/** Calls back whenever what is on screen, or what it offers, has changed. */
export function onPageChange(listener: () => void) {
  pageListeners.add(listener);
  return () => void pageListeners.delete(listener);
}

function told() {
  revision += 1;
  notify();
}

/** For `useSyncExternalStore`: another number each time something has changed. */
export const pageVersion = () => version;

export function registerPage(page: Ref<AssistantPageOptions>) {
  pages.add(page);
  told();
  return () => {
    pages.delete(page);
    notify();
  };
}

export function pageChanged() {
  told();
}

export function setRoute(next: CurrentRoute) {
  route = next;
  notify();
}

export function currentRoute() {
  return route;
}

function registeredActions(): AssistantPageAction[] {
  return [...pages].flatMap((page) => page.current.actions ?? []).slice(0, 8);
}

export function registeredAgents() {
  return [...pages].flatMap((page) => page.current.agents ?? []).slice(0, 4);
}

export function isDirty() {
  return (
    [...pages].some((page) => page.current.context?.dirty) ||
    [...shown].some((entry) => entry.current.dirty)
  );
}

export function getAssistantPage(): AssistantPagePayload {
  const contexts = [...pages].map((page) => page.current.context ?? {});
  return {
    route_id: route.pageId,
    path: route.path.slice(0, 500),
    title: (contexts.find((context) => context.title)?.title ?? route.title ?? "").slice(0, 200),
    kn_id: contexts.find((context) => context.knId)?.knId ?? route.knId ?? null,
    project_id: contexts.find((context) => context.projectId)?.projectId ?? route.projectId ?? null,
    selection: contexts.flatMap((context) => context.selection ?? []).slice(0, 20),
    dirty: isDirty(),
    actions: registeredActions().map(({ id, description, params }) => ({
      id,
      description,
      params,
    })),
    agents: registeredAgents().map(({ id, name, description }) => ({ id, name, description })),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function navigate(pageId: string, params: Record<string, unknown>) {
  if (!bridge) {
    return "The page cannot be changed now.";
  }
  const before = revision;
  const from = route.path;
  const error = await bridge.open(pageId, params);
  if (error) {
    return error;
  }
  const start = Date.now();
  // A page without a registration of its own is only waited for until the deadline.
  while (Date.now() - start < (route.agents ? AGENT_WAIT_MS : WAIT_MS)) {
    if (
      route.pageId === pageId &&
      (route.agents ? registeredAgents().length : revision > before || route.path === from)
    ) {
      return undefined;
    }
    await sleep(50);
  }
  return route.pageId === pageId ? undefined : "The page did not open.";
}

/** The agent once it is there: the page may be loading still. */
async function agentOnPage(id: string | undefined, ready: () => boolean) {
  for (let waited = 0; ; waited += 50) {
    const agent = ready() ? registeredAgents().find((item) => item.id === id) : undefined;
    if (agent || waited >= ASKED_WAIT_MS) return agent;
    await sleep(50);
  }
}

/**
 * Opens another page and lets its assistant answer, for a page that only makes the thing the
 * request is about, such as the list that a new app is made from.
 */
export async function continueOnPage(
  agentId: string,
  open: () => void | Promise<void>,
  request: AssistantAgentRequest,
) {
  const from = route.path;
  await open();
  const agent = await agentOnPage(agentId, () => route.path !== from);
  if (!agent) throw new Error("The page did not open.");
  return agent.run(request);
}

/** What an agent of the page needs beside the request itself. */
type AgentTurn = Pick<AssistantAgentRequest, "threadId" | "files" | "signal" | "emit" | "keep">;

async function askAgent(
  { client_action_id, agent_id, request }: AssistantClientAction,
  turn: AgentTurn,
) {
  const agent = route.agents
    ? await agentOnPage(agent_id, () => true)
    : registeredAgents().find((item) => item.id === agent_id);
  if (!agent) {
    throw new Error("The page on screen does not have this assistant.");
  }
  let said = "";
  const answer = await agent.run({
    ...turn,
    turnId: client_action_id ?? "",
    text: request ?? "",
    emit: (event) => {
      if (turn.signal.aborted) return;
      if (event.type === "token") said += event.content;
      turn.emit(event);
    },
  });
  // An agent that answers in one piece: the user reads it here, whatever comes next.
  if (answer && !said.trimEnd().endsWith(answer.trimEnd()) && !turn.signal.aborted) {
    turn.emit({ type: "token", content: answer });
  }
  return answer;
}

const TYPE_CHECKS: Record<string, (value: unknown) => boolean> = {
  string: (value) => typeof value === "string",
  number: (value) => typeof value === "number",
  integer: (value) => Number.isInteger(value),
  boolean: (value) => typeof value === "boolean",
  array: (value) => Array.isArray(value),
  object: (value) => typeof value === "object" && value !== null && !Array.isArray(value),
};

function invalid(schema: AssistantPageAction["params"], args: Record<string, unknown>) {
  const missing = (schema.required ?? []).find((name) => args[name] === undefined);
  if (missing) {
    return `Missing parameter: ${missing}.`;
  }
  for (const [name, value] of Object.entries(args)) {
    const property = schema.properties?.[name];
    if (!property) {
      return `Unknown parameter: ${name}.`;
    }
    if (!TYPE_CHECKS[property.type]?.(value) || (property.enum && !property.enum.includes(value))) {
      return `Wrong value for parameter: ${name}.`;
    }
  }
  return undefined;
}

async function pageAction(id: string | undefined, args: Record<string, unknown>) {
  const action = registeredActions().find((item) => item.id === id);
  if (!action) {
    return "The page on screen does not offer this action.";
  }
  const error = invalid(action.params, args);
  if (error) {
    return error;
  }
  await action.run(args);
  // Lets the page render what the action set before it is described.
  await sleep(50);
  return undefined;
}

export async function runClientAction(
  event: AssistantClientAction,
  turn: AgentTurn,
): Promise<{
  ok: boolean;
  error?: string;
  answer?: string;
  record?: Record<string, unknown>;
  page: AssistantPagePayload;
}> {
  let error: string | undefined;
  let answer: string | undefined;
  let record: Record<string, unknown> | undefined;
  try {
    if (event.kind === "navigate") {
      error = await navigate(event.page_id ?? "", event.params ?? {});
    } else if (event.kind === "page_action") {
      error = await pageAction(event.action_id, event.params ?? {});
    } else if (event.kind === "ask_agent") {
      answer = await askAgent(event, {
        ...turn,
        keep: (kept) => {
          record = kept;
          turn.keep(kept);
        },
      });
    } else {
      error = "Unknown action.";
    }
  } catch (cause) {
    error = cause instanceof Error ? cause.message : String(cause);
  }
  return {
    ok: !error,
    ...(error ? { error: error.slice(0, 500) } : {}),
    ...(answer ? { answer } : {}),
    ...(record ? { record } : {}),
    page: getAssistantPage(),
  };
}

// One channel for sending and listening, so that a tab does not hear itself.
function changeChannel() {
  if (!channel && typeof BroadcastChannel !== "undefined") {
    channel = new BroadcastChannel(CHANNEL);
    channel.onmessage = (event: MessageEvent<AssistantChange[]>) => {
      void bridge?.changed(event.data);
    };
  }
  return channel;
}

export function announceChanges(resources: AssistantChange[]) {
  if (!resources.length) {
    return;
  }
  void bridge?.changed(resources);
  changeChannel()?.postMessage(resources);
}

export function attachBridge(next: Bridge) {
  bridge = next;
  changeChannel();
  return () => {
    bridge = null;
    channel?.close();
    channel = null;
  };
}

export function matches(resource: AssistantResource, change: AssistantChange) {
  return (
    resource.type === change.type &&
    (!resource.knId || !change.kn_id || resource.knId === change.kn_id) &&
    (!resource.id || !change.id || resource.id === change.id)
  );
}
