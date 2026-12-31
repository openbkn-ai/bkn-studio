/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { RouteObject } from "react-router-dom";

import type { AppRouteContribution } from "@/app/router/types";
import { accountRouteContribution } from "@/modules/account/routes";
import { assistantRouteContribution } from "@/modules/assistant/routes";
import { apiKeysRouteContribution } from "@/modules/api-keys/routes";
import { bknTraceRouteContribution } from "@/modules/bkn-trace/routes";
import { dataCatalogRouteContribution } from "@/modules/data-catalog/routes";
import { dataConnectRouteContribution } from "@/modules/data-connect/routes";
import { homeRouteContribution } from "@/modules/home/routes";
import { knowledgeNetworkRouteContribution } from "@/modules/knowledge-network/routes";
import { modelResourcesRouteContribution } from "@/modules/model-resources/routes";
import { subscriptionRouteContribution } from "@/modules/subscription/routes";
import { systemAdminRouteContribution } from "@/modules/system-admin/routes";

const routeContributions: AppRouteContribution[] = [
  homeRouteContribution,
  knowledgeNetworkRouteContribution,
  dataCatalogRouteContribution,
  dataConnectRouteContribution,
  modelResourcesRouteContribution,
  bknTraceRouteContribution,
  systemAdminRouteContribution,
  subscriptionRouteContribution,
  apiKeysRouteContribution,
  accountRouteContribution,
  assistantRouteContribution,
];

export const defaultModuleRoutePath =
  routeContributions.find((contribution) => contribution.defaultEntryPath)?.defaultEntryPath ??
  "/home";

export const moduleRoutes: RouteObject[] = routeContributions.flatMap(
  (contribution) => contribution.routes,
);

export const standaloneModuleRoutes: RouteObject[] = routeContributions.flatMap(
  (contribution) => contribution.standaloneRoutes ?? [],
);
