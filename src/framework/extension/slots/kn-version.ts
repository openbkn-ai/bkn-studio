/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { ComponentType } from "react";

import type { KnDiffDefinition } from "@/modules/knowledge-network/types/kn-version";

/**
 * Extension slots (knowledge network versions). Community has no consumers that reference single
 * definitions, so it leaves the slot empty and the dialogs show no impact section.
 */
export type KnVersionSlots = {
  /**
   * Lists what uses the definitions a publish or a switch changes, as a hint only: it never
   * blocks the action. `changes` holds the updated and deleted definitions, running version to
   * target.
   */
  KnVersionImpact?: ComponentType<{ networkId: string; changes: readonly KnDiffDefinition[] }>;
};
