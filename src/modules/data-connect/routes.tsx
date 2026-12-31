/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { lazy, Suspense, type ReactNode } from "react";
import type { RouteObject } from "react-router-dom";

import type { AppRouteContribution } from "@/app/router/types";
import { RequirePermission } from "@/framework/permission/RequirePermission";
import { RouteLoading } from "@/app/router/RouteLoading";

const DataConnectListPage = lazy(async () => {
  const module = await import("@/modules/data-connect/pages/DataConnectListPage");
  return { default: module.DataConnectListPage };
});

const DataConnectFormPage = lazy(async () => {
  const module = await import("@/modules/data-connect/pages/DataConnectFormPage");
  return { default: module.DataConnectFormPage };
});

const DataConnectDiscoverPage = lazy(async () => {
  const module = await import("@/modules/data-connect/pages/DataConnectDiscoverPage");
  return { default: module.DataConnectDiscoverPage };
});

function withRouteLoading(permissions: string | string[], element: ReactNode) {
  return (
    <RequirePermission mode="any" permissions={permissions}>
      {withPageLoading(element)}
    </RequirePermission>
  );
}

function withPageLoading(element: ReactNode) {
  return <Suspense fallback={<RouteLoading />}>{element}</Suspense>;
}

export const dataConnectRoutes: RouteObject[] = [
  {
    path: "data-connect",
    handle: {
      assistant: { pageId: "data-connect" },
      console: {
        descriptionKey: "dataConnect.description",
        menuKey: "data-connection",
        titleKey: "dataConnect.title",
      },
    },
    element: withPageLoading(<DataConnectListPage />),
  },
  {
    path: "data-connect/new",
    handle: {
      assistant: { pageId: "data-connect.new" },
      console: {
        descriptionKey: "dataConnect.createDescription",
        menuKey: "data-connection",
        titleKey: "dataConnect.createTitle",
      },
    },
    element: withRouteLoading("catalog:create", <DataConnectFormPage mode="create" />),
  },
  {
    path: "data-connect/:recordId/edit",
    handle: {
      assistant: { pageId: "data-connect.edit", params: ["catalog_id"] },
      console: {
        descriptionKey: "dataConnect.editDescription",
        menuKey: "data-connection",
        titleKey: "dataConnect.editTitle",
      },
    },
    element: withRouteLoading("catalog:modify", <DataConnectFormPage mode="edit" />),
  },
  {
    path: "data-connect/:catalogId/discover",
    handle: {
      assistant: { pageId: "data-connect.discover", params: ["catalog_id"] },
      console: {
        descriptionKey: "dataConnect.discoverDescription",
        menuKey: "data-connection",
        titleKey: "dataConnect.discoverTitle",
      },
    },
    // Authorization is catalog-scoped and therefore happens after the route parameter is loaded.
    // The scene renders an explicit forbidden state for a missing effective task_manage operation.
    element: withPageLoading(<DataConnectDiscoverPage />),
  },
];

export const dataConnectRouteContribution: AppRouteContribution = {
  moduleId: "data-connect",
  routes: dataConnectRoutes,
};
