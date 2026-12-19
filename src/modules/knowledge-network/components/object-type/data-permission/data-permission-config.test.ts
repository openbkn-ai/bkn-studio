/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { describe, expect, it } from "vitest";
import type {
  DataPermissionConfiguration,
  ObjectMapping,
} from "@/modules/knowledge-network/services/data-permission.service";
import { buildRowRule, parseConfig, releasesFor } from "./data-permission-config";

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
