/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { describe, expect, it, vi } from "vitest";

import {
  listGrantableUsersForObject,
  listObjectGrants,
  mapObjectGrantEntry,
  upsertObjectGrant,
} from "@/modules/system-admin/services/authz.service";

describe("object-grant backend contract", () => {
  it("keeps all grants but only seeds the picker with human users", async () => {
    vi.stubEnv("VITE_USE_MOCK", "false");
    vi.resetModules();
    try {
      const { http } = await import("@/framework/request/http");
      vi.spyOn(http, "get").mockResolvedValueOnce({
        data: {
          entries: [
            { accessor_id: "user", accessor_type: "user", accessor_name: "普通用户" },
            { accessor_id: "role", accessor_type: "role", accessor_name: "采购角色" },
            { accessor_id: "public", accessor_type: "public", accessor_name: "所有人" },
            {
              accessor_id: "storage",
              accessor_type: "user",
              accessor_account_type: "app",
              accessor_account: "bkn-project-dataset-storage",
              accessor_name: "BKN Project Document Storage",
            },
          ],
        },
      });
      const { listObjectGrantsForObject } = await import("./authz.service");
      const { accounts, grants } = await listObjectGrantsForObject("object_type", "contract");
      expect(accounts.map((user) => user.id)).toEqual(["user"]);
      expect(grants.map((grant) => grant.accessorId)).toEqual([
        "user",
        "role",
        "public",
        "storage",
      ]);
    } finally {
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
    }
  });

  it("checks legacy user candidates against the directory without adding unrelated users", async () => {
    vi.stubEnv("VITE_USE_MOCK", "false");
    vi.resetModules();
    try {
      const { http } = await import("@/framework/request/http");
      const runtime = await import("@/framework/runtime/config");
      const config = runtime.getRuntimeConfig();
      vi.spyOn(runtime, "getRuntimeConfig").mockReturnValue({
        ...config,
        currentUser: { ...config.currentUser, permissions: ["admin-user:view"] },
      });
      const get = vi
        .spyOn(http, "get")
        .mockResolvedValueOnce({
          data: { users: [{ id: "user" }, { id: "app" }] },
        })
        .mockResolvedValueOnce({
          data: {
            users: [
              { id: "user", account_type: "other" },
              { id: "app", account_type: "app" },
              { id: "outside", account_type: "other" },
            ],
          },
        });
      const service = await import("./authz.service");
      const candidates = await service.listGrantableUsersForObject("knowledge_network", "network");
      expect(candidates.map((user) => user.id)).toEqual(["user"]);
      get.mockResolvedValueOnce({ data: { users: [{ id: "user", account_type: "other" }] } });
      await service.listGrantableUsersForObject("knowledge_network", "network");
      expect(get).toHaveBeenCalledTimes(3);
    } finally {
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
    }
  });

  it("returns searchable enabled candidates in mock mode", async () => {
    const candidates = await listGrantableUsersForObject(
      "knowledge_network",
      "kn-customer-360",
      "yanqiu",
    );

    expect(candidates.map((candidate) => candidate.id)).toEqual(["u-chen"]);
    expect(
      (await listGrantableUsersForObject("knowledge_network", "kn-customer-360", "  ")).length,
    ).toBeGreaterThan(0);
  });

  it("keeps repeated mock writes for the same operation idempotent", async () => {
    const input = {
      accessorId: "test-idempotent-user",
      effect: "allow" as const,
      objId: "test-idempotent-object",
      objName: "Idempotent object",
      objType: "object_type",
      operations: ["view_detail"],
    };

    await upsertObjectGrant(input);
    await upsertObjectGrant(input);
    const result = await listObjectGrants({
      accessorId: input.accessorId,
      resourceId: input.objId,
      resourceType: input.objType,
    });

    expect(result).toHaveLength(1);
    expect(result[0]?.grants?.filter((source) => source.operation === "view_detail")).toHaveLength(
      1,
    );
  });

  it("replaces the mock professional-rule operation slice", async () => {
    const input = {
      accessorId: "test-replacement-user",
      effect: "allow" as const,
      objId: "test-replacement-object",
      objName: "Replacement object",
      objType: "object_type",
      operations: ["view_detail", "modify"],
    };

    await upsertObjectGrant(input);
    await upsertObjectGrant({ ...input, operations: ["query_data"] });
    const result = await listObjectGrants({
      accessorId: input.accessorId,
      resourceId: input.objId,
      resourceType: input.objType,
    });

    expect(result).toHaveLength(1);
    expect(result[0]?.operations).toEqual(["query_data"]);
    expect(result[0]?.grants?.map((source) => source.operation)).toEqual(["query_data"]);
  });

  it("keeps source records and effective decisions separate", () => {
    const result = mapObjectGrantEntry({
      accessor_id: "user-1",
      accessor_type: "role",
      denied_operations: ["modify"],
      effective_decisions: [
        {
          basis: "requires",
          decision: "deny",
          denied_requirement: "view_detail",
          operation: "modify",
          requires: ["view_detail"],
        },
      ],
      grants: [
        {
          active: true,
          accessor_id: "user-1",
          authority_source: "admin_authz",
          created_by: "admin-1",
          created_by_name: "Administrator",
          created_by_account: "admin",
          effect: "allow",
          grant_id: "grant-allow-modify",
          inherited: false,
          operation: "modify",
          policy_source: "professional_rule",
        },
        {
          active: true,
          accessor_id: "user-1",
          authority_source: "admin_authz",
          effect: "deny",
          grant_id: "grant-deny-view",
          inherited: false,
          operation: "view_detail",
          policy_source: "professional_rule",
        },
      ],
      operations: ["modify"],
      resource: { id: "catalog-1", type: "catalog" },
    });

    expect(result.grants?.map((grant) => grant.grantId)).toEqual([
      "grant-allow-modify",
      "grant-deny-view",
    ]);
    expect(result.grants?.[0]?.createdBy).toBe("admin-1");
    expect(result.grants?.[0]?.createdByName).toBe("Administrator");
    expect(result.grants?.[0]?.createdByAccount).toBe("admin");
    expect(result.grants?.[1]?.createdByName).toBeUndefined();
    expect(result.accessorType).toBe("role");
    expect(result.effectiveDecisions).toEqual([
      expect.objectContaining({
        basis: "requires",
        decision: "deny",
        deniedRequirement: "view_detail",
        operation: "modify",
      }),
    ]);
    expect(result.deniedOperations).toEqual(["modify"]);
  });

  it("treats a source without an active flag as active", () => {
    const result = mapObjectGrantEntry({
      accessor_id: "user-1",
      grants: [
        {
          accessor_id: "user-1",
          authority_source: "admin_authz",
          effect: "allow",
          grant_id: "grant-without-active",
          inherited: false,
          operation: "view_detail",
          policy_source: "professional_rule",
        },
      ],
      operations: ["view_detail"],
      resource: { id: "catalog-1", type: "catalog" },
    });

    expect(result.grants?.[0]).toEqual(
      expect.objectContaining({
        active: true,
        grantId: "grant-without-active",
      }),
    );
  });

  it("retains the department scope and per-operation grant provenance", () => {
    const result = mapObjectGrantEntry({
      accessor_id: "warehouse",
      accessor_type: "department",
      accessor_name: "仓库",
      include_descendants: true,
      resource: { id: "kn/order", type: "object_type" },
      operations: ["query_data"],
      grants: [
        {
          grant_id: "g1",
          created_by: "admin",
          created_at: "2026-12-26T01:02:03Z",
          operation: "query_data",
          effect: "allow",
          policy_source: "professional_rule",
        },
      ],
    });
    expect(result).toMatchObject({
      accessorId: "warehouse",
      accessorType: "department",
      accessorName: "仓库",
      includeDescendants: true,
      grants: [{ grantId: "g1", createdBy: "admin", createdAt: "2026-12-26T01:02:03Z" }],
    });
  });

  it("keeps grantee display fields returned by the object-scoped API", () => {
    const result = mapObjectGrantEntry({
      accessor_account: "b",
      accessor_id: "user-1",
      accessor_name: "普通用户 B",
      operations: ["view_detail"],
      resource: { id: "catalog-1", type: "catalog" },
    });

    expect(result).toMatchObject({
      accessorAccount: "b",
      accessorId: "user-1",
      accessorName: "普通用户 B",
    });
  });
});
