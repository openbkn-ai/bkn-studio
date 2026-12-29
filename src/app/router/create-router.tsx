/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { lazy, Suspense } from "react";
import { createBrowserRouter } from "react-router-dom";

import { DefaultLanding } from "@/app/router/DefaultLanding";
import { AssistantRoot } from "@/app/router/AssistantRoot";
import { moduleRoutes, standaloneModuleRoutes } from "@/app/router/module-routes";
import { DEFAULT_APP_ENTRY_PATH } from "@/app/router/app-paths";
import { NotFoundPage } from "@/app/router/NotFoundPage";
import { RouteErrorPage } from "@/app/router/RouteErrorPage";
import { RouteLoading } from "@/app/router/RouteLoading";
import { bknProjectLicenseRoutes } from "@/app/router/bkn-project-license-routes";
import {
  dynamicModelLicenseRoutes,
  executionFactoryLicenseRoutes,
  workshopLicenseRoutes,
} from "@/app/router/paid-page-license-routes";
import { knowledgeBaseLicenseRoutes } from "@/modules/data-catalog/routes";
import {
  extensionAccountSectionRoutes,
  extensionRoutes,
  extensionStandaloneRoutes,
  extensionWorkspacePageRoutes,
} from "@/framework/extension/registry";
import { accountExtensionSectionRoute } from "@/modules/account/routes";
import { workspaceExtensionPageRoute } from "@/modules/knowledge-network/routes";

const AppShell = lazy(async () => {
  const module = await import("@/app/router/shell");
  return { default: module.AppShell };
});

export function createAppRouter(basename?: string) {
  return createBrowserRouter(
    [
      {
        element: <AssistantRoot />,
        children: [
          ...[
            // The app root, outside the shell: a top-level index route outranks the shell's path.
            { index: true, element: <DefaultLanding /> },
            ...standaloneModuleRoutes,
            ...extensionStandaloneRoutes(),
            ...dynamicModelLicenseRoutes(),
            ...extensionWorkspacePageRoutes(workspaceExtensionPageRoute),
          ].map((route) => ({
            ...route,
            errorElement: <RouteErrorPage />,
          })),
          {
            path: DEFAULT_APP_ENTRY_PATH,
            errorElement: <RouteErrorPage />,
            element: (
              <Suspense fallback={<RouteLoading />}>
                <AppShell />
              </Suspense>
            ),
            children: [
              ...moduleRoutes,
              ...extensionAccountSectionRoutes(accountExtensionSectionRoute),
              ...knowledgeBaseLicenseRoutes(),
              ...bknProjectLicenseRoutes(),
              ...executionFactoryLicenseRoutes(),
              ...workshopLicenseRoutes(),
              ...extensionRoutes(),
              {
                path: "*",
                element: <NotFoundPage />,
              },
            ],
          },
        ],
      },
    ],
    { basename },
  );
}
