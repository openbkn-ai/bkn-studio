/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MemoryRouter, useLocation } from "react-router-dom";

import { CypherQueryPage } from "./CypherQueryPage";

const mocks = vi.hoisted(() => ({ sceneProps: vi.fn() }));

vi.mock("@/modules/knowledge-network/components/cypher/CypherQueryScene", () => ({
  CypherQueryScene: (props: unknown) => {
    mocks.sceneProps(props);
    return null;
  },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>;
}

describe("CypherQueryPage", () => {
  it("renders the query scene for the network and offers no publishing of its own", () => {
    render(
      <MemoryRouter>
        <CypherQueryPage knId="supply" networkId="kn-1" />
      </MemoryRouter>,
    );

    expect(mocks.sceneProps).toHaveBeenCalledWith(
      expect.objectContaining({ knId: "supply", networkId: "kn-1" }),
    );
  });

  it("opens an object type's edit page in the same network", () => {
    render(
      <MemoryRouter initialEntries={["/query"]}>
        <CypherQueryPage knId="supply" networkId="kn-1" />
        <Where />
      </MemoryRouter>,
    );

    const props = mocks.sceneProps.mock.calls[0][0] as {
      onEditObjectType: (id: string) => void;
    };
    act(() => props.onEditObjectType("ot 1"));

    expect(screen.getByTestId("where").textContent).toBe(
      "/knowledge-network/workspace/kn-1/object-types/ot%201/edit",
    );
  });
});
