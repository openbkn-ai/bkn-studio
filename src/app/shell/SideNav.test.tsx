/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { afterEach, describe, expect, it, vi } from "vitest";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { noteAccountReturn, resetAccountReturnForTesting } from "@/app/shell/account-return";
import { SideNav } from "@/app/shell/SideNav";
import { registerExtension, resetExtensionsForTesting } from "@/framework/extension/registry";
import { bknTraceNavigation } from "@/modules/bkn-trace/navigation";
import { dataCatalogNavigation } from "@/modules/data-catalog/navigation";
import type { EntitlementView } from "@/framework/entitlement/types";

import { shouldAlwaysShowEditionBadge } from "@/app/shell/navigation/edition-badge";
import { CAPABILITIES } from "@/framework/entitlement/capabilities";

describe("shouldAlwaysShowEditionBadge", () => {
  it("lets a known capability hide its paid badge once the entitlement is available", () => {
    expect(shouldAlwaysShowEditionBadge({ paidCapability: CAPABILITIES.RBAC_BASIC })).toBe(false);
  });

  it("keeps a static product badge when no capability state is available", () => {
    expect(shouldAlwaysShowEditionBadge({})).toBe(true);
  });

  it("keeps the static badge for other unreported capabilities", () => {
    expect(shouldAlwaysShowEditionBadge({ paidCapability: CAPABILITIES.KN_TOOL_MOUNTS })).toBe(
      true,
    );
  });
});

const badgeState = vi.hoisted(() => ({ snapshot: null as EntitlementView | null, chinese: false }));
const routerState = vi.hoisted(() => ({ navigate: vi.fn(), pathname: "/knowledge-base" }));
const userState = vi.hoisted(() => ({ isSuperAdmin: false }));
vi.mock("react-router-dom", () => ({
  useLocation: () => ({ pathname: routerState.pathname }),
  useMatches: () => [],
  useNavigate: () => routerState.navigate,
}));
vi.mock("@/framework/context/use-runtime-config", () => ({
  useRuntimeConfig: () => ({ currentUser: userState }),
}));
vi.mock("@/framework/entitlement/use-entitlement", () => ({
  useEntitlement: () => badgeState.snapshot,
  useEntitlementContext: () => badgeState,
}));
vi.mock("@/app/shell/navigation/use-console-navigation", () => ({
  useConsoleNavigation: () => [
    {
      key: "general-business-knowledge-network",
      labelKey: "group",
      children: dataCatalogNavigation.items,
    },
    ...bknTraceNavigation.items,
  ],
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => {
      if (key === "shell.items.knowledgeBase")
        return badgeState.chinese ? "知识库" : "Knowledge base";
      if (key === "shell.stage.beta") return "Beta";
      if (key === "common.entitlement.editionsShort.professional")
        return badgeState.chinese ? "专业版" : "Pro";
      return key;
    },
  }),
}));
afterEach(cleanup);
describe("business provenance sidebar label", () => {
  it.each([
    ["community", "unlicensed", true],
    ["professional", "valid", true],
    ["enterprise", "valid", false],
    ["enterprise", "invalid", true],
  ] as const)("%s (%s) shows the enterprise badge: %s", (edition, state, visible) => {
    badgeState.snapshot = {
      edition,
      state,
      licensed: state === "valid",
      capabilities: [],
      extensions: [],
      limits: {},
    };
    render(<SideNav collapsed={false} onToggleCollapsed={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /shell.items.observability$/ }));
    const entry = screen.getByRole("button", { name: /shell.items.businessProvenance/ });
    expect(Boolean(within(entry).queryByText("common.entitlement.editionsShort.enterprise"))).toBe(
      visible,
    );
  });
});

describe("knowledge base sidebar labels", () => {
  // The same rule as project management: the label goes only once the licence covers it and the
  // deployment reports the knowledge base, so a Professional licence on community images keeps it.
  const cases = [
    { edition: "community", served: false, badge: true },
    { edition: "professional", served: false, badge: true },
    { edition: "professional", served: true, badge: false },
    { edition: "enterprise", served: true, badge: false },
  ] as const;
  for (const chinese of [false, true])
    for (const { edition, served, badge } of cases) {
      it(`${chinese ? "Chinese" : "English"} ${edition}${served ? " with" : " without"} the knowledge base service shows no Beta${badge ? ", and Pro" : " and no Pro"}`, () => {
        badgeState.chinese = chinese;
        badgeState.snapshot = {
          edition,
          licensed: edition !== "community",
          state: edition === "community" ? "unlicensed" : "valid",
          capabilities: served ? [CAPABILITIES.KNOWLEDGE_BASE] : [],
          extensions: served ? [CAPABILITIES.KNOWLEDGE_BASE] : [],
          limits: {},
        };
        render(<SideNav collapsed={false} onToggleCollapsed={() => {}} />);
        const button = screen.getByRole("button", {
          name: chinese ? /^知识库/ : /^Knowledge base/,
        });
        expect(within(button).queryByText("Beta")).toBeNull();
        expect(Boolean(within(button).queryByText(chinese ? "专业版" : "Pro"))).toBe(badge);
      });
    }
});

describe("personal centre sidebar", () => {
  const snapshot = (capabilities: string[]): EntitlementView => ({
    capabilities,
    edition: "enterprise",
    extensions: ["demo_capability"],
    licensed: true,
    limits: {},
    state: "valid",
  });

  afterEach(() => {
    routerState.navigate.mockReset();
    routerState.pathname = "/knowledge-base";
    userState.isSuperAdmin = false;
    resetAccountReturnForTesting();
    resetExtensionsForTesting();
  });

  function registerPreferences() {
    registerExtension({
      accountSections: [
        {
          component: () => null,
          descriptionKey: "demo.preferences.description",
          id: "preferences",
          labelKey: "demo.preferences",
          visible: (user) => user.isSuperAdmin,
        },
      ],
      capability: "demo_capability",
      id: "demo",
    });
  }

  it("lists an extension's section for a user who has it, while the licence covers it", () => {
    registerPreferences();
    routerState.pathname = "/account/preferences";
    userState.isSuperAdmin = true;
    badgeState.snapshot = snapshot(["demo_capability"]);
    render(<SideNav collapsed={false} onToggleCollapsed={() => {}} />);

    const entry = screen.getByRole("button", { name: "demo.preferences" });
    expect(entry.className).toContain("is-active");
    fireEvent.click(entry);
    expect(routerState.navigate).toHaveBeenCalledWith("/account/preferences");
  });

  it("leaves the section out for a user without it or a licence that does not cover it", () => {
    registerPreferences();
    routerState.pathname = "/account/profile";
    badgeState.snapshot = snapshot(["demo_capability"]);
    const { unmount } = render(<SideNav collapsed={false} onToggleCollapsed={() => {}} />);
    expect(screen.queryByRole("button", { name: "demo.preferences" })).toBeNull();
    unmount();

    userState.isSuperAdmin = true;
    badgeState.snapshot = snapshot([]);
    render(<SideNav collapsed={false} onToggleCollapsed={() => {}} />);
    expect(screen.queryByRole("button", { name: "demo.preferences" })).toBeNull();
  });

  it("goes back to the page shown before the personal centre", () => {
    routerState.pathname = "/account/profile";
    badgeState.snapshot = snapshot([]);
    noteAccountReturn({ hash: "", pathname: "/apps", search: "?tab=analyses" });
    noteAccountReturn({ hash: "", pathname: "/account/security", search: "" });
    render(<SideNav collapsed={false} onToggleCollapsed={() => {}} />);

    fireEvent.click(screen.getByRole("button", { name: "account.navigation.back" }));
    expect(routerState.navigate).toHaveBeenCalledWith("/apps?tab=analyses");
  });

  it("goes to the app root when no page was shown before it in this tab", () => {
    routerState.pathname = "/account/profile";
    badgeState.snapshot = snapshot([]);
    render(<SideNav collapsed={false} onToggleCollapsed={() => {}} />);

    fireEvent.click(screen.getByRole("button", { name: "account.navigation.back" }));
    expect(routerState.navigate).toHaveBeenCalledWith("/");
  });
});
