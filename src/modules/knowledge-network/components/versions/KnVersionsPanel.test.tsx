/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { registerExtension, resetExtensionsForTesting } from "@/framework/extension/registry";
import { runClientAction } from "@/shared/assistant/registry";
import type { KnVersioning } from "@/modules/knowledge-network/types/kn-version";

const { listEvents, listVersions } = vi.hoisted(() => ({
  listEvents: vi.fn(),
  listVersions: vi.fn(),
}));

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router-dom")>()),
  useNavigate: () => vi.fn(),
}));

vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({ message: { error: vi.fn(), success: vi.fn() } }),
}));

vi.mock("@/modules/knowledge-network/services/kn-version.service", () => ({
  listKnVersionEvents: listEvents,
  listKnVersions: listVersions,
}));

vi.mock("@/modules/knowledge-network/components/versions/PublishVersionModal", () => ({
  PublishVersionModal: () => null,
}));
vi.mock("@/modules/knowledge-network/components/versions/KnDiffModal", () => ({
  KnDiffModal: ({ open, initialTarget }: { open: boolean; initialTarget?: string }) =>
    open ? <div>compare {initialTarget}</div> : null,
}));

import { KnVersionsPanel } from "@/modules/knowledge-network/components/versions/KnVersionsPanel";

const versioned = (fullHistory: boolean): KnVersioning => ({
  draft: { base_version: 3, has_changes: true, outdated: false, revision: 12 },
  enabled: true,
  full_history: fullHistory,
  previous_version: 2,
  running_version: 3,
});

function renderPanel(props: {
  fullHistory?: boolean;
  canModify?: boolean;
  unversioned?: boolean;
  versioning?: KnVersioning;
}) {
  return render(
    <KnVersionsPanel
      canDelete
      canModify={props.canModify ?? true}
      networkId="kn-1"
      onChanged={vi.fn()}
      onViewChange={vi.fn()}
      versioning={
        props.versioning ??
        (props.unversioned
          ? { enabled: false, full_history: true, previous_version: 0, running_version: 0 }
          : versioned(props.fullHistory ?? true))
      }
    />,
  );
}

describe("KnVersionsPanel", () => {
  beforeAll(() => {
    // The table reads responsive breakpoints, which jsdom does not provide.
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      addEventListener: vi.fn(),
      addListener: vi.fn(),
      dispatchEvent: vi.fn(),
      matches: false,
      media: query,
      onchange: null,
      removeEventListener: vi.fn(),
      removeListener: vi.fn(),
    }));
  });

  beforeEach(() => {
    listEvents.mockResolvedValue({ items: [], total: 0 });
    listVersions.mockResolvedValue({
      items: [
        { status: "running", version: 3 },
        { status: "history", version: 2 },
      ],
      total: 2,
    });
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    resetExtensionsForTesting();
  });

  it("lets the assistant show what the draft changes, only to someone who can read it", async () => {
    const action = { kind: "page_action" as const, action_id: "show_draft_changes" };
    const turn = {
      threadId: "c",
      files: [],
      signal: new AbortController().signal,
      emit: vi.fn(),
      keep: vi.fn(),
    };

    renderPanel({ canModify: false });
    expect((await act(() => runClientAction(action, turn))).ok).toBe(false);
    cleanup();

    renderPanel({});
    expect((await act(() => runClientAction(action, turn))).ok).toBe(true);
    expect(screen.getByText("compare draft")).toBeTruthy();
  });

  it("shows the source project for each readable release using its own version metadata", async () => {
    registerExtension({
      capability: "project",
      id: "project",
      slots: {
        WorkspaceVersionSourceLink: ({ source }) =>
          source?.project_id ? (
            <a href={`/projects/${source.project_id}`}>{source.project_id}</a>
          ) : null,
      },
    });
    listVersions.mockResolvedValue({
      items: [
        {
          status: "running",
          version: 3,
          source: { type: "bkn-project", project_id: "project-new" },
        },
        {
          status: "history",
          version: 2,
          source: { type: "bkn-project", project_id: "project-old" },
        },
        {
          status: "purged",
          version: 1,
          source: { type: "bkn-project", project_id: "project-removed" },
        },
      ],
      total: 3,
    });
    renderPanel({});
    expect(await screen.findByRole("link", { name: "project-new" })).toHaveAttribute(
      "href",
      "/projects/project-new",
    );
    expect(screen.getByRole("link", { name: "project-old" })).toHaveAttribute(
      "href",
      "/projects/project-old",
    );
    expect(screen.queryByRole("link", { name: "project-removed" })).not.toBeInTheDocument();
  });

  it("shows version and event notes as the installed extension words them", async () => {
    registerExtension({
      capability: "project",
      id: "project",
      versionNotes: (notes) => notes.replace("Accepted: regression_not_passed", "Published anyway"),
    });
    listVersions.mockResolvedValue({
      items: [
        { notes: "Accepted: regression_not_passed\nFirst release", status: "running", version: 3 },
      ],
      total: 1,
    });
    listEvents.mockResolvedValue({
      items: [
        {
          id: "e1",
          notes: "Accepted: regression_not_passed\nFirst release",
          to_version: 3,
          type: "publish",
        },
      ],
      total: 1,
    });
    renderPanel({});

    // The version list words the notes, and so does the events list.
    expect(await screen.findByText("Published anyway First release")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "knowledgeNetwork.versions.tabEvents" }));
    await waitFor(() =>
      expect(screen.getAllByText("Published anyway First release")).toHaveLength(2),
    );
    expect(screen.queryByText(/regression_not_passed/)).toBeNull();
  });

  it("keeps discarding the draft and rolling back in the danger zone", () => {
    renderPanel({});
    const zone = screen.getByRole("region", { name: "knowledgeNetwork.versions.danger.title" });
    expect(
      within(zone).getByRole("button", { name: "knowledgeNetwork.versions.discard" }),
    ).toBeTruthy();
    expect(
      within(zone).getByRole("button", { name: "knowledgeNetwork.versions.danger.rollbackAction" }),
    ).toBeTruthy();
    // The daily actions stay where they were, without the destructive ones.
    expect(
      screen.getAllByRole("button", { name: "knowledgeNetwork.versions.discard" }),
    ).toHaveLength(1);
  });

  it("names the running version the draft goes back to, and none before the first publish", () => {
    renderPanel({});
    expect(screen.getByText("knowledgeNetwork.versions.danger.discardBody")).toBeInTheDocument();
    cleanup();

    renderPanel({
      versioning: {
        draft: { base_version: 0, has_changes: true, outdated: false, revision: 2 },
        enabled: true,
        full_history: true,
        previous_version: 0,
        running_version: 0,
      },
    });
    expect(
      screen.getByText("knowledgeNetwork.versions.danger.discardBodyEmpty"),
    ).toBeInTheDocument();
  });

  it("shows no danger zone to a reader", () => {
    renderPanel({ canModify: false });
    expect(
      screen.queryByRole("region", { name: "knowledgeNetwork.versions.danger.title" }),
    ).toBeNull();
  });

  it("explains a network without versions instead of offering to turn them on", () => {
    renderPanel({ unversioned: true });

    expect(screen.getByText("knowledgeNetwork.versions.notStarted")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(listVersions).not.toHaveBeenCalled();
  });

  it("shows deprecate and purge for a history version in the Professional edition", async () => {
    renderPanel({ fullHistory: true });

    await waitFor(() => expect(screen.getByText("v2")).toBeInTheDocument());
    expect(
      screen.getByRole("button", { name: "knowledgeNetwork.versions.deprecate" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "knowledgeNetwork.versions.purge" }),
    ).toBeInTheDocument();
  });

  it("hides deprecate, restore and purge when only two versions are kept", async () => {
    renderPanel({ fullHistory: false });

    await waitFor(() => expect(screen.getByText("v2")).toBeInTheDocument());
    expect(
      screen.queryByRole("button", { name: "knowledgeNetwork.versions.deprecate" }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "knowledgeNetwork.versions.purge" })).toBeNull();
    expect(
      screen.getAllByRole("button", { name: "knowledgeNetwork.versions.activate.action" }),
    ).toHaveLength(1);
  });
});
