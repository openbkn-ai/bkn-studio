/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  getCatalogResource,
  updateCatalogResource,
} from "@/modules/data-catalog/services/resource.service";
import type { CatalogResource } from "@/modules/data-catalog/types/data-catalog";
import { runClientAction } from "@/shared/assistant";
import { AssistantPanelProvider } from "@/shared/assistant/panel";
import { AssistantSlotOutlet } from "@/shared/assistant/slots";
import type { CatalogRecord } from "@/shared/catalog";

import { TableDescriptionsAgent } from "./TableDescriptionsAgent";

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({ runtimeConfig: { locale: "zh-CN" } }),
}));

vi.mock("@/modules/data-catalog/services/resource.service", () => ({
  getCatalogResource: vi.fn(),
  updateCatalogResource: vi.fn(),
}));

vi.mock("@/modules/data-catalog/services/semantic-understanding-task.service", () => ({
  createResourceSemanticUnderstandingTask: vi.fn().mockResolvedValue({ id: "task-1" }),
  getSemanticUnderstandingTask: vi.fn().mockResolvedValue({
    status: "completed",
    resultJson: JSON.stringify({
      fields: [
        { name: "qty", display_name: "数量", confidence: 0.9 },
        { name: "vendor", display_name: "供应商", confidence: 0.4 },
      ],
    }),
  }),
}));

const resource = {
  id: "resource-1",
  catalogId: "catalog-1",
  category: "table",
  name: "orders",
  operations: ["modify"],
  schema: [
    { name: "qty", displayName: "qty", description: "" },
    { name: "vendor", displayName: "vendor", description: "" },
  ],
} as unknown as CatalogResource;

const catalog = { operations: ["task_manage"] } as unknown as CatalogRecord;

describe("TableDescriptionsAgent", () => {
  beforeEach(() => {
    vi.mocked(getCatalogResource).mockResolvedValue(resource);
  });

  it("proposes in the slot and writes only the chosen fields", async () => {
    const onApplied = vi.fn();
    render(
      <AssistantPanelProvider value>
        <AssistantSlotOutlet id="t1" />
        <TableDescriptionsAgent catalog={catalog} onApplied={onApplied} resource={resource} />
      </AssistantPanelProvider>,
    );

    await act(async () => {
      await runClientAction(
        {
          kind: "ask_agent",
          client_action_id: "t1",
          agent_id: "table-descriptions",
          request: "fill them in",
        },
        {
          threadId: "thread",
          files: [],
          signal: new AbortController().signal,
          emit: vi.fn(),
          keep: vi.fn(),
        },
      );
    });
    fireEvent.click(screen.getByText("dataCatalog.tableAssistant.write"));

    await waitFor(() => expect(onApplied).toHaveBeenCalled());
    expect(vi.mocked(updateCatalogResource).mock.calls[0]?.[1].schema).toEqual([
      { name: "qty", displayName: "数量", description: "" },
      { name: "vendor", displayName: "vendor", description: "" },
    ]);
  });
});
