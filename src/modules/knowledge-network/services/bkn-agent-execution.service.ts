/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

/**
 * Client for the BKN Agent user execution API. The model/tool loop runs on the server;
 * the browser submits a question, renders the SSE events, and can stop or recover a run.
 * Contract: docs/api/bkn-agent/bkn-agent.yaml in bkn-foundry (#2173).
 */

import i18n from "@/app/locales/i18n";
import { randomUUID } from "@/framework/compat/random-uuid";
import {
  makeAuthedFetch,
  type AgentTokenProvider,
} from "@/modules/knowledge-network/services/agent-chat.service";
import type { NormalizedAgentError } from "@/modules/knowledge-network/services/agent-error";
import {
  BknAgentExecutionError,
  parseExecutionFrame as parseStreamFrame,
  rejection,
  streamExecution,
  type ExecutionEvent as StreamEvent,
  type ExecutionStatus as StreamStatus,
  type TerminalStatus as StreamTerminalStatus,
  type UpstreamError,
} from "@/shared/agent-stream";

export { BknAgentExecutionError } from "@/shared/agent-stream";
export type { ExecutionUsage, UpstreamError } from "@/shared/agent-stream";

// The Agents called here run to their end: only the global assistant's runs wait for the user or
// a page and name what they changed.
export type ExecutionStatus = Exclude<StreamStatus, "paused">;
export type TerminalStatus = Exclude<StreamTerminalStatus, "paused">;
export type ExecutionEvent =
  | Exclude<StreamEvent, { type: "interrupt" | "client_action" | "resource_changed" | "terminal" }>
  | (Omit<Extract<StreamEvent, { type: "terminal" }>, "status"> & { status: TerminalStatus });
export const parseExecutionFrame = parseStreamFrame as (frame: string) => ExecutionEvent | null;

export const BKN_AGENT_EXECUTIONS_PATH = "/api/bkn-agent/v1/executions";

/** Fixed built-in Agent for Studio smart Q&A; its configuration is shared and server-side. */
export const SMART_QA_AGENT_ID = "studio_smart_qa";
export const EVAL_ASSISTANT_AGENT_ID = "eval_assistant";

export type ExecutionRecord = {
  run_id: string;
  thread_id: string;
  status: ExecutionStatus;
  result?: ({ answer?: string } & Record<string, unknown>) | null;
  error?: { code?: string; detail?: string; upstream?: UpstreamError } | null;
};

/** New idempotency key per send. */
export function newClientRequestId(): string {
  return randomUUID();
}

export type StartExecutionParams = {
  base: string;
  tokenProvider: AgentTokenProvider;
  /** A built-in Agent admitted on the public surface; smart Q&A when omitted. */
  agentId?: string;
  knId: string;
  message: string;
  /** Idempotency key: reuse it only to retry the same request. */
  clientRequestId: string;
  threadId?: string;
  /** A chat model the caller may use, instead of the Agent's own; fixed for a thread. */
  modelId?: string;
  /** More request context beside kn_id, for an Agent that needs it (the graph explorer's canvas). */
  context?: Record<string, unknown>;
  /**
   * Whether the model reasons before it answers: `enabled` or `disabled` for the whole run, or
   * `first` for the first model call of the question only (where it decides what the question
   * needs), not for the reads and answer after it. Left out, the model's own default decides,
   * which for a reasoning model is to think, often for minutes between tool calls.
   */
  thinking?: "enabled" | "disabled" | "first";
  signal?: AbortSignal;
  onEvent: (event: ExecutionEvent) => void;
};

/**
 * Starts one execution and streams its events until the connection closes. Returns the
 * terminal event, or null when the stream ended without one (for example a dropped
 * connection) or without a result it could read; callers then read the committed state
 * with getExecution.
 */
export async function startExecution(
  params: StartExecutionParams,
): Promise<Extract<ExecutionEvent, { type: "terminal" }> | null> {
  const terminal = await streamExecution({
    url: `${params.base}${BKN_AGENT_EXECUTIONS_PATH}`,
    fetchFn: makeAuthedFetch(params.tokenProvider),
    headers: params.thinking ? { "x-bkn-agent-thinking-mode": params.thinking } : undefined,
    body: {
      agent_id: params.agentId ?? SMART_QA_AGENT_ID,
      message: params.message,
      client_request_id: params.clientRequestId,
      ...(params.threadId ? { thread_id: params.threadId } : {}),
      ...(params.modelId ? { model_id: params.modelId } : {}),
      context: { ...params.context, kn_id: params.knId },
    },
    signal: params.signal,
    onEvent: params.onEvent as (event: StreamEvent) => void,
  });
  return terminal as Extract<ExecutionEvent, { type: "terminal" }> | null;
}

type RunParams = { base: string; tokenProvider: AgentTokenProvider; runId: string };

async function runRequest(
  { base, tokenProvider, runId }: RunParams,
  suffix: "" | "/cancel",
): Promise<ExecutionRecord> {
  const response = await makeAuthedFetch(tokenProvider)(
    `${base}${BKN_AGENT_EXECUTIONS_PATH}/${encodeURIComponent(runId)}${suffix}`,
    { method: suffix ? "POST" : "GET", headers: { Accept: "application/json" } },
  );
  if (!response.ok) throw await rejection(response);
  return (await response.json()) as ExecutionRecord;
}

/** Reads the committed state and final result of a run. */
export function getExecution(params: RunParams): Promise<ExecutionRecord> {
  return runRequest(params, "");
}

/** Requests a stop; the returned state is what the server has actually committed. */
export function cancelExecution(params: RunParams): Promise<ExecutionRecord> {
  return runRequest(params, "/cancel");
}

/** Terminal codes worth a dedicated message; anything else uses the generic failure text. */
const TERMINAL_MESSAGE_KEYS: Record<string, string> = {
  "BknAgent.Chat.Timeout": "knowledgeNetwork.agentChat.execution.errors.timeout",
  "BknAgent.Model.Unavailable": "knowledgeNetwork.agentChat.execution.errors.modelUnavailable",
  "BknAgent.Model.Rejected": "knowledgeNetwork.agentChat.execution.errors.modelRejected",
  "BknAgent.Model.NoAnswer": "knowledgeNetwork.agentChat.execution.errors.modelNoAnswer",
  "BknAgent.Execution.Unavailable": "knowledgeNetwork.agentChat.execution.errors.unavailable",
  "BknAgent.Execution.Forbidden": "knowledgeNetwork.agentChat.execution.errors.forbidden",
};

const RETRYABLE_TERMINAL_CODES = new Set([
  "BknAgent.Chat.Timeout",
  "BknAgent.Model.Unavailable",
  "BknAgent.Model.NoAnswer",
  "BknAgent.Chat.Failed",
  "BknAgent.Execution.Failed",
  "BknAgent.Execution.Unavailable",
]);

/** User-facing error for a failed terminal event. */
export function terminalError(
  code: string | undefined,
  context: { detail?: string; upstream?: UpstreamError; runId?: string } = {},
): NormalizedAgentError {
  const known = code ? TERMINAL_MESSAGE_KEYS[code] : undefined;
  const base = known
    ? i18n.t(known)
    : (context.detail ?? i18n.t("knowledgeNetwork.agentChat.execution.errors.failed"));
  // The upstream's own message says what actually failed (for example the model
  // service cannot reach its database); keep it beside the category.
  const message = context.upstream?.message
    ? i18n.t("knowledgeNetwork.agentChat.execution.errors.withCause", {
        message: base,
        cause: context.upstream.message,
      })
    : base;
  const lines = [
    code && `code: ${code}`,
    context.upstream?.code && `upstream: ${context.upstream.code}`,
    context.runId && `run_id: ${context.runId}`,
  ].filter(Boolean);
  return {
    message,
    detail: lines.length ? lines.join("\n") : undefined,
    retryable: !code || RETRYABLE_TERMINAL_CODES.has(code),
  };
}

/** User-facing error for a request rejected before or while streaming. */
export function executionRequestError(error: unknown): NormalizedAgentError {
  if (error instanceof BknAgentExecutionError) {
    // A draft or missing built-in Agent surfaces as not found; explain the admin step.
    if (error.status === 404 && error.code === "BknAgent.NotFound") {
      return {
        message: i18n.t("knowledgeNetwork.agentChat.execution.errors.agentNotReady"),
        detail: error.detail,
        retryable: false,
      };
    }
    if (error.code === "BknAgent.Thread.Busy") {
      return {
        message: i18n.t("knowledgeNetwork.agentChat.execution.errors.threadBusy"),
        detail: error.detail,
        retryable: true,
      };
    }
    return {
      message: error.message,
      detail: error.detail,
      retryable: error.status >= 500 || error.status === 429,
    };
  }
  return {
    message: i18n.t("knowledgeNetwork.agentChat.execution.errors.network"),
    detail: error instanceof Error ? error.message : String(error),
    retryable: true,
  };
}
