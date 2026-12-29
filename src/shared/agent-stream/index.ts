/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

/**
 * Server-sent events of a BKN Agent execution: the typed events, their parser and the request
 * that streams them. Contract: docs/api/bkn-agent/bkn-agent.yaml in bkn-foundry.
 */

import i18n from "@/app/locales/i18n";

export type ExecutionStatus =
  "pending" | "running" | "paused" | "succeeded" | "failed" | "cancelled";
/** paused: the run waits for the user's decision or for a page action. */
export type TerminalStatus = "succeeded" | "failed" | "cancelled" | "paused";

/** Something a page shows, so that the page can reload just it. */
export type ResourceKey = {
  type: string;
  kn_id?: string | null;
  id?: string;
  /** The identities of the instances that changed. */
  instances?: Record<string, unknown>[];
};

export type ExecutionUsage = {
  input_tokens?: number;
  cached_tokens?: number;
  output_tokens?: number;
  total_tokens?: number;
};

export type ExecutionEvent =
  | { type: "meta"; runId: string; threadId: string }
  | { type: "token"; content: string }
  | { type: "reasoning"; content: string }
  | { type: "tool_started"; id: string; name: string; input: unknown }
  | {
      type: "tool_finished";
      id: string;
      name: string;
      status: "succeeded" | "failed";
      output: unknown;
      error?: unknown;
      /** unavailable: the call did not go through; error: the tool returned one. */
      errorKind?: "unavailable" | "error";
      durationMs?: number;
      /** What a built-in tool planned so far, under its result key, for showing it early. */
      progress?: Record<string, unknown>;
    }
  | { type: "usage"; usage: ExecutionUsage | null }
  | {
      type: "result";
      answer: string;
      /** The whole result, for an Agent whose result carries more than the answer. */
      content: Record<string, unknown>;
    }
  /** A confirmation card, as the server describes it. */
  | { type: "interrupt"; data: Record<string, unknown> }
  /** Something the page is asked to do, as the server describes it. */
  | { type: "client_action"; data: Record<string, unknown> }
  | { type: "resource_changed"; resources: ResourceKey[] }
  | {
      type: "terminal";
      status: TerminalStatus;
      code?: string;
      /** The server's localized text for the code. */
      detail?: string;
      /** The upstream service's own error, when it gave one. */
      upstream?: UpstreamError;
      runId?: string;
    };

export type UpstreamError = { code?: string; message?: string };

/** HTTP-level rejection before a stream starts, carrying the server's localized envelope. */
export class BknAgentExecutionError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly detail?: string,
  ) {
    super(message);
    this.name = "BknAgentExecutionError";
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function str(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/** One SSE frame's event name and data text; null for a frame without data. */
function frameParts(frame: string): { name: string; text: string } | null {
  let name = "message";
  const dataLines: string[] = [];
  for (const line of frame.split("\n")) {
    if (line.startsWith("event:")) name = line.slice(6).trim();
    else if (line.startsWith("data:")) dataLines.push(line.slice(5).replace(/^ /, ""));
  }
  return dataLines.length ? { name, text: dataLines.join("\n") } : null;
}

/** Maps one SSE frame to a typed event; unknown or malformed frames are ignored. */
export function parseExecutionFrame(frame: string): ExecutionEvent | null {
  const parts = frameParts(frame);
  if (!parts) return null;
  try {
    return eventOf(parts.name, asRecord(JSON.parse(parts.text)));
  } catch {
    return null;
  }
}

function eventOf(name: string, data: Record<string, unknown> | null): ExecutionEvent | null {
  if (!data) return null;
  switch (name) {
    case "meta":
      return { type: "meta", runId: str(data.run_id) ?? "", threadId: str(data.thread_id) ?? "" };
    case "token":
      return typeof data.content === "string" ? { type: "token", content: data.content } : null;
    case "reasoning":
      return typeof data.content === "string" ? { type: "reasoning", content: data.content } : null;
    case "tool_started":
      return {
        type: "tool_started",
        id: str(data.tool_call_id) ?? "",
        name: str(data.name) ?? "",
        input: data.input,
      };
    case "tool_finished":
      return {
        type: "tool_finished",
        id: str(data.tool_call_id) ?? "",
        name: str(data.name) ?? "",
        status: data.status === "failed" ? "failed" : "succeeded",
        output: data.output,
        error: data.error,
        errorKind:
          data.error_kind === "unavailable"
            ? "unavailable"
            : data.status === "failed"
              ? "error"
              : undefined,
        durationMs: typeof data.duration_ms === "number" ? data.duration_ms : undefined,
        ...(asRecord(data.progress) ? { progress: asRecord(data.progress) ?? undefined } : {}),
      };
    case "usage":
      return {
        type: "usage",
        usage: data.available ? asRecord(data.usage) : null,
      };
    case "result": {
      const content = asRecord(data.content) ?? {};
      return { type: "result", answer: str(content.answer) ?? "", content };
    }
    case "interrupt":
      return { type: "interrupt", data };
    case "client_action":
      return { type: "client_action", data };
    case "resource_changed":
      return Array.isArray(data.resources)
        ? { type: "resource_changed", resources: data.resources as ResourceKey[] }
        : null;
    case "terminal": {
      const status = data.status;
      const error = asRecord(data.error);
      const upstream = asRecord(error?.upstream);
      return {
        type: "terminal",
        status:
          status === "succeeded" || status === "cancelled" || status === "paused"
            ? status
            : "failed",
        code: str(error?.code),
        detail: str(error?.detail),
        upstream: upstream
          ? { code: str(upstream.code), message: str(upstream.message) }
          : undefined,
        runId: str(data.run_id),
      };
    }
    default:
      return null;
  }
}

/** A leading string field of an event's data, read from the raw text. */
function leadingString(text: string, key: string): string | undefined {
  const match = new RegExp(`"${key}"\\s*:\\s*("(?:[^"\\\\]|\\\\.)*")`).exec(text.slice(0, 2048));
  if (!match) return undefined;
  try {
    return str(JSON.parse(match[1]));
  } catch {
    return undefined;
  }
}

/**
 * A frame whose data is not JSON (a value the server wrote as `Infinity`, say) is not dropped
 * unseen. It is logged; a lost tool result stands as a failed call, so the step shows it
 * failed instead of vanishing; and a lost result sends the caller to the committed run.
 */
function unreadable(
  name: string,
  text: string,
  error: unknown,
  runId: string,
): ExecutionEvent | null {
  console.error(
    `bkn-agent run ${runId || "(unknown)"}: its ${name} event (${text.length} characters) is not JSON and could not be read: ${
      error instanceof Error ? error.message : String(error)
    }`,
  );
  if (name !== "tool_finished") return null;
  return {
    type: "tool_finished",
    // The server writes the call id and tool name first, ahead of any output that could break.
    id: leadingString(text, "tool_call_id") ?? "",
    name: leadingString(text, "name") ?? "",
    status: "failed",
    output: undefined,
    error: i18n.t("knowledgeNetwork.agentChat.execution.errors.unreadableStep"),
    errorKind: "error",
  };
}

export async function rejection(response: Response): Promise<BknAgentExecutionError> {
  const text = await response.text().catch(() => "");
  let envelope: Record<string, unknown> | null = null;
  try {
    envelope = asRecord(JSON.parse(text));
  } catch {
    /* Non-JSON gateway pages fall back to the status text. */
  }
  const code = str(envelope?.code);
  const message =
    str(envelope?.description) ??
    str(envelope?.message) ??
    (response.statusText || `HTTP ${response.status}`);
  return new BknAgentExecutionError(message, response.status, code, text || undefined);
}

export type ExecutionStreamRequest = {
  url: string;
  /** Adds the sign-in to the request. */
  fetchFn: typeof fetch;
  headers?: Record<string, string>;
  body: unknown;
  signal?: AbortSignal;
  onEvent: (event: ExecutionEvent) => void;
};

/**
 * Posts a request that answers with execution events and passes each on until the connection
 * closes. Returns the terminal event, or null when the stream ended without one (for example a
 * dropped connection) or without a result it could read; callers then read the committed state.
 */
export async function streamExecution({
  url,
  fetchFn,
  headers,
  body,
  signal,
  onEvent,
}: ExecutionStreamRequest): Promise<Extract<ExecutionEvent, { type: "terminal" }> | null> {
  const response = await fetchFn(url, {
    method: "POST",
    headers: { Accept: "text/event-stream", "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) throw await rejection(response);
  if (!response.body) return null;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let terminal: Extract<ExecutionEvent, { type: "terminal" }> | null = null;
  let runId = "";
  let resultLost = false;
  for (;;) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done }).replace(/\r\n/g, "\n");
    const frames = buffer.split("\n\n");
    buffer = done ? "" : (frames.pop() ?? "");
    for (const frame of frames) {
      const parts = frameParts(frame);
      if (!parts) continue;
      let event: ExecutionEvent | null;
      try {
        event = eventOf(parts.name, asRecord(JSON.parse(parts.text)));
      } catch (error) {
        resultLost ||= parts.name === "result";
        event = unreadable(parts.name, parts.text, error, runId);
      }
      if (!event) continue;
      if (event.type === "meta") runId = event.runId;
      if (event.type === "terminal") terminal = event;
      onEvent(event);
    }
    // A run that succeeded but whose result could not be read ends as if the stream had
    // dropped: the caller reads the committed result instead of going without one.
    if (done) return resultLost && terminal?.status === "succeeded" ? null : terminal;
  }
}
