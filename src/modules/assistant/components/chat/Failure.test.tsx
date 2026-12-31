/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import "@/app/locales/i18n";

import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it } from "vitest";

import { Failure } from "./Failure";

it("says why the service refused, where it told", () => {
  const error = { text: "模型服务拒绝了这次请求。", code: "BknAgent.Model.CallFailed" };
  const reason = { code: "Unauthorized", message: "访问令牌已过期。" };
  const { rerender } = render(<Failure error={{ ...error, reason }} />, { wrapper: MemoryRouter });
  expect(screen.getByText("原因：访问令牌已过期。 (Unauthorized)")).toBeInTheDocument();
  rerender(<Failure error={error} />);
  expect(screen.queryByText(/原因/)).not.toBeInTheDocument();
});
