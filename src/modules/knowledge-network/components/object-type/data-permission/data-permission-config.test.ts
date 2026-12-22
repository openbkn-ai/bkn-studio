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
  hasPendingPermissionDraft,
  type DataPermissionConfiguration,
  type ObjectMapping,
} from "@/modules/knowledge-network/services/data-permission.service";
import {
  buildRowRule,
  directRowRule,
  replaceObjectBinding,
  parseConfig,
  releasesFor,
  unmatchedRowDimensions,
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
  property_categories: {},
};
const config: DataPermissionConfiguration = { objects: [mapping], templates: [], bindings: [] };

describe("automatic permission configuration", () => {
  it("enables publication based on configuration changes rather than independent revision numbers", () => {
    const draft = { draft_revision: 52, published_revision: 34, configuration: config };
    const published = { published_revision: 34, configuration: config };
    expect(hasPendingPermissionDraft(draft, published)).toBe(false);
    expect(
      hasPendingPermissionDraft(
        {
          ...draft,
          configuration: {
            ...config,
            templates: [{ id: "reader", name: "Reader", base_operations: ["query_data"] }],
          },
        },
        published,
      ),
    ).toBe(true);
  });

  it("requires explicit all-data or a complete nonempty group", () => {
    expect(buildRowRule(mapping, [], false, false)).toBeUndefined();
    expect(buildRowRule(mapping, ["department", "deleted"], false, false)).toBeUndefined();
    expect(buildRowRule(mapping, ["deleted"], false, false)).toBeUndefined();
    expect(buildRowRule(mapping, [], true, false)).toEqual({ all_data: true });
    expect(buildRowRule(mapping, ["department", "owner"], false, true)).toEqual({
      groups: [
        [
          { dimension: "department", scope: "department_descendants" },
          { dimension: "owner", scope: "current_user" },
        ],
      ],
    });
  });

  it("detects missing dimensions and incompatible identities when applying a row template", () => {
    expect(unmatchedRowDimensions(mapping, { all_data: true })).toEqual([]);
    const missing = { dimension: "organization", scope: "member_organizations" } as const;
    const incompatible = { dimension: "owner", scope: "direct_departments" } as const;
    expect(
      unmatchedRowDimensions(mapping, {
        groups: [
          [{ dimension: "department", scope: "department_descendants" }, missing],
          [incompatible],
        ],
      }),
    ).toEqual([missing, incompatible]);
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

  it("edits and deletes a shared grant only for the current object", () => {
    const original = {
      id: "binding",
      template_id: "reader",
      object_type_refs: ["kn/customer", "kn/order"],
      subject: { type: "role" as const, id: "sales" },
    };
    const next = {
      ...original,
      id: "edited",
      object_type_refs: ["kn/customer"],
      template_id: "new",
    };
    const bindings = [original];
    expect(
      replaceObjectBinding(bindings, "kn/customer", original.id, {
        ...original,
        id: "unused",
        object_type_refs: ["kn/customer"],
        subject: { ...original.subject, descendants: false },
      }),
    ).toBe(bindings);
    expect(replaceObjectBinding([original], "kn/customer", original.id, next)).toEqual([
      { ...original, object_type_refs: ["kn/order"] },
      next,
    ]);
    expect(replaceObjectBinding([original], "kn/customer", original.id)).toEqual([
      { ...original, object_type_refs: ["kn/order"] },
    ]);
  });

  it("releases only previously controlled dimensions explicitly removed from configuration", () => {
    const previous = { published_revision: 1, configuration: config };
    expect(releasesFor(previous, config)).toEqual([]);
    expect(
      releasesFor(previous, { ...config, objects: [{ ...mapping, row_managed: false }] }),
    ).toEqual([{ object_type_ref: mapping.object_type_ref, rows: true, columns: false }]);
    expect(releasesFor(previous, { ...config, objects: [] })).toEqual([
      { object_type_ref: mapping.object_type_ref, rows: true, columns: true },
    ]);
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
