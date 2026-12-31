/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

import type { streamAssistant } from "@/modules/assistant/services/assistant-stream.service";
import type { AssistantAgentRequest } from "@/shared/assistant";
import type { Approval } from "@/modules/assistant/types/assistant";

const api = vi.hoisted(() => ({
  cancelExecution: vi.fn(() => Promise.resolve(undefined)),
  getApproval: vi.fn(() => Promise.resolve({ approval_id: "a1", status: "decided", items: [] })),
  getExecution: vi.fn(),
  getThread: vi.fn((threadId: string) =>
    Promise.resolve({
      thread_id: threadId,
      turns: 1,
      input_tokens: 10,
      cached_tokens: 0,
      output_tokens: 2,
      messages: [],
      runs: {},
      approvals: [],
    }),
  ),
  getTaskSummary: vi.fn(),
  listPendingApprovals: vi.fn(() => Promise.resolve({ entries: [] })),
  listTasks: vi.fn(),
  leaveThread: vi.fn(() => Promise.resolve(undefined)),
}));
const stream = vi.hoisted(() =>
  vi.fn<(...args: Parameters<typeof streamAssistant>) => Promise<unknown>>(),
);
const page = vi.hoisted(() => ({
  announceChanges: vi.fn(),
  onPageChange: vi.fn(),
  registeredAgents: vi.fn((): { waits?: boolean }[] => []),
  setAssistantRecords: vi.fn(),
  getAssistantPage: vi.fn(() => ({ route_id: "home" })),
  runClientAction: vi.fn(),
  getAssistantPlace: () => null,
  useAssistantPlace: () => null,
}));

vi.mock("@/modules/assistant/services/assistant.service", () => api);
vi.mock("@/modules/assistant/services/assistant-stream.service", () => ({
  streamAssistant: stream,
}));
vi.mock("@/shared/assistant", () => page);

import {
  askAgain,
  askInPanel,
  chatStore,
  decideInChat,
  dropQueued,
  goOn,
  newThread,
  openPast,
  openThread,
  queueMessage,
  restoreThread,
  sendMessage,
  stopAnswer,
  threadDeleted,
} from "./chat-store";
import { composerStore } from "./composer-store";
import { chooseModel, chooseThinking, modelStore } from "./model-store";

/** A stream that starts a run of the thread and ends at once. */
const answers = (threadId: string) =>
  stream.mockImplementation((_path, _body, _signal, onEvent) => {
    onEvent({ type: "meta", runId: "r1", threadId });
    return Promise.resolve(true);
  });

describe("chat store", () => {
  beforeEach(() => {
    newThread();
    vi.clearAllMocks();
  });

  it("sends a decision with exactly the fields the server takes", async () => {
    answers("t1");
    await decideInChat({ approval_id: "a1", run_id: "r1" } as Approval, {
      "1": { type: "approve" },
    });

    expect(stream.mock.calls[0]?.slice(0, 2)).toEqual([
      "/executions/r1/resume",
      { approval_id: "a1", decisions: { "1": { type: "approve" } } },
    ]);
    expect(Object.keys(stream.mock.calls[0]?.[1] as object)).toEqual(["approval_id", "decisions"]);
  });

  it("leaves an answered conversation once, when the user goes elsewhere", async () => {
    answers("t2");
    await sendMessage("hello");
    await vi.waitFor(() => expect(chatStore.get().totals?.turns).toBe(1));

    await openThread("t2");
    expect(api.leaveThread).not.toHaveBeenCalled();
    await openThread("t3");
    expect(api.leaveThread).toHaveBeenCalledExactlyOnceWith("t2");
    newThread();
    expect(api.leaveThread).toHaveBeenCalledTimes(1);
  });

  it("sends the model and the thinking the user chose, also to the page's own agent", async () => {
    answers("t11");
    await sendMessage("one");
    expect(stream.mock.calls[0]?.[1]).not.toHaveProperty("model_id");
    expect(stream.mock.calls[0]?.[1]).not.toHaveProperty("thinking");

    modelStore.set({ models: [{ id: "m1", name: "Model one" }] });
    chooseModel("m1");
    chooseThinking("enabled");
    stream.mockImplementationOnce((_path, _body, _signal, onEvent) => {
      onEvent({ type: "meta", runId: "r1", threadId: "t11" });
      onEvent({
        type: "client_action",
        data: { kind: "ask_agent", client_action_id: "c1", agent_id: "app", request: "two" },
      } as never);
      return Promise.resolve(true);
    });
    page.runClientAction.mockResolvedValueOnce({ ok: true, answer: "2" });
    await sendMessage("two", { agent: "app" });
    expect(stream.mock.calls[1]?.[1]).toMatchObject({ model_id: "m1", thinking: "enabled" });
    await vi.waitFor(() => expect(page.runClientAction).toHaveBeenCalled());
    expect(page.runClientAction.mock.calls[0]?.[1]).toMatchObject({
      history: [{ role: "user", content: "one" }],
      model: "Model one",
      thinking: "enabled",
    });

    // One that is gone is not asked for.
    modelStore.set({ models: [] });
    await sendMessage("three");
    expect(stream.mock.calls.at(-1)?.[1]).not.toHaveProperty("model_id");
    chooseModel("");
    chooseThinking("");
  });

  it("closes a deleted conversation without leaving it", async () => {
    answers("t9");
    await sendMessage("hello");
    await vi.waitFor(() => expect(chatStore.get().totals?.turns).toBe(1));

    threadDeleted("t9");
    expect(chatStore.get()).toMatchObject({ items: [] });
    expect(chatStore.get().threadId).toBeUndefined();
    expect(api.leaveThread).not.toHaveBeenCalled();
  });

  it("does not abort the running answer of the conversation that is opened again", async () => {
    let signal: AbortSignal | undefined;
    stream.mockImplementation((_path, _body, given: AbortSignal, onEvent) => {
      signal = given;
      onEvent({ type: "meta", runId: "r1", threadId: "t4" });
      return new Promise(() => undefined);
    });
    void sendMessage("hello");
    await vi.waitFor(() => expect(chatStore.get().threadId).toBe("t4"));

    await openThread("t4");

    expect(signal?.aborted).toBe(false);
    expect(api.getThread).not.toHaveBeenCalled();
    expect(chatStore.get().running).toBe(true);
  });

  it("lets an assistant of the page answer and hands back what it said", async () => {
    const action = { client_action_id: "c1", kind: "ask_agent", agent_id: "cypher", request: "q" };
    stream.mockImplementationOnce((_path, _body, _signal, onEvent) => {
      onEvent({ type: "meta", runId: "r1", threadId: "t5" });
      onEvent({ type: "client_action", data: action });
      return Promise.resolve(true);
    });
    page.runClientAction.mockImplementation((_action, turn: AssistantAgentRequest) => {
      turn.emit({ type: "token", content: "12 rows" });
      // The page's own run is not the one the conversation goes on with.
      turn.emit({ type: "meta", runId: "r-page", threadId: "t-page" });
      return Promise.resolve({ ok: true, answer: "12 rows", page: { route_id: "home" } });
    });
    stream.mockResolvedValueOnce(true);

    await sendMessage("how many", { agent: "cypher" });

    expect(stream.mock.calls[0]?.[1]).toMatchObject({ message: "how many", agent: "cypher" });
    expect(stream.mock.calls[1]?.slice(0, 2)).toEqual([
      "/executions/r1/resume",
      { client_action_id: "c1", ok: true, answer: "12 rows", page: { route_id: "home" } },
    ]);
    expect(chatStore.get()).toMatchObject({ threadId: "t5", running: false });
    expect(chatStore.get().items.at(-1)).toMatchObject({ runId: "r1", content: "12 rows" });
  });

  it("tells the page what it kept with an answer", async () => {
    const action = { client_action_id: "c1", kind: "ask_agent", agent_id: "plans", request: "q" };
    stream.mockImplementationOnce((_path, _body, _signal, onEvent) => {
      onEvent({ type: "meta", runId: "r1", threadId: "t5" });
      onEvent({ type: "client_action", data: action });
      return Promise.resolve(true);
    });
    page.runClientAction.mockImplementation((_action, turn: AssistantAgentRequest) => {
      turn.keep({ plan: "p0" });
      turn.keep({ plan: "p1" });
      return Promise.resolve({ ok: true, answer: "ready" });
    });
    stream.mockResolvedValueOnce(true);

    await sendMessage("plan it");

    expect(page.setAssistantRecords).toHaveBeenLastCalledWith([
      { turnId: "c1", record: { plan: "p1" } },
    ]);
  });

  it("sends what was written meanwhile one by one, once nothing waits for the user", async () => {
    let end = () => {};
    stream.mockImplementationOnce(async (_path, _body, _signal, onEvent) => {
      onEvent({ type: "meta", runId: "r1", threadId: "t8" });
      await new Promise<void>((resolve) => (end = resolve));
      return true;
    });
    const first = sendMessage("one");
    await vi.waitFor(() => expect(stream).toHaveBeenCalledTimes(1));
    queueMessage("two");
    queueMessage("three");
    queueMessage("four");
    dropQueued(chatStore.get().queue[1].key);
    expect(stream).toHaveBeenCalledTimes(1);

    page.registeredAgents.mockReturnValue([{ waits: true }]);
    end();
    await first;
    expect(stream).toHaveBeenCalledTimes(1);

    page.registeredAgents.mockReturnValue([]);
    answers("t8");
    goOn();
    await vi.waitFor(() => expect(stream).toHaveBeenCalledTimes(3));
    expect(stream.mock.calls.map(([, body]) => (body as { message: string }).message)).toEqual([
      "one",
      "two",
      "four",
    ]);
    expect(chatStore.get().queue).toEqual([]);
  });

  it("holds the queue when an answer is stopped, and gives it back on leaving", async () => {
    answers("t9");
    stream.mockImplementationOnce((_path, _body, _signal, onEvent) => {
      onEvent({ type: "meta", runId: "r1", threadId: "t9" });
      return new Promise(() => {});
    });
    void sendMessage("one");
    await vi.waitFor(() => expect(stream).toHaveBeenCalledTimes(1));
    queueMessage("two");
    stopAnswer();
    goOn();
    expect(stream).toHaveBeenCalledTimes(1);
    composerStore.set({ text: "" });
    newThread();
    expect(chatStore.get().queue).toEqual([]);
    expect(composerStore.get().text).toBe("two");
  });

  it("shows an earlier conversation of a page's assistant and goes on with it", async () => {
    const read = () =>
      Promise.resolve([
        {
          question: "what is late",
          answer: "3 orders",
          at: 1,
          steps: [{ name: "query", ok: true }],
          record: { turn: "c0" },
        },
      ]);
    await openPast(
      { id: "analysis", name: "", description: "", run: vi.fn(), past: { list: vi.fn(), read } },
      "a1",
    );
    expect(chatStore.get().items.map(({ content }) => content)).toEqual([
      "what is late",
      "3 orders",
    ]);
    expect(page.setAssistantRecords.mock.lastCall?.[0]).toMatchObject([{ record: { turn: "c0" } }]);
    expect(composerStore.get().agent).toBe("analysis");
  });

  it("asks again what went wrong, with the files and to whom it went", async () => {
    const file = new File(["a,b"], "rows.csv", { type: "text/csv" });
    stream.mockRejectedValueOnce(new TypeError("offline"));
    await sendMessage("read it", { files: [file], agent: "cypher" });
    expect(chatStore.get().items.at(-1)?.error).toBeDefined();

    answers("t6");
    askAgain();

    await vi.waitFor(() => expect(stream).toHaveBeenCalledTimes(2));
    expect(stream.mock.calls[1]?.[1]).toMatchObject({
      message: "read it",
      agent: "cypher",
      files: [{ name: "rows.csv", text: "a,b" }],
    });
  });

  it("ends with the reason when an attached file cannot be read", async () => {
    const file = new File(["x"], "gone.txt");
    file.text = () => Promise.reject(new DOMException("gone", "NotReadableError"));

    await sendMessage("read it", { files: [file] });

    expect(stream).not.toHaveBeenCalled();
    expect(chatStore.get().running).toBe(false);
    expect(chatStore.get().items.at(-1)?.error?.text).toContain("gone.txt");
  });

  it("puts what a page suggests before the user, and sends only what it asks to send", () => {
    composerStore.set({ text: "" });
    askInPanel({ text: "Every night", draft: true });
    expect(stream).not.toHaveBeenCalled();
    expect(composerStore.get()).toMatchObject({ text: "Every night", agent: "" });
    askInPanel({ text: "Every week", draft: true });
    expect(composerStore.get().text).toBe("Every week");

    // What the user has written themselves stays.
    composerStore.set({ text: "Every week, at nine" });
    askInPanel({ text: "Every month", draft: true });
    expect(composerStore.get().text).toBe("Every week, at nine\nEvery month");

    answers("t7");
    askInPanel({ text: "go" });
    expect(chatStore.get().items[0]).toMatchObject({ content: "go" });
  });

  it("has the conversation again after the page is loaded again, and waits for its answer", async () => {
    vi.useFakeTimers();
    const asked = {
      role: "user",
      content: "How many orders?",
      run_id: "r1",
      tool_calls: [],
      tool_call_ids: [],
      is_error: false,
    };
    const answer = { ...asked, role: "assistant", content: "Twelve." };
    const thread = await api.getThread("t9");
    const stored = (status: string, messages: unknown[]) =>
      ({ ...thread, messages, runs: { r1: { created_at: 1, status } } }) as never;
    api.getThread
      .mockResolvedValueOnce(stored("running", [asked]))
      .mockResolvedValueOnce(stored("succeeded", [asked, answer]));
    api.getExecution
      .mockResolvedValueOnce({ status: "running" })
      .mockResolvedValueOnce({ status: "succeeded" });
    window.sessionStorage.setItem("bkn-studio.assistant.thread", "t9");

    await restoreThread();
    expect(chatStore.get()).toMatchObject({ threadId: "t9", running: true });
    expect(chatStore.get().items[0]).toMatchObject({ content: "How many orders?" });
    await vi.advanceTimersByTimeAsync(5000);
    expect(chatStore.get().running).toBe(false);
    expect(chatStore.get().items[1]).toMatchObject({ content: "Twelve." });

    // A conversation started by the user is not one to come back to.
    newThread();
    expect(window.sessionStorage.getItem("bkn-studio.assistant.thread")).toBeNull();
    vi.useRealTimers();
  });

  const question = {
    role: "user",
    content: "Open the catalog",
    run_id: "r1",
    tool_calls: [],
    tool_call_ids: [],
    is_error: false,
  };
  const action = { client_action_id: "c1", kind: "navigate", page_id: "data-catalog" };
  const storedRun = async (threadId: string, status: string, paused: unknown = null) =>
    ({
      ...(await api.getThread(threadId)),
      messages: [question],
      runs: { r1: { created_at: 1, status } },
      paused,
    }) as never;

  /** Sends a question whose answer stays on its way, and leaves it for a new conversation. */
  async function leftRunning(threadId: string) {
    let signal: AbortSignal | undefined;
    stream.mockImplementationOnce((_path, _body, given: AbortSignal, onEvent) => {
      signal = given;
      onEvent({ type: "meta", runId: "r1", threadId });
      return new Promise(() => undefined);
    });
    void sendMessage("Open the catalog");
    await vi.waitFor(() => expect(chatStore.get().threadId).toBe(threadId));
    newThread();
    expect(signal?.aborted).toBe(true);
    expect(api.cancelExecution).not.toHaveBeenCalled();
  }

  it("comes back to an answer left running, and does what it then asks of the page", async () => {
    await leftRunning("t10");
    const running = await storedRun("t10", "running");
    const paused = await storedRun("t10", "paused");
    api.getThread.mockResolvedValueOnce(running).mockResolvedValueOnce(paused);
    api.getExecution.mockResolvedValueOnce({ status: "paused", client_action: action });
    page.runClientAction.mockResolvedValueOnce({ ok: true });
    stream.mockResolvedValueOnce(true);
    vi.useFakeTimers();

    await openThread("t10");
    expect(chatStore.get().running).toBe(true);
    expect(chatStore.get().items[0]).toMatchObject({ content: "Open the catalog" });
    await vi.advanceTimersByTimeAsync(2000);

    expect(page.runClientAction).toHaveBeenCalledWith(action, expect.anything());
    expect(stream.mock.calls[1]?.slice(0, 2)).toEqual([
      "/executions/r1/resume",
      { client_action_id: "c1", ok: true },
    ]);
    expect(chatStore.get().running).toBe(false);
    vi.useRealTimers();
  });

  it("does the page action of a run that stopped for it while the user was away", async () => {
    const stopped = await storedRun("t11", "paused", { run_id: "r1", client_action: action });
    api.getThread.mockResolvedValueOnce(stopped).mockResolvedValueOnce(stopped);
    api.getExecution.mockResolvedValueOnce({ status: "paused", client_action: action });
    page.runClientAction.mockResolvedValueOnce({ ok: true });
    stream.mockResolvedValueOnce(true);
    vi.useFakeTimers();

    await openThread("t11");
    await vi.advanceTimersByTimeAsync(2000);

    expect(page.runClientAction).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("puts nothing read back of a dropped answer into a conversation chosen meanwhile", async () => {
    let answer: (run: object) => void = () => undefined;
    api.getExecution.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    stream.mockImplementationOnce((_path, _body, _signal, onEvent) => {
      onEvent({ type: "meta", runId: "r1", threadId: "t20" });
      return Promise.resolve(false);
    });
    const sent = sendMessage("Open the catalog");
    await vi.waitFor(() => expect(api.getExecution).toHaveBeenCalled());
    newThread();
    answer({ status: "succeeded", result: { answer: "of the other one" } });
    await sent;
    expect(chatStore.get().items).toEqual([]);
  });

  it("cancels a followed run with Stop", async () => {
    api.getThread.mockResolvedValueOnce(await storedRun("t12", "running"));

    await openThread("t12");
    stopAnswer();

    expect(api.cancelExecution).toHaveBeenCalledWith("r1");
    expect(chatStore.get().running).toBe(false);
  });

  it("leaves the running answer as it was when another conversation cannot be read", async () => {
    let signal: AbortSignal | undefined;
    stream.mockImplementationOnce((_path, _body, given: AbortSignal, onEvent) => {
      signal = given;
      onEvent({ type: "meta", runId: "r1", threadId: "t13" });
      return new Promise(() => undefined);
    });
    void sendMessage("hello");
    await vi.waitFor(() => expect(chatStore.get().threadId).toBe("t13"));
    api.getThread.mockRejectedValueOnce(new Error("offline"));

    await expect(openThread("t14")).rejects.toThrow("offline");

    expect(signal?.aborted).toBe(false);
    expect(chatStore.get()).toMatchObject({ threadId: "t13", running: true });
  });

  it("shows only the conversation asked for last, and none over a message sent since", async () => {
    const thread = await api.getThread("x");
    const late: (() => void)[] = [];
    const later = (threadId: string) =>
      api.getThread.mockImplementationOnce(
        () =>
          new Promise((resolve) => late.push(() => resolve({ ...thread, thread_id: threadId }))),
      );

    later("a");
    const first = openThread("a");
    await openThread("b");
    late[0]?.();
    await first;
    expect(chatStore.get().threadId).toBe("b");

    later("c");
    const chosen = openThread("c");
    answers("b");
    await sendMessage("meanwhile");
    late[1]?.();
    await chosen;
    expect(chatStore.get().threadId).toBe("b");
    expect(chatStore.get().items[0]).toMatchObject({ content: "meanwhile" });
  });

  it("cancels a run stopped before the server named it", async () => {
    let signal: AbortSignal | undefined;
    let say: Parameters<typeof streamAssistant>[3] = () => undefined;
    stream.mockImplementationOnce((_path, _body, given: AbortSignal, onEvent) => {
      signal = given;
      say = onEvent;
      return new Promise(() => undefined);
    });
    void sendMessage("hello");
    await vi.waitFor(() => expect(stream).toHaveBeenCalled());

    stopAnswer();
    newThread();
    expect(signal?.aborted).toBe(false);
    say({ type: "meta", runId: "r15", threadId: "t15" });

    expect(api.cancelExecution).toHaveBeenCalledExactlyOnceWith("r15");
    expect(signal?.aborted).toBe(true);
    expect(chatStore.get()).toMatchObject({ items: [], running: false });
  });

  it("puts no card of a decision into a conversation chosen meanwhile", async () => {
    answers("t16");
    await sendMessage("hello");
    let end: (terminal: boolean) => void = () => undefined;
    stream.mockImplementationOnce(() => new Promise((resolve) => (end = resolve)));
    const card = { approval_id: "a1", run_id: "r1", thread_id: "t16" } as Approval;
    const decided = decideInChat(card, { "1": { type: "approve" } });
    api.getThread.mockResolvedValueOnce({
      ...(await api.getThread("t17")),
      messages: [question],
    } as never);
    await openThread("t17");
    end(true);
    await decided;
    expect(chatStore.get().items.at(-1)?.approvals).toEqual([]);

    // Nor is a decision sent from a conversation that is no longer the one on screen.
    stream.mockClear();
    await decideInChat(card, { "1": { type: "approve" } });
    expect(stream).not.toHaveBeenCalled();
  });
});
