/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { http } from "@/framework/request/http";

const root = "/safe/v1/admin/data-permission";

export type DataPermissionLevel = "none" | "schema" | "masked" | "full";
export type DimensionIdentity =
  | "user_id"
  | "department_id"
  | "department_code"
  | "organization_id"
  | "external_user_id"
  | "external_department_id";
export type PermissionScope =
  "current_user" | "direct_departments" | "department_descendants" | "member_organizations";
export type Namespace = {
  source: "local" | "sso";
  provider_id?: string;
  system_key?: string;
  organization?: string;
  organization_roots?: Record<string, string>;
  max_age_seconds?: number;
};
export type DataPermissionRelationPath = {
  strategy?: "auto" | "same_source";
  start_object_type_id: string;
  start_property: string;
  start_type: "string" | "integer";
  edges: Array<{ relation_type_id: string; direction: "forward" | "reverse" }>;
  version?: string;
};

export type ValidateDataPermissionRelationInput = {
  object_type_ref: string;
  property: string;
  type: "string" | "integer";
  path: DataPermissionRelationPath;
};

export type ObjectMapping = {
  object_type_ref: string;
  model_version: string;
  row_managed: boolean;
  column_managed: boolean;
  namespace: Namespace;
  mixed_source?: boolean;
  namespace_filters?: Array<{ property: string; type: "string" | "integer"; value: string }>;
  dimensions: Record<
    string,
    {
      execution_mode?: "direct" | "relation_path";
      relation_path?: DataPermissionRelationPath;
      property: string;
      identity: DimensionIdentity;
      type: "string" | "integer";
    }
  >;
  property_categories: Record<string, string>;
};
export type PermissionTemplate = {
  id: string;
  name: string;
  stopped?: boolean;
  rows?: {
    all_data?: boolean;
    groups?: Array<Array<{ dimension: string; scope: PermissionScope }>>;
  };
  columns?: {
    categories?: Record<string, DataPermissionLevel>;
    properties?: Record<string, DataPermissionLevel>;
  };
};
export type Selector = {
  type: "user" | "role" | "department" | "organization";
  id: string;
  descendants?: boolean;
};
export type TemplateBinding = {
  id: string;
  template_id: string;
  object_type_refs: string[];
  subject: Selector;
  namespace?: Pick<Namespace, "source" | "provider_id" | "system_key" | "organization">;
  limit?: Selector;
};
export type DataPermissionConfiguration = {
  objects: ObjectMapping[];
  templates: PermissionTemplate[];
  bindings: TemplateBinding[];
};
export type DataPermissionDraft = {
  draft_revision: number;
  published_revision: number;
  configuration: DataPermissionConfiguration;
};
export type PublishedDataPermissions = {
  published_revision: number;
  configuration: DataPermissionConfiguration;
};
export type PublishedPermissionModel = {
  object_type_ref: string;
  published: boolean;
  model_version?: string;
  properties: Record<
    string,
    { display_name?: string; type: "string" | "integer" | "boolean"; exact_filterable: boolean }
  >;
  all_properties?: Record<string, { type: string; maskable: boolean }>;
};
export type PermissionRelease = { object_type_ref: string; rows: boolean; columns: boolean };
export type PermissionPreview = {
  sources?: {
    namespace: Namespace;
    matches: Array<{
      template_id: string;
      template_name: string;
      binding_id: string;
      row_rule: boolean;
      column_rule: boolean;
      department_ids?: string[];
      organization_ids?: string[];
    }>;
  };
  draft_revision: number;
  rows: Array<{
    ObjectTypeRef: string;
    Plan: { Predicate: unknown };
    EffectiveRowFilterDigest: string;
  }>;
  columns: Array<{
    object_type_ref: string;
    properties: Array<{ name: string; level: DataPermissionLevel; source: string }>;
  }>;
};

export const getDataPermissionDraft = async (signal?: AbortSignal) =>
  (await http.get<DataPermissionDraft>(`${root}/draft`, { signal })).data;
export const getPublishedDataPermissions = async (signal?: AbortSignal) =>
  (await http.get<PublishedDataPermissions>(`${root}/published`, { signal })).data;
export const getDataPermissionModel = async (ref: string, signal?: AbortSignal) =>
  (
    await http.get<PublishedPermissionModel>(`${root}/model`, {
      params: { object_type_ref: ref },
      signal,
    })
  ).data;
export const saveDataPermissionDraft = async (
  revision: number,
  configuration: DataPermissionConfiguration,
) =>
  (
    await http.put<DataPermissionDraft>(`${root}/draft`, {
      expected_draft_revision: revision,
      configuration,
    })
  ).data;
export const publishDataPermission = async (
  draft: DataPermissionDraft,
  releases: PermissionRelease[],
) =>
  (
    await http.post<{ published_revision: number }>(`${root}/publish`, {
      expected_draft_revision: draft.draft_revision,
      expected_published_revision: draft.published_revision,
      releases,
    })
  ).data;
export const previewDataPermission = async (draftRevision: number, userId: string, ref: string) =>
  (
    await http.post<PermissionPreview>(`${root}/preview`, {
      draft_revision: draftRevision,
      user_id: userId,
      object_type_ref: ref,
    })
  ).data;

export const validateDataPermissionRelation = async (input: ValidateDataPermissionRelationInput) =>
  (await http.post<{ version: string }>(`${root}/relation-model`, input)).data;
