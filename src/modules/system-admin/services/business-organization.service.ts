/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */
import { http } from "@/framework/request/http";

export type BusinessAccount = {
  external_user_id: string;
  account_name: string;
  account_use: string;
  is_default: boolean;
};
export type BusinessDepartment = {
  id: string;
  name: string;
  path: string;
  external_dept_id: string;
  parent_id: string;
  is_primary_dept: boolean;
  title: string;
};
export type BusinessRole = {
  role_code: string;
  role_name: string;
  scope_unified_node_id: string;
  scope_unified_path: string;
  scope_external_dept_id: string;
  include_descendants: boolean;
};
export type BusinessSystem = {
  system_key: string;
  system_name: string;
  accounts: BusinessAccount[];
  departments: BusinessDepartment[];
  roles?: BusinessRole[];
};
export type BusinessProvider = {
  provider_id: string;
  provider_name: string;
  enabled: boolean;
  sync_state: "never_synced" | "succeeded" | "failed";
  last_success_at: string | null;
  last_error_code: string;
  systems: BusinessSystem[];
};
export type BusinessOrganizations = { user_id: string; providers: BusinessProvider[] };

export async function getBusinessOrganizations(
  userId: string,
  options?: { providerId?: string; systemKey?: string; signal?: AbortSignal },
): Promise<BusinessOrganizations> {
  return (
    await http.get<BusinessOrganizations>(
      `/safe/v1/admin/users/${encodeURIComponent(userId)}/business-organizations`,
      {
        params: { provider_id: options?.providerId, system_key: options?.systemKey },
        signal: options?.signal,
        skipErrorToast: true,
      },
    )
  ).data;
}

export type DirectorySystem = { system_key: string; system_name: string };
export type DirectoryProvider = {
  provider_id: string;
  provider_name: string;
  organization: string;
  last_success_at?: string | null;
  last_error_code?: string;
  systems: DirectorySystem[];
};
export type DirectoryDepartment = {
  id: string;
  parent_id?: string;
  name: string;
  path: string;
  external_dept_id: string;
  system_key: string;
};
export type BusinessDirectory = {
  providers: DirectoryProvider[];
  departments: DirectoryDepartment[];
  total: number;
  positions?: string[];
};

export async function readBusinessDirectory(
  providerId?: string,
  systemKey?: string,
  options: {
    permission?: boolean;
    signal?: AbortSignal;
    includeOrganizationRoots?: boolean;
    includePositions?: boolean;
  } = {},
): Promise<BusinessDirectory> {
  const endpoint = options.permission
    ? "/safe/v1/admin/data-permission/directory"
    : "/safe/v1/admin/business-directory";
  const limit = 500;
  const params = {
    provider_id: providerId,
    system_key: systemKey,
    limit,
    include_organization_roots: options.includeOrganizationRoots,
    include_positions: options.includePositions,
  };
  const { data } = await http.get<BusinessDirectory>(endpoint, {
    params: { ...params, offset: 0 },
    signal: options.signal,
    skipErrorToast: true,
  });
  const departments = [...data.departments];
  while (departments.length < data.total) {
    const page = await http.get<BusinessDirectory>(endpoint, {
      params: { ...params, offset: departments.length },
      signal: options.signal,
      skipErrorToast: true,
    });
    if (
      !page.data.departments.length ||
      page.data.total !== data.total ||
      page.data.providers[0]?.last_success_at !== data.providers[0]?.last_success_at
    )
      throw new Error("Business directory changed while loading");
    departments.push(...page.data.departments);
  }
  if (new Set(departments.map((department) => department.id)).size !== departments.length) {
    throw new Error("Business directory changed while loading");
  }
  return { ...data, departments };
}
