/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import i18n from "@/app/locales/i18n";
import { randomUUID } from "@/framework/compat/random-uuid";
import {
  cancelExecution,
  getApproval,
  getExecution,
  getThread,
  leaveThread,
} from "@/modules/assistant/services/assistant.service";
import { streamAssistant } from "@/modules/assistant/services/assistant-stream.service";
import type {
  Approval,
  ClientAction,
  Decision,
  Execution,
  ThreadDetail,
} from "@/modules/assistant/types/assistant";
import { BknAgentExecutionError } from "@/shared/agent-stream";
import {
  announceChanges,
  getAssistantPage,
  onPageChange,
  registeredAgents,
  runClientAction,
  setAssistantRecords,
  type AssistantAgent,
  type AssistantAsk,
} from "@/shared/assistant";

import {
  chatReducer,
  emptyChat,
  isGoing,
  itemsOfPast,
  itemsOfThread,
  type ChatAction,
  type ChatFailure,
  type ChatState,
  type Sending,
  type ThreadFacts,
} from "./chat-reducer";
import { composerStore, putDraft } from "./composer-store";
import { failureText } from "./failure-text";
import { fileTexts } from "./file-texts";
import { modelChoice } from "./model-store";
import { openView, panelStore, showPanel } from "./panel-store";
import { loadSettings } from "./settings-store";
import { createStore } from "./store";
import { loadTasks } from "./tasks-store";

/**
 * The conversation on screen. It lives outside React, so that an answer goes on streaming
 * while the panel is closed or the user moves between pages.
 */
export const chatStore = createStore<ChatState>(emptyChat);

/** The conversation of this tab, which is there again when the page is loaded again. */
const THREAD_KEY = "bkn-studio.assistant.thread";
const FOLLOW_MS = 2000;

/** Reads the running answer; leaving it only stops the reading, the server goes on. */
let controller: AbortController | null = null;
/** Grows with whatever changes the conversation on screen; only the last one asked for is shown. */
let asked = 0;
/** Stopped before the server named their run: it is cancelled as soon as it does. */
const halted = new WeakSet<AbortController>();

const SHOWN_OF_PAGE = new Set(["token", "reasoning", "tool_started", "tool_finished"]);

/** The conversations answered in this session and not left since. */
const answered = new Set<string>();

function leave(next?: string) {
  const { threadId } = chatStore.get();
  if (threadId && threadId !== next && answered.delete(threadId)) {
    void leaveThread(threadId).catch(() => undefined);
  }
}

function factsOf(thread: ThreadDetail): ThreadFacts {
  const { title, turns, input_tokens, cached_tokens, output_tokens, memory_updates } = thread;
  return {
    title,
    totals: { turns, input_tokens, cached_tokens, output_tokens },
    remembered: memory_updates ?? [],
  };
}

/** Reads again what the server says about the conversation; a failed read leaves what was shown. */
export async function loadFacts(threadId = chatStore.get().threadId) {
  if (!threadId) return;
  try {
    const thread = await getThread(threadId);
    if (chatStore.get().threadId === threadId) dispatch({ type: "facts", facts: factsOf(thread) });
  } catch {
    /* Shown again with the next answer. */
  }
}

function dispatch(action: ChatAction) {
  const before = chatStore.get();
  chatStore.set(chatReducer(before, action));
  const { items, threadId } = chatStore.get();
  if (action.type === "open" && before.queue.length && !composerStore.get().text) {
    // What was still to be said is not lost with its conversation.
    composerStore.set({ text: before.queue.map(({ text }) => text).join("\n") });
  }
  setAssistantRecords(
    items.flatMap(({ result }) =>
      (result.pages ?? []).map(({ call_id, record }) => ({ turnId: call_id, record })),
    ),
  );
  if (threadId === before.threadId) return;
  if (threadId) window.sessionStorage.setItem(THREAD_KEY, threadId);
  else window.sessionStorage.removeItem(THREAD_KEY);
}

function failureOf(error: unknown): ChatFailure {
  return error instanceof BknAgentExecutionError
    ? { text: failureText(error), code: error.code }
    : { text: i18n.t("globalAssistant.chat.networkError") };
}

/** The stream dropped: show what the server has committed. */
async function recover(runId: string, signal: AbortSignal): Promise<ClientAction | null> {
  const run: Execution = await getExecution(runId);
  if (signal.aborted) return null;
  if (run.approval) dispatch({ type: "approval", approval: run.approval });
  if (run.result) {
    dispatch({
      type: "event",
      event: { type: "result", answer: run.result.answer ?? "", content: run.result },
    });
  }
  if (run.status === "failed")
    dispatch({ type: "event", event: { type: "terminal", status: "failed", ...run.error } });
  return run.client_action ?? null;
}

/** What was said before the question being answered. */
function saidBefore() {
  const { items } = chatStore.get();
  const question = items.map(({ role }) => role).lastIndexOf("user");
  return items
    .slice(0, question)
    .filter(({ content }) => content)
    .map(({ role, content }) => ({ role, content }));
}

/** Carries out what a run asks of the page; answers what to resume it with. */
async function carryOut(action: ClientAction, signal: AbortSignal, files: File[]) {
  // The page is about to change, and the user is to see it.
  if (action.kind === "navigate") {
    panelStore.set({ wide: false });
    showPanel();
  }
  const { model, thinking } = modelChoice();
  const outcome = await runClientAction(action, {
    threadId: chatStore.get().threadId ?? "",
    files,
    history: saidBefore(),
    model: model?.name,
    thinking,
    signal,
    // Of the page's own run only what it says and does; the turn stays that of this one.
    emit: (event) => {
      if (SHOWN_OF_PAGE.has(event.type)) dispatch({ type: "event", event });
    },
    keep: (record) => {
      if (!signal.aborted) {
        dispatch({ type: "keep", callId: action.client_action_id ?? "", record });
      }
    },
  });
  return { client_action_id: action.client_action_id, ...outcome };
}

/** Streams one request, carrying out what it asks of the page, until the run rests. */
async function run(path: string, given: (signal: AbortSignal) => unknown, files: File[] = []) {
  const current = new AbortController();
  controller = current;
  const { signal } = current;
  try {
    let request = { path, body: await given(signal) };
    if (halted.has(current)) return;
    for (;;) {
      let action = null as ClientAction | null;
      const terminal = await streamAssistant(request.path, request.body, signal, (event) => {
        if (event.type === "meta" && halted.has(current)) {
          void cancelExecution(event.runId).catch(() => undefined);
          current.abort();
        }
        if (signal.aborted) return;
        if (event.type === "client_action") action = event.data as ClientAction;
        if (event.type === "resource_changed") {
          const changed = event.resources as Parameters<typeof announceChanges>[0];
          announceChanges(changed);
          if (changed.some(({ type }) => type === "assistant_settings")) void loadSettings();
        }
        dispatch({ type: "event", event });
      });
      if (signal.aborted || halted.has(current)) return;
      const runId = chatStore.get().items.at(-1)?.runId;
      if (!terminal && runId) action = await recover(runId, signal);
      if (!action || !runId) break;
      const body = await carryOut(action, signal, files);
      if (signal.aborted) return;
      request = { path: `/executions/${encodeURIComponent(runId)}/resume`, body };
    }
    dispatch({ type: "done" });
  } catch (error) {
    if (signal.aborted || halted.has(current)) return;
    dispatch({ type: "done", error: failureOf(error) });
    throw error;
  }
  const { items, threadId } = chatStore.get();
  const last = items.at(-1);
  if (last?.result.tasks?.length) void loadTasks();
  if (!threadId) return;
  if (last?.error === undefined) answered.add(threadId);
  void loadFacts(threadId);
}

/** The last message with what went along, for another try. */
let sent: { text: string; sending: Sending } | null = null;

export async function sendMessage(text: string, sending: Sending = {}) {
  const message = text.trim();
  if (chatStore.get().running || !message) return;
  asked++;
  sent = { text: message, sending };
  const { files = [], agent, page = getAssistantPage() } = sending;
  dispatch({
    type: "send",
    text: message,
    files: files.map((file) => file.name),
    at: Date.now(),
  });
  const { threadId } = chatStore.get();
  const { model, thinking } = modelChoice();
  const body = async () => ({
    message,
    client_request_id: randomUUID(),
    ...(threadId ? { thread_id: threadId } : {}),
    ...(agent ? { agent } : {}),
    ...(model ? { model_id: model.id } : {}),
    ...(thinking ? { thinking } : {}),
    ...(files.length ? { files: await fileTexts(files) } : {}),
    page,
  });
  await run("/executions", body, files).catch(() => undefined);
  goOn();
}

let queued = 0;

/** Sent as soon as the answers before it are there. */
export function queueMessage(text: string, sending: Sending = {}) {
  const { held, queue } = chatStore.get();
  dispatch({
    type: "queue",
    queue: [...queue, { key: queued++, text: text.trim(), sending }],
    held,
  });
}

export function dropQueued(key: number) {
  const { held, queue } = chatStore.get();
  dispatch({ type: "queue", queue: queue.filter((entry) => entry.key !== key), held });
}

/** Whether the last answer asks the user something that comes before what is queued. */
export const waitsForUser = () =>
  registeredAgents().some((agent) => agent.waits) ||
  Boolean(
    chatStore
      .get()
      .items.at(-1)
      ?.approvals.some((card) => card.status === "pending"),
  );

/** Sends the first message queued; `now` whatever waits. */
export function goOn(now = false) {
  const { held, queue, running } = chatStore.get();
  const [next, ...rest] = queue;
  if (!next || running || (!now && (held || waitsForUser()))) return;
  dispatch({ type: "queue", queue: rest });
  void sendMessage(next.text, next.sending);
}
// What a page waited for may be decided there.
onPageChange(() => goOn());

/** Asks the last question again. */
export function askAgain() {
  const question = chatStore
    .get()
    .items.filter((item) => item.role === "user")
    .at(-1)?.content;
  if (question) void sendMessage(question, sent?.text === question ? sent.sending : {});
}

/** What a page says to the panel: sent at once, or put before the user to go on writing. */
export function askInPanel({ text = "", draft, agent = "", files = [] }: AssistantAsk) {
  openView("chat");
  if (text && !draft) {
    if (chatStore.get().running) queueMessage(text, { files, agent });
    else void sendMessage(text, { files, agent });
    return;
  }
  composerStore.set({
    agent,
    ...(text ? { text: putDraft(text) } : {}),
    ...(files.length ? { files, tooMany: false } : {}),
    asked: composerStore.get().asked + 1,
  });
}

/** Sends the decision on a card of the conversation and reads what follows. */
export async function decideInChat(approval: Approval, decisions: Record<string, Decision>) {
  const { running, threadId } = chatStore.get();
  // Its conversation is not the one on screen when another was chosen while it was opened.
  if (running || threadId !== approval.thread_id) return;
  asked++;
  dispatch({ type: "resume" });
  let expired = false;
  try {
    await run(`/executions/${encodeURIComponent(approval.run_id)}/resume`, () => ({
      approval_id: approval.approval_id,
      decisions,
    }));
  } catch (error) {
    expired = error instanceof BknAgentExecutionError && error.status === 410;
  }
  // What became of each step is on the card as the server keeps it.
  try {
    const card = await getApproval(approval.approval_id);
    // The user may have left the conversation meanwhile: the card is not of the one on screen.
    if (chatStore.get().threadId !== threadId) return;
    dispatch({
      type: "approval",
      approval: expired && card.status === "pending" ? { ...card, status: "expired" } : card,
    });
  } catch {
    /* The card keeps what it showed. */
  }
  goOn();
}

export function stopAnswer() {
  if (!chatStore.get().running) return;
  const runId = chatStore.get().items.at(-1)?.runId;
  dispatch({ type: "done", stopped: true });
  if (runId) {
    controller?.abort();
    void cancelExecution(runId).catch(() => undefined);
  } else if (controller) {
    // Closing the stream would not stop the run: it is read until it says which one it is.
    halted.add(controller);
    controller = null;
  }
}

export function newThread() {
  asked++;
  leave();
  controller?.abort();
  dispatch({ type: "open", items: [] });
}

/** The user wants another conversation, whatever the panel shows now. */
export function startThread() {
  newThread();
  composerStore.set({ withoutAgent: null });
  openView("chat");
}

/** A deleted conversation is not left: there is nothing to remember it by. */
export function threadDeleted(threadId: string) {
  answered.delete(threadId);
  if (chatStore.get().threadId === threadId) newThread();
}

/**
 * An answer that goes on without this tab reading it: asked for before the page was loaded
 * again, in another tab, or before the user left the conversation.
 */
async function follow(threadId: string, runId: string) {
  const current = new AbortController();
  controller = current;
  const { signal } = current;
  dispatch({ type: "resume" });
  try {
    let execution: Execution;
    do {
      await new Promise((resolve) => window.setTimeout(resolve, FOLLOW_MS));
      if (signal.aborted) return;
      execution = await getExecution(runId);
    } while (isGoing(execution.status));
    const thread = await getThread(threadId);
    if (signal.aborted) return;
    const action = execution.client_action;
    if (!action) return showStored(thread);
    // It stopped for the page: with the conversation on screen it is carried out and goes on.
    openStored(thread);
    dispatch({ type: "resume" });
    await run(`/executions/${encodeURIComponent(runId)}/resume`, (left) =>
      carryOut(action, left, []),
    ).catch(() => undefined);
  } catch (error) {
    if (!signal.aborted) dispatch({ type: "done", error: failureOf(error) });
  }
}

function openStored(thread: ThreadDetail) {
  const items = itemsOfThread(thread);
  dispatch({ type: "open", threadId: thread.thread_id, items, facts: factsOf(thread) });
  return items.at(-1)?.runId;
}

function showStored(thread: ThreadDetail) {
  const runId = openStored(thread);
  if (!runId) return;
  const forPage = thread.paused?.run_id === runId && thread.paused.client_action;
  if (isGoing(thread.runs[runId]?.status) || forPage) void follow(thread.thread_id, runId);
}

/** Goes on with the conversation this tab had before the page was loaded again. */
export async function restoreThread() {
  const threadId = window.sessionStorage.getItem(THREAD_KEY);
  if (!threadId || chatStore.get().items.length) return;
  const turn = asked;
  try {
    const thread = await getThread(threadId);
    // Unless something else was opened or asked meanwhile.
    if (turn === asked && !chatStore.get().items.length) showStored(thread);
  } catch {
    // It was deleted, or belongs to whoever was signed in before.
    window.sessionStorage.removeItem(THREAD_KEY);
  }
}

export async function openThread(threadId: string) {
  const turn = ++asked;
  const current = chatStore.get();
  // Its answer is streaming on screen already.
  if (current.threadId === threadId && current.running) return;
  // Read first: a failed read leaves the answer on screen as it was.
  const thread = await getThread(threadId, false);
  if (turn !== asked) return;
  leave(threadId);
  controller?.abort();
  showStored(thread);
}

/** Shows an earlier conversation of a page's assistant; what is written next goes on with it. */
export async function openPast({ id: agent, past }: AssistantAgent, id: string) {
  const turn = ++asked;
  const turns = (await past?.read(id)) ?? [];
  if (turn !== asked) return;
  leave();
  controller?.abort();
  dispatch({ type: "open", items: itemsOfPast(id, turns) });
  composerStore.set({ agent });
  openView("chat");
}

/** Shows a conversation in the panel. */
export async function showThread(threadId: string) {
  await openThread(threadId);
  openView("chat");
}
