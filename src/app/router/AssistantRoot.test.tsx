/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { expect, it, vi } from "vitest";

import { useAssistantPanel } from "@/shared/assistant";

import { AssistantRoot } from "./AssistantRoot";

const panel = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error("Failed to fetch dynamically imported module");
  }),
);
vi.mock("@/framework/context/use-runtime-config", () => ({
  useRuntimeConfig: () => ({ features: { globalAssistant: true } }),
}));
vi.mock("@/modules/assistant/components/AssistantPanel", () => ({ AssistantPanel: panel }));
vi.mock("@/shared/assistant/AssistantPageBridge", () => ({ AssistantPageBridge: () => null }));

function Page() {
  return <p>{useAssistantPanel() ? "in the panel" : "its own assistant"}</p>;
}

it("keeps the application, with the assistants of the pages, when the assistant cannot be shown", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const router = createMemoryRouter([
    { element: <AssistantRoot />, children: [{ index: true, element: <Page /> }] },
  ]);
  render(<RouterProvider router={router} />);

  await waitFor(() => expect(panel).toHaveBeenCalled());
  // React has given up on the panel by now.
  await act(() => new Promise<void>((resolve) => window.setTimeout(resolve, 600)));
  expect(screen.getByText("its own assistant")).toBeInTheDocument();
});
