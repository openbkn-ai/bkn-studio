/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { EvalHelpTooltip } from "./EvalFieldLabel";
import { evalTerm } from "./eval-terminology";

import { ReloadOutlined } from "@ant-design/icons";
import { Alert, Button, Space, Tag } from "antd";
import axios from "axios";
import { transformPrecisionSafeJSONRequest } from "@/framework/request/precision-safe-json";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useAppServices } from "@/framework/context/use-app-services";
import { AiPanelActions } from "@/framework/ui/common/AiPanelActions";
import {
  AiConversationPanel,
  type AiConversationMessage,
} from "@/modules/knowledge-network/components/shared/AiConversationPanel";
import { AiPromptComposer } from "@/modules/knowledge-network/components/shared/AiPromptComposer";
import {
  EvalRepairPanel,
  type EvalRepairController,
  type EvalRepairConversationView,
} from "./EvalRepairPanel";
import type { EvalRepairRequest } from "./eval-repair.service";

import {
  runEvalAssistant,
  type EvalAssistantAction,
  type EvalAssistantWorkspaceContext,
  type EvalCaseDesignProposal,
} from "./eval-case-designer.service";
import {
  askAssistant,
  AssistantSlot,
  useAssistantPage,
  useAssistantPanel,
  type AssistantAgentRequest,
} from "@/shared/assistant";
import { Action, Card, Note, Receipt, ReviewList } from "@/shared/assistant/kit";
import styles from "./EvalAiGenerationDrawer.module.css";
import { EvalPaginatedTable as Table } from "./EvalPaginatedTable";
import {
  listEvalCaseResourcesPage,
  type EvalCaseResource,
  getEvalOverview,
  getM0Run,
  listRunCases,
  getRunCaseDetail,
  getEvalTemplateConfig,
  listEvalSuites,
  searchM0Runs,
  type EvalOverview,
} from "./m0-run.service";
import type { EvalTab, EvalTemplateRule } from "./types";
import { isLegacyDescriptionRule } from "./eval-template-rules";
import {
  previewRuleApplication,
  type RuleApplicationRow,
  type RuleApplicationSample,
  type RuleApplicationSeed,
} from "./rule-application.service";
import { getCaseTargetSchema, type CaseSchema } from "./case-form.service";
import { useEvalTranslation } from "./useEvalTranslation";
import { workspaceUi } from "./workspace-ui-text";
import { randomUUID } from "@/framework/compat/random-uuid";

type RecommendationItem = {
  resource_id: string;
  resource_name: string;
  resource_kind: string;
  target_id?: string;
  target_name?: string;
  rule_id: string;
  rule_title: string;
  pending_count: number;
  status: "ready" | "blocked" | "unverified";
  configuration: string;
  execution: string;
  reason?: string;
  recommendation?: string;
  scenario?: RuleApplicationRow;
};
type RecommendationPreview = {
  items: RecommendationItem[];
  total: number;
  ready: number;
  blocked: number;
  confirmed_total: number;
  pending_total: number;
  discarded: number;
  scenarioCount: number;
  actionScenarios: boolean;
};
type Props = {
  networkId: string;
  open: boolean;
  onClose: () => void;
  onAdopted: () => void;
  activeTab?: EvalTab;
  onNavigate?: (tab: EvalTab, caseSection?: "library" | "suites") => void;
  onCreateCase?: () => void;
  onRunSelectedCases?: () => void;
  workspace?: Omit<EvalAssistantWorkspaceContext, "activeSection">;
  canManageCases?: boolean;
  onApplyRules?: (seed: RuleApplicationSeed) => void;
  repairRequest?: EvalRepairRequest;
  onClearRepair?: () => void;
  onRepairUpdated?: () => void;
  onRepairRun?: (run: import("./m0-run.service").M0Run) => void;
};

const EVAL_AGENT_ID = "eval";

/** What the assistant keeps between the requests of one conversation. */
type AssistantSession = {
  threadId?: string;
  actionThreads: Map<string, string>;
  /** The user's own words: only values named in them are kept as arguments. */
  said: string[];
};
const newSession = (): AssistantSession => ({ actionThreads: new Map(), said: [] });
/** By network and conversation of the panel. */
const panelSessions = new Map<string, AssistantSession>();

type AssistantCatalog = { resources: EvalCaseResource[]; rules: EvalTemplateRule[] };
type AssistantAnswer = {
  text: string;
  failed?: boolean;
  actions?: EvalAssistantAction[];
  proposal?: EvalCaseDesignProposal;
  preview?: RecommendationPreview;
};
/** What a turn of the panel shows under its answer. */
type PanelTurn = {
  id: string;
  actions?: EvalAssistantAction[];
  preview?: RecommendationPreview;
  chosen: string[];
  outcome?: "opened" | "dropped";
};
type RepairTurn = { requestId: string; threadId: string; turnId: string };

const tabLabels: Record<EvalTab, string> = {
  get overview() {
    return workspaceUi("overview");
  },
  get plan() {
    return workspaceUi("templateManagement");
  },
  get cases() {
    return workspaceUi("testSuiteManagement");
  },
  get runs() {
    return workspaceUi("runsAndDiagnostics");
  },
};

const tabExamples: Record<EvalTab, string[]> = {
  get overview() {
    return [
      workspaceUi("viewCurrentResourceCoverage"),
      workspaceUi("viewCasesAndRuns"),
      workspaceUi("whichResourcesHaveNoCoverage"),
    ];
  },
  get plan() {
    return [
      workspaceUi("checkWhetherTheCurrentRulesProvideCompleteCoverage"),
      workspaceUi("explainRequiredAndOptionalRules"),
      workspaceUi("suggestRulesForMissingScenarios"),
    ];
  },
  get cases() {
    return [
      workspaceUi("howDoICreateACase"),
      workspaceUi("howDoICreateATestSuiteFromThe"),
      workspaceUi("whichCasesCanRunNow"),
    ];
  },
  get runs() {
    return [
      workspaceUi("viewRecentRunRecords"),
      workspaceUi("analyzeFailedOrInconclusiveCases"),
      workspaceUi("howDoIConfigureARunPlan"),
    ];
  },
};

const assistantDestinations: Array<{
  key: string;
  label: string;
  tab: EvalTab;
  caseSection?: "library" | "suites";
}> = [
  {
    key: "overview",
    get label() {
      return workspaceUi("overview");
    },
    tab: "overview",
  },
  {
    key: "plan",
    get label() {
      return workspaceUi("templateManagement");
    },
    tab: "plan",
  },
  {
    key: "cases",
    get label() {
      return workspaceUi("testSuiteManagement");
    },
    tab: "cases",
  },
  {
    key: "runs",
    get label() {
      return workspaceUi("runsAndDiagnostics");
    },
    tab: "runs",
  },
];

const assistantActionLabels: Record<EvalAssistantAction["type"], string> = {
  get overview() {
    return workspaceUi("openOverview");
  },
  get plan() {
    return workspaceUi("openTemplateManagement");
  },
  get case_library() {
    return workspaceUi("openCaseLibrary");
  },
  get suites() {
    return workspaceUi("openTestSuites");
  },
  get runs() {
    return workspaceUi("openRunsAndDiagnostics");
  },

  get create_case() {
    return workspaceUi("knowledgeNetwork.eval.resourceOverview.createCase");
  },
  get run_selected_cases() {
    return workspaceUi("runSelectedCases");
  },
};

function assistantOverviewSnapshot(
  overview: EvalOverview,
): NonNullable<EvalAssistantWorkspaceContext["overview"]> {
  return {
    generatedAt: overview.generated_at,
    resources: {
      total: overview.resources.total,
      inScope: overview.resources.in_scope,
      excluded: overview.resources.excluded,
      covered: overview.resources.covered,
      evaluated: overview.resources.evaluated,
      passed: overview.resources.passed,
      problems: overview.resources.problems,
      uncovered: overview.resources.uncovered,
      unresolvedBindings: overview.resources.unresolved_bindings,
    },
    rulePoints: {
      enabledRules: overview.rule_points.enabled_rules,
      applicable: overview.rule_points.applicable,
      covered: overview.rule_points.covered,
      missing: overview.rule_points.missing,
      notReady: overview.rule_points.not_ready,
    },
    cases: {
      total: overview.cases.total,
      excluded: overview.cases.excluded,
      enabled: overview.cases.enabled,
      runnable: overview.cases.runnable,
      evaluated: overview.cases.evaluated,
      passed: overview.cases.passed,
      failed: overview.cases.failed,
      inconclusive: overview.cases.inconclusive,
      reviewRequired: overview.cases.review_required,
      executionFailed: overview.cases.execution_failed,
      inProgress: overview.cases.in_progress,
      cancelled: overview.cases.cancelled,
      notRun: overview.cases.not_run,
    },
    coverage: {
      resourcePercent: overview.coverage.resource_percent,
      rulePercent: overview.coverage.rule_percent,
      executionPercent: overview.coverage.execution_percent,
      passPercent: overview.coverage.pass_percent,
    },
  };
}

const catalogErrorMessage = (cause: unknown) => {
  if (axios.isAxiosError(cause)) {
    switch (cause.response?.status) {
      case 401:
        return workspaceUi("yourSessionHasExpiredSignInAgainAndRefresh");
      case 403:
        return workspaceUi("thisAccountCannotReadTheResourcesOrRules");
      case 404:
      case 503:
        return workspaceUi("theEvaluationContextServiceIsUnavailableUseRefreshIn");
      case 424:
        return workspaceUi("couldNotLoadResourcesOrRulesUseRefreshIn");
    }
  }
  return workspaceUi("cannotLoadResourcesAndRulesYetUseRefreshIn");
};

const planItemKey = (item: RecommendationItem) =>
  item.scenario?.key ??
  `${item.resource_kind}:${item.resource_id}:${item.target_id ?? ""}:${item.rule_id}`;

const selectableKeys = (preview: RecommendationPreview) =>
  preview.items.filter((item) => item.status !== "unverified").map(planItemKey);

function recommendationSeed(items: RecommendationItem[]): RuleApplicationSeed {
  const resources = new Map<string, { kind: string; id: string }>();
  const targets = new Map<string, NonNullable<RuleApplicationSeed["targets"]>[number]>();
  for (const item of items) {
    const resource_key = `${item.resource_kind}:${item.resource_id}`;
    resources.set(resource_key, { kind: item.resource_kind, id: item.resource_id });
    targets.set(JSON.stringify([resource_key, item.rule_id, item.target_id]), {
      resource_key,
      rule_id: item.rule_id,
      ...(item.target_id ? { target_id: item.target_id } : {}),
    });
  }
  return {
    ruleIds: [...new Set(items.map((item) => item.rule_id))],
    resources: [...resources.values()],
    targets: [...targets.values()],
    ...(items.some((item) => item.scenario)
      ? { scenarioRows: items.flatMap((item) => (item.scenario ? [item.scenario] : [])) }
      : {}),
  };
}

// Keep suggested arguments only when the user supplied their values. The source
// contract and editor still validate each field and the final save revalidates it.
function userSuppliedArgument(value: unknown, messages: string): unknown {
  if (Array.isArray(value)) {
    const items = value.map((item) => userSuppliedArgument(item, messages));
    return items.some((item) => item === undefined) ? undefined : items;
  }
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([left], [right]) => left.localeCompare(right))
        .flatMap(([key, item]) => {
          const supplied = userSuppliedArgument(item, messages);
          return supplied === undefined ? [] : [[key, supplied]];
        }),
    );
  }
  if (typeof value === "string" && value.trim())
    return messages.includes(value) ? value : undefined;
  if (value === undefined) return undefined;
  const literal =
    typeof value === "string" ? JSON.stringify(value) : transformPrecisionSafeJSONRequest(value);
  if (!/^(?:true|false|null|""|-?\d[\d.eE+-]*)$/.test(literal)) return undefined;
  const tokens: readonly string[] =
    messages.match(/""|[a-zA-Z_]+|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g) ?? [];
  return tokens.includes(literal) ? value : undefined;
}

function requiredArgumentPaths(
  schema: CaseSchema | undefined,
  args: Record<string, unknown>,
  prefix = "",
  depth = 0,
): string[] {
  if (!schema || depth > 12) return [];
  const properties = schema.properties as Record<string, CaseSchema> | undefined;
  return (Array.isArray(schema.required) ? schema.required : []).flatMap((name: unknown) => {
    if (typeof name !== "string") return [];
    const path = prefix + name;
    const value = Object.hasOwn(args, name) ? args[name] : undefined;
    const child = properties?.[name];
    if (
      child?.type === "object" &&
      (value === undefined || (value && typeof value === "object" && !Array.isArray(value)))
    ) {
      const missing = requiredArgumentPaths(
        child,
        (value ?? {}) as Record<string, unknown>,
        path + ".",
        depth + 1,
      );
      return missing.length || value !== undefined ? missing : [path];
    }
    return value === undefined ? [path] : [];
  });
}

const newMessage = (
  role: AiConversationMessage["role"],
  content: string,
  tone?: AiConversationMessage["tone"],
): AiConversationMessage => ({
  id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
  role,
  content,
  ...(tone ? { tone } : {}),
});

export function EvalAssistantDrawer({
  networkId,
  open,
  onClose,
  onAdopted,
  activeTab = "cases",
  onNavigate,
  onCreateCase,
  onRunSelectedCases,
  workspace,
  canManageCases = true,
  onApplyRules,
  repairRequest,
  onClearRepair,
  onRepairUpdated,
  onRepairRun,
}: Props) {
  const { t } = useEvalTranslation();
  const { runtimeConfig } = useAppServices();
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState("");
  const catalogRequest = useRef(0);
  const [aiGenerating, setAiGenerating] = useState(false);
  const [error, setError] = useState("");
  const [scan, setScan] = useState<{ resources: EvalCaseResource[]; total: number }>();
  const [rules, setRules] = useState<EvalTemplateRule[]>([]);
  const [conversation, setConversation] = useState<AiConversationMessage[]>([]);
  const [promptRequest, setPromptRequest] = useState<{ revision: number; value: string }>();
  const [proposal, setProposal] = useState<EvalCaseDesignProposal>();
  const [assistantActions, setAssistantActions] = useState<EvalAssistantAction[]>([]);
  const [preview, setPreview] = useState<RecommendationPreview>();
  const [selectedPreviewKeys, setSelectedPreviewKeys] = useState<string[]>([]);
  const aiAbortRef = useRef<AbortController | null>(null);
  const session = useRef(newSession());
  const panel = useAssistantPanel();
  const [turns, setTurns] = useState<PanelTurn[]>([]);
  const [repairTurn, setRepairTurn] = useState<RepairTurn>();
  const unaskedRepair = useRef<string | undefined>(undefined);
  const repairWaiter = useRef<{ after: number; done: (answer: AiConversationMessage) => void }>(
    undefined,
  );
  const repairController = useRef<EvalRepairController | null>(null);
  const [repairView, setRepairView] = useState<EvalRepairConversationView & { id: string }>();
  const onRepairViewChange = useCallback(
    (view: EvalRepairConversationView) => {
      if (repairRequest) setRepairView({ ...view, id: repairRequest.id });
    },
    [repairRequest],
  );
  const activeRepairView = repairView?.id === repairRequest?.id ? repairView : undefined;

  const enabledRules = useMemo(() => rules.filter((rule) => rule.enabled), [rules]);
  const examples = tabExamples[activeTab];
  const activeSection = tabLabels[activeTab];
  const locked = repairRequest ? Boolean(activeRepairView?.locked) : aiGenerating;

  const appendReply = (content: string, tone?: "error") =>
    setConversation((current) => [...current, newMessage("assistant", content, tone)]);

  const clearProposal = () => {
    setAssistantActions([]);
    setProposal(undefined);
    setPreview(undefined);
    setSelectedPreviewKeys([]);
  };

  const startNewConversation = () => {
    onClearRepair?.();
    aiAbortRef.current?.abort();
    aiAbortRef.current = null;
    session.current = newSession();
    setAiGenerating(false);
    setConversation([]);
    setPromptRequest(undefined);
    setError("");
    clearProposal();
  };

  useEffect(() => {
    if (!repairRequest) return;
    setCatalogLoading(false);
    aiAbortRef.current?.abort();
    session.current = newSession();
    setAiGenerating(false);
    setConversation([]);
    setError("");
    setPromptRequest(undefined);
    clearProposal();
  }, [repairRequest]);

  const loadCatalog = useCallback(async () => {
    const request = ++catalogRequest.current;
    setCatalogLoading(true);
    setCatalogError("");
    setScan(undefined);
    setRules([]);
    try {
      const [resourceScan, config] = await Promise.all([
        (async () => {
          const first = await listEvalCaseResourcesPage(networkId, "", "", 1, 100, true);
          const second =
            first.total > 100
              ? await listEvalCaseResourcesPage(networkId, "", "", 2, 100, true)
              : undefined;
          if (first.read_issues?.length || second?.read_issues?.length)
            throw new Error(workspaceUi("someResourcesHaveNotLoadedRefreshAndTryAgain"));
          return { resources: [...first.entries, ...(second?.entries ?? [])], total: first.total };
        })(),
        getEvalTemplateConfig(networkId),
      ]);
      if (catalogRequest.current !== request) return;
      setScan(resourceScan);
      const rules = config.rules.filter(
        (rule) => !isLegacyDescriptionRule(rule, config.execution_support?.[rule.id]?.check),
      );
      setRules(rules);
      return { resourceScan, rules };
    } catch (cause) {
      if (catalogRequest.current === request) setCatalogError(catalogErrorMessage(cause));
    } finally {
      if (catalogRequest.current === request) setCatalogLoading(false);
    }
  }, [networkId]);

  useEffect(() => {
    if (!open || repairRequest) return;
    void loadCatalog();
    return () => {
      catalogRequest.current += 1;
    };
  }, [open, loadCatalog, repairRequest]);

  const refreshCatalog = () => {
    void loadCatalog().then((loaded) => {
      if (!loaded) return;
      startNewConversation();
      appendReply(
        workspaceUi("refreshedResourcesAndRulesResourcesAndEnabledRulesLoaded", {
          value0: loaded.resourceScan.resources.length,
          value1: loaded.rules.filter((rule) => rule.enabled).length,
        }),
      );
    });
  };

  const loadAssistantWorkspace = async (
    goal: string,
    catalog: AssistantCatalog | undefined,
    signal: AbortSignal,
  ): Promise<EvalAssistantWorkspaceContext> => {
    const [overviewResult, suitesResult, runsResult] = await Promise.allSettled([
      getEvalOverview(networkId),
      listEvalSuites(networkId, 1),
      searchM0Runs(networkId, { page: 1, limit: 5 }),
    ]);
    const current: EvalAssistantWorkspaceContext = {
      ...workspace,
      activeSection,
      ruleCount: catalog ? catalog.rules.length : workspace?.ruleCount,
      resourceContextAvailable: Boolean(catalog),
    };
    if (overviewResult.status === "fulfilled") {
      current.overview = assistantOverviewSnapshot(overviewResult.value);
      current.caseCount = overviewResult.value.cases.total;
    }
    if (suitesResult.status === "fulfilled") current.suiteCount = suitesResult.value.total;
    if (runsResult.status === "fulfilled") {
      current.runCount = runsResult.value.total;
      current.recentRuns = {
        total: runsResult.value.total,
        entries: runsResult.value.entries.map((run) => ({
          id: run.id,
          ...(run.suite_name ? { suiteName: run.suite_name } : {}),
          executionStatus: run.execution_status,
          ...(run.quality_outcome ? { qualityOutcome: run.quality_outcome } : {}),
          plannedCases: run.progress.planned_cases,
          completedCases: run.progress.completed_cases,
          ...(run.created_at ? { createdAt: run.created_at } : {}),
        })),
      };
    }
    const quoted = [...goal.matchAll(/[“「"]([^”」"]+)[”」"]/g)].map((match) => match[1]);
    const requestedId = goal.match(
      /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i,
    )?.[0];
    if (
      requestedId ||
      /(?:采样|全量|证据|运行.*(?:详情|明细|结果)|分析.*运行)|\b(?:sampl(?:e|es|ed|ing)|full(?:[-\s]+(?:scan|dataset|coverage))?|evidence|run.*(?:details?|results?)|analy[sz](?:e|ing).*\bruns?\b)\b/i.test(
        goal,
      )
    ) {
      try {
        let candidates = runsResult.status === "fulfilled" ? runsResult.value.entries : [];
        const phrase = quoted.find((text) => text.length > 3);
        if (phrase)
          candidates = (await searchM0Runs(networkId, { page: 1, limit: 5, q: phrase }, signal))
            .entries;
        const id =
          requestedId ??
          (phrase ? undefined : current.selectedRunId) ??
          candidates.find((run) => run.execution_status === "completed")?.id;
        if (id) {
          const run = await getM0Run(networkId, id, signal);
          const cases = await listRunCases(networkId, id, undefined, undefined, signal);
          const members = [...cases.entries];
          let next = cases.next_cursor;
          const visited = new Set<string>();
          // Read pages only for this explicit evidence question. A single Run
          // is bounded to 50 summaries; raw Trace has a separate API and is not loaded.
          while (next && members.length < 50 && !visited.has(next)) {
            visited.add(next);
            const page = await listRunCases(networkId, id, next, undefined, signal);
            members.push(...page.entries);
            next = page.next_cursor;
          }
          const entries = [...new Map(members.map((item) => [item.id, item])).values()].slice(
            0,
            50,
          );
          const details: Array<Awaited<ReturnType<typeof getRunCaseDetail>> | undefined> =
            Array.from({ length: entries.length }, () => undefined);
          let index = 0;
          await Promise.all(
            Array.from({ length: Math.min(3, entries.length) }, async () => {
              while (index < entries.length) {
                const itemIndex = index++;
                try {
                  details[itemIndex] = await getRunCaseDetail(
                    networkId,
                    id,
                    entries[itemIndex].id,
                    run.result_revision ?? undefined,
                    signal,
                  );
                } catch (cause) {
                  if (signal.aborted) throw cause;
                }
              }
            }),
          );
          const loaded = details.flatMap((item) => (item ? [item] : []));
          current.runDetails = {
            id,
            executionStatus: run.execution_status,
            qualityOutcome: run.quality_outcome,
            resultRevision: run.result_revision,
            totalCases: Math.max(cases.total, run.progress?.planned_cases ?? 0),
            complete: loaded.length === Math.max(cases.total, run.progress?.planned_cases ?? 0),
            cases: loaded.map((item, itemIndex) => ({
              id: item.id,
              title: item.case_title,
              outcome: item.quality_outcome,
              querySummary: item.observation?.query_summary,
              facts: item.observation?.facts,
              evidenceStatus: item.observation?.evidence_status,
              failureClass: item.observation?.failure_class,
              actual:
                itemIndex >= 5
                  ? undefined
                  : JSON.stringify(item.observation?.normalized_output ?? {}).length <= 8192
                    ? item.observation?.normalized_output
                    : { omitted: workspaceUi("theResponseIsLargeOpenTheCaseResultTo") },
              findings: itemIndex < 5 ? item.findings.slice(0, 5) : undefined,
            })),
          };
          if (loaded.length !== Math.min(cases.total, 50))
            current.evidenceReadError = workspaceUi("someCaseDetailsCouldNotBeLoadedDoNot");
        }
      } catch {
        current.evidenceReadError = workspaceUi("couldNotLoadDetailsAndEvidenceForTheSpecified");
      }
    }
    return current;
  };

  /** One request to the assistant; `undefined` when the user stopped it. */
  const answerPrompt = async (
    prompt: string,
    catalog: AssistantCatalog | undefined,
    session: AssistantSession,
    signal: AbortSignal,
  ): Promise<AssistantAnswer | undefined> => {
    session.said.push(prompt);
    const currentWorkspace = await loadAssistantWorkspace(prompt, catalog, signal);
    if (signal.aborted) return;
    let assistantResources = catalog?.resources ?? [];
    let assistantRules = catalog?.rules ?? [];
    let actionInput: { resourceKey: string; schema?: CaseSchema } | undefined;
    if (
      /(?:生成|构建|编写|设计|创建|generate|build|design|create).*(?:用例|场景|cases?|scenarios?)/i.test(
        prompt,
      )
    ) {
      const quotes = /[“「"]([^”」"]+)[”」"]/g;
      const quoted = [...prompt.matchAll(quotes)].map((match) => match[1].trim());
      const unquoted = prompt.replace(quotes, " ");
      const readableActions = assistantResources.filter(
        (resource) => resource.kind === "action" && Boolean(resource.name),
      );
      const mentionedAsAction = readableActions.filter((resource) => {
        const escaped = resource.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        return new RegExp(`${escaped}["”」]?\\s*(?:行动|action\\b)`, "i").test(prompt);
      });
      let action = mentionedAsAction.length
        ? mentionedAsAction
        : readableActions.filter((resource) => quoted.includes(resource.name));
      if (!action.length) {
        action = readableActions.filter((resource) => unquoted.includes(resource.name));
      }
      if (!action.length && quoted.length === 1 && /行动|\baction\b/i.test(prompt)) {
        const result = await listEvalCaseResourcesPage(
          networkId,
          "action",
          quoted[0],
          1,
          100,
          true,
        );
        action = result.entries.filter(
          (resource) => resource.kind === "action" && resource.name === quoted[0],
        );
        if (action.length !== 1 || result.total > 100 || result.read_issues?.length)
          throw new Error(workspaceUi("actionTargetUnresolved"));
      }
      if (
        action.length > 1 &&
        (!action.every((resource) => quoted.includes(resource.name)) ||
          new Set(action.map((resource) => resource.name)).size !== action.length)
      )
        throw new Error(workspaceUi("actionTargetUnresolved"));
      const target = action.length === 1 ? action[0] : undefined;
      if (target) {
        assistantResources = [target];
        assistantRules = assistantRules.filter((rule) => rule.kind === "action");
        if (!assistantRules.length) throw new Error(workspaceUi("actionRuleRequired"));
        actionInput = { resourceKey: `action:${target.id}` };
        try {
          const form = await getCaseTargetSchema(target, networkId);
          actionInput.schema = form.available === false ? undefined : form.input;
        } catch {
          // Preflight supplies the authoritative contract or the reason it could not be read.
        }
      }
    }
    if (signal.aborted) return;
    const threadId = actionInput
      ? session.actionThreads.get(actionInput.resourceKey)
      : session.threadId;
    const result = await runEvalAssistant({
      base: typeof window === "undefined" ? "" : window.location.origin,
      tokenProvider: {
        getToken: () => runtimeConfig.auth.tokenManager.getAccessToken() ?? "",
        refresh: () => runtimeConfig.auth.tokenManager.refreshAccessToken(),
      },
      knId: networkId,
      goal: prompt,
      resources: assistantResources,
      rules: assistantRules,
      ...(actionInput ? { actionInput } : {}),
      workspace: currentWorkspace,
      ...(threadId ? { threadId } : {}),
      signal: signal,
    });
    if (signal.aborted) return;
    if (actionInput) {
      if (result.threadId) session.actionThreads.set(actionInput.resourceKey, result.threadId);
    } else {
      session.threadId = result.threadId;
    }
    if (!result.proposal) return { text: result.answer, actions: result.actions };
    if (!assistantResources.length) {
      return {
        text: workspaceUi("noResourcesAvailableForCaseGenerationHaveBeenLoaded"),
        failed: true,
      };
    }
    const suggestionsByPair = new Map<string, EvalCaseDesignProposal["suggestions"]>();
    for (const item of result.proposal.suggestions) {
      const key = `${item.resource_key}:${item.rule_id}`;
      const list = suggestionsByPair.get(key) ?? [];
      list.push(item);
      suggestionsByPair.set(key, list);
    }
    const targets = [...suggestionsByPair.values()].map(([item]) => ({
      resource_key: item.resource_key,
      rule_id: item.rule_id,
    }));
    if (!onApplyRules || !canManageCases) return { text: result.answer };
    const resourceKeys = new Set(targets.map((target) => target.resource_key));
    const request = {
      resources: assistantResources
        .filter((resource) => resourceKeys.has(`${resource.kind}:${resource.id}`))
        .map(({ kind, id }) => ({ kind, id })),
      rule_ids: [...new Set(targets.map((target) => target.rule_id))],
      targets,
      page: 1,
      limit: 100,
    };
    const readPreview = async (
      body: typeof request & { samples?: RuleApplicationSample[]; only_samples?: boolean },
    ) => {
      const first = await previewRuleApplication(networkId, body);
      const rows = [...first.entries];
      for (let page = 2; !signal.aborted && rows.length < Math.min(first.total, 200); page++) {
        const next = await previewRuleApplication(networkId, { ...body, page });
        if (!next.entries.length) break;
        rows.push(...next.entries);
      }
      return { rows, total: first.total };
    };
    const base = await readPreview(request);
    if (signal.aborted) return;
    const replaced = new Set<string>();
    const reasons = new Map<string, string>();
    const preparedSamples: RuleApplicationSample[] = [];
    const scenarioInputs = new Set<string>();
    const userMessages = session.said.join("\n");
    for (const row of base.rows) {
      const suggestions =
        suggestionsByPair.get(`${row.resource.kind}:${row.resource.id}:${row.rule_id}`) ?? [];
      reasons.set(row.key, suggestions[0]?.reason ?? "");
      if (row.resource.kind !== "action" || row.match !== "applicable") continue;
      for (const suggestion of suggestions) {
        if (
          (!suggestion.scenario && (suggestions.some((item) => item.scenario) || !actionInput)) ||
          preparedSamples.length >= 200
        )
          continue;
        const sample_id = randomUUID();
        const { question, title, arguments: args } = suggestion.scenario ?? row.sample;
        const supplied = userSuppliedArgument(args, userMessages) as Record<string, unknown>;
        const argumentsValue = { ...supplied, ...row.input_contract?.system_arguments };
        const identity = transformPrecisionSafeJSONRequest([
          row.target_key,
          question.replace(/\s+/g, " ").trim(),
          argumentsValue,
        ]);
        if (scenarioInputs.has(identity)) continue;
        scenarioInputs.add(identity);
        preparedSamples.push({
          ...row.sample,
          sample_id,
          title,
          question,
          arguments: argumentsValue,
        });
        reasons.set(`${row.target_key}:${sample_id}`, suggestion.reason);
        replaced.add(row.key);
      }
    }
    const scenarioPreview = preparedSamples.length
      ? await readPreview({
          ...request,
          samples: preparedSamples,
          only_samples: true,
        })
      : { rows: [], total: 0 };
    if (signal.aborted) return;
    const scenarioKeys = new Set(scenarioPreview.rows.map((row) => row.key));
    const rows = [...scenarioPreview.rows, ...base.rows.filter((row) => !replaced.has(row.key))];
    const items: RecommendationItem[] = rows.slice(0, 200).map((row) => {
      const scenario = scenarioKeys.has(row.key) ? row : undefined;
      const missing =
        scenario && !row.ready_for_save
          ? requiredArgumentPaths(row.input_contract?.input, row.sample.arguments)
          : [];
      return {
        resource_id: row.resource.id,
        resource_name: row.resource_name,
        resource_kind: row.resource.kind,
        target_id: row.target_id,
        target_name: row.target_name,
        rule_id: row.rule_id,
        rule_title: row.rule_title,
        pending_count: row.existing_case_id ? 1 : 0,
        configuration: row.configuration,
        execution: row.execution,
        status:
          row.match !== "applicable" ? "unverified" : row.ready_for_save ? "ready" : "blocked",
        reason:
          row.match !== "applicable"
            ? row.match_reason
            : missing.length
              ? workspaceUi("missingScenarioArguments", { fields: missing.join("、") })
              : row.save_error || row.missing.join("；") || row.execution_reason,
        recommendation: reasons.get(row.key),
        scenario,
      };
    });
    const scenarioCount = scenarioPreview.total;
    const proposedScenarios = result.proposal.suggestions.filter((item) => item.scenario).length;
    const actionScenarios = !!actionInput || proposedScenarios > 0;
    const nextPreview: RecommendationPreview = {
      items,
      total: base.total - replaced.size + scenarioCount,
      ready: items.filter((item) => item.status === "ready").length,
      blocked: items.filter((item) => item.status === "blocked").length,
      confirmed_total: 0,
      pending_total: items.filter((item) => item.pending_count > 0).length,
      scenarioCount,
      actionScenarios,
      discarded:
        (result.proposal.discarded ?? 0) +
        Math.max(
          0,
          (actionInput && !proposedScenarios
            ? result.proposal.suggestions.length
            : proposedScenarios) - scenarioCount,
        ),
    };
    const text = actionScenarios
      ? workspaceUi("scenarioPreflightSummary", {
          count: nextPreview.scenarioCount,
          blocked: items.filter((item) => item.scenario && item.status === "blocked").length,
          ready: items.filter((item) => item.scenario && item.status === "ready").length,
          unavailable: items.filter((item) => item.scenario && item.status === "unverified").length,
          discarded: nextPreview.discarded,
        })
      : workspaceUi("recommendationPreflightSummary", {
          value0: result.proposal.summary || result.answer,
          value1: nextPreview.total,
          value2: items.length,
          value3:
            items.length < nextPreview.total
              ? workspaceUi("narrowRecommendationScope")
              : workspaceUi("configurableRecommendationsHint"),
        });
    return { text, proposal: result.proposal, preview: nextPreview };
  };

  const submitPrompt = async (submittedPrompt: string) => {
    const prompt = submittedPrompt.trim();
    if (!prompt || locked) return;
    setPromptRequest(undefined);
    setConversation((current) => [...current, newMessage("user", prompt)]);
    setError("");
    clearProposal();
    setAiGenerating(true);
    const controller = new AbortController();
    aiAbortRef.current = controller;
    try {
      const answer = await answerPrompt(
        prompt,
        scan && { resources: scan.resources, rules: enabledRules },
        session.current,
        controller.signal,
      );
      if (!answer) return;
      setAssistantActions(answer.actions ?? []);
      if (answer.preview) {
        setProposal(answer.proposal);
        setPreview(answer.preview);
        setSelectedPreviewKeys(selectableKeys(answer.preview));
      }
      appendReply(answer.text, answer.failed ? "error" : undefined);
    } catch (cause) {
      if (controller.signal.aborted) {
        appendReply(workspaceUi("generationStopped"), "error");
      } else {
        const detail =
          cause instanceof Error ? cause.message : workspaceUi("aIGenerationFailedTryAgainLater");
        setError(detail);
        appendReply(detail, "error");
      }
    } finally {
      if (aiAbortRef.current === controller) aiAbortRef.current = null;
      setAiGenerating(false);
    }
  };

  const performAssistantAction = (action: EvalAssistantAction) => {
    if (action.type === "create_case") {
      onCreateCase?.();
      return;
    }
    if (action.type === "run_selected_cases") {
      onRunSelectedCases?.();
      return;
    }
    const destinations: Record<
      Exclude<EvalAssistantAction["type"], "create_case" | "run_selected_cases">,
      { tab: EvalTab; caseSection?: "library" | "suites" }
    > = {
      overview: { tab: "overview" },
      plan: { tab: "plan" },
      case_library: { tab: "cases", caseSection: "library" },
      suites: { tab: "cases", caseSection: "suites" },
      runs: { tab: "runs" },
    };
    const destination = destinations[action.type];
    onNavigate?.(destination.tab, destination.caseSection);
  };

  const panelText = (key: string, values?: Record<string, unknown>) =>
    t(`knowledgeNetwork.eval.panel.${key}`, values);
  const repairSentence = repairRequest
    ? panelText("repairAsk", { name: repairRequest.target.name })
    : "";

  // The page asks for a repair by handing over the request; the talking is the panel's.
  useEffect(() => {
    if (!panel || !repairRequest) return;
    unaskedRepair.current = repairRequest.id;
    askAssistant({ agent: EVAL_AGENT_ID, text: repairSentence });
  }, [panel, repairRequest, repairSentence]);

  useEffect(() => {
    const waiter = repairWaiter.current;
    if (!waiter || !activeRepairView || activeRepairView.thinking) return;
    const reply = activeRepairView.messages.slice(waiter.after).at(-1);
    if (reply?.role !== "assistant") return;
    repairWaiter.current = undefined;
    waiter.done(reply);
  }, [activeRepairView]);

  // With the repair panel gone, by leaving the page or for another repair, no reply comes any more.
  useEffect(
    () => () => {
      repairWaiter.current?.done({
        id: "left",
        role: "assistant",
        content: workspaceUi("generationStopped"),
        tone: "error",
      });
      repairWaiter.current = undefined;
    },
    [repairRequest?.id],
  );

  /** The repair panel does the analysis; this waits for what it says. */
  const awaitRepair = async (signal: AbortSignal, after: number) => {
    const reply = await new Promise<AiConversationMessage | undefined>((resolve) => {
      repairWaiter.current = { after, done: resolve };
      signal.addEventListener(
        "abort",
        () => {
          repairWaiter.current = undefined;
          repairController.current?.stop();
          resolve(undefined);
        },
        { once: true },
      );
    });
    if (!reply) return "";
    // What the panel itself says is plain text.
    const said = reply.content as string;
    if (reply.tone === "error") throw new Error(said);
    return said;
  };

  const runAgent = async ({ turnId, threadId, text, signal, emit }: AssistantAgentRequest) => {
    if (repairRequest) {
      if (unaskedRepair.current === repairRequest.id && text === repairSentence) {
        unaskedRepair.current = undefined;
        setRepairTurn({ requestId: repairRequest.id, threadId, turnId });
        return awaitRepair(signal, 0);
      }
      if (repairTurn?.requestId === repairRequest.id && repairTurn.threadId === threadId) {
        const after = activeRepairView?.messages.length ?? 0;
        setRepairTurn({ ...repairTurn, turnId });
        // While it applies or retests nothing comes of the question but where that stands.
        const refused = repairController.current?.submit(text);
        return refused ?? awaitRepair(signal, after);
      }
    }
    const key = `${networkId}:${threadId}`;
    const current = panelSessions.get(key) ?? newSession();
    panelSessions.set(key, current);
    const step = { id: turnId, name: panelText("step") };
    emit({ type: "tool_started", ...step, input: null });
    let answer: AssistantAnswer | undefined;
    try {
      const loaded = await loadCatalog();
      answer = await answerPrompt(
        text,
        loaded && {
          resources: loaded.resourceScan.resources,
          rules: loaded.rules.filter((rule) => rule.enabled),
        },
        current,
        signal,
      );
    } finally {
      emit({
        type: "tool_finished",
        ...step,
        status: answer ? "succeeded" : "failed",
        output: null,
      });
    }
    if (!answer) return "";
    if (answer.failed) throw new Error(answer.text);
    const { actions, preview } = answer;
    if (preview || actions?.length) {
      setTurns((list) => [
        ...list,
        { id: turnId, actions, preview, chosen: preview ? selectableKeys(preview) : [] },
      ]);
    }
    return answer.text;
  };

  useAssistantPage({
    agents: panel
      ? [
          {
            id: EVAL_AGENT_ID,
            name: panelText("name"),
            description:
              "Works on this network's quality evaluation: explains coverage, cases and run results, proposes test cases the user can add to the test set, and analyses and repairs a failed case.",
            suggestions: examples,
            run: runAgent,
          },
        ]
      : [],
  });

  const updateTurn = (id: string, patch: Partial<PanelTurn>) =>
    setTurns((list) => list.map((turn) => (turn.id === id ? { ...turn, ...patch } : turn)));

  const actionButtons = (actions: EvalAssistantAction[]) => (
    <Card
      actions={actions.map((action) => (
        <Action
          disabled={
            (action.type === "create_case" && !canManageCases) ||
            (action.type === "run_selected_cases" && !workspace?.selectedCaseCount)
          }
          key={action.type}
          onClick={() => performAssistantAction(action)}
          primary={action.type === "create_case"}
        >
          {assistantActionLabels[action.type]}
          {action.type === "run_selected_cases" && workspace?.selectedCaseCount
            ? `（${workspace.selectedCaseCount}）`
            : ""}
        </Action>
      ))}
      title={workspaceUi("suggestedActions")}
    />
  );

  const candidates = (turn: PanelTurn, preview: RecommendationPreview) => {
    const chosen = preview.items.filter((item) => turn.chosen.includes(planItemKey(item)));
    const open = () => {
      onApplyRules?.(recommendationSeed(chosen));
      updateTurn(turn.id, { outcome: "opened" });
    };
    if (turn.outcome === "opened") {
      return (
        <Receipt
          action={
            <Action onClick={open} small>
              {panelText("reopen")}
            </Action>
          }
          state="asks"
          title={panelText("opened", { count: chosen.length })}
        />
      );
    }
    return (
      <Card
        actions={
          <>
            <Action disabled={!canManageCases || !chosen.length} onClick={open} primary>
              {panelText("add", { count: chosen.length })}
            </Action>
            <Action onClick={() => updateTurn(turn.id, { outcome: "dropped" })}>
              {panelText("drop")}
            </Action>
          </>
        }
        closed={turn.outcome === "dropped"}
        title={workspaceUi("candidateCases")}
      >
        <ReviewList
          chosen={turn.chosen}
          items={preview.items.map((item) => ({
            key: planItemKey(item),
            title: item.scenario?.sample.title ?? (item.target_name || item.resource_name),
            detail: `${item.rule_title} · ${item.recommendation || workspaceUi("ruleApplicabilityMatched")}`,
            warning:
              item.status === "ready"
                ? undefined
                : item.reason || workspaceUi("awaitingConfigurationOrPreflight"),
            disabled: item.status === "unverified",
          }))}
          onChange={(keys) => updateTurn(turn.id, { chosen: keys })}
        />
        <Note>{panelText("addNote")}</Note>
      </Card>
    );
  };

  if (panel) {
    return (
      <>
        {turns.map((turn) => (
          <AssistantSlot id={turn.id} key={turn.id}>
            {turn.preview ? candidates(turn, turn.preview) : null}
            {turn.actions?.length ? actionButtons(turn.actions) : null}
          </AssistantSlot>
        ))}
        {repairRequest && repairTurn?.requestId === repairRequest.id ? (
          <EvalRepairPanel
            key={repairRequest.id}
            networkId={networkId}
            request={repairRequest}
            controllerRef={repairController}
            onViewChange={onRepairViewChange}
            onUpdated={onRepairUpdated ?? onAdopted}
            onInspectRun={(run) => onRepairRun?.(run)}
            slot={repairTurn.turnId}
          />
        ) : null}
      </>
    );
  }

  // Hidden, the panel stays mounted: the conversation, a repair under way and an answer still
  // being written are kept.
  return (
    <AiConversationPanel
      as="aside"
      className={styles.assistantPanel}
      hidden={!open}
      ariaLabel={workspaceUi("qualityEvaluationAIAssistant")}
      composer={
        <AiPromptComposer
          checking={repairRequest ? Boolean(activeRepairView?.locked) : catalogLoading}
          generating={repairRequest ? (activeRepairView?.thinking ?? true) : aiGenerating}
          inputLabel={workspaceUi("askTheQualityEvaluationAIAssistant")}
          model={{
            ariaLabel: workspaceUi("responseModel"),
            defaultLabel: workspaceUi("platformDefaultModel"),
            loading: false,
            locked: false,
            onChange: () => undefined,
            options: [],
            unavailable: false,
            unavailableLabel: workspaceUi("theModelListIsCurrentlyUnavailable"),
          }}
          onStop={() =>
            repairRequest ? repairController.current?.stop() : aiAbortRef.current?.abort()
          }
          onSubmit={(prompt) =>
            repairRequest ? repairController.current?.submit(prompt) : void submitPrompt(prompt)
          }
          placeholder={
            repairRequest
              ? t("knowledgeNetwork.eval.repair.inputPlaceholder")
              : workspaceUi("askAboutResourceCoverageEvaluationRulesCasesTestSuites")
          }
          promptRequest={promptRequest}
          sendLabel={workspaceUi("send")}
          stopLabel={workspaceUi("stopGenerating")}
        />
      }
      contentTestId="eval-ai-scroll-content"
      examples={repairRequest ? [] : examples}
      examplesLabel={workspaceUi("examples")}
      generating={repairRequest ? (activeRepairView?.thinking ?? true) : aiGenerating}
      generatingText={
        repairRequest
          ? t("knowledgeNetwork.eval.repair.analyzing")
          : workspaceUi("analyzingTheCurrentQualityEvaluationContext")
      }
      headerActions={
        <AiPanelActions
          collapse={{ label: workspaceUi("hideTheQualityEvaluationAIAssistant"), onClick: onClose }}
          newChat={{
            disabled: locked || (!conversation.length && !repairRequest),
            onClick: startNewConversation,
          }}
        >
          <Button
            aria-label={workspaceUi("refreshQualityEvaluationContext")}
            disabled={locked || Boolean(repairRequest)}
            icon={<ReloadOutlined />}
            loading={catalogLoading}
            onClick={refreshCatalog}
            size="small"
            type="text"
          />
        </AiPanelActions>
      }
      messages={repairRequest ? (activeRepairView?.messages ?? []) : conversation}
      notice={
        !repairRequest && (error || catalogError) ? (
          <Alert showIcon type="error" message={error || catalogError} />
        ) : null
      }
      onExample={(example) =>
        setPromptRequest((current) => ({
          revision: (current?.revision ?? 0) + 1,
          value: example,
        }))
      }
      subtitle={
        repairRequest
          ? t("knowledgeNetwork.eval.repair.target", { name: repairRequest.target.name })
          : catalogLoading
            ? workspaceUi("loadingTheCurrentKnowledgeNetwork", { value0: tabLabels[activeTab] })
            : catalogError
              ? workspaceUi("couldNotLoadEvaluationContext", { value0: tabLabels[activeTab] })
              : scan
                ? workspaceUi("resourcesEnabledRules", {
                    value0: tabLabels[activeTab],
                    value1: scan.resources.length,
                    value2: scan.total,
                    value3: enabledRules.length,
                  })
                : workspaceUi("evaluationContextNotLoaded", { value0: tabLabels[activeTab] })
      }
      title={
        <>
          {workspaceUi("qualityEvaluationAIAssistant")}{" "}
          <EvalHelpTooltip
            label={workspaceUi("qualityEvaluationAIAssistant")}
            title={
              repairRequest
                ? t("knowledgeNetwork.eval.repair.description")
                : workspaceUi("askAboutAndUseTheEntireQualityEvaluationModule")
            }
          />
        </>
      }
    >
      {repairRequest ? (
        <EvalRepairPanel
          key={repairRequest.id}
          networkId={networkId}
          request={repairRequest}
          controllerRef={repairController}
          onViewChange={onRepairViewChange}
          onUpdated={onRepairUpdated ?? onAdopted}
          onInspectRun={(run) => onRepairRun?.(run)}
        />
      ) : null}
      {!repairRequest && conversation.length === 0 ? (
        <nav
          className={styles.assistantNavigation}
          aria-label={workspaceUi("qualityEvaluationShortcuts")}
        >
          <span>{workspaceUi("quickAccess")}</span>
          {assistantDestinations.map((destination) => (
            <Button
              key={destination.key}
              className={styles.assistantNavigationItem}
              aria-current={destination.tab === activeTab ? "page" : undefined}
              onClick={() => onNavigate?.(destination.tab, destination.caseSection)}
              size="small"
              type="text"
            >
              {destination.label}
            </Button>
          ))}
        </nav>
      ) : null}
      {!repairRequest && assistantActions.length ? (
        <section
          className={styles.assistantActions}
          aria-label={workspaceUi("aISuggestedNextActions")}
        >
          <div>
            <strong>{workspaceUi("suggestedActions")}</strong>
            <span>{workspaceUi("actionsRunAfterYourConfirmationAndFollowCurrentPermissions")}</span>
          </div>
          <Space wrap size={8}>
            {assistantActions.map((action) => (
              <Button
                disabled={
                  (action.type === "create_case" && !canManageCases) ||
                  (action.type === "run_selected_cases" && !workspace?.selectedCaseCount)
                }
                key={action.type}
                onClick={() => performAssistantAction(action)}
                size="small"
                type={action.type === "create_case" ? "primary" : "default"}
              >
                {assistantActionLabels[action.type]}
                {action.type === "run_selected_cases" && workspace?.selectedCaseCount
                  ? `（${workspace.selectedCaseCount}）`
                  : ""}
              </Button>
            ))}
          </Space>
        </section>
      ) : null}
      {!repairRequest && preview ? (
        <section
          className={styles.proposal}
          aria-label={workspaceUi("aIRecommendedCandidateCases")}
        >
          <div className={styles.proposalHeader}>
            <div>
              <strong>{workspaceUi("candidateCases")}</strong>
              <span>{workspaceUi("selectTheCheckScenariosToGenerateOrContinueThe")}</span>
            </div>
            <Space wrap size={6}>
              {proposal ? (
                <Tag>
                  {workspaceUi(preview.actionScenarios ? "validScenarios" : "aIRecommendations")}{" "}
                  {preview.actionScenarios ? preview.scenarioCount : proposal.suggestions.length}{" "}
                  {workspaceUi("cases", {
                    count: preview.actionScenarios
                      ? preview.scenarioCount
                      : proposal.suggestions.length,
                  })}
                </Tag>
              ) : null}
              <Tag color="success">
                {workspaceUi("readyToSave")} {preview.ready}{" "}
                {workspaceUi("cases", { count: preview.ready })}
              </Tag>
              <Tag>
                {workspaceUi("showing")} {preview.items.length} / {preview.total}{" "}
                {workspaceUi("checks", { count: preview.total })}
              </Tag>
              <Tag>
                {workspaceUi("casesAvailable")} {preview.confirmed_total + preview.pending_total}{" "}
                {workspaceUi("cases", { count: preview.confirmed_total + preview.pending_total })}
              </Tag>
              {preview.blocked ? (
                <Tag color="warning">
                  {workspaceUi("needsInformation")} {preview.blocked}{" "}
                  {workspaceUi("cases", { count: preview.blocked })}
                </Tag>
              ) : null}
            </Space>
          </div>
          <Table<RecommendationItem>
            scroll={{ x: 960 }}
            columns={[
              {
                title: evalTerm("checkTarget"),
                width: 220,
                ellipsis: true,
                render: (_, item) =>
                  item.scenario?.sample.title ?? (item.target_name || item.resource_name),
              },
              {
                title: evalTerm("relatedRule"),
                dataIndex: "rule_title",
                width: 220,
                ellipsis: true,
              },
              {
                title: workspaceUi("recommendationReason"),
                ellipsis: true,
                render: (_, item) =>
                  item.recommendation || item.reason || workspaceUi("ruleApplicabilityMatched"),
              },
              {
                title: workspaceUi("knowledgeNetwork.eval.templateUi.columns.enabled"),
                dataIndex: "status",
                width: 128,
                render: (_, item) => (
                  <Space direction="vertical" size={0}>
                    <Tag color={item.configuration === "complete" ? "success" : "warning"}>
                      {item.configuration === "complete"
                        ? workspaceUi("knowledgeNetwork.eval.ruleApplication.complete")
                        : workspaceUi("configurationNeeded")}
                    </Tag>
                    <Tag color={item.status === "ready" ? "success" : "warning"}>
                      {item.status === "ready"
                        ? workspaceUi("readyToSave")
                        : item.execution === "unsupported"
                          ? workspaceUi("executionNotSupportedYet")
                          : workspaceUi("awaitingConfigurationOrPreflight")}
                    </Tag>
                    {item.reason && <span>{item.reason}</span>}
                  </Space>
                ),
              },
              {
                title: workspaceUi("knowledgeNetwork.eval.templateUi.columns.actions"),
                width: 112,
                render: (_, item) =>
                  item.status === "blocked" ? (
                    <Button
                      onClick={() => onApplyRules?.(recommendationSeed([item]))}
                      size="small"
                      type="link"
                    >
                      {workspaceUi("create")}
                    </Button>
                  ) : null,
              },
            ]}
            dataSource={preview.items}
            pagination={{ pageSize: 6, showSizeChanger: false }}
            rowKey={planItemKey}
            rowSelection={{
              selectedRowKeys: selectedPreviewKeys,
              preserveSelectedRowKeys: true,
              getCheckboxProps: (item) => ({
                disabled: item.status === "unverified",
              }),
              onChange: (keys) => setSelectedPreviewKeys(keys.map(String)),
            }}
            size="small"
          />
          <div className={styles.proposalActions}>
            <span>
              {workspaceUi("selected")} {selectedPreviewKeys.length}{" "}
              {workspaceUi("cases", { count: selectedPreviewKeys.length })}
            </span>
            {onApplyRules && (
              <Button
                disabled={!canManageCases || locked || !selectedPreviewKeys.length}
                onClick={() => {
                  const items = preview.items.filter((item) =>
                    selectedPreviewKeys.includes(planItemKey(item)),
                  );
                  onApplyRules(recommendationSeed(items));
                }}
              >
                {t("knowledgeNetwork.eval.ruleApplication.batchApply")}
              </Button>
            )}
          </div>
        </section>
      ) : null}
    </AiConversationPanel>
  );
}
