/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useEffect, useState } from "react";
import { getUser } from "@/modules/system-admin/services/admin.service";
import {
  getBusinessOrganizations,
  readBusinessDirectory,
} from "@/modules/system-admin/services/business-organization.service";
import type { Namespace } from "@/modules/system-admin/services/data-permission.service";
import { getCachedDepartments } from "@/modules/system-admin/utils/audit-lookup-cache";

type DepartmentIdentity =
  "department_id" | "external_department_id" | "department_code" | "organization_id";
type Department = {
  id: string;
  name: string;
  code?: string;
  externalId?: string;
  parentId?: string | null;
};
type DirectoryResult =
  { departments: Department[]; nodes?: Map<string, Department> } | "unavailable";

// Match the closest configured ancestor, including the direct department itself.
function resolveOrganization(
  department: Department,
  nodes: Map<string, Department>,
  roots: Record<string, string>,
) {
  const visited = new Set<string>();
  let node = nodes.get(department.id);
  while (node && !visited.has(node.id)) {
    visited.add(node.id);
    if (Object.hasOwn(roots, node.id)) {
      return { organizationName: node.name, value: roots[node.id] };
    }
    node = node.parentId ? nodes.get(node.parentId) : undefined;
  }
  return { organizationName: undefined, value: undefined };
}

export function useDepartmentMatchValues(
  userId: string | undefined,
  namespace: Namespace | undefined,
  identity: DepartmentIdentity | undefined,
  includeOrganizations = false,
) {
  const { source, provider_id: providerId, system_key: systemKey, organization } = namespace ?? {};
  const needHierarchy = includeOrganizations || identity === "organization_id";
  const key = JSON.stringify([userId, source, providerId, systemKey, organization, needHierarchy]);
  const [loaded, setLoaded] = useState<{
    key: string;
    result: DirectoryResult;
  }>();
  useEffect(() => {
    if (!userId || !source) return;
    const controller = new AbortController();
    const load = async (): Promise<DirectoryResult> => {
      if (source === "local") {
        const user = await getUser(userId, { skipErrorToast: true });
        if (!user.enabled) return "unavailable";
        if (!user.departmentIds?.length) return { departments: [] };
        const directory = await getCachedDepartments({ skipErrorToast: true });
        const byId = new Map(directory.map((department) => [department.id, department]));
        const departments = user.departmentIds.map((id) => byId.get(id));
        if (departments.some((item) => !item)) return "unavailable";
        return { departments: departments.flatMap((item) => (item ? [item] : [])), nodes: byId };
      }
      if (!providerId || !systemKey) return "unavailable";
      const directory = await getBusinessOrganizations(userId, {
        providerId,
        systemKey,
        signal: controller.signal,
      });
      const providers = directory.providers.filter(
        (provider) => provider.provider_id === providerId,
      );
      const active = providers.filter(
        (provider) => provider.enabled && provider.sync_state === "succeeded",
      );
      if (providers.length && !active.length) return "unavailable";
      const byId = new Map<string, Department>();
      for (const provider of active) {
        for (const system of provider.systems) {
          if (system.system_key !== systemKey) continue;
          for (const department of system.departments) {
            byId.set(department.id, {
              id: department.id,
              name: department.name,
              externalId: department.external_dept_id,
            });
          }
        }
      }
      const departments = [...byId.values()];
      if (!needHierarchy || !departments.length) return { departments };
      // A missing directory permission must not hide known direct departments.
      const hierarchy = await readBusinessDirectory(providerId, systemKey, {
        permission: true,
        includeOrganizationRoots: true,
        signal: controller.signal,
      }).catch(() => undefined);
      if (!hierarchy) return { departments };
      if (
        !hierarchy.providers.some(
          (item) => item.provider_id === providerId && item.organization === organization,
        )
      )
        return { departments };
      const nodes = new Map(
        hierarchy.departments.map((node) => [
          node.id,
          {
            id: node.id,
            name: node.name,
            parentId: node.parent_id,
          },
        ]),
      );
      if (departments.some((department) => !nodes.has(department.id))) return { departments };
      return { departments, nodes };
    };
    void load()
      .then((value) => {
        if (!controller.signal.aborted) setLoaded({ key, result: value });
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoaded({ key, result: "unavailable" });
      });
    return () => controller.abort();
  }, [key, providerId, source, systemKey, userId, needHierarchy, organization]);

  if (!identity || !loaded || loaded.key !== key) return undefined;
  if (loaded.result === "unavailable") return loaded.result;
  const { departments, nodes } = loaded.result;
  return departments.map((department) => {
    const matched =
      needHierarchy && nodes
        ? resolveOrganization(department, nodes, namespace?.organization_roots ?? {})
        : undefined;
    return {
      id: department.id,
      name: department.name,
      organizationName: matched?.organizationName,
      organizationId: matched?.value,
      value:
        identity === "organization_id"
          ? matched?.value
          : identity === "external_department_id"
            ? department.externalId
            : identity === "department_code"
              ? department.code
              : department.id,
    };
  });
}
