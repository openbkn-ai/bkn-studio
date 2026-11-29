/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

export const packageImportPart = {
  packageImport: {
    file: "BKN 包：{{name}}",
    conflictTip:
      "BKN 包里的名称和 ID 不能在这里修改。你可以覆盖现有知识网络，或忽略已有内容只导入不存在的部分。",
    reason: {
      ambiguous_name: "有多个同名的，没有自动选择",
      knowledge_base_service_unreachable: "知识库服务暂时连不上",
      not_found: "当前环境里没有找到",
      not_supported: "当前部署不支持这类能力",
      not_usable: "已找到，但还没有发布或已停用",
    },
    type: {
      function: "函数",
      mcp_tool: "MCP 工具",
      skill: "SKILL",
    },
  },
} as const;
