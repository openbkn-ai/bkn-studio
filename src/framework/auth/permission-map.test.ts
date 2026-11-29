/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { afterEach, describe, expect, it } from "vitest";

import {
  deriveStudioPermissions,
  flattenSafeGrants,
  isStudioPermissionGranted,
} from "@/framework/auth/permission-map";
import { registerExtension, resetExtensionsForTesting } from "@/framework/extension/registry";
import { defaultDevPermissions } from "@/framework/runtime/module-manifests";

/**
 * Actual /api/safe/v1/me/permissions response for a regular test user in the test environment.
 * Use a real grant shape as the baseline rather than invented data.
 */
const REAL_NON_ADMIN_GRANTS = [
  {
    operations: ["view_detail", "create", "modify", "delete", "authorize", "task_manage"],
    resource: { id: "*", type: "catalog" },
  },
  {
    operations: [
      "create",
      "modify",
      "delete",
      "view",
      "publish",
      "unpublish",
      "authorize",
      "public_access",
      "execute",
    ],
    resource: { id: "*", type: "function" },
  },
  {
    operations: ["create", "modify", "delete", "view", "publish", "unpublish", "execute"],
    resource: { id: "*", type: "tool_box" },
  },
  {
    operations: ["create", "modify", "delete", "view", "publish"],
    resource: { id: "*", type: "skill" },
  },
  {
    operations: ["create", "modify", "delete", "view", "publish"],
    resource: { id: "*", type: "mcp" },
  },
];

describe("flattenSafeGrants", () => {
  it("展平成 type:op，缺资源类型的条目丢弃", () => {
    const flat = flattenSafeGrants([
      { operations: ["create", "view"], resource: { id: "*", type: "function" } },
      { operations: ["create"], resource: { id: "*" } },
      { operations: undefined, resource: { type: "skill" } },
    ]);

    expect(flat).toEqual(new Set(["function:create", "function:view"]));
  });

  it("空输入不炸", () => {
    expect(flattenSafeGrants(undefined)).toEqual(new Set());
  });

  // Under scope=type, the backend aggregates operations held only on some instances into
  // instance_operations. Omitting them would hide menu entries from users granted only a few objects.
  it("并入 instance_operations —— 只被授了对象的用户不丢入口", () => {
    const flat = flattenSafeGrants([
      {
        instance_operations: ["modify"],
        operations: ["view"],
        resource: { id: "*", type: "tool_box" },
      },
      // Pure object-level grant: this type has no type-level operations, only instance-level ones.
      { instance_operations: ["use"], operations: [], resource: { id: "*", type: "agent" } },
    ]);

    expect(flat).toEqual(new Set(["tool_box:view", "tool_box:modify", "agent:use"]));
  });
});

afterEach(() => {
  resetExtensionsForTesting();
});

describe("isStudioPermissionGranted", () => {
  it("denies the points of a module this build does not carry", () => {
    const grants = flattenSafeGrants(REAL_NON_ADMIN_GRANTS);
    expect(isStudioPermissionGranted("somewhere:thing:view", grants, false)).toBe(false);
    expect(isStudioPermissionGranted("garbage", grants, false)).toBe(false);
  });

  it("asks the extensions to translate their points, the first answer winning", () => {
    registerExtension({
      id: "one",
      capability: "one",
      permissionRule: (permission, granted) =>
        permission.startsWith("other:") ? granted("catalog", "create") : undefined,
    });
    registerExtension({
      id: "two",
      capability: "two",
      permissionRule: (permission) => (permission === "other:never:x" ? false : undefined),
    });
    const grants = flattenSafeGrants(REAL_NON_ADMIN_GRANTS);
    expect(isStudioPermissionGranted("other:thing:view", grants, false)).toBe(true);
    expect(isStudioPermissionGranted("other:never:x", grants, false)).toBe(true);
    expect(isStudioPermissionGranted("somewhere:thing:view", grants, false)).toBe(false);
  });

  const grants = flattenSafeGrants(REAL_NON_ADMIN_GRANTS);

  it("直接同名的权限点保持既有行为", () => {
    // data-catalog declares bkn-safe's native strings, so no translation is required.
    expect(isStudioPermissionGranted("catalog:view_detail", grants, false)).toBe(true);
    expect(isStudioPermissionGranted("catalog:task_manage", grants, false)).toBe(true);
  });

  it("零权限账号一条都拿不到", () => {
    const empty = flattenSafeGrants([]);
    for (const permission of defaultDevPermissions) {
      expect(isStudioPermissionGranted(permission, empty, false)).toBe(false);
    }
  });

  it("未纳入映射的模块保持原样，不因翻译而误得权限", () => {
    // bkn-safe emits knowledge_network with an underscore while Studio declares knowledge-network.
    // They do not match by design; this mapping does not cover the module and behavior remains unchanged.
    const knowledgeGrants = flattenSafeGrants([
      { operations: ["create"], resource: { id: "*", type: "knowledge_network" } },
    ]);
    expect(isStudioPermissionGranted("knowledge-network:create", knowledgeGrants, false)).toBe(
      true,
    );
    expect(isStudioPermissionGranted("knowledge-network:edit", knowledgeGrants, false)).toBe(false);
  });
});

describe("折叠通配契约", () => {
  it("Vega 原生权限点接受类型级与全局通配", () => {
    const typeWildcard = flattenSafeGrants([
      { operations: ["*"], resource: { id: "*", type: "catalog" } },
    ]);
    const globalWildcard = flattenSafeGrants([
      { operations: ["*"], resource: { id: "*", type: "*" } },
    ]);

    expect(isStudioPermissionGranted("catalog:view_detail", typeWildcard, false)).toBe(true);
    expect(isStudioPermissionGranted("catalog:task_manage", typeWildcard, false)).toBe(true);
    expect(isStudioPermissionGranted("resource:query_data", typeWildcard, false)).toBe(false);
    expect(isStudioPermissionGranted("resource:query_data", globalWildcard, false)).toBe(true);
  });

  it("大模型查看权限开放模型统计，小模型查看不开放", () => {
    const grants = flattenSafeGrants([
      {
        operations: ["display", "create", "modify"],
        resource: { id: "*", type: "large_model" },
      },
    ]);

    expect(isStudioPermissionGranted("model-resources:model:view", grants, false)).toBe(true);
    expect(isStudioPermissionGranted("model-resources:large-model:view", grants, false)).toBe(true);
    expect(isStudioPermissionGranted("model-resources:small-model:view", grants, false)).toBe(
      false,
    );
    expect(isStudioPermissionGranted("model-resources:model:create", grants, false)).toBe(true);
    expect(isStudioPermissionGranted("model-resources:model:edit", grants, false)).toBe(true);
    expect(isStudioPermissionGranted("model-resources:model:delete", grants, false)).toBe(false);
    expect(isStudioPermissionGranted("model-resources:statistics:view", grants, false)).toBe(true);
    expect(isStudioPermissionGranted("model-resources:quota:edit", grants, false)).toBe(true);

    const smallModelDisplay = flattenSafeGrants([
      { operations: ["display"], resource: { id: "*", type: "small_model" } },
    ]);
    expect(
      isStudioPermissionGranted("model-resources:statistics:view", smallModelDisplay, false),
    ).toBe(false);
  });
});

describe("deriveStudioPermissions", () => {
  it("只在已声明的权限点内推导，不凭空造串", () => {
    const grants = flattenSafeGrants(REAL_NON_ADMIN_GRANTS);
    const derived = deriveStudioPermissions(defaultDevPermissions, grants, false);

    expect(derived.length).toBeGreaterThan(0);
    for (const permission of derived) {
      expect(defaultDevPermissions).toContain(permission);
    }
  });
});
