/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import "@/app/locales/i18n";

import { render, screen } from "@testing-library/react";
import i18n from "i18next";
import { RouterProvider, createMemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { EntitlementContext } from "@/framework/entitlement/entitlement-context";
import type { Entitlement } from "@/framework/entitlement/types";
import {
  extensionAccountWorkOrders,
  extensionActionExecutionGate,
  extensionInstanceHandOvers,
  extensionMockViewerPermissions,
  extensionPermissionRequestResourcePath,
  extensionPermissions,
  handOverLimit,
  extensionRoutes,
  extensionStandaloneRoutes,
  extensionWorkspaceActions,
  extensionWorkspacePage,
  extensionWorkspacePageRoutes,
  freezeExtensions,
  registerExtension,
  resetExtensionsForTesting,
  versionNotesText,
} from "@/framework/extension/registry";

afterEach(() => {
  resetExtensionsForTesting();
});

function entitlement(overrides: Partial<Entitlement>): Entitlement {
  return {
    capabilities: [],
    edition: "community",
    extensions: [],
    features: [],
    licensed: false,
    limits: {},
    state: "unlicensed",
    ...overrides,
  };
}

function renderStandalone(path: string, snapshot: Entitlement | null) {
  const router = createMemoryRouter(extensionStandaloneRoutes(), { initialEntries: [path] });
  render(
    <EntitlementContext.Provider value={{ loading: false, refresh: async () => {}, snapshot }}>
      <RouterProvider router={router} />
    </EntitlementContext.Provider>,
  );
}

function registerDemo() {
  registerExtension({
    capability: "demo_capability",
    id: "demo",
    standaloneRoutes: [{ element: <p>demo page</p>, path: "/demo" }],
  });
}

describe("extension registry", () => {
  it("shows version notes as written unless an extension words them", () => {
    expect(versionNotesText("Accepted: broken_links\nFirst release")).toBe(
      "Accepted: broken_links\nFirst release",
    );
    registerExtension({ capability: "other", id: "plain" });
    expect(versionNotesText("First release")).toBe("First release");
    registerExtension({
      capability: "project",
      id: "project",
      versionNotes: (notes) =>
        notes.replace("Accepted: broken_links", "Published with broken links"),
    });
    expect(versionNotesText("Accepted: broken_links\nFirst release")).toBe(
      "Published with broken links\nFirst release",
    );
  });

  it("renders an extension page where the server reports its capability", () => {
    registerDemo();
    renderStandalone(
      "/demo",
      entitlement({ capabilities: ["demo_capability"], extensions: ["demo_capability"] }),
    );

    expect(screen.getByText("demo page")).toBeInTheDocument();
  });

  // The build carries the code; only the capability list decides whether it shows.
  it("does not mount the page when the licence does not cover it", () => {
    registerDemo();
    renderStandalone("/demo", entitlement({ extensions: ["demo_capability"] }));

    expect(screen.queryByText("demo page")).not.toBeInTheDocument();
  });

  it("does not mount the page before the capability list arrives", () => {
    registerDemo();
    renderStandalone("/demo", null);

    expect(screen.queryByText("demo page")).not.toBeInTheDocument();
  });

  // A catalogued capability the licence does not cover gets the upgrade page, not a bare
  // refusal: what it is, the edition it needs, and the way to the licence portal.
  it("offers the upgrade when the licence falls short of a catalogued capability", () => {
    registerExtension({
      capability: "graph_explorer",
      id: "demo",
      standaloneRoutes: [{ element: <p>demo page</p>, path: "/demo" }],
    });
    renderStandalone(
      "/demo",
      entitlement({ edition: "community", extensions: ["graph_explorer"], state: "valid" }),
    );

    expect(screen.queryByText("demo page")).not.toBeInTheDocument();
    expect(screen.getByText("图探索")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "升级到专业版" })).toHaveAttribute(
      "href",
      "https://license.openbkn.ai/",
    );
  });

  it("opens a catalogued capability once the licence covers it", () => {
    registerExtension({
      capability: "graph_explorer",
      id: "demo",
      standaloneRoutes: [{ element: <p>demo page</p>, path: "/demo" }],
    });
    renderStandalone(
      "/demo",
      entitlement({
        capabilities: ["graph_explorer"],
        edition: "professional",
        extensions: ["graph_explorer"],
        licensed: true,
        state: "valid",
      }),
    );

    expect(screen.getByText("demo page")).toBeInTheDocument();
  });

  // Workshop is Enterprise: bkn-safe-ee reports it only under an Enterprise licence, and the page
  // opens only once both the licence and the enterprise services are there.
  describe("Workshop at the Enterprise tier", () => {
    function renderWorkshop(snapshot: Entitlement) {
      registerExtension({
        capability: "workshop",
        id: "demo",
        standaloneRoutes: [{ element: <p>demo page</p>, path: "/demo" }],
      });
      renderStandalone("/demo", snapshot);
    }

    it("offers the Enterprise upgrade to a Professional licence", () => {
      renderWorkshop(
        entitlement({
          edition: "professional",
          extensions: ["workshop"],
          licensed: true,
          state: "valid",
        }),
      );

      expect(screen.queryByText("demo page")).not.toBeInTheDocument();
      expect(screen.getByRole("link", { name: "升级到企业版" })).toBeInTheDocument();
    });

    it("keeps the page locked under an Enterprise licence until the services report it", () => {
      renderWorkshop(
        entitlement({ edition: "enterprise", extensions: [], licensed: true, state: "valid" }),
      );

      expect(screen.queryByText("demo page")).not.toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "升级到企业版" })).not.toBeInTheDocument();
    });

    it("opens with an Enterprise licence and the enterprise services", () => {
      renderWorkshop(
        entitlement({
          capabilities: ["workshop"],
          edition: "enterprise",
          extensions: ["workshop"],
          licensed: true,
          state: "valid",
        }),
      );

      expect(screen.getByText("demo page")).toBeInTheDocument();
    });
  });

  // Entering the catalog does not move the knowledge base off its capability guard: without the
  // licence it gets the plain guard, not the edition upgrade page.
  it("keeps the knowledge base on its capability guard", () => {
    registerExtension({
      capability: "knowledge_base",
      id: "demo",
      standaloneRoutes: [{ element: <p>demo page</p>, path: "/demo" }],
    });
    renderStandalone(
      "/demo",
      entitlement({ edition: "community", extensions: ["knowledge_base"], state: "valid" }),
    );

    expect(screen.queryByText("demo page")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "升级到专业版" })).not.toBeInTheDocument();
  });

  it("keeps shell routes and standalone routes apart", () => {
    registerExtension({
      capability: "demo_capability",
      id: "demo",
      routes: [{ element: <p />, path: "demo-shell" }],
      standaloneRoutes: [{ element: <p />, path: "/demo-standalone" }],
    });

    expect(extensionRoutes().map((route) => route.path)).toEqual(["demo-shell"]);
    expect(extensionStandaloneRoutes().map((route) => route.path)).toEqual(["/demo-standalone"]);
  });

  it("rejects the same id twice", () => {
    registerDemo();

    expect(registerDemo).toThrow(/registered twice/);
  });

  // The router is built once at mount; a late route would be silently missing.
  it("rejects a registration after the app mounted", () => {
    freezeExtensions();

    expect(registerDemo).toThrow(/after the app mounted/);
  });

  // The gate wraps route.element, so a route rendered through lazy would bypass it.
  it("rejects a route with no element to gate", () => {
    expect(() =>
      registerExtension({
        capability: "demo_capability",
        id: "demo",
        standaloneRoutes: [{ lazy: () => Promise.resolve({ element: <p /> }), path: "/demo" }],
      }),
    ).toThrow(/without an element/);
  });

  it("routes only the sidebar entries that bring a page, behind the extension's capability", () => {
    const Page = () => <p>analysis list</p>;
    registerExtension({
      capability: "demo_capability",
      id: "demo",
      workspaceNavItems: [
        {
          id: "list",
          labelKey: "list",
          page: { component: Page, route: "/kn/:networkId/list" },
          path: (networkId) => `/kn/${networkId}/list`,
        },
        { id: "standalone", labelKey: "standalone", path: (networkId) => `/kn/${networkId}/x` },
      ],
    });

    const routes = extensionWorkspacePageRoutes((entry) => ({
      element: <entry.page.component />,
      path: entry.page.route,
    }));
    expect(routes.map((route) => route.path)).toEqual(["/kn/:networkId/list"]);
    expect(extensionWorkspacePage("demo:list")?.page.component).toBe(Page);
    expect(extensionWorkspacePage("demo:standalone")).toBeUndefined();

    const show = (snapshot: Entitlement) => {
      const router = createMemoryRouter(routes, { initialEntries: ["/kn/n1/list"] });
      return render(
        <EntitlementContext.Provider value={{ loading: false, refresh: async () => {}, snapshot }}>
          <RouterProvider router={router} />
        </EntitlementContext.Provider>,
      );
    };
    const locked = show(entitlement({ extensions: ["demo_capability"] }));
    expect(screen.queryByText("analysis list")).not.toBeInTheDocument();
    locked.unmount();
    show(entitlement({ capabilities: ["demo_capability"], extensions: ["demo_capability"] }));
    expect(screen.getByText("analysis list")).toBeInTheDocument();
  });

  it("rejects a workspace page whose route does not take the network", () => {
    expect(() =>
      registerExtension({
        capability: "demo_capability",
        id: "demo",
        workspaceNavItems: [
          {
            id: "list",
            labelKey: "list",
            page: { component: () => null, route: "/kn/list" },
            path: () => "/kn/list",
          },
        ],
      }),
    ).toThrow(/:networkId/);
  });

  // Two extensions may each name their button after themselves; the React key must not collide.
  it("lists workspace buttons across extensions under distinct keys", () => {
    const path = (networkId: string) => `/demo/${networkId}`;
    registerExtension({
      capability: "demo_capability",
      id: "first",
      workspaceActions: [{ id: "open", labelKey: "first.open", path }],
    });
    registerExtension({
      capability: "demo_capability",
      id: "second",
      workspaceActions: [{ id: "open", labelKey: "second.open", path }],
    });

    expect(extensionWorkspaceActions().map(({ key, labelKey }) => ({ key, labelKey }))).toEqual([
      { key: "first:open", labelKey: "first.open" },
      { key: "second:open", labelKey: "second.open" },
    ]);
  });

  it("lists instance hand-overs under distinct keys, none in a community build", () => {
    expect(extensionInstanceHandOvers()).toEqual([]);
    registerExtension({
      capability: "demo_capability",
      id: "first",
      instanceHandOvers: [
        {
          id: "open",
          labelKey: "first.open",
          maxInstances: 10,
          path: (networkId) => `/demo/${networkId}`,
          url: (pageUrl, ids) => `${pageUrl}#ids=${ids.join(",")}`,
        },
      ],
    });

    const [handOver] = extensionInstanceHandOvers();
    expect(handOver.key).toBe("first:open");
    expect(handOver.url("https://studio/demo/n1", ["a-1", "b-2"], [])).toBe(
      "https://studio/demo/n1#ids=a-1,b-2",
    );
  });

  it("reads a hand-over's limit when it is a function, each time it is asked", () => {
    let limit = 500;
    const handOver = {
      id: "open",
      labelKey: "first.open",
      maxInstances: () => limit,
      path: () => "/",
      url: (pageUrl: string) => pageUrl,
    };
    expect(handOverLimit(handOver)).toBe(500);
    // Raised on the page that takes the instances, in another tab.
    limit = 1500;
    expect(handOverLimit(handOver)).toBe(1500);
    expect(handOverLimit({ ...handOver, maxInstances: 10 })).toBe(10);
  });

  it("adds copy without overriding what is already there", () => {
    i18n.addResourceBundle("en-US", "translation", { extensionDemo: { kept: "core" } }, true, true);

    registerExtension({
      capability: "demo_capability",
      id: "demo",
      locales: { "en-US": { extensionDemo: { added: "extension", kept: "extension" } } },
    });

    expect(i18n.getResource("en-US", "translation", "extensionDemo.kept")).toBe("core");
    expect(i18n.getResource("en-US", "translation", "extensionDemo.added")).toBe("extension");
  });
});

it("keeps the account work-order extension optional for community builds", () => {
  expect(extensionAccountWorkOrders()).toBeUndefined();
  const WorkOrders = () => null;
  registerExtension({
    id: "governance",
    capability: "action_governance",
    accountWorkOrders: WorkOrders,
  });
  expect(extensionAccountWorkOrders()).toBe(WorkOrders);
});

it("keeps the action execution gate optional for community builds", () => {
  expect(extensionActionExecutionGate()).toBeUndefined();
  const Gate = () => null;
  registerExtension({
    id: "governance",
    capability: "action_governance",
    actionExecutionGate: Gate,
  });
  expect(extensionActionExecutionGate()).toBe(Gate);
});

it("collects the permission points the extensions declare, each once", () => {
  expect(extensionPermissions()).toEqual([]);
  registerExtension({ id: "one", capability: "one", permissions: ["one:view", "shared:view"] });
  registerExtension({ id: "two", capability: "two", permissions: ["shared:view", "two:view"] });
  expect(extensionPermissions()).toEqual(["one:view", "shared:view", "two:view"]);
});

it("collects the mock viewer's points and finds the API path of a permission request's resource", () => {
  expect(extensionMockViewerPermissions()).toEqual([]);
  expect(extensionPermissionRequestResourcePath("thing", "t1")).toBeUndefined();
  registerExtension({
    id: "one",
    capability: "one",
    mockViewerPermissions: ["one:view"],
    permissionRequestResourcePath: (type, id) => (type === "thing" ? `/one/${id}` : undefined),
  });
  registerExtension({ id: "two", capability: "two", mockViewerPermissions: ["two:view"] });
  expect(extensionMockViewerPermissions()).toEqual(["one:view", "two:view"]);
  expect(extensionPermissionRequestResourcePath("thing", "t1")).toBe("/one/t1");
  expect(extensionPermissionRequestResourcePath("other", "t1")).toBeUndefined();
});
