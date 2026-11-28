/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ActionTypeOverviewPanel } from "./ActionTypeOverviewPanel";
import type {
  ActionTypeDetail,
  KnowledgeNetworkObjectTypeRecord,
} from "@/modules/knowledge-network/types/knowledge-network";

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock(
  "@/modules/knowledge-network/components/action-type/ActionTypeExecutionConfigTable",
  () => ({
    ActionTypeExecutionConfigTable: () => null,
  }),
);

vi.mock("@/modules/knowledge-network/services/relation-type.service", () => ({
  getKnowledgeNetworkRelationTypeDetail: vi.fn(),
}));

describe("ActionTypeOverviewPanel", () => {
  it("shows a recognition action's subject object type and condition", () => {
    const detail: ActionTypeDetail = {
      actionKind: "notify",
      color: "#1677ff",
      condition: { field: "status", objectTypeId: "order", operation: "==", value: "overdue" },
      description: "",
      eventClassId: "overdue_order",
      executionConfig: { parameters: [], sourceName: "", sourceType: "tool" },
      id: "recognise-overdue",
      name: "Record overdue orders",
      objectTypeId: "order",
      objectTypeName: "Order",
      tags: [],
      updateTime: "2026-11-28 10:00:00",
      updaterName: "admin",
    };

    render(
      <ActionTypeOverviewPanel
        canResolveActionSource={false}
        detail={detail}
        networkId="network-1"
        objectTypes={[
          {
            color: "#1677ff",
            id: "order",
            name: "Order",
          } as KnowledgeNetworkObjectTypeRecord,
        ]}
      />,
    );

    expect(screen.getByText("knowledgeNetwork.actionTypeTriggerRule")).not.toBeNull();
    expect(screen.getByText("knowledgeNetwork.actionTypeObject")).not.toBeNull();
    expect(
      screen.getByText("status knowledgeNetwork.actionTypeConditionOperation_== overdue"),
    ).not.toBeNull();
  });
});
