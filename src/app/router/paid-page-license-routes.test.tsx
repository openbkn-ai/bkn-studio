/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterAll, describe, expect, it, vi } from "vitest";

import i18n from "@/app/locales/i18n";
import type { Entitlement } from "@/framework/entitlement/types";
import { WORKSPACE_MOUNT_SECTIONS } from "@/modules/knowledge-network/constants/workspace-mount-sections";

import { dynamicModelLicenseRoutes } from "./paid-page-license-routes";

const community: Entitlement = {
  capabilities: [],
  edition: "community",
  extensions: [],
  features: [],
  licensed: false,
  limits: {},
  state: "unlicensed",
};

vi.mock("@/framework/entitlement/use-entitlement", () => ({
  useEntitlementContext: () => ({ loading: false, snapshot: community }),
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
