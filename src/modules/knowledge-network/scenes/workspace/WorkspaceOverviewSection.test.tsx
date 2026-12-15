/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { registerExtension, resetExtensionsForTesting } from "@/framework/extension/registry";
import type {
  WorkspaceCreateActionTypeEntryProps,
  WorkspaceEventClassesEntryProps,
} from "@/framework/extension/slots/workspace";
import type { KnowledgeNetworkRecord } from "@/modules/knowledge-network/types/knowledge-network";

import { WorkspaceOverviewSection } from "./WorkspaceOverviewSection";

const messageMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
const riskMocks = vi.hoisted(() => ({
  useCapability: vi.fn(),
  listRiskTypes: vi.fn(),
}));
vi.mock("@/framework/entitlement/use-entitlement", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/framework/entitlement/use-entitlement")>()),
  useCapability: riskMocks.useCapability,
}));
vi.mock("@/modules/knowledge-network/services/risk-type.service", () => ({
  listKnowledgeNetworkRiskTypes: riskMocks.listRiskTypes,
}));
vi.mock(
  "@/modules/knowledge-network/components/shared/KnowledgeNetworkObjectAuthorizeDrawer",
  () => ({
    KnowledgeNetworkObjectAuthorizeDrawer: ({
      networkId,
      objectType,
      record,
    }: {
      networkId: string;
      objectType: string;
      record: { id: string } | null;
    }) =>
      record ? (
        <div data-testid="risk-grant-target">
          {networkId}/{record.id}|{objectType}
        </div>
      ) : null,
  }),
);

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({
    message: messageMock,
    runtimeConfig: { currentUser: { permissions: [] } },
  }),
}));

vi.mock("@/modules/knowledge-network/components/preview/OverviewOntologyBlock", () => ({
  OverviewOntologyBlock: () => null,
}));

vi.mock("@/modules/system-admin/components/ObjectAuthorizeDrawer", () => ({
  ObjectAuthorizeDrawer: ({ open, onClose }: { open: boolean; onClose: () => void }) => (
    <div data-testid="authorization-drawer" data-open={String(open)}>
      <button onClick={onClose}>close authorization</button>
    </div>
  ),
}));

const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, "clipboard");
const execCommandDescriptor = Object.getOwnPropertyDescriptor(document, "execCommand");

const detail: KnowledgeNetworkRecord = {
  color: "#1677ff",
  createTime: "2026-09-05 10:00:00",
  creatorName: "Builder",
  description: "",
  id: "network-1",
  identifier: "ecommerce_ops_bkn",
  name: "Ecommerce Operations",
  operations: ["view_detail"],
  statistics: {
    actionTypesTotal: 0,
    conceptGroupsTotal: 0,
    metricsTotal: 0,
    skillsTotal: 0,
    mcpToolsTotal: 0,
    apisTotal: 0,
    functionsTotal: 0,
    objectTypesTotal: 0,
    relationTypesTotal: 0,
  },
  tags: [],
  updateTime: "2026-09-05 10:00:00",
  updaterName: "Builder",
};

function installHttpClipboardFallback(result: boolean) {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: undefined,
  });
  const copiedTexts: string[] = [];
  Object.defineProperty(document, "execCommand", {
    configurable: true,
    value: vi.fn(() => {
      const copiedText = document.querySelector("textarea")?.value;
      if (copiedText) {
        copiedTexts.push(copiedText);
      }
      return result;
    }),
  });
  return copiedTexts;
}

function renderOverview(basename?: string, record = detail, canCreateActionType = false) {
  render(
    <MemoryRouter basename={basename} initialEntries={[`${basename ?? ""}/`]}>
      <WorkspaceOverviewSection
        canCreateActionType={canCreateActionType}
        canModify
        detail={record}
        loadRecentObjects={vi.fn().mockResolvedValue(undefined)}
        networkId="network-1"
        onEdit={vi.fn()}
        recentObjects={[]}
      />
    </MemoryRouter>,
  );
}

function renderLoadingOverview() {
  render(
    <MemoryRouter>
      <WorkspaceOverviewSection
        canCreateActionType={false}
        canModify={false}
        detail={null}
        detailLoading
        loadRecentObjects={vi.fn().mockResolvedValue(undefined)}
        networkId="network-1"
        onEdit={vi.fn()}
        recentObjects={[]}
      />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  riskMocks.useCapability.mockReturnValue("not-licensed");
});

afterEach(() => {
  cleanup();
  resetExtensionsForTesting();
  vi.restoreAllMocks();
  if (clipboardDescriptor) {
    Object.defineProperty(navigator, "clipboard", clipboardDescriptor);
  } else {
    Reflect.deleteProperty(navigator, "clipboard");
  }
  if (execCommandDescriptor) {
    Object.defineProperty(document, "execCommand", execCommandDescriptor);
  } else {
    Reflect.deleteProperty(document, "execCommand");
  }
});

describe("WorkspaceOverviewSection risk permissions", () => {
  it("opens risk authorization with the fine-grained capability and network authority", async () => {
    riskMocks.useCapability.mockReturnValue("available");
    riskMocks.listRiskTypes.mockResolvedValue([
      { id: "delay", name: "Delivery delay", operations: ["view_detail"] },
    ]);
    renderOverview(undefined, { ...detail, operations: ["view_detail", "authorize"] });

    fireEvent.click(screen.getByRole("button", { name: "knowledgeNetwork.authorizeRiskTypes" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delivery delay" }));
    expect(riskMocks.listRiskTypes).toHaveBeenCalledWith("network-1");
    expect(await screen.findByTestId("risk-grant-target")).toHaveTextContent(
      "network-1/delay|risk_type",
    );
  });
});

describe("WorkspaceOverviewSection clipboard fallback", () => {
  it("shows a loading state instead of transient zero counts before detail arrives", () => {
    renderLoadingOverview();

    expect(screen.getByLabelText("loading")).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByText("knowledgeNetwork.objectTypes")).toBeNull();
  });

  it("copies the knowledge-network identifier and reports success on HTTP", async () => {
    const copiedTexts = installHttpClipboardFallback(true);
    renderOverview();

    fireEvent.click(screen.getByRole("button", { name: "knowledgeNetwork.copyNetworkIdentifier" }));

    await waitFor(() => {
      expect(copiedTexts).toEqual(["ecommerce_ops_bkn"]);
      expect(messageMock.success).toHaveBeenCalledWith("knowledgeNetwork.networkIdentifierCopied");
    });
    expect(messageMock.error).not.toHaveBeenCalled();
  });

  it("reports a clear error when both clipboard strategies fail", async () => {
    installHttpClipboardFallback(false);
    renderOverview();

    fireEvent.click(screen.getByRole("button", { name: "knowledgeNetwork.copyNetworkIdentifier" }));

    await waitFor(() => {
      expect(messageMock.error).toHaveBeenCalledWith(
        "knowledgeNetwork.copyNetworkIdentifierFailed",
      );
    });
    expect(messageMock.success).not.toHaveBeenCalled();
  });
});

describe("WorkspaceOverviewSection extension actions", () => {
  it("passes the network's running version to the optional source link", () => {
    registerExtension({
      id: "project",
      capability: "project",
      slots: {
        WorkspaceVersionSourceLink: ({ networkId, runningVersion }) => (
          <a href={`/source/${networkId}/${runningVersion}`}>Published project</a>
        ),
      },
    });
    renderOverview(undefined, {
      ...detail,
      versioning: { enabled: true, running_version: 8, previous_version: 7, full_history: true },
    });
    expect(screen.getByRole("link", { name: "Published project" })).toHaveAttribute(
      "href",
      "/source/network-1/8",
    );
  });

  it("shows no extension button when no extension is installed", () => {
    renderOverview();

    expect(screen.queryByTestId(/^workspace-action-/)).toBeNull();
  });

  it("opens a registered page for this network in a new tab", () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    registerExtension({
      capability: "graph_explorer",
      id: "graph-explorer",
      workspaceActions: [
        {
          id: "graph-explorer",
          labelKey: "knowledgeNetwork.graphExplorer.openAction",
          path: (networkId) => `/knowledge-network/workspace/${networkId}/graph-explorer`,
        },
      ],
    });
    renderOverview("/studio");

    fireEvent.click(
      screen.getByRole("button", { name: "knowledgeNetwork.graphExplorer.openAction" }),
    );

    expect(open).toHaveBeenCalledWith(
      "/studio/knowledge-network/workspace/network-1/graph-explorer",
      "_blank",
      "noopener,noreferrer",
    );
  });
});

it("loads authorization management on demand and preserves drawer close behavior", async () => {
  renderOverview(undefined, { ...detail, operations: ["view_detail", "authorize"] });
  expect(screen.queryByTestId("authorization-drawer")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /knowledgeNetwork.authorizeAction/ }));
  const drawer = await screen.findByTestId("authorization-drawer");
  expect(drawer).toHaveAttribute("data-open", "true");
  fireEvent.click(screen.getByRole("button", { name: "close authorization" }));
  expect(drawer).toHaveAttribute("data-open", "false");
});

describe("WorkspaceOverviewSection action type card", () => {
  it("shows no action type card in a build without the Dynamic Model", () => {
    renderOverview(undefined, detail, true);

    expect(screen.queryByText("knowledgeNetwork.actionTypes")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "knowledgeNetwork.createActionTypeEntry" }),
    ).toBeNull();
  });

  it.each([false, true])("hands the card's entry the create permission: %s", (canCreate) => {
    registerExtension({
      capability: "kn_action_modeling",
      id: "dynamic-model-test",
      slots: {
        WorkspaceCreateActionTypeEntry: ({
          canCreate: allowed,
          networkId,
        }: WorkspaceCreateActionTypeEntryProps) =>
          allowed ? <button type="button">create in {networkId}</button> : null,
      },
    });
    renderOverview(undefined, detail, canCreate);

    expect(screen.getByText("knowledgeNetwork.actionTypes")).toBeTruthy();
    expect(Boolean(screen.queryByRole("button", { name: "create in network-1" }))).toBe(canCreate);
  });
});

describe("WorkspaceOverviewSection event class card", () => {
  it("shows no event class card in a build without event classes", () => {
    renderOverview(undefined, {
      ...detail,
      statistics: { ...detail.statistics, eventClassesTotal: 3 },
    });

    expect(screen.queryByText("knowledgeNetwork.eventClasses.nav")).toBeNull();
  });

  it("counts the event classes and hands the card's link to the extension", () => {
    registerExtension({
      capability: "kn_events",
      id: "event-classes-test",
      slots: {
        WorkspaceEventClassesEntry: ({ networkId }: WorkspaceEventClassesEntryProps) => (
          <button type="button">open event classes of {networkId}</button>
        ),
      },
    });
    renderOverview(undefined, {
      ...detail,
      statistics: { ...detail.statistics, eventClassesTotal: 3 },
    });

    const card = screen.getByText("knowledgeNetwork.eventClasses.nav").closest("div");
    expect(card).toHaveTextContent("3");
    expect(screen.getByRole("button", { name: "open event classes of network-1" })).toBeTruthy();
  });

  it("shows no number when the platform does not count the event classes", () => {
    registerExtension({
      capability: "kn_events",
      id: "event-classes-test",
      slots: {
        WorkspaceEventClassesEntry: () => <button type="button">open event classes</button>,
      },
    });
    // The fixture's statistics leave eventClassesTotal out, as such a platform does.
    renderOverview(undefined, detail);

    const card = screen.getByText("knowledgeNetwork.eventClasses.nav").closest("div");
    expect(card).toHaveTextContent("--");
    expect(card).not.toHaveTextContent("0");
  });
});
