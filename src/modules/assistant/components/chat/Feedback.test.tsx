/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/app/locales/i18n";

import { Feedback } from "./Feedback";

const api = vi.hoisted(() => ({
  markAnswer: vi.fn((_runId: string, rating: string) =>
    Promise.resolve({ feedback_id: "f1", rating }),
  ),
  unmarkAnswer: vi.fn(() => Promise.resolve(undefined)),
}));
vi.mock("@/modules/assistant/services/assistant.service", () => api);

const right = () => screen.getByRole("button", { name: "回答有帮助" });
const wrong = () => screen.getByRole("button", { name: "回答有误" });

describe("Feedback", () => {
  beforeEach(() => vi.clearAllMocks());

  it("notes that an answer helped, and takes it back with a second click", async () => {
    render(<Feedback runId="r1" />);
    fireEvent.click(right());
    await waitFor(() => expect(right()).toHaveAttribute("aria-pressed", "true"));
    expect(api.markAnswer).toHaveBeenCalledWith("r1", "right");

    fireEvent.click(right());
    await waitFor(() => expect(right()).toHaveAttribute("aria-pressed", "false"));
    expect(api.unmarkAnswer).toHaveBeenCalledWith("f1");
  });

  it("asks what is wrong before it notes it, and shows an earlier mark", async () => {
    render(<Feedback given={{ feedback_id: "f0", rating: "right" }} runId="r1" />);
    expect(right()).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(wrong());
    expect(api.markAnswer).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: " one too many " } });
    fireEvent.click(screen.getByRole("button", { name: "提交" }));
    expect(await screen.findByRole("status")).toHaveTextContent("已记录，将用于改进");
    expect(api.markAnswer).toHaveBeenCalledWith("r1", "wrong", "one too many");
  });
});
