/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { cleanup, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DefaultLanding } from "@/app/router/DefaultLanding";
import { defaultModuleRoutePath } from "@/app/router/module-routes";
import type { EntitlementView } from "@/framework/entitlement/types";
import {
  cameFromLanding,
  registerExtension,
  resetExtensionsForTesting,
} from "@/framework/extension/registry";

const entitlement = vi.hoisted(() => ({
  loading: false,
  snapshot: null as EntitlementView | null,
}));
vi.mock("@/framework/entitlement/use-entitlement", () => ({
  useEntitlementContext: () => entitlement,
}));
vi.mock("@/framework/context/use-runtime-config", () => ({
  useRuntimeConfig: () => ({ currentUser: { id: "u1", isSuperAdmin: false } }),
}));

function Landed() {
  const location = useLocation();
  return (
    <p>
      {location.pathname} {cameFromLanding(location.state) ? "from landing" : "from a link"}
    </p>
  );
}

function renderRoot() {
  const router = createMemoryRouter(
    [
      { element: <DefaultLanding />, path: "/" },
      { element: <Landed />, path: "*" },
    ],
    { initialEntries: ["/"] },
  );
  render(<RouterProvider router={router} />);
}

const covering = (capabilities: string[]): EntitlementView => ({
  capabilities,
  edition: "enterprise",
  extensions: ["demo_capability"],
  licensed: true,
  limits: {},
  state: "valid",
});

afterEach(() => {
  cleanup();
  entitlement.loading = false;
  entitlement.snapshot = null;
  resetExtensionsForTesting();
});

describe("DefaultLanding", () => {
  it("goes to the default module page when no extension chooses", async () => {
    entitlement.loading = true;
    renderRoot();
    expect(await screen.findByText(`${defaultModuleRoutePath} from a link`)).toBeTruthy();
  });

  it("goes where an extension chooses once the licence covers it", async () => {
    registerExtension({
      capability: "demo_capability",
      id: "demo",
      landingPath: (user) => (user.isSuperAdmin ? undefined : "/apps"),
    });
    entitlement.snapshot = covering(["demo_capability"]);
    renderRoot();
    expect(await screen.findByText("/apps from landing")).toBeTruthy();
  });

  it("waits for the licence before choosing", () => {
    registerExtension({ capability: "demo_capability", id: "demo", landingPath: () => "/apps" });
    entitlement.loading = true;
    renderRoot();
    expect(screen.getByRole("status")).toBeTruthy();
  });

  it("ignores an extension the licence does not cover, or one that does not answer", async () => {
    registerExtension({ capability: "demo_capability", id: "demo", landingPath: () => "/apps" });
    registerExtension({
      capability: "other_capability",
      id: "other",
      landingPath: () => undefined,
    });
    entitlement.snapshot = covering(["other_capability"]);
    renderRoot();
    expect(await screen.findByText(`${defaultModuleRoutePath} from a link`)).toBeTruthy();
  });
});
