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

export async function getBusinessOrganizations(userId: string): Promise<BusinessOrganizations> {
  return (
    await http.get<BusinessOrganizations>(
      `/safe/v1/admin/users/${encodeURIComponent(userId)}/business-organizations`,
      { skipErrorToast: true },
    )
  ).data;
}
