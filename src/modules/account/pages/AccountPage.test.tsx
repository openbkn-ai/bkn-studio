/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AccountSectionEntry } from "@/framework/extension/registry";

const user = vi.hoisted(() => ({ isSuperAdmin: false }));
vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("@/framework/context/use-runtime-config", () => ({
  useRuntimeConfig: () => ({ currentUser: user }),
}));
vi.mock("@/modules/api-keys/scenes/ApiKeyListScene", () => ({ ApiKeyListScene: () => null }));

import { AccountExtensionPage } from "./AccountPage";

const preferences: AccountSectionEntry = {
  component: () => <p>landing choice</p>,
  descriptionKey: "demo.preferences.description",
  id: "preferences",
  labelKey: "demo.preferences",
  visible: (current) => current.isSuperAdmin,
};

function renderSection() {
  render(
    <MemoryRouter initialEntries={["/account/preferences"]}>
      <Routes>
        <Route
          element={<AccountExtensionPage section={preferences} />}
          path="/account/preferences"
        />
        <Route element={<p>profile</p>} path="/account/profile" />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  user.isSuperAdmin = false;
});

describe("AccountExtensionPage", () => {
  it("frames an extension's section like the built-in ones", () => {
    user.isSuperAdmin = true;
    renderSection();
    expect(screen.getByRole("heading", { name: "demo.preferences" })).toBeTruthy();
    expect(screen.getByText("demo.preferences.description")).toBeTruthy();
    expect(screen.getByText("landing choice")).toBeTruthy();
  });

  it("sends a user without the section to the profile", () => {
    renderSection();
    expect(screen.getByText("profile")).toBeTruthy();
    expect(screen.queryByText("landing choice")).toBeNull();
  });
});
