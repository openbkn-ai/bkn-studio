/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { http } from "@/framework/request/http";
import i18n from "@/app/locales/i18n";
import {
  extractRequestErrorDetails,
  isRequestConflict,
  registerErrorCodeMessage,
} from "@/framework/request/error-message";

for (const code of [
  "INVALID_CONFIGURATION",
  "UNKNOWN_PROVIDER",
  "UNKNOWN_ORGANIZATION",
  "UNKNOWN_SYSTEM",
  "UNKNOWN_DEPARTMENT",
  "UNKNOWN_POSITION",
  "UNKNOWN_SUBJECT",
  "UNKNOWN_ORGANIZATION_SCOPE",
  "ORGANIZATION_ROOT_UNAVAILABLE",
  "MASK_UNAVAILABLE",
  "NAMESPACE_MISMATCH",
  "INCOMPLETE_NAMESPACE",
  "IDENTITY_UNAVAILABLE",
  "BASE_SCOPE_CONFLICT",
  "BASE_TEMPLATE_PENDING",
]) {
  registerErrorCodeMessage(`DATA_PERMISSION_${code}`, () =>
    i18n.t(`knowledgeNetwork.dataPermissionErrors.${code}`),
  );
}

export function dataPermissionValidationMessage(error: unknown) {
  if (isRequestConflict(error)) return i18n.t("knowledgeNetwork.dataPermissionRevisionConflict");
  const { description, metadata } = extractRequestErrorDetails(error);
  const context = [
    metadata?.template_name,
    metadata?.property,
    metadata?.department_id,
    metadata?.position,
    metadata?.system_key,
  ].filter((value): value is string => typeof value === "string" && Boolean(value));
  return [description, ...context].join(" · ");
}

const root = "/safe/v1/admin/data-permission";

export const basePermissionOperations = ["view_detail", "query_data", "modify", "delete"] as const;
export type BasePermissionOperation = (typeof basePermissionOperations)[number];
export type BasePermissionEffect = "allow" | "deny";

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
  /** Derived from active bindings by the server. */
  readonly row_managed?: boolean;
  readonly column_managed?: boolean;
  namespace: Namespace;
  row_sources?: Namespace[];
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
};
export type PermissionTemplate = {
  id: string;
  name: string;
  local_only?: boolean;
  stopped?: boolean;
  base_operations?: BasePermissionOperation[];
  base_effect?: BasePermissionEffect;
  rows?: {
    namespace?: Pick<Namespace, "source" | "provider_id" | "system_key" | "organization">;
    all_data?: boolean;
    groups?: Array<Array<{ dimension: string; scope: PermissionScope }>>;
  };
  columns?: {
    properties: Record<string, DataPermissionLevel>;
  };
};
export type Selector = {
  type: "user" | "role" | "department" | "organization" | "position";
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
export type BaseGrantSource = { created_by: string; created_at?: string };
export type PublishedDataPermissions = {
  data_grant_sources?: Record<string, Partial<Record<"row" | "column", BaseGrantSource>>>;
  base_grant_sources?: Record<string, Record<string, BaseGrantSource>>;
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
  all_properties?: Record<string, { display_name?: string; type: string; maskable: boolean }>;
};
export type PermissionRelease = { object_type_ref: string; rows: boolean; columns: boolean };
type PublicationChange = {
  ref?: string;
  kind: "mapping" | "template" | "binding";
  action: "added" | "updated" | "removed" | "stopped" | "resumed";
  templateName?: string;
  subject?: Selector;
  releases?: PermissionRelease;
  sourceChanged?: boolean;
};

export function permissionPublicationChanges(
  published: PublishedDataPermissions,
  next: DataPermissionConfiguration,
) {
  const previous = published.configuration;
  const changes: PublicationChange[] = [];
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const action = (a: unknown, b: unknown) => (!a ? "added" : !b ? "removed" : "updated");
  const releases = releasesFor(published, next);
  const objects = new Map(next.objects.map((item) => [item.object_type_ref, item]));
  const oldObjects = new Map(previous.objects.map((item) => [item.object_type_ref, item]));
  for (const ref of new Set([...oldObjects.keys(), ...objects.keys()])) {
    const before = oldObjects.get(ref);
    const after = objects.get(ref);
    if (same(before, after)) continue;
    changes.push({
      ref,
      kind: "mapping",
      action: action(before, after),
      sourceChanged: !!before && !!after && !same(before.namespace, after.namespace),
      releases: releases.find((item) => item.object_type_ref === ref),
    });
  }
  const templates = new Map(next.templates.map((item) => [item.id, item]));
  const oldTemplates = new Map(previous.templates.map((item) => [item.id, item]));
  const refsByTemplate = new Map<string, Set<string>>();
  for (const binding of [...previous.bindings, ...next.bindings]) {
    const refs = refsByTemplate.get(binding.template_id) ?? new Set<string>();
    for (const ref of binding.object_type_refs) refs.add(ref);
    refsByTemplate.set(binding.template_id, refs);
  }
  for (const id of new Set([...oldTemplates.keys(), ...templates.keys()])) {
    const before = oldTemplates.get(id);
    const after = templates.get(id);
    if (same(before, after)) continue;
    const refs = refsByTemplate.get(id);
    const status =
      before && after && !!before.stopped !== !!after.stopped
        ? after.stopped
          ? "stopped"
          : "resumed"
        : action(before, after);
    for (const ref of refs ?? [undefined]) {
      changes.push({
        ref,
        kind: "template",
        action: status,
        templateName: after?.name ?? before?.name,
      });
    }
  }
  const bindings = new Map(next.bindings.map((item) => [item.id, item]));
  const oldBindings = new Map(previous.bindings.map((item) => [item.id, item]));
  for (const id of new Set([...oldBindings.keys(), ...bindings.keys()])) {
    const before = oldBindings.get(id);
    const after = bindings.get(id);
    if (same(before, after)) continue;
    const refs = new Set([...(before?.object_type_refs ?? []), ...(after?.object_type_refs ?? [])]);
    for (const ref of refs) {
      const old = before?.object_type_refs.includes(ref) ? before : undefined;
      const current = after?.object_type_refs.includes(ref) ? after : undefined;
      if (
        same(
          old && { ...old, object_type_refs: [ref] },
          current && { ...current, object_type_refs: [ref] },
        )
      )
        continue;
      const binding = current ?? old!;
      changes.push({
        ref,
        kind: "binding",
        action: action(old, current),
        templateName: (current ? templates : oldTemplates).get(binding.template_id)?.name,
        subject: binding.subject,
      });
    }
  }
  return changes;
}

export function releasesFor(
  previous: PublishedDataPermissions,
  config: DataPermissionConfiguration,
): PermissionRelease[] {
  return previous.configuration.objects.flatMap((object) => {
    const next = config.objects.find((item) => item.object_type_ref === object.object_type_ref);
    if (next) return [];
    const rows = !!object.row_managed;
    const columns = !!object.column_managed;
    return rows || columns ? [{ object_type_ref: object.object_type_ref, rows, columns }] : [];
  });
}

export const getDataPermissionDraft = async (signal?: AbortSignal) =>
  (await http.get<DataPermissionDraft>(`${root}/draft`, { signal })).data;
export const getPublishedDataPermissions = async (
  signal?: AbortSignal,
  objectTypeRef?: string,
  options?: { skipErrorToast?: boolean },
) =>
  (
    await http.get<PublishedDataPermissions>(`${root}/published`, {
      signal,
      params: objectTypeRef ? { object_type_ref: objectTypeRef } : undefined,
      ...options,
    })
  ).data;
export async function getEffectiveRowScope(
  objectTypeRef: string,
  userId: string,
  draftRevision: number,
  signal: AbortSignal,
) {
  const { data } = await http.post<{
    base_operations: string[];
    rows: { ObjectTypeRef: string; Plan: { Predicate: { Kind: string } } }[];
    sources: {
      matches: { row_rule: boolean; template_name: string; binding_id?: string }[];
      diagnostics: { code: string }[];
    };
  }>(
    `${root}/preview`,
    {
      object_type_ref: objectTypeRef,
      user_id: userId,
      draft_revision: draftRevision,
      published: true,
    },
    { signal, skipErrorToast: true },
  );
  const kind = data.rows.find((row) => row.ObjectTypeRef === objectTypeRef)?.Plan.Predicate.Kind;
  if (!kind) throw new Error("Missing row decision");
  const rules = data.sources.matches.filter((match) => match.row_rule);
  return {
    canQuery: data.base_operations.includes("query_data"),
    kind,
    rules: rules.map((rule) => ({ bindingId: rule.binding_id, name: rule.template_name })),
    emptyPath: data.sources.diagnostics.some(
      (diagnostic) => diagnostic.code === "empty_relation_path",
    ),
  };
}

export const getDataPermissionModel = async (
  ref: string,
  signal?: AbortSignal,
  options?: { skipErrorToast?: boolean },
) =>
  (
    await http.get<PublishedPermissionModel>(`${root}/model`, {
      params: { object_type_ref: ref },
      signal,
      ...options,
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
export type BaseAuthorizationChange = {
  expected_draft_revision: number;
  expected_published_revision: number;
  object_type_ref: string;
  section?: "base" | "row" | "column";
  original_binding_id?: string;
  mapping?: ObjectMapping;
  binding?: TemplateBinding;
  template?: PermissionTemplate;
};

function baseAuthorizationRules(config: DataPermissionConfiguration, ref: string) {
  const templates = new Map(config.templates.map((template) => [template.id, template]));
  return config.bindings
    .filter((binding) => binding.object_type_refs.includes(ref))
    .map((binding) => ({ binding, template: templates.get(binding.template_id) }));
}

export const applyBaseAuthorization = async (
  change: BaseAuthorizationChange,
  draft: DataPermissionDraft,
  published: PublishedDataPermissions,
) => {
  const submit = async (request: BaseAuthorizationChange) =>
    (
      await http.post<{ draft: DataPermissionDraft; published: PublishedDataPermissions }>(
        `${root}/authorization`,
        request,
        { skipErrorToast: true },
      )
    ).data;
  try {
    return await submit(change);
  } catch (error) {
    if (!isRequestConflict(error)) throw error;
    const [latestDraft, latestPublished] = await Promise.all([
      getDataPermissionDraft(),
      getPublishedDataPermissions(),
    ]);
    const ref = change.object_type_ref;
    const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
    const mapping = (config: DataPermissionConfiguration) =>
      config.objects.find((object) => object.object_type_ref === ref);
    const selectedTemplate = (config: DataPermissionConfiguration) =>
      config.templates.find((template) => template.id === change.template?.id);
    // Rebase a scoped change only when the object's rules still match the editor snapshot.
    // A matching draft mapping may have become published while the editor was open.
    const draftMapping = mapping(draft.configuration);
    const activeMapping = mapping(latestPublished.configuration);
    if (
      latestDraft.published_revision !== latestPublished.published_revision ||
      (latestDraft.draft_revision === change.expected_draft_revision &&
        latestPublished.published_revision === change.expected_published_revision) ||
      !same(
        baseAuthorizationRules(draft.configuration, ref),
        baseAuthorizationRules(latestDraft.configuration, ref),
      ) ||
      !same(
        baseAuthorizationRules(published.configuration, ref),
        baseAuthorizationRules(latestPublished.configuration, ref),
      ) ||
      (change.mapping &&
        (!same(draftMapping, mapping(latestDraft.configuration)) ||
          (!same(mapping(published.configuration), activeMapping) &&
            !same(draftMapping, activeMapping)))) ||
      (change.template &&
        (!same(
          selectedTemplate(draft.configuration),
          selectedTemplate(latestDraft.configuration),
        ) ||
          !same(
            selectedTemplate(published.configuration),
            selectedTemplate(latestPublished.configuration),
          )))
    ) {
      throw error;
    }
    return submit({
      ...change,
      expected_draft_revision: latestDraft.draft_revision,
      expected_published_revision: latestPublished.published_revision,
    });
  }
};

export const publishDataPermission = async (
  draft: DataPermissionDraft,
  releases: PermissionRelease[],
) =>
  (
    await http.post<{ published_revision: number }>(
      `${root}/publish`,
      {
        expected_draft_revision: draft.draft_revision,
        expected_published_revision: draft.published_revision,
        releases,
      },
      { skipErrorToast: true },
    )
  ).data;
export const validateDataPermissionRelation = async (
  input: ValidateDataPermissionRelationInput,
  options?: { signal?: AbortSignal; skipErrorToast?: boolean },
) => (await http.post<{ version: string }>(`${root}/relation-model`, input, options)).data;
