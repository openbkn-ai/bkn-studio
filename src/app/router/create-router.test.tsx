/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { createMemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { DEFAULT_APP_ENTRY_PATH } from "@/app/router/app-paths";
import { createAppRouter } from "@/app/router/create-router";
import { registerExtension, resetExtensionsForTesting } from "@/framework/extension/registry";

afterEach(() => {
  resetExtensionsForTesting();
});

/** The routes beside the shell, under the pathless route that carries the assistant. */
const topRoutes = (router: ReturnType<typeof createAppRouter>) => router.routes[0]?.children ?? [];

describe("createAppRouter", () => {
  it("adds installed extensions beside the module routes", () => {
    registerExtension({
      capability: "demo_capability",
      id: "demo",
      routes: [{ element: <p />, path: "demo-shell" }],
      standaloneRoutes: [{ element: <p />, path: "/demo-standalone" }],
    });

    const router = createAppRouter();
    const shell = topRoutes(router).find((route) => route.path === DEFAULT_APP_ENTRY_PATH);

    expect(topRoutes(router).some((route) => route.path === "/demo-standalone")).toBe(true);
    expect(shell?.children?.some((route) => route.path === "demo-shell")).toBe(true);
    // The catch-all stays last so an extension route is not shadowed by the 404 page.
    expect(shell?.children?.at(-1)?.path).toBe("*");
  });

  it("lands the app root outside the shell, and the module pages inside it", () => {
    const routes = createAppRouter().routes;
    const matched = (path: string) =>
      createMemoryRouter(routes, { initialEntries: [path] }).state.matches.map(
        (match) => match.route,
      );

    // The first match of every page is the pathless root.
    expect(matched("/")).toHaveLength(2);
    expect(matched("/")[1]?.index).toBe(true);
    expect(matched("/home")[1]?.path).toBe(DEFAULT_APP_ENTRY_PATH);
  });

  it("routes an extension's personal-centre section inside the shell", () => {
    registerExtension({
      accountSections: [
        { component: () => null, descriptionKey: "d", id: "preferences", labelKey: "l" },
      ],
      capability: "demo_capability",
      id: "demo",
    });

    const shell = topRoutes(createAppRouter()).find(
      (route) => route.path === DEFAULT_APP_ENTRY_PATH,
    );

    expect(shell?.children?.some((route) => route.path === "account/preferences")).toBe(true);
  });

  it("routes a sidebar entry's workspace page beside the standalone routes", () => {
    registerExtension({
      capability: "demo_capability",
      id: "demo",
      workspaceNavItems: [
        {
          id: "list",
          labelKey: "list",
          page: { component: () => null, route: "/knowledge-network/workspace/:networkId/list" },
          path: (networkId) => `/knowledge-network/workspace/${networkId}/list`,
        },
      ],
    });

    const router = createAppRouter();

    expect(
      topRoutes(router).some(
        (route) => route.path === "/knowledge-network/workspace/:networkId/list",
      ),
    ).toBe(true);
  });

  it("builds the community routes when nothing is installed", () => {
    const router = createAppRouter();

    expect(topRoutes(router).some((route) => route.path === "/demo-standalone")).toBe(false);
  });
  it("provides a community knowledge base licence page without an installed extension", () => {
    const router = createAppRouter();
    const shell = topRoutes(router).find((r) => r.path === DEFAULT_APP_ENTRY_PATH);
    expect(shell?.children?.some((r) => r.path === "knowledge-base/*")).toBe(true);
  });
  it("does not shadow the installed knowledge base routes with a community fallback", () => {
    registerExtension({
      id: "knowledge-base",
      capability: "knowledge_base",
      routes: [{ path: "knowledge-base", element: <p>Installed knowledge base</p> }],
    });
    const router = createAppRouter();
    const shell = topRoutes(router).find((r) => r.path === DEFAULT_APP_ENTRY_PATH);
    expect(shell?.children?.some((r) => r.path === "knowledge-base")).toBe(true);
    expect(shell?.children?.some((r) => r.path === "knowledge-base/*")).toBe(false);
  });
});
