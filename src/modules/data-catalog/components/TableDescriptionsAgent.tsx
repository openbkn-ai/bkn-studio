/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useState } from "react";
import { useTranslation } from "react-i18next";

import { useAppServices } from "@/framework/context/use-app-services";
import { extractRequestErrorMessage } from "@/framework/request/error-message";
import {
  getCatalogResource,
  updateCatalogResource,
} from "@/modules/data-catalog/services/resource.service";
import {
  createResourceSemanticUnderstandingTask,
  getSemanticUnderstandingTask,
} from "@/modules/data-catalog/services/semantic-understanding-task.service";
import type { CatalogResource } from "@/modules/data-catalog/types/data-catalog";
import { hasCatalogResourceOperation } from "@/modules/data-catalog/utils/resource-operations";
import {
  AssistantSlot,
  useAssistantPage,
  useAssistantPanel,
  type AssistantAgentRequest,
} from "@/shared/assistant";
import { Action, Card, Change, Note, Receipt, ReviewList } from "@/shared/assistant/kit";
import { hasCatalogOperation, type CatalogRecord } from "@/shared/catalog";

import { semanticUnderstandingTaskFormDefaults } from "./semantic-understanding-task-form";

const POLL_MS = 2000;
const POLL_LIMIT = 150;
/** The key of the table's own description; no field has an empty name. */
const TABLE = "";

type Proposal = {
  key: string;
  /** New values only where they differ from what the table has. */
  displayName?: string;
  description?: string;
  oldDisplayName?: string;
  oldDescription?: string;
  unsure: boolean;
};

type Turn = {
  id: string;
  proposals: Proposal[];
  chosen: string[];
  writing?: boolean;
  outcome?: "written" | "dropped";
  error?: string;
};

type Suggested = { display_name?: string; description?: string; confidence?: number };
type TaskResult = { resource?: Suggested; fields?: Array<Suggested & { name: string }> };

function proposalsOf(resource: CatalogResource, result: TaskResult, threshold: number) {
  const unsure = (item: Suggested) => (item.confidence ?? 1) < threshold;
  const proposals: Proposal[] = [];
  const table = result.resource?.description?.trim();
  if (table && table !== resource.description) {
    proposals.push({
      key: TABLE,
      description: table,
      oldDescription: resource.description || undefined,
      unsure: unsure(result.resource ?? {}),
    });
  }
  for (const item of result.fields ?? []) {
    const field = resource.schema.find((entry) => entry.name === item.name);
    if (!field) continue;
    // Vega shows a field without a business name under its own name.
    const named = field.displayName === field.name ? undefined : field.displayName;
    const displayName = item.display_name?.trim();
    const description = item.description?.trim();
    const newName = displayName && displayName !== field.name && displayName !== named;
    const newDescription = description && description !== field.description;
    if (!newName && !newDescription) continue;
    proposals.push({
      key: field.name,
      ...(newName ? { displayName, oldDisplayName: named } : {}),
      ...(newDescription ? { description, oldDescription: field.description } : {}),
      unsure: unsure(item),
    });
  }
  return proposals;
}

/** What is already written by someone is left alone unless the user ticks it. */
const preselected = (proposals: Proposal[]) =>
  proposals
    .filter((item) => !item.unsure && !item.oldDisplayName && !item.oldDescription)
    .map((item) => item.key);

function pause(signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const done = () => {
      window.clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = window.setTimeout(done, POLL_MS);
    signal.addEventListener("abort", done);
  });
}

/** Proposes business names and descriptions for the open table, from the assistant panel. */
export function TableDescriptionsAgent({
  catalog,
  onApplied,
  resource,
}: {
  catalog: CatalogRecord | null;
  onApplied: () => void;
  resource: CatalogResource;
}) {
  const { t } = useTranslation();
  const text = (key: string, values?: Record<string, unknown>) =>
    t(`dataCatalog.tableAssistant.${key}`, values);
  const { runtimeConfig } = useAppServices();
  const panel = useAssistantPanel();
  const [turns, setTurns] = useState<Turn[]>([]);
  const allowed =
    panel &&
    !catalog?.builtin &&
    hasCatalogOperation(catalog, "task_manage") &&
    hasCatalogResourceOperation(resource, "modify");

  const run = async ({ turnId, signal, emit }: AssistantAgentRequest) => {
    const threshold = semanticUnderstandingTaskFormDefaults.confidenceThreshold;
    const step = { id: turnId, name: text("step") };
    emit({ type: "tool_started", ...step, input: null });
    let result: TaskResult | undefined;
    try {
      const created = await createResourceSemanticUnderstandingTask({
        applyMode: "dry_run",
        confidenceThreshold: threshold,
        language: runtimeConfig.locale,
        resourceId: resource.id,
      });
      for (let attempt = 0; !signal.aborted; attempt += 1) {
        const task = await getSemanticUnderstandingTask(created.id, { skipErrorToast: true });
        if (task?.status === "completed") {
          try {
            result = JSON.parse(task.resultJson ?? "") as TaskResult;
          } catch {
            throw new Error(text("unreadable"));
          }
          break;
        }
        if (!task || task.status === "failed" || task.status === "cancelled") {
          throw new Error([text("failed"), task?.failureDetail].filter(Boolean).join(" "));
        }
        if (attempt >= POLL_LIMIT) throw new Error(text("slow"));
        await pause(signal);
      }
    } finally {
      emit({
        type: "tool_finished",
        ...step,
        status: result ? "succeeded" : "failed",
        output: null,
      });
    }
    if (!result || signal.aborted) return "";
    const proposals = proposalsOf(resource, result, threshold);
    if (!proposals.length) return text("nothing");
    setTurns((list) => [...list, { id: turnId, proposals, chosen: preselected(proposals) }]);
    return text("found", { total: resource.schema.length, count: proposals.length });
  };

  useAssistantPage({
    agents: allowed
      ? [
          {
            id: "table-descriptions",
            name: text("name"),
            description:
              "Proposes business names and descriptions for the columns of the open table, and writes the ones the user picks.",
            suggestions: [text("suggestFill"), text("suggestMissing")],
            run,
          },
        ]
      : [],
  });

  const update = (id: string, patch: Partial<Turn>) =>
    setTurns((list) => list.map((turn) => (turn.id === id ? { ...turn, ...patch } : turn)));

  const write = async (turn: Turn) => {
    const chosen = new Map(
      turn.proposals
        .filter((item) => turn.chosen.includes(item.key))
        .map((item) => [item.key, item]),
    );
    update(turn.id, { writing: true, error: undefined });
    try {
      // Read again, so that what changed meanwhile is kept.
      const current = await getCatalogResource(resource.id);
      if (!current) throw new Error(text("gone"));
      await updateCatalogResource(
        current.id,
        {
          catalogId: current.catalogId,
          category: current.category,
          description: chosen.get(TABLE)?.description ?? current.description,
          enabled: current.enabled ?? true,
          expectedUpdateTime: current.expectedUpdateTime,
          name: current.name,
          sourceIdentifier: current.sourceIdentifier,
          tags: current.tags ?? [],
          ...(turn.chosen.some((key) => key !== TABLE)
            ? {
                schema: current.schema.map((field) => {
                  const item = chosen.get(field.name);
                  return {
                    ...field,
                    displayName: item?.displayName ?? field.displayName,
                    description: item?.description ?? field.description,
                  };
                }),
              }
            : {}),
        },
        { skipErrorToast: true },
      );
      update(turn.id, { writing: false, outcome: "written" });
      onApplied();
    } catch (error) {
      update(turn.id, { writing: false, error: extractRequestErrorMessage(error) });
    }
  };

  return turns.map((turn) => (
    <AssistantSlot id={turn.id} key={turn.id}>
      {turn.outcome === "written" ? (
        <Receipt title={text("written", { count: turn.chosen.length })} />
      ) : (
        <Card
          actions={
            <>
              <Action
                disabled={!turn.chosen.length}
                loading={turn.writing}
                onClick={() => void write(turn)}
                primary
              >
                {text("write", { count: turn.chosen.length })}
              </Action>
              <Action
                disabled={turn.writing}
                onClick={() => update(turn.id, { outcome: "dropped" })}
              >
                {text("drop")}
              </Action>
            </>
          }
          closed={turn.outcome === "dropped"}
          title={text("title", { name: resource.name })}
        >
          <ReviewList
            chosen={turn.chosen}
            items={turn.proposals.map((item) => ({
              key: item.key,
              title: item.key || text("table"),
              detail: (
                <>
                  {item.displayName ? (
                    <Change after={item.displayName} before={item.oldDisplayName} />
                  ) : null}
                  {item.description ? (
                    <Change after={item.description} before={item.oldDescription} />
                  ) : null}
                </>
              ),
              warning: item.unsure ? text("unsure") : undefined,
            }))}
            onChange={(chosen) => update(turn.id, { chosen })}
          />
          <Note>{text("note")}</Note>
          {turn.error ? <Note>{text("writeFailed", { reason: turn.error })}</Note> : null}
        </Card>
      )}
    </AssistantSlot>
  ));
}
