/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { registerExtension, resetExtensionsForTesting } from "@/framework/extension/registry";
import type { KnDiffDefinition, KnDiffResult } from "@/modules/knowledge-network/types/kn-version";

const { diffVersions } = vi.hoisted(() => ({ diffVersions: vi.fn() }));

vi.mock("@/modules/knowledge-network/services/kn-version.service", () => ({
  diffKnVersions: diffVersions,
}));

import {
  KnVersionImpact,
  KnVersionSwitchImpact,
} from "@/modules/knowledge-network/components/versions/KnVersionImpact";

const diff: KnDiffResult = {
  entries: [
    { action: "create", id: "ot_new", type: "object_type" },
    { action: "update", id: "at_reorder", type: "action_type" },
    { action: "delete", id: "ot_po", type: "object_type" },
    { action: "skip", id: "rt_x", type: "relation_type" },
  ],
};

function installImpact() {
  const seen: { networkId: string; changes: readonly KnDiffDefinition[] }[] = [];
  registerExtension({
    capability: "project",
    id: "impact",
    slots: {
      KnVersionImpact: (props) => {
        seen.push(props);
        return <div>impact:{props.changes.map((change) => change.id).join(",")}</div>;
      },
    },
  });
  return seen;
}

describe("KnVersionImpact", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    resetExtensionsForTesting();
  });

  it("hands the extension only the updated and deleted definitions", () => {
    const seen = installImpact();
    render(<KnVersionImpact networkId="kn-1" result={diff} />);
    expect(screen.getByText("impact:at_reorder,ot_po")).toBeTruthy();
    expect(seen[0].networkId).toBe("kn-1");
  });

  it("renders nothing without an extension or without changes", () => {
    const { container } = render(<KnVersionImpact networkId="kn-1" result={diff} />);
    expect(container.textContent).toBe("");

    installImpact();
    const unchanged = render(
      <KnVersionImpact
        networkId="kn-1"
        result={{ entries: [{ action: "create", id: "ot_new", type: "object_type" }] }}
      />,
    );
    expect(unchanged.container.textContent).toBe("");
  });

  it("reads the switch diff from the running version to the target", async () => {
    installImpact();
    diffVersions.mockResolvedValue(diff);
    render(<KnVersionSwitchImpact networkId="kn-1" version={3} />);
    await waitFor(() => expect(screen.getByText("impact:at_reorder,ot_po")).toBeTruthy());
    expect(diffVersions).toHaveBeenCalledWith("kn-1", "running", 3);
  });

  it("does not read the switch diff when no extension lists users", () => {
    const { container } = render(<KnVersionSwitchImpact networkId="kn-1" version={3} />);
    expect(diffVersions).not.toHaveBeenCalled();
    expect(container.textContent).toBe("");
  });

  it("shows nothing when the switch diff fails", async () => {
    installImpact();
    diffVersions.mockRejectedValue(new Error("boom"));
    const { container } = render(<KnVersionSwitchImpact networkId="kn-1" version={3} />);
    await waitFor(() => expect(diffVersions).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });
});
