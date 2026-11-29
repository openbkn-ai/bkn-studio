/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { describe, expect, it } from "vitest";

import i18n from "@/app/locales/i18n";
import { registerExtension, resetExtensionsForTesting } from "@/framework/extension/registry";
import { systemAdminEnUS } from "@/modules/system-admin/locales/en-US";
import { systemAdminZhCN } from "@/modules/system-admin/locales/zh-CN";
import {
  operationLabel,
  operationsForType,
  roleGrantResourceTypes,
  resourceTypeLabel,
} from "@/modules/system-admin/utils/resource-catalog";

describe("resource-catalog", () => {
  it("labels the knowledge base type and every operation in both languages", async () => {
    const operations = operationsForType("knowledge_base").map((item) => item.key);
    expect(operations).toEqual([
      "view_detail",
      "create",
      "modify",
      "delete",
      "authorize",
      "document_manage",
      "task_manage",
      "query_data",
    ]);

    await i18n.changeLanguage("en-US");
    expect(resourceTypeLabel("knowledge_base")).toBe("Knowledge base");
    expect(operationLabel("knowledge_base", "document_manage")).toBe("Document management");
    await i18n.changeLanguage("zh-CN");
    expect(resourceTypeLabel("knowledge_base")).toBe("知识库");
    expect(operationLabel("knowledge_base", "document_manage")).toBe("文档管理");

    // bkn-safe's registry carries Chinese descriptions only; each UI needs its own. `i18n.exists`
    // resolves through `fallbackLng`, so read each locale's own resource.
    for (const resource of [systemAdminEnUS, systemAdminZhCN]) {
      const descriptions =
        resource.systemAdmin.resourceCatalog.operationDescriptions.knowledge_base;
      expect(Object.keys(descriptions).sort()).toEqual([...operations].sort());
    }
    expect(systemAdminZhCN.systemAdmin.resourceCatalog.operations.document_manage).toBe("文档管理");
    expect(systemAdminZhCN.systemAdmin.resourceCatalog.resources.knowledge_base).toBe("知识库");
  });

  it("resolves resource and operation labels from the active locale", async () => {
    await i18n.changeLanguage("en-US");

    expect(resourceTypeLabel("catalog")).toBe("Data catalog");
    expect(resourceTypeLabel("knowledge_network")).toBe("Knowledge network");
    expect(resourceTypeLabel("connector_type")).toBe("Connector type");
    expect(operationLabel("knowledge_network", "query_data")).toBe("Query");
    expect(operationLabel("catalog", "task_manage")).toBe("Manage tasks");
    expect(operationsForType("catalog").map((item) => item.label)).toContain("View");
  });

  /**
   * The vocabulary drives what an administrator can hand out. A verb missing here cannot be granted
   * at all, which is how `catalog:resource_manage` stayed ungrantable after the backend moved table
   * management onto the owning catalog (openbkn-ai/bkn-foundry#986). These lists match the
   * operations bkn-safe stores on each type.
   */
  it("offers every catalog operation the backend accepts, table management included", () => {
    const operations = operationsForType("catalog").map((item) => item.key);

    expect(operations).toEqual(
      expect.arrayContaining([
        "view_detail",
        "view_summary",
        "create",
        "modify",
        "delete",
        "authorize",
        "task_manage",
        "resource_manage",
        "query_data",
      ]),
    );
  });

  it("offers every data resource operation the backend accepts", () => {
    expect(operationsForType("resource").map((item) => item.key)).toEqual([
      "view_detail",
      "modify",
      "delete",
      "query_data",
      "data_write",
    ]);
  });

  it("mirrors the complete task-management prerequisite set in demo mode", () => {
    expect(
      operationsForType("catalog").find((item) => item.key === "task_manage")?.requires,
    ).toEqual(["resource_manage", "view_detail"]);
  });

  it("keeps derived catalog summaries read-only and mirrors Vega visibility requirements", () => {
    const catalogOperations = operationsForType("catalog");

    expect(catalogOperations.find((item) => item.key === "view_summary")?.grantable).toBe(false);
    expect(catalogOperations.find((item) => item.key === "query_data")?.requires).toEqual([
      "view_detail",
    ]);
    expect(catalogOperations.find((item) => item.key === "data_write")?.requires).toEqual([
      "view_detail",
    ]);
    for (const key of ["modify", "delete", "query_data", "data_write"]) {
      expect(operationsForType("resource").find((item) => item.key === key)?.requires).toEqual([
        "view_detail",
      ]);
    }
  });

  it("limits role grants to supported type-wide resource types", () => {
    const roleGrantTypes = roleGrantResourceTypes().map((item) => item.type);

    for (const type of [
      "admin-agent",
      "admin-apikey",
      "admin-client",
      "admin-license",
      "agent",
      "agent_tpl",
      "action_type",
      "concept_group",
      "connector_type",
      "large_model",
      "metric",
      "object_type",
      "relation_type",
      "resource",
      "risk_type",
      "safe_admin",
      "small_model",
    ]) {
      expect(roleGrantTypes).not.toContain(type);
    }
    expect(roleGrantTypes).toEqual(expect.arrayContaining(["knowledge_network"]));
  });

  it("uses the corrected names for catalog and resource", async () => {
    await i18n.changeLanguage("zh-CN");

    expect(resourceTypeLabel("catalog")).toBe("数据目录");
    expect(resourceTypeLabel("connector_type")).toBe("连接器类型");
    expect(resourceTypeLabel("resource")).toBe("数据资源");
  });

  it("knows the vocabulary of a type only through an extension", () => {
    expect(operationsForType("tool_box")).toEqual([]);
    expect(resourceTypeLabel("tool_box")).toBe("tool_box");
  });

  it("keeps task management out of knowledge-network grants", () => {
    for (const type of [
      "concept_group",
      "object_type",
      "relation_type",
      "action_type",
      "metric",
      "risk_type",
    ]) {
      const operations = operationsForType(type).map((item) => item.key);
      expect(operations).not.toContain("authorize");
      expect(operations).not.toContain("task_manage");
    }

    expect(operationsForType("knowledge_network").map((item) => item.key)).toEqual([
      "view_detail",
      "create",
      "modify",
      "delete",
      "query_data",
      "authorize",
      "execute",
    ]);
    expect(operationsForType("action_type").map((item) => item.key)).toContain("execute");
  });

  it("offers data querying only for knowledge-network child types that declare it", () => {
    for (const type of ["object_type", "relation_type", "metric"]) {
      expect(operationsForType(type).map((item) => item.key)).toContain("query_data");
    }
    expect(operationsForType("concept_group").map((item) => item.key)).not.toContain("query_data");
    expect(operationsForType("risk_type").map((item) => item.key)).not.toContain("query_data");
  });

  it("keeps action-type grants aligned with the backend vocabulary", () => {
    expect(operationsForType("action_type").map((item) => item.key)).toEqual([
      "view_detail",
      "modify",
      "delete",
      "execute",
    ]);
  });

  it("offers action execution on a knowledge network", () => {
    expect(operationsForType("knowledge_network").map((item) => item.key)).toContain("execute");
  });

  it("takes the types an extension adds, with their prerequisites and labels", () => {
    registerExtension({
      id: "test-vocabulary",
      slots: {
        agentCypherAuthzResources: {
          resourceTypes: ["extra"],
          vocabulary: {
            objectTypes: ["extra"],
            resourceTypes: [{ type: "extra", operations: ["view", "modify"] }],
            fallbackLabels: { extra: "Extra type" },
            operationRequirements: { "extra:modify": ["view"] },
            descriptionTypes: [],
            requestOperations: {},
          },
        },
      },
    } as unknown as Parameters<typeof registerExtension>[0]);

    expect(operationsForType("extra").map((item) => item.key)).toEqual(["view", "modify"]);
    expect(operationsForType("extra").find((item) => item.key === "modify")?.requires).toEqual([
      "view",
    ]);
    expect(resourceTypeLabel("extra")).toBe("Extra type");
    expect(roleGrantResourceTypes().map((item) => item.type)).toContain("extra");
    resetExtensionsForTesting();
  });

  it("uses only bkn-safe-declared authoring prerequisites", () => {
    expect(
      operationsForType("action_type").find((item) => item.key === "execute")?.requires,
    ).toEqual([]);
    expect(
      operationsForType("catalog").find((item) => item.key === "resource_manage")?.requires,
    ).toEqual(["view_detail"]);
    for (const operation of ["modify", "delete", "authorize"]) {
      expect(
        operationsForType("knowledge_network").find((item) => item.key === operation)?.requires,
      ).toEqual(["view_detail"]);
    }
    expect(
      operationsForType("resource").find((item) => item.key === "query_data")?.requires,
    ).toEqual(["view_detail"]);
  });

  it("localizes every knowledge-network child resource type in Chinese", async () => {
    await i18n.changeLanguage("zh-CN");

    expect(resourceTypeLabel("concept_group")).toBe("概念分组");
    expect(resourceTypeLabel("object_type")).toBe("对象类");
    expect(resourceTypeLabel("relation_type")).toBe("关系类");
    expect(resourceTypeLabel("action_type")).toBe("行动类");
    expect(resourceTypeLabel("metric")).toBe("对象指标");
    expect(resourceTypeLabel("risk_type")).toBe("风险类");
  });

  it("falls back to raw keys for unknown resource and operation keys", () => {
    expect(resourceTypeLabel("unknown_resource")).toBe("unknown_resource");
    expect(operationLabel("unknown_resource", "unknown_op")).toBe("unknown_op");
  });
});
