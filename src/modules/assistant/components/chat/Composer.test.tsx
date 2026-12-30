/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import "@/app/locales/i18n";

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { sendMessage } from "@/modules/assistant/lib/chat-store";
import { composerStore } from "@/modules/assistant/lib/composer-store";
import { modelStore } from "@/modules/assistant/lib/model-store";
import { listLlmModels } from "@/modules/model-resources/services/llm.service";
import { useAssistantPage, type AssistantAgent } from "@/shared/assistant";

import { Composer } from "./Composer";

const models = vi.hoisted(() => ({ items: [] as object[] }));
vi.mock("@/modules/model-resources/services/llm.service", () => ({
  listLlmModels: vi.fn(() => Promise.resolve(models)),
}));
vi.mock("@/modules/assistant/lib/chat-store", async (original) => ({
  ...(await original<object>()),
  sendMessage: vi.fn(),
}));

const agent = (id: string, more: Partial<AssistantAgent> = {}): AssistantAgent => ({
  id,
  name: `${id} agent`,
  description: "",
  run: () => Promise.resolve(""),
  ...more,
});

function Page({ agents }: { agents: AssistantAgent[] }) {
  useAssistantPage({ agents });
  return <Composer />;
}

function say(text: string) {
  const box = screen.getByRole("textbox");
  fireEvent.change(box, { target: { value: text } });
  fireEvent.keyDown(box, { key: "Enter" });
  return vi.mocked(sendMessage).mock.lastCall?.[1]?.agent;
}

beforeEach(() => {
  window.localStorage.clear();
  composerStore.set({ agent: "", withoutAgent: null, text: "" });
  modelStore.set({ models: [], modelId: "", thinking: "" });
  models.items = [];
});

it("asks the page's own agent, until the user turns to the assistant", () => {
  render(<Page agents={[agent("app", { byDefault: true, takesModel: true })]} />);
  expect(say("one")).toBe("app");

  fireEvent.click(screen.getByRole("button", { name: "不再指定" }));
  expect(say("two")).toBeUndefined();
});

it("leaves it to the assistant who answers when the page has several", () => {
  render(<Page agents={[agent("app", { byDefault: true }), agent("task")]} />);
  expect(say("one")).toBeUndefined();
});

it("offers the thinking, and the model once there are several to choose from", async () => {
  models.items = [
    { modelId: "1", modelName: "Model one", modelType: "llm" },
    { modelId: "2", modelName: "Model two", modelType: "rlm" },
    { modelId: "3", modelName: "Vectors", modelType: "embedding" },
  ];
  render(<Page agents={[]} />);
  await waitFor(() => expect(modelStore.get().models).toHaveLength(2));
  expect(screen.getByRole("combobox", { name: "模型" })).toBeInTheDocument();
  expect(screen.getByRole("combobox", { name: "思考方式" })).toBeInTheDocument();
});

it("says nothing when the user may not read the models", async () => {
  vi.mocked(listLlmModels).mockRejectedValueOnce(new Error("403"));
  render(<Page agents={[]} />);
  await waitFor(() =>
    expect(listLlmModels).toHaveBeenLastCalledWith(expect.anything(), { skipErrorToast: true }),
  );
  expect(screen.queryByRole("combobox", { name: "模型" })).toBeNull();
  expect(screen.getByRole("combobox", { name: "思考方式" })).toBeInTheDocument();
});

it("leaves the choice to an agent that has one of its own", () => {
  render(<Page agents={[agent("builder")]} />);
  composerStore.set({ agent: "builder" });
  return waitFor(() => expect(screen.queryByRole("combobox")).toBeNull());
});
