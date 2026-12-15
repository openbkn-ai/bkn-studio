/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { LogicDataViewer } from "./LogicDataViewer";

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

const instances = vi.fn();
vi.mock("@/modules/knowledge-network/services/object-type.service", () => ({
  queryObjectTypeInstances: (...args: unknown[]) => instances(...args) as unknown,
}));

const originalMatchMedia = window.matchMedia;

beforeAll(() => {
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

afterAll(() => {
  window.matchMedia = originalMatchMedia;
});

afterEach(() => {
  cleanup();
  instances.mockReset();
});

describe("LogicDataViewer", () => {
  it("shows and hands over a property named key as the instance has it", async () => {
    instances.mockResolvedValue({
      rows: [
        { key: "k-1", name: "First" },
        { key: "k-2", name: "Second" },
      ],
      total: 2,
    });
    const onPick = vi.fn();
    render(
      <LogicDataViewer
        currentObjectTypeId="item"
        networkId="net-1"
        objectTypeId="item"
        objectTypes={[
          {
            id: "item",
            name: "Item",
            properties: [
              { name: "key", type: "string" },
              { name: "name", type: "string" },
            ],
          },
        ]}
        onClose={vi.fn()}
        onPick={onPick}
        open
      />,
    );

    expect(await screen.findByText("k-2")).toBeTruthy();
    const picks = screen.getAllByRole("button", {
      name: "knowledgeNetwork.objectTypeLogicData.pick",
    });
    fireEvent.click(picks[1]);
    await waitFor(() => expect(onPick).toHaveBeenCalledTimes(1));
    expect(onPick.mock.calls[0]?.[0]).toEqual({ key: "k-2", name: "Second" });
  });
});
