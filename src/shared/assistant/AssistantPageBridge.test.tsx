/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import "@/app/locales/i18n";

import { AssistantPageBridge } from "./AssistantPageBridge";
import { useAssistantPage, useAssistantRefresh } from "./hooks";
import {
  announceChanges,
  continueOnPage,
  getAssistantPage,
  runClientAction as runAction,
} from "./registry";
import type { AssistantAgentRequest, AssistantClientAction } from "./types";

const { message, modal } = vi.hoisted(() => ({
  message: { open: vi.fn(), info: vi.fn(), destroy: vi.fn() },
  modal: { confirm: vi.fn() },
}));

vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({ message, modal }),
}));

const filter = vi.fn();
const reload = vi.fn();
const emit = vi.fn();
const keep = vi.fn();
const answer = vi.fn<(request: AssistantAgentRequest) => Promise<string>>();

const turn = () => ({
  threadId: "t1",
  files: [],
  signal: new AbortController().signal,
  emit,
  keep,
});
const runClientAction = (action: AssistantClientAction) => runAction(action, turn());

function AgentPage() {
  useAssistantPage({
    agents: [{ id: "cypher", name: "Query", description: "Writes queries.", run: answer }],
  });
  return <p>editor</p>;
}

function ListPage({ dirty = false }: { dirty?: boolean }) {
  useAssistantPage({
    context: { dirty },
    actions: [
      {
        id: "filter_by_name",
        description: "Filter the list by name.",
        params: { type: "object", properties: { name: { type: "string" } }, required: ["name"] },
        run: (args) => void filter(args.name),
      },
    ],
  });
  useAssistantRefresh([{ type: "object_type", knId: "kn-1" }], reload, { dirty });
  return <p>list</p>;
}

function Schedules() {
  useAssistantRefresh([{ type: "schedule" }], reload);
  return null;
}

function renderAt(path: string, dirty = false) {
  const router = createMemoryRouter(
    [
      {
        element: (
          <>
            <Outlet />
            <AssistantPageBridge />
          </>
        ),
        children: [
          {
            path: "home",
            element: <ListPage dirty={dirty} />,
            handle: { assistant: { pageId: "home" } },
          },
          {
            path: "networks/:networkId",
            element: <ListPage />,
            handle: { assistant: { pageId: "kn.object-types", params: ["kn_id"] } },
          },
          {
            path: "query/:networkId",
            element: <AgentPage />,
            handle: { assistant: { pageId: "kn.cypher", params: ["kn_id"], agents: true } },
          },
          {
            path: "plain/:networkId",
            element: <p>plain</p>,
            handle: { assistant: { pageId: "plain", params: ["kn_id"] } },
          },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("assistant page bridge", () => {
  it("opens a page from the route table and answers with its context", async () => {
    const router = renderAt("/home");

    const result = await runClientAction({
      kind: "navigate",
      page_id: "kn.object-types",
      params: { kn_id: "a/b" },
    });

    expect(router.state.location.pathname).toBe("/networks/a%2Fb");
    expect(result.ok).toBe(true);
    expect(result.page).toMatchObject({ route_id: "kn.object-types", kn_id: "a/b" });
    expect(result.page.actions.map((action) => action.id)).toEqual(["filter_by_name"]);
  });

  it("refuses a page it does not have, and one without its parameter", async () => {
    renderAt("/home");

    await expect(runClientAction({ kind: "navigate", page_id: "nope" })).resolves.toMatchObject({
      ok: false,
    });
    await expect(
      runClientAction({ kind: "navigate", page_id: "kn.object-types", params: {} }),
    ).resolves.toMatchObject({ ok: false });
  });

  it("asks before leaving unsaved edits and stays when told to", async () => {
    modal.confirm.mockResolvedValue(false);
    const router = renderAt("/home", true);

    const result = await runClientAction({
      kind: "navigate",
      page_id: "kn.object-types",
      params: { kn_id: "kn-1" },
    });

    expect(modal.confirm).toHaveBeenCalledOnce();
    expect(result.ok).toBe(false);
    expect(router.state.location.pathname).toBe("/home");
  });

  it("asks before it leaves a form in an open dialog", async () => {
    modal.confirm.mockResolvedValue(false);
    const router = renderAt("/home");
    const go = () =>
      runClientAction({ kind: "navigate", page_id: "kn.cypher", params: { kn_id: "k" } });
    const { rerender } = render(
      <div className="ant-modal-wrap">
        <form />
      </div>,
    );

    await expect(go()).resolves.toMatchObject({ ok: false });
    expect(router.state.location.pathname).toBe("/home");

    // A closed dialog stays in the document, hidden.
    rerender(
      <div className="ant-modal-wrap" style={{ display: "none" }}>
        <form />
      </div>,
    );
    await expect(go()).resolves.toMatchObject({ ok: true });
    expect(modal.confirm).toHaveBeenCalledOnce();
  });

  it("runs only a registered action with arguments that fit its schema", async () => {
    renderAt("/home");
    const run = (action_id: string, params: Record<string, unknown>) =>
      runClientAction({ kind: "page_action", action_id, params });

    await expect(run("delete_all", {})).resolves.toMatchObject({ ok: false });
    await expect(run("filter_by_name", {})).resolves.toMatchObject({ ok: false });
    await expect(run("filter_by_name", { name: 1 })).resolves.toMatchObject({ ok: false });
    expect(filter).not.toHaveBeenCalled();
    await expect(run("filter_by_name", { name: "supplier" })).resolves.toMatchObject({ ok: true });
    expect(filter).toHaveBeenCalledWith("supplier");
  });

  it("lets the assistant of a page answer, once the page is there", async () => {
    answer.mockImplementation((request) => {
      request.emit({ type: "token", content: "12 " });
      request.emit({ type: "token", content: "rows" });
      return Promise.resolve("12 rows");
    });
    renderAt("/home");
    const ask: AssistantClientAction = {
      client_action_id: "c1",
      kind: "ask_agent",
      agent_id: "cypher",
      request: "count them",
    };

    await expect(runClientAction(ask)).resolves.toMatchObject({ ok: false });
    const opened = await runClientAction({
      kind: "navigate",
      page_id: "kn.cypher",
      params: { kn_id: "kn-1" },
    });
    expect(opened.page.agents).toEqual([
      { id: "cypher", name: "Query", description: "Writes queries." },
    ]);
    await expect(runClientAction(ask)).resolves.toMatchObject({ ok: true, answer: "12 rows" });

    expect(answer.mock.calls[0]?.[0]).toMatchObject({ turnId: "c1", text: "count them" });
    // What it said while it worked is not said again.
    expect(emit).toHaveBeenCalledTimes(2);
  });

  it("shows an answer that came in one piece, and says why one failed", async () => {
    renderAt("/query/kn-1");
    const ask: AssistantClientAction = { kind: "ask_agent", agent_id: "cypher", request: "q" };

    answer.mockResolvedValueOnce("done");
    await runClientAction(ask);
    expect(emit).toHaveBeenCalledExactlyOnceWith({ type: "token", content: "done" });

    answer.mockRejectedValueOnce(new Error("No model is set."));
    await expect(runClientAction(ask)).resolves.toMatchObject({
      ok: false,
      error: "No model is set.",
    });
  });

  it("goes on with the assistant of the page a request ends on", async () => {
    answer.mockResolvedValueOnce("made");
    const router = renderAt("/home");
    const request = { ...turn(), turnId: "c1", text: "make it" };

    await expect(
      continueOnPage("cypher", () => router.navigate("/query/kn-1"), request),
    ).resolves.toBe("made");

    expect(answer).toHaveBeenCalledExactlyOnceWith(request);
  });

  it("reloads what a change concerns", async () => {
    renderAt("/home");

    act(() => announceChanges([{ type: "metric", kn_id: "kn-1", id: "m" }]));
    act(() => announceChanges([{ type: "object_type", kn_id: "other", id: "a" }]));
    expect(reload).not.toHaveBeenCalled();
    act(() => announceChanges([{ type: "object_type", kn_id: "kn-1", id: "a" }]));

    await waitFor(() => expect(message.info).toHaveBeenCalledOnce());
    expect(reload).toHaveBeenCalledOnce();
  });

  it("offers a refresh instead of reloading over unsaved edits", () => {
    renderAt("/home", true);

    act(() => announceChanges([{ type: "object_type", kn_id: "kn-1", id: "a" }]));

    expect(reload).not.toHaveBeenCalled();
    expect(message.open).toHaveBeenCalledOnce();
  });

  it("offers a refresh on a page that says nothing of what it shows", () => {
    renderAt("/plain/kn-1");

    act(() => announceChanges([{ type: "metric", kn_id: "kn-2" }]));
    expect(message.open).not.toHaveBeenCalled();
    // The list of schedules in the assistant's panel is no part of the page.
    render(<Schedules />);
    act(() => announceChanges([{ type: "metric", kn_id: "kn-1" }]));

    expect(message.open).toHaveBeenCalledOnce();
    expect(screen.getByText("plain")).toBeInTheDocument();
    expect(getAssistantPage().actions).toEqual([]);

    // The page cannot say whether it has edits; an open form says it does.
    modal.confirm.mockResolvedValue(false);
    render(
      <div className="ant-drawer-open">
        <form />
      </div>,
    );
    const { content } = message.open.mock.calls[0]?.[0] as { content: ReactNode };
    render(content);
    fireEvent.click(screen.getByRole("button"));
    expect(modal.confirm).toHaveBeenCalledOnce();
  });

  it("tells the other tabs, and hears of theirs", async () => {
    const tabs: Channel[] = [];
    class Channel {
      onmessage?: (event: { data: unknown }) => void;
      postMessage = vi.fn();
      close = vi.fn();
      constructor() {
        tabs.push(this);
      }
    }
    vi.stubGlobal("BroadcastChannel", Channel);
    renderAt("/home");
    const change = { type: "object_type", kn_id: "kn-1", id: "a" } as const;

    act(() => announceChanges([change]));
    expect(tabs[0].postMessage).toHaveBeenCalledExactlyOnceWith([change]);
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    act(() => tabs[0].onmessage?.({ data: [change] }));
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(2));
    expect(tabs[0].postMessage).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});
