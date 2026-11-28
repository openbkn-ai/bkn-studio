/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

export const packageImportPart = {
  packageImport: {
    file: "BKN package: {{name}}",
    conflictTip:
      "A BKN package's name and ID cannot be changed here. You can overwrite the existing knowledge network, or skip what already exists and import the rest.",
    reason: {
      ambiguous_name: "Several share this name, so none was picked",
      knowledge_base_service_unreachable: "The knowledge-base service could not be reached",
      not_found: "Not found in this environment",
      not_supported: "This deployment does not support this kind of capability",
      not_usable: "Found, but not published or disabled",
    },
    type: {
      function: "Function",
      mcp_tool: "MCP tool",
      skill: "Skill",
    },
  },
} as const;
