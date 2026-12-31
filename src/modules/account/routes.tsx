/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { lazy, Suspense, type ReactNode } from "react";
import { Navigate, type RouteObject } from "react-router-dom";

import { RouteLoading } from "@/app/router/RouteLoading";
import type { AppRouteContribution } from "@/app/router/types";
import type { AccountSectionEntry } from "@/framework/extension/registry";

const AccountPage = lazy(async () => {
  const module = await import("@/modules/account/pages/AccountPage");
  return { default: module.AccountPage };
});

const AccountExtensionPage = lazy(async () => {
  const module = await import("@/modules/account/pages/AccountPage");
  return { default: module.AccountExtensionPage };
});

function withRouteLoading(element: ReactNode) {
  return <Suspense fallback={<RouteLoading />}>{element}</Suspense>;
}

export const accountRoutes: RouteObject[] = [
  {
    path: "account/permission-requests",
    handle: {
      assistant: { pageId: "account.permission-requests", query: ["tab"] },
      console: {
        descriptionKey: "account.description",
        menuKey: "account",
        titleKey: "account.title",
      },
    },
    element: withRouteLoading(<AccountPage section="permission-requests" />),
  },
  {
    path: "account",
    element: <Navigate replace to="/account/profile" />,
  },
  {
    path: "account/profile",
    handle: {
      assistant: { pageId: "account.profile" },
      console: {
        descriptionKey: "account.description",
        menuKey: "account",
        titleKey: "account.title",
      },
    },
    element: withRouteLoading(<AccountPage section="profile" />),
  },
  {
    path: "account/security",
    handle: {
      assistant: { pageId: "account.security" },
      console: {
        descriptionKey: "account.description",
        menuKey: "account",
        titleKey: "account.title",
      },
    },
    element: withRouteLoading(<AccountPage section="security" />),
  },
  {
    path: "account/notifications",
    handle: {
      assistant: { pageId: "account.notifications" },
      console: {
        descriptionKey: "account.description",
        menuKey: "account",
        titleKey: "account.title",
      },
    },
    element: withRouteLoading(<AccountPage section="notifications" />),
  },
  {
    path: "account/api-keys",
    handle: {
      assistant: { pageId: "account.api-keys" },
      console: {
        descriptionKey: "account.description",
        menuKey: "account",
        titleKey: "account.title",
      },
    },
    element: withRouteLoading(<AccountPage section="api-keys" />),
  },
];

/** The route of a personal-centre section an extension registered, beside the built-in ones. */
export function accountExtensionSectionRoute(section: AccountSectionEntry): RouteObject {
  return {
    path: `account/${section.id}`,
    handle: {
      assistant: { pageId: `account.${section.id}` },
      console: {
        descriptionKey: "account.description",
        menuKey: "account",
        titleKey: "account.title",
      },
    },
    element: withRouteLoading(<AccountExtensionPage section={section} />),
  };
}

export const accountRouteContribution: AppRouteContribution = {
  moduleId: "account",
  routes: accountRoutes,
};
