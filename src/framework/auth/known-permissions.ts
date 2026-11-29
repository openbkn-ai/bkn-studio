/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { extensionPermissions } from "@/framework/extension/registry";
import { defaultDevPermissions } from "@/framework/runtime/module-manifests";

/**
 * Every permission point this build declares: the modules' own, and the installed extensions'.
 * Read it when the user is built, not at module load, which may run before extensions register.
 */
export function knownStudioPermissions(): string[] {
  return [...defaultDevPermissions, ...extensionPermissions()];
}
