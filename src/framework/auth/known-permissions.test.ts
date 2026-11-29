/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { afterEach, expect, it } from "vitest";

import { knownStudioPermissions } from "@/framework/auth/known-permissions";
import { deriveStudioPermissions } from "@/framework/auth/permission-map";
import { registerExtension, resetExtensionsForTesting } from "@/framework/extension/registry";
import { defaultDevPermissions } from "@/framework/runtime/module-manifests";

afterEach(() => {
  resetExtensionsForTesting();
});

it("declares the modules' points alone while no extension is installed", () => {
  expect(knownStudioPermissions()).toEqual([...defaultDevPermissions]);
});

it("adds the points an installed extension declares, so grants derive into them", () => {
  const point = "thing:toolbox:view";
  expect(deriveStudioPermissions(knownStudioPermissions(), new Set(["*:*"]), true)).not.toContain(
    point,
  );
  registerExtension({
    id: "ext",
    capability: "ext",
    permissions: [point],
    permissionRule: (permission, granted) =>
      permission === point ? granted("toolbox", "view") : undefined,
  });
  expect(knownStudioPermissions()).toContain(point);
  expect(deriveStudioPermissions(knownStudioPermissions(), new Set(["*:*"]), true)).toContain(
    point,
  );
});
