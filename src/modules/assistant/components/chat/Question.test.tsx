/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import "@/app/locales/i18n";

import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { Question } from "./Question";

afterEach(() => vi.restoreAllMocks());

it("folds a long text and leaves a short one as it is", () => {
  const height = vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(40);
  const { unmount } = render(<Question files={[]} text="short" />);
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
  unmount();

  height.mockReturnValue(900);
  render(<Question files={["a.csv"]} text="long" />);
  expect(screen.getByText("a.csv")).toBeInTheDocument();
  expect(screen.getByText("long")).toHaveAttribute("data-folded");
  fireEvent.click(screen.getByRole("button", { name: "展开全文" }));
  expect(screen.getByText("long")).not.toHaveAttribute("data-folded");
  fireEvent.click(screen.getByRole("button", { name: "收起" }));
  expect(screen.getByText("long")).toHaveAttribute("data-folded");
});
