/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { describe, expect, it, vi } from "vitest";

const validateRelation = vi.hoisted(() => vi.fn());
vi.mock("@/modules/knowledge-network/services/data-permission.service", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/modules/knowledge-network/services/data-permission.service")
  >()),
  validateDataPermissionRelation: validateRelation,
}));
import {
  type DataPermissionConfiguration,
  type ObjectMapping,
} from "@/modules/knowledge-network/services/data-permission.service";
import {
  buildGroupedRowRule,
  withConditionFields,
  rowFieldsNeedingConfirmation,
  recommendRowMatch,
  recommendRelationPath,
  directRowRule,
  parseConfig,
  releasesFor,
  validatedRelationDimension,
} from "./data-permission-config";

const mapping: ObjectMapping = {
  object_type_ref: "kn/customer",
  model_version: "sha256:model",
  row_managed: true,
  column_managed: true,
  namespace: { source: "local" },
  dimensions: {
    department: { property: "department_code", identity: "department_code", type: "string" },
    owner: { property: "owner_id", identity: "user_id", type: "string" },
  },
};
const config: DataPermissionConfiguration = { objects: [mapping], templates: [], bindings: [] };

describe("direct fields in condition groups", () => {
  const namespace = {
    source: "sso" as const,
    provider_id: "casdoor",
    system_key: "feishu",
    organization: "company",
  };
  const original = { ...mapping, namespace };
  const rule = directRowRule(
    original,
    "direct_departments",
    "dept_id",
    "external_department_id",
    "string",
  );
  const id = rule.rows.groups[0][0].dimension;
  const field = { id, dimension: rule.mapping.dimensions[id], namespace };

  it("includes a new field only when the final group refers to it", () => {
    expect(
      withConditionFields(original, rule.rows.groups[0], { [id]: field }).mapping.dimensions[id],
    ).toEqual(field.dimension);
    expect(withConditionFields(original, [], { [id]: field }).mapping).toBe(original);
    expect(withConditionFields(original, rule.rows.groups[0], {}).mapping).toBe(original);
    expect(original.dimensions[id]).toBeUndefined();
  });

  it("requires confirmation after changing the business system with the same identity type", () => {
    const changed = { ...original, namespace: { ...namespace, system_key: "erp" } };
    const staged = withConditionFields(changed, rule.rows.groups[0], { [id]: field }).mapping;
    const pending = rowFieldsNeedingConfirmation(staged, rule.rows.groups, original, {
      [id]: field,
    });
    expect(pending.map((item) => item.id)).toEqual([id]);
    expect(
      rowFieldsNeedingConfirmation(staged, rule.rows.groups, original, { [id]: pending[0] }),
    ).toEqual([]);
    expect(rowFieldsNeedingConfirmation(staged, [], original, { [id]: field })).toEqual([]);
  });

  it("checks each remaining shared field after the first condition is removed", () => {
    const saved: ObjectMapping = {
      ...original,
      dimensions: {
        ...original.dimensions,
        secondary: { property: "buyer_dept", identity: "external_department_id", type: "string" },
      },
    };
    const changed = { ...saved, namespace: { ...namespace, system_key: "erp" } };
    const secondary = { dimension: "secondary", scope: "direct_departments" as const };
    const groups = [[...rule.rows.groups[0], secondary], [secondary]];
    const staged = withConditionFields(changed, groups.flat(), { [id]: field }).mapping;
    const pending = rowFieldsNeedingConfirmation(staged, groups, saved, { [id]: field });
    expect(pending.map((item) => item.id)).toEqual([id, "secondary"]);
    expect(rowFieldsNeedingConfirmation(staged, groups, saved, { [id]: pending[0] })).toEqual([
      pending[1],
    ]);
    expect(rowFieldsNeedingConfirmation(changed, [[secondary]], saved, { [id]: field })).toEqual([
      pending[1],
    ]);
    expect(
      rowFieldsNeedingConfirmation(changed, [[secondary]], saved, { secondary: pending[1] }),
    ).toEqual([]);
    expect(rowFieldsNeedingConfirmation(saved, [[secondary]], saved, {})).toEqual([]);
    expect(
      rowFieldsNeedingConfirmation(
        { ...changed, namespace: { ...changed.namespace, organization: "other" } },
        [[secondary]],
        saved,
        { secondary: pending[1] },
      ),
    ).toHaveLength(1);
  });
});

describe("automatic permission configuration", () => {
  it("recommends only unambiguous identity fields and keeps business factory codes explicit", () => {
    const model = {
      object_type_ref: mapping.object_type_ref,
      published: true,
      model_version: "v1",
      properties: {
        factory_code: { type: "string" as const, exact_filterable: true },
        external_department_id: { type: "string" as const, exact_filterable: true },
      },
    };
    const local = { ...mapping, dimensions: {} };
    expect(recommendRowMatch(local, model, "direct_departments")).toBeUndefined();
    const external = { ...local, namespace: { source: "sso" as const } };
    expect(recommendRowMatch(external, model, "direct_departments")).toEqual({
      property: "external_department_id",
      identity: "external_department_id",
    });
    expect(
      recommendRowMatch(external, model, "direct_departments", "factory_code"),
    ).toBeUndefined();
  });

  it("requires confirmation before reusing an unrecognized field as a platform user ID", () => {
    const saved: ObjectMapping = {
      ...mapping,
      dimensions: {
        ...mapping.dimensions,
        contract: { property: "contract_number", identity: "user_id", type: "string" },
      },
    };
    const model = {
      object_type_ref: saved.object_type_ref,
      published: true,
      properties: {
        contract_number: {
          type: "string" as const,
          exact_filterable: true,
          display_name: "合同编号",
        },
        owner_id: { type: "string" as const, exact_filterable: true },
      },
    };
    const groups = [
      [
        { dimension: "contract", scope: "current_user" as const },
        { dimension: "owner", scope: "current_user" as const },
      ],
    ];
    const pending = rowFieldsNeedingConfirmation(saved, groups, saved, {}, model);
    expect(pending.map(({ id }) => id)).toEqual(["contract"]);
    expect(
      rowFieldsNeedingConfirmation(saved, groups, saved, { contract: pending[0] }, model),
    ).toEqual([]);
  });

  it("preserves each rule group's exact relationship and scope", () => {
    const groups = [
      [{ dimension: "department", scope: "department_descendants" as const }],
      [
        { dimension: "owner", scope: "current_user" as const },
        { dimension: "department", scope: "direct_departments" as const },
      ],
    ];
    expect(buildGroupedRowRule(mapping, groups, false)).toEqual({ groups });
    expect(
      buildGroupedRowRule(mapping, [[{ dimension: "owner", scope: "direct_departments" }]], false),
    ).toBeUndefined();
  });

  it("recommends only a unique shortest relationship path", () => {
    const edges = [
      { id: "one", sourceId: "dep", targetId: "warehouse" },
      { id: "two", sourceId: "orders", targetId: "warehouse" },
    ];
    expect(recommendRelationPath(edges, "dep", "orders")).toEqual([
      { relation_type_id: "one", direction: "forward" },
      { relation_type_id: "two", direction: "reverse" },
    ]);
    expect(
      recommendRelationPath(
        [...edges, { id: "three", sourceId: "dep", targetId: "warehouse" }],
        "dep",
        "orders",
      ),
    ).toBeUndefined();
  });

  it("reuses an existing direct match and allocates another dimension when the property changes", () => {
    const reused = directRowRule(
      mapping,
      "direct_departments",
      "department_code",
      "department_code",
      "string",
    );
    expect(reused.mapping).toBe(mapping);
    expect(reused.rows.groups[0][0].dimension).toBe("department");
    const added = directRowRule(
      mapping,
      "department_descendants",
      "new_department_id",
      "department_id",
      "integer",
    );
    expect(added.mapping.dimensions.department).toEqual(mapping.dimensions.department);
    expect(added.mapping.dimensions.department_2).toEqual({
      property: "new_department_id",
      identity: "department_id",
      type: "integer",
    });
    expect(added.rows.groups).toEqual([
      [{ dimension: "department_2", scope: "department_descendants" }],
    ]);
  });

  it("requires an explicit release only for removal of an entire object mapping", () => {
    const previous = { published_revision: 1, configuration: config };
    expect(releasesFor(previous, config)).toEqual([]);
    expect(
      releasesFor(previous, { ...config, objects: [{ ...mapping, row_managed: false }] }),
    ).toEqual([]);
    expect(releasesFor(previous, { ...config, objects: [] })).toEqual([
      { object_type_ref: mapping.object_type_ref, rows: true, columns: true },
    ]);
  });

  it("accepts null maps from the server for an object with only base permissions", () => {
    const base = {
      ...mapping,
      row_managed: false,
      column_managed: false,
      dimensions: null,
    };
    expect(parseConfig(JSON.stringify({ ...config, objects: [base] }))).toEqual({
      ...config,
      objects: [{ ...base, dimensions: {} }],
    });
  });

  it("rejects malformed configuration while retaining valid namespace and dimensions", () => {
    expect(parseConfig("{")).toBeUndefined();
    expect(parseConfig(JSON.stringify({ objects: [], templates: [] }))).toBeUndefined();
    expect(
      parseConfig(JSON.stringify({ ...config, objects: [{ object_type_ref: "kn/customer" }] })),
    ).toBeUndefined();
    expect(parseConfig(JSON.stringify(config))).toEqual(config);
  });
});

it("keeps the selected same-source strategy in the validated relation mapping", async () => {
  const dimension = {
    property: "customer_id",
    identity: "department_id" as const,
    type: "string" as const,
  };
  const path = {
    strategy: "same_source" as const,
    start_object_type_id: "department",
    start_property: "department_id",
    start_type: "string" as const,
    edges: [{ relation_type_id: "department_customer", direction: "forward" as const }],
  };
  validateRelation.mockResolvedValueOnce({ version: "sha256:path" });
  await expect(validatedRelationDimension("kn/customer", dimension, path)).resolves.toEqual({
    ...dimension,
    execution_mode: "relation_path",
    relation_path: { ...path, version: "sha256:path" },
  });
  expect(validateRelation).toHaveBeenCalledWith({
    object_type_ref: "kn/customer",
    property: "customer_id",
    type: "string",
    path,
  });
  validateRelation.mockRejectedValueOnce(new Error("invalid path"));
  await expect(validatedRelationDimension("kn/customer", dimension, path)).rejects.toThrow(
    "invalid path",
  );
  expect(dimension).toEqual({ property: "customer_id", identity: "department_id", type: "string" });
});
