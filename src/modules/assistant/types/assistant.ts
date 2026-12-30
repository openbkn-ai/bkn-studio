/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

/** Shapes of `/api/bkn-agent/v1/me/assistant`, as bkn-agent serves them. */

import type { ResourceKey, UpstreamError } from "@/shared/agent-stream";

export type Listed<T> = { entries: T[]; total: number; next_cursor: string | null };

export type Decision =
  | { type: "approve" }
  | { type: "edit"; args: Record<string, unknown> }
  | { type: "reject"; message?: string };

export type ApprovalItem = {
  item_id: string;
  tool: string;
  args: Record<string, unknown>;
  title: string;
  target: string | null;
  impact: string[];
  /** Label and text of what is to be shown to its end, like code that would run. */
  whole: [string, string][];
  editable: string[];
  /** Written by the model; shown apart and labelled. */
  agent_reason: string | null;
  state: "waiting" | "running" | "done" | "failed" | "unknown";
  result: string | null;
  /** Where to look up whether the step ran, while that is not known. */
  record_link?: string | null;
  decision: Decision | null;
};

export type Approval = {
  approval_id: string;
  run_id: string;
  thread_id: string;
  /** The background run that asks; null for a card of the conversation. */
  task_id: string | null;
  status: "pending" | "decided" | "expired" | "superseded";
  expires_at: number;
  created_at: number;
  items: ApprovalItem[];
  /** Set on cards of a background run that may stop asking for the same action type. */
  same_action_allowed?: boolean;
  /** How many steps of the run have gone without asking, of at most 50. */
  same_action_used?: number;
};

export type TaskAction =
  | "decide"
  | "continue"
  | "undo"
  | "cancel"
  | "open"
  | "view_output"
  | "view_result"
  | "revert"
  | "abandon"
  | "rerun";

export type Task = {
  task_id: string;
  type: string;
  title: string;
  status:
    | "queued"
    | "starting"
    | "running"
    | "needs_attention"
    | "unknown"
    | "succeeded"
    | "failed"
    | "cancelled";
  reason: string | null;
  detail: string | null;
  summary: string | null;
  origin: string;
  group_id: string | null;
  schedule_id: string | null;
  thread_id: string | null;
  approval_id: string | null;
  link: string | null;
  actions: TaskAction[];
  changed_resources: (ResourceKey & { seq: number })[];
  usage: { input_tokens: number; cached_tokens: number; output_tokens: number };
  stale: boolean;
  created_at: number;
  finished_at: number | null;
  updated_at: number;
};

/** One task read by id: also its steps that had a card and what its conclusion says. */
export type TaskFacts = Task & {
  items: ApprovalItem[];
  changes: string[];
  needs_attention: boolean;
};

export type TaskSummary = {
  awaiting_confirmation: number;
  running: number;
  needs_attention: number;
};

/** A passage an answer rests on, found in the text where its block id is written. */
export type Citation = {
  index: number;
  document_name: string;
  block_id: string;
  page_no: number | null;
  section_path: string | null;
  excerpt: string;
};

/** Something of the platform by its name, with the link that opens it. */
export type Thing = { name: string; link: string };

/** What the user said of an answer. */
export type Mark = { feedback_id: string; rating: "right" | "wrong" };

export type TaskOutput = {
  run_id?: string;
  answer?: string;
  summary?: string;
  citations?: Citation[];
  feedback?: Mark | null;
};

export type OptimizationItem = {
  item_id: string;
  title: string;
  diff?: string;
  evidence?: { label?: string; link?: string }[];
  explanation?: string;
  reverted?: boolean;
  /** False when it can only be taken back in the project. */
  undoable?: boolean;
};

export type OptimizationResult = {
  items?: OptimizationItem[];
  validation?: { metric?: string; before?: number; after?: number }[];
  note?: string;
  link?: string;
  open?: boolean;
};

export type Thread = {
  thread_id: string;
  title: string;
  turns: number;
  input_tokens: number;
  cached_tokens: number;
  output_tokens: number;
  last_active_at: number;
};

export type ThreadTotals = Pick<
  Thread,
  "turns" | "input_tokens" | "cached_tokens" | "output_tokens"
>;

export type ThreadMessage = {
  role: "user" | "assistant" | "tool";
  content: string;
  tool_calls: string[];
  /** The ids of `tool_calls`, in their order; on a tool message, the one call it answers. */
  tool_call_ids: string[];
  /** On a tool message: the call failed or was turned down. */
  is_error: boolean;
  /** On a user message: the run it started, and the names of the files sent along. */
  run_id?: string | null;
  files?: string[];
};

export type ThreadRun = {
  created_at: number;
  status: "pending" | "running" | "paused" | "succeeded" | "failed" | "cancelled";
  assistant_result: AssistantResult;
  citations?: Citation[];
  incomplete_reason?: string | null;
  feedback?: Mark | null;
  error?: RunError | null;
};

export type RunError = { code?: string; detail?: string; upstream?: UpstreamError };

export type ClientAction = { client_action_id: string; kind: string } & Record<string, unknown>;

export type Execution = {
  run_id: string;
  thread_id: string;
  status: string;
  result?:
    ({ answer?: string; assistant_result?: AssistantResult } & Record<string, unknown>) | null;
  error?: RunError | null;
  approval?: Approval | null;
  client_action?: ClientAction | null;
};

export type ThreadDetail = Thread & {
  messages: ThreadMessage[];
  runs: Record<string, ThreadRun>;
  paused?: Execution | null;
  /** The cards the user was asked, oldest first. */
  approvals: Approval[];
  /** What was remembered on its own from the conversation. */
  memory_updates: Memory[];
};

export type Memory = {
  memory_id: string;
  kind: string;
  scope_type: "global" | "kn" | "project";
  scope_id: string;
  content: string;
  source: "explicit" | "inferred";
  thread_id: string | null;
  updated_at: number;
};

export type Settings = {
  follow_navigation: boolean;
  auto_memory: boolean;
  show_usage: boolean;
  /** Tools that change something without asking first, out of those that can. */
  unasked: string[];
  can_be_unasked: string[];
  /** How the user wants every answer; empty when only the shared Prompt applies. */
  instructions: string;
  summarize: SummarizeChoice;
  /** The context length each choice of `summarize` stands for. */
  summarize_after_tokens: Record<SummarizeChoice, number>;
};

/** When the earlier part of a long conversation is summarized; default follows the administrators. */
export type SummarizeChoice = "earlier" | "default" | "later";

export type UndoCall = {
  tool_call_id: string;
  tool: string;
  method: "POST" | "DELETE";
  path: string;
};

/** What a run saved, started or sent, shown beside its answer. */
export type AssistantResult = {
  memories?: { change: "saved" | "deleted"; memory: Memory }[];
  tasks?: (Partial<Task> & { title: string; type: string; required_edition?: string })[];
  /** What the tools came across, with the page that shows it: `page:<id>?<parameters>`. */
  things?: Thing[];
  /** The networks the answer is taken from; it is mostly about the last one. */
  networks?: string[];
  schedules?: Schedule[];
  messages?: Message[];
  /** What the answers of the Agents that were sent out rest on. */
  sources?: Citation[];
  undo?: UndoCall[];
  /** What pages keep with the answers of their assistants, by the call that asked them. */
  pages?: { call_id: string; record: Record<string, unknown> }[];
};

export type Schedule = {
  schedule_id: string;
  title: string;
  kind: "reminder" | "digest" | "subagent" | "kn_optimize";
  trigger: "time" | "event" | "goal";
  status: "active" | "paused" | "finished" | "expired" | "deleted";
  notify_policy: "always" | "on_problem" | "never";
  timezone: string;
  /** When it runs, in words. */
  recurrence: string | null;
  text: string | null;
  goal: string | null;
  budget: string | null;
  scope: string | null;
  channels: string[];
  condition: {
    name?: string;
    operator?: string | null;
    target?: number | null;
    last_text?: string | null;
    checked_at?: number | null;
  } | null;
  next_runs: number[];
  last_run_time: number | null;
  expire_time: number | null;
  actions: ("pause" | "resume" | "renew" | "delete")[];
};

/** One schedule read by id also tells its last runs and what those of 30 days used. */
export type ScheduleDetail = Schedule & {
  runs?: Task[];
  usage?: { input_tokens: number; cached_tokens: number; output_tokens: number };
};

export type Person = { id: string; name: string };

export type Recipient = Person & { account: string; departments: string[] };

export type Message = {
  message_id: string;
  sender: Person;
  recipients: Person[];
  body: string;
  links: string[];
  created_at: number;
  read_at: number | null;
};

export type HistoryEntry = {
  kind: "task" | "schedule" | "approval" | "conversation" | "message";
  id: string;
  title: string;
  outcome: string | null;
  at: number;
  link: string | null;
};

export type UsageTokens = {
  input_tokens: number;
  cached_tokens: number;
  output_tokens: number;
  calls: number;
  cache_hit_rate: number | null;
};

export type UsageReport = {
  from: string;
  to: string;
  entries: (UsageTokens & { day?: string; source?: string; model?: string })[];
  total: UsageTokens;
  daily_limit: { limit: number; used: number; left: number } | null;
};
