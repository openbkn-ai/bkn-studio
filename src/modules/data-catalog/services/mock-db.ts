/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { canEnableFieldFiltering } from "@/modules/data-catalog/lib/field-filterability";
import type {
  BuildTask,
  CatalogResource,
  CatalogDiscoverRecord,
  ResourceSchemaField,
} from "@/modules/data-catalog/types/data-catalog";
import { formatDateTimeYmdHms } from "@/framework/i18n/format";
import { canonicalNumberLiteralJSON } from "@/framework/request/precision-safe-json";
import { apiResourceMockSummary, mockApiResourceFixtures } from "./api-resource-mock-data";
import type { ApiResource, ApiResourceResult } from "../types/api-resource";

/**
 * Shared mock storage for data resources, build tasks, and discovery records. It models SDK behavior:
 * batch tasks advance through synced/vectorized counts, streaming tasks become persistent listeners
 * after catching up with existing data, and services pause listeners when connections are disabled.
 */

const listeners = new Set<() => void>();

export function subscribeMockDb(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function emit() {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch (error) {
      console.error(error);
    }
  });
}

const SLUG_ALPHABET = "0123456789abcdefghijklmnopqrstuv";

export function mockSlug(length = 20) {
  let value = "";
  for (let index = 0; index < length; index += 1) {
    value += SLUG_ALPHABET[Math.floor(Math.random() * SLUG_ALPHABET.length)];
  }
  return value;
}

export function formatMockTimestamp(value: number) {
  return formatDateTimeYmdHms(value);
}

export function mockIndexConfigSnapshot(resource: CatalogResource): string {
  return canonicalNumberLiteralJSON({
    indexConfig: resource.indexConfig,
    schema: resource.schema.map(
      ({ name, type, originalName, originalType, attributes, features }) => ({
        name,
        type,
        originalName,
        originalType,
        attributes,
        features: (features ?? [])
          .map(({ name, featureType, refProperty, config }) =>
            canonicalNumberLiteralJSON({ name, featureType, refProperty, config }),
          )
          .sort(),
      }),
    ),
  });
}

const now = Date.now();
const minutesAgo = (minutes: number) => now - minutes * 60_000;
const daysAgo = (days: number) => now - days * 86_400_000;

// Mock responses supply Vega's effective defaults; live responses remain authoritative.
export function withMockFilterability(schema: ResourceSchemaField[]): ResourceSchemaField[] {
  return schema.map((field) => ({
    ...field,
    filterable: field.filterable ?? canEnableFieldFiltering(field.type),
  }));
}

function makeResource(
  input: Omit<
    CatalogResource,
    "columnCount" | "enabled" | "localIndexStatus" | "operations" | "updateTime"
  > &
    Partial<Pick<CatalogResource, "enabled" | "localIndexStatus" | "operations">>,
): CatalogResource {
  const sourceMetadata =
    input.category === "dataset"
      ? undefined
      : input.category === "logical_view"
        ? input.sourceMetadata
        : {
            foreignKeyCount: 0,
            indexCount: 0,
            objectType: "table",
            originalDescription: input.description,
            originalName: input.sourceIdentifier,
            ...input.sourceMetadata,
          };

  return {
    ...input,
    schema: withMockFilterability(input.schema),
    columnCount: input.schema.length,
    enabled: input.enabled ?? true,
    localIndexStatus: input.localIndexStatus ?? "unavailable",
    operations: input.operations ?? ["view_detail", "query_data", "delete"],
    sourceMetadata,
    updateTime: formatMockTimestamp(input.expectedUpdateTime),
  };
}

export const mockQuerySourceRows: Record<string, unknown>[] = [
  { id: 1, content: "alpha excluded", label: "a", eligible: false },
  { id: 2, content: "beta excluded", label: "b", eligible: false },
  { id: 3, content: "alpha excluded", label: "c", eligible: false },
  { id: 4, content: null, label: "d", eligible: true },
  { id: 5, content: "alpha searchable", label: "e", eligible: true },
  { id: 6, content: "beta searchable", label: "f", eligible: true },
];

const querySourceDemoFields: ResourceSchemaField[] = [
  { name: "id", displayName: "记录 ID", type: "integer", description: "源记录编号" },
  {
    name: "content",
    displayName: "内容",
    type: "text",
    description: "含 NULL 和全文检索样例内容",
    features: [
      { featureType: "keyword" },
      { featureType: "fulltext", config: { analyzer: "standard" } },
    ],
  },
  { name: "label", displayName: "标签", type: "string", description: "记录标签" },
  {
    name: "eligible",
    displayName: "符合条件",
    type: "boolean",
    description: "视图固定过滤使用的未公开字段",
  },
];
const querySourceDemoSchema = querySourceDemoFields.map((field) => ({
  ...field,
  originalName: field.name,
  originalType: field.type,
  originalDescription: field.description ?? "",
}));
const querySourceFixedFilter = { field: "eligible", operation: "==", value: true };
const querySourceFulltextFilter = {
  operation: "and",
  sub_conditions: [
    querySourceFixedFilter,
    { field: "content", operation: "match", value: "alpha" },
  ],
};

// Known index hits for this exact saved filter, not a simulated full-text engine.
export const mockQuerySourceFulltext = {
  fixedFilterJSON: JSON.stringify(querySourceFulltextFilter),
  rowIds: [5],
};

const querySourceDemoTables = [
  { id: "res-query-source-table", name: "query_source_demo", indexed: true },
  { id: "res-query-source-unindexed-table", name: "query_source_no_index_demo", indexed: false },
].map(({ id, name, indexed }) =>
  makeResource({
    id,
    name,
    catalogId: "cat-001",
    category: "table",
    sourceIdentifier: `crm_core.${name}`,
    description: "查询通道验收源表：六条记录，eligible=true 的记录为 4、5、6。",
    tags: ["demo", "query-source"],
    status: "active",
    lastDiscoverStatus: "unchanged",
    localIndexName: indexed ? "idx_query_source_demo" : undefined,
    localIndexStatus: indexed ? "available" : "unavailable",
    schema: querySourceDemoSchema.map((field) => ({ ...field })),
    rowCount: mockQuerySourceRows.length,
    expectedUpdateTime: minutesAgo(1),
  }),
);

const querySourceDemoViews = [
  {
    id: "res-query-source-switch-view",
    name: "query_source_switch_view",
    source: querySourceDemoTables[0],
    filterCondition: querySourceFixedFilter,
    rowCount: 3,
    description:
      "支持索引与源查询切换；固定过滤保留记录 4、5、6，可追加 record_id=4 核对 NULL 与标签 d。",
  },
  {
    id: "res-query-source-fulltext-view",
    name: "query_source_fulltext_view",
    source: querySourceDemoTables[0],
    filterCondition: querySourceFulltextFilter,
    rowCount: 1,
    description: "固定过滤依赖全文索引，源查询开关禁用；预置索引命中记录 5。",
  },
  {
    id: "res-query-source-no-index-view",
    name: "query_source_no_index_view",
    source: querySourceDemoTables[1],
    filterCondition: querySourceFixedFilter,
    rowCount: 3,
    description: "源表未建索引，保留记录 4、5、6；原始数据查询选项禁用，提示当前已直接查询源数据。",
  },
].map(({ id, name, source, filterCondition, rowCount, description }) =>
  makeResource({
    id,
    name,
    catalogId: "cat-001",
    category: "logical_view",
    logicalType: "derived",
    sourceIdentifier: id,
    sourceMetadata: {
      sourceCategory: "table",
      objectType: "table",
      originalName: source.sourceIdentifier,
    },
    logicalViewDefinition: { sourceResourceId: source.id, filterCondition },
    description,
    tags: ["demo", "query-source"],
    status: "active",
    rowCount,
    schema: querySourceDemoSchema
      .filter((field) => field.name !== "eligible")
      .map((field) => ({
        ...field,
        name: field.name === "id" ? "record_id" : field.name,
      })),
    expectedUpdateTime: minutesAgo(1),
  }),
);

const [querySourceDemo, querySourceNoIndexDemo] = querySourceDemoTables;
const querySourceUnionSchema = querySourceDemoSchema
  .filter(({ name }) => name !== "eligible")
  .map(
    ({
      name,
      type,
      displayName,
      description,
      originalName,
      originalType,
      originalDescription,
    }) => ({
      name,
      type,
      displayName,
      description,
      originalName,
      originalType,
      originalDescription,
    }),
  );
const querySourceCompositeViews = [
  makeResource({
    id: "res-query-source-left-join",
    name: "query_source_left_join",
    catalogId: querySourceDemo.catalogId,
    category: "logical_view",
    logicalType: "composite",
    sourceIdentifier: "res-query-source-left-join",
    logicalViewDefinition: {
      composite: {
        id: "query_source_left_join",
        type: "left_join",
        left: {
          id: "left_source",
          type: "resource",
          resource_id: querySourceDemo.id,
          columns: [
            { source_field: "id", output_field: "record_id" },
            { source_field: "content", output_field: "source_content" },
          ],
        },
        right: {
          id: "right_source",
          type: "resource",
          resource_id: querySourceNoIndexDemo.id,
          columns: [
            { source_field: "id", output_field: "matched_id" },
            { source_field: "label", output_field: "matched_label" },
          ],
          filter_condition: querySourceFixedFilter,
        },
        on: [{ left_field: "id", right_field: "id" }],
      },
    },
    sourceResources: [querySourceDemo, querySourceNoIndexDemo].map(({ id, name }) => ({
      id,
      name,
    })),
    description: "左连接样例。右侧仅保留 eligible=true 的记录，左侧 6 条记录中有 3 条未匹配。",
    tags: ["demo", "composite"],
    status: "active",
    operations: ["view_detail", "query_data", "modify", "delete"],
    schema: [
      {
        name: "record_id",
        type: "integer",
        displayName: "记录 ID",
        description: "左侧记录编号",
        originalName: "id",
        originalType: "integer",
        originalDescription: "源记录编号",
      },
      {
        name: "source_content",
        type: "text",
        displayName: "来源内容",
        description: "左侧记录内容",
        originalName: "content",
        originalType: "text",
        originalDescription: "含 NULL 和全文检索样例内容",
      },
      {
        name: "matched_id",
        type: "integer",
        displayName: "匹配记录 ID",
        description: "匹配的右侧记录编号",
        originalName: "id",
        originalType: "integer",
        originalDescription: "源记录编号",
      },
      {
        name: "matched_label",
        type: "string",
        displayName: "匹配标签",
        description: "匹配的右侧记录标签",
        originalName: "label",
        originalType: "string",
        originalDescription: "记录标签",
      },
    ],
    rowCount: mockQuerySourceRows.length,
    expectedUpdateTime: minutesAgo(1),
  }),
  ...(["union", "union_all"] as const).map((type) => {
    const id = `res-query-source-${type.replace("_", "-")}`;
    const name = `query_source_${type}`;
    return makeResource({
      id,
      name,
      catalogId: querySourceDemo.catalogId,
      category: "logical_view",
      logicalType: "composite",
      sourceIdentifier: id,
      logicalViewDefinition: {
        composite: {
          id: name,
          type,
          inputs: [querySourceDemo, querySourceNoIndexDemo].map((source, index) => ({
            id: `source_${index + 1}`,
            type: "resource",
            resource_id: source.id,
            columns: querySourceUnionSchema.map(({ name }) => ({
              source_field: name,
              output_field: name,
            })),
          })),
        },
      },
      sourceResources: [querySourceDemo, querySourceNoIndexDemo].map(({ id, name }) => ({
        id,
        name,
      })),
      description:
        type === "union"
          ? "合并去重样例。两张来源表各有 6 条相同记录，合并后保留 6 条。"
          : "保留重复行的合并样例。两张来源表各有 6 条相同记录，合并后返回 12 条。",
      tags: ["demo", "composite"],
      status: "active",
      operations: ["view_detail", "query_data", "modify", "delete"],
      schema: querySourceUnionSchema,
      rowCount: mockQuerySourceRows.length * (type === "union_all" ? 2 : 1),
      expectedUpdateTime: minutesAgo(1),
    });
  }),
];

const filterDemoSchema: ResourceSchemaField[] = [
  { name: "id", displayName: "订单ID", type: "integer" },
  { name: "order_code", displayName: "订单编号", type: "string" },
  { name: "status", displayName: "订单状态", type: "integer" },
  { name: "begin_time", displayName: "开始时间", type: "datetime" },
  { name: "end_time", displayName: "结束时间", type: "datetime" },
].map((field) => ({
  ...field,
  originalName: field.name,
  originalType: field.type,
  description: field.displayName,
  originalDescription: field.displayName,
}));

const filterDemoCondition = {
  operation: "and",
  sub_conditions: [
    { field: "status", operation: "not_null" },
    { field: "status", operation: "!=", value_from: "const", value: -1 },
    {
      operation: "or",
      sub_conditions: [
        { field: "begin_time", operation: "null" },
        { field: "end_time", operation: "null" },
        { field: "begin_time", operation: "<=", value_from: "field", value: "end_time" },
      ],
    },
  ],
};

const filterDemoResources = [
  makeResource({
    id: "res-filter-orders",
    catalogId: "cat-001",
    name: "filter_demo_orders",
    category: "table",
    sourceIdentifier: "crm_core.filter_demo_orders",
    description: "过滤条件演示源表，含订单状态与开始、结束时间。",
    schema: filterDemoSchema,
    tags: ["demo", "filter"],
    status: "active",
    rowCount: 9,
    expectedUpdateTime: minutesAgo(1),
  }),
  ...[
    {
      id: "res-filter-compatible-view",
      name: "filter_compatible_view",
      description: "兼容条件示例：空值判断、时间字段比较与嵌套 AND/OR 均可展示和编辑。",
      filterCondition: filterDemoCondition,
    },
    {
      id: "res-filter-incompatible-view",
      name: "filter_incompatible_nodes",
      description:
        "局部不兼容示例：嵌套组保留正常条件，旧式空字符串条件与高级操作显示 JSON，需手动删除后保存。预览在条件修正前会报不支持。",
      filterCondition: {
        operation: "and",
        sub_conditions: [
          ...filterDemoCondition.sub_conditions,
          {
            operation: "or",
            sub_conditions: [
              { field: "status", operation: ">=", value: 0 },
              { field: "order_code", operation: "empty" },
              {
                field: "order_code",
                operation: "multi_match",
                value: "ORD",
                fields: ["order_code"],
              },
            ],
          },
        ],
      },
    },
    {
      id: "res-filter-incompatible-root-view",
      name: "filter_incompatible_group",
      description:
        "整组不兼容示例：额外参数使根组无法编辑，完整 JSON 可查看，必须手动删除该组后才能保存。",
      filterCondition: { ...filterDemoCondition, extra_parameter: "mock-incompatible-group" },
    },
  ].map(({ id, name, description, filterCondition }) =>
    makeResource({
      id,
      catalogId: "cat-001",
      name,
      description,
      category: "logical_view",
      logicalType: "derived",
      sourceIdentifier: id,
      sourceMetadata: {
        sourceCategory: "table",
        objectType: "table",
        originalName: "crm_core.filter_demo_orders",
      },
      logicalViewDefinition: { sourceResourceId: "res-filter-orders", filterCondition },
      schema: filterDemoSchema.map((field) => ({ ...field })),
      tags: ["demo", "filter"],
      status: "active",
      rowCount: 9,
      expectedUpdateTime: minutesAgo(1),
    }),
  ),
];

export const mockResources: CatalogResource[] = [
  ...filterDemoResources,
  makeResource({
    id: "res-customers",
    operations: ["view_detail", "query_data", "modify", "delete"],
    catalogId: "cat-001",
    name: "customers",
    category: "table",
    schemaName: "customer_center",
    sourceIdentifier: "crm_core.customers",
    description: "客户主数据表,含联系方式与生命周期状态。",
    sourceMetadata: {
      primaryKeys: ["customer_id"],
    },
    tags: ["crm", "core"],
    creatorName: "Platform Admin",
    createTime: formatMockTimestamp(daysAgo(28)),
    updaterName: "Data Steward",
    lastDiscoverStatus: "updated",
    localIndexName: "idx_customers_v3",
    localIndexStatus: "available",
    status: "active",
    schema: [
      {
        name: "customer_id",
        displayName: "客户ID",
        description: "客户唯一标识",
        type: "integer",
        originalName: "customer_id",
        originalType: "bigint",
        originalDescription: "客户唯一标识",
        features: [{ featureType: "keyword" }],
      },
      {
        name: "name",
        displayName: "客户名称",
        description: "客户显示名称",
        type: "string",
        originalName: "name",
        originalType: "varchar(128)",
        originalDescription: "客户显示名称",
        features: [{ featureType: "fulltext", config: { analyzer: "ik_max_word" } }],
      },
      {
        name: "segment",
        displayName: "客户分层",
        description: "",
        type: "string",
        originalName: "segment",
        originalType: "varchar(32)",
        originalDescription: "",
      },
      {
        name: "profile_text",
        displayName: "客户画像",
        description: "结构化画像文本，供检索与向量化",
        type: "text",
        originalName: "profile_text",
        originalType: "text",
        originalDescription: "结构化画像文本，供检索与向量化",
        features: [
          { featureType: "fulltext", config: { analyzer: "ik_max_word" } },
          { featureType: "vector", config: { embedding_model: "sm-1" } },
        ],
      },
      {
        name: "updated_at",
        displayName: "更新时间",
        description: "",
        type: "datetime",
        originalName: "updated_at",
        originalType: "datetime",
        originalDescription: "",
      },
      {
        name: "attachment_blob",
        displayName: "附件原始数据",
        description: "未索引的二进制附件内容",
        type: "binary",
        originalName: "attachment_blob",
        originalType: "bytea",
        originalDescription: "未索引的二进制附件内容",
      },
      {
        name: "legacy_profile",
        displayName: "遗留画像",
        description: "无法转换的遗留数据库类型",
        type: "other",
        originalName: "legacy_profile",
        originalType: "legacy_profile",
        originalDescription: "无法转换的遗留数据库类型",
      },
    ],
    indexConfig: {
      primaryKeyFields: ["customer_id"],
      incrementalFields: ["updated_at"],
      defaultFulltextAnalyzer: "ik_max_word",
      defaultEmbeddingModel: "sm-1",
    },
    rowCount: 182_340,
    expectedUpdateTime: minutesAgo(42),
  }),
  makeResource({
    id: "res-orders",
    catalogId: "cat-001",
    name: "orders",
    category: "table",
    schemaName: "customer_center",
    sourceIdentifier: "crm_core.orders",
    description: "订单事实表。",
    sourceMetadata: {
      primaryKeys: ["order_id"],
    },
    tags: ["crm", "orders"],
    creatorName: "Platform Admin",
    createTime: formatMockTimestamp(daysAgo(26)),
    updaterName: "Data Steward",
    lastDiscoverStatus: "unchanged",
    status: "active",
    schema: [
      {
        name: "order_id",
        displayName: "订单ID",
        description: "",
        type: "integer",
        originalName: "order_id",
        originalType: "bigint",
        originalDescription: "",
      },
      {
        name: "customer_id",
        displayName: "客户ID",
        description: "",
        type: "integer",
        originalName: "customer_id",
        originalType: "bigint",
        originalDescription: "",
      },
      {
        name: "item_summary",
        displayName: "订单摘要",
        description: "",
        type: "text",
        originalName: "item_summary",
        originalType: "text",
        originalDescription: "",
      },
      {
        name: "amount",
        displayName: "订单金额",
        description: "",
        type: "decimal",
        originalName: "amount",
        originalType: "decimal(18,2)",
        originalDescription: "",
      },
      {
        name: "created_at",
        displayName: "创建时间",
        description: "",
        type: "datetime",
        originalName: "created_at",
        originalType: "datetime",
        originalDescription: "",
      },
    ],
    rowCount: 96_120,
    expectedUpdateTime: minutesAgo(18),
  }),
  makeResource({
    id: "res-high-value-orders-view",
    catalogId: "cat-001",
    name: "high_value_orders",
    category: "logical_view",
    logicalType: "derived",
    sourceIdentifier: "res-high-value-orders-view",
    sourceMetadata: {
      sourceCategory: "table",
      objectType: "table",
      originalName: "crm_core.orders",
    },
    logicalViewDefinition: {
      sourceResourceId: "res-orders",
      filterCondition: {
        operation: "and",
        sub_conditions: [
          { field: "amount", operation: ">", value: 1000 },
          {
            operation: "or",
            sub_conditions: [
              { field: "customer_id", operation: "==", value: 101 },
              { field: "customer_id", operation: "==", value: 102 },
            ],
          },
        ],
      },
    },
    description: "高价值客户订单视图，筛选指定客户且金额大于 1000 的订单。",
    tags: ["crm", "orders", "high-value"],
    creatorName: "Data Steward",
    createTime: formatMockTimestamp(daysAgo(3)),
    updaterName: "Data Steward",
    status: "active",
    operations: ["view_detail", "query_data", "delete"],
    schema: [
      {
        name: "order_id",
        displayName: "订单ID",
        description: "订单唯一标识",
        type: "integer",
        originalName: "order_id",
        originalType: "bigint",
        originalDescription: "",
      },
      {
        name: "customer_id",
        displayName: "客户ID",
        description: "客户唯一标识",
        type: "integer",
        originalName: "customer_id",
        originalType: "bigint",
        originalDescription: "",
      },
      {
        name: "amount",
        displayName: "订单金额",
        description: "订单金额",
        type: "decimal",
        originalName: "amount",
        originalType: "decimal(18,2)",
        originalDescription: "",
      },
      {
        name: "created_at",
        displayName: "创建时间",
        description: "订单创建时间",
        type: "datetime",
        originalName: "created_at",
        originalType: "datetime",
        originalDescription: "",
      },
    ],
    rowCount: 256,
    expectedUpdateTime: minutesAgo(9),
  }),
  makeResource({
    id: "res-orders-with-customer-sql",
    catalogId: "cat-001",
    name: "orders_with_customer_sql",
    category: "logical_view",
    logicalType: "query",
    sourceIdentifier: "res-orders-with-customer-sql",
    logicalViewDefinition: {
      queryFormat: "sql",
      query: [
        "SELECT o.order_id, c.name AS customer_name, o.amount",
        "FROM {{res-orders}} AS o",
        "LEFT JOIN {{res-customers}} AS c ON o.customer_id = c.customer_id",
      ].join("\n"),
    },
    sourceResources: [
      { id: "res-orders", name: "orders" },
      { id: "res-customers", name: "customers" },
    ],
    description: "SQL 查询视图界面样例。输出字段和数据样例由 Mock 提供。",
    tags: ["demo", "sql"],
    status: "active",
    operations: ["view_detail", "query_data", "modify", "delete"],
    schema: [
      { name: "order_id", displayName: "订单 ID", type: "integer", originalType: "bigint" },
      {
        name: "customer_name",
        displayName: "客户名称",
        type: "string",
        originalType: "varchar(128)",
      },
      { name: "amount", displayName: "订单金额", type: "decimal", originalType: "decimal(18,2)" },
    ].map((field) => ({
      ...field,
      description: "",
      originalName: field.name,
      originalDescription: "",
    })),
    rowCount: 3,
    expectedUpdateTime: minutesAgo(3),
  }),
  ...querySourceDemoTables,
  ...querySourceDemoViews,
  ...querySourceCompositeViews,
  makeResource({
    id: "res-permission-limited-orders",
    catalogId: "cat-008",
    name: "view_detail_only_orders",
    category: "table",
    schemaName: "public",
    sourceIdentifier: "public.view_detail_only_orders",
    description: "用于验收只有查看详情权限时按钮隐藏、Tab 可进入并显示无权限。",
    sourceMetadata: {
      primaryKeys: ["order_id"],
    },
    tags: ["permission-demo", "view-detail-only"],
    creatorName: "Permission Demo",
    createTime: formatMockTimestamp(daysAgo(1)),
    updaterName: "Permission Demo",
    lastDiscoverStatus: "unchanged",
    status: "active",
    operations: ["view_detail"],
    schema: [
      {
        name: "order_id",
        displayName: "订单ID",
        description: "订单唯一标识",
        type: "integer",
        originalName: "order_id",
        originalType: "bigint",
        originalDescription: "订单唯一标识",
        features: [{ featureType: "keyword" }],
      },
      {
        name: "content",
        displayName: "订单内容",
        description: "用于全文检索与向量检索的订单描述。",
        type: "text",
        originalName: "content",
        originalType: "text",
        originalDescription: "用于全文检索与向量检索的订单描述。",
        features: [
          { featureType: "fulltext", config: { analyzer: "ik_max_word" } },
          { featureType: "vector", config: { embedding_model: "sm-1" } },
        ],
      },
      {
        name: "updated_at",
        displayName: "更新时间",
        description: "订单更新时间",
        type: "datetime",
        originalName: "updated_at",
        originalType: "timestamp",
        originalDescription: "订单更新时间",
      },
    ],
    rowCount: 24,
    expectedUpdateTime: minutesAgo(5),
  }),
  makeResource({
    id: "res-summary-only-orders",
    catalogId: "cat-009",
    name: "summary_only_orders",
    category: "table",
    schemaName: "public",
    sourceIdentifier: "public.summary_only_orders",
    description: "用于验收仅有目录摘要权限时，仍可导航到已授权 Resource。",
    sourceMetadata: {
      primaryKeys: ["order_id"],
    },
    tags: ["permission-demo", "view-summary-only"],
    creatorName: "Permission Demo",
    createTime: formatMockTimestamp(daysAgo(1)),
    updaterName: "Permission Demo",
    lastDiscoverStatus: "unchanged",
    status: "active",
    operations: ["view_detail"],
    schema: [
      {
        name: "order_id",
        displayName: "订单ID",
        description: "订单唯一标识",
        type: "integer",
        originalName: "order_id",
        originalType: "bigint",
        originalDescription: "订单唯一标识",
        features: [{ featureType: "keyword" }],
      },
      {
        name: "content",
        displayName: "订单内容",
        description: "用于全文检索与向量检索的订单描述。",
        type: "text",
        originalName: "content",
        originalType: "text",
        originalDescription: "用于全文检索与向量检索的订单描述。",
        features: [
          { featureType: "fulltext", config: { analyzer: "ik_max_word" } },
          { featureType: "vector", config: { embedding_model: "sm-1" } },
        ],
      },
    ],
    rowCount: 12,
    expectedUpdateTime: minutesAgo(4),
  }),
  makeResource({
    id: "res-index-config-demo",
    catalogId: "cat-001",
    name: "index_config_demo",
    category: "table",
    schemaName: "customer_center",
    sourceIdentifier: "crm_core.index_config_demo",
    description: "用于验证主键、增量键和字段特征配置的示例资源。",
    sourceMetadata: {
      foreignKeyCount: 1,
      indexCount: 3,
      originalDescription: "覆盖多类型字段、复合主键和增量同步游标的源端测试表。",
      primaryKeys: ["tenant_id", "record_id"],
    },
    tags: ["demo", "index"],
    creatorName: "Platform Admin",
    createTime: formatMockTimestamp(daysAgo(1)),
    updaterName: "Data Steward",
    lastDiscoverStatus: "updated",
    localIndexName: "idx_index_config_demo",
    localIndexStatus: "available",
    status: "active",
    schema: [
      {
        name: "record_id",
        displayName: "记录 ID",
        description: "记录的唯一标识",
        type: "integer",
        originalName: "record_id",
        originalType: "bigint",
        originalDescription: "记录的唯一标识",
        features: [{ featureType: "keyword" }],
      },
      {
        name: "tenant_id",
        displayName: "租户 ID",
        description: "记录所属租户",
        type: "string",
        originalName: "tenant_id",
        originalType: "varchar(64)",
        originalDescription: "记录所属租户",
        features: [{ featureType: "keyword" }],
      },
      {
        name: "title",
        displayName: "标题",
        description: "记录标题",
        type: "text",
        originalName: "title",
        originalType: "text",
        originalDescription: "记录标题",
        features: [{ featureType: "fulltext", config: { analyzer: "ik_max_word" } }],
      },
      {
        name: "content",
        displayName: "内容",
        description: "用于全文与向量检索的正文",
        type: "text",
        originalName: "content",
        originalType: "text",
        originalDescription: "用于全文与向量检索的正文",
        features: [
          { featureType: "fulltext", config: { analyzer: "ik_max_word" } },
          { featureType: "vector", config: { embedding_model: "sm-1" } },
        ],
      },
      {
        name: "updated_at",
        displayName: "更新时间",
        description: "源数据最后更新时间",
        type: "datetime",
        originalName: "updated_at",
        originalType: "datetime",
        originalDescription: "源数据最后更新时间",
      },
      {
        name: "revision",
        displayName: "修订号",
        description: "同一更新时间内的稳定排序字段",
        type: "integer",
        originalName: "revision",
        originalType: "int",
        originalDescription: "同一更新时间内的稳定排序字段",
      },
      {
        name: "status",
        displayName: "状态",
        description: "业务状态",
        type: "string",
        originalName: "status",
        originalType: "varchar(32)",
        originalDescription: "业务状态",
      },
      {
        name: "sequence_no",
        displayName: "序列号",
        description: "无符号递增序列号",
        type: "unsigned integer",
        originalName: "sequence_no",
        originalType: "bigint unsigned",
        originalDescription: "无符号递增序列号",
      },
      {
        name: "relevance_score",
        displayName: "相关性分值",
        description: "业务计算得到的浮点分值",
        type: "float",
        originalName: "relevance_score",
        originalType: "float",
        originalDescription: "业务计算得到的浮点分值",
      },
      {
        name: "amount",
        displayName: "金额",
        description: "业务金额",
        type: "decimal",
        originalName: "amount",
        originalType: "decimal(18,2)",
        originalDescription: "业务金额",
      },
      {
        name: "business_date",
        displayName: "业务日期",
        description: "记录所属的业务日期",
        type: "date",
        originalName: "business_date",
        originalType: "date",
        originalDescription: "记录所属的业务日期",
      },
      {
        name: "schedule_time",
        displayName: "计划时间",
        description: "每日执行的计划时间",
        type: "time",
        originalName: "schedule_time",
        originalType: "time",
        originalDescription: "每日执行的计划时间",
      },
      {
        name: "event_timestamp",
        displayName: "事件时间戳",
        description: "事件发生时的时间戳",
        type: "timestamp",
        originalName: "event_timestamp",
        originalType: "timestamp",
        originalDescription: "事件发生时的时间戳",
      },
      {
        name: "source_ip",
        displayName: "来源 IP",
        description: "产生记录的来源地址",
        type: "ip",
        originalName: "source_ip",
        originalType: "inet",
        originalDescription: "产生记录的来源地址",
      },
      {
        name: "is_published",
        displayName: "是否发布",
        description: "记录是否已发布",
        type: "boolean",
        originalName: "is_published",
        originalType: "boolean",
        originalDescription: "记录是否已发布",
      },
      {
        name: "raw_payload",
        displayName: "原始载荷",
        description: "未解析的二进制载荷",
        type: "binary",
        originalName: "raw_payload",
        originalType: "blob",
        originalDescription: "未解析的二进制载荷",
      },
      {
        name: "metadata",
        displayName: "扩展元数据",
        description: "记录的结构化扩展属性",
        type: "json",
        originalName: "metadata",
        originalType: "jsonb",
        originalDescription: "记录的结构化扩展属性",
      },
      {
        name: "location",
        displayName: "位置",
        description: "记录关联的地理坐标；当前连接器按未支持类型处理",
        type: "other",
        originalName: "location",
        originalType: "point",
        originalDescription: "记录关联的地理坐标",
      },
      {
        name: "service_area",
        displayName: "服务区域",
        description: "记录关联的地理形状范围；当前连接器按未支持类型处理",
        type: "other",
        originalName: "service_area",
        originalType: "geometry",
        originalDescription: "记录关联的地理形状范围",
      },
      {
        name: "created_at",
        displayName: "创建时间",
        description: "源数据创建时间",
        type: "datetime",
        originalName: "created_at",
        originalType: "datetime",
        originalDescription: "源数据创建时间",
      },
    ],
    indexConfig: {
      primaryKeyFields: ["tenant_id", "record_id"],
      incrementalFields: ["updated_at", "revision"],
      defaultFulltextAnalyzer: "ik_max_word",
      defaultEmbeddingModel: "sm-1",
    },
    rowCount: 12_640,
    expectedUpdateTime: minutesAgo(12),
  }),
  makeResource({
    id: "res-source-missing",
    catalogId: "cat-001",
    name: "archived_orders",
    category: "table",
    schemaName: "customer_center",
    sourceIdentifier: "crm_core.archived_orders",
    description: "用于验证源端资源消失后，即使保留旧字段也禁止查询和预览。",
    lastDiscoverStatus: "missing",
    statusMessage: "The resource was not found during the latest discovery.",
    schema: [
      {
        name: "order_id",
        displayName: "order_id",
        description: "",
        type: "integer",
        originalName: "order_id",
        originalType: "bigint",
        originalDescription: "",
      },
      {
        name: "archived_at",
        displayName: "archived_at",
        description: "",
        type: "datetime",
        originalName: "archived_at",
        originalType: "datetime",
        originalDescription: "",
      },
    ],
    rowCount: 12_480,
    expectedUpdateTime: minutesAgo(30),
  }),
  makeResource({
    id: "res-stale-source-missing",
    catalogId: "cat-001",
    name: "stale_archived_orders",
    category: "table",
    schemaName: "customer_center",
    sourceIdentifier: "crm_core.stale_archived_orders",
    description: "用于验证已失效且源端缺失的资源可删除。",
    status: "stale",
    lastDiscoverStatus: "missing",
    statusMessage: "The resource was not found during the latest discovery.",
    schema: [
      {
        name: "order_id",
        displayName: "order_id",
        description: "",
        type: "integer",
        originalName: "order_id",
        originalType: "bigint",
        originalDescription: "",
      },
    ],
    rowCount: 12_480,
    expectedUpdateTime: minutesAgo(31),
  }),
  makeResource({
    id: "res-discovery-error",
    catalogId: "cat-001",
    name: "discover_error_orders",
    category: "table",
    schemaName: "customer_center",
    sourceIdentifier: "crm_core.discover_error_orders",
    description: "用于验证最近一次探查失败但仍保留旧字段的降级预览。",
    lastDiscoverStatus: "error",
    statusMessage: "The latest metadata discovery failed.",
    schema: [
      {
        name: "order_id",
        displayName: "order_id",
        description: "",
        type: "integer",
        originalName: "order_id",
        originalType: "bigint",
        originalDescription: "",
      },
      {
        name: "updated_at",
        displayName: "updated_at",
        description: "",
        type: "datetime",
        originalName: "updated_at",
        originalType: "datetime",
        originalDescription: "",
      },
    ],
    rowCount: 8_640,
    expectedUpdateTime: minutesAgo(35),
  }),
  makeResource({
    id: "res-doris-discovery-long-error",
    catalogId: "cat-doris-discovery-demo",
    name: "metadata_probe_demo",
    category: "table",
    schemaName: "discovery_demo",
    sourceIdentifier: "`internal`.`discovery_demo`.`metadata_probe_demo`",
    description: "用于验收 Doris 探查失败时的长错误预览和复制。",
    tags: ["demo", "doris"],
    status: "active",
    lastDiscoverStatus: "error",
    statusMessage: [
      "discover metadata failed: failed to fetch columns: failed to execute column metadata query: Error 1105 (HY000): Simulated Doris column metadata error",
      ...Array.from(
        { length: 70 },
        (_, index) =>
          `    at mock.doris.MetadataReader.fetchColumns(MetadataReader.java:${100 + index})`,
      ),
      `Diagnostic: ${"模拟长诊断".repeat(128)}`,
    ].join("\n"),
    schema: [
      {
        name: "id",
        displayName: "ID",
        description: "",
        type: "integer",
        originalName: "id",
        originalType: "bigint",
        originalDescription: "",
      },
    ],
    rowCount: 0,
    expectedUpdateTime: minutesAgo(35),
  }),
  makeResource({
    id: "res-discovery-error-no-schema",
    catalogId: "cat-001",
    name: "discover_error_no_schema",
    category: "table",
    schemaName: "customer_center",
    sourceIdentifier: "crm_core.discover_error_no_schema",
    description: "用于验证探查失败且没有任何可用字段时禁止查询和预览。",
    lastDiscoverStatus: "error",
    statusMessage: "Metadata discovery failed before any fields were available.",
    schema: [],
    rowCount: 0,
    expectedUpdateTime: minutesAgo(36),
  }),
  makeResource({
    id: "res-discovery-new",
    catalogId: "cat-001",
    name: "discover_new_orders",
    category: "table",
    schemaName: "customer_center",
    sourceIdentifier: "crm_core.discover_new_orders",
    description: "用于验证新发现资源的探查状态。",
    lastDiscoverStatus: "new",
    schema: [
      {
        name: "order_id",
        displayName: "order_id",
        description: "",
        type: "integer",
        originalName: "order_id",
        originalType: "bigint",
        originalDescription: "",
      },
      {
        name: "created_at",
        displayName: "created_at",
        description: "",
        type: "datetime",
        originalName: "created_at",
        originalType: "datetime",
        originalDescription: "",
      },
    ],
    rowCount: 320,
    expectedUpdateTime: minutesAgo(4),
  }),
  makeResource({
    id: "res-discovery-restored",
    catalogId: "cat-001",
    name: "discover_restored_orders",
    category: "table",
    schemaName: "customer_center",
    sourceIdentifier: "crm_core.discover_restored_orders",
    description: "用于验证源端资源重新出现后的恢复状态。",
    lastDiscoverStatus: "restored",
    schema: [
      {
        name: "order_id",
        displayName: "order_id",
        description: "",
        type: "integer",
        originalName: "order_id",
        originalType: "bigint",
        originalDescription: "",
      },
      {
        name: "restored_at",
        displayName: "restored_at",
        description: "",
        type: "datetime",
        originalName: "restored_at",
        originalType: "datetime",
        originalDescription: "",
      },
    ],
    rowCount: 1_280,
    expectedUpdateTime: minutesAgo(6),
  }),
  makeResource({
    id: "res-discovery-unchanged",
    catalogId: "cat-001",
    name: "discover_unchanged_orders",
    category: "table",
    schemaName: "customer_center",
    sourceIdentifier: "crm_core.discover_unchanged_orders",
    description: "用于验证资源停用时的展示与操作门控。",
    enabled: false,
    lastDiscoverStatus: "unchanged",
    schema: [
      {
        name: "order_id",
        displayName: "order_id",
        description: "",
        type: "integer",
        originalName: "order_id",
        originalType: "bigint",
        originalDescription: "",
      },
      {
        name: "checked_at",
        displayName: "checked_at",
        description: "",
        type: "datetime",
        originalName: "checked_at",
        originalType: "datetime",
        originalDescription: "",
      },
    ],
    rowCount: 24_000,
    expectedUpdateTime: minutesAgo(8),
  }),
  makeResource({
    id: "res-discovery-updated",
    catalogId: "cat-001",
    name: "discover_updated_orders",
    category: "table",
    schemaName: "customer_center",
    sourceIdentifier: "crm_core.discover_updated_orders",
    description: "用于验证源端元数据发生变化后的探查状态。",
    lastDiscoverStatus: "updated",
    schema: [
      {
        name: "order_id",
        displayName: "order_id",
        description: "",
        type: "integer",
        originalName: "order_id",
        originalType: "bigint",
        originalDescription: "",
      },
      {
        name: "amount",
        displayName: "amount",
        description: "",
        type: "decimal",
        originalName: "amount",
        originalType: "decimal(18,2)",
        originalDescription: "",
      },
      {
        name: "updated_at",
        displayName: "updated_at",
        description: "",
        type: "datetime",
        originalName: "updated_at",
        originalType: "datetime",
        originalDescription: "",
      },
    ],
    rowCount: 16_800,
    expectedUpdateTime: minutesAgo(10),
  }),
  makeResource({
    id: "res-kn-chunks",
    operations: ["view_detail", "query_data", "modify", "delete"],
    catalogId: "cat-002",
    name: "kn_chunks",
    category: "dataset",
    sourceIdentifier: "knowledge_index.kn_chunks",
    description: "知识网络切片数据集,供向量检索。",
    schema: [
      {
        name: "chunk_id",
        displayName: "chunk_id",
        description: "",
        type: "string",
        originalName: "chunk_id",
        originalType: "varchar(64)",
        originalDescription: "",
      },
      {
        name: "doc_id",
        displayName: "doc_id",
        description: "",
        type: "string",
        originalName: "doc_id",
        originalType: "varchar(64)",
        originalDescription: "",
      },
      {
        name: "content",
        displayName: "content",
        description: "",
        type: "text",
        originalName: "content",
        originalType: "text",
        originalDescription: "",
      },
      {
        name: "updated_at",
        displayName: "updated_at",
        description: "",
        type: "datetime",
        originalName: "updated_at",
        originalType: "datetime",
        originalDescription: "",
      },
    ],
    rowCount: 48_206,
    expectedUpdateTime: minutesAgo(160),
  }),
  makeResource({
    id: "res-metadata-unavailable",
    catalogId: "cat-002",
    name: "metadata_pending_dataset",
    category: "dataset",
    sourceIdentifier: "knowledge_index.metadata_pending_dataset",
    description: "用于验证资源字段元数据尚未就绪时的查询与预览保护。",
    schema: [],
    rowCount: 0,
    expectedUpdateTime: minutesAgo(5),
  }),
  makeResource({
    id: "adp_bkn_concept_dataset",
    catalogId: "adp_bkn_catalog",
    name: "adp_bkn_concept_dataset",
    category: "dataset",
    sourceIdentifier: "",
    description: "BKN的概念存储数据集",
    operations: ["view_detail", "query_data"],
    schema: [
      {
        name: "module_type",
        displayName: "module_type",
        description: "bkn中的概念模块类型",
        type: "string",
        originalName: "module_type",
        originalType: "string",
        originalDescription: "bkn中的概念模块类型",
        features: [{ featureType: "keyword", name: "keyword_module_type", isDefault: true }],
      },
      {
        name: "id",
        displayName: "id",
        description: "BKN中概念的唯一标识符",
        type: "string",
        originalName: "id",
        originalType: "string",
        originalDescription: "BKN中概念的唯一标识符",
        features: [{ featureType: "keyword", name: "keyword_id", isDefault: true }],
      },
      {
        name: "name",
        displayName: "name",
        description: "BKN中概念的名称",
        type: "text",
        originalName: "name",
        originalType: "text",
        originalDescription: "BKN中概念的名称",
        features: [
          { featureType: "keyword", name: "keyword_name", isDefault: true },
          {
            featureType: "fulltext",
            name: "fulltext_name",
            isDefault: true,
            config: { analyzer: "standard" },
          },
        ],
      },
      {
        name: "comment",
        displayName: "comment",
        description: "BKN中概念的注释说明",
        type: "text",
        originalName: "comment",
        originalType: "text",
        originalDescription: "BKN中概念的注释说明",
        features: [
          { featureType: "keyword", name: "keyword_comment", isDefault: true },
          {
            featureType: "fulltext",
            name: "fulltext_comment",
            isDefault: true,
            config: { analyzer: "standard" },
          },
        ],
      },
      {
        name: "detail",
        displayName: "detail",
        description: "BKN中概念的详细信息描述",
        type: "text",
        originalName: "detail",
        originalType: "text",
        originalDescription: "BKN中概念的详细信息描述",
        features: [
          { featureType: "keyword", name: "keyword_detail", isDefault: true },
          {
            featureType: "fulltext",
            name: "fulltext_detail",
            isDefault: true,
            config: { analyzer: "standard" },
          },
        ],
      },
      {
        name: "kn_id",
        displayName: "kn_id",
        description: "",
        type: "string",
        originalName: "kn_id",
        originalType: "string",
        originalDescription: "",
      },
      {
        name: "branch",
        displayName: "branch",
        description: "",
        type: "string",
        originalName: "branch",
        originalType: "string",
        originalDescription: "",
      },
      {
        name: "creator",
        displayName: "creator",
        description: "",
        type: "json",
        originalName: "creator",
        originalType: "json",
        originalDescription: "",
      },
      {
        name: "create_time",
        displayName: "create_time",
        description: "",
        type: "datetime",
        originalName: "create_time",
        originalType: "datetime",
        originalDescription: "",
      },
      {
        name: "updater",
        displayName: "updater",
        description: "",
        type: "json",
        originalName: "updater",
        originalType: "json",
        originalDescription: "",
      },
      {
        name: "update_time",
        displayName: "update_time",
        description: "",
        type: "datetime",
        originalName: "update_time",
        originalType: "datetime",
        originalDescription: "",
      },
    ],
    indexConfig: { defaultFulltextAnalyzer: "standard" },
    rowCount: 0,
    expectedUpdateTime: minutesAgo(3),
  }),
  ...mockApiResourceFixtures.map(apiResourceMockSummary),
];

export { mockBuildSchedules } from "@/shared/schedule/build-schedule-mock";

export const mockApiIndexes = new Map<string, ApiResourceResult>();

/** Definitions share lifecycle metadata with mockResources instead of a second resource store. */
export const mockApiDefinitions = new Map<
  string,
  Pick<ApiResource, "api_definition" | "schema_definition">
>(
  mockApiResourceFixtures.map((resource) => [
    resource.id,
    { api_definition: resource.api_definition, schema_definition: resource.schema_definition },
  ]),
);

const mockCatalogNames: Record<string, string> = {
  "cat-001": "customer_master",
  "cat-002": "knowledge_index",
  "cat-003": "finance_dw",
};

export function mockCatalogName(id?: string) {
  return id ? mockCatalogNames[id] : undefined;
}

function makeTask(
  input: Omit<
    BuildTask,
    "finishTime" | "fulltextAnalyzer" | "fulltextFields" | "lastProgressTime" | "startTime"
  > & {
    finishedAt?: number | null;
    lastProgressAt?: number | null;
    startedAt?: number | null;
    fulltextAnalyzer?: string;
    fulltextFields?: string[];
  },
): BuildTask {
  const resource = mockResources.find((item) => item.id === input.resourceId);
  const catalogId = input.catalogId ?? resource?.catalogId;
  return {
    ...input,
    catalogId,
    triggerType: input.triggerType ?? "manual",
    catalogName: input.catalogName ?? mockCatalogName(catalogId),
    resourceName: input.resourceName ?? resource?.name,
    executeType: input.mode === "batch" ? (input.executeType ?? "full") : undefined,
    fulltextAnalyzer: input.fulltextAnalyzer ?? "ik_max_word",
    fulltextFields: input.fulltextFields ?? input.embeddingFields,
    startTime: input.startedAt ?? (input.status === "pending" ? null : input.createTime),
    finishTime: input.finishedAt ?? null,
    lastProgressTime: input.lastProgressAt ?? null,
  };
}

export const mockBuildTasks: BuildTask[] = [
  makeTask({
    id: "bt-pending-01",
    resourceId: "res-customers",
    mode: "batch",
    status: "pending",
    embeddingFields: ["profile_text"],
    primaryKeyFields: ["customer_id"],
    incrementalFields: ["updated_at"],
    embeddingModel: "sm-1",
    modelDimensions: 1536,
    totalCount: 182_340,
    syncedCount: 0,
    createTime: minutesAgo(3),
    finishedAt: null,
    lastProgressAt: null,
    error: null,
  }),
  makeTask({
    id: "bt-empty-01",
    resourceId: "res-metadata-unavailable",
    mode: "batch",
    status: "completed",
    embeddingFields: [],
    primaryKeyFields: [],
    incrementalFields: [],
    embeddingModel: "",
    modelDimensions: 0,
    totalCount: 0,
    syncedCount: 0,
    createTime: minutesAgo(18),
    finishedAt: minutesAgo(17),
    lastProgressAt: null,
    error: null,
  }),
  makeTask({
    id: "bt-cust-01",
    resourceId: "res-customers",
    mode: "batch",
    status: "completed",
    embeddingFields: ["profile_text"],
    primaryKeyFields: ["customer_id"],
    incrementalFields: ["updated_at"],
    embeddingModel: "sm-1",
    modelDimensions: 1536,
    totalCount: 182_340,
    syncedCount: 182_340,
    createTime: daysAgo(2),
    finishedAt: daysAgo(2) + 25 * 60_000,
    lastProgressAt: null,
    error: null,
  }),
  makeTask({
    id: "bt-keys-completed-01",
    resourceId: "res-customers",
    mode: "batch",
    executeType: "keys",
    status: "completed",
    embeddingFields: ["profile_text"],
    primaryKeyFields: ["customer_id"],
    keys: [{ customer_id: 101 }, { customer_id: 105 }, { customer_id: 109 }, { customer_id: 114 }],
    incrementalFields: ["updated_at"],
    embeddingModel: "sm-1",
    modelDimensions: 1536,
    totalCount: 4,
    syncedCount: 4,
    createTime: minutesAgo(12),
    finishedAt: minutesAgo(11),
    lastProgressAt: minutesAgo(11),
    error: null,
  }),
  makeTask({
    id: "bt-keys-failed-01",
    resourceId: "res-customers",
    mode: "batch",
    executeType: "keys",
    status: "failed",
    embeddingFields: ["profile_text"],
    primaryKeyFields: ["customer_id"],
    keys: [{ customer_id: 120 }, { customer_id: 128 }, { customer_id: 135 }],
    incrementalFields: ["updated_at"],
    embeddingModel: "sm-1",
    modelDimensions: 1536,
    totalCount: 3,
    syncedCount: 0,
    createTime: minutesAgo(24),
    finishedAt: minutesAgo(23),
    error: "could not open a source key read session",
  }),
  makeTask({
    id: "bt-keys-stopped-01",
    resourceId: "res-customers",
    mode: "batch",
    executeType: "keys",
    status: "stopped",
    embeddingFields: ["profile_text"],
    primaryKeyFields: ["customer_id"],
    keys: [
      { customer_id: 142 },
      { customer_id: 153 },
      { customer_id: 166 },
      { customer_id: 171 },
      { customer_id: 183 },
      { customer_id: 195 },
    ],
    incrementalFields: ["updated_at"],
    embeddingModel: "sm-1",
    modelDimensions: 1536,
    totalCount: 6,
    syncedCount: 0,
    createTime: minutesAgo(32),
    finishedAt: minutesAgo(31),
    error: null,
  }),
  makeTask({
    id: "bt-keys-composite-01",
    resourceId: "res-index-config-demo",
    mode: "batch",
    executeType: "keys",
    status: "completed",
    embeddingFields: ["content"],
    primaryKeyFields: ["tenant_id", "record_id"],
    keys: [
      { record_id: 42, tenant_id: "north" },
      { record_id: 42, tenant_id: "south" },
      { record_id: 43, tenant_id: "north" },
    ],
    incrementalFields: ["updated_at", "revision"],
    embeddingModel: "sm-1",
    modelDimensions: 1536,
    totalCount: 3,
    syncedCount: 3,
    createTime: minutesAgo(6),
    finishedAt: minutesAgo(5),
    lastProgressAt: minutesAgo(5),
    error: null,
  }),
  makeTask({
    id: "bt-orders-01",
    scheduleId: "bs-orders-incremental",
    triggerType: "scheduled",
    resourceId: "res-orders",
    mode: "batch",
    executeType: "incremental",
    status: "running",
    embeddingFields: ["item_summary"],
    primaryKeyFields: ["order_id"],
    incrementalFields: ["created_at"],
    embeddingModel: "sm-1",
    modelDimensions: 1536,
    totalCount: 96_120,
    syncedCount: 41_280,
    createTime: minutesAgo(9),
    finishedAt: null,
    lastProgressAt: null,
    error: null,
  }),
  makeTask({
    id: "bt-chunks-02",
    resourceId: "res-kn-chunks",
    mode: "batch",
    status: "failed",
    embeddingFields: ["content"],
    primaryKeyFields: ["chunk_id"],
    incrementalFields: ["updated_at"],
    embeddingModel: "sm-1",
    modelDimensions: 1536,
    totalCount: 48_206,
    syncedCount: 18_440,
    createTime: minutesAgo(75),
    finishedAt: minutesAgo(63),
    lastProgressAt: null,
    error: "embedding service timeout: 504 upstream",
  }),
  makeTask({
    id: "bt-cancelled-01",
    resourceId: "res-orders",
    mode: "batch",
    status: "cancelled",
    embeddingFields: ["item_summary"],
    primaryKeyFields: ["order_id"],
    incrementalFields: ["created_at"],
    embeddingModel: "sm-1",
    modelDimensions: 1536,
    totalCount: 96_120,
    syncedCount: 24_030,
    createTime: minutesAgo(48),
    finishedAt: minutesAgo(43),
    lastProgressAt: null,
    error: null,
  }),
  makeTask({
    id: "bt-stopping-01",
    resourceId: "res-orders",
    mode: "batch",
    status: "stopping",
    embeddingFields: ["item_summary"],
    primaryKeyFields: ["order_id"],
    incrementalFields: ["created_at"],
    embeddingModel: "sm-1",
    modelDimensions: 1536,
    totalCount: 96_120,
    syncedCount: 56_340,
    createTime: minutesAgo(16),
    finishedAt: null,
    lastProgressAt: minutesAgo(1),
    error: null,
  }),
  makeTask({
    id: "bt-stopped-01",
    resourceId: "res-kn-chunks",
    mode: "batch",
    status: "stopped",
    embeddingFields: ["content"],
    primaryKeyFields: ["chunk_id"],
    incrementalFields: ["updated_at"],
    embeddingModel: "sm-1",
    modelDimensions: 1536,
    totalCount: 48_206,
    syncedCount: 21_000,
    createTime: minutesAgo(35),
    finishedAt: minutesAgo(29),
    lastProgressAt: minutesAgo(29),
    error: null,
  }),
  makeTask({
    id: "bt-chunks-01",
    resourceId: "res-kn-chunks",
    mode: "batch",
    executeType: "incremental",
    status: "completed",
    embeddingFields: ["content"],
    primaryKeyFields: ["chunk_id"],
    incrementalFields: ["updated_at"],
    embeddingModel: "sm-1",
    modelDimensions: 1536,
    totalCount: 46_010,
    syncedCount: 46_010,
    createTime: daysAgo(6),
    finishedAt: daysAgo(6) + 19 * 60_000,
    lastProgressAt: null,
    error: null,
  }),
];

export const mockDiscoverRecords = new Map<string, CatalogDiscoverRecord[]>([
  [
    "cat-001",
    [
      {
        id: mockSlug(12),
        status: "succeeded",
        trigger: "manual",
        startedAt: minutesAgo(42),
        startTime: formatMockTimestamp(minutesAgo(42)),
        durationSec: 14,
        foundResources: 2,
        newResources: 0,
      },
      {
        id: mockSlug(12),
        status: "succeeded",
        trigger: "scheduled",
        startedAt: daysAgo(1),
        startTime: formatMockTimestamp(daysAgo(1)),
        durationSec: 18,
        foundResources: 2,
        newResources: 1,
      },
    ],
  ],
  [
    "cat-002",
    [
      {
        id: mockSlug(12),
        status: "succeeded",
        trigger: "manual",
        startedAt: daysAgo(3),
        startTime: formatMockTimestamp(daysAgo(3)),
        durationSec: 9,
        foundResources: 1,
        newResources: 1,
      },
    ],
  ],
]);

export const mockDiscoveringCatalogs = new Set<string>();

export function mockStartScan(catalogId: string) {
  if (mockDiscoveringCatalogs.has(catalogId)) {
    return;
  }

  mockDiscoveringCatalogs.add(catalogId);
  const startedAt = Date.now();
  const foundResources = mockResources.filter((item) => item.catalogId === catalogId).length;
  const record: CatalogDiscoverRecord = {
    id: mockSlug(12),
    status: "succeeded",
    trigger: "manual",
    startedAt,
    startTime: formatMockTimestamp(startedAt),
    durationSec: 0,
    foundResources,
    newResources: 0,
  };
  const records = mockDiscoverRecords.get(catalogId) ?? [];
  mockDiscoverRecords.set(catalogId, [record, ...records]);
  mockDiscoveringCatalogs.delete(catalogId);
  emit();
}

export function emitMockChange() {
  emit();
}
