/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Navigate } from "react-router-dom";

import { defaultModuleRoutePath } from "@/app/router/module-routes";
import { RouteLoading } from "@/app/router/RouteLoading";
import { useRuntimeConfig } from "@/framework/context/use-runtime-config";
import { useEntitlementContext } from "@/framework/entitlement/use-entitlement";
import {
  extensionCapabilityReady,
  extensionLandings,
  LANDING_STATE,
} from "@/framework/extension/registry";

/**
 * The app root. An installed extension may choose where it lands (landingPath), once the
 * licence is known to cover it; otherwise, and in the community build at once, it goes to the
 * default module page. It sits outside the shell, so a landing on an extension's own full page
 * does not show the shell first.
 */
export function DefaultLanding() {
  const { loading, snapshot } = useEntitlementContext();
  const { currentUser } = useRuntimeConfig();
  const landings = extensionLandings();

  if (landings.length > 0 && loading && !snapshot) {
    return <RouteLoading />;
  }

  for (const { capability, landingPath } of landings) {
    if (!extensionCapabilityReady(capability, snapshot)) {
      continue;
    }
    const path = landingPath(currentUser);
    if (path) {
      return <Navigate replace state={LANDING_STATE} to={path} />;
    }
  }

  return <Navigate replace to={defaultModuleRoutePath} />;
}
