/**
 * Copyright (c) 2026 OpenBKN. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License. See LICENSE for the full text.
 */

import { isAxiosError } from "axios";
import { loadNetworkSchema } from "@/modules/knowledge-network/services/network-schema.service";
import {
  getDataPermissionModel,
  getPublishedDataPermissions,
} from "@/modules/knowledge-network/services/data-permission.service";
import {
  listObjectGrantsPage,
  projectNetworkPermissions,
} from "@/modules/system-admin/services/authz.service";
import type { MatrixRule, ObjectGrant } from "@/modules/system-admin/types/authz";

type Subject = { id: string; type: "user" | "role" | "department" };
type Resource = { type: string; id: string };

// Older servers expose department grants only through the scoped grant list.
// Keep the two scopes distinct, and restrict the result to this page.
async function readDepartmentGrants(
  networkId: string,
  subject: Subject,
  resources: Resource[],
  signal: AbortSignal,
): Promise<ObjectGrant[]> {
  const page = new Map<string, ObjectGrant>(
    resources.map(({ id, type }) => [
      id,
      {
        accessorId: subject.id,
        accessorType: "department",
        objId: id,
        objName: id,
        objType: type,
        operations: [],
        departmentGrants: [],
      } satisfies ObjectGrant,
    ]),
  );
  await Promise.all(
    [false, true].map(async (includeDescendants) => {
      const query = {
        accessorType: "department" as const,
        accessorId: subject.id,
        includeDescendants,
        resourceType: "object_type",
        search: `${networkId}/`,
        limit: 100,
      };
      let offset = 0;
      while (!signal.aborted) {
        const { grants, total } = await listObjectGrantsPage(
          { ...query, offset },
          { signal, resolveNames: false, skipErrorToast: true },
        );
        for (const grant of grants) {
          if (
            grant.accessorType !== "department" ||
            grant.accessorId !== subject.id ||
            !!grant.includeDescendants !== includeDescendants
          )
            continue;
          page.get(grant.objId)?.departmentGrants?.push({
            include_descendants: includeDescendants,
            operations: grant.operations,
            denied_operations: grant.deniedOperations ?? [],
          });
        }
        offset += grants.length;
        if (offset >= total || !grants.length) break;
      }
    }),
  );
  return Array.from(page.values());
}

export async function loadMatrixPage(
  networkId: string,
  subject: Subject,
  resources: Resource[],
  signal: AbortSignal,
  readConfiguration: boolean,
) {
  let entries: ObjectGrant[];
  try {
    entries = await projectNetworkPermissions(networkId, subject, resources, signal);
  } catch (error) {
    if (subject.type !== "department" || !isAxiosError(error) || error.response?.status !== 400)
      throw error;
    entries = await readDepartmentGrants(networkId, subject, resources, signal);
  }
  if (
    !readConfiguration ||
    !resources.every(({ type }) => type === "object_type") ||
    entries.every((grant) => grant.configurationSummary?.automatic !== undefined)
  )
    return entries;

  // Older projections count only fixed conditions. Show the selected subject's
  // direct published rules, without inferring membership or effective access.
  const published = await getPublishedDataPermissions(signal, undefined, {
    skipErrorToast: true,
  }).catch(() => undefined);
  if (!published || signal.aborted) return entries;
  const { objects, templates, bindings } = published.configuration;
  const page = new Map(entries.map((entry) => [entry.objId, entry]));
  const byTemplate = new Map(templates.map((template) => [template.id, template]));
  const byObject = new Map(objects.map((object) => [object.object_type_ref, object]));
  const index = new Map<string, MatrixRule[]>();
  for (const binding of bindings) {
    if (
      binding.subject.type !== subject.type ||
      binding.subject.id !== subject.id ||
      (subject.type === "department" && (binding.namespace?.source === "sso" || binding.limit))
    )
      continue;
    const template = byTemplate.get(binding.template_id);
    if (!template || template.stopped) continue;
    for (const ref of binding.object_type_refs) {
      const object = byObject.get(ref);
      if (!page.has(ref) || !object) continue;
      const columns = template.columns?.properties ?? {};
      const levels = Object.values(columns);
      const rules = index.get(ref) ?? [];
      const groups = template.rows?.groups?.map((group) =>
        group.map(({ dimension, scope }) => {
          const field = object.dimensions[dimension];
          return {
            scope,
            property: field.property,
            identity: field.identity,
            relation_path: field.relation_path,
            system_key: (template.rows?.namespace ?? object.namespace).system_key,
          };
        }),
      );
      rules.push({
        subject_type: subject.type,
        subject_id: subject.id,
        include_descendants: binding.subject.descendants,
        base_operations: template.base_operations,
        base_effect: template.base_effect,
        has_rows: !!template.rows,
        row_scope: groups?.length === 1 && groups[0].length === 1 ? groups[0][0].scope : undefined,
        all_data: template.rows?.all_data,
        groups,
        columns,
        field_count: levels.length,
        masked_count: levels.filter((level) => level === "masked").length,
        hidden_count: levels.filter((level) => level === "none").length,
      });
      index.set(ref, rules);
    }
  }
  return entries.map((entry) => {
    if (entry.configurationSummary?.automatic !== undefined) return entry;
    return { ...entry, directRules: index.get(entry.objId) ?? [] };
  });
}

// The overview intentionally omits field mappings. Resolve display labels only
// when opening a single object, and retain technical names if metadata is unavailable.
export async function loadRuleDetails(
  networkId: string,
  subject: Subject,
  object: Resource,
  grant: ObjectGrant | undefined,
  kind: "row" | "fields",
  signal: AbortSignal,
) {
  const summary = grant?.configurationSummary?.automatic;
  const includesRule = (rule: MatrixRule) =>
    kind === "row" ? rule.has_rows : rule.field_count > 0;
  if (!summary?.some(includesRule) && !grant?.directRules?.some(includesRule)) return;
  const rules = summary
    ? (await projectNetworkPermissions(networkId, subject, [object], signal, true))[0]
        ?.configurationSummary?.automatic
    : grant?.directRules;
  if (!rules) throw new Error("Missing configuration details");
  const relevant = rules.filter(includesRule);
  const sources = new Set([object.id]);
  if (kind === "row") {
    for (const rule of relevant) {
      for (const condition of rule.groups?.flat() ?? []) {
        if (condition.relation_path)
          sources.add(`${networkId}/${condition.relation_path.start_object_type_id}`);
      }
    }
  }
  const [schema, models] = await Promise.all([
    kind === "row"
      ? loadNetworkSchema(networkId, { includeRelationJoins: true }).catch(() => undefined)
      : undefined,
    Promise.all(
      [...sources].map((ref) =>
        getDataPermissionModel(ref, signal, { skipErrorToast: true }).catch(() => undefined),
      ),
    ),
  ]);
  return { rules: relevant, schema, models };
}
