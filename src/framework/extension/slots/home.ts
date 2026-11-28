/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { PermissionCheckMode } from "@/framework/permission/has-permissions";

/** One step of the home page's build path. */
export type HomeBuildStep = {
  descriptionKey: string;
  impactKey: string;
  outcomeKey: string;
  optional?: boolean;
  path: string;
  permissionMode?: PermissionCheckMode;
  permissions?: string | string[];
  showDetails?: boolean;
  summaryKey?: string;
  titleKey: string;
};

/** Extension slots (home). Community's build path lists only the steps its own pages serve. */
export type HomeSlots = {
  /** Steps a build with the execution factory adds to the model stage, ahead of the action type step. */
  homeModelStageSteps: readonly HomeBuildStep[];
};

/** Extension slots (evaluation). */
export type EvalSlots = {
  /**
   * Where a build with the execution factory shows the function, API, MCP service or Skill an
   * evaluation case covers. boxId and capabilityId are already URL-encoded; boxId is "" when the
   * resource has no toolbox. undefined sends the viewer to the network's workspace section.
   */
  evalExecutionResourcePath: (target: {
    kind: "function" | "api" | "mcp" | "skill";
    boxId: string;
    capabilityId: string;
  }) => string | undefined;
};
