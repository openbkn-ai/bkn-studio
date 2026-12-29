/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

const list = vi.hoisted(() => vi.fn());
vi.mock("@/modules/knowledge-network/services/object-type.service", () => ({
  listKnowledgeNetworkObjectTypes: list,
}));

import { mentionQuery, useMentions } from "./use-mentions";

it("knows an @ that names something from one inside an address", () => {
  expect(mentionQuery("看看@采购")).toBe("采购");
  expect(mentionQuery("@")).toBe("");
  expect(mentionQuery("mail me@home")).toBeUndefined();
  expect(mentionQuery("@orders and")).toBeUndefined();
});

it("offers the object types of the network on screen, and none elsewhere", async () => {
  list.mockResolvedValue([
    { id: "po", name: "采购订单" },
    { id: "supplier", name: "供应商" },
  ]);
  const { result, rerender } = renderHook(
    ({ of: [network, query] }: { of: Parameters<typeof useMentions> }) =>
      useMentions(network, query),
    { initialProps: { of: ["kn1", "采购"] } },
  );

  await waitFor(() =>
    expect(result.current).toEqual([{ type: "object_type", id: "po", name: "采购订单" }]),
  );
  rerender({ of: [null, ""] });
  expect(result.current).toEqual([]);
  expect(list).toHaveBeenCalledTimes(1);
});
