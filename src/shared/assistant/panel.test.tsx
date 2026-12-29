/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { askAssistant, attachPanel } from "./panel";
import { AssistantSlot, AssistantSlotOutlet } from "./slots";

describe("askAssistant", () => {
  it("keeps what was asked before the panel was there, and says it once", () => {
    askAssistant({ text: "early" });
    const panel = vi.fn();
    const detach = attachPanel(panel);
    expect(panel).toHaveBeenCalledExactlyOnceWith({ text: "early" });

    askAssistant({ agent: "cypher" });
    expect(panel).toHaveBeenLastCalledWith({ agent: "cypher" });

    detach();
    const next = vi.fn();
    attachPanel(next)();
    expect(next).not.toHaveBeenCalled();
  });
});

describe("AssistantSlot", () => {
  it("fills the place in the panel, whichever of the two comes first", () => {
    const page = <AssistantSlot id="turn-1">from the page</AssistantSlot>;
    const { rerender } = render(page);
    expect(screen.queryByText("from the page")).not.toBeInTheDocument();

    rerender(
      <>
        {page}
        <section aria-label="panel">
          <AssistantSlotOutlet id="turn-1" />
        </section>
      </>,
    );
    expect(screen.getByRole("region", { name: "panel" })).toHaveTextContent("from the page");

    rerender(page);
    expect(screen.queryByText("from the page")).not.toBeInTheDocument();
  });
});
