/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import "@/app/locales/i18n";

import { Memories } from "./Memories";

const api = vi.hoisted(() => ({
  addMemory: vi.fn((): Promise<unknown> => Promise.resolve(undefined)),
  changeMemory: vi.fn(),
  clearInferredMemories: vi.fn(),
  deleteMemory: vi.fn(),
  listMemories: vi.fn(() => Promise.resolve({ entries: [], total: 0, next_cursor: null })),
}));
vi.mock("@/modules/assistant/services/assistant.service", () => api);

it("adds a memory and keeps the text when the server refuses it", async () => {
  api.addMemory.mockRejectedValueOnce(new Error("Holds a password."));
  render(<Memories />);

  fireEvent.click(await screen.findByRole("button", { name: "添加记忆" }));
  const text = screen.getByRole("textbox", { name: "添加记忆" });
  expect(text).toHaveAttribute("maxlength", "200");
  fireEvent.change(text, { target: { value: " Amounts in yuan " } });
  fireEvent.click(screen.getByRole("button", { name: "保存" }));
  await waitFor(() => expect(api.addMemory).toHaveBeenCalledExactlyOnceWith("Amounts in yuan"));
  expect(text).toHaveValue(" Amounts in yuan ");

  fireEvent.click(screen.getByRole("button", { name: "保存" }));
  await waitFor(() => expect(text).not.toBeInTheDocument());
  expect(api.listMemories).toHaveBeenCalledTimes(2);
});
