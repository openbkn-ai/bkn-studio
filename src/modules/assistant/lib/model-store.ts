/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { listLlmModels } from "@/modules/model-resources/services/llm.service";
import type { AssistantThinking } from "@/shared/assistant";

import { createStore } from "./store";

const MODEL_KEY = "bkn-studio.assistant.model";
const THINKING_KEY = "bkn-studio.assistant.thinking";
export const THINKING: AssistantThinking[] = ["disabled", "enabled"];

/** What answers, as chosen in this browser; empty follows what administrators set for everyone. */
export const modelStore = createStore<{
  /** The chat models the user may use; none until they are read. */
  models: { id: string; name: string }[];
  modelId: string;
  thinking: AssistantThinking | "";
}>({
  models: [],
  modelId: window.localStorage.getItem(MODEL_KEY) ?? "",
  thinking: THINKING.find((one) => one === window.localStorage.getItem(THINKING_KEY)) ?? "",
});

export async function loadModels() {
  try {
    const { items } = await listLlmModels({ page: 1, size: 100 }, { skipErrorToast: true });
    modelStore.set({
      models: items
        .filter(({ modelType }) => modelType === "llm" || modelType === "rlm")
        .map(({ modelId, modelName }) => ({ id: modelId, name: modelName })),
    });
  } catch {
    /* Without the list everyone's model answers. */
  }
}

export function chooseModel(modelId: string) {
  window.localStorage.setItem(MODEL_KEY, modelId);
  modelStore.set({ modelId });
}

export function chooseThinking(thinking: AssistantThinking | "") {
  window.localStorage.setItem(THINKING_KEY, thinking);
  modelStore.set({ thinking });
}

/** What the next message is answered with; a model that is gone is not asked for. */
export function modelChoice() {
  const { models, modelId, thinking } = modelStore.get();
  return { model: models.find(({ id }) => id === modelId), thinking: thinking || undefined };
}
