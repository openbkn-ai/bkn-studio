/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { createMemoryRouter, RouterProvider, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { accountReturnPath, resetAccountReturnForTesting } from "@/app/shell/account-return";
import { AssistantPanelProvider } from "@/shared/assistant";
import { TopBar, type TopBarProps } from "@/app/shell/TopBar";
import type { EntitlementView } from "@/framework/entitlement/types";
import { registerExtension, resetExtensionsForTesting } from "@/framework/extension/registry";

const entitlement = vi.hoisted(() => ({ snapshot: null as EntitlementView | null }));
vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("@/framework/entitlement/use-entitlement", () => ({
  useEntitlement: () => entitlement.snapshot,
  useEntitlementContext: () => entitlement,
}));
vi.mock("@/framework/context/use-runtime-config", () => ({
  useRuntimeConfig: () => ({
    auth: { tokenManager: { getAccessToken: () => null } },
    currentUser: { id: "u1", isAdmin: false, name: "Ann", roles: [] },
    locale: "zh-CN",
    mode: "dev",
  }),
  useUpdateLocale: () => vi.fn(),
}));
vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({ modal: { error: vi.fn() } }),
}));
vi.mock("@/app/theme/theme-context", () => ({
  useResolvedTheme: () => "light",
  useToggleTheme: () => vi.fn(),
}));
vi.mock("@/app/shell/UserPill", () => ({ UserPill: () => null }));
vi.mock("@/modules/notification", () => ({
  NotificationBell: ({ onOpenTodo }: { onOpenTodo?: () => void }) => (
    <button onClick={onOpenTodo} type="button">
      bell
    </button>
  ),
}));
vi.mock("@/modules/account/services/permission-requests.service", () => ({
  getPermissionRequestTodoSummary: () => Promise.resolve(null),
  onPermissionRequestTodoSummaryChanged: () => () => undefined,
}));

const enterprise = (capabilities: string[]): EntitlementView => ({
  capabilities,
  edition: "enterprise",
  extensions: ["demo_capability"],
  licensed: true,
  limits: {},
  state: "valid",
});

function Where() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname}</output>;
}

function renderTopBar(props?: TopBarProps, path = "/apps", assistant = false) {
  const page = (content: ReactNode) => (
    <>
      {content}
      <Where />
    </>
  );
  const router = createMemoryRouter(
    [
      { element: page(<TopBar {...props} />), path: "/apps" },
      { element: page(<TopBar {...props} />), path: "/home" },
      { element: page(null), path: "*" },
    ],
    { initialEntries: [path] },
  );
  return render(
    <AssistantPanelProvider value={assistant}>
      <RouterProvider router={router} />
    </AssistantPanelProvider>,
  );
}

afterEach(() => {
  cleanup();
  entitlement.snapshot = null;
  resetAccountReturnForTesting();
  resetExtensionsForTesting();
});

describe("TopBar", () => {
  it("shows the buttons an extension adds while the licence covers it", () => {
    registerExtension({
      capability: "demo_capability",
      id: "demo",
      topBarActions: [() => <button type="button">apps</button>],
    });
    entitlement.snapshot = enterprise([]);
    renderTopBar(undefined, "/home");
    expect(screen.queryByRole("button", { name: "apps" })).toBeNull();
    cleanup();

    entitlement.snapshot = enterprise(["demo_capability"]);
    renderTopBar(undefined, "/home");
    expect(screen.getByRole("button", { name: "apps" })).toBeTruthy();
  });

  it("lets a page set the path, the logo's target, its own buttons and the todo entry", () => {
    registerExtension({
      capability: "demo_capability",
      id: "demo",
      topBarActions: [() => <button type="button">apps</button>],
    });
    entitlement.snapshot = enterprise(["demo_capability"]);
    const onOpenTodo = vi.fn();
    renderTopBar({
      actions: <button type="button">settings</button>,
      homePath: "/apps",
      onOpenTodo,
      trail: [{ label: "App center", path: "/apps" }, { label: "Orders" }],
    });

    expect(screen.getByRole("button", { name: "settings" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "apps" })).toBeNull();
    expect(screen.getByText("Orders").className).toBe("is-current");

    fireEvent.click(screen.getByRole("button", { name: "bell" }));
    expect(onOpenTodo).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "App center" }));
    expect(screen.getByTestId("location").textContent).toBe("/apps");
  });

  it("has the assistant's button only where there is a panel to open", () => {
    entitlement.snapshot = enterprise([]);
    renderTopBar(undefined, "/apps", true);
    expect(screen.getByRole("button", { name: "globalAssistant.title" })).toBeTruthy();
    cleanup();
    renderTopBar();
    expect(screen.queryByRole("button", { name: "globalAssistant.title" })).toBeNull();
  });

  it("notes the page for the personal centre's back button", async () => {
    entitlement.snapshot = enterprise([]);
    renderTopBar(undefined, "/apps");
    await waitFor(() => expect(accountReturnPath()).toBe("/apps"));
  });
});
