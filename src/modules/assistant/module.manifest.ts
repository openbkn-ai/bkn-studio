/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

export const assistantModuleManifest = {
  id: "assistant",
  name: "Assistant",
  permissions: [],
  requiresShell: true,
  services: ["assistant"],
  supportsEmbedded: false,
  supportsReadOnly: false,
  scenes: [
    {
      id: "assistant.panel",
      exportName: "AssistantPanel",
      description: "Conversations, tasks, schedules, messages, memory and usage of the assistant.",
      inputs: [],
    },
  ],
} as const;
