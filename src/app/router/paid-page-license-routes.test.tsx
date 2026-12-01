/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import i18n from "@/app/locales/i18n";
import { CAPABILITIES } from "@/framework/entitlement/capabilities";
import type { Entitlement } from "@/framework/entitlement/types";
import { registerExtension, resetExtensionsForTesting } from "@/framework/extension/registry";
import { WORKSPACE_MOUNT_SECTIONS } from "@/modules/knowledge-network/constants/workspace-mount-sections";

import { dynamicModelLicenseRoutes, workshopLicenseRoutes } from "./paid-page-license-routes";

const community: Entitlement = {
  capabilities: [],
  edition: "community",
  extensions: [],
  features: [],
  licensed: false,
  limits: {},
  state: "unlicensed",
};

let current: Entitlement = community;

vi.mock("@/framework/entitlement/use-entitlement", () => ({
  useEntitlementContext: () => ({ loading: false, snapshot: current }),
}));

const SECTIONS = Object.keys(WORKSPACE_MOUNT_SECTIONS) as (keyof typeof WORKSPACE_MOUNT_SECTIONS)[];

async function renderSection(section: string) {
  const router = createMemoryRouter(dynamicModelLicenseRoutes(), {
    initialEntries: [`/knowledge-network/workspace/kn-1/${section}`],
  });
  const view = render(<RouterProvider router={router} />);
  await screen.findByText(
    i18n.t(
      WORKSPACE_MOUNT_SECTIONS[section as keyof typeof WORKSPACE_MOUNT_SECTIONS].descriptionKey,
    ),
  );
  return view;
}

describe("mount section upgrade pages without the Professional studio", () => {
  const initial = i18n.language;
  afterAll(async () => {
    await i18n.changeLanguage(initial);
  });

  it.each(["zh-CN", "en-US"])(
    "name each mount section in %s, not by its locale key",
    async (locale) => {
      await i18n.changeLanguage(locale);
      for (const section of SECTIONS) {
        const copy = WORKSPACE_MOUNT_SECTIONS[section];
        expect(i18n.exists(copy.descriptionKey), copy.descriptionKey).toBe(true);
        expect(i18n.exists(copy.titleKey), copy.titleKey).toBe(true);
        const { container, unmount } = await renderSection(section);
        expect(container.textContent).not.toMatch(/knowledgeNetwork\./);
        unmount();
      }
    },
  );
});

describe("Workshop without the enterprise studio", () => {
  const initial = i18n.language;
  afterEach(() => {
    current = community;
    resetExtensionsForTesting();
  });
  afterAll(async () => {
    await i18n.changeLanguage(initial);
  });

  function open(path: string) {
    const router = createMemoryRouter([{ path: "/", children: workshopLicenseRoutes() }], {
      initialEntries: [path],
    });
    return render(<RouterProvider router={router} />);
  }

  it("answers every Workshop path with the Enterprise upgrade page in the community edition", async () => {
    await i18n.changeLanguage("zh-CN");
    const enterprise = i18n.t("common.entitlement.editions.enterprise");
    for (const path of ["/workshop", "/workshop/apps/a1/preview"]) {
      const { unmount } = open(path);
      expect(
        await screen.findByText(i18n.t("subscription.capabilities.workshop.name")),
      ).toBeTruthy();
      expect(
        screen.getByText(i18n.t("common.entitlement.unlockTitle", { edition: enterprise })),
      ).toBeTruthy();
      unmount();
    }
  });

  it("says the images are missing when an Enterprise licence is there but this build lacks Workshop", async () => {
    await i18n.changeLanguage("zh-CN");
    current = {
      ...community,
      capabilities: [CAPABILITIES.WORKSHOP],
      edition: "enterprise",
      extensions: [CAPABILITIES.WORKSHOP],
      licensed: true,
      state: "valid",
    };
    open("/workshop");
    const edition = i18n.t("common.entitlement.editions.enterprise");
    expect(
      await screen.findByText(i18n.t("common.entitlement.imageMissingTitle", { edition })),
    ).toBeTruthy();
  });

  it("leaves the paths to the enterprise pages once they are installed", () => {
    registerExtension({
      id: "workshop",
      capability: CAPABILITIES.WORKSHOP,
      routes: [{ path: "workshop", element: <p>workshop</p> }],
    });
    expect(workshopLicenseRoutes()).toEqual([]);
  });
});
