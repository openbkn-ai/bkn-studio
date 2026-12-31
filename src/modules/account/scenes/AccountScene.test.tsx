/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const panel = vi.hoisted(() => ({
  props: [] as { requestId?: string; onDetailClose?: () => void }[],
}));

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock("@/modules/account/components/PermissionRequestsPanel", () => ({
  PermissionRequestsPanel: (props: { requestId?: string; onDetailClose?: () => void }) => {
    panel.props.push(props);
    return <div data-testid="panel">{props.requestId ?? "none"}</div>;
  },
}));
vi.mock("@/modules/account/services/profile.service", () => ({
  getMyProfile: () => new Promise(() => undefined),
}));
vi.mock("@/modules/api-keys/scenes/ApiKeyListScene", () => ({ ApiKeyListScene: () => null }));
vi.mock("@/modules/notification", () => ({ NotificationSettings: () => <p>settings</p> }));
vi.mock("@/framework/runtime/config", () => ({
  getRuntimeConfig: () => ({ currentUser: { isSuperAdmin: false } }),
}));

import { AccountScene } from "./AccountScene";

function Where() {
  const location = useLocation();
  return <output data-testid="location">{location.search}</output>;
}

function renderAt(search: string) {
  return render(
    <MemoryRouter initialEntries={[`/account/permission-requests${search}`]}>
      <Routes>
        <Route
          element={
            <>
              <AccountScene section="permission-requests" />
              <Where />
            </>
          }
          path="*"
        />
      </Routes>
    </MemoryRouter>,
  );
}

describe("AccountScene permission request links", () => {
  beforeEach(() => {
    panel.props = [];
  });

  it("opens the request a notification links to", () => {
    renderAt("?tab=todo&order_type=permission&request_id=r-1");
    expect(screen.getByTestId("panel").textContent).toBe("r-1");
  });

  it("forgets the linked request when its detail closes", () => {
    renderAt("?tab=mine&order_type=permission&request_id=r-1");
    act(() => panel.props.at(-1)!.onDetailClose!());
    expect(screen.getByTestId("location").textContent).toBe("?tab=mine");
    expect(screen.getByTestId("panel").textContent).toBe("none");
  });

  it("ignores a request id for another order type", () => {
    renderAt("?tab=todo&order_type=action&request_id=r-1");
    expect(screen.getByTestId("panel").textContent).toBe("none");
  });
});

describe("AccountScene notifications", () => {
  it("shows the notification settings without waiting for the profile", () => {
    render(
      <MemoryRouter>
        <AccountScene section="notifications" />
      </MemoryRouter>,
    );
    expect(
      screen.getByRole("heading", { name: "account.sections.notifications.title" }),
    ).toBeTruthy();
    expect(screen.getByText("settings")).toBeTruthy();
  });
});
