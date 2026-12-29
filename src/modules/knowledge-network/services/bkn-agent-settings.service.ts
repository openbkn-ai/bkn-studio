/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

/**
 * Network and personal settings for the smart Q&A Agent. Both layers live in BKN Agent
 * and only add instructions or narrow tools and limits on top of the shared definition;
 * the server clamps anything beyond the layer above.
 */

import type { SupportedLocale } from "@/framework/runtime/types";

import {
  makeAuthedFetch,
  type AgentTokenProvider,
} from "@/modules/knowledge-network/services/agent-chat.service";
import {
  BknAgentExecutionError,
  SMART_QA_AGENT_ID,
} from "@/modules/knowledge-network/services/bkn-agent-execution.service";
import { isPlatformManagedTool } from "@/modules/knowledge-network/services/bkn-lifecycle.service";

const API = "/api/bkn-agent/v1";

export type AgentLimits = {
  max_turns?: number | null;
  max_tool_calls?: number | null;
  timeout_s?: number | null;
  max_output_tokens?: number | null;
  keep_tool_results?: number | null;
  data_result_chars?: number | null;
  schema_result_chars?: number | null;
  summarize_after_tokens?: number | null;
};

export type AgentSetting = {
  instruction?: string | null;
  /** null or absent follows the layer above. */
  allowed_tools?: string[] | null;
  limits?: AgentLimits | null;
};

export type AgentSettingLayer = {
  agent_id: string;
  setting: AgentSetting;
  /** 0 means nothing has been saved for this layer. */
  version: number;
  update_time?: number | null;
};

export type AgentEffective = {
  limits: AgentLimits;
  /** null means every tool the shared definition loads. */
  allowed_tools: string[] | null;
};

export type AgentConfig = {
  agent_id: string;
  name?: string | null;
  model?: string | null;
  status: string;
  shared: AgentEffective;
  network: AgentSettingLayer;
  user: AgentSettingLayer;
  effective: AgentEffective;
  /** Context Loader MCP surface; null is the service default. */
  mcp_profile?: McpProfileChoice | null;
  can_edit_network: boolean;
  /** Whether the caller holds admin-agent:manage. */
  can_edit_shared: boolean;
};

export type McpProfileChoice = "full" | "compact";

/** One source of an Agent's tools as configured; read-only. */
export type AgentToolSource = {
  type: string;
  /** builtin: the provider; agent: the Agent it calls; toolbox: the box. */
  provider?: string | null;
  agent_id?: string | null;
  box_id?: string | null;
  name?: string | null;
  /** Tool names it mounts; null means all it offers, or names known only at execution time. */
  names?: string[] | null;
  /** What each tool tells the model, when known before execution (built-in tools). */
  definitions?: AgentToolDefinition[] | null;
};

export type AgentToolDefinition = {
  name: string;
  description?: string | null;
  /** JSON Schema of the tool's arguments. */
  parameters?: {
    properties?: Record<string, ToolParameterSchema>;
    required?: string[];
  } | null;
};

export type ToolParameterSchema = {
  type?: string;
  items?: ToolParameterSchema;
  anyOf?: ToolParameterSchema[];
  description?: string;
  default?: unknown;
};

export type SharedAgent = {
  agent_id: string;
  name: string;
  model?: string | null;
  status: string;
  limits: AgentLimits;
  mcp_profile?: McpProfileChoice | null;
  /** Whether the Agent loads Context Loader; the MCP surface choice applies only then. */
  uses_context_loader: boolean;
  /** The tools the Agent mounts, by source. Older services omit it. */
  tools?: AgentToolSource[];
  /** Whether network and personal settings apply (smart Q&A); others are configured here only. */
  layered: boolean;
  /** Whether the caller holds admin-agent:manage. */
  can_edit: boolean;
  prompt_version?: number | null;
  /** The current Agent version and the initial one restore returns to. */
  version?: number | null;
  initial_version?: number | null;
  restorable: boolean;
  /** Whether the current version is not the initial one. */
  modified: boolean;
  update_user: string;
  update_time: number;
};

export type SharedUpdate = {
  /** null restores the service default surface. */
  mcp_profile?: McpProfileChoice | null;
  /** Empty string selects the platform default model. */
  model?: string;
  limits?: AgentLimits | null;
  status?: "draft" | "published";
};

export type SharedPrompt = {
  prompt: { prompt_id: string; current_version: number; content: string };
  /** Maximum historical Prompt version + 1, including after a rollback. */
  next_version?: number;
  source_language?: SupportedLocale | null;
  source_content?: string;
  source_content_sha256?: string;
  content_language?: SupportedLocale | null;
  translations?: Partial<Record<SupportedLocale, string>>;
};

/** What a version changed against the one before it. */
export type VersionChange = "model" | "tools" | "limits" | "prompt_version";

/** One snapshot of an Agent's whole configuration. */
export type AgentVersion = {
  version: number;
  model?: string | null;
  mcp_profile?: McpProfileChoice | null;
  limits?: AgentLimits | null;
  prompt_version?: number | null;
  prompt_content?: string | null;
  changes: VersionChange[];
  initial: boolean;
  current: boolean;
  create_user: string;
  create_time: number;
};

type Params = { base: string; tokenProvider: AgentTokenProvider; locale?: SupportedLocale };

async function request<T>(
  { base, tokenProvider, locale }: Params,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await makeAuthedFetch(tokenProvider, locale)(`${base}${API}${path}`, {
    ...init,
    headers: { Accept: "application/json", "Content-Type": "application/json", ...init.headers },
  });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    let message = response.statusText || `HTTP ${response.status}`;
    let code: string | undefined;
    try {
      const body = JSON.parse(text) as { code?: string; description?: string };
      code = body.code;
      message = body.description ?? message;
    } catch {
      /* Non-JSON gateway pages keep the status text. */
    }
    throw new BknAgentExecutionError(message, response.status, code, text || undefined);
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

const agentPath = (agentId: string) => encodeURIComponent(agentId);

export function getAgentConfig(params: Params & { knId: string }): Promise<AgentConfig> {
  return request(
    params,
    `/me/agents/${agentPath(SMART_QA_AGENT_ID)}/config?kn_id=${encodeURIComponent(params.knId)}`,
  );
}

export function saveUserSetting(
  params: Params & { setting: AgentSetting },
): Promise<AgentSettingLayer> {
  return request(params, `/me/agents/${agentPath(SMART_QA_AGENT_ID)}/setting`, {
    method: "PUT",
    body: JSON.stringify(params.setting),
  });
}

export function resetUserSetting(params: Params): Promise<AgentSettingLayer> {
  return request(params, `/me/agents/${agentPath(SMART_QA_AGENT_ID)}/setting`, {
    method: "DELETE",
  });
}

export function saveNetworkSetting(
  params: Params & { knId: string; setting: AgentSetting },
): Promise<AgentSettingLayer> {
  return request(
    params,
    `/networks/${encodeURIComponent(params.knId)}/agents/${agentPath(SMART_QA_AGENT_ID)}/setting`,
    { method: "PUT", body: JSON.stringify(params.setting) },
  );
}

export function resetNetworkSetting(params: Params & { knId: string }): Promise<AgentSettingLayer> {
  return request(
    params,
    `/networks/${encodeURIComponent(params.knId)}/agents/${agentPath(SMART_QA_AGENT_ID)}/setting`,
    { method: "DELETE" },
  );
}

/** The built-in Agents, in seeded order; Agents are not created from the console. */
export function listShared(params: Params): Promise<SharedAgent[]> {
  return request(params, "/admin/agents");
}

/** How much one user used the assistant: numbers only. */
export type AssistantUserQuota = {
  account_id: string;
  /** Empty when the directory cannot say. */
  name: string;
  today_tokens: number;
  month_tokens: number;
  /** The user's own daily limit, 0 for none; null follows everybody's. */
  daily_tokens: number | null;
};

export type AssistantQuotas = {
  /** The daily limit of everybody without one of their own, 0 for none. */
  daily_tokens: number;
  /** What the deployment came with. */
  deployed_tokens: number;
  entries: AssistantUserQuota[];
  total: number;
};

const ASSISTANT_QUOTA = "/admin/agents/global_assistant/quota";

export function getAssistantQuotas(
  params: Params & { limit: number; offset: number },
): Promise<AssistantQuotas> {
  return request(params, `${ASSISTANT_QUOTA}?limit=${params.limit}&offset=${params.offset}`);
}

/** Without an account it is everybody's limit. 0 is no limit, null takes the limit away again. */
export function setAssistantQuota(
  params: Params & { accountId?: string; dailyTokens: number | null },
): Promise<void> {
  return request(params, ASSISTANT_QUOTA, {
    method: "PUT",
    body: JSON.stringify({ account_id: params.accountId ?? "", daily_tokens: params.dailyTokens }),
  });
}

type AgentParams = Params & { agentId: string };

export function getShared(params: AgentParams): Promise<SharedAgent> {
  return request(params, `/admin/agents/${agentPath(params.agentId)}`);
}

export function updateShared(params: AgentParams & { update: SharedUpdate }): Promise<SharedAgent> {
  return request(params, `/admin/agents/${agentPath(params.agentId)}`, {
    method: "PUT",
    body: JSON.stringify(params.update),
  });
}

/** The Agent's versions, newest first; deleted ones are left out. */
export function listVersions(params: AgentParams): Promise<AgentVersion[]> {
  return request(params, `/admin/agents/${agentPath(params.agentId)}/versions`);
}

/** Makes a version current: its runtime and Prompt go back onto the Agent. */
export function activateVersion(params: AgentParams & { version: number }): Promise<SharedAgent> {
  return request(
    params,
    `/admin/agents/${agentPath(params.agentId)}/versions/${params.version}/activate`,
    { method: "POST" },
  );
}

/** Removes a version; the current and the initial one cannot go. */
export function deleteVersion(params: AgentParams & { version: number }): Promise<AgentVersion[]> {
  return request(params, `/admin/agents/${agentPath(params.agentId)}/versions/${params.version}`, {
    method: "DELETE",
  });
}

/** Back to what the built-in Agent shipped with: model, tools, limits and Prompt version. */
export function restoreShared(params: AgentParams): Promise<SharedAgent> {
  return request(params, `/admin/agents/${agentPath(params.agentId)}/restore`, {
    method: "POST",
  });
}

export function getSharedPrompt(params: AgentParams): Promise<SharedPrompt> {
  return request(params, `/admin/agents/${agentPath(params.agentId)}/prompt`);
}

export function publishSharedPrompt(
  params: AgentParams & { content: string; version: number; source_language?: SupportedLocale },
): Promise<SharedPrompt> {
  return request(params, `/admin/agents/${agentPath(params.agentId)}/prompt/versions`, {
    method: "POST",
    body: JSON.stringify({
      content: params.content,
      version: params.version,
      source_language: params.source_language,
    }),
  });
}

/** Context Loader tools never offered on the public surface, mirroring bkn-agent. */
const UNAVAILABLE_TOOLS = new Set([
  "run_code",
  "run_shell",
  "execute_tool",
  "execute_skill",
  "execute_native_tool",
]);

/** Tool names a user can choose from: lifecycle and unscoped tools are excluded. */
export function selectableTools(names: readonly string[]): string[] {
  return names.filter((name) => !isPlatformManagedTool(name) && !UNAVAILABLE_TOOLS.has(name));
}

/**
 * How bkn-agent treats a limit left unset everywhere: no tool-call cap at all, while every
 * other limit falls back to a service or model default.
 */
export function unsetLimitMeansNoCap(key: LimitKey): boolean {
  return key === "max_tool_calls";
}

/** Limits that only the public execution surface (smart Q&A) applies. */
export const CONTEXT_LIMIT_KEYS: readonly LimitKey[] = [
  "keep_tool_results",
  "data_result_chars",
  "schema_result_chars",
  "summarize_after_tokens",
];

const LIMIT_KEYS = [
  "max_turns",
  "max_tool_calls",
  "timeout_s",
  "max_output_tokens",
  "keep_tool_results",
  "data_result_chars",
  "schema_result_chars",
  "summarize_after_tokens",
] as const;
export type LimitKey = (typeof LIMIT_KEYS)[number];

/**
 * Sanity upper bounds, matching bkn-agent's AgentLimits. max_output_tokens is in
 * tokens; the real ceiling is the selected model's own limit, enforced when it runs.
 */
export const MAX_OUTPUT_TOKENS_UPPER_BOUND = 1_000_000;
export const LIMIT_MAX: Partial<Record<LimitKey, number>> = {
  max_output_tokens: MAX_OUTPUT_TOKENS_UPPER_BOUND,
};
export const AGENT_LIMIT_KEYS: readonly LimitKey[] = LIMIT_KEYS;

/** What a layer below may use, mirroring the server's merge: tools intersect, limits take the minimum. */
export function narrow(
  upper: AgentEffective,
  layer: AgentSetting | null | undefined,
): AgentEffective {
  if (!layer) return upper;
  const limits: AgentLimits = { ...upper.limits };
  for (const key of LIMIT_KEYS) {
    const wanted = layer.limits?.[key];
    const cap = upper.limits[key];
    if (wanted == null) continue;
    limits[key] = cap == null ? wanted : Math.min(cap, wanted);
  }
  const chosen = layer.allowed_tools;
  const allowed =
    chosen == null
      ? upper.allowed_tools
      : upper.allowed_tools == null
        ? [...chosen]
        : upper.allowed_tools.filter((name) => chosen.includes(name));
  return { limits, allowed_tools: allowed };
}

/** Maintain a translation on one existing version; never publish a new Prompt. */
export function saveSharedPromptTranslation(
  params: AgentParams & {
    version: number;
    language: SupportedLocale;
    content: string;
    source_language: SupportedLocale;
    source_content_sha256: string;
  },
): Promise<SharedPrompt> {
  return request(
    params,
    `/admin/agents/${agentPath(params.agentId)}/prompt/versions/${params.version}/translations/${params.language}`,
    {
      method: "PUT",
      body: JSON.stringify({
        content: params.content,
        source_language: params.source_language,
        source_content_sha256: params.source_content_sha256,
      }),
    },
  );
}
