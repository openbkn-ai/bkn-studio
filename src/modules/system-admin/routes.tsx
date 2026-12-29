/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { lazy, Suspense, type ReactNode } from "react";
import type { RouteObject } from "react-router-dom";

import type { AppRouteContribution } from "@/app/router/types";
import { RouteLoading } from "@/app/router/RouteLoading";
import { RequirePermission } from "@/framework/permission/RequirePermission";
import { authzPoints, systemAdminPermissions } from "@/modules/system-admin/permissions";
import { ObjectAuthorizationCreatePage } from "@/modules/system-admin/pages/ObjectAuthorizationCreatePage";

const SSOManagementPage = lazy(async () => {
  const module = await import("@/modules/system-admin/pages/SSOManagementPage");
  return { default: module.SSOManagementPage };
});

const UserManagementPage = lazy(async () => {
  const module = await import("@/modules/system-admin/pages/UserManagementPage");
  return { default: module.UserManagementPage };
});

const RoleManagementPage = lazy(async () => {
  const module = await import("@/modules/system-admin/pages/RoleManagementPage");
  return { default: module.RoleManagementPage };
});

const AuditLogPage = lazy(async () => {
  const module = await import("@/modules/system-admin/pages/AuditLogPage");
  return { default: module.AuditLogPage };
});

const ObjectAuthorizationPage = lazy(async () => {
  const module = await import("@/modules/system-admin/pages/ObjectAuthorizationPage");
  return { default: module.ObjectAuthorizationPage };
});

const LicenseManagementPage = lazy(async () => {
  const module = await import("@/modules/system-admin/pages/LicenseManagementPage");
  return { default: module.LicenseManagementPage };
});

const AgentConfigPage = lazy(async () => {
  const module = await import("@/modules/system-admin/pages/AgentConfigPage");
  return { default: module.AgentConfigPage };
});
const AgentConfigDetailPage = lazy(async () => {
  const module = await import("@/modules/system-admin/pages/AgentConfigPage");
  return { default: module.AgentConfigDetailPage };
});

const OAuthAccessOriginsPage = lazy(async () => {
  const module = await import("@/modules/system-admin/pages/OAuthAccessOriginsPage");
  return { default: module.OAuthAccessOriginsPage };
});

function withRouteLoading(element: ReactNode) {
  return <Suspense fallback={<RouteLoading />}>{element}</Suspense>;
}

// Route-level guards redirect before guarded pages mount, so they do not trigger data-fetching side effects.
function guarded(permissions: readonly string[], element: ReactNode) {
  return (
    <RequirePermission permissions={[...permissions]}>
      {withRouteLoading(element)}
    </RequirePermission>
  );
}

export const systemAdminRoutes: RouteObject[] = [
  {
    path: "system/sso",
    handle: {
      assistant: { pageId: "system.sso" },
      console: {
        descriptionKey: "systemAdmin.sso.description",
        menuKey: "sso-management",
        titleKey: "systemAdmin.sso.title",
      },
    },
    element: guarded(systemAdminPermissions.accessOrigins, <SSOManagementPage />),
  },
  {
    path: "system/users",
    handle: {
      assistant: { pageId: "system.users" },
      console: {
        descriptionKey: "systemAdmin.users.description",
        menuKey: "user-management",
        titleKey: "systemAdmin.users.title",
      },
    },
    element: guarded(systemAdminPermissions.users, <UserManagementPage />),
  },
  {
    path: "system/roles",
    handle: {
      assistant: { pageId: "system.roles" },
      console: {
        descriptionKey: "systemAdmin.roles.description",
        menuKey: "role-management",
        titleKey: "systemAdmin.roles.title",
      },
    },
    element: guarded(systemAdminPermissions.roles, <RoleManagementPage />),
  },
  {
    path: "system/authorizations",
    handle: {
      assistant: { pageId: "system.authorizations" },
      console: {
        descriptionKey: "systemAdmin.objectGrants.description",
        menuKey: "authorization-management",
        titleKey: "systemAdmin.objectGrants.title",
      },
    },
    element: guarded(systemAdminPermissions.authorizations, <ObjectAuthorizationPage />),
  },
  {
    path: "system/authorizations/new",
    handle: {
      assistant: { pageId: "system.authorization-new" },
      console: {
        menuKey: "authorization-management",
        titleKey: "systemAdmin.objectGrants.createPageTitle",
      },
    },
    // The create-grant page can only issue object grants. List pages allow read-only reviewers with
    // admin-authz:view, but this route requires grant permission because submitting is its only workflow.
    element: guarded([authzPoints.grant], <ObjectAuthorizationCreatePage />),
  },
  {
    path: "system/license",
    handle: {
      assistant: { pageId: "system.license" },
      console: {
        descriptionKey: "systemAdmin.license.description",
        menuKey: "license-management",
        titleKey: "systemAdmin.license.title",
      },
    },
    element: guarded(systemAdminPermissions.license, <LicenseManagementPage />),
  },
  {
    path: "system/access-addresses",
    handle: {
      assistant: { pageId: "system.access-addresses" },
      console: {
        descriptionKey: "systemAdmin.accessOrigins.pageDescription",
        menuKey: "access-address-management",
        titleKey: "systemAdmin.accessOrigins.pageTitle",
      },
    },
    element: guarded(systemAdminPermissions.accessOrigins, <OAuthAccessOriginsPage />),
  },
  {
    path: "system/agent-config",
    handle: {
      assistant: { pageId: "system.agent-config" },
      console: {
        descriptionKey: "systemAdmin.agentConfig.description",
        menuKey: "agent-config",
        titleKey: "systemAdmin.agentConfig.title",
      },
    },
    element: guarded(systemAdminPermissions.agentConfig, <AgentConfigPage />),
  },
  {
    path: "system/agent-config/:agentId",
    handle: {
      assistant: { pageId: "system.agent-config-detail", params: ["agent_id"] },
      console: {
        menuKey: "agent-config",
        titleKey: "systemAdmin.agentConfig.detailTitle",
      },
    },
    element: guarded(systemAdminPermissions.agentConfig, <AgentConfigDetailPage />),
  },
  {
    path: "system/audit",
    handle: {
      assistant: { pageId: "system.audit" },
      console: {
        descriptionKey: "systemAdmin.audit.description",
        menuKey: "log-management",
        titleKey: "systemAdmin.audit.title",
      },
    },
    element: guarded(systemAdminPermissions.audit, <AuditLogPage />),
  },
];

export const systemAdminRouteContribution: AppRouteContribution = {
  moduleId: "system-admin",
  routes: systemAdminRoutes,
};
