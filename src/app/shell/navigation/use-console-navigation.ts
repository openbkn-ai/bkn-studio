/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useMemo } from "react";

import {
  consoleNavigation,
  filterConsoleNavigation,
  filterNavByCapability,
  filterNavByHiddenKeys,
  filterNavByInstalledPages,
  filterNavByPermission,
} from "@/app/shell/console-navigation";
import type { ConsoleNavItem } from "@/app/shell/navigation/types";
import { useRuntimeConfig } from "@/framework/context/use-runtime-config";
import { useEntitlementContext } from "@/framework/entitlement/use-entitlement";
import { isMarketCatalogEnabled } from "@/app/shell/navigation/market-catalog";

/**
 * Apply five independent filters: pages this build carries, entries the deployment hides, local
 * feature flags, user permissions, and cluster capabilities. Capability availability is calculated by the server; the client does not infer
 * it from edition ordering.
 */
export function useConsoleNavigation(): ConsoleNavItem[] {
  const { snapshot } = useEntitlementContext();
  const runtimeConfig = useRuntimeConfig();

  return useMemo(
    () =>
      filterNavByCapability(
        filterNavByPermission(
          filterConsoleNavigation(
            filterNavByHiddenKeys(
              filterNavByInstalledPages(consoleNavigation),
              runtimeConfig.hiddenNavigation,
            ),
            {
              // The market catalog is not enabled yet and overlaps with Execution Unit Management.
              hideMarketCatalog: !isMarketCatalogEnabled(),
            },
          ),
          runtimeConfig.currentUser.permissions,
          runtimeConfig.currentUser.isSuperAdmin,
        ),
        snapshot,
      ),
    [
      runtimeConfig.currentUser.isSuperAdmin,
      runtimeConfig.currentUser.permissions,
      runtimeConfig.hiddenNavigation,
      snapshot,
    ],
  );
}
