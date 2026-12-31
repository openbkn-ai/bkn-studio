/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  explainMessage,
  generateCypher,
  type CypherAgentTexts,
} from "@/modules/knowledge-network/cypher/cypher-ai";
import type { AgentTokenProvider } from "@/modules/knowledge-network/services/agent-chat.service";
import { cancelExecution } from "@/modules/knowledge-network/services/bkn-agent-execution.service";
import {
  askAssistant,
  AssistantSlot,
  useAssistantPage,
  useAssistantPanel,
  type AssistantAgentRequest,
} from "@/shared/assistant";
import { Action, Receipt } from "@/shared/assistant/kit";

const AGENT_ID = "cypher";

/** The server conversation of each conversation of the panel. */
const threads = new Map<string, string>();

/** A query the user pointed at, instead of the one in the editor. */
type Target = { text: string; query: string; error?: string };

type Turn = { id: string; previous: string; restored?: boolean };

const bare = (query: string) => query.trim().replace(/;+\s*$/, "");

type Options = {
  base: string;
  tokenProvider: AgentTokenProvider;
  knId: string;
  texts: CypherAgentTexts;
  editor: string;
  /** Why the editor's query failed when it was last run. */
  lastError?: string;
  schemaContextFor: (query: string) => string;
  setEditor: (query: string) => void;
  run: (query: string) => void;
};

/** The page's Cypher generation, answering in the assistant panel. */
export function useCypherAssistant(options: Options) {
  const { t } = useTranslation();
  const text = (key: string) => t(`knowledgeNetwork.cypherQuery.assistant.${key}`);
  const panel = useAssistantPanel();
  const target = useRef<Target | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const editorNow = useRef(options.editor);
  useEffect(() => {
    editorNow.current = options.editor;
  }, [options.editor]);

  const run = async ({ turnId, threadId, text: said, signal, emit }: AssistantAgentRequest) => {
    const { base, tokenProvider, knId, texts, editor } = options;
    const pointed = target.current?.text === said ? target.current : null;
    target.current = null;
    const query = pointed?.query ?? editor.trim();
    const message = query
      ? `${said}\n\n${explainMessage(
          query,
          {
            request: text("editorQuery"),
            error: t("knowledgeNetwork.cypherQuery.frames.explainError"),
            schema: t("knowledgeNetwork.cypherQuery.frames.explainSchema"),
          },
          pointed ? pointed.error : options.lastError,
          options.schemaContextFor(query),
        )}`
      : said;
    let runId = "";
    const cancel = () => {
      if (runId) void cancelExecution({ base, tokenProvider, runId }).catch(() => undefined);
    };
    signal.addEventListener("abort", cancel, { once: true });
    let step: { id: string; name: string } | null = null;
    let steps = 0;
    const finishStep = (status: "succeeded" | "failed") => {
      if (step) emit({ type: "tool_finished", ...step, status, output: null });
      step = null;
    };
    const key = `${knId}:${threadId}`;
    try {
      const generated = await generateCypher(
        {
          base,
          tokenProvider,
          knId,
          message,
          threadId: threads.get(key),
          signal,
          onRun: (id) => (runId = id),
          onTool: (tool) => {
            finishStep("succeeded");
            step = {
              id: `${turnId}-${++steps}`,
              name: text(tool === "run_cypher" ? "stepTry" : "stepRead"),
            };
            emit({ type: "tool_started", ...step, input: null });
          },
        },
        texts,
      );
      finishStep("succeeded");
      threads.set(key, generated.threadId);
      if (signal.aborted) return "";
      const next = generated.query;
      // What the user has typed meanwhile stays; the answer holds the query.
      if (!next || bare(next) === bare(query) || editorNow.current !== editor)
        return generated.answer;
      options.setEditor(next);
      options.run(next);
      setTurns((current) => [...current, { id: turnId, previous: editor }]);
      // The query is in the editor now, so the answer keeps only the words.
      const words = generated.answer.replace(/```[ \t]*(?:cypher|sql)?[\s\S]*?```/gi, "").trim();
      return words || text("written");
    } finally {
      finishStep("failed");
      signal.removeEventListener("abort", cancel);
    }
  };

  useAssistantPage({
    agents: panel
      ? [
          {
            id: AGENT_ID,
            name: text("name"),
            description:
              "Writes, explains and fixes the Cypher query on this page: it sees the editor's query and why it failed, tries a new one, puts it into the editor and runs it.",
            suggestions: [text("suggestWrite"), text("suggestExplain"), text("suggestFix")],
            run,
          },
        ]
      : [],
  });

  /** Sends a request about a query of the page to the panel. */
  const ask = (said: string, query: string, error?: string) => {
    target.current = { text: said, query, error };
    askAssistant({ agent: AGENT_ID, text: said });
  };

  const slots = turns.map((turn) => (
    <AssistantSlot id={turn.id} key={turn.id}>
      <Receipt
        action={
          turn.restored ? null : (
            <Action
              icon="undo"
              onClick={() => {
                options.setEditor(turn.previous);
                setTurns((current) =>
                  current.map((item) => (item.id === turn.id ? { ...item, restored: true } : item)),
                );
              }}
              small
            >
              {text("restore")}
            </Action>
          )
        }
        title={text(turn.restored ? "restored" : "applied")}
      />
    </AssistantSlot>
  ));

  return {
    panel,
    slots,
    write: () => askAssistant({ agent: AGENT_ID }),
    say: (said: string) => askAssistant({ agent: AGENT_ID, text: said }),
    explain: (query: string, error?: string) => ask(text("explainAsk"), query, error),
    fix: (query: string, error: string) => ask(text("fixAsk"), query, error),
  };
}
