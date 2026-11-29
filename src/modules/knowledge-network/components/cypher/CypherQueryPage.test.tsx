/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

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

describe("CypherQueryPage", () => {
  it("renders the query scene for the network and offers no publishing of its own", () => {
    render(<CypherQueryPage knId="supply" networkId="kn-1" />);

    expect(mocks.sceneProps).toHaveBeenCalledWith({ knId: "supply", networkId: "kn-1" });
  });
});
