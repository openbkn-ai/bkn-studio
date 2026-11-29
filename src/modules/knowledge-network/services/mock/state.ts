/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type {
  ConceptGroupDetail,
  ConceptGroupRelatedResourceRef,
  KnowledgeNetworkObjectTypeRecord,
  KnowledgeNetworkRecentObject,
  KnowledgeNetworkRecord,
  KnowledgeNetworkRelationTypeRecord,
  ObjectTypeDataProperty,
  ObjectTypeDataSource,
  ObjectTypeResourceField,
  ObjectTypeResourceGroup,
  ObjectTypeDetail,
  ObjectTypeLogicProperty,
  ObjectTypeSmallModel,
  RelationTypeResourceRowMapping,
  RelationTypeResourceMappingStore,
  RelationTypePropertyMapping,
} from "@/modules/knowledge-network/types/knowledge-network";
import { formatTimestamp } from "@/modules/knowledge-network/services/shared/runtime";

const mockKnowledgeNetworkOperations = [
  "view_detail",
  "query_data",
  "modify",
  "delete",
  "authorize",
  "execute",
];

/** Local Studio mock data follows the same per-instance child contract as bkn-safe. */
export const mockKnowledgeNetworkChildOperations = mockKnowledgeNetworkOperations.filter(
  (operation) => operation !== "authorize" && operation !== "execute",
);

export let mockKnowledgeNetworks: KnowledgeNetworkRecord[] = [
  {
    id: "kn-domain-risk",
    identifier: "domain_risk_network",
    operations: mockKnowledgeNetworkOperations,
    name: "领域风控知识网络",
    description: "围绕风控对象、风险关系与行动策略组织的领域业务知识网络。",
    color: "#1677ff",
    icon: "deployment-unit",
    tags: ["风控", "核心"],
    createTime: "2026-06-01 09:30:00",
    updateTime: "2026-06-04 18:20:00",
    creatorName: "Platform Admin",
    updaterName: "Knowledge Team",
    statistics: {
      objectTypesTotal: 18,
      relationTypesTotal: 12,
      actionTypesTotal: 0,
      conceptGroupsTotal: 6,
      metricsTotal: 0,
      skillsTotal: 0,
      mcpToolsTotal: 0,
      apisTotal: 0,
      functionsTotal: 0,
    },
  },
  {
    id: "kn-domain-supply",
    identifier: "domain_supply_network",
    operations: mockKnowledgeNetworkOperations,
    name: "领域供应链知识网络",
    description: "用于供应商、仓配、履约行动和经营对象指标建模的领域知识网络。",
    color: "#13c2c2",
    icon: "share-alt",
    tags: ["供应链"],
    createTime: "2026-05-28 14:12:00",
    updateTime: "2026-06-03 11:45:00",
    creatorName: "Ops Team",
    updaterName: "Ops Team",
    statistics: {
      objectTypesTotal: 11,
      relationTypesTotal: 9,
      actionTypesTotal: 0,
      conceptGroupsTotal: 4,
      metricsTotal: 0,
      skillsTotal: 0,
      mcpToolsTotal: 0,
      apisTotal: 0,
      functionsTotal: 0,
    },
  },
  {
    id: "kn-domain-customer",
    identifier: "domain_customer_network",
    operations: mockKnowledgeNetworkOperations,
    name: "领域客户知识网络",
    description: "聚焦客户主体、标签体系和营销动作的业务知识网络。",
    color: "#52c41a",
    icon: "team",
    tags: ["客户", "营销"],
    createTime: "2026-05-20 10:05:00",
    updateTime: "2026-06-02 16:00:00",
    creatorName: "Marketing Team",
    updaterName: "Marketing Team",
    statistics: {
      objectTypesTotal: 14,
      relationTypesTotal: 8,
      actionTypesTotal: 0,
      conceptGroupsTotal: 5,
      metricsTotal: 0,
      skillsTotal: 0,
      mcpToolsTotal: 0,
      apisTotal: 0,
      functionsTotal: 0,
    },
  },
];

export const mockRecentObjects: Record<string, KnowledgeNetworkRecentObject[]> = {
  "kn-domain-risk": [
    {
      id: "ot-risk-order",
      name: "风险订单",
      comment: "描述命中风控策略后的订单实体。",
      color: "#1677ff",
      icon: "database",
      tags: ["订单", "风控"],
      updateTime: "2026-06-04 17:35:00",
      updaterName: "Knowledge Team",
    },
    {
      id: "ot-risk-device",
      name: "风险设备",
      comment: "用于识别设备级别异常关联。",
      color: "#722ed1",
      icon: "hdd",
      tags: ["设备"],
      updateTime: "2026-06-04 16:12:00",
      updaterName: "Knowledge Team",
    },
  ],
  "kn-domain-supply": [
    {
      id: "ot-supplier",
      name: "供应商",
      comment: "供应链基础主体对象。",
      color: "#13c2c2",
      icon: "shop",
      tags: ["主数据"],
      updateTime: "2026-06-03 10:20:00",
      updaterName: "Ops Team",
    },
  ],
  "kn-domain-customer": [
    {
      id: "ot-customer-profile",
      name: "客户画像",
      comment: "客户标签、偏好和行为概况集合。",
      color: "#52c41a",
      icon: "user",
      tags: ["画像"],
      updateTime: "2026-06-02 15:00:00",
      updaterName: "Marketing Team",
    },
  ],
};

export const mockConceptGroups: Record<string, ConceptGroupDetail[]> = {
  "kn-domain-risk": [
    {
      id: "cg-risk-core",
      name: "核心风险主体",
      description: "风控主链路的关键对象与关系集合。",
      color: "#1677ff",
      tags: ["风控", "核心"],
      objectTypesTotal: 5,
      relationTypesTotal: 4,
      actionTypesTotal: 0,
      updateTime: "2026-06-04 17:10:00",
      updaterName: "Knowledge Team",
      objectTypes: [
        {
          id: "ot-risk-order",
          name: "风险订单",
          description: "命中风控策略后的订单实体。",
          color: "#1677ff",
          tags: ["订单"],
        },
        {
          id: "ot-risk-account",
          name: "风险账号",
          description: "风控建模中的账号基础对象。",
          color: "#0ea5e9",
          tags: ["账号"],
        },
      ],
      relationTypes: [
        {
          id: "rt-risk-bind",
          name: "绑定关联",
          description: "账号与设备的绑定关系。",
          color: "#7c3aed",
          tags: ["关联"],
        },
      ],
      actionTypes: [],
    },
    {
      id: "cg-risk-monitor",
      name: "监控告警",
      description: "围绕监控对象指标与告警动作组织的概念分组。",
      color: "#fa8c16",
      tags: ["告警"],
      objectTypesTotal: 3,
      relationTypesTotal: 2,
      actionTypesTotal: 0,
      updateTime: "2026-06-03 19:20:00",
      updaterName: "Knowledge Team",
      objectTypes: [],
      relationTypes: [],
      actionTypes: [],
    },
  ],
  "kn-domain-supply": [
    {
      id: "cg-supply-fulfillment",
      name: "履约协同",
      description: "履约、仓配与供应关系分组。",
      color: "#13c2c2",
      tags: ["履约"],
      objectTypesTotal: 4,
      relationTypesTotal: 3,
      actionTypesTotal: 0,
      updateTime: "2026-06-03 11:00:00",
      objectTypes: [],
      relationTypes: [],
      actionTypes: [],
    },
  ],
  "kn-domain-customer": [
    {
      id: "cg-customer-growth",
      name: "增长转化",
      description: "围绕客户增长和转化动作的概念分组。",
      color: "#52c41a",
      tags: ["增长"],
      objectTypesTotal: 4,
      relationTypesTotal: 2,
      actionTypesTotal: 0,
      updateTime: "2026-06-02 14:35:00",
      objectTypes: [],
      relationTypes: [],
      actionTypes: [],
    },
  ],
};

export const mockObjectTypes: Record<string, KnowledgeNetworkObjectTypeRecord[]> = {
  "kn-domain-risk": [
    {
      id: "ot-risk-order",
      name: "风险订单",
      declarations: { aliases: ["可疑订单", "风控订单"] },
      description: "触发风控策略流程的订单实体。",
      color: "#1677ff",
      icon: "database",
      tags: ["order", "risk"],
      conceptGroupIds: ["cg-risk-core"],
      conceptGroupNames: ["Core Risk Subjects"],
      hasIndex: true,
      indexStatus: { state: "available" },
      updateTime: "2026-06-04 17:35:00",
      updaterName: "Knowledge Team",
    },
    {
      id: "ot-risk-device",
      name: "风险设备",
      description: "用于识别异常关联模式的设备实体。",
      color: "#722ed1",
      icon: "hdd",
      tags: ["device"],
      conceptGroupIds: ["cg-risk-core"],
      conceptGroupNames: ["Core Risk Subjects"],
      hasIndex: false,
      indexStatus: { state: "unavailable" },
      updateTime: "2026-06-04 16:12:00",
      updaterName: "Knowledge Team",
    },
  ],
  "kn-domain-supply": [
    {
      id: "ot-supplier",
      name: "Supplier",
      description: "Core supplier master object in the supply network.",
      color: "#13c2c2",
      icon: "shop",
      tags: ["master-data"],
      conceptGroupIds: ["cg-supply-fulfillment"],
      conceptGroupNames: ["Fulfillment Coordination"],
      hasIndex: true,
      indexStatus: { state: "available" },
      updateTime: "2026-06-03 10:20:00",
      updaterName: "Ops Team",
    },
  ],
  "kn-domain-customer": [
    {
      id: "ot-customer-profile",
      name: "Customer Profile",
      description: "Unified customer profile object with tags and lifecycle signals.",
      color: "#52c41a",
      icon: "user",
      tags: ["profile"],
      conceptGroupIds: ["cg-customer-growth"],
      conceptGroupNames: ["Growth Conversion"],
      hasIndex: true,
      indexStatus: { state: "available" },
      updateTime: "2026-06-02 15:00:00",
      updaterName: "Marketing Team",
    },
  ],
};

export const mockObjectTypeDataProperties: Record<
  string,
  Record<string, ObjectTypeDataProperty[]>
> = {
  "kn-domain-risk": {
    "ot-risk-order": [
      {
        declarations: {
          aliases: ["Order number"],
          constraints: { pattern: "^RO\\d{8}$", unique: true },
        },
        displayKey: false,
        displayName: "Order ID",
        incrementalKey: false,
        name: "order_id",
        primaryKey: true,
        type: "string",
      },
      {
        displayKey: true,
        displayName: "Order Name",
        incrementalKey: false,
        name: "order_name",
        primaryKey: false,
        type: "string",
      },
      {
        displayKey: false,
        displayName: "Risk Summary",
        incrementalKey: false,
        name: "risk_summary",
        primaryKey: false,
        type: "text",
      },
      {
        displayKey: false,
        displayName: "Risk Score",
        incrementalKey: false,
        name: "risk_score",
        primaryKey: false,
        type: "double",
      },
      {
        displayKey: false,
        displayName: "Embedding",
        incrementalKey: false,
        name: "embedding",
        primaryKey: false,
        type: "vector",
      },
    ],
    "ot-risk-device": [
      {
        displayKey: false,
        displayName: "Device ID",
        incrementalKey: false,
        name: "device_id",
        primaryKey: true,
        type: "string",
      },
      {
        displayKey: true,
        displayName: "Device Name",
        incrementalKey: false,
        name: "device_name",
        primaryKey: false,
        type: "string",
      },
      {
        displayKey: false,
        displayName: "Fingerprint",
        incrementalKey: false,
        name: "fingerprint",
        primaryKey: false,
        type: "text",
      },
    ],
  },
  "kn-domain-supply": {
    "ot-supplier": [
      {
        displayKey: false,
        displayName: "Supplier ID",
        incrementalKey: false,
        name: "supplier_id",
        primaryKey: true,
        type: "string",
      },
      {
        displayKey: true,
        displayName: "Supplier Name",
        incrementalKey: false,
        name: "supplier_name",
        primaryKey: false,
        type: "string",
      },
      {
        displayKey: false,
        displayName: "Description",
        incrementalKey: false,
        name: "description",
        primaryKey: false,
        type: "text",
      },
    ],
  },
  "kn-domain-customer": {
    "ot-customer-profile": [
      {
        displayKey: false,
        displayName: "Customer ID",
        incrementalKey: false,
        name: "customer_id",
        primaryKey: true,
        type: "string",
      },
      {
        displayKey: true,
        displayName: "Customer Name",
        incrementalKey: false,
        name: "customer_name",
        primaryKey: false,
        type: "string",
      },
      {
        displayKey: false,
        displayName: "Profile Summary",
        incrementalKey: false,
        name: "profile_summary",
        primaryKey: false,
        type: "text",
      },
    ],
  },
};

export const mockObjectTypeLogicProperties: Record<
  string,
  Record<string, ObjectTypeLogicProperty[]>
> = {};

export function cloneDataProperties(properties: ObjectTypeDataProperty[]) {
  return properties.map((item) => ({
    ...item,
    declarations: item.declarations ? structuredClone(item.declarations) : undefined,
    mappedField: item.mappedField ? { ...item.mappedField } : undefined,
    maskRule: item.maskRule ? { ...item.maskRule } : undefined,
  }));
}

function isSafeMockStoreKey(value: string) {
  return value !== "__proto__" && value !== "constructor" && value !== "prototype";
}

function withoutMockStoreEntry<T>(store: Record<string, T> | undefined, key: string) {
  return store
    ? (Object.fromEntries(Object.entries(store).filter(([entryKey]) => entryKey !== key)) as Record<
        string,
        T
      >)
    : undefined;
}

export const mockObjectTypeDataSources: Record<string, Record<string, ObjectTypeDataSource>> = {
  "kn-domain-risk": {
    "ot-risk-order": { id: "dv-risk-order", name: "风险订单视图" },
  },
};

export function persistMockObjectTypeProperties(
  networkId: string,
  objectTypeId: string,
  dataProperties: ObjectTypeDataProperty[],
  logicProperties: ObjectTypeLogicProperty[],
  dataSource?: ObjectTypeDataSource,
) {
  if (!isSafeMockStoreKey(networkId) || !isSafeMockStoreKey(objectTypeId)) return;
  mockObjectTypeDataProperties[networkId] = {
    ...(mockObjectTypeDataProperties[networkId] ?? {}),
    [objectTypeId]: cloneDataProperties(dataProperties),
  };
  mockObjectTypeLogicProperties[networkId] = {
    ...(mockObjectTypeLogicProperties[networkId] ?? {}),
    [objectTypeId]: logicProperties.map((item) => ({ ...item })),
  };
  if (dataSource) {
    mockObjectTypeDataSources[networkId] = {
      ...(mockObjectTypeDataSources[networkId] ?? {}),
      [objectTypeId]: { ...dataSource },
    };
  } else if (mockObjectTypeDataSources[networkId]?.[objectTypeId]) {
    const nextSources = { ...mockObjectTypeDataSources[networkId] };
    delete nextSources[objectTypeId];
    mockObjectTypeDataSources[networkId] = nextSources;
  }
}

export function removeMockObjectTypeProperties(networkId: string, objectTypeId: string) {
  if (!isSafeMockStoreKey(networkId) || !isSafeMockStoreKey(objectTypeId)) return;
  mockObjectTypeDataProperties[networkId] =
    withoutMockStoreEntry(mockObjectTypeDataProperties[networkId], objectTypeId) ?? {};
  mockObjectTypeLogicProperties[networkId] =
    withoutMockStoreEntry(mockObjectTypeLogicProperties[networkId], objectTypeId) ?? {};
  mockObjectTypeDataSources[networkId] =
    withoutMockStoreEntry(mockObjectTypeDataSources[networkId], objectTypeId) ?? {};
}

export const mockObjectTypeSmallModels: ObjectTypeSmallModel[] = [
  {
    batchSize: 32,
    embeddingDim: 768,
    label: "Embedding V1",
    maxTokens: 512,
    value: "sm-embedding-v1",
  },
  {
    batchSize: 16,
    embeddingDim: 1024,
    label: "Embedding V2",
    maxTokens: 1024,
    value: "sm-embedding-v2",
  },
];

export const mockObjectTypeResourceGroups: Record<string, ObjectTypeResourceGroup[]> = {
  "kn-domain-risk": [
    { id: "source-type:mysql", name: "MySQL", selectable: false, type: "mysql" },
    { id: "ds-mysql", name: "order_platform", parentId: "source-type:mysql", type: "mysql" },
    { id: "source-type:index_base", name: "Index Base", selectable: false, type: "index_base" },
    { id: "ds-index", name: "索引库", parentId: "source-type:index_base", type: "index_base" },
  ],
  "kn-domain-supply": [
    { id: "source-type:mysql", name: "MySQL", selectable: false, type: "mysql" },
    { id: "ds-mysql", name: "supply_platform", parentId: "source-type:mysql", type: "mysql" },
  ],
  "kn-domain-customer": [
    { id: "source-type:index_base", name: "Index Base", selectable: false, type: "index_base" },
    { id: "ds-index", name: "索引库", parentId: "source-type:index_base", type: "index_base" },
  ],
};

export const mockObjectTypeResources: Record<string, ObjectTypeDataSource[]> = {
  "kn-domain-risk": [
    { dataSourceId: "ds-mysql", id: "dv-risk-order", name: "风险订单视图" },
    { dataSourceId: "ds-mysql", id: "dv-risk-device", name: "风险设备视图" },
    { dataSourceId: "ds-mysql", id: "dv-risk-payment", name: "付款表" },
    { dataSourceId: "ds-mysql", id: "dv-risk-product", name: "商品表" },
    { dataSourceId: "ds-index", id: "dv-risk-order-detail", name: "订单明细表" },
  ],
  "kn-domain-supply": [{ dataSourceId: "ds-mysql", id: "dv-supplier", name: "Supplier View" }],
  "kn-domain-customer": [{ dataSourceId: "ds-index", id: "dv-customer", name: "Customer View" }],
};

export const mockObjectTypeResourcePreviewRows: Record<
  string,
  Record<string, Array<Record<string, string | number>>>
> = {
  "kn-domain-risk": {
    "dv-risk-order": [
      {
        order_id: "1",
        order_name: "ORD-202401",
        risk_level: 3,
        updated_at: "2024-01-15 10:30:00",
      },
      {
        order_id: "2",
        order_name: "ORD-202402",
        risk_level: 2,
        updated_at: "2024-01-16 11:20:00",
      },
      {
        order_id: "3",
        order_name: "ORD-202403",
        risk_level: 4,
        updated_at: "2024-01-17 09:15:00",
      },
    ],
    "dv-risk-device": [
      {
        device_id: "d-001",
        device_name: "Device A",
        risk_score: 0.82,
      },
      {
        device_id: "d-002",
        device_name: "Device B",
        risk_score: 0.61,
      },
    ],
  },
};

export const mockObjectTypeResourceFields: Record<
  string,
  Record<string, ObjectTypeResourceField[]>
> = {
  "kn-domain-risk": {
    "dv-risk-order": [
      { displayName: "订单 ID", name: "order_id", type: "string" },
      { displayName: "订单名称", name: "order_name", type: "string" },
      { displayName: "风险等级", name: "risk_level", type: "integer" },
      { displayName: "更新时间", name: "updated_at", type: "string" },
    ],
    "dv-risk-device": [
      { displayName: "设备 ID", name: "device_id", type: "string" },
      { displayName: "设备名称", name: "device_name", type: "string" },
      { displayName: "风险评分", name: "risk_score", type: "double" },
    ],
    "dv-risk-payment": [
      { displayName: "付款单号", name: "payment_no", type: "string" },
      { displayName: "付款金额", name: "amount", type: "double" },
      { displayName: "付款时间", name: "paid_at", type: "string" },
    ],
    "dv-risk-product": [
      { displayName: "商品 ID", name: "product_id", type: "string" },
      { displayName: "商品名称", name: "product_name", type: "string" },
    ],
    "dv-risk-order-detail": [
      { displayName: "明细 ID", name: "detail_id", type: "string" },
      { displayName: "订单 ID", name: "order_id", type: "string" },
      { displayName: "数量", name: "quantity", type: "integer" },
    ],
  },
  "kn-domain-supply": {
    "dv-supplier": [
      { displayName: "Supplier ID", name: "supplier_id", type: "string" },
      { displayName: "Supplier Name", name: "supplier_name", type: "string" },
    ],
  },
  "kn-domain-customer": {
    "dv-customer": [
      { displayName: "Customer ID", name: "customer_id", type: "string" },
      { displayName: "Customer Name", name: "customer_name", type: "string" },
    ],
  },
};

export const mockRelationTypes: Record<string, KnowledgeNetworkRelationTypeRecord[]> = {
  "kn-domain-risk": [
    {
      definitionDeclarations: { aliases: ["风险绑定"] },
      id: "rt-risk-bind",
      name: "Bind Relation",
      description: "Association between a risk account and a device.",
      color: "#7c3aed",
      mappingMode: "direct",
      sourceObjectTypeId: "ot-risk-order",
      sourceObjectTypeName: "Risk Order",
      targetObjectTypeId: "ot-risk-device",
      targetObjectTypeName: "Risk Device",
      tags: ["association"],
      updateTime: "2026-06-04 15:20:00",
      updaterName: "Knowledge Team",
      declarations: {
        cardinality: "many_to_one",
        requiredEnds: ["source"],
        reverseName: "Bound Orders",
        verification: "confirmed",
      },
    },
    {
      id: "rt-risk-bind-by-ip",
      name: "Bind Relation by IP",
      description: "Matches an order without a device ID to the device it was placed from, by IP.",
      color: "#7c3aed",
      mappingMode: "direct",
      sourceObjectTypeId: "ot-risk-order",
      sourceObjectTypeName: "Risk Order",
      targetObjectTypeId: "ot-risk-device",
      targetObjectTypeName: "Risk Device",
      tags: ["association"],
      updateTime: "2026-06-04 15:30:00",
      updaterName: "Knowledge Team",
      declarations: {
        cardinality: "many_to_one",
        fallbackFor: "rt-risk-bind",
        importance: "secondary",
        verification: "unconfirmed",
      },
    },
  ],
  "kn-domain-supply": [
    {
      id: "rt-supply-service",
      name: "Service Relation",
      description: "Supplier serves a fulfillment node.",
      color: "#08979c",
      mappingMode: "resource",
      sourceObjectTypeId: "ot-supplier",
      sourceObjectTypeName: "Supplier",
      targetObjectTypeId: "ot-supplier",
      targetObjectTypeName: "Supplier",
      tags: ["fulfillment"],
      updateTime: "2026-06-03 09:10:00",
      updaterName: "Ops Team",
    },
  ],
  "kn-domain-customer": [],
};

export const mockRelationTypeMappings: Record<
  string,
  Record<string, RelationTypePropertyMapping[]>
> = {
  "kn-domain-risk": {
    "rt-risk-bind": [
      {
        sourcePropertyName: "order_id",
        targetPropertyName: "device_id",
      },
    ],
    "rt-risk-bind-by-ip": [
      {
        sourcePropertyName: "order_ip",
        targetPropertyName: "device_ip",
      },
    ],
  },
};

export const mockRelationTypeResourceMappings: Record<
  string,
  Record<string, RelationTypeResourceMappingStore>
> = {
  "kn-domain-supply": {
    "rt-supply-service": {
      backingDataSourceId: "dv-supplier",
      backingDataSourceName: "Supplier View",
      resourceMappings: [
        {
          resourceSourcePropertyName: "supplier_id",
          resourceTargetPropertyName: "supplier_name",
          sourceObjectPropertyName: "supplier_id",
          targetObjectPropertyName: "supplier_name",
        },
      ],
    },
  },
};

export function cloneRelationTypeResourceMappings(
  mappings: RelationTypeResourceRowMapping[],
): RelationTypeResourceRowMapping[] {
  return mappings.map((item) => ({ ...item }));
}

export function persistMockRelationTypeResourceMappings(
  networkId: string,
  relationTypeId: string,
  store: RelationTypeResourceMappingStore,
) {
  if (!isSafeMockStoreKey(networkId) || !isSafeMockStoreKey(relationTypeId)) return;
  mockRelationTypeResourceMappings[networkId] = {
    ...(mockRelationTypeResourceMappings[networkId] ?? {}),
    [relationTypeId]: {
      ...(store.relationProperties !== undefined
        ? { relationProperties: structuredClone(store.relationProperties) }
        : {}),
      backingDataSourceId: store.backingDataSourceId,
      backingDataSourceName: store.backingDataSourceName,
      resourceMappings: cloneRelationTypeResourceMappings(store.resourceMappings),
    },
  };
}

export function removeMockRelationTypeResourceMappings(networkId: string, relationTypeId: string) {
  if (!isSafeMockStoreKey(networkId) || !isSafeMockStoreKey(relationTypeId)) return;
  mockRelationTypeResourceMappings[networkId] =
    withoutMockStoreEntry(mockRelationTypeResourceMappings[networkId], relationTypeId) ?? {};
}

export function cloneRelationTypePropertyMappings(
  mappings: RelationTypePropertyMapping[],
): RelationTypePropertyMapping[] {
  return mappings.map((item) => ({ ...item }));
}

export function persistMockRelationTypeMappings(
  networkId: string,
  relationTypeId: string,
  propertyMappings: RelationTypePropertyMapping[],
) {
  if (!isSafeMockStoreKey(networkId) || !isSafeMockStoreKey(relationTypeId)) return;
  mockRelationTypeMappings[networkId] = {
    ...(mockRelationTypeMappings[networkId] ?? {}),
    [relationTypeId]: cloneRelationTypePropertyMappings(propertyMappings),
  };
}

export function removeMockRelationTypeMappings(networkId: string, relationTypeId: string) {
  if (!isSafeMockStoreKey(networkId) || !isSafeMockStoreKey(relationTypeId)) return;
  mockRelationTypeMappings[networkId] =
    withoutMockStoreEntry(mockRelationTypeMappings[networkId], relationTypeId) ?? {};
}

export function syncKnowledgeNetworkStatistics(networkId: string) {
  const objectTypeCount = (mockObjectTypes[networkId] ?? []).length;
  const conceptGroupCount = (mockConceptGroups[networkId] ?? []).length;
  const relationTypeCount = (mockRelationTypes[networkId] ?? []).length;

  mockKnowledgeNetworks = mockKnowledgeNetworks.map((item) =>
    item.id === networkId
      ? {
          ...item,
          updateTime: formatTimestamp(Date.now()),
          updaterName: "Local Admin",
          statistics: {
            ...item.statistics,
            conceptGroupsTotal: conceptGroupCount,
            objectTypesTotal: objectTypeCount,
            relationTypesTotal: relationTypeCount,
          },
        }
      : item,
  );
}

function buildConceptGroupObjectTypeRef(
  networkId: string,
  objectTypeId?: string,
): ConceptGroupRelatedResourceRef | undefined {
  if (!objectTypeId) {
    return undefined;
  }

  const objectType = (mockObjectTypes[networkId] ?? []).find((item) => item.id === objectTypeId);
  if (!objectType) {
    return undefined;
  }

  return {
    color: objectType.color,
    icon: objectType.icon,
    id: objectType.id,
    name: objectType.name,
  };
}

export function enrichConceptGroupDetail(
  networkId: string,
  group: ConceptGroupDetail,
): ConceptGroupDetail {
  const relationTypes = mockRelationTypes[networkId] ?? [];
  const objectTypes = mockObjectTypes[networkId] ?? [];

  return {
    ...group,
    objectTypes: group.objectTypes.map((item) => {
      const record = objectTypes.find((entry) => entry.id === item.id);
      return {
        ...item,
        color: record?.color ?? item.color,
        description: record?.description ?? item.description,
        icon: record?.icon ?? item.icon,
        tags: record?.tags ?? item.tags,
      };
    }),
    relationTypes: group.relationTypes.map((item) => {
      const record = relationTypes.find((entry) => entry.id === item.id);
      return {
        ...item,
        sourceObjectType: buildConceptGroupObjectTypeRef(networkId, record?.sourceObjectTypeId),
        targetObjectType: buildConceptGroupObjectTypeRef(networkId, record?.targetObjectTypeId),
      };
    }),
  };
}

export function syncMockConceptGroups(networkId: string) {
  const objectTypes = mockObjectTypes[networkId] ?? [];

  mockConceptGroups[networkId] = (mockConceptGroups[networkId] ?? []).map((group) => {
    const relatedObjectTypes = objectTypes.filter((item) =>
      item.conceptGroupIds.includes(group.id),
    );

    const nextGroup: ConceptGroupDetail = {
      ...group,
      objectTypes: relatedObjectTypes.map((item) => ({
        id: item.id,
        name: item.name,
        description: item.description,
        color: item.color,
        icon: item.icon,
        tags: item.tags,
      })),
      objectTypesTotal: relatedObjectTypes.length,
      relationTypesTotal: group.relationTypes.length,
      actionTypesTotal: group.actionTypes.length,
    };

    return enrichConceptGroupDetail(networkId, nextGroup);
  });
}

export function buildMockObjectTypeDetail(
  networkId: string,
  objectTypeId: string,
): ObjectTypeDetail | null {
  const record = (mockObjectTypes[networkId] ?? []).find((item) => item.id === objectTypeId);

  if (!record) {
    return null;
  }

  const properties = cloneDataProperties(
    mockObjectTypeDataProperties[networkId]?.[objectTypeId] ?? [],
  );
  const logicProperties = (mockObjectTypeLogicProperties[networkId]?.[objectTypeId] ?? []).map(
    (item) => ({ ...item }),
  );
  const primaryKeys = properties.filter((item) => item.primaryKey).map((item) => item.name);
  const displayKey = properties.find((item) => item.displayKey)?.name ?? "";

  return {
    ...record,
    operations: record.operations ?? mockKnowledgeNetworkChildOperations,
    dataProperties: properties,
    dataSource: mockObjectTypeDataSources[networkId]?.[objectTypeId],
    displayKey,
    incrementalKey: "",
    logicProperties,
    primaryKeys,
  };
}

export function replaceMockKnowledgeNetworks(next: KnowledgeNetworkRecord[]) {
  mockKnowledgeNetworks.splice(0, mockKnowledgeNetworks.length, ...next);
}
